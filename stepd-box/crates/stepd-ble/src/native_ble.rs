use crate::reconnect::ReconnectPolicy;
use btleplug::api::{Central, Manager as _, Peripheral as _, ScanFilter, WriteType};
use btleplug::platform::{Adapter, Manager, Peripheral};
use futures::StreamExt;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;
use stepd_core::{
    BodyPosition, SensorConnectionState, FORCE_BLE_SERVICE_UUID, FORCE_BLE_TX_CHAR_UUID,
    MG24_CTRL_CHAR_UUID, MG24_DATA_CHAR_UUID, MG24_SERVICE_UUID, MG24_STATUS_CHAR_UUID,
};
use stepd_imu::{
    encode_cmd_get_status, encode_cmd_identify, encode_cmd_set_role, encode_cmd_start,
    encode_cmd_stop, Mg24OdrCode, Mg24Profile,
};
use tokio::sync::{mpsc, RwLock};
use uuid::Uuid;

type CtrlSenderMap = Arc<RwLock<HashMap<String, mpsc::Sender<Vec<u8>>>>>;

/// Raw wire events emitted by the native BLE supervisor into `SensorHub`.
#[derive(Debug, Clone)]
pub enum BleRawEvent {
    DeviceState {
        position: BodyPosition,
        device_id: String,
        device_name: String,
        state: SensorConnectionState,
        rssi_dbm: Option<i16>,
        reconnect_attempts: u32,
    },
    Mg24Data {
        position: BodyPosition,
        device_id: String,
        payload: Vec<u8>,
    },
    Mg24Status {
        position: BodyPosition,
        device_id: String,
        payload: Vec<u8>,
    },
    ForceNotification {
        device_id: String,
        chunk: Vec<u8>,
    },
}

/// Commands accepted by the native BLE supervisor task.
#[derive(Debug, Clone)]
pub enum BleCommand {
    TriggerScan,
    ReconnectAll,
    SetAutoReconnect(bool),
    StartAllStreams {
        odr: Mg24OdrCode,
        profile: Mg24Profile,
    },
    StopAllStreams,
    WriteCtrl {
        device_id: String,
        bytes: Vec<u8>,
    },
    SetRole {
        device_id: String,
        position: BodyPosition,
    },
    Identify {
        device_id: String,
        seconds: u8,
    },
}

/// Spawns the resilient cross-platform MG24 + Force Plate BLE central supervisor
/// (macOS CoreBluetooth & Linux BlueZ via `btleplug`).
pub fn spawn_native_ble_supervisor(
    event_tx: mpsc::Sender<BleRawEvent>,
    mut cmd_rx: mpsc::Receiver<BleCommand>,
    initial_bindings: HashMap<String, BodyPosition>,
    auto_reconnect: bool,
) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        let manager = match Manager::new().await {
            Ok(m) => m,
            Err(err) => {
                tracing::warn!("BLE manager initialization unavailable: {err}");
                return;
            }
        };

        let adapters = match manager.adapters().await {
            Ok(a) if !a.is_empty() => a,
            Ok(_) => {
                tracing::warn!("No Bluetooth adapters detected; native BLE supervisor idle");
                return;
            }
            Err(err) => {
                tracing::warn!("Failed querying Bluetooth adapters: {err}");
                return;
            }
        };

        let adapter = adapters.into_iter().next().unwrap();
        let bindings = Arc::new(RwLock::new(initial_bindings));
        let active_devices: Arc<RwLock<HashSet<String>>> = Arc::new(RwLock::new(HashSet::new()));
        let ctrl_senders: Arc<RwLock<HashMap<String, mpsc::Sender<Vec<u8>>>>> =
            Arc::new(RwLock::new(HashMap::new()));
        let auto_reconnect_flag = Arc::new(RwLock::new(auto_reconnect));

        tracing::info!("Native MG24 BLE supervisor started (CoreBluetooth/BlueZ)");
        let _ = start_scan(&adapter).await;

        let mut scan_interval = tokio::time::interval(Duration::from_secs(4));
        loop {
            tokio::select! {
                _ = scan_interval.tick() => {
                    if *auto_reconnect_flag.read().await {
                        discover_and_spawn(
                            &adapter,
                            &bindings,
                            &active_devices,
                            &ctrl_senders,
                            &auto_reconnect_flag,
                            &event_tx,
                        ).await;
                    }
                }
                maybe_cmd = cmd_rx.recv() => {
                    let Some(cmd) = maybe_cmd else { break; };
                    match cmd {
                        BleCommand::TriggerScan | BleCommand::ReconnectAll => {
                            let _ = start_scan(&adapter).await;
                            discover_and_spawn(
                                &adapter,
                                &bindings,
                                &active_devices,
                                &ctrl_senders,
                                &auto_reconnect_flag,
                                &event_tx,
                            ).await;
                        }
                        BleCommand::SetAutoReconnect(enabled) => {
                            *auto_reconnect_flag.write().await = enabled;
                        }
                        BleCommand::StartAllStreams { odr, profile } => {
                            let bytes = encode_cmd_start(odr, profile);
                            for tx in ctrl_senders.read().await.values() {
                                let _ = tx.try_send(bytes.clone());
                            }
                        }
                        BleCommand::StopAllStreams => {
                            let bytes = encode_cmd_stop();
                            for tx in ctrl_senders.read().await.values() {
                                let _ = tx.try_send(bytes.clone());
                            }
                        }
                        BleCommand::WriteCtrl { device_id, bytes } => {
                            if let Some(tx) = ctrl_senders.read().await.get(&device_id) {
                                let _ = tx.try_send(bytes);
                            }
                        }
                        BleCommand::SetRole { device_id, position } => {
                            bindings.write().await.insert(device_id.clone(), position);
                            let bytes = encode_cmd_set_role(position.mg24_role_id());
                            if let Some(tx) = ctrl_senders.read().await.get(&device_id) {
                                let _ = tx.try_send(bytes);
                            }
                        }
                        BleCommand::Identify { device_id, seconds } => {
                            let bytes = encode_cmd_identify(seconds);
                            if let Some(tx) = ctrl_senders.read().await.get(&device_id) {
                                let _ = tx.try_send(bytes);
                            }
                        }
                    }
                }
            }
        }
    })
}

async fn start_scan(adapter: &Adapter) -> Result<(), btleplug::Error> {
    let mg24_svc = Uuid::parse_str(MG24_SERVICE_UUID).expect("valid UUID");
    let force_svc = Uuid::parse_str(FORCE_BLE_SERVICE_UUID).expect("valid UUID");
    if let Err(err) = adapter
        .start_scan(ScanFilter {
            services: vec![mg24_svc, force_svc],
        })
        .await
    {
        tracing::debug!("Filtered BLE scan failed ({err}), falling back to unfiltered scan");
        adapter.start_scan(ScanFilter::default()).await?;
    }
    Ok(())
}

async fn discover_and_spawn(
    adapter: &Adapter,
    bindings: &Arc<RwLock<HashMap<String, BodyPosition>>>,
    active_devices: &Arc<RwLock<HashSet<String>>>,
    ctrl_senders: &CtrlSenderMap,
    auto_reconnect: &Arc<RwLock<bool>>,
    event_tx: &mpsc::Sender<BleRawEvent>,
) {
    let mg24_svc = Uuid::parse_str(MG24_SERVICE_UUID).expect("valid UUID");
    let force_svc = Uuid::parse_str(FORCE_BLE_SERVICE_UUID).expect("valid UUID");

    let peripherals = match adapter.peripherals().await {
        Ok(p) => p,
        Err(err) => {
            tracing::debug!("BLE peripherals() query failed: {err}");
            return;
        }
    };

    for peripheral in peripherals {
        let device_id = peripheral.id().to_string();
        if active_devices.read().await.contains(&device_id) {
            continue;
        }

        let props = match peripheral.properties().await {
            Ok(Some(p)) => p,
            _ => continue,
        };
        let local_name = props.local_name.clone().unwrap_or_default();
        let has_mg24 = props.services.contains(&mg24_svc) || local_name.starts_with("StepD-");
        let has_force =
            props.services.contains(&force_svc) || local_name.starts_with("StepDee_Force");

        if !has_mg24 && !has_force {
            continue;
        }

        let position = if has_force {
            BodyPosition::ForcePlate
        } else {
            bindings
                .read()
                .await
                .get(&device_id)
                .copied()
                .or_else(|| BodyPosition::from_ble_name(&local_name))
                .unwrap_or(BodyPosition::RightShank)
        };

        active_devices.write().await.insert(device_id.clone());
        let (dev_ctrl_tx, dev_ctrl_rx) = mpsc::channel::<Vec<u8>>(64);
        ctrl_senders
            .write()
            .await
            .insert(device_id.clone(), dev_ctrl_tx);

        let tx = event_tx.clone();
        let active_clone = Arc::clone(active_devices);
        let senders_clone = Arc::clone(ctrl_senders);
        let bindings_clone = Arc::clone(bindings);
        let auto_clone = Arc::clone(auto_reconnect);
        let rssi = props.rssi;

        tokio::spawn(async move {
            supervise_peripheral(
                peripheral,
                position,
                has_force,
                device_id.clone(),
                if local_name.is_empty() {
                    position.expected_device_name().to_string()
                } else {
                    local_name
                },
                rssi,
                dev_ctrl_rx,
                bindings_clone,
                auto_clone,
                tx,
            )
            .await;
            active_clone.write().await.remove(&device_id);
            senders_clone.write().await.remove(&device_id);
        });
    }
}

#[allow(clippy::too_many_arguments)]
async fn supervise_peripheral(
    peripheral: Peripheral,
    initial_position: BodyPosition,
    is_force: bool,
    device_id: String,
    device_name: String,
    initial_rssi: Option<i16>,
    mut ctrl_rx: mpsc::Receiver<Vec<u8>>,
    bindings: Arc<RwLock<HashMap<String, BodyPosition>>>,
    auto_reconnect: Arc<RwLock<bool>>,
    event_tx: mpsc::Sender<BleRawEvent>,
) {
    let data_uuid = Uuid::parse_str(MG24_DATA_CHAR_UUID).expect("valid UUID");
    let ctrl_uuid = Uuid::parse_str(MG24_CTRL_CHAR_UUID).expect("valid UUID");
    let status_uuid = Uuid::parse_str(MG24_STATUS_CHAR_UUID).expect("valid UUID");
    let force_uuid = Uuid::parse_str(FORCE_BLE_TX_CHAR_UUID).expect("valid UUID");

    let mut policy = ReconnectPolicy::default();

    loop {
        let position = bindings
            .read()
            .await
            .get(&device_id)
            .copied()
            .unwrap_or(initial_position);

        let _ = event_tx
            .send(BleRawEvent::DeviceState {
                position,
                device_id: device_id.clone(),
                device_name: device_name.clone(),
                state: if policy.attempts == 0 {
                    SensorConnectionState::Connecting
                } else {
                    SensorConnectionState::Reconnecting
                },
                rssi_dbm: initial_rssi,
                reconnect_attempts: policy.attempts,
            })
            .await;

        let connect_ok = match peripheral.is_connected().await {
            Ok(true) => true,
            _ => peripheral.connect().await.is_ok(),
        };

        if connect_ok && peripheral.discover_services().await.is_ok() {
            let chars = peripheral.characteristics();
            let data_ch = chars
                .iter()
                .find(|c| c.uuid == if is_force { force_uuid } else { data_uuid })
                .cloned();
            let status_ch = chars.iter().find(|c| c.uuid == status_uuid).cloned();
            let ctrl_ch = chars.iter().find(|c| c.uuid == ctrl_uuid).cloned();

            if let Some(dch) = data_ch {
                let sub_ok = peripheral.subscribe(&dch).await.is_ok();
                if let Some(ref sch) = status_ch {
                    let _ = peripheral.subscribe(sch).await;
                }

                if sub_ok {
                    policy.on_connected();
                    let _ = event_tx
                        .send(BleRawEvent::DeviceState {
                            position,
                            device_id: device_id.clone(),
                            device_name: device_name.clone(),
                            state: SensorConnectionState::Connected,
                            rssi_dbm: initial_rssi,
                            reconnect_attempts: 0,
                        })
                        .await;

                    // Request immediate MG24 STATUS so NVM role & battery appear right away.
                    if let Some(ref cch) = ctrl_ch {
                        let _ = peripheral
                            .write(cch, &encode_cmd_get_status(), WriteType::WithResponse)
                            .await;
                    }

                    if let Ok(mut notif_stream) = peripheral.notifications().await {
                        loop {
                            let cur_pos = bindings
                                .read()
                                .await
                                .get(&device_id)
                                .copied()
                                .unwrap_or(position);

                            tokio::select! {
                                maybe_ctrl = ctrl_rx.recv() => {
                                    if let (Some(bytes), Some(cch)) = (maybe_ctrl, ctrl_ch.as_ref()) {
                                        let _ = peripheral.write(cch, &bytes, WriteType::WithResponse).await;
                                    }
                                }
                                maybe_notif = tokio::time::timeout(Duration::from_secs(8), notif_stream.next()) => {
                                    match maybe_notif {
                                        Ok(Some(notif)) if is_force && notif.uuid == force_uuid => {
                                            if event_tx.send(BleRawEvent::ForceNotification {
                                                device_id: device_id.clone(),
                                                chunk: notif.value,
                                            }).await.is_err() { return; }
                                        }
                                        Ok(Some(notif)) if !is_force && notif.uuid == data_uuid => {
                                            if event_tx.send(BleRawEvent::Mg24Data {
                                                position: cur_pos,
                                                device_id: device_id.clone(),
                                                payload: notif.value,
                                            }).await.is_err() { return; }
                                        }
                                        Ok(Some(notif)) if !is_force && notif.uuid == status_uuid => {
                                            if event_tx.send(BleRawEvent::Mg24Status {
                                                position: cur_pos,
                                                device_id: device_id.clone(),
                                                payload: notif.value,
                                            }).await.is_err() { return; }
                                        }
                                        Ok(Some(_)) => {}
                                        Ok(None) => {
                                            tracing::warn!("BLE stream ended for {} ({})", device_name, device_id);
                                            break;
                                        }
                                        Err(_) => {
                                            // Silent link watchdog: poke GET_STATUS once, then reconnect if dead
                                            if let Some(ref cch) = ctrl_ch {
                                                if peripheral.write(cch, &encode_cmd_get_status(), WriteType::WithResponse).await.is_err() {
                                                    break;
                                                }
                                            } else {
                                                break;
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    let _ = peripheral.disconnect().await;
                }
            }
        }

        if !*auto_reconnect.read().await {
            let _ = event_tx
                .send(BleRawEvent::DeviceState {
                    position,
                    device_id: device_id.clone(),
                    device_name: device_name.clone(),
                    state: SensorConnectionState::Disconnected,
                    rssi_dbm: None,
                    reconnect_attempts: policy.attempts,
                })
                .await;
            break;
        }

        let delay = policy.next_backoff();
        let _ = event_tx
            .send(BleRawEvent::DeviceState {
                position,
                device_id: device_id.clone(),
                device_name: device_name.clone(),
                state: SensorConnectionState::Reconnecting,
                rssi_dbm: None,
                reconnect_attempts: policy.attempts,
            })
            .await;
        tokio::time::sleep(delay).await;
    }
}

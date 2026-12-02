use chrono::Utc;
use std::sync::Arc;
use std::time::{Duration, Instant};
use stepd_ai::{GaitFeatureInput, GaitInferenceModel, LocalGaitRiskModel};
use stepd_ble::native_ble::{spawn_native_ble_supervisor, BleCommand, BleRawEvent};
use stepd_ble::{ImuSimulator, SensorHub};
use stepd_core::{
    AppSettings, BodyPosition, BoxConfig, CalibrationProgress, ClientCommand,
    LiveTelemetrySnapshot, MuscleGameId, PatientProfile, SensorConnectionState, SensorStatus,
    ServerEvent, SessionRecord, SessionType, SimulatorScenario, StepdError, StepdResult,
    SystemState, TransportMode,
};
use stepd_gait::BiomechanicsEngine;
use stepd_games::ActiveGame;
use stepd_imu::{Mg24OdrCode, Mg24Profile, StandStillCalibrator};
use stepd_storage::Storage;
use tokio::sync::{broadcast, mpsc, Mutex};
use uuid::Uuid;

pub struct RuntimeInner {
    pub started_instant: Instant,
    pub state: SystemState,
    pub config: BoxConfig,
    pub settings: AppSettings,
    pub storage: Storage,
    pub ai_model: LocalGaitRiskModel,
    pub sensor_hub: SensorHub,
    pub biomechanics: BiomechanicsEngine,
    pub simulator: ImuSimulator,
    pub calibrator: Option<StandStillCalibrator>,
    pub active_game: Option<ActiveGame>,
    pub active_session_started_at: Option<String>,
    pub last_completed_session: Option<SessionRecord>,
    pub latest_telemetry: LiveTelemetrySnapshot,
    pub ble_cmd_tx: Option<mpsc::Sender<BleCommand>>,
    pub events_tx: broadcast::Sender<ServerEvent>,
}

#[derive(Clone)]
pub struct StepdRuntime {
    pub inner: Arc<Mutex<RuntimeInner>>,
    pub events_tx: broadcast::Sender<ServerEvent>,
}

impl StepdRuntime {
    pub fn new(config: BoxConfig, storage: Storage) -> StepdResult<Self> {
        let settings = storage.get_settings()?;
        let ai_model = LocalGaitRiskModel::load_or_default(&config.models_dir);
        let mut sensor_hub = SensorHub::new();

        if let Ok(cals) = storage.load_calibrations() {
            for cal in &cals {
                sensor_hub.apply_calibration(cal);
            }
        }

        let (events_tx, _) = broadcast::channel(512);
        let inner = RuntimeInner {
            started_instant: Instant::now(),
            state: SystemState::Ready,
            config,
            settings,
            storage,
            ai_model,
            sensor_hub,
            biomechanics: BiomechanicsEngine::new(),
            simulator: ImuSimulator::new(SimulatorScenario::Off),
            calibrator: None,
            active_game: None,
            active_session_started_at: None,
            last_completed_session: None,
            latest_telemetry: LiveTelemetrySnapshot::default(),
            ble_cmd_tx: None,
            events_tx: events_tx.clone(),
        };

        Ok(Self {
            inner: Arc::new(Mutex::new(inner)),
            events_tx,
        })
    }

    pub async fn spawn_background_tasks(&self) {
        let (ble_event_tx, mut ble_event_rx) = mpsc::channel::<BleRawEvent>(1024);

        {
            let mut guard = self.inner.lock().await;
            if guard.config.transport_mode != TransportMode::Simulator {
                let bindings = guard.storage.load_sensor_bindings().unwrap_or_default();
                let auto = guard.settings.auto_reconnect_ble && guard.config.auto_reconnect_ble;
                let (ble_cmd_tx, ble_cmd_rx) = mpsc::channel::<BleCommand>(64);
                guard.ble_cmd_tx = Some(ble_cmd_tx);
                spawn_native_ble_supervisor(ble_event_tx, ble_cmd_rx, bindings, auto);
            }
        }

        let rt_ble = self.clone();
        tokio::spawn(async move {
            while let Some(ev) = ble_event_rx.recv().await {
                rt_ble.handle_ble_event(ev).await;
            }
        });

        let rt_loop = self.clone();
        tokio::spawn(async move {
            let mut sim_tick = tokio::time::interval(Duration::from_millis(10));
            let mut counter: u32 = 0;

            loop {
                sim_tick.tick().await;
                counter += 1;

                let run_ui = counter.is_multiple_of(3); // ~33 Hz game & telemetry push
                let run_arq = counter.is_multiple_of(25); // 4 Hz MG24 Reassembler ACK/RESEND/RESUME tick
                let run_health = counter.is_multiple_of(50); // 2 Hz sensor staleness refresh
                rt_loop.tick_10ms(run_ui, run_arq, run_health).await;
            }
        });
    }

    async fn handle_ble_event(&self, ev: BleRawEvent) {
        let mut g = self.inner.lock().await;
        let now_ms = g.started_instant.elapsed().as_millis() as u64;
        match ev {
            BleRawEvent::DeviceState {
                position,
                device_id,
                device_name,
                state,
                rssi_dbm,
                reconnect_attempts,
            } => {
                if state == SensorConnectionState::Connected {
                    let _ = g
                        .storage
                        .save_sensor_binding(&device_id, position, &device_name);
                }
                g.sensor_hub.update_connection_state(
                    position,
                    Some(device_id),
                    device_name,
                    state,
                    rssi_dbm,
                    reconnect_attempts,
                    false,
                );
                let sensors = g.sensor_hub.statuses();
                let _ = g.events_tx.send(ServerEvent::SensorsUpdated { sensors });
            }
            BleRawEvent::Mg24Data {
                position,
                device_id,
                payload,
            } => {
                process_mg24_data(&mut g, position, &device_id, &payload, now_ms, false);
            }
            BleRawEvent::Mg24Status {
                position,
                device_id,
                payload,
            } => {
                let cmds = g
                    .sensor_hub
                    .ingest_mg24_status(position, &device_id, &payload, now_ms, false);
                forward_ble_ctrl(&g, cmds);
            }
            BleRawEvent::ForceNotification { device_id, chunk } => {
                let samples = g
                    .sensor_hub
                    .ingest_force_chunk(&device_id, &chunk, now_ms, false);
                for f in samples {
                    g.biomechanics.ingest_force_plate(f, now_ms as f64);
                }
            }
        }
    }

    async fn tick_10ms(&self, run_ui: bool, run_arq: bool, run_health: bool) {
        let mut g = self.inner.lock().await;
        let now_ms = g.started_instant.elapsed().as_millis() as u64;

        // 1. Step MG24 + Force Plate simulator if active
        if g.simulator.scenario() != SimulatorScenario::Off {
            let (data_frames, status_frames, force_chunks) = g.simulator.step_10ms();
            for (pos, bytes) in data_frames {
                let dev_id = format!("sim-{}", pos.expected_device_name());
                process_mg24_data(&mut g, pos, &dev_id, &bytes, now_ms, true);
            }
            for (pos, sbytes) in status_frames {
                let dev_id = format!("sim-{}", pos.expected_device_name());
                g.sensor_hub
                    .ingest_mg24_status(pos, &dev_id, &sbytes, now_ms, true);
            }
            for chunk in force_chunks {
                let samples =
                    g.sensor_hub
                        .ingest_force_chunk("sim-StepDee_Force", &chunk, now_ms, true);
                for f in samples {
                    g.biomechanics.ingest_force_plate(f, now_ms as f64);
                }
            }
        }

        // 2. Periodic MG24 Reassembler ARQ tick (ACK / RESEND / stall RESUME)
        if run_arq {
            let cmds = g.sensor_hub.tick_reassemblers(now_ms);
            forward_ble_ctrl(&g, cmds);
        }

        // 3. Stand-still calibration check
        if g.state == SystemState::Calibrating {
            if let Some(cal) = g.calibrator.as_ref() {
                if cal.is_complete(now_ms) {
                    let res = cal.finalize();
                    g.calibrator = None;
                    match res {
                        Ok(profiles) => {
                            for p in &profiles {
                                g.sensor_hub.apply_calibration(p);
                                let _ = g.storage.save_calibration(p);
                            }
                            g.state = SystemState::Ready;
                            let _ = g.events_tx.send(ServerEvent::CalibrationUpdated {
                                calibration: CalibrationProgress {
                                    active: false,
                                    progress_pct: 100.0,
                                    remaining_ms: 0,
                                    sensors_ready: profiles.iter().map(|p| p.position).collect(),
                                    error: None,
                                },
                            });
                            let _ = g.events_tx.send(ServerEvent::AudioCue {
                                cue: stepd_core::AudioCue::CalibrationDone,
                            });
                            broadcast_state(&g);
                        }
                        Err(err) => {
                            g.state = SystemState::Ready;
                            let _ = g.events_tx.send(ServerEvent::CalibrationUpdated {
                                calibration: CalibrationProgress {
                                    active: false,
                                    progress_pct: 0.0,
                                    remaining_ms: 0,
                                    sensors_ready: Vec::new(),
                                    error: Some(err.to_string()),
                                },
                            });
                            broadcast_state(&g);
                        }
                    }
                } else if run_ui {
                    let progress = cal.progress(now_ms);
                    let _ = g
                        .events_tx
                        .send(ServerEvent::CalibrationUpdated { calibration: progress });
                }
            }
        }

        // 4. Step active game & push telemetry/game snapshots at ~33 Hz
        if run_ui {
            let mut tel = g.biomechanics.snapshot(now_ms);
            if !g.biomechanics.cycles().is_empty() {
                let risk = g.ai_model.infer(&GaitFeatureInput {
                    clearance_m: (tel.clearance_cm > 0.0).then_some(tel.clearance_cm / 100.0),
                    step_length_m: (tel.step_length_m > 0.0).then_some(tel.step_length_m),
                    cadence_spm: (tel.cadence_spm > 0.0).then_some(tel.cadence_spm),
                    speed_mps: (tel.speed_mps > 0.0).then_some(tel.speed_mps),
                    symmetry_percent: tel.symmetry_percent,
                    stride_time_cv_pct: g.biomechanics.stride_time_cv_pct(),
                });
                tel.ai_risk = Some(risk);
            }
            g.latest_telemetry = tel.clone();
            let _ = g.events_tx.send(ServerEvent::TelemetryTick {
                telemetry: tel.clone(),
            });

            if g.state == SystemState::ActiveSession {
                let tx = g.events_tx.clone();
                let mut completed_now = false;
                if let Some(game) = g.active_game.as_mut() {
                    let out = game.tick(0.03, now_ms, &tel);
                    for cue in out.audio_cues {
                        let _ = tx.send(ServerEvent::AudioCue { cue });
                    }
                    for ev in out.coach_events {
                        let _ = tx.send(ServerEvent::CoachCue { event: ev });
                    }
                    for vc in out.voice_cues {
                        let _ = tx.send(ServerEvent::VoiceCue { event: vc });
                    }
                    let snap = game.snapshot();
                    let st = game.session_type();
                    let gid = game.muscle_game_id();
                    let _ = tx.send(ServerEvent::GameSnapshot {
                        session_type: st,
                        game_id: gid,
                        state: snap,
                    });
                    completed_now = out.completed_now;
                }
                if completed_now {
                    finish_active_session_locked(&mut g);
                }
            }
        }

        // 5. Sensor staleness refresh at 2 Hz
        if run_health {
            g.sensor_hub.refresh_staleness(now_ms);
            let sensors = g.sensor_hub.statuses();
            let _ = g.events_tx.send(ServerEvent::SensorsUpdated { sensors });
        }
    }

    pub async fn handle_command(&self, cmd: ClientCommand) -> StepdResult<()> {
        let mut g = self.inner.lock().await;
        let now_ms = g.started_instant.elapsed().as_millis() as u64;

        match cmd {
            ClientCommand::ScanSensors => {
                if let Some(tx) = &g.ble_cmd_tx {
                    let _ = tx.try_send(BleCommand::TriggerScan);
                }
            }
            ClientCommand::ReconnectSensors => {
                if let Some(tx) = &g.ble_cmd_tx {
                    let _ = tx.try_send(BleCommand::ReconnectAll);
                }
            }
            ClientCommand::SetSensorRole {
                device_id,
                position,
            } => {
                let _ = g.storage.save_sensor_binding(
                    &device_id,
                    position,
                    position.expected_device_name(),
                );
                if let Some(tx) = &g.ble_cmd_tx {
                    let _ = tx.try_send(BleCommand::SetRole {
                        device_id,
                        position,
                    });
                }
            }
            ClientCommand::IdentifySensor { device_id, seconds } => {
                if let Some(tx) = &g.ble_cmd_tx {
                    let _ = tx.try_send(BleCommand::Identify {
                        device_id,
                        seconds: seconds.clamp(1, 10),
                    });
                }
            }
            ClientCommand::StartCalibration => {
                if matches!(g.state, SystemState::ActiveSession) {
                    return Err(StepdError::InvalidStateTransition {
                        from: "active_session",
                        to: "calibrating",
                        reason: "stop active session before calibrating".to_string(),
                    });
                }
                let shank_m = g
                    .storage
                    .get_profile(&g.settings.active_profile_id)?
                    .map(|p| p.effective_shank_length_m())
                    .unwrap_or(0.42);
                g.calibrator = Some(StandStillCalibrator::new(now_ms, shank_m));
                g.state = SystemState::Calibrating;
                if let Some(tx) = &g.ble_cmd_tx {
                    let _ = tx.try_send(BleCommand::StartAllStreams {
                        odr: Mg24OdrCode::Hz104,
                        profile: Mg24Profile::Realtime,
                    });
                }
                broadcast_state(&g);
            }
            ClientCommand::CancelCalibration => {
                g.calibrator = None;
                if g.state == SystemState::Calibrating {
                    g.state = SystemState::Ready;
                    broadcast_state(&g);
                }
            }
            ClientCommand::StartSession {
                session_type,
                config,
            } => {
                if session_type == SessionType::MuscleGame {
                    let game_id = config
                        .get("game_id")
                        .and_then(|v| v.as_str())
                        .and_then(MuscleGameId::from_id)
                        .unwrap_or(MuscleGameId::Watering);
                    let level = config
                        .get("level")
                        .and_then(|v| v.as_u64())
                        .unwrap_or(0)
                        .min(2) as u8;
                    let manual = config
                        .get("manual_mode")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    drop(g);
                    return Box::pin(self.handle_command(ClientCommand::StartMuscleGame {
                        game_id,
                        level,
                        manual_mode: manual,
                    }))
                    .await;
                }

                // Free Walk (104 Hz MG24 stream)
                g.calibrator = None;
                g.biomechanics.reset_session();
                if let Some(tx) = &g.ble_cmd_tx {
                    let _ = tx.try_send(BleCommand::StartAllStreams {
                        odr: Mg24OdrCode::Hz104,
                        profile: Mg24Profile::Realtime,
                    });
                }
                let is_real = g.sensor_hub.has_any_real_streaming();
                let thresholds = g.ai_model.thresholds().clone();
                let mut game = ActiveGame::free_walk(thresholds, is_real);
                let start_out = game.on_start(now_ms);
                let snap = game.snapshot();
                g.active_game = Some(game);
                g.active_session_started_at = Some(Utc::now().to_rfc3339());
                g.state = SystemState::ActiveSession;
                broadcast_state(&g);
                for ev in start_out.coach_events {
                    let _ = g.events_tx.send(ServerEvent::CoachCue { event: ev });
                }
                let _ = g.events_tx.send(ServerEvent::GameSnapshot {
                    session_type: SessionType::FreeWalk,
                    game_id: None,
                    state: snap,
                });
            }
            ClientCommand::StartMuscleGame {
                game_id,
                level,
                manual_mode,
            } => {
                g.calibrator = None;
                g.biomechanics.reset_session();
                // 2-second neutral pose capture during countdown (matches refactor/stepd-clean!)
                g.sensor_hub.start_neutral_capture_all(2.0);
                if let Some(tx) = &g.ble_cmd_tx {
                    let _ = tx.try_send(BleCommand::StartAllStreams {
                        odr: Mg24OdrCode::Hz52,
                        profile: Mg24Profile::Realtime,
                    });
                }
                let is_real = !manual_mode && g.sensor_hub.has_any_real_streaming();
                let game = ActiveGame::muscle_game(game_id, level, manual_mode, is_real);
                let snap = game.snapshot();
                g.active_game = Some(game);
                g.active_session_started_at = Some(Utc::now().to_rfc3339());
                g.state = SystemState::ActiveSession;
                broadcast_state(&g);
                let _ = g.events_tx.send(ServerEvent::GameSnapshot {
                    session_type: SessionType::MuscleGame,
                    game_id: Some(game_id),
                    state: snap,
                });
            }
            ClientCommand::SetManualInput { value_x, value_y } => {
                if let Some(game) = g.active_game.as_mut() {
                    game.set_manual_input(value_x, value_y);
                }
            }
            ClientCommand::PauseSession => {
                if g.state == SystemState::ActiveSession {
                    g.state = SystemState::SessionPaused;
                    broadcast_state(&g);
                }
            }
            ClientCommand::ResumeSession => {
                if g.state == SystemState::SessionPaused {
                    g.state = SystemState::ActiveSession;
                    broadcast_state(&g);
                }
            }
            ClientCommand::StopSession => {
                if matches!(
                    g.state,
                    SystemState::ActiveSession | SystemState::SessionPaused
                ) {
                    finish_active_session_locked(&mut g);
                }
            }
            ClientCommand::SetSimulatorScenario { scenario } => {
                if g.config.transport_mode == TransportMode::Ble
                    && scenario != SimulatorScenario::Off
                {
                    return Err(StepdError::InvalidInput(
                        "simulator disabled in strict BLE-only mode".to_string(),
                    ));
                }
                g.simulator.set_scenario(scenario);
                if scenario == SimulatorScenario::Off {
                    g.sensor_hub.clear_simulated_sensors();
                }
                let sensors = g.sensor_hub.statuses();
                let _ = g.events_tx.send(ServerEvent::SensorsUpdated { sensors });
                broadcast_state(&g);
            }
            ClientCommand::SetLanguage { language } => {
                g.settings.language = language;
                let _ = g.storage.save_settings(&g.settings);
            }
        }
        Ok(())
    }

    pub async fn get_sensors(&self) -> Vec<SensorStatus> {
        self.inner.lock().await.sensor_hub.statuses()
    }

    pub async fn active_profile(&self) -> StepdResult<PatientProfile> {
        let g = self.inner.lock().await;
        if let Some(p) = g.storage.get_profile(&g.settings.active_profile_id)? {
            return Ok(p);
        }
        let all = g.storage.list_profiles()?;
        all.into_iter()
            .next()
            .ok_or_else(|| StepdError::NotFound("no profile found".to_string()))
    }
}

fn forward_ble_ctrl(g: &RuntimeInner, cmds: Vec<(String, Vec<u8>)>) {
    if let Some(tx) = &g.ble_cmd_tx {
        for (device_id, bytes) in cmds {
            let _ = tx.try_send(BleCommand::WriteCtrl { device_id, bytes });
        }
    }
}

fn process_mg24_data(
    g: &mut RuntimeInner,
    position: BodyPosition,
    device_id: &str,
    payload: &[u8],
    now_ms: u64,
    is_simulated: bool,
) {
    let ingested =
        g.sensor_hub
            .ingest_mg24_data(position, device_id, payload, now_ms, is_simulated);
    forward_ble_ctrl(g, ingested.ctrl_commands);

    // 1. Live-edge non-backlog samples feed stand-still calibration, Muscle Games & walkway yaw
    for (raw_sample, fused) in &ingested.live_samples {
        if g.state == SystemState::Calibrating {
            if let Some(cal) = g.calibrator.as_mut() {
                cal.ingest(device_id, raw_sample);
            }
            continue;
        }
        g.biomechanics.ingest_live_imu(fused);
        if g.state == SystemState::ActiveSession && position.mount() == stepd_core::SensorMount::Shank {
            let tx = g.events_tx.clone();
            if let (Some(yaw), Some(game)) =
                (g.biomechanics.last_shank_yaw_deg(), g.active_game.as_mut())
            {
                let out = game.on_walkway_yaw(yaw, now_ms);
                for ev in out.coach_events {
                    let _ = tx.send(ServerEvent::CoachCue { event: ev });
                }
            }
        }
    }

    // 2. Lossless ordered samples (including replayed backlog) feed Free Walk gait analytics
    for (_, fused) in &ingested.ordered_samples {
        let (new_cycles, _) = g.biomechanics.ingest_ordered_imu(fused);
        if g.state == SystemState::ActiveSession {
            let tx = g.events_tx.clone();
            if let Some(game) = g.active_game.as_mut() {
                for c in &new_cycles {
                    let out = game.on_gait_cycle(c, now_ms);
                    for ev in out.coach_events {
                        let _ = tx.send(ServerEvent::CoachCue { event: ev });
                    }
                }
            }
        }
    }
}

fn finish_active_session_locked(g: &mut RuntimeInner) {
    let Some(game) = g.active_game.take() else {
        g.state = SystemState::Ready;
        broadcast_state(g);
        return;
    };

    if let Some(tx) = &g.ble_cmd_tx {
        let _ = tx.try_send(BleCommand::StopAllStreams);
    }

    let cycles = g.biomechanics.cycles().to_vec();
    let symmetry = g.biomechanics.compute_symmetry_percent();
    let cv_pct = g.biomechanics.stride_time_cv_pct();
    let sensors = g.sensor_hub.statuses();

    let risk = if !cycles.is_empty() {
        let avg_cl = cycles.iter().map(|c| c.max_clearance_m).sum::<f64>() / cycles.len() as f64;
        let avg_sl = cycles.iter().map(|c| c.step_length_m).sum::<f64>() / cycles.len() as f64;
        let avg_cad = cycles.iter().map(|c| c.cadence_spm).sum::<f64>() / cycles.len() as f64;
        let avg_spd = cycles.iter().map(|c| c.speed_mps).sum::<f64>() / cycles.len() as f64;
        Some(g.ai_model.infer(&GaitFeatureInput {
            clearance_m: Some(avg_cl),
            step_length_m: Some(avg_sl),
            cadence_spm: Some(avg_cad),
            speed_mps: Some(avg_spd),
            symmetry_percent: symmetry,
            stride_time_cv_pct: cv_pct,
        }))
    } else {
        None
    };

    let summary = game.build_summary(&cycles, symmetry, cv_pct, risk, &sensors);
    let started_at = g
        .active_session_started_at
        .take()
        .unwrap_or_else(|| Utc::now().to_rfc3339());
    let ended_at = Utc::now().to_rfc3339();

    let record = SessionRecord {
        id: Uuid::new_v4().to_string(),
        profile_id: g.settings.active_profile_id.clone(),
        session_type: game.session_type(),
        started_at,
        ended_at,
        summary,
    };

    if let Err(err) = g.storage.save_session(&record, &cycles) {
        tracing::error!("failed to save session {}: {err}", record.id);
    }

    if let Some((game_id, level, stars, points)) = game.muscle_progress_update() {
        if let Err(err) = g.storage.record_muscle_game_progress(
            &g.settings.active_profile_id,
            game_id,
            level,
            stars,
            points,
        ) {
            tracing::error!("failed to save muscle game progress: {err}");
        }
    }

    g.last_completed_session = Some(record.clone());
    g.state = SystemState::Summary;
    let _ = g
        .events_tx
        .send(ServerEvent::SessionCompleted { session: record });
    broadcast_state(g);
}

fn broadcast_state(g: &RuntimeInner) {
    let _ = g.events_tx.send(ServerEvent::SystemStateChanged {
        state: g.state,
        active_session_type: g.active_game.as_ref().map(|a| a.session_type()),
        active_game_id: g.active_game.as_ref().and_then(|a| a.muscle_game_id()),
        simulator_scenario: g.simulator.scenario(),
    });
}

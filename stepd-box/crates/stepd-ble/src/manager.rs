use std::collections::{BTreeMap, VecDeque};
use stepd_core::{
    BodyPosition, CalibrationProfile, ForcePlateSample, FusedImuSample, ImuSample,
    SensorConnectionState, SensorStatus,
};
use stepd_imu::{
    data_flag, mg24_raw_to_sample, AdaptiveMadgwickAhrs, ForcePlateReassembler, Mg24OdrCode,
    Mg24Reassembler, Mg24Scale,
};

#[derive(Debug)]
struct ImuChannelState {
    status: SensorStatus,
    reassembler: Mg24Reassembler,
    scale: Mg24Scale,
    ahrs: AdaptiveMadgwickAhrs,
    sample_times_ms: VecDeque<u64>,
}

impl ImuChannelState {
    fn new(position: BodyPosition) -> Self {
        Self {
            status: SensorStatus::disconnected(position),
            reassembler: Mg24Reassembler::new(),
            scale: Mg24Scale::default(),
            ahrs: AdaptiveMadgwickAhrs::new(position),
            sample_times_ms: VecDeque::with_capacity(160),
        }
    }
}

#[derive(Debug, Default)]
pub struct HubIngestResult {
    pub live_samples: Vec<(ImuSample, FusedImuSample)>,
    pub ordered_samples: Vec<(ImuSample, FusedImuSample)>,
    pub ctrl_commands: Vec<(String, Vec<u8>)>,
}

/// Central MG24 + Force Plate sensor hub combining lossless `Mg24Reassembler`,
/// per-sensor `AdaptiveMadgwickAhrs` + `TiltTracker`, battery/health tracking, and staleness.
#[derive(Debug)]
pub struct SensorHub {
    channels: BTreeMap<BodyPosition, ImuChannelState>,
    force_reassembler: ForcePlateReassembler,
    force_status: SensorStatus,
}

impl Default for SensorHub {
    fn default() -> Self {
        Self::new()
    }
}

impl SensorHub {
    pub fn new() -> Self {
        let mut channels = BTreeMap::new();
        for pos in BodyPosition::ALL_IMU {
            channels.insert(pos, ImuChannelState::new(pos));
        }
        Self {
            channels,
            force_reassembler: ForcePlateReassembler::new(),
            force_status: SensorStatus::disconnected(BodyPosition::ForcePlate),
        }
    }

    pub fn apply_calibration(&mut self, profile: &CalibrationProfile) {
        if let Some(ch) = self.channels.get_mut(&profile.position) {
            ch.ahrs.set_gyro_bias_dps(profile.gyro_bias_dps);
            ch.ahrs.tilt.set_neutral(profile.gravity_rest_g);
            ch.status.calibrated = true;
        }
    }

    /// Trigger a 2-second neutral pose capture across all active IMU `TiltTracker`s (Muscle Games countdown).
    pub fn start_neutral_capture_all(&mut self, seconds: f64) {
        for ch in self.channels.values_mut() {
            ch.ahrs.start_neutral_capture(seconds);
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update_connection_state(
        &mut self,
        position: BodyPosition,
        device_id: Option<String>,
        device_name: String,
        state: SensorConnectionState,
        rssi_dbm: Option<i16>,
        reconnect_attempts: u32,
        is_simulated: bool,
    ) {
        let status = if position == BodyPosition::ForcePlate {
            &mut self.force_status
        } else {
            &mut self.channels.get_mut(&position).unwrap().status
        };
        status.device_id = device_id;
        status.device_name = device_name;
        status.state = state;
        status.rssi_dbm = rssi_dbm;
        status.reconnect_attempts = reconnect_attempts;
        status.is_simulated = is_simulated;
        if state == SensorConnectionState::Disconnected {
            status.packet_rate_hz = 0.0;
        }
    }

    pub fn clear_simulated_sensors(&mut self) {
        for ch in self.channels.values_mut() {
            if ch.status.is_simulated {
                let cal = ch.status.calibrated;
                ch.status = SensorStatus::disconnected(ch.status.position);
                ch.status.calibrated = cal;
                ch.reassembler = Mg24Reassembler::new();
                ch.ahrs.reset();
                ch.sample_times_ms.clear();
            }
        }
        if self.force_status.is_simulated {
            self.force_status = SensorStatus::disconnected(BodyPosition::ForcePlate);
            self.force_reassembler.reset();
        }
    }

    /// Ingest a raw MG24 `0xD1` DATA notification via `Mg24Reassembler` and fuse via AHRS + TiltTracker.
    pub fn ingest_mg24_data(
        &mut self,
        position: BodyPosition,
        device_id: &str,
        payload: &[u8],
        host_now_ms: u64,
        is_simulated: bool,
    ) -> HubIngestResult {
        let mut res = HubIngestResult::default();
        let Some(ch) = self.channels.get_mut(&position) else {
            return res;
        };
        ch.status.device_id = Some(device_id.to_string());
        ch.status.is_simulated = is_simulated;

        let out = ch.reassembler.handle_data(payload, host_now_ms);
        ch.status.crc_errors = ch.reassembler.stats.bad_packets;
        ch.status.retransmitted_samples = ch.reassembler.stats.retransmitted;
        ch.status.lost_samples = ch.reassembler.stats.lost;

        for cmd in out.ctrl_commands {
            res.ctrl_commands.push((device_id.to_string(), cmd));
        }

        // Ordered samples drive lossless Free Walk gait processing
        for s in out.ordered {
            let backlog = (s.flags & data_flag::BACKLOG) != 0;
            let raw_sample = mg24_raw_to_sample(
                position,
                s.raw,
                s.epoch,
                s.seq,
                f64::from(s.t_ms),
                host_now_ms as f64,
                backlog,
                ch.scale,
            );
            let fused = ch.ahrs.update(raw_sample);
            ch.status.state = SensorConnectionState::Streaming;
            ch.status.total_samples = ch.reassembler.stats.delivered;
            ch.status.last_seen_ms = Some(host_now_ms);
            ch.sample_times_ms.push_back(host_now_ms);
            res.ordered_samples.push((raw_sample, fused));
            if !backlog {
                res.live_samples.push((raw_sample, fused));
            }
        }

        // If out-of-order live-edge arrived before hole closed, also surface live for zero-latency games
        if res.live_samples.is_empty() {
            for s in out.live {
                let backlog = (s.flags & data_flag::BACKLOG) != 0;
                if backlog {
                    continue;
                }
                let raw_sample = mg24_raw_to_sample(
                    position,
                    s.raw,
                    s.epoch,
                    s.seq,
                    f64::from(s.t_ms),
                    host_now_ms as f64,
                    false,
                    ch.scale,
                );
                let fused = ch.ahrs.update(raw_sample);
                ch.status.state = SensorConnectionState::Streaming;
                ch.status.last_seen_ms = Some(host_now_ms);
                res.live_samples.push((raw_sample, fused));
            }
        }

        while let Some(&front) = ch.sample_times_ms.front() {
            if host_now_ms.saturating_sub(front) > 1000 {
                ch.sample_times_ms.pop_front();
            } else {
                break;
            }
        }
        ch.status.packet_rate_hz = ch.sample_times_ms.len() as f64;
        res
    }

    /// Ingest an MG24 `0x51` STATUS notification/read (updates battery, firmware, ODR, full-scale, role).
    pub fn ingest_mg24_status(
        &mut self,
        position: BodyPosition,
        device_id: &str,
        payload: &[u8],
        host_now_ms: u64,
        is_simulated: bool,
    ) -> Vec<(String, Vec<u8>)> {
        let mut cmds = Vec::new();
        let Some(ch) = self.channels.get_mut(&position) else {
            return cmds;
        };
        ch.status.device_id = Some(device_id.to_string());
        ch.status.is_simulated = is_simulated;

        let out = ch.reassembler.handle_status(payload, host_now_ms);
        if let Some(st) = out.status {
            ch.scale = Mg24Scale::from_code(st.full_scale);
            ch.status.battery_mv = Some(st.battery_mv);
            ch.status.battery_pct = Some(st.battery_pct);
            ch.status.firmware_version = Some(st.fw_version);
            ch.status.odr_hz = Mg24OdrCode::from_u8(st.odr)
                .map(|o| o.hz())
                .unwrap_or(104.0);
            ch.status.lost_samples = ch
                .status
                .lost_samples
                .max(u64::from(st.lost_samples));
        }
        for cmd in out.ctrl_commands {
            cmds.push((device_id.to_string(), cmd));
        }
        cmds
    }

    /// Periodic 250 ms reassembler tick (emits ACK / RESEND / stall RESUME commands).
    pub fn tick_reassemblers(&mut self, host_now_ms: u64) -> Vec<(String, Vec<u8>)> {
        let mut cmds = Vec::new();
        for ch in self.channels.values_mut() {
            if ch.status.is_simulated {
                continue;
            }
            if let Some(dev_id) = ch.status.device_id.clone() {
                let out = ch.reassembler.tick(host_now_ms);
                for c in out.ctrl_commands {
                    cmds.push((dev_id.clone(), c));
                }
            }
        }
        cmds
    }

    pub fn ingest_force_chunk(
        &mut self,
        device_id: &str,
        chunk: &[u8],
        host_now_ms: u64,
        is_simulated: bool,
    ) -> Vec<ForcePlateSample> {
        self.force_status.device_id = Some(device_id.to_string());
        self.force_status.is_simulated = is_simulated;
        let mut out = Vec::new();
        for res in self.force_reassembler.push_chunk(chunk) {
            match res {
                Ok(sample) => {
                    self.force_status.state = SensorConnectionState::Streaming;
                    self.force_status.total_samples += 1;
                    self.force_status.last_seen_ms = Some(host_now_ms);
                    self.force_status.packet_rate_hz = 10.0;
                    self.force_status.odr_hz = 10.0;
                    self.force_status.calibrated = sample.calibrated;
                    out.push(sample);
                }
                Err(_) => {
                    self.force_status.crc_errors += 1;
                }
            }
        }
        out
    }

    pub fn refresh_staleness(&mut self, host_now_ms: u64) {
        for ch in self.channels.values_mut() {
            if ch.status.state == SensorConnectionState::Streaming {
                if let Some(last) = ch.status.last_seen_ms {
                    if host_now_ms.saturating_sub(last) > 2500 {
                        ch.status.state = SensorConnectionState::Stale;
                        ch.status.packet_rate_hz = 0.0;
                    }
                }
            }
        }
        if self.force_status.state == SensorConnectionState::Streaming {
            if let Some(last) = self.force_status.last_seen_ms {
                if host_now_ms.saturating_sub(last) > 2500 {
                    self.force_status.state = SensorConnectionState::Stale;
                    self.force_status.packet_rate_hz = 0.0;
                }
            }
        }
    }

    pub fn statuses(&self) -> Vec<SensorStatus> {
        let mut list: Vec<SensorStatus> = self.channels.values().map(|c| c.status.clone()).collect();
        list.push(self.force_status.clone());
        list
    }

    pub fn is_streaming(&self, pos: BodyPosition) -> bool {
        if pos == BodyPosition::ForcePlate {
            self.force_status.state == SensorConnectionState::Streaming
        } else {
            self.channels
                .get(&pos)
                .is_some_and(|c| c.status.state == SensorConnectionState::Streaming)
        }
    }

    pub fn has_any_real_streaming(&self) -> bool {
        self.channels
            .values()
            .any(|c| c.status.state == SensorConnectionState::Streaming && !c.status.is_simulated)
            || (self.force_status.state == SensorConnectionState::Streaming
                && !self.force_status.is_simulated)
    }
}

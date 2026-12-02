use std::collections::BTreeMap;
use std::f64::consts::PI;
use stepd_core::{
    BodyPosition, Side, SimulatorScenario, MG24_DEFAULT_ACCEL_G_PER_LSB,
    MG24_DEFAULT_GYRO_DPS_PER_LSB,
};
use stepd_imu::{
    data_flag, encode_mg24_data, encode_mg24_status, status_flag, Mg24DataPacket, Mg24RawSample,
    Mg24State, Mg24StatusPacket,
};

pub type SimMg24Frame = (BodyPosition, Vec<u8>);
pub type SimTickOutput = (Vec<SimMg24Frame>, Vec<SimMg24Frame>, Vec<Vec<u8>>);

/// Wire-accurate MG24 + Force Plate simulator emitting genuine `0xD1` DATA packets
/// (batched 2 samples @ 100 Hz, CRC-16/CCITT-FALSE), `0x51` STATUS packets, and
/// 20-byte chunked `stepdee.force.v1` NDJSON frames across all 7 body roles + Force Plate.
#[derive(Debug, Clone)]
pub struct ImuSimulator {
    scenario: SimulatorScenario,
    tick: u64,
    epoch: u8,
    seqs: BTreeMap<BodyPosition, u32>,
    force_seq: u64,
}

impl Default for ImuSimulator {
    fn default() -> Self {
        Self::new(SimulatorScenario::Off)
    }
}

impl ImuSimulator {
    pub fn new(scenario: SimulatorScenario) -> Self {
        Self {
            scenario,
            tick: 0,
            epoch: 1,
            seqs: BTreeMap::new(),
            force_seq: 0,
        }
    }

    pub fn scenario(&self) -> SimulatorScenario {
        self.scenario
    }

    pub fn set_scenario(&mut self, scenario: SimulatorScenario) {
        self.scenario = scenario;
        self.tick = 0;
        self.epoch = self.epoch.wrapping_add(1).max(1);
        self.seqs.clear();
    }

    /// Advance simulation by 10 ms (100 Hz effective sample rate).
    /// Returns `(mg24_data_packets, mg24_status_packets, force_plate_chunks)`.
    pub fn step_10ms(&mut self) -> SimTickOutput {
        if self.scenario == SimulatorScenario::Off {
            return (Vec::new(), Vec::new(), Vec::new());
        }

        let t_s = self.tick as f64 * 0.01;
        let t_ms = (self.tick * 10) as u32;
        self.tick += 1;

        let mut data_frames = Vec::with_capacity(7);
        let mut status_frames = Vec::new();
        let emit_status = self.tick == 1 || self.tick.is_multiple_of(200);

        for pos in BodyPosition::ALL_IMU {
            let (accel_g, gyro_dps) = self.synthesize_imu(pos, t_s);
            let seq = self.seqs.entry(pos).or_insert(0);
            let cur_seq = *seq;
            *seq = seq.wrapping_add(1);

            let raw = Mg24RawSample {
                ax: to_i16(accel_g[0] / MG24_DEFAULT_ACCEL_G_PER_LSB),
                ay: to_i16(accel_g[1] / MG24_DEFAULT_ACCEL_G_PER_LSB),
                az: to_i16(accel_g[2] / MG24_DEFAULT_ACCEL_G_PER_LSB),
                gx: to_i16(gyro_dps[0] / MG24_DEFAULT_GYRO_DPS_PER_LSB),
                gy: to_i16(gyro_dps[1] / MG24_DEFAULT_GYRO_DPS_PER_LSB),
                gz: to_i16(gyro_dps[2] / MG24_DEFAULT_GYRO_DPS_PER_LSB),
            };
            let pkt = Mg24DataPacket {
                flags: if cur_seq == 0 {
                    data_flag::EPOCH_START
                } else {
                    0
                },
                epoch: self.epoch,
                seq: cur_seq,
                t_ms,
                samples: vec![raw],
            };
            if let Ok(bytes) = encode_mg24_data(&pkt) {
                data_frames.push((pos, bytes));
            }

            if emit_status {
                let st = Mg24StatusPacket {
                    state: Mg24State::Streaming,
                    epoch: self.epoch,
                    flags: status_flag::IMU_OK,
                    boot_id: 0x57ED,
                    odr: 3, // 104 Hz
                    profile: 1,
                    head_seq: *seq,
                    tail_seq: seq.saturating_sub(4096),
                    lost_samples: 0,
                    battery_mv: 4050,
                    battery_pct: 88,
                    role: pos.mg24_role_id(),
                    full_scale: 0x23,
                    fw_version: 1,
                };
                status_frames.push((pos, encode_mg24_status(&st).to_vec()));
            }
        }

        // Force plate transmits at 10 Hz in 20-byte chunks
        let mut force_chunks = Vec::new();
        if self.tick.is_multiple_of(10) {
            self.force_seq += 1;
            let (left_kg, right_kg) = match self.scenario {
                SimulatorScenario::ScaleWeightShift => {
                    // Alternating weight shift to 74% right, center, 74% left (0..18s cycle)
                    let u = (t_s % 12.0) / 12.0;
                    let right_share = if u < 0.15 {
                        0.50
                    } else if u < 0.45 {
                        0.75
                    } else if u < 0.65 {
                        0.50
                    } else if u < 0.90 {
                        0.25
                    } else {
                        0.50
                    };
                    (64.0 * (1.0 - right_share), 64.0 * right_share)
                }
                SimulatorScenario::SunriseSitToStand => (31.0, 33.0),
                SimulatorScenario::NormalWalk | SimulatorScenario::StrokeSlowWalk => {
                    let shift = 26.0 * (2.0 * PI * 0.85 * t_s).sin();
                    ((32.0 - shift).max(0.0), (32.0 + shift).max(0.0))
                }
                _ => (32.0, 32.0),
            };
            let line = format!(
                "{{\"schema\":\"stepdee.force.v1\",\"device_id\":\"StepDee_Force_sim00001\",\"boot_id\":\"sim0000000000001\",\"calibration_id\":\"sim-cal-1\",\"calibrated\":true,\"overload\":false,\"seq\":{},\"device_ms\":{},\"left_kg\":{:.3},\"right_kg\":{:.3},\"left_age_ms\":10,\"right_age_ms\":10}}\n",
                self.force_seq, t_ms, left_kg, right_kg
            );
            for chunk in line.as_bytes().chunks(20) {
                force_chunks.push(chunk.to_vec());
            }
        }

        (data_frames, status_frames, force_chunks)
    }

    fn synthesize_imu(&self, pos: BodyPosition, t_s: f64) -> ([f64; 3], [f64; 3]) {
        let bias = [0.4, -0.3, 0.2];
        match self.scenario {
            SimulatorScenario::Off | SimulatorScenario::IdleStanding => ([0.0, 0.0, 1.0], bias),
            SimulatorScenario::NormalWalk => {
                let phase_shift = if pos.side() == Some(Side::Left) {
                    0.5
                } else {
                    0.0
                };
                let stride_s = 1.15;
                let phase = ((t_s / stride_s) + phase_shift).fract();
                let turn_window = t_s % 9.0;
                let yaw_dps = if (7.2..8.4).contains(&turn_window) {
                    150.0
                } else {
                    0.0
                };
                synthesize_walk_kinematics(phase, 230.0, -110.0, 1.6, yaw_dps, bias)
            }
            SimulatorScenario::StrokeSlowWalk => {
                let is_left = pos.side() == Some(Side::Left);
                let stride_s = if is_left { 2.10 } else { 1.75 };
                let phase = ((t_s / stride_s) + if is_left { 0.5 } else { 0.0 }).fract();
                synthesize_walk_kinematics(
                    phase,
                    if is_left { 115.0 } else { 155.0 },
                    if is_left { -55.0 } else { -75.0 },
                    if is_left { 0.45 } else { 0.70 },
                    0.0,
                    bias,
                )
            }
            // Muscle game hold-and-return waveforms (6 s cycle: 0..1.2s rest, 1.2..4.0s hold target, 4.0..6.0s return)
            SimulatorScenario::WateringTrunkLean if pos == BodyPosition::Trunk => {
                tilt_wave(t_s, 33.0, 6.0, bias)
            }
            SimulatorScenario::MarbleTrunk2d if pos == BodyPosition::Trunk => {
                // Smoothly visits forward, right, left, back around 11 deg (~0.61 normalized reach)
                let seg = ((t_s / 6.0).floor() as usize) % 6;
                let angles_deg = [90.0_f64, 0.0, 180.0, 45.0, 135.0, 270.0];
                let a = angles_deg[seg].to_radians();
                let u = trapezoid_envelope((t_s % 6.0) / 6.0);
                let mag_deg = if seg == 5 { 8.5 } else { 11.0 } * u;
                let side_r = (mag_deg * a.cos()).to_radians();
                let fwd_r = (mag_deg * a.sin()).to_radians();
                let ax = -fwd_r.sin();
                let ay = side_r.sin();
                let az = (1.0 - ax * ax - ay * ay).max(0.1).sqrt();
                ([ax, ay, az], bias)
            }
            SimulatorScenario::SunriseSitToStand if pos == BodyPosition::RightThigh => {
                tilt_wave(t_s, 85.0, 6.5, bias)
            }
            SimulatorScenario::LanternKneeExt if pos == BodyPosition::RightShank => {
                tilt_wave(t_s, 72.0, 6.0, bias)
            }
            SimulatorScenario::BellHamstringCurl if pos == BodyPosition::RightShank => {
                tilt_wave(t_s, 78.0, 5.5, bias)
            }
            SimulatorScenario::MarchAlternating
                if matches!(pos, BodyPosition::LeftThigh | BodyPosition::RightThigh) =>
            {
                let period = 3.2; // 1.6s per alternating beat
                let offset = if pos == BodyPosition::LeftThigh {
                    0.0
                } else {
                    1.6
                };
                let phase = ((t_s + offset) % period) / period;
                let deg = if (0.15..0.45).contains(&phase) {
                    58.0 * (PI * (phase - 0.15) / 0.30).sin()
                } else {
                    0.0
                };
                let r = deg.to_radians();
                ([-r.sin(), 0.0, r.cos()], bias)
            }
            SimulatorScenario::MangoHeelRaise
                if matches!(pos, BodyPosition::LeftFoot | BodyPosition::RightFoot) =>
            {
                tilt_wave(t_s, 21.0, 5.5, bias)
            }
            SimulatorScenario::BridgeToeRaise if pos == BodyPosition::RightFoot => {
                tilt_wave(t_s, 20.0, 5.5, bias)
            }
            _ => ([0.0, 0.0, 1.0], bias),
        }
    }
}

fn trapezoid_envelope(u: f64) -> f64 {
    if u < 0.15 {
        0.0
    } else if u < 0.30 {
        (u - 0.15) / 0.15
    } else if u < 0.68 {
        1.0
    } else if u < 0.85 {
        1.0 - (u - 0.68) / 0.17
    } else {
        0.0
    }
}

fn tilt_wave(t_s: f64, peak_deg: f64, period_s: f64, bias: [f64; 3]) -> ([f64; 3], [f64; 3]) {
    let env = trapezoid_envelope((t_s % period_s) / period_s);
    let r = (peak_deg * env).to_radians();
    ([-r.sin(), 0.0, r.cos()], bias)
}

fn synthesize_walk_kinematics(
    phase: f64,
    swing_peak_dps: f64,
    hs_peak_dps: f64,
    lin_amp_g: f64,
    yaw_dps: f64,
    bias: [f64; 3],
) -> ([f64; 3], [f64; 3]) {
    let (gx, ay_dyn, az_dyn) = if phase < 0.08 {
        let u = phase / 0.08;
        (
            hs_peak_dps * (PI * u).sin(),
            -0.35 * (PI * u).sin(),
            0.45 * (PI * u).sin(),
        )
    } else if phase < 0.56 {
        (2.0 * (2.0 * PI * phase).sin(), 0.0, 0.0)
    } else if phase < 0.66 {
        let u = (phase - 0.56) / 0.10;
        (
            -65.0 * (PI * u).sin(),
            0.25 * (PI * u).sin(),
            -0.15 * (PI * u).sin(),
        )
    } else {
        let u = (phase - 0.66) / 0.34;
        (
            swing_peak_dps * (PI * u).sin(),
            -lin_amp_g * (2.0 * PI * u).sin(),
            0.55 * lin_amp_g * (2.0 * PI * u).sin(),
        )
    };

    let pitch_rad = (22.0 * (2.0 * PI * phase).sin()).to_radians();
    let ay = -pitch_rad.sin() + ay_dyn;
    let az = pitch_rad.cos() + az_dyn;
    ([0.0, ay, az], [gx + bias[0], bias[1], yaw_dps + bias[2]])
}

#[inline]
fn to_i16(v: f64) -> i16 {
    v.round().clamp(f64::from(i16::MIN), f64::from(i16::MAX)) as i16
}

#[cfg(test)]
mod tests {
    use super::*;
    use stepd_imu::{decode_mg24_data, decode_mg24_status, ForcePlateReassembler};

    #[test]
    fn simulator_emits_valid_mg24_data_status_and_force_frames() {
        let mut sim = ImuSimulator::new(SimulatorScenario::NormalWalk);
        let mut reassembler = ForcePlateReassembler::new();
        let mut force_count = 0;

        for tick in 0..25 {
            let (data, status, force_chunks) = sim.step_10ms();
            assert_eq!(data.len(), 7);
            for (_, bytes) in data {
                let pkt = decode_mg24_data(&bytes).expect("sim MG24 DATA must pass CRC-16");
                assert_eq!(pkt.samples.len(), 1);
            }
            if tick == 0 {
                assert_eq!(status.len(), 7);
                for (_, sb) in status {
                    let st = decode_mg24_status(&sb).expect("sim MG24 STATUS must pass CRC-16");
                    assert_eq!(st.battery_pct, 88);
                }
            }
            for chunk in force_chunks {
                for res in reassembler.push_chunk(&chunk) {
                    assert!(res.is_ok());
                    force_count += 1;
                }
            }
        }
        assert_eq!(force_count, 2);
    }
}

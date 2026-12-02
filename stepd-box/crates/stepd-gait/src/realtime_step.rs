use std::collections::VecDeque;
use stepd_core::{FusedImuSample, SensorMount, DEG_TO_RAD};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GaitPhase {
    Stance,
    Swing,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum StepEventKind {
    ToeOff,
    HeelStrike,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RealtimeStepOutput {
    pub phase: GaitPhase,
    pub event: Option<StepEventKind>,
    pub event_timestamp_ms: f64,
    pub lift_cm: f64,
    pub gyro_norm_rads: f64,
    pub tilt_rate_rads2: f64,
    pub stability_score: f64,
}

/// Unified real-time Stance/Swing FSM + ZUPT vertical lift estimator.
///
/// Replaces both legacy `RealtimeStepDetector` and `GatewayLiftEstimator` while fixing:
/// - Uses bias-corrected gyro from `FusedImuSample` (never gets stuck due to DC gyro bias).
/// - Adds a 2.5 s max-swing watchdog to prevent permanent swing lock.
/// - Reduces post-landing cooldown from 800 ms (which broke normal >100 spm walking) to 220 ms.
#[derive(Debug, Clone)]
pub struct RealtimeStepLiftTracker {
    mount: SensorMount,
    phase: GaitPhase,
    phase_entered_ms: f64,
    last_stance_entry_ms: f64,
    swing_peak_gyro: f64,
    toe_off_confirm: u8,
    heel_strike_confirm: u8,
    gyro_history: VecDeque<(f64, f64)>, // (timestamp_ms, gyro_norm_rads)
    vel_z: f64,
    pos_z: f64,
    stance_accel_bias_z: f64,
    stance_bias_samples: u64,
}

impl RealtimeStepLiftTracker {
    pub fn new(mount: SensorMount) -> Self {
        Self {
            mount,
            phase: GaitPhase::Stance,
            phase_entered_ms: 0.0,
            last_stance_entry_ms: -10_000.0,
            swing_peak_gyro: 0.0,
            toe_off_confirm: 0,
            heel_strike_confirm: 0,
            gyro_history: VecDeque::with_capacity(8),
            vel_z: 0.0,
            pos_z: 0.0,
            stance_accel_bias_z: 0.0,
            stance_bias_samples: 0,
        }
    }

    pub fn reset(&mut self) {
        *self = Self::new(self.mount);
    }

    pub fn update(&mut self, sample: &FusedImuSample) -> RealtimeStepOutput {
        let t_ms = sample.raw.timestamp_ms;
        let gyro_norm = sample.gyro_corrected_dps.norm() * DEG_TO_RAD;

        self.gyro_history.push_back((t_ms, gyro_norm));
        if self.gyro_history.len() > 5 {
            self.gyro_history.pop_front();
        }
        let tilt_rate = if self.gyro_history.len() >= 2 {
            let (t0, g0) = self.gyro_history.front().copied().unwrap();
            let dt = ((t_ms - t0) / 1000.0).max(0.005);
            (gyro_norm - g0) / dt
        } else {
            0.0
        };

        let (gyro_thresh, tilt_thresh, min_to_gyro, min_peak_gyro, max_swing_z) = match self.mount {
            SensorMount::Shank => (0.18, 1.4, 0.22, 0.45, 0.22),
            _ => (0.20, 2.5, 0.25, 0.50, 0.28),
        };

        let mut event = None;
        let phase_dur_s = ((t_ms - self.phase_entered_ms) / 1000.0).max(0.0);

        match self.phase {
            GaitPhase::Stance => {
                // ZUPT reset in stance + adaptive vertical accel bias tracking.
                self.vel_z = 0.0;
                self.pos_z = 0.0;
                self.stance_bias_samples += 1;
                let alpha = (1.0 / self.stance_bias_samples as f64).max(0.02);
                self.stance_accel_bias_z +=
                    (sample.linear_accel_world_mps2.z - self.stance_accel_bias_z) * alpha;

                let cooldown_ok = (t_ms - self.last_stance_entry_ms) >= 220.0;
                if cooldown_ok
                    && phase_dur_s >= 0.08
                    && tilt_rate > tilt_thresh
                    && gyro_norm >= min_to_gyro
                {
                    self.toe_off_confirm += 1;
                    if self.toe_off_confirm >= 2 {
                        self.phase = GaitPhase::Swing;
                        self.phase_entered_ms = t_ms;
                        self.swing_peak_gyro = gyro_norm;
                        self.toe_off_confirm = 0;
                        self.heel_strike_confirm = 0;
                        event = Some(StepEventKind::ToeOff);
                    }
                } else {
                    self.toe_off_confirm = 0;
                }
            }
            GaitPhase::Swing => {
                if gyro_norm > self.swing_peak_gyro {
                    self.swing_peak_gyro = gyro_norm;
                }

                // Vertical lift ZUPT integration with deadband.
                let az_biased = sample.linear_accel_world_mps2.z - self.stance_accel_bias_z;
                let az_eff = if az_biased.abs() <= 0.30 {
                    0.0
                } else {
                    az_biased
                };
                let v_prev = self.vel_z;
                self.vel_z += az_eff * sample.dt_s;
                self.pos_z = (self.pos_z + 0.5 * (v_prev + self.vel_z) * sample.dt_s)
                    .clamp(0.0, max_swing_z);
                if self.pos_z <= 0.0 && self.vel_z < 0.0 {
                    self.vel_z = 0.0;
                }

                let watchdog_timeout = phase_dur_s >= 2.5;
                let normal_landing = phase_dur_s >= 0.16
                    && self.swing_peak_gyro >= min_peak_gyro
                    && gyro_norm < gyro_thresh;

                if normal_landing {
                    self.heel_strike_confirm += 1;
                } else {
                    self.heel_strike_confirm = 0;
                }

                if self.heel_strike_confirm >= 3 || watchdog_timeout {
                    self.phase = GaitPhase::Stance;
                    self.phase_entered_ms = t_ms;
                    self.last_stance_entry_ms = t_ms;
                    self.heel_strike_confirm = 0;
                    self.vel_z = 0.0;
                    self.pos_z = 0.0;
                    if !watchdog_timeout {
                        event = Some(StepEventKind::HeelStrike);
                    }
                }
            }
        }

        let stability_score = (100.0 - (gyro_norm * 25.0).min(100.0)).clamp(0.0, 100.0);
        RealtimeStepOutput {
            phase: self.phase,
            event,
            event_timestamp_ms: t_ms,
            lift_cm: self.pos_z * 100.0,
            gyro_norm_rads: gyro_norm,
            tilt_rate_rads2: tilt_rate,
            stability_score,
        }
    }
}

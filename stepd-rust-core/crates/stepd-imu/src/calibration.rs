#[cfg(not(target_arch = "wasm32"))]
use chrono::Utc;
use std::collections::BTreeMap;
use stepd_core::{
    BodyPosition, CalibrationProfile, CalibrationProgress, ImuSample, StepdError, StepdResult, Vec3,
};

pub const CALIBRATION_DURATION_MS: u64 = 3000;
pub const CALIBRATION_MIN_SAMPLES: usize = 200;
pub const CALIBRATION_MAX_GYRO_STD_DPS: f64 = 8.0;
pub const CALIBRATION_MIN_ACCEL_G: f64 = 0.88;
pub const CALIBRATION_MAX_ACCEL_G: f64 = 1.12;

#[derive(Debug, Default)]
struct SensorCalBuffer {
    device_id: String,
    gx: Vec<f64>,
    gy: Vec<f64>,
    gz: Vec<f64>,
    ax_sum: f64,
    ay_sum: f64,
    az_sum: f64,
    norm_sum: f64,
}

/// Stand-still calibrator that captures gyro bias (per-axis median) and rest gravity
/// across ALL connected IMU positions (thigh, shank, and foot — fixing legacy shank-only limit).
#[derive(Debug)]
pub struct StandStillCalibrator {
    started_at_ms: u64,
    duration_ms: u64,
    min_samples: usize,
    shank_length_m: f64,
    buffers: BTreeMap<BodyPosition, SensorCalBuffer>,
}

impl StandStillCalibrator {
    pub fn new(started_at_ms: u64, shank_length_m: f64) -> Self {
        Self {
            started_at_ms,
            duration_ms: CALIBRATION_DURATION_MS,
            min_samples: CALIBRATION_MIN_SAMPLES,
            shank_length_m,
            buffers: BTreeMap::new(),
        }
    }

    pub fn with_thresholds(mut self, duration_ms: u64, min_samples: usize) -> Self {
        self.duration_ms = duration_ms.max(500);
        self.min_samples = min_samples.max(20);
        self
    }

    pub fn ingest(&mut self, device_id: &str, sample: &ImuSample) {
        if sample.position == BodyPosition::ForcePlate {
            return;
        }
        let buf = self
            .buffers
            .entry(sample.position)
            .or_insert_with(|| SensorCalBuffer {
                device_id: device_id.to_string(),
                ..Default::default()
            });
        buf.gx.push(sample.gyro_dps.x);
        buf.gy.push(sample.gyro_dps.y);
        buf.gz.push(sample.gyro_dps.z);
        buf.ax_sum += sample.accel_g.x;
        buf.ay_sum += sample.accel_g.y;
        buf.az_sum += sample.accel_g.z;
        buf.norm_sum += sample.accel_g.norm();
    }

    pub fn progress(&self, now_ms: u64) -> CalibrationProgress {
        let elapsed = now_ms.saturating_sub(self.started_at_ms);
        let pct = ((elapsed as f64 / self.duration_ms as f64) * 100.0).clamp(0.0, 100.0);
        let remaining_ms = self.duration_ms.saturating_sub(elapsed);
        let sensors_ready = self
            .buffers
            .iter()
            .filter(|(_, b)| b.gx.len() >= 10)
            .map(|(pos, _)| *pos)
            .collect();
        CalibrationProgress {
            active: elapsed < self.duration_ms,
            progress_pct: pct,
            remaining_ms,
            sensors_ready,
            error: None,
        }
    }

    pub fn is_complete(&self, now_ms: u64) -> bool {
        now_ms.saturating_sub(self.started_at_ms) >= self.duration_ms
    }

    pub fn finalize(&self) -> StepdResult<Vec<CalibrationProfile>> {
        if self.buffers.is_empty() {
            return Err(StepdError::CalibrationFailed(
                "no IMU samples received during stand-still calibration".to_string(),
            ));
        }

        let mut profiles = Vec::new();
        let mut errors = Vec::new();
        #[cfg(not(target_arch = "wasm32"))]
        let now_str = Utc::now().to_rfc3339();
        #[cfg(target_arch = "wasm32")]
        let now_str = String::from("wasm");

        for (&position, buf) in &self.buffers {
            let n = buf.gx.len();
            if n < self.min_samples {
                errors.push(format!(
                    "{}: insufficient samples ({n} < {})",
                    position.display_name_en(),
                    self.min_samples
                ));
                continue;
            }

            let std_x = sample_std(&buf.gx);
            let std_y = sample_std(&buf.gy);
            let std_z = sample_std(&buf.gz);
            let max_std = std_x.max(std_y).max(std_z);
            if max_std > CALIBRATION_MAX_GYRO_STD_DPS {
                errors.push(format!(
                    "{}: too much movement during calibration (gyro std {:.1} dps > {:.1})",
                    position.display_name_en(),
                    max_std,
                    CALIBRATION_MAX_GYRO_STD_DPS
                ));
                continue;
            }

            let accel_norm_mean_g = buf.norm_sum / n as f64;
            if !(CALIBRATION_MIN_ACCEL_G..=CALIBRATION_MAX_ACCEL_G).contains(&accel_norm_mean_g) {
                errors.push(format!(
                    "{}: abnormal gravity magnitude ({accel_norm_mean_g:.2}g)",
                    position.display_name_en()
                ));
                continue;
            }

            let gyro_bias_dps = Vec3::new(median(&buf.gx), median(&buf.gy), median(&buf.gz));
            let gravity_rest_g = Vec3::new(
                buf.ax_sum / n as f64,
                buf.ay_sum / n as f64,
                buf.az_sum / n as f64,
            );

            profiles.push(CalibrationProfile {
                position,
                device_id: buf.device_id.clone(),
                gyro_bias_dps,
                gravity_rest_g,
                accel_norm_mean_g,
                max_gyro_std_dps: max_std,
                sample_count: n,
                shank_length_m: self.shank_length_m,
                calibrated_at_rfc3339: now_str.clone(),
            });
        }

        if profiles.is_empty() {
            return Err(StepdError::CalibrationFailed(errors.join("; ")));
        }

        Ok(profiles)
    }
}

pub fn median(values: &[f64]) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    let mut sorted = values.to_vec();
    sorted.sort_by(|a, b| a.total_cmp(b));
    let mid = sorted.len() / 2;
    if sorted.len().is_multiple_of(2) {
        0.5 * (sorted[mid - 1] + sorted[mid])
    } else {
        sorted[mid]
    }
}

pub fn sample_std(values: &[f64]) -> f64 {
    if values.len() < 2 {
        return 0.0;
    }
    let mean = values.iter().sum::<f64>() / values.len() as f64;
    let var = values
        .iter()
        .map(|v| {
            let d = v - mean;
            d * d
        })
        .sum::<f64>()
        / (values.len() - 1) as f64;
    var.sqrt()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn calibrates_stationary_sensor_and_rejects_moving_sensor() {
        let mut cal = StandStillCalibrator::new(0, 0.42);
        for i in 0..300u32 {
            let s = ImuSample {
                position: BodyPosition::LeftShank,
                timestamp_ms: i as f64 * 10.0,
                host_timestamp_ms: i as f64 * 10.0,
                epoch: 1,
                seq: i,
                backlog: false,
                accel_g: Vec3::new(0.01, -0.02, 1.0),
                gyro_dps: Vec3::new(1.5, -0.8, 0.3),
            };
            cal.ingest("dev-l-shank", &s);
        }
        let profiles = cal.finalize().expect("stationary calibration should succeed");
        assert_eq!(profiles.len(), 1);
        assert!((profiles[0].gyro_bias_dps.x - 1.5).abs() < 1e-6);

        let mut noisy = StandStillCalibrator::new(0, 0.42);
        for i in 0..300u32 {
            let swing = if i.is_multiple_of(2) { 40.0 } else { -40.0 };
            let s = ImuSample {
                position: BodyPosition::RightShank,
                timestamp_ms: i as f64 * 10.0,
                host_timestamp_ms: i as f64 * 10.0,
                epoch: 1,
                seq: i,
                backlog: false,
                accel_g: Vec3::new(0.0, 0.0, 1.0),
                gyro_dps: Vec3::new(swing, 0.0, 0.0),
            };
            noisy.ingest("dev-r-shank", &s);
        }
        assert!(noisy.finalize().is_err());
    }
}

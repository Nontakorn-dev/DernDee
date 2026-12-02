use crate::tilt::TiltTracker;
use stepd_core::{
    BodyPosition, FusedImuSample, ImuSample, Quaternion, SensorMount, Vec3, DEG_TO_RAD,
    GRAVITY_MPS2,
};

/// Remaps raw sensor axes into the tracker frame (identity for MG24 per `walkSample.js`).
#[inline]
pub fn remap_to_tracker_frame(_mount: SensorMount, raw: Vec3) -> Vec3 {
    raw
}

/// Unified per-sensor orientation engine combining:
/// 1. Gravity-initialized Adaptive Madgwick AHRS (for Free Walk yaw turnaround & 3D gait)
/// 2. `TiltTracker` gravity-vector complementary filter (for MG24 9 Muscle Games single-segment tilt & 2D lean)
#[derive(Debug, Clone)]
pub struct AdaptiveMadgwickAhrs {
    position: BodyPosition,
    base_beta: f64,
    gyro_bias_dps: Vec3,
    quaternion: Quaternion,
    initialized: bool,
    last_timestamp_ms: Option<f64>,
    pub tilt: TiltTracker,
}

impl AdaptiveMadgwickAhrs {
    pub fn new(position: BodyPosition) -> Self {
        Self {
            position,
            base_beta: 0.08,
            gyro_bias_dps: Vec3::ZERO,
            quaternion: Quaternion::IDENTITY,
            initialized: false,
            last_timestamp_ms: None,
            tilt: TiltTracker::new(),
        }
    }

    pub fn set_gyro_bias_dps(&mut self, bias: Vec3) {
        self.gyro_bias_dps = bias;
    }

    pub fn start_neutral_capture(&mut self, seconds: f64) {
        self.tilt.start_neutral_capture(seconds);
    }

    pub fn resync(&mut self) {
        self.tilt.resync();
        self.last_timestamp_ms = None;
    }

    pub fn reset(&mut self) {
        self.quaternion = Quaternion::IDENTITY;
        self.initialized = false;
        self.last_timestamp_ms = None;
        self.tilt = TiltTracker::new();
    }

    pub fn update(&mut self, sample: ImuSample) -> FusedImuSample {
        let dt_s = match self.last_timestamp_ms {
            Some(prev) => {
                let raw_dt = (sample.timestamp_ms - prev) / 1000.0;
                if raw_dt > 0.0 && raw_dt <= 0.45 {
                    raw_dt
                } else {
                    0.01
                }
            }
            None => 0.01,
        };
        self.last_timestamp_ms = Some(sample.timestamp_ms);

        let gyro_corrected_dps = sample.gyro_dps - self.gyro_bias_dps;
        let mount = self.position.mount();

        let accel_t = remap_to_tracker_frame(mount, sample.accel_g);
        let gyro_rad = remap_to_tracker_frame(mount, gyro_corrected_dps).scale(DEG_TO_RAD);

        if !self.initialized {
            if accel_t.norm() >= 0.2 {
                self.quaternion = Quaternion::from_gravity(accel_t);
                self.initialized = true;
            }
        } else {
            self.step_madgwick(accel_t, gyro_rad, dt_s);
        }

        let (segment_tilt_deg, segment_lean_deg) =
            self.tilt.update(sample.accel_g, gyro_corrected_dps, dt_s);

        let accel_mps2 = accel_t.scale(GRAVITY_MPS2);
        let accel_world = self.quaternion.rotate_vec(accel_mps2);
        let linear_accel_world_mps2 =
            Vec3::new(accel_world.x, accel_world.y, accel_world.z - GRAVITY_MPS2);

        FusedImuSample {
            raw: sample,
            gyro_corrected_dps,
            orientation: self.quaternion,
            euler: self.quaternion.to_euler_deg(),
            gravity_sensor: self.quaternion.gravity_in_sensor_frame(),
            linear_accel_world_mps2,
            segment_tilt_deg,
            segment_lean_deg,
            dt_s,
        }
    }

    fn step_madgwick(&mut self, accel_g: Vec3, gyro_rad: Vec3, dt_s: f64) {
        let q = self.quaternion;

        let mut q_dot_w = 0.5 * (-q.x * gyro_rad.x - q.y * gyro_rad.y - q.z * gyro_rad.z);
        let mut q_dot_x = 0.5 * (q.w * gyro_rad.x + q.y * gyro_rad.z - q.z * gyro_rad.y);
        let mut q_dot_y = 0.5 * (q.w * gyro_rad.y - q.x * gyro_rad.z + q.z * gyro_rad.x);
        let mut q_dot_z = 0.5 * (q.w * gyro_rad.z + q.x * gyro_rad.y - q.y * gyro_rad.x);

        let norm = accel_g.norm();
        if norm > 0.2 {
            let err_g = (norm - 1.0).abs();
            let gain_scale = if err_g <= 0.12 {
                1.0
            } else if err_g >= 0.60 {
                0.0
            } else {
                1.0 - (err_g - 0.12) / 0.48
            };
            let beta = self.base_beta * gain_scale;

            if beta > 1e-6 {
                let ax = accel_g.x / norm;
                let ay = accel_g.y / norm;
                let az = accel_g.z / norm;

                let f1 = 2.0 * (q.x * q.z - q.w * q.y) - ax;
                let f2 = 2.0 * (q.w * q.x + q.y * q.z) - ay;
                let f3 = 2.0 * (0.5 - q.x * q.x - q.y * q.y) - az;

                let s0 = -2.0 * q.y * f1 + 2.0 * q.x * f2;
                let s1 = 2.0 * q.z * f1 + 2.0 * q.w * f2 - 4.0 * q.x * f3;
                let s2 = -2.0 * q.w * f1 + 2.0 * q.z * f2 - 4.0 * q.y * f3;
                let s3 = 2.0 * q.x * f1 + 2.0 * q.y * f2;

                let s_norm = (s0 * s0 + s1 * s1 + s2 * s2 + s3 * s3).sqrt();
                if s_norm > 1e-12 {
                    let inv = beta / s_norm;
                    q_dot_w -= s0 * inv;
                    q_dot_x -= s1 * inv;
                    q_dot_y -= s2 * inv;
                    q_dot_z -= s3 * inv;
                }
            }
        }

        self.quaternion = Quaternion::new(
            q.w + q_dot_w * dt_s,
            q.x + q_dot_x * dt_s,
            q.y + q_dot_y * dt_s,
            q.z + q_dot_z * dt_s,
        )
        .normalized();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(ts_ms: f64, accel_g: Vec3, gyro_dps: Vec3) -> ImuSample {
        ImuSample {
            position: BodyPosition::RightShank,
            timestamp_ms: ts_ms,
            host_timestamp_ms: ts_ms,
            epoch: 1,
            seq: (ts_ms / 10.0) as u32,
            backlog: false,
            accel_g,
            gyro_dps,
        }
    }

    #[test]
    fn stationary_ahrs_converges_and_gates_impact_spikes() {
        let mut ahrs = AdaptiveMadgwickAhrs::new(BodyPosition::RightShank);
        for i in 0..100 {
            ahrs.update(sample(i as f64 * 10.0, Vec3::new(0.0, 0.0, 1.0), Vec3::ZERO));
        }
        let after = ahrs.update(sample(1000.0, Vec3::new(5.0, 0.0, 1.0), Vec3::ZERO));
        assert!(after.euler.roll_deg.abs() < 0.5 && after.euler.pitch_deg.abs() < 0.5);
    }
}

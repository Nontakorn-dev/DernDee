use stepd_core::{Vec3, DEG_TO_RAD, RAD_TO_DEG};

/// Gravity-vector complementary filter matching `shared/sensor/orientation.js` (`TiltTracker`).
///
/// Propagates unit gravity `g` in the sensor frame with gyro (`dg/dt = -ω × g`),
/// pulls toward accelerometer direction only when `|‖a‖ - 1g| < 0.25g`, captures a 2 s
/// neutral pose `g0`, signs single-segment tilt via the first excursion `>= 8°`, and
/// splits trunk lean into `[side_deg, forward_deg]`.
#[derive(Debug, Clone)]
pub struct TiltTracker {
    tau_s: f64,
    learn_deg: f64,
    auto_init_neutral: bool,
    g: Option<Vec3>,
    g0: Option<Vec3>,
    axis: Option<Vec3>,
    capture_target_s: f64,
    capture_elapsed_s: f64,
    capture_sum: Vec3,
    capturing: bool,
    last_capture_completed: bool,
    last_tilt_deg: f64,
    last_lean_deg: [f64; 2],
}

impl Default for TiltTracker {
    fn default() -> Self {
        Self::new()
    }
}

impl TiltTracker {
    pub fn new() -> Self {
        Self::with_params(0.5, 8.0, true)
    }

    pub fn with_params(tau_s: f64, learn_deg: f64, auto_init_neutral: bool) -> Self {
        Self {
            tau_s: tau_s.max(0.01),
            learn_deg: learn_deg.max(0.1),
            auto_init_neutral,
            g: None,
            g0: None,
            axis: None,
            capture_target_s: 2.0,
            capture_elapsed_s: 0.0,
            capture_sum: Vec3::ZERO,
            capturing: false,
            last_capture_completed: false,
            last_tilt_deg: 0.0,
            last_lean_deg: [0.0, 0.0],
        }
    }

    pub fn is_calibrated(&self) -> bool {
        self.g0.is_some()
    }

    pub fn is_capturing(&self) -> bool {
        self.capturing
    }

    pub fn last_capture_completed(&self) -> bool {
        self.last_capture_completed
    }

    pub fn start_neutral_capture(&mut self, seconds: f64) {
        self.capture_target_s = seconds.max(0.01);
        self.capture_elapsed_s = 0.0;
        self.capture_sum = Vec3::ZERO;
        self.capturing = true;
        self.last_capture_completed = false;
    }

    pub fn set_neutral(&mut self, g0: Vec3) {
        self.g0 = g0.normalized();
        self.axis = None;
        self.capturing = false;
    }

    pub fn set_axis(&mut self, axis: Option<Vec3>) {
        self.axis = axis.and_then(|v| v.normalized());
    }

    /// Re-seed gravity from next accel sample on stream restart while keeping `g0` and `axis`.
    pub fn resync(&mut self) {
        self.g = None;
    }

    pub fn update(&mut self, accel_g: Vec3, gyro_dps: Vec3, dt_s: f64) -> (f64, [f64; 2]) {
        self.last_capture_completed = false;
        let am = accel_g.norm();
        match self.g {
            None => {
                self.g = Some(if am > 0.2 {
                    accel_g.normalized().unwrap_or(Vec3::new(0.0, 0.0, 1.0))
                } else {
                    Vec3::new(0.0, 0.0, 1.0)
                });
            }
            Some(mut g) if dt_s > 0.0 && dt_s < 0.5 => {
                let w = gyro_dps.scale(DEG_TO_RAD);
                let c = w.cross(g);
                g = Vec3::new(g.x - c.x * dt_s, g.y - c.y * dt_s, g.z - c.z * dt_s)
                    .normalized()
                    .unwrap_or(g);

                let trust = (1.0 - (am - 1.0).abs() * 4.0).max(0.0);
                if trust > 0.0 && am > 0.2 {
                    let k = ((dt_s / self.tau_s) * trust).min(1.0);
                    if let Some(an) = accel_g.normalized() {
                        g = Vec3::new(
                            g.x + (an.x - g.x) * k,
                            g.y + (an.y - g.y) * k,
                            g.z + (an.z - g.z) * k,
                        )
                        .normalized()
                        .unwrap_or(g);
                    }
                }
                self.g = Some(g);
            }
            _ => {}
        }

        if self.capturing && dt_s > 0.0 && dt_s < 0.5 {
            if let Some(g) = self.g {
                self.capture_sum = self.capture_sum + g;
                self.capture_elapsed_s += dt_s;
                if self.capture_elapsed_s >= self.capture_target_s {
                    if let Some(g0) = self.capture_sum.normalized() {
                        self.set_neutral(g0);
                        self.last_capture_completed = true;
                    }
                }
            }
        }

        // Auto-initialize neutral pose if enabled and never captured yet.
        if self.auto_init_neutral && self.g0.is_none() && !self.capturing {
            if let Some(g) = self.g {
                self.g0 = Some(g);
            }
        }

        self.last_tilt_deg = self.compute_tilt();
        self.last_lean_deg = self.compute_lean();
        (self.last_tilt_deg, self.last_lean_deg)
    }

    pub fn tilt_deg(&self) -> f64 {
        self.last_tilt_deg
    }

    pub fn lean_deg(&self) -> [f64; 2] {
        self.last_lean_deg
    }

    fn compute_tilt(&mut self) -> f64 {
        let (Some(g), Some(g0)) = (self.g, self.g0) else {
            return 0.0;
        };
        let ang = g.dot(g0).clamp(-1.0, 1.0).acos() * RAD_TO_DEG;
        let ax = g0.cross(g);
        if self.axis.is_none() && ang >= self.learn_deg {
            self.axis = ax.normalized();
        }
        match self.axis {
            Some(a) if ax.dot(a) < 0.0 => -ang,
            _ => ang,
        }
    }

    fn compute_lean(&self) -> [f64; 2] {
        let (Some(g), Some(g0)) = (self.g, self.g0) else {
            return [0.0, 0.0];
        };
        // Project sensor +X orthogonal to g0 (trunk anterior axis).
        let fx_raw = Vec3::new(1.0 - g0.x * g0.x, -g0.x * g0.y, -g0.x * g0.z);
        let Some(fx) = fx_raw.normalized() else {
            return [0.0, 0.0];
        };
        let sx = g0.cross(fx);
        let up = g.dot(g0);
        let side_deg = g.dot(sx).atan2(up) * RAD_TO_DEG;
        let fwd_deg = (-g.dot(fx)).atan2(up) * RAD_TO_DEG;
        [side_deg, fwd_deg]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tilt_tracker_captures_neutral_and_measures_30_deg_tilt() {
        let mut tt = TiltTracker::new();
        tt.start_neutral_capture(0.5);
        for _ in 0..30 {
            tt.update(Vec3::new(0.0, 0.0, 1.0), Vec3::ZERO, 0.02);
        }
        assert!(tt.is_calibrated());
        assert!(tt.tilt_deg().abs() < 0.5);

        let rad = 30.0_f64.to_radians();
        for _ in 0..200 {
            tt.update(Vec3::new(-rad.sin(), 0.0, rad.cos()), Vec3::ZERO, 0.02);
        }
        assert!(
            (tt.tilt_deg() - 30.0).abs() < 2.0,
            "expected ~30 deg tilt, got {}",
            tt.tilt_deg()
        );
        let lean = tt.lean_deg();
        assert!(
            (lean[1] - 30.0).abs() < 2.0,
            "expected ~30 deg forward lean, got {:?}",
            lean
        );
    }
}

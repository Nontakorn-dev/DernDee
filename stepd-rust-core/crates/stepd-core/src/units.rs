use serde::{Deserialize, Serialize};
use std::f64::consts::PI;

pub const GRAVITY_MPS2: f64 = 9.80665;
pub const DEG_TO_RAD: f64 = PI / 180.0;
pub const RAD_TO_DEG: f64 = 180.0 / PI;

/// 3D vector in f64 (m/s^2, g, rad/s, deg/s, or meters depending on context).
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct Vec3 {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl Vec3 {
    pub const ZERO: Self = Self {
        x: 0.0,
        y: 0.0,
        z: 0.0,
    };

    #[inline]
    pub const fn new(x: f64, y: f64, z: f64) -> Self {
        Self { x, y, z }
    }

    #[inline]
    pub fn norm(self) -> f64 {
        (self.x * self.x + self.y * self.y + self.z * self.z).sqrt()
    }

    #[inline]
    pub fn normalized(self) -> Option<Self> {
        let n = self.norm();
        if n > 1e-12 && n.is_finite() {
            Some(Self::new(self.x / n, self.y / n, self.z / n))
        } else {
            None
        }
    }

    #[inline]
    pub fn dot(self, rhs: Self) -> f64 {
        self.x * rhs.x + self.y * rhs.y + self.z * rhs.z
    }

    #[inline]
    pub fn cross(self, rhs: Self) -> Self {
        Self {
            x: self.y * rhs.z - self.z * rhs.y,
            y: self.z * rhs.x - self.x * rhs.z,
            z: self.x * rhs.y - self.y * rhs.x,
        }
    }

    #[inline]
    pub fn scale(self, s: f64) -> Self {
        Self::new(self.x * s, self.y * s, self.z * s)
    }

    #[inline]
    #[allow(clippy::should_implement_trait)]
    pub fn add(self, rhs: Self) -> Self {
        self + rhs
    }

    #[inline]
    #[allow(clippy::should_implement_trait)]
    pub fn sub(self, rhs: Self) -> Self {
        self - rhs
    }
}

impl std::ops::Add for Vec3 {
    type Output = Self;
    #[inline]
    fn add(self, rhs: Self) -> Self {
        Self::new(self.x + rhs.x, self.y + rhs.y, self.z + rhs.z)
    }
}

impl std::ops::Sub for Vec3 {
    type Output = Self;
    #[inline]
    fn sub(self, rhs: Self) -> Self {
        Self::new(self.x - rhs.x, self.y - rhs.y, self.z - rhs.z)
    }
}

/// Unit quaternion representing orientation from sensor frame to world frame.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Quaternion {
    pub w: f64,
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl Default for Quaternion {
    fn default() -> Self {
        Self::IDENTITY
    }
}

impl Quaternion {
    pub const IDENTITY: Self = Self {
        w: 1.0,
        x: 0.0,
        y: 0.0,
        z: 0.0,
    };

    #[inline]
    pub const fn new(w: f64, x: f64, y: f64, z: f64) -> Self {
        Self { w, x, y, z }
    }

    #[inline]
    pub fn norm(self) -> f64 {
        (self.w * self.w + self.x * self.x + self.y * self.y + self.z * self.z).sqrt()
    }

    #[inline]
    pub fn normalized(self) -> Self {
        let n = self.norm();
        if n > 1e-12 && n.is_finite() {
            Self::new(self.w / n, self.x / n, self.y / n, self.z / n)
        } else {
            Self::IDENTITY
        }
    }

    #[inline]
    pub fn conjugate(self) -> Self {
        Self::new(self.w, -self.x, -self.y, -self.z)
    }

    /// Hamilton quaternion product `self ⊗ rhs`.
    #[inline]
    #[allow(clippy::should_implement_trait)]
    pub fn mul(self, rhs: Self) -> Self {
        self * rhs
    }
}

impl std::ops::Mul for Quaternion {
    type Output = Self;
    #[inline]
    fn mul(self, rhs: Self) -> Self {
        Self {
            w: self.w * rhs.w - self.x * rhs.x - self.y * rhs.y - self.z * rhs.z,
            x: self.w * rhs.x + self.x * rhs.w + self.y * rhs.z - self.z * rhs.y,
            y: self.w * rhs.y - self.x * rhs.z + self.y * rhs.w + self.z * rhs.x,
            z: self.w * rhs.z + self.x * rhs.y - self.y * rhs.x + self.z * rhs.w,
        }
    }
}

impl Quaternion {

    /// Rotate a 3D vector from sensor/body frame into world frame: `q ⊗ (0, v) ⊗ q*`.
    #[inline]
    pub fn rotate_vec(self, v: Vec3) -> Vec3 {
        let qv = Self::new(0.0, v.x, v.y, v.z);
        let r = self.mul(qv).mul(self.conjugate());
        Vec3::new(r.x, r.y, r.z)
    }

    /// Expected unit gravity direction in the sensor frame (matching Madgwick convention).
    #[inline]
    pub fn gravity_in_sensor_frame(self) -> Vec3 {
        Vec3::new(
            2.0 * (self.x * self.z - self.w * self.y),
            2.0 * (self.w * self.x + self.y * self.z),
            1.0 - 2.0 * (self.x * self.x + self.y * self.y),
        )
        .normalized()
        .unwrap_or(Vec3::new(0.0, 0.0, 1.0))
    }

    /// Extract aerospace ZYX Euler angles (roll, pitch, yaw) in degrees.
    #[inline]
    pub fn to_euler_deg(self) -> EulerDeg {
        let sinr_cosp = 2.0 * (self.w * self.x + self.y * self.z);
        let cosr_cosp = 1.0 - 2.0 * (self.x * self.x + self.y * self.y);
        let roll_deg = sinr_cosp.atan2(cosr_cosp) * RAD_TO_DEG;

        let sinp = (2.0 * (self.w * self.y - self.z * self.x)).clamp(-1.0, 1.0);
        let pitch_deg = sinp.asin() * RAD_TO_DEG;

        let siny_cosp = 2.0 * (self.w * self.z + self.x * self.y);
        let cosy_cosp = 1.0 - 2.0 * (self.y * self.y + self.z * self.z);
        let yaw_deg = siny_cosp.atan2(cosy_cosp) * RAD_TO_DEG;

        EulerDeg {
            roll_deg,
            pitch_deg,
            yaw_deg,
        }
    }

    /// Convert relative quaternion to axis-angle rotation vector (radians).
    pub fn to_rotation_vector_rad(self) -> Vec3 {
        let q = if self.w < 0.0 {
            Self::new(-self.w, -self.x, -self.y, -self.z)
        } else {
            self
        }
        .normalized();
        let v = Vec3::new(q.x, q.y, q.z);
        let v_norm = v.norm();
        if v_norm < 1e-9 {
            return Vec3::ZERO;
        }
        let angle = 2.0 * v_norm.atan2(q.w);
        v.scale(angle / v_norm)
    }

    /// Initialize roll/pitch orientation quaternion from an accelerometer gravity vector (yaw = 0).
    pub fn from_gravity(accel: Vec3) -> Self {
        let Some(a) = accel.normalized() else {
            return Self::IDENTITY;
        };
        let pitch = (-a.x).atan2((a.y * a.y + a.z * a.z).sqrt());
        let roll = a.y.atan2(a.z);
        let cr = (roll * 0.5).cos();
        let sr = (roll * 0.5).sin();
        let cp = (pitch * 0.5).cos();
        let sp = (pitch * 0.5).sin();
        Self::new(cr * cp, sr * cp, cr * sp, -sr * sp).normalized()
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct EulerDeg {
    pub roll_deg: f64,
    pub pitch_deg: f64,
    pub yaw_deg: f64,
}

/// Shortest signed angular difference `target - reference` wrapped to `(-180, 180]`.
#[inline]
pub fn wrap_angle_deg(mut deg: f64) -> f64 {
    while deg > 180.0 {
        deg -= 360.0;
    }
    while deg <= -180.0 {
        deg += 360.0;
    }
    deg
}

#[inline]
pub fn unwrap_delta_deg(reference: f64, target: f64) -> f64 {
    wrap_angle_deg(target - reference)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quaternion_from_gravity_upright_is_identity() {
        let q = Quaternion::from_gravity(Vec3::new(0.0, 0.0, 1.0));
        let e = q.to_euler_deg();
        assert!(e.roll_deg.abs() < 1e-6);
        assert!(e.pitch_deg.abs() < 1e-6);
        assert!(e.yaw_deg.abs() < 1e-6);
    }

    #[test]
    fn quaternion_rotation_preserves_norm() {
        let q = Quaternion::from_gravity(Vec3::new(0.3, -0.4, 0.86));
        let v = Vec3::new(1.0, 2.0, -3.0);
        let r = q.rotate_vec(v);
        assert!((r.norm() - v.norm()).abs() < 1e-9);
    }

    #[test]
    fn angle_wrapping_handles_boundaries() {
        assert!((unwrap_delta_deg(175.0, -175.0) - 10.0).abs() < 1e-9);
        assert!((unwrap_delta_deg(-175.0, 175.0) + 10.0).abs() < 1e-9);
    }
}

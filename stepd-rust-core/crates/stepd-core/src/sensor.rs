use crate::units::{EulerDeg, Quaternion, Vec3};
use serde::{Deserialize, Serialize};

/// StepD MG24 IMU BLE GATT Service UUID (`Hardware/xiao_mg24_imu`).
pub const MG24_SERVICE_UUID: &str = "5d3a0001-7b1e-4c2f-9a53-8e6f2b9c41d0";
/// MG24 DATA Notify Characteristic UUID (`0xD1` batched 6-axis + CRC-16).
pub const MG24_DATA_CHAR_UUID: &str = "5d3a0002-7b1e-4c2f-9a53-8e6f2b9c41d0";
/// MG24 CTRL Write / Write-Without-Response Characteristic UUID.
pub const MG24_CTRL_CHAR_UUID: &str = "5d3a0003-7b1e-4c2f-9a53-8e6f2b9c41d0";
/// MG24 STATUS Read / Notify Characteristic UUID (`0x51` 28 bytes + CRC-16).
pub const MG24_STATUS_CHAR_UUID: &str = "5d3a0004-7b1e-4c2f-9a53-8e6f2b9c41d0";

/// Force Plate BLE Nordic UART Service UUID (`StepDeeForce.ino`).
pub const FORCE_BLE_SERVICE_UUID: &str = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
/// Force Plate BLE TX Notify Characteristic UUID.
pub const FORCE_BLE_TX_CHAR_UUID: &str = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";

/// LSM6DS3TR-C default physical scaling (±8g at 0.244 mg/LSB, ±2000 dps at 70 mdps/LSB).
pub const MG24_DEFAULT_ACCEL_G_PER_LSB: f64 = 0.000244;
pub const MG24_DEFAULT_GYRO_DPS_PER_LSB: f64 = 0.070;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Side {
    Left,
    Right,
}

impl Side {
    pub fn short_code(self) -> &'static str {
        match self {
            Side::Left => "L",
            Side::Right => "R",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SensorMount {
    Trunk,
    Thigh,
    Shank,
    Foot,
    ForcePlate,
}

/// Canonical StepD sensor body positions matching MG24 NVM role IDs (1..=7) + Force Plate.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum BodyPosition {
    Trunk,
    LeftThigh,
    RightThigh,
    LeftShank,
    RightShank,
    LeftFoot,
    RightFoot,
    ForcePlate,
}

impl BodyPosition {
    pub const ALL_IMU: [BodyPosition; 7] = [
        BodyPosition::Trunk,
        BodyPosition::LeftThigh,
        BodyPosition::RightThigh,
        BodyPosition::LeftShank,
        BodyPosition::RightShank,
        BodyPosition::LeftFoot,
        BodyPosition::RightFoot,
    ];

    pub const ALL: [BodyPosition; 8] = [
        BodyPosition::Trunk,
        BodyPosition::LeftThigh,
        BodyPosition::RightThigh,
        BodyPosition::LeftShank,
        BodyPosition::RightShank,
        BodyPosition::LeftFoot,
        BodyPosition::RightFoot,
        BodyPosition::ForcePlate,
    ];

    /// MG24 protocol NVM role ID (0 = none, 1 = trunk, 2/3 = thigh L/R, 4/5 = shank L/R, 6/7 = foot L/R).
    pub fn mg24_role_id(self) -> u8 {
        match self {
            Self::Trunk => 1,
            Self::LeftThigh => 2,
            Self::RightThigh => 3,
            Self::LeftShank => 4,
            Self::RightShank => 5,
            Self::LeftFoot => 6,
            Self::RightFoot => 7,
            Self::ForcePlate => 0,
        }
    }

    pub fn from_mg24_role_id(id: u8) -> Option<Self> {
        match id {
            1 => Some(Self::Trunk),
            2 => Some(Self::LeftThigh),
            3 => Some(Self::RightThigh),
            4 => Some(Self::LeftShank),
            5 => Some(Self::RightShank),
            6 => Some(Self::LeftFoot),
            7 => Some(Self::RightFoot),
            _ => None,
        }
    }

    pub fn role_key(self) -> &'static str {
        match self {
            Self::Trunk => "trunk",
            Self::LeftThigh => "thighL",
            Self::RightThigh => "thighR",
            Self::LeftShank => "shankL",
            Self::RightShank => "shankR",
            Self::LeftFoot => "footL",
            Self::RightFoot => "footR",
            Self::ForcePlate => "forcePlate",
        }
    }

    pub fn expected_device_name(self) -> &'static str {
        match self {
            Self::Trunk => "StepD-Trunk",
            Self::LeftThigh => "StepD-L-Thigh",
            Self::RightThigh => "StepD-R-Thigh",
            Self::LeftShank => "StepD-L-Shank",
            Self::RightShank => "StepD-R-Shank",
            Self::LeftFoot => "StepD-L-Foot",
            Self::RightFoot => "StepD-R-Foot",
            Self::ForcePlate => "StepDee_Force",
        }
    }

    pub fn mount(self) -> SensorMount {
        match self {
            Self::Trunk => SensorMount::Trunk,
            Self::LeftThigh | Self::RightThigh => SensorMount::Thigh,
            Self::LeftShank | Self::RightShank => SensorMount::Shank,
            Self::LeftFoot | Self::RightFoot => SensorMount::Foot,
            Self::ForcePlate => SensorMount::ForcePlate,
        }
    }

    pub fn side(self) -> Option<Side> {
        match self {
            Self::LeftThigh | Self::LeftShank | Self::LeftFoot => Some(Side::Left),
            Self::RightThigh | Self::RightShank | Self::RightFoot => Some(Side::Right),
            Self::Trunk | Self::ForcePlate => None,
        }
    }

    pub fn display_name_en(self) -> &'static str {
        match self {
            Self::Trunk => "Trunk (Chest)",
            Self::LeftThigh => "Left Thigh",
            Self::RightThigh => "Right Thigh",
            Self::LeftShank => "Left Shank",
            Self::RightShank => "Right Shank",
            Self::LeftFoot => "Left Foot",
            Self::RightFoot => "Right Foot",
            Self::ForcePlate => "Force Plate",
        }
    }

    pub fn display_name_th(self) -> &'static str {
        match self {
            Self::Trunk => "ลำตัว (หน้าอก)",
            Self::LeftThigh => "ต้นขาซ้าย",
            Self::RightThigh => "ต้นขาขวา",
            Self::LeftShank => "หน้าแข้งซ้าย",
            Self::RightShank => "หน้าแข้งขวา",
            Self::LeftFoot => "หลังเท้าซ้าย",
            Self::RightFoot => "หลังเท้าขวา",
            Self::ForcePlate => "แผ่นวัดแรงกดเท้า",
        }
    }

    /// Resolve a role from advertised name when NVM role is not yet assigned.
    /// MG24 devices advertise as `StepD-XXXX` (role comes from STATUS NVM byte or saved binding).
    pub fn from_ble_name(name: &str) -> Option<Self> {
        let upper = name.trim().to_ascii_uppercase();
        if upper.is_empty() {
            return None;
        }
        if upper.starts_with("STEPDEE_FORCE") || upper.contains("FORCE_PLATE") {
            return Some(Self::ForcePlate);
        }
        if upper.contains("TRUNK") || upper.contains("CHEST") {
            return Some(Self::Trunk);
        }

        let is_left = upper.contains("_L_")
            || upper.contains("-L-")
            || upper.ends_with("_L")
            || upper.contains("LEFT")
            || upper.contains("L_THIGH")
            || upper.contains("L_SHANK")
            || upper.contains("L_FOOT");
        let is_right = upper.contains("_R_")
            || upper.contains("-R-")
            || upper.ends_with("_R")
            || upper.contains("RIGHT")
            || upper.contains("R_THIGH")
            || upper.contains("R_SHANK")
            || upper.contains("R_FOOT");

        if is_left == is_right {
            return None;
        }

        let is_thigh = upper.contains("THIGH");
        let is_shank = upper.contains("SHANK") || upper.contains("SHIN") || upper.contains("CALF");
        let is_foot = upper.contains("FOOT") || upper.contains("ANKLE");

        match (is_left, is_thigh, is_shank, is_foot) {
            (true, true, false, false) => Some(Self::LeftThigh),
            (false, true, false, false) => Some(Self::RightThigh),
            (true, false, true, false) => Some(Self::LeftShank),
            (false, false, true, false) => Some(Self::RightShank),
            (true, false, false, true) => Some(Self::LeftFoot),
            (false, false, false, true) => Some(Self::RightFoot),
            _ => None,
        }
    }
}

/// Physical-unit IMU sample from an MG24 node (or simulator) with monotonic sequence & time.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct ImuSample {
    pub position: BodyPosition,
    /// Device monotonic timestamp in milliseconds (from MG24 `t_ms` + sample index * period).
    pub timestamp_ms: f64,
    /// Host arrival monotonic timestamp in milliseconds.
    pub host_timestamp_ms: f64,
    pub epoch: u8,
    pub seq: u32,
    /// True if sample arrived from device backlog / retransmission (keeps filters continuous, does not drive live game).
    pub backlog: bool,
    /// Acceleration in g (`ax, ay, az`).
    pub accel_g: Vec3,
    /// Angular velocity in deg/s (`gx, gy, gz`).
    pub gyro_dps: Vec3,
}

/// Filtered & fused orientation + tilt + physical IMU sample emitted by `stepd-imu`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct FusedImuSample {
    pub raw: ImuSample,
    /// Bias-corrected angular velocity in deg/s.
    pub gyro_corrected_dps: Vec3,
    /// Full 3D orientation quaternion (used for Free Walk yaw turnaround & 3D kinematics).
    pub orientation: Quaternion,
    /// Euler angles (deg) derived from `orientation`.
    pub euler: EulerDeg,
    /// Estimated gravity unit vector in sensor frame.
    pub gravity_sensor: Vec3,
    /// Linear acceleration in world frame (m/s^2, gravity removed).
    pub linear_accel_world_mps2: Vec3,
    /// Signed single-segment tilt from 2 s neutral pose (deg, `TiltTracker` for Muscle Games).
    pub segment_tilt_deg: f64,
    /// 2D trunk lean `[side_deg, forward_deg]` from neutral pose (`TiltTracker` for Marble game).
    pub segment_lean_deg: [f64; 2],
    /// Actual sample interval (seconds).
    pub dt_s: f64,
}

/// Force plate telemetry sample (`stepdee.force.v1`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ForcePlateSample {
    pub device_id: String,
    pub boot_id: String,
    pub calibration_id: String,
    pub calibrated: bool,
    pub overload: bool,
    pub seq: u64,
    pub device_ms: u64,
    pub left_kg: f64,
    pub right_kg: f64,
    pub left_age_ms: u64,
    pub right_age_ms: u64,
}

/// Explicit per-sensor BLE connection state machine.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SensorConnectionState {
    Disconnected,
    Scanning,
    Connecting,
    Connected,
    Streaming,
    Reconnecting,
    Stale,
    Error,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SensorStatus {
    pub position: BodyPosition,
    pub device_id: Option<String>,
    pub device_name: String,
    pub state: SensorConnectionState,
    pub is_simulated: bool,
    pub rssi_dbm: Option<i16>,
    pub battery_mv: Option<u16>,
    pub battery_pct: Option<u8>,
    pub firmware_version: Option<u8>,
    pub odr_hz: f64,
    pub packet_rate_hz: f64,
    pub total_samples: u64,
    pub retransmitted_samples: u64,
    pub lost_samples: u64,
    pub crc_errors: u64,
    pub last_seen_ms: Option<u64>,
    pub reconnect_attempts: u32,
    pub calibrated: bool,
}

impl SensorStatus {
    pub fn disconnected(position: BodyPosition) -> Self {
        Self {
            position,
            device_id: None,
            device_name: position.expected_device_name().to_string(),
            state: SensorConnectionState::Disconnected,
            is_simulated: false,
            rssi_dbm: None,
            battery_mv: None,
            battery_pct: None,
            firmware_version: None,
            odr_hz: 0.0,
            packet_rate_hz: 0.0,
            total_samples: 0,
            retransmitted_samples: 0,
            lost_samples: 0,
            crc_errors: 0,
            last_seen_ms: None,
            reconnect_attempts: 0,
            calibrated: false,
        }
    }
}

/// Per-sensor stand-still calibration profile persisted by physical device ID + body position.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CalibrationProfile {
    pub position: BodyPosition,
    pub device_id: String,
    pub gyro_bias_dps: Vec3,
    pub gravity_rest_g: Vec3,
    pub accel_norm_mean_g: f64,
    pub max_gyro_std_dps: f64,
    pub sample_count: usize,
    pub shank_length_m: f64,
    pub calibrated_at_rfc3339: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mg24_role_roundtrip_and_strict_name_resolution() {
        for pos in BodyPosition::ALL_IMU {
            let id = pos.mg24_role_id();
            assert_eq!(BodyPosition::from_mg24_role_id(id), Some(pos));
        }
        assert_eq!(BodyPosition::from_mg24_role_id(0), None);
        assert_eq!(BodyPosition::from_ble_name("StepD-Trunk"), Some(BodyPosition::Trunk));
        assert_eq!(BodyPosition::from_ble_name("StepDee_Force_deadbeef"), Some(BodyPosition::ForcePlate));
        assert_eq!(BodyPosition::from_ble_name("StepD-A1B2"), None);
    }
}

use stepd_core::{
    BodyPosition, ImuSample, StepdError, StepdResult, Vec3, MG24_DEFAULT_ACCEL_G_PER_LSB,
    MG24_DEFAULT_GYRO_DPS_PER_LSB,
};

pub const TYPE_DATA: u8 = 0xD1;
pub const TYPE_STATUS: u8 = 0x51;
pub const HEADER_BYTES: usize = 12;
pub const SAMPLE_BYTES: usize = 12;
pub const CRC_BYTES: usize = 2;
pub const MAX_SAMPLES_PER_PACKET: usize = 19;
pub const STATUS_BYTES: usize = 28;

pub mod data_flag {
    pub const RETX: u8 = 0x01;
    pub const EPOCH_START: u8 = 0x02;
    pub const SENSOR_OVERRUN: u8 = 0x04;
    pub const BACKLOG: u8 = 0x08;
}

pub mod status_flag {
    pub const IMU_OK: u8 = 0x01;
    pub const LOW_BATT: u8 = 0x02;
    pub const SENSOR_OVERRUN: u8 = 0x04;
    pub const RING_OVERFLOW: u8 = 0x08;
    pub const BAD_CMD: u8 = 0x10;
    pub const MTU_TOO_SMALL: u8 = 0x20;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum Mg24State {
    Idle = 0,
    Streaming = 1,
    StoppedWithData = 2,
    ImuError = 3,
}

impl Mg24State {
    pub fn from_u8(v: u8) -> Self {
        match v {
            0 => Self::Idle,
            1 => Self::Streaming,
            2 => Self::StoppedWithData,
            _ => Self::ImuError,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum Mg24OdrCode {
    Hz26 = 1,
    Hz52 = 2,
    Hz104 = 3,
    Hz208 = 4,
}

impl Mg24OdrCode {
    pub fn from_u8(v: u8) -> Option<Self> {
        match v {
            1 => Some(Self::Hz26),
            2 => Some(Self::Hz52),
            3 => Some(Self::Hz104),
            4 => Some(Self::Hz208),
            _ => None,
        }
    }

    pub fn hz(self) -> f64 {
        match self {
            Self::Hz26 => 26.0,
            Self::Hz52 => 52.0,
            Self::Hz104 => 104.0,
            Self::Hz208 => 208.0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum Mg24Profile {
    Efficient = 0,
    Realtime = 1,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Mg24RawSample {
    pub ax: i16,
    pub ay: i16,
    pub az: i16,
    pub gx: i16,
    pub gy: i16,
    pub gz: i16,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mg24DataPacket {
    pub flags: u8,
    pub epoch: u8,
    pub seq: u32,
    pub t_ms: u32,
    pub samples: Vec<Mg24RawSample>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Mg24StatusPacket {
    pub state: Mg24State,
    pub epoch: u8,
    pub flags: u8,
    pub boot_id: u16,
    pub odr: u8,
    pub profile: u8,
    pub head_seq: u32,
    pub tail_seq: u32,
    pub lost_samples: u32,
    pub battery_mv: u16,
    pub battery_pct: u8,
    pub role: u8,
    pub full_scale: u8,
    pub fw_version: u8,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Mg24Scale {
    pub accel_g_per_lsb: f64,
    pub gyro_dps_per_lsb: f64,
}

impl Default for Mg24Scale {
    fn default() -> Self {
        Self {
            accel_g_per_lsb: MG24_DEFAULT_ACCEL_G_PER_LSB,
            gyro_dps_per_lsb: MG24_DEFAULT_GYRO_DPS_PER_LSB,
        }
    }
}

impl Mg24Scale {
    /// Decode LSM6DS3TR-C `full_scale` byte (high nibble accel ±2/4/8/16g, low nibble gyro 250/500/1000/2000 dps).
    pub fn from_code(code: u8) -> Self {
        let accel_g_per_lsb = match (code >> 4) & 0x0F {
            0 => 0.000061,
            1 => 0.000122,
            2 => 0.000244,
            3 => 0.000488,
            _ => MG24_DEFAULT_ACCEL_G_PER_LSB,
        };
        let gyro_dps_per_lsb = match code & 0x0F {
            0 => 0.00875,
            1 => 0.0175,
            2 => 0.035,
            3 => 0.070,
            _ => MG24_DEFAULT_GYRO_DPS_PER_LSB,
        };
        Self {
            accel_g_per_lsb,
            gyro_dps_per_lsb,
        }
    }
}

/// CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF, no reflection, no final XOR).
/// Matches `stepd::crc16` in `Hardware/xiao_mg24_imu/src/stepd_protocol.h`.
pub fn crc16_ccitt_false(data: &[u8]) -> u16 {
    let mut crc: u16 = 0xFFFF;
    for &b in data {
        crc ^= u16::from(b) << 8;
        for _ in 0..8 {
            if (crc & 0x8000) != 0 {
                crc = (crc << 1) ^ 0x1021;
            } else {
                crc <<= 1;
            }
        }
    }
    crc
}

pub fn decode_mg24_data(bytes: &[u8]) -> StepdResult<Mg24DataPacket> {
    if bytes.len() < HEADER_BYTES + SAMPLE_BYTES + CRC_BYTES {
        return Err(StepdError::InvalidPacketLength {
            expected: HEADER_BYTES + SAMPLE_BYTES + CRC_BYTES,
            actual: bytes.len(),
        });
    }
    if bytes[0] != TYPE_DATA {
        return Err(StepdError::InvalidPacketType {
            expected: TYPE_DATA,
            actual: bytes[0],
        });
    }
    let n = usize::from(bytes[3]);
    if n == 0 || n > MAX_SAMPLES_PER_PACKET {
        return Err(StepdError::InvalidInput(format!(
            "invalid MG24 sample count: {n}"
        )));
    }
    let expected_len = HEADER_BYTES + n * SAMPLE_BYTES + CRC_BYTES;
    if bytes.len() != expected_len {
        return Err(StepdError::InvalidPacketLength {
            expected: expected_len,
            actual: bytes.len(),
        });
    }
    let crc_offset = expected_len - CRC_BYTES;
    let expected_crc = u16::from_le_bytes([bytes[crc_offset], bytes[crc_offset + 1]]);
    let computed_crc = crc16_ccitt_false(&bytes[..crc_offset]);
    if expected_crc != computed_crc {
        return Err(StepdError::Crc16Mismatch {
            expected: expected_crc,
            computed: computed_crc,
        });
    }

    let flags = bytes[1];
    let epoch = bytes[2];
    let seq = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]);
    let t_ms = u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]);

    let mut samples = Vec::with_capacity(n);
    for i in 0..n {
        let base = HEADER_BYTES + i * SAMPLE_BYTES;
        samples.push(Mg24RawSample {
            ax: i16::from_le_bytes([bytes[base], bytes[base + 1]]),
            ay: i16::from_le_bytes([bytes[base + 2], bytes[base + 3]]),
            az: i16::from_le_bytes([bytes[base + 4], bytes[base + 5]]),
            gx: i16::from_le_bytes([bytes[base + 6], bytes[base + 7]]),
            gy: i16::from_le_bytes([bytes[base + 8], bytes[base + 9]]),
            gz: i16::from_le_bytes([bytes[base + 10], bytes[base + 11]]),
        });
    }

    Ok(Mg24DataPacket {
        flags,
        epoch,
        seq,
        t_ms,
        samples,
    })
}

pub fn encode_mg24_data(pkt: &Mg24DataPacket) -> StepdResult<Vec<u8>> {
    let n = pkt.samples.len();
    if n == 0 || n > MAX_SAMPLES_PER_PACKET {
        return Err(StepdError::InvalidInput(format!(
            "MG24 packet n must be 1..={MAX_SAMPLES_PER_PACKET}, got {n}"
        )));
    }
    let total = HEADER_BYTES + n * SAMPLE_BYTES + CRC_BYTES;
    let mut out = Vec::with_capacity(total);
    out.push(TYPE_DATA);
    out.push(pkt.flags);
    out.push(pkt.epoch);
    out.push(n as u8);
    out.extend_from_slice(&pkt.seq.to_le_bytes());
    out.extend_from_slice(&pkt.t_ms.to_le_bytes());
    for s in &pkt.samples {
        out.extend_from_slice(&s.ax.to_le_bytes());
        out.extend_from_slice(&s.ay.to_le_bytes());
        out.extend_from_slice(&s.az.to_le_bytes());
        out.extend_from_slice(&s.gx.to_le_bytes());
        out.extend_from_slice(&s.gy.to_le_bytes());
        out.extend_from_slice(&s.gz.to_le_bytes());
    }
    let crc = crc16_ccitt_false(&out);
    out.extend_from_slice(&crc.to_le_bytes());
    Ok(out)
}

pub fn decode_mg24_status(bytes: &[u8]) -> StepdResult<Mg24StatusPacket> {
    if bytes.len() != STATUS_BYTES {
        return Err(StepdError::InvalidPacketLength {
            expected: STATUS_BYTES,
            actual: bytes.len(),
        });
    }
    if bytes[0] != TYPE_STATUS {
        return Err(StepdError::InvalidPacketType {
            expected: TYPE_STATUS,
            actual: bytes[0],
        });
    }
    let expected_crc = u16::from_le_bytes([bytes[26], bytes[27]]);
    let computed_crc = crc16_ccitt_false(&bytes[..26]);
    if expected_crc != computed_crc {
        return Err(StepdError::Crc16Mismatch {
            expected: expected_crc,
            computed: computed_crc,
        });
    }

    Ok(Mg24StatusPacket {
        state: Mg24State::from_u8(bytes[1]),
        epoch: bytes[2],
        flags: bytes[3],
        boot_id: u16::from_le_bytes([bytes[4], bytes[5]]),
        odr: bytes[6],
        profile: bytes[7],
        head_seq: u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]),
        tail_seq: u32::from_le_bytes([bytes[12], bytes[13], bytes[14], bytes[15]]),
        lost_samples: u32::from_le_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]),
        battery_mv: u16::from_le_bytes([bytes[20], bytes[21]]),
        battery_pct: bytes[22],
        role: bytes[23],
        full_scale: bytes[24],
        fw_version: bytes[25],
    })
}

pub fn encode_mg24_status(s: &Mg24StatusPacket) -> [u8; STATUS_BYTES] {
    let mut out = [0u8; STATUS_BYTES];
    out[0] = TYPE_STATUS;
    out[1] = s.state as u8;
    out[2] = s.epoch;
    out[3] = s.flags;
    out[4..6].copy_from_slice(&s.boot_id.to_le_bytes());
    out[6] = s.odr;
    out[7] = s.profile;
    out[8..12].copy_from_slice(&s.head_seq.to_le_bytes());
    out[12..16].copy_from_slice(&s.tail_seq.to_le_bytes());
    out[16..20].copy_from_slice(&s.lost_samples.to_le_bytes());
    out[20..22].copy_from_slice(&s.battery_mv.to_le_bytes());
    out[22] = s.battery_pct;
    out[23] = s.role;
    out[24] = s.full_scale;
    out[25] = s.fw_version;
    let crc = crc16_ccitt_false(&out[..26]);
    out[26..28].copy_from_slice(&crc.to_le_bytes());
    out
}

// ---- CTRL command encoders (written to 5d3a0003-...) ----

pub fn encode_cmd_start(odr: Mg24OdrCode, profile: Mg24Profile) -> Vec<u8> {
    vec![0x01, odr as u8, profile as u8]
}

pub fn encode_cmd_stop() -> Vec<u8> {
    vec![0x02]
}

pub fn encode_cmd_ack(epoch: u8, ack_seq: u32) -> Vec<u8> {
    let mut out = Vec::with_capacity(6);
    out.push(0x03);
    out.push(epoch);
    out.extend_from_slice(&ack_seq.to_le_bytes());
    out
}

pub fn encode_cmd_resend(epoch: u8, from_seq: u32, count: u16) -> Vec<u8> {
    let mut out = Vec::with_capacity(8);
    out.push(0x04);
    out.push(epoch);
    out.extend_from_slice(&from_seq.to_le_bytes());
    out.extend_from_slice(&count.to_le_bytes());
    out
}

pub fn encode_cmd_resume(epoch: u8, next_seq: u32) -> Vec<u8> {
    let mut out = Vec::with_capacity(6);
    out.push(0x05);
    out.push(epoch);
    out.extend_from_slice(&next_seq.to_le_bytes());
    out
}

pub fn encode_cmd_get_status() -> Vec<u8> {
    vec![0x06]
}

pub fn encode_cmd_set_role(role_id: u8) -> Vec<u8> {
    vec![0x07, role_id.min(7)]
}

pub fn encode_cmd_identify(seconds: u8) -> Vec<u8> {
    vec![0x08, seconds]
}

pub fn encode_cmd_park() -> Vec<u8> {
    vec![0x09]
}

#[allow(clippy::too_many_arguments)]
pub fn mg24_raw_to_sample(
    position: BodyPosition,
    raw: Mg24RawSample,
    epoch: u8,
    seq: u32,
    t_ms: f64,
    host_timestamp_ms: f64,
    backlog: bool,
    scale: Mg24Scale,
) -> ImuSample {
    ImuSample {
        position,
        timestamp_ms: t_ms,
        host_timestamp_ms,
        epoch,
        seq,
        backlog,
        accel_g: Vec3::new(
            f64::from(raw.ax) * scale.accel_g_per_lsb,
            f64::from(raw.ay) * scale.accel_g_per_lsb,
            f64::from(raw.az) * scale.accel_g_per_lsb,
        ),
        gyro_dps: Vec3::new(
            f64::from(raw.gx) * scale.gyro_dps_per_lsb,
            f64::from(raw.gy) * scale.gyro_dps_per_lsb,
            f64::from(raw.gz) * scale.gyro_dps_per_lsb,
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn to_hex(bytes: &[u8]) -> String {
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    }

    #[test]
    fn crc16_matches_ccitt_false_standard_vector() {
        assert_eq!(crc16_ccitt_false(b"123456789"), 0x29B1);
    }

    #[test]
    fn data_packet_matches_firmware_golden_vector_byte_for_byte() {
        // Exact vector from Hardware/xiao_mg24_imu/host_tests/test_protocol.cpp
        let golden = "d1020302e803000040e201000100feff0300fcff0500faffff7f0080000064009cff00104b39";
        let pkt = Mg24DataPacket {
            flags: data_flag::EPOCH_START,
            epoch: 3,
            seq: 1000,
            t_ms: 123_456,
            samples: vec![
                Mg24RawSample {
                    ax: 1,
                    ay: -2,
                    az: 3,
                    gx: -4,
                    gy: 5,
                    gz: -6,
                },
                Mg24RawSample {
                    ax: 32767,
                    ay: -32768,
                    az: 0,
                    gx: 100,
                    gy: -100,
                    gz: 4096,
                },
            ],
        };
        let encoded = encode_mg24_data(&pkt).unwrap();
        assert_eq!(to_hex(&encoded), golden);

        let decoded = decode_mg24_data(&encoded).unwrap();
        assert_eq!(decoded, pkt);
    }

    #[test]
    fn status_packet_matches_firmware_golden_vector_byte_for_byte() {
        // Exact vector from Hardware/xiao_mg24_imu/host_tests/test_protocol.cpp
        let golden = "51010301efbe0301d0070000e803000005000000480f4e0123019642";
        let st = Mg24StatusPacket {
            state: Mg24State::Streaming,
            epoch: 3,
            flags: status_flag::IMU_OK,
            boot_id: 0xBEEF,
            odr: 3,
            profile: 1,
            head_seq: 2000,
            tail_seq: 1000,
            lost_samples: 5,
            battery_mv: 3912,
            battery_pct: 78,
            role: 1,
            full_scale: 0x23,
            fw_version: 1,
        };
        let encoded = encode_mg24_status(&st);
        assert_eq!(to_hex(&encoded), golden);

        let decoded = decode_mg24_status(&encoded).unwrap();
        assert_eq!(decoded, st);
    }
}

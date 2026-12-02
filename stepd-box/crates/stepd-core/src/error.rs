use thiserror::Error;

#[derive(Debug, Error)]
pub enum StepdError {
    #[error("invalid packet length: expected {expected} bytes, got {actual}")]
    InvalidPacketLength { expected: usize, actual: usize },

    #[error("invalid packet type: expected 0x{expected:02X}, got 0x{actual:02X}")]
    InvalidPacketType { expected: u8, actual: u8 },

    #[error("CRC-16 mismatch: expected 0x{expected:04X}, computed 0x{computed:04X}")]
    Crc16Mismatch { expected: u16, computed: u16 },

    #[error("invalid force plate frame: {0}")]
    InvalidForceFrame(String),

    #[error("calibration failed: {0}")]
    CalibrationFailed(String),

    #[error("invalid state transition from {from} to {to}: {reason}")]
    InvalidStateTransition {
        from: &'static str,
        to: &'static str,
        reason: String,
    },

    #[error("required sensors missing: {0}")]
    MissingSensors(String),

    #[error("BLE transport error: {0}")]
    Ble(String),

    #[error("storage error: {0}")]
    Storage(String),

    #[error("AI model error: {0}")]
    AiModel(String),

    #[error("not found: {0}")]
    NotFound(String),

    #[error("invalid input: {0}")]
    InvalidInput(String),
}

pub type StepdResult<T> = Result<T, StepdError>;

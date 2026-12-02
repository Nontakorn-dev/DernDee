use serde::Deserialize;
use stepd_core::{ForcePlateSample, StepdError, StepdResult};

const MAX_LINE_BYTES: usize = 1024;

#[derive(Debug, Deserialize)]
struct WireForceFrame {
    schema: String,
    device_id: String,
    boot_id: String,
    #[serde(default)]
    calibration_id: String,
    calibrated: bool,
    overload: bool,
    seq: u64,
    device_ms: u64,
    left_kg: f64,
    right_kg: f64,
    left_age_ms: u64,
    right_age_ms: u64,
}

/// Reassembles 20-byte chunked BLE GATT notifications from `StepDeeForce.ino` into
/// complete NDJSON `stepdee.force.v1` samples with bounded memory protection.
#[derive(Debug, Default)]
pub struct ForcePlateReassembler {
    buf: Vec<u8>,
}

impl ForcePlateReassembler {
    pub fn new() -> Self {
        Self {
            buf: Vec::with_capacity(256),
        }
    }

    /// Push a raw BLE notification chunk and extract zero or more completed frames.
    pub fn push_chunk(&mut self, chunk: &[u8]) -> Vec<StepdResult<ForcePlateSample>> {
        let mut out = Vec::new();
        for &b in chunk {
            if b == b'\n' {
                if !self.buf.is_empty() {
                    let line = std::mem::take(&mut self.buf);
                    out.push(parse_force_line(&line));
                }
            } else if b != b'\r' {
                if self.buf.len() >= MAX_LINE_BYTES {
                    self.buf.clear();
                    out.push(Err(StepdError::InvalidForceFrame(
                        "frame exceeded maximum 1024 bytes".to_string(),
                    )));
                } else {
                    self.buf.push(b);
                }
            }
        }
        out
    }

    pub fn reset(&mut self) {
        self.buf.clear();
    }
}

fn parse_force_line(bytes: &[u8]) -> StepdResult<ForcePlateSample> {
    let frame: WireForceFrame = serde_json::from_slice(bytes)
        .map_err(|e| StepdError::InvalidForceFrame(format!("json parse failed: {e}")))?;

    if frame.schema != "stepdee.force.v1" {
        return Err(StepdError::InvalidForceFrame(format!(
            "unsupported schema: {}",
            frame.schema
        )));
    }
    if !frame.left_kg.is_finite() || !frame.right_kg.is_finite() {
        return Err(StepdError::InvalidForceFrame(
            "non-finite kg values".to_string(),
        ));
    }

    Ok(ForcePlateSample {
        device_id: frame.device_id,
        boot_id: frame.boot_id,
        calibration_id: frame.calibration_id,
        calibrated: frame.calibrated,
        overload: frame.overload,
        seq: frame.seq,
        device_ms: frame.device_ms,
        left_kg: frame.left_kg,
        right_kg: frame.right_kg,
        left_age_ms: frame.left_age_ms,
        right_age_ms: frame.right_age_ms,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reassembles_20_byte_ble_chunks() {
        let payload = concat!(
            r#"{"schema":"stepdee.force.v1","device_id":"StepDee_Force_deadbeef","#,
            r#""boot_id":"0123456789abcdef","calibration_id":"cal-1","calibrated":true,"#,
            r#""overload":false,"seq":7,"device_ms":54321,"left_kg":31.25,"right_kg":32.75,"#,
            r#""left_age_ms":10,"right_age_ms":12}"#,
            "\n"
        );
        let mut r = ForcePlateReassembler::new();
        let mut results = Vec::new();
        for chunk in payload.as_bytes().chunks(20) {
            results.extend(r.push_chunk(chunk));
        }
        assert_eq!(results.len(), 1);
        let sample = results[0].as_ref().expect("should decode");
        assert_eq!(sample.seq, 7);
        assert!((sample.left_kg - 31.25).abs() < 1e-6);
        assert!((sample.right_kg - 32.75).abs() < 1e-6);
    }
}

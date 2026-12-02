//! MG24 StepD sensor protocol v1 (CRC-16/CCITT-FALSE, DATA 0xD1, STATUS 0x51, CTRL commands),
//! lossless ARQ reassembler (`Reassembler`), Force Plate NDJSON stream reassembler,
//! `TiltTracker` (gravity-vector complementary filter), Adaptive Madgwick AHRS,
//! Butterworth filtering, and stand-still calibration.

pub mod ahrs;
pub mod calibration;
pub mod filter;
pub mod force_plate;
pub mod mg24_protocol;
pub mod reassembler;
pub mod tilt;

pub use ahrs::*;
pub use calibration::*;
pub use filter::*;
pub use force_plate::*;
pub use mg24_protocol::*;
pub use reassembler::*;
pub use tilt::*;

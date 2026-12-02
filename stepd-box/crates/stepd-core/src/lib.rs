//! Core domain types, strong units, protocols, and explicit errors for StepD Box.
//!
//! This crate has zero I/O dependencies so every downstream engine (IMU, gait,
//! AI inference, games, storage, server) shares one strictly-typed vocabulary.

pub mod config;
pub mod error;
pub mod protocol;
pub mod sensor;
pub mod session;
pub mod units;

pub use config::*;
pub use error::*;
pub use protocol::*;
pub use sensor::*;
pub use session::*;
pub use units::*;

//! Native BLE GATT transport (macOS CoreBluetooth & Linux BlueZ via `btleplug`),
//! automatic exponential-backoff reconnection supervisor, and deterministic
//! wire-compatible IMU + Force Plate simulator.

pub mod manager;
#[cfg(feature = "ble-native")]
pub mod native_ble;
pub mod reconnect;
pub mod simulator;

pub use manager::*;
pub use reconnect::*;
pub use simulator::*;

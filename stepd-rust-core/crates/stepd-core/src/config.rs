use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransportMode {
    /// Real BLE only (production Raspberry Pi / macOS CoreBluetooth).
    Ble,
    /// Built-in deterministic IMU simulator only (offline QA / CI / dev without hardware).
    Simulator,
    /// Real BLE + simulator override allowed via API/UI (recommended for macOS dev & demo).
    #[default]
    Hybrid,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BoxConfig {
    pub host: String,
    pub port: u16,
    pub data_dir: PathBuf,
    pub assets_dir: PathBuf,
    pub frontend_dir: PathBuf,
    pub models_dir: PathBuf,
    pub transport_mode: TransportMode,
    pub auto_reconnect_ble: bool,
}

impl Default for BoxConfig {
    fn default() -> Self {
        Self {
            host: "127.0.0.1".to_string(),
            port: 8080,
            data_dir: PathBuf::from("./data"),
            assets_dir: PathBuf::from("./assets"),
            frontend_dir: PathBuf::from("./frontend/dist"),
            models_dir: PathBuf::from("./models"),
            transport_mode: TransportMode::Hybrid,
            auto_reconnect_ble: true,
        }
    }
}

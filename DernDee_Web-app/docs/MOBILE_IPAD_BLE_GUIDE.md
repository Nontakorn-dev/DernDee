# StepD Clean — Shared Rust Core (WASM) & Native iOS / iPadOS Capacitor App Guide

## 1. Unified Rust Core (`stepd-rust-core/`)

`refactor/stepd-clean` runs the **exact same canonical Rust core** (`stepd-core` + `stepd-imu`) as `StepD Box`, compiled to a zero-dependency ~82 KB WebAssembly binary (`stepd-wasm`):

- **CRC-16/CCITT-FALSE** (`shared/sensor/crc16.js` → `stepd_imu::crc16_ccitt_false`)
- **MG24 Binary Codecs `0xD1` / `0x51`** (`shared/sensor/protocol.js` → `decode_mg24_data` / `decode_mg24_status`)
- **Lossless ARQ Delivery Engine** (`shared/sensor/reassembler.js` → `stepd_imu::Mg24Reassembler`)
- **Gravity-Vector Complementary Filter** (`shared/sensor/orientation.js` → `stepd_imu::TiltTracker`)

Rebuild WASM after editing any Rust crate:
```bash
npm run build:wasm --prefix DernDee_Web-app
```

---

## 2. Native iOS / iPadOS Capacitor App (`DernDee_Web-app/ios/`)

The iOS/iPadOS project is pre-configured for **maximum CoreBluetooth & clinical stability**:

- **Real Apple CoreBluetooth** via `@capacitor-community/bluetooth-le` (`capacitorBleLink.js`):
  - Auto-restores remembered StepD MG24 sensors on launch via CoreBluetooth `retrievePeripherals(withIdentifiers:)` (`getDevices` + `getConnectedDevices`)
  - Serialized GATT queue with timeouts + retry on `startNotifications()` + clean `stopNotifications()` teardown
  - Control write coalescing (latest-only `ACK` / `GET_STATUS`) so rapid notifications never stall writes
  - Auto-recovers immediately when Bluetooth is toggled off/on (`onEnabledChanged`) or app returns from background (`@capacitor/app`)
- **Native Screen Keep-Awake** via `@capacitor-community/keep-awake` (sets UIKit `isIdleTimerDisabled = true` while streaming so iPad never dims mid-exercise)
- **Native Audio Session** (`AppDelegate.swift` sets `AVAudioSession.Category.playback`) so Thai voice cues still play even if the iPad/iPhone silent switch is on
- **iOS Permissions & Background Modes** pre-configured in `ios/App/App/Info.plist`:
  - `NSBluetoothAlwaysUsageDescription` (Thai)
  - `UIBackgroundModes`: `bluetooth-central`, `audio`
  - `NSLocalNetworkUsageDescription` + `NSBonjourServices` (for optional StepD Box Wi-Fi mode)
  - `NSMicrophoneUsageDescription` + `NSSpeechRecognitionUsageDescription`
- **No stale WKWebView cache**: PWA Service Worker is automatically disabled inside native Capacitor (`main.jsx`).

### Build & Run on Your Real iPad / iPhone
```bash
cd DernDee_Web-app
npm run cap:sync:ios
npm run cap:open:ios
```
In Xcode:
1. Select the **App** target → **Signing & Capabilities** → choose your Apple **Team** (free Apple ID or Apple Developer account).
2. Plug in your **iPad / iPhone** via USB-C/Lightning, select it as the Run destination, and press **Run (⌘R)**.

---

## 3. Transport Matrix Across All Devices

| Device / Mode | Active Transport | Notes |
|---|---|---|
| **iPad / iPhone App (Capacitor)** | `CapacitorBleLink` (Apple CoreBluetooth) | **Recommended for standalone iPad/iPhone.** Direct BLE with auto-restore, `KeepAwake`, and `bluetooth-central` background mode. |
| **iPad / iPhone Safari** | `StepdBoxBridge` (Wi-Fi WebSocket) | Zero-install option: connects to `stepd-box.local:8080` so StepD Box holds native Rust BLE. |
| **Android Chrome / Desktop** | Hardened `BleLink` (Web Bluetooth) | Android GATT 133 settle pacing + retries, `watchAdvertisements()` restore, coalesced writes, Wake Lock. |

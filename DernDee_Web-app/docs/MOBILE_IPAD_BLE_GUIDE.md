# StepD Clean — Shared Rust Core (WASM) & Mobile / iPad BLE Stability Architecture

## 1. Unified Rust Core (`stepd-rust-core/`)

`refactor/stepd-clean` now executes the **exact same canonical Rust core** (`stepd-core` + `stepd-imu`) as `StepD Box`, compiled to a zero-dependency ~82 KB WebAssembly binary (`stepd-wasm`):

- **CRC-16/CCITT-FALSE** (`shared/sensor/crc16.js` → `stepd_imu::crc16_ccitt_false`)
- **MG24 Binary Codecs `0xD1` / `0x51`** (`shared/sensor/protocol.js` → `decode_mg24_data` / `decode_mg24_status`)
- **Lossless ARQ Delivery Engine** (`shared/sensor/reassembler.js` → `stepd_imu::Mg24Reassembler`)
- **Gravity-Vector Complementary Filter** (`shared/sensor/orientation.js` → `stepd_imu::TiltTracker`)

Rebuild WASM after editing any Rust crate:
```bash
npm run build:wasm --prefix DernDee_Web-app
```

---

## 2. Maximum BLE Stability Across Android, iPhone & iPad

| Device / Browser | Recommended Transport | How It Works |
|---|---|---|
| **iPad / iPhone Safari** (Zero install) | **StepD Box LAN Bridge** (`boxBridge.js`) | Connects over Wi-Fi WebSocket (`ws://stepd-box.local:8080/ws`) to StepD Box's native Rust `btleplug` BLE supervisor. Bypasses Safari's Web Bluetooth restriction completely with multi-sensor stability. |
| **iPad / iPhone Native App** | **Capacitor CoreBluetooth** (`capacitorBleLink.js`) | Auto-activates when `@capacitor-community/bluetooth-le` is present. Uses native iOS/iPadOS CoreBluetooth & Android BLE (`CONNECTION_PRIORITY_HIGH` + MTU >= 247 + serialized GATT queue). |
| **Android Chrome / Edge & iPad Bluefy** | **Hardened Web Bluetooth** (`bleLink.js`) | Serialized cross-sensor `connectGate`, Android GATT 133 settle pacing + `startNotifications()` retries, coalesced latest-only `ACK`/`GET_STATUS` writes, `watchAdvertisements()` auto-reconnect, Screen Wake Lock, and `visibilitychange` foreground recovery. |

---

## 3. Optional: Packaging Native iPad / iPhone App via Capacitor

If you want standalone direct CoreBluetooth on iPad/iPhone without StepD Box:

```bash
cd DernDee_Web-app
npm install @capacitor/core @capacitor/cli @capacitor/ios @capacitor-community/bluetooth-le
npx cap init "StepD" "com.stepd.rehab" --web-dir dist
npm run build
npx cap add ios
npx cap sync ios
npx cap open ios
```

Add `NSBluetoothAlwaysUsageDescription` to `ios/App/App/Info.plist` and enable **Background Modes → Uses Bluetooth LE accessories** in Xcode. `SensorHub` automatically detects `window.Capacitor.Plugins.BluetoothLe` and switches to `CapacitorBleLink` with zero code changes!

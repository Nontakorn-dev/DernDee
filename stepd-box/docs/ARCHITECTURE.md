# StepD Box — Architecture & Design (`refactor/stepd-clean` Standalone Appliance)

StepD Box is a 100% offline, standalone gait & muscle rehabilitation appliance built on `feat/stepd-box` (branched from `origin/refactor/stepd-clean`). It replaces the browser-bound Web Bluetooth + React/Supabase web architecture with a single, deterministic Rust engine (`stepd-box`) and a thin TypeScript + React presentation frontend rendered in fullscreen Chromium Kiosk over HDMI.

## 1. Architectural Boundaries (Clean Architecture)

```mermaid
flowchart LR
  subgraph Hardware["BLE Sensors (MG24 + Force Plate)"]
    MG24["7x Seeed XIAO MG24 IMU\n5d3a0001..4 · 0xD1/0x51 + CRC-16"]
    FP["StepDee Force Plate\n6e400001/3 · NDJSON 10 Hz"]
  end

  subgraph Rust["stepd-box (Single Rust Binary · ARM64 / macOS)"]
    BLE["stepd-ble\nbtleplug + Reconnect + MG24 Simulator"]
    IMU["stepd-imu\nMG24 Wire + ARQ Reassembler + TiltTracker + AHRS + Butterworth"]
    GAIT["stepd-gait\nHS/TO Event Detector + ZUPT + 5m Walkway + Symmetry"]
    AI["stepd-ai\nLocal Risk Model (JSON) + Offline Coach + TH/EN Recaps"]
    GAMES["stepd-games\nFree Walk + 9 StepD Muscle Games (stepd.exercise.v1)"]
    DB["stepd-storage\nBundled SQLite (WAL) + CSV Export"]
    SRV["stepd-server\nAxum REST + /ws + /assets + SPA + systemd Watchdog"]
  end

  subgraph UI["Chromium Kiosk (Presentation Only)"]
    FE["React + TypeScript + Tailwind\nD-Pad Remote Nav + Local Thai Voice MP3s + WebAudio SFX"]
  end

  MG24 --> BLE
  FP --> BLE
  BLE --> IMU
  IMU --> GAIT
  IMU --> GAMES
  GAIT --> AI
  GAIT --> GAMES
  AI --> GAMES
  GAMES --> DB
  SRV <-->|"JSON /ws + REST (localhost:8080)"| FE
  SRV --> DB
  SRV --> GAMES
```

## 2. Rust Workspace Crates (`stepd-box/crates/`)

| Crate | Responsibility |
|---|---|
| `stepd-core` | Pure domain types (`Vec3`, `Quaternion`, `BodyPosition` 8 roles incl. MG24 NVM IDs `1..=7` + `ForcePlate`), MG24/Force UUIDs, `SystemState`, `MuscleGameId` (all 9 games), `SessionRecord`, `ClientCommand`, `ServerEvent`, `thai_voice_line_id` (FNV-1a UTF-16 hash). |
| `stepd-imu` | MG24 protocol v1 (`0xD1` DATA, `0x51` STATUS, `0x01..0x09` CTRL, CRC-16/CCITT-FALSE with firmware golden vectors), lossless `Mg24Reassembler` (`live` vs `ordered` + `RESEND`/`ACK`/`RESUME`), `TiltTracker` (2 s neutral pose `g0`, 8° sign learning, 2D trunk lean `[side, fwd]`), Adaptive Madgwick AHRS, 2nd-order Butterworth + `filtfilt`, Force Plate 20-byte chunked NDJSON reassembler, 3 s stand-still calibration. |
| `stepd-gait` | `BiomechanicsEngine`: Butterworth + strictly-negative HS detector, variable-`dt` ZUPT swing integration, bias-corrected Stance/Swing FSM with 2.5 s watchdog, 5 m out-and-back yaw turnaround tracker, Robinson Symmetry Index, stride-time CV%. |
| `stepd-ai` | 100% offline clinical fall-risk inference (`models/gait_risk_v1.json`), deterministic `OfflineCoachOrchestrator` driving 23 local `.webm` avatar clips, and bilingual Thai/English session recaps for both Free Walk and Muscle Games. |
| `stepd-ble` | Native BLE supervisor via `btleplug` (BlueZ on Linux ARM64, CoreBluetooth on macOS) with bidirectional `DATA`/`STATUS`/`CTRL` (`SET_ROLE`, `IDENTIFY`, `START`/`STOP`, `RESEND`/`ACK`), exponential-backoff auto-reconnect, silent-stream watchdog, and wire-accurate MG24 + Force Plate simulator (13 scenarios). |
| `stepd-games` | Exact declarative catalog and state machines for **Free Walk** and all **9 StepD Muscle Games** (`watering`, `marble`, `sunrise`, `lantern`, `march`, `bell`, `mango`, `bridge`, `scale`), 4-step countdown, 8 s auto-easing, `leaveGrace = 0.35s`, 1–3★ scoring, `VoiceCueEvent` hashes, and `stepd.exercise.v1` JSON output. |
| `stepd-storage` | Bundled SQLite (`rusqlite` with `bundled`, WAL mode, foreign keys): `profiles`, `app_settings`, `sensor_bindings`, `calibration_profiles`, `sessions`, `gait_metrics`, `muscle_game_progress`, `daily_activity`, plus clinical CSV export for Free Walk and Muscle Games (`per_rep`). |
| `stepd-server` | `StepdRuntime` orchestrating 100 Hz simulator/sensor ingestion, 33 Hz UI/game ticks, 4 Hz ARQ tick, 2 Hz staleness monitor; Axum HTTP/WS server; `/assets` & SPA static serving; Linux `sd_notify` systemd watchdog. |

## 3. Legacy Technical Debt Eliminated

1. **No Web Bluetooth**: Replaced browser-only `navigator.bluetooth` with native Rust `btleplug` (auto-reconnect, persistent bindings, headless operation without user gesture prompts).
2. **Zero Cloud Dependencies**: Removed Supabase auth/DB, Gemini API calls, Google Fonts CDN, and browser TTS dependencies. Everything runs offline from local SQLite, `models/gait_risk_v1.json`, 82 pre-recorded Thai voice MP3s, and 23 local `.webm` avatar clips.
3. **Pure Presentation Frontend**: Frontend holds zero BLE, IMU, gait, AI, or game scoring logic. It renders `ServerEvent` snapshots and dispatches `ClientCommand`s over localhost WebSocket/REST.
4. **Protocol Fidelity**: MG24 binary packets (`0xD1`/`0x51`) and CRC-16/CCITT-FALSE are verified byte-for-byte against the C++ firmware golden vectors (`Hardware/xiao_mg24_imu/host_tests/test_protocol.cpp`).
5. **Safe Clinical vs. Test Separation**: Every session tags `input_source` (`device` | `sim` | `manual`) and `is_clinical`, and `STEPD_TRANSPORT_MODE=ble` strictly blocks simulator activation in clinical deployments.

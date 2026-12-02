# StepD Box — Local Validation, ARM64 Build & Raspberry Pi / Orange Pi Deployment

## 1. Local Development & Validation on macOS

### Run Automated Tests & Strict Lints
```bash
cargo test --offline --manifest-path stepd-box/Cargo.toml --workspace
cargo clippy --offline --manifest-path stepd-box/Cargo.toml --workspace --all-targets -- -D warnings
npm run build --prefix stepd-box/frontend
```

### Bundle Offline Assets (from `refactor/stepd-clean`)
```bash
bash stepd-box/deploy/scripts/bundle-assets.sh
```
This populates `stepd-box/assets/` (~21 MB) with:
- `assets/voice/manifest.json` + 82 pre-recorded Thai `.mp3` voice cues (keyed by FNV-1a UTF-16 hash)
- `assets/avatar/*.webm` (23 local coach clips)
- `assets/walk/*` and `assets/brand/*`

### Launch Locally on macOS
```bash
bash stepd-box/deploy/scripts/run-macos.sh
```
Open `http://127.0.0.1:8080`.
- Visit **Sensors** to test real MG24 BLE (CoreBluetooth) or select any of the **13 built-in wire-accurate MG24 / Force Plate simulator scenarios**.
- Test **Free Walk** (`normal_walk` or `stroke_slow_walk`) and all **9 StepD Muscle Games** (either via their matching MG24 simulator scenario or **Demo / Manual Mode** using arrow keys).

---

## 2. Reproducible Linux ARM64 Release Build (Raspberry Pi 5 & Orange Pi)

Ensure Docker Desktop (with `buildx` ARM64 support) is running, then build the self-contained ARM64 appliance bundle:

```bash
bash stepd-box/deploy/scripts/build-arm64.sh
```

Output artifacts in `stepd-box/dist/`:
- `stepd-box-linux-arm64.tar.gz`
- `stepd-box-linux-arm64.tar.gz.sha256`

The tarball contains:
- `bin/stepd-box` — stripped `aarch64-unknown-linux-gnu` release binary (linked against Debian 12 Bookworm glibc 2.36 + `libdbus-1`, compatible with **Raspberry Pi OS Lite 64-bit Bookworm** and **Orange Pi Armbian Bookworm**)
- `frontend/` — compiled static SPA
- `assets/` — 82 Thai voice MP3s, 23 `.webm` avatar clips, logos
- `models/gait_risk_v1.json` — local clinical risk model
- `systemd/` (`stepd-box.service`, `stepd-kiosk.service`) and `scripts/` (`install-pi.sh`, `start-kiosk.sh`)

---

## 3. Target Device Deployment (After Local Validation Is Complete)

Transfer and install onto Raspberry Pi 5 (Raspberry Pi OS Lite 64-bit) or Orange Pi (Armbian Bookworm ARM64):

```bash
bash stepd-box/deploy/scripts/deploy-pi.sh pi@stepd-box.local
```

Or manually on the device:
```bash
tar -xzf stepd-box-linux-arm64.tar.gz
sudo bash stepd-box-linux-arm64/scripts/install-pi.sh
```

What `install-pi.sh` configures:
- System packages: `bluez`, `libdbus-1-3`, `chromium` (or `chromium-browser`), `cage` / `xserver-xorg` / `openbox`, `alsa-utils`, `fonts-noto-core`, `fonts-thai-tlwg`, `unclutter`
- Dedicated `stepd` user in `bluetooth`, `audio`, `video`, `input`, `render` groups
- `/opt/stepd-box` application install + `/var/lib/stepd-box/stepd.db` persistent SQLite data
- `stepd-box.service` (auto-start, `WatchdogSec=30s`, `Restart=always`, `STEPD_TRANSPORT_MODE=auto`)
- `stepd-kiosk.service` (fullscreen HDMI Chromium Kiosk at `http://127.0.0.1:8080`, auto-restart on crash)

---

## 4. On-Device Hardware Verification Checklist (Raspberry Pi 5 / Orange Pi)

Before clinical handoff, verify each item on physical hardware:

1. **Cold Boot & Kiosk Auto-Start**
   - Power cycle the Pi with HDMI TV connected (no keyboard/mouse needed).
   - Confirm `stepd-box.service` and `stepd-kiosk.service` both start cleanly (`systemctl status stepd-box stepd-kiosk`) and the Thai Therapy Hub renders fullscreen with crisp Noto/TLWG Thai fonts and zero network connection.
2. **USB / Bluetooth Remote Navigation**
   - Pair/plug in the senior TV remote / D-Pad.
   - Verify `ArrowUp/Down/Left/Right`, `Enter`, `Back/Esc`, `Home`, and `Play/Pause` smoothly navigate Home, all 9 Muscle Games, Sensors, History, and Settings.
3. **Real MG24 BLE Pairing, Role NVM & Lossless ARQ**
   - Power on physical `StepD-*` MG24 IMU sensors (Trunk, Thigh, Shank, Foot) and `StepDee_Force` Force Plate.
   - Verify automatic discovery, `STATUS (0x51)` battery % & firmware reporting, `IDENTIFY (0x08)` LED blink, `SET_ROLE (0x06)` role reassignment, and **0 lost samples** during a 60 s walk (`ARQ` recovers transient drops).
   - Power-cycle one MG24 sensor mid-session and confirm exponential-backoff auto-reconnect resumes streaming automatically.
4. **HDMI Audio & Local Thai Voice MP3s**
   - Verify HDMI audio output (`aplay -l` / ALSA default sink) plays local Thai voice MP3s (`/assets/voice/<hash>.mp3`) and WebAudio SFX cleanly during Countdown, Hold, and Set Complete.
5. **Power-Cut & Crash Recovery**
   - Run `sudo kill -9 $(pidof stepd-box)` and verify `systemd` restarts the daemon within 2 s and Chromium WebSocket reconnects automatically with SQLite WAL intact.
6. **Orange Pi Portability Notes**
   - On Armbian Bookworm ARM64, verify onboard Bluetooth UART firmware (`hci0` via `bluetoothctl list`) or attach a standard USB BLE 5.x dongle; set `STEPD_DISPLAY_SERVER=x11` in `/etc/stepd-box/env` if Wayland `cage` DRM mode is unsupported by the Mali GPU driver.

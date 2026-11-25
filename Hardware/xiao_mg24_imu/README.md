# StepD IMU node — Seeed Studio XIAO MG24 Sense

Firmware for one body-worn StepD sensor: the onboard LSM6DS3TR-C (±8 g, ±2000 dps) streamed over
BLE with **no silent sample loss** and the lowest practical current. Wire format and delivery rules:
[`docs/stepd-sensor-protocol.md`](../../docs/stepd-sensor-protocol.md) (the web client is
`DernDee_Web-app/shared/gamification/sensor/`).

## Layout

| File | Role |
| --- | --- |
| `xiao_mg24_imu.ino` | state machine, command handling, TX loop, housekeeping |
| `config.h` | every pin and tunable (ODR profiles, connection params, timers, battery thresholds) |
| `src/stepd_protocol.h` | packet / STATUS / command encoding, CRC-16/CCITT-FALSE, UUIDs (pure C++17) |
| `src/sample_ring.h` | 4096-sample RAM ring with ACK + lost accounting (pure C++17) |
| `src/tx_scheduler.h` | RESEND ranges → backlog → live; commit only when the stack accepted (pure C++17) |
| `src/lsm6ds3tr.{h,cpp}` | register-level IMU driver, FIFO continuous mode, pattern re-alignment |
| `src/ble_link.{h,cpp}` | BGAPI dynamic GATT, advertising, notifications; `sl_bt_on_event` only enqueues |
| `src/power.{h,cpp}` | rails off, gated battery divider, LED, loop sleep |
| `host_tests/test_protocol.cpp` | host tests with the same golden vectors as the JS tests |

## Build

Arduino IDE: board **Seeed Studio XIAO MG24 (Sense)** (Silicon Labs core), *Tools → Protocol stack →
BLE (Silabs)*. CLI (confirm the option key with `arduino-cli board details -b SiliconLabs:silabs:xiao_mg24`):

```sh
arduino-cli compile --fqbn SiliconLabs:silabs:xiao_mg24 --board-options protocol_stack=ble_silabs Hardware/xiao_mg24_imu
```

EEPROM: role and boot counter use the core's EEPROM emulation (`STEPD_USE_EEPROM 1` in `config.h`).
If the installed Silicon Labs core has no `EEPROM` library, build with `-DSTEPD_USE_EEPROM=0`: roles are
then kept only by the web app and the boot id falls back to a timer value.

Bench build with serial logs: add `--build-property compiler.cpp.extra_flags=-DSTEPD_DEBUG=1`.
EM2 loop sleep (measure first, see below): `-DSTEPD_USE_LOWPOWER_SLEEP=1`.

Host tests (no board needed):

```sh
g++ -std=c++17 -Wall -Wextra -Werror -O1 -fsanitize=address,undefined -I src host_tests/test_protocol.cpp -o /tmp/test_protocol && /tmp/test_protocol
```

This firmware was **not compiled with the Silicon Labs toolchain** in this change (no arduino-cli in
the build environment). The pure headers pass the host tests; the sketch and drivers were
syntax/type-checked with g++ against stub headers whose BGAPI signatures were copied from
GSDK 4.4 `sl_bt_api.h`. First real compile + bring-up is still required.

## Why it does not lose data

1. Every sample gets `seq` (per stream `epoch`) and goes into the ring before anything is sent.
2. Packets go out from `txSeq`; `txSeq` advances only when `sl_bt_gatt_server_send_notification`
   returned OK — a full TX queue just means "try again next slice".
3. The client ACKs every second; on a drop `txSeq` falls back to the last ACK and **sampling continues**
   (60 s grace, ≈79 s of ring at 52 Hz). On reconnect the client sends RESUME and the backlog is replayed.
4. Holes found by the client (RESEND, ≤ 8 merged ranges) are served first.
5. Only what the ring had to overwrite before it was ACKed is lost — counted in STATUS `lostSamples`
   and reported by the client as exact gaps, never hidden.

## Power budget (estimates — measure on the bench)

| Item | EFFICIENT 104 Hz | REALTIME 52 Hz |
| --- | --- | --- |
| IMU (HP off, FIFO) | ≈ 0.45 mA | ≈ 0.29 mA |
| Radio (19 samples/packet, CI 60–90 ms, latency 2 / CI 15–30 ms) | ≈ 0.08 mA (½ at 2M PHY) | ≈ 0.15 mA |
| MCU (wakes every 180 / 20 ms) | ≈ 0.11 mA | ≈ 0.1 mA |
| **Total streaming** | **≈ 0.7 mA** | **≈ 0.5–0.6 mA** |
| Parked (2 s advertising, IMU off) | tens of µA | |

Only true if the core really reaches EM2 between events: enable `STEPD_USE_LOWPOWER_SLEEP` and check
with a power analyser. Other savers already on: 0 dBm TX, mic rail off, divider gated (5 ms/min), LED
off, Serial compiled out, slow advertising after 30 s, parked after 10 min unused.

## Bring-up checklist (hardware facts not verifiable from here)

- [ ] IMU bus: firmware probes `Wire1` then `Wire`, address 0x6A then 0x6B — note which one answers.
- [ ] IMU power pin: `PIN_IMU_POWER = PD5` (Seeed IMU example). The deep-sleep demo labels PB1 "IMU" — check.
- [ ] FIFO burst: `IMU_FIFO_BURST_BYTES = 24` assumes FIFO_DATA_OUT rolls 3Fh → 3Eh; if samples look
      shifted set it to 2.
- [ ] Battery: compare `batteryMv` in STATUS with a multimeter; adjust `BAT_ADC_REF_MV`.
- [ ] Current: idle-connected, streaming EFFICIENT, streaming REALTIME, parked.
- [ ] Carrier board R4 was laid out for XIAO ESP32C3 + external ICM-20948 @0x69: check the BAT pad and
      the antenna keep-out for the MG24.

## Firmware static checklist

- [x] `ARDUINO_SILABS_STACK_BLE_SILABS` guard (set by the core for "BLE (Silabs)") with a clear `#error` (`src/ble_link.cpp`)
- [x] every `sl_bt_*` call / event field matches GSDK 4.4 `sl_bt_api.h` (stub check above)
- [x] 128-bit UUIDs in little-endian (reversed) byte order (`stepd_protocol.h`)
- [x] `sl_bt_on_event` only copies into an SPSC queue; overflow is flagged, not silent
- [x] no `delay()` longer than the loop slice (IMU boot 15 ms, battery 5 ms); no unbounded `while`
- [x] wrap-safe `uint32_t` sequence arithmetic (`seqLess`), power-of-two ring
- [x] `static_assert(sizeof(Sample) == 16)`
- [x] packet length ≤ MTU − 3 (`maxSamplesForMtu`, checked again in `notifyData`)
- [x] FIFO read re-aligns on `FIFO_PATTERN` and reports `OVER_RUN`
- [x] every I2C return value checked; 3 consecutive errors → IMU re-init + SENSOR_OVERRUN
- [x] pins only from `config.h`
- [x] EEPROM included unconditionally (role + boot id persist; Arduino library discovery sees it)
- [x] start-up discard counted in samples (ceil(0.1 s × ODR)), independent of drain timing
- [x] FIFO restarted when OVER_RUN is set with an 11-bit level of 0 (full FIFO)
- [x] identify LED driven by a flag (no millis() wrap artefact)
- [x] event-queue overflow re-checks the connection and replays a lost Closed
- [x] parked advertising restarted on Closed; STATUS skipped (still readable) when MTU < 31
- [x] START refused below the battery cut-off (STATUS reports LOW_BATT; the web hub does not auto-restart it)
- [x] a lost Opened event is recovered from the next Write / CCCD / MTU event
- [ ] not yet compiled with the Silicon Labs toolchain / not run on hardware

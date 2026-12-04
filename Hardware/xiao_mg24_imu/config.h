// Build-time configuration for the StepD XIAO MG24 Sense IMU node. Every pin and tunable lives
// here; the drivers never hard-code a pin. Values marked VERIFY come from the Seeed wiki / the
// Silicon Labs core variant and must be checked on the first board at bring-up (see README.md).
#pragma once
#include <Arduino.h>

// ---- firmware identity ----
#define STEPD_FW_VERSION 1
#define STEPD_NAME_PREFIX "StepD-"

// ---- release vs bench build ----
// 0: Serial compiled out (saves ~1 mA of USB/UART clocking and wake-ups). 1: debug prints.
#ifndef STEPD_DEBUG
#define STEPD_DEBUG 0
#endif
// 1: sleep with ArduinoLowPower between loop slices (EM2). 0: plain delay() (FreeRTOS idle;
// Silicon Labs sl_power_manager already drops into EM1/EM2 cleanly without hurting BLE timing).
#ifndef STEPD_USE_LOWPOWER_SLEEP
#define STEPD_USE_LOWPOWER_SLEEP 0
#endif

// 0 (default): stay in BLE-alive low-power Parked mode (Flash 0xB9 off, IMU rail PD5 off,
// 1285 ms Apple-friendly advertising) so the iPad can ALWAYS wake & connect without touching
// the power switch or Reset button, and USB flashing never locks out.
// 1: enter EM4 shutoff (~2 uA, requires power-switch toggle or Reset to wake).
#ifndef STEPD_USE_DEEP_SLEEP
#define STEPD_USE_DEEP_SLEEP 0
#endif

// 1: keep the role and a boot counter in NVM through the core's EEPROM emulation. Set 0 if the
// installed Silicon Labs core has no EEPROM library (role then lives only in the web app; the
// boot id falls back to a timer value).
#ifndef STEPD_USE_EEPROM
#define STEPD_USE_EEPROM 1
#endif

// ---- pins (XIAO MG24 Sense) ----
constexpr pin_size_t PIN_IMU_POWER = PD5;     // VERIFY: Seeed IMU example drives PD5 HIGH (deep-sleep demo labels PB1 "IMU")
constexpr pin_size_t PIN_MIC_POWER = PC8;     // microphone rail: kept LOW (off)
constexpr pin_size_t PIN_BAT_ENABLE = PD3;    // HIGH connects the 2:1 battery divider
constexpr pin_size_t PIN_BAT_SENSE = PD4;     // analog input of the divider
constexpr pin_size_t PIN_RF_SWITCH_POWER = PB5;
constexpr pin_size_t PIN_RF_SWITCH_SELECT = PB4;   // LOW = onboard ceramic antenna
constexpr pin_size_t PIN_USER_LED = PA7;      // active LOW
constexpr bool LED_ACTIVE_LOW = true;
// Onboard 4 MB SPI flash (unused by firmware — sent 0xB9 Deep Power-Down at boot to save current)
constexpr pin_size_t PIN_FLASH_CS = PA6;
constexpr pin_size_t PIN_FLASH_CLK = PA0;
constexpr pin_size_t PIN_FLASH_MOSI = PB0;
constexpr pin_size_t PIN_FLASH_MISO = PB1;

// ---- IMU (LSM6DS3TR-C) ----
constexpr uint8_t IMU_ADDR_PRIMARY = 0x6A;
constexpr uint8_t IMU_ADDR_SECONDARY = 0x6B;
constexpr uint32_t IMU_I2C_HZ = 400000;
constexpr uint8_t IMU_FIFO_BURST_BYTES = 24;  // VERIFY: FIFO_DATA_OUT rolls over 3Fh→3Eh in a burst; set 2 if not
constexpr uint16_t IMU_START_DISCARD_MS = 100; // first samples after power-up settle
constexpr uint8_t IMU_MAX_I2C_ERRORS = 3;     // consecutive errors before a re-init

// ---- ring buffer (samples kept for retransmission across BLE drops) ----
// 4096 × 16 B = 64 KB of the MG24's 256 KB RAM ≈ 39 s at 104 Hz, 79 s at 52 Hz. Use 2048 if the
// linker reports RAM overflow together with the BLE stack.
constexpr uint32_t RING_SAMPLES = 4096;

// ---- radio ----
constexpr int16_t TX_POWER_DECI_DBM = 0;      // 0 dBm: plenty for a sensor on the same body/room
constexpr uint16_t MAX_MTU = 247;

// advertising: fast after boot / drop, then slow, then parked (units of 0.625 ms)
constexpr uint32_t ADV_FAST_INTERVAL = 160;    // 100 ms
constexpr uint32_t ADV_FAST_MS = 120000;       // 2 min fast discovery after power-on or drop
constexpr uint32_t ADV_SLOW_INTERVAL = 800;    // 500 ms
constexpr uint32_t ADV_SLOW_MS = 180000;       // +3 min slow, then PARKED (total 5 min)
constexpr uint32_t ADV_PARKED_INTERVAL = 2056; // 1285 ms (Apple BLE guideline sweet-spot: ultra-low power & always discoverable by iPad)

// connection parameters (units of 1.25 ms; supervision timeout 10 ms)
struct ConnParams { uint16_t min_int, max_int, latency, timeout; };
constexpr ConnParams CONN_IDLE = {48, 80, 1, 600};       // 60–100 ms, latency 1 (~160 ms command response), 6 s
constexpr ConnParams CONN_EFFICIENT = {48, 72, 2, 600};   // 60–90 ms, latency 2
constexpr ConnParams CONN_REALTIME = {12, 24, 0, 400};    // 15–30 ms, no latency

// per-profile behaviour: samples per notification and the loop sleep slice
constexpr uint8_t BATCH_EFFICIENT = 19;
constexpr uint8_t BATCH_REALTIME = 2;
constexpr uint32_t SLICE_EFFICIENT_MS = 180;
constexpr uint32_t SLICE_REALTIME_MS = 20;
constexpr uint32_t SLICE_IDLE_MS = 200;
constexpr uint32_t SLICE_PARKED_MS = 500;     // disconnected + parked: wake 2x/s, BLE stack stays in EM2
constexpr uint8_t MAX_PACKETS_PER_LOOP = 6;

// ---- timers ----
constexpr uint32_t RETAIN_GRACE_MS = 60000;   // keep sampling this long after a drop
constexpr uint32_t RETAIN_HOLD_MS = 300000;   // then keep the ring (not sampling) this long
constexpr uint32_t STATUS_STREAMING_MS = 5000;
constexpr uint32_t STATUS_IDLE_MS = 30000;
constexpr uint32_t BATTERY_PERIOD_MS = 60000;
constexpr uint32_t BATTERY_PARKED_MS = 300000; // check battery every 5 min when parked
// Auto low-power standby: after 5 min of complete stillness or idle connection, cut IMU rail & park BLE
constexpr uint32_t IDLE_PARK_MS = 300000;           // 5 min connected idle -> park (still discoverable by iPad)
constexpr uint32_t NO_MOTION_STOP_MS = 300000;      // 5 min completely still while streaming -> cut IMU & park
constexpr uint32_t IDLE_SLEEP_MS = 600000;          // only used if STEPD_USE_DEEP_SLEEP=1
constexpr uint32_t NO_MOTION_SLEEP_MS = 600000;     // only used if STEPD_USE_DEEP_SLEEP=1
constexpr uint32_t MIN_UPTIME_BEFORE_SLEEP_MS = 30000;
// Motion threshold while streaming (raw int16: +-8g = 4096 LSB/g, +-2000 dps = 14.3 LSB/dps)
constexpr int32_t MOTION_GYRO_LSB = 180;      // ~12.6 deg/s on any axis counts as motion
constexpr int32_t MOTION_ACCEL_DELTA_LSB = 260; // ~0.063 g combined delta counts as motion

// ---- battery (2:1 divider, 12-bit ADC) ----
constexpr uint16_t BAT_LOW_MV = 3400;
constexpr uint16_t BAT_CUTOFF_MV = 3250;
constexpr float BAT_ADC_REF_MV = 3300.0f;     // VERIFY against a multimeter at bring-up
constexpr uint16_t BAT_SETTLE_MS = 5;

// StepD IMU node — Seeed Studio XIAO MG24 Sense (EFR32MG24 + onboard LSM6DS3TR-C).
//
// Goals, in order: no sample is ever silently lost across BLE drops, then the lowest current.
//  • every sample gets a sequence number and stays in a 64 KB RAM ring until it has been
//    acknowledged; a dropped link keeps sampling into the ring and the client resumes from the
//    last sample it has (protocol: docs/stepd-sensor-protocol.md, shared with the web client)
//  • the IMU buffers in its own FIFO, so the MCU wakes a few times per second, not per sample
//  • packets carry up to 19 samples (MTU 247, 2M PHY), 0 dBm TX, long connection intervals with
//    slave latency in the efficient profile, slow advertising and a parked state when unused
//
// Board: "Seeed Studio XIAO MG24 (Sense)", Tools > Protocol stack: "BLE (Silabs)". See README.md.
#include <Arduino.h>
#include "config.h"
#include "src/stepd_protocol.h"
#include "src/sample_ring.h"
#include "src/tx_scheduler.h"
#include "src/lsm6ds3tr.h"
#include "src/ble_link.h"
#include "src/power.h"
// config.h decides (STEPD_USE_EEPROM / STEPD_USE_DEEP_SLEEP); arduino-cli's library discovery
// runs the preprocessor, so the conditional includes are still found
#if STEPD_USE_EEPROM
#include <EEPROM.h>
#define STEPD_HAS_EEPROM 1
#endif
#if STEPD_USE_LOWPOWER_SLEEP || STEPD_USE_DEEP_SLEEP
#include <ArduinoLowPower.h>
#endif

#if STEPD_DEBUG
#define LOG(...) do { Serial.printf(__VA_ARGS__); Serial.println(); } while (0)
#else
#define LOG(...) do { } while (0)
#endif

using namespace stepd;

namespace {

enum class Adv : uint8_t { Off, Fast, Slow, Parked };

SampleRing<RING_SAMPLES> ring;
TxScheduler tx;
Lsm6ds3tr imu;
Power power;

State state = State::Idle;
Profile profile = Profile::Efficient;
uint8_t odr = 3;
uint8_t epoch = 0;
uint8_t role = 0;
uint16_t boot_id = 0;
uint8_t latched = 0;           // status flags kept until the next STATUS goes out
bool status_pending = false;
bool sampling = false;
bool retaining = false;        // link lost while streaming: keep sampling for RETAIN_GRACE_MS
bool data_overrun = false;     // FIFO overrun → next DATA packet carries SENSOR_OVERRUN
uint8_t i2c_errors = 0;
Adv adv = Adv::Off;
uint32_t adv_since = 0, retain_since = 0, hold_since = 0, last_status = 0, last_battery = 0, identify_until = 0;
uint32_t last_activity_ms = 0;
bool identifying = false;
bool has_motion_ref = false;
int16_t ref_ax = 0, ref_ay = 0, ref_az = 0;
// fast connection parameters right after connect so the browser's service discovery finishes
// quickly; dropped to the idle (low-power) set once discovery is surely done
constexpr uint32_t CONN_SETTLE_MS = 6000;
bool conn_settling = false;
uint32_t conn_since = 0;
Battery battery{4000, 100};
Sample drained[64];

constexpr uint8_t kEepromMagic = 0x5D;

void saveRole() {
#ifdef STEPD_HAS_EEPROM
  EEPROM.write(0, kEepromMagic);
  EEPROM.write(1, role);
#endif
}

void loadRole() {
#ifdef STEPD_HAS_EEPROM
  if (EEPROM.read(0) == kEepromMagic && EEPROM.read(1) <= 7) role = EEPROM.read(1);
  // boot id: changes on every reset so the client can tell a reboot from a reconnect
  boot_id = static_cast<uint16_t>((EEPROM.read(2) | (EEPROM.read(3) << 8)) + 1);
  EEPROM.write(2, static_cast<uint8_t>(boot_id));
  EEPROM.write(3, static_cast<uint8_t>(boot_id >> 8));
#else
  boot_id = static_cast<uint16_t>(micros());
#endif
}

void queueStatus() { status_pending = true; }

uint8_t statusFlags() {
  uint8_t f = latched;
  if (imu.ok()) f |= status_flag::kImuOk;
  if (battery.mv < BAT_LOW_MV) f |= status_flag::kLowBatt;
  if (ble.connected() && maxSamplesForMtu(ble.mtu()) == 0) f |= status_flag::kMtuTooSmall;
  return f;
}

size_t buildStatusNow(uint8_t* out) {
  StatusFields s{state, epoch, statusFlags(), boot_id, odr, static_cast<uint8_t>(profile),
                 ring.head(), ring.tail(), ring.lost(), battery.mv, battery.pct, role, imu.fullScaleCode(), STEPD_FW_VERSION};
  return buildStatus(out, kStatusBytes, s);
}

void startAdvertising(Adv phase) {
  adv = phase;
  adv_since = millis();
  const uint32_t interval = phase == Adv::Fast ? ADV_FAST_INTERVAL : phase == Adv::Slow ? ADV_SLOW_INTERVAL : ADV_PARKED_INTERVAL;
  ble.advertise(interval);
  LOG("adv %d", static_cast<int>(phase));
}

const ConnParams& paramsFor() {
  if (!sampling) return CONN_IDLE;
  return profile == Profile::Realtime ? CONN_REALTIME : CONN_EFFICIENT;
}

void stopSampling(State next) {
  sampling = false;
  retaining = false;
  has_motion_ref = false;
  imu.powerOff();   // cut IMU power rail (PD5 = LOW) + release I2C while idle
  state = next;
  ble.setConnParams(CONN_IDLE);
}

void enterDeepSleepNow() {
  if (millis() < MIN_UPTIME_BEFORE_SLEEP_MS) return;   // keep USB flash window open after boot
  LOG("deep sleep EM4");
  stopSampling(State::Idle);
  ble.stopAdvertising();
  if (ble.connected()) {
    ble.disconnect();
    delay(40);
  }
  power.enterDeepSleep();
}

void park() {
  stopSampling(state == State::Streaming ? State::StoppedWithData : state);
  ble.disconnect();
  startAdvertising(Adv::Parked);
}

void handleCommand(const uint8_t* p, uint8_t n) {
  const Command c = parseCommand(p, n == 0xFF ? 0 : n);
  if (!c.ok) { latched |= status_flag::kBadCmd; queueStatus(); return; }
  if (c.op != Op::Ack && c.op != Op::GetStatus) last_activity_ms = millis();
  switch (c.op) {
    case Op::Start:
      // below the cut-off a START would only park again at the next battery check: refuse it, the
      // STATUS carries LOW_BATT and the client tells the patient to charge the sensor
      if (battery.mv >= 2500 && battery.mv < BAT_CUTOFF_MV) { queueStatus(); break; }
      epoch = static_cast<uint8_t>(epoch + 1);
      odr = c.a;
      profile = static_cast<Profile>(c.b);
      ring.reset();
      tx.reset(0);
      retaining = false;
      has_motion_ref = false;
      if (!imu.start(odr)) { state = State::ImuError; queueStatus(); break; }
      sampling = true;
      state = State::Streaming;
      i2c_errors = 0;
      ble.setConnParams(paramsFor());
      queueStatus();
      break;
    case Op::Stop:
      if (state == State::Streaming) stopSampling(State::StoppedWithData);
      queueStatus();
      break;
    case Op::Ack:
      if (c.a == epoch) ring.acknowledge(c.seq);
      break;
    case Op::Resend:
      if (c.a != epoch || !tx.addResend(c.seq, c.count, ring)) queueStatus();
      break;
    case Op::Resume:
      if (c.a != epoch) { queueStatus(); break; }
      ring.acknowledge(seqLess(ring.head(), c.seq) ? ring.head() : c.seq);
      if (seqLess(c.seq, ring.tail())) { tx.reset(ring.tail()); queueStatus(); }
      else tx.reset(seqLess(ring.head(), c.seq) ? ring.head() : c.seq);
      break;
    case Op::GetStatus: queueStatus(); break;
    case Op::SetRole: role = c.a; saveRole(); queueStatus(); break;
    case Op::Identify:
      identify_until = millis() + static_cast<uint32_t>(c.a) * 1000UL;
      identifying = c.a > 0;
      power.led(identifying);
      break;
    case Op::Park: park(); break;
  }
}

void handle(const BleEvent& e);

void handle(const BleEvent& e) {
  const bool was_connected = ble.connected();
  ble.apply(e);
  // the Opened event was lost (queue overflow) but the stack is clearly connected: a Write, CCCD or
  // MTU event carried the handle and apply() adopted it. Run the Opened bookkeeping now.
  if (!was_connected && ble.connected() && e.type != BleEvtType::Opened) {
    adv = Adv::Off;
    retaining = false;
    ble.preferFastPhy();
    ble.setConnParams(sampling ? paramsFor() : CONN_REALTIME);
    conn_settling = !sampling; conn_since = millis();
    queueStatus();
  }
  switch (e.type) {
    case BleEvtType::Boot:
      if (!ble.begin()) LOG("gatt build failed at step %u, status 0x%lx", ble.failStep(), static_cast<unsigned long>(ble.failCode()));
      else LOG("gatt ok");
      startAdvertising(Adv::Fast);
      break;
    case BleEvtType::Opened:
      LOG("connected");
      adv = Adv::Off;
      retaining = false;
      last_activity_ms = millis();
      ble.preferFastPhy();   // 2M PHY: half the radio-on time per byte (the central may refuse)
      // discovery runs at the fast set; the settle check in loop() drops to CONN_IDLE after CONN_SETTLE_MS
      ble.setConnParams(sampling ? paramsFor() : CONN_REALTIME);
      conn_settling = !sampling; conn_since = millis();
      queueStatus();
      break;
    case BleEvtType::Closed:
      LOG("disconnected, reason 0x%x", static_cast<unsigned>(e.value));
      // continue right after the last acknowledged sample when the client comes back
      tx.reset(seqLess(ring.ack(), ring.tail()) ? ring.tail() : ring.ack());
      if (sampling) { retaining = true; retain_since = millis(); }
      // parked nodes keep slow parked advertising (restarted here: park() may have started it while
      // the link was still open, which the stack can refuse); everyone else goes fast
      startAdvertising(adv == Adv::Parked ? Adv::Parked : Adv::Fast);
      break;
    case BleEvtType::Write:
      if (ble.isCtrl(e.handle)) handleCommand(e.data, e.len);
      break;
    case BleEvtType::Overflow:
      // an event was dropped: re-read the link state from the stack and make sure we are reachable
      if (ble.connected() && !ble.resync()) {
        BleEvent closed{};
        closed.type = BleEvtType::Closed;
        closed.conn = BleLink::kNoConnection;
        handle(closed);   // the Closed event was the one we lost
      } else if (!ble.connected() && adv == Adv::Off) {
        startAdvertising(Adv::Fast);
      }
      queueStatus();
      break;
    default: break;
  }
}

void drainImu(uint32_t now) {
  bool overrun = false;
  const int n = imu.drain(drained, static_cast<int>(sizeof drained / sizeof drained[0]), now, overrun);
  if (n < 0) {
    if (++i2c_errors >= IMU_MAX_I2C_ERRORS) {
      LOG("imu re-init");
      latched |= status_flag::kSensorOverrun;
      data_overrun = true;
      i2c_errors = 0;
      if (!(imu.begin() && imu.start(odr))) { stopSampling(State::ImuError); queueStatus(); }
    }
    return;
  }
  i2c_errors = 0;
  if (overrun) { latched |= status_flag::kSensorOverrun; data_overrun = true; }
  const auto iabs = [](int32_t x) { return x < 0 ? -x : x; };
  for (int i = 0; i < n; ++i) {
    const int16_t* v = drained[i].v;
    if (!has_motion_ref) {
      ref_ax = v[0]; ref_ay = v[1]; ref_az = v[2];
      has_motion_ref = true;
    } else {
      const int32_t dAcc = iabs(static_cast<int32_t>(v[0]) - ref_ax)
                         + iabs(static_cast<int32_t>(v[1]) - ref_ay)
                         + iabs(static_cast<int32_t>(v[2]) - ref_az);
      const bool gyroMoved = iabs(static_cast<int32_t>(v[3])) > MOTION_GYRO_LSB
                          || iabs(static_cast<int32_t>(v[4])) > MOTION_GYRO_LSB
                          || iabs(static_cast<int32_t>(v[5])) > MOTION_GYRO_LSB;
      if (gyroMoved || dAcc > MOTION_ACCEL_DELTA_LSB) {
        last_activity_ms = now;
        ref_ax = v[0]; ref_ay = v[1]; ref_az = v[2];
      }
    }
    ring.push(drained[i]);
  }
  if (ring.takeOverflow()) { latched |= status_flag::kRingOverflow; }
}

void transmit() {
  if (!ble.connected()) return;
  uint8_t buf[kMaxPacketBytes];
  Sample tmp[kMaxSamples];
  for (uint8_t sent = 0; sent < MAX_PACKETS_PER_LOOP; ++sent) {
    if (status_pending) {
      const size_t n = buildStatusNow(buf);
      if (!ble.notifyStatus(buf, n)) break;   // TX queue full: retry next slice
      status_pending = false;
      latched = 0;
      last_status = millis();
      continue;
    }
    if (!ble.dataEnabled()) break;
    const uint8_t maxN = maxSamplesForMtu(ble.mtu());
    const uint8_t batch = profile == Profile::Realtime ? BATCH_REALTIME : BATCH_EFFICIENT;
    const bool flush_all = state != State::Streaming || retaining || ring.head() - tx.txSeq() > batch;
    PacketPlan p{};
    if (!tx.plan(ring, maxN, batch, flush_all, p)) break;
    if (!ring.copy(p.seq, p.n, tmp)) break;   // cannot happen: plan clamps to the ring
    uint8_t flags = p.flags;
    if (data_overrun) flags |= data_flag::kSensorOverrun;
    const size_t n = buildDataPacket(buf, sizeof buf, flags, epoch, p.seq, tmp, p.n);
    if (!n || !ble.notifyData(buf, n)) break;   // not accepted: nothing committed, nothing skipped
    tx.commit(p);
    data_overrun = false;
  }
}

void housekeeping(uint32_t now) {
  const uint32_t battPeriod = (!ble.connected() && adv == Adv::Parked) ? BATTERY_PARKED_MS : BATTERY_PERIOD_MS;
  if (now - last_battery >= battPeriod || last_battery == 0) {
    last_battery = now;
    battery = power.readBattery();
    ble.setBattery(battery.pct);
    if (battery.mv >= 2500 && battery.mv < BAT_CUTOFF_MV) {
      LOG("battery cutoff");
      queueStatus();
      if (STEPD_USE_DEEP_SLEEP && now >= MIN_UPTIME_BEFORE_SLEEP_MS) enterDeepSleepNow();
      else park();
    }
  }
  if (ble.connected() && now - last_status >= (state == State::Streaming ? STATUS_STREAMING_MS : STATUS_IDLE_MS)) queueStatus();

  if (!ble.connected()) {
    if (adv == Adv::Fast && now - adv_since >= ADV_FAST_MS) startAdvertising(Adv::Slow);
    else if (adv == Adv::Slow && now - adv_since >= ADV_SLOW_MS && !sampling) {
      imu.powerOff();
      startAdvertising(Adv::Parked);
    }
  }
  if (retaining && now - retain_since >= RETAIN_GRACE_MS) {
    stopSampling(State::StoppedWithData);
    hold_since = now;
    if (adv == Adv::Fast) startAdvertising(Adv::Slow);
  }
  if (state == State::StoppedWithData && !ble.connected() && hold_since && now - hold_since >= RETAIN_HOLD_MS) {
    ring.reset();
    tx.reset(0);
    state = State::Idle;
    hold_since = 0;
  }
  // Auto low-power standby (always stays BLE-discoverable unless STEPD_USE_DEEP_SLEEP=1)
  if (sampling && now - last_activity_ms >= NO_MOTION_STOP_MS) {
    LOG("no motion -> park");
    park();
  } else if (ble.connected() && !sampling && !identifying && now - last_activity_ms >= IDLE_PARK_MS) {
    LOG("idle -> park");
    park();
  }
  if (STEPD_USE_DEEP_SLEEP && now >= MIN_UPTIME_BEFORE_SLEEP_MS) {
    if (sampling && now - last_activity_ms >= NO_MOTION_SLEEP_MS) {
      enterDeepSleepNow();
    } else if (!sampling && !identifying && now - last_activity_ms >= IDLE_SLEEP_MS) {
      enterDeepSleepNow();
    }
  }
  // identify: blink while asked, LED off otherwise (flag, so millis() wrap can never light it)
  if (identifying && static_cast<int32_t>(identify_until - now) <= 0) identifying = false;
  power.led(identifying && (((identify_until - now) / 200) & 1));
}

uint32_t slice() {
  if (sampling) return profile == Profile::Realtime ? SLICE_REALTIME_MS : SLICE_EFFICIENT_MS;
  if (identifying) return 50;
  if (!ble.connected() && adv == Adv::Parked) return SLICE_PARKED_MS;
  return SLICE_IDLE_MS;
}

}  // namespace

void setup() {
#if STEPD_DEBUG
  Serial.begin(115200);
#endif
  power.begin();
  loadRole();
  if (!imu.begin()) { state = State::ImuError; LOG("imu not found"); }
  else imu.powerOff();   // keep IMU rail OFF (~0 uA) until the app sends START
  last_activity_ms = millis();
  // Brief power-on flash so the user immediately sees the sensor booted and is ready to connect
  power.led(true);
  delay(150);
  power.led(false);
  // the BLE stack boots on its own and reports sl_bt_evt_system_boot_id → handle(Boot)
}

void loop() {
  BleEvent e;
  for (int i = 0; i < 16 && ble.poll(e); ++i) handle(e);
  const uint32_t now = millis();
  if (sampling) drainImu(now);
  if (conn_settling && (!ble.connected() || sampling || now - conn_since >= CONN_SETTLE_MS)) {
    conn_settling = false;
    if (ble.connected() && !sampling) ble.setConnParams(CONN_IDLE);
  }
  transmit();
  housekeeping(now);
  power.sleep(slice());
}

#include "lsm6ds3tr.h"
#include "../config.h"

namespace stepd {
namespace {
constexpr uint8_t kWhoAmI = 0x0F, kWhoAmIValue = 0x6A;
constexpr uint8_t kFifoCtrl1 = 0x06, kFifoCtrl2 = 0x07, kFifoCtrl3 = 0x08, kFifoCtrl5 = 0x0A;
constexpr uint8_t kCtrl1Xl = 0x10, kCtrl2G = 0x11, kCtrl3C = 0x12, kCtrl6C = 0x15, kCtrl7G = 0x16;
constexpr uint8_t kFifoStatus1 = 0x3A, kFifoDataOutL = 0x3E;
constexpr uint8_t kWordsPerSample = 6;   // gyro X Y Z, then accel X Y Z (FIFO pattern 0..5)
// protocol ODR code (1 = 26 Hz … 4 = 208 Hz) → register ODR field (0010 = 26 Hz … 0101 = 208 Hz)
uint8_t regOdr(uint8_t odr) { return static_cast<uint8_t>(odr + 1); }
uint32_t hz(uint8_t odr) { static const uint16_t t[] = {0, 26, 52, 104, 208}; return odr >= 1 && odr <= 4 ? t[odr] : 104; }
}  // namespace

bool Lsm6ds3tr::write(uint8_t reg, uint8_t v) {
  bus_->beginTransmission(addr_);
  bus_->write(reg);
  bus_->write(v);
  return bus_->endTransmission() == 0;
}

bool Lsm6ds3tr::read(uint8_t reg, uint8_t* buf, uint8_t n) {
  bus_->beginTransmission(addr_);
  bus_->write(reg);
  if (bus_->endTransmission(false) != 0) return false;
  if (bus_->requestFrom(addr_, n) != n) return false;
  for (uint8_t i = 0; i < n; ++i) {
    const int c = bus_->read();
    if (c < 0) return false;
    buf[i] = static_cast<uint8_t>(c);
  }
  return true;
}

bool Lsm6ds3tr::begin() {
  pinMode(PIN_IMU_POWER, OUTPUT);
  digitalWrite(PIN_IMU_POWER, HIGH);
  powered_ = true;
  delay(15);   // boot time after power-up (datasheet: 10 ms typ.)
  TwoWire* buses[] = {&Wire1, &Wire};
  const uint8_t addrs[] = {IMU_ADDR_PRIMARY, IMU_ADDR_SECONDARY};
  for (TwoWire* b : buses) {
    b->begin();
    b->setClock(IMU_I2C_HZ);
    for (uint8_t a : addrs) {
      bus_ = b;
      addr_ = a;
      uint8_t id = 0;
      if (read(kWhoAmI, &id, 1) && id == kWhoAmIValue) {
        // BDU + auto-increment; everything else at reset defaults
        ok_ = write(kCtrl3C, 0x44) && stop();
        return ok_;
      }
    }
  }
  bus_ = nullptr;
  ok_ = false;
  return false;
}

bool Lsm6ds3tr::start(uint8_t odr) {
  if (!powered_ || !bus_) {
    if (!begin()) return false;
  }
  odr_ = odr;
  const uint8_t r = regOdr(odr);
  period_us_ = 1000000UL / hz(odr);
  ok_ = write(kCtrl3C, 0x44)
     && write(kCtrl6C, 0x10)                       // accel high-performance off (low-power/normal)
     && write(kCtrl7G, 0x80)                       // gyro high-performance off
     && write(kCtrl1Xl, static_cast<uint8_t>((r << 4) | 0x0C))   // ±8 g
     && write(kCtrl2G, static_cast<uint8_t>((r << 4) | 0x0C))    // ±2000 dps
     && write(kFifoCtrl5, 0x00)                    // bypass: clears the FIFO
     && write(kFifoCtrl1, 0x00) && write(kFifoCtrl2, 0x00)
     && write(kFifoCtrl3, 0x09)                    // gyro + accel into FIFO, no decimation
     && write(kFifoCtrl5, static_cast<uint8_t>((r << 3) | 0x06));   // continuous mode at the ODR
  // drop the first 0.1 s of samples (ceil(0.1 × ODR)) — counted, so it works however late we drain
  discard_ = static_cast<uint16_t>((hz(odr) * IMU_START_DISCARD_MS + 999) / 1000);
  return ok_;
}

// bypass then continuous again: empties the FIFO (used when it overflowed and reports level 0)
bool Lsm6ds3tr::restartFifo() {
  return write(kFifoCtrl5, 0x00) && write(kFifoCtrl5, static_cast<uint8_t>((regOdr(odr_) << 3) | 0x06));
}

bool Lsm6ds3tr::stop() {
  if (!bus_ || !powered_) return true;
  return write(kFifoCtrl5, 0x00) && write(kCtrl1Xl, 0x00) && write(kCtrl2G, 0x00);
}

void Lsm6ds3tr::powerOff() {
  if (powered_) {
    stop();
    if (bus_) bus_->end();
    powered_ = false;
  }
  pinMode(PIN_IMU_POWER, OUTPUT);
  digitalWrite(PIN_IMU_POWER, LOW);
}

bool Lsm6ds3tr::readFifoWords(int16_t* words, int n) {
  uint8_t buf[IMU_FIFO_BURST_BYTES];
  int done = 0;
  while (done < n) {
    int want = (n - done) * 2;
    if (want > IMU_FIFO_BURST_BYTES) want = IMU_FIFO_BURST_BYTES;
    if (!read(kFifoDataOutL, buf, static_cast<uint8_t>(want))) return false;
    for (int i = 0; i < want; i += 2) words[done++] = static_cast<int16_t>(buf[i] | (buf[i + 1] << 8));
  }
  return true;
}

int Lsm6ds3tr::drain(Sample* out, int cap, uint32_t now_ms, bool& overrun) {
  overrun = false;
  if (!bus_ || !ok_) return -1;
  uint8_t st[4];
  if (!read(kFifoStatus1, st, 4)) return -1;   // FIFO_STATUS1..4
  overrun = (st[1] & 0x40) != 0;
  uint16_t level = static_cast<uint16_t>(((st[1] & 0x07) << 8) | st[0]);   // words waiting
  // DIFF_FIFO is 11 bits: a completely full FIFO can read as 0 with OVER_RUN set — restart it
  // instead of reading 0 samples forever (the loss is reported through `overrun`)
  if (overrun && level == 0) return restartFifo() ? 0 : -1;
  const uint16_t pattern = static_cast<uint16_t>(((st[3] & 0x03) << 8) | st[2]);
  // re-align to the start of a sample: discard the words of a partly read one
  if (pattern != 0) {
    int16_t junk[kWordsPerSample];
    const int skip = kWordsPerSample - (pattern % kWordsPerSample);
    if (skip > level) return 0;
    if (!readFifoWords(junk, skip)) return -1;
    level = static_cast<uint16_t>(level - skip);
  }
  int count = level / kWordsPerSample;
  if (count > cap) count = cap;
  int16_t w[kWordsPerSample];
  int kept = 0;
  for (int i = 0; i < count; ++i) {
    if (!readFifoWords(w, kWordsPerSample)) return -1;
    if (discard_) { --discard_; continue; }
    Sample& s = out[kept++];
    s.v[0] = w[3]; s.v[1] = w[4]; s.v[2] = w[5];   // accel
    s.v[3] = w[0]; s.v[4] = w[1]; s.v[5] = w[2];   // gyro
    // the newest sample is "now"; earlier ones are one period apart
    s.t_ms = now_ms - static_cast<uint32_t>((static_cast<uint64_t>(count - 1 - i) * period_us_) / 1000);
  }
  return kept;
}

}  // namespace stepd

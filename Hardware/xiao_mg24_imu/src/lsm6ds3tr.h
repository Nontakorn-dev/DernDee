// LSM6DS3TR-C driver, register level, FIFO-based: the IMU batches samples itself so the MCU
// wakes a few times per second instead of once per sample.
#pragma once
#include <Arduino.h>
#include <Wire.h>
#include "stepd_protocol.h"

namespace stepd {

class Lsm6ds3tr {
 public:
  // probe Wire1 then Wire, address 0x6A then 0x6B; true when WHO_AM_I == 0x6A
  bool begin();
  // odr: protocol code 1..4 (26/52/104/208 Hz). Powers up the rail if off and starts continuous FIFO.
  bool start(uint8_t odr);
  // accel + gyro power-down (≈3 µA) while keeping the rail up
  bool stop();
  // cut IMU power rail (PD5 = LOW) and release I2C (~0 µA while idle)
  void powerOff();
  // drain complete samples from the FIFO into out[0..cap). Returns count, or −1 on I2C error.
  // overrun is set when the FIFO overflowed since the last read (samples were lost on-chip).
  int drain(Sample* out, int cap, uint32_t now_ms, bool& overrun);
  bool ok() const { return ok_; }
  bool powered() const { return powered_; }
  // STATUS full-scale byte: high nibble accel range (0 ±2, 1 ±4, 2 ±8, 3 ±16 g), low nibble gyro
  // range (0 250, 1 500, 2 1000, 3 2000 dps) → ±8 g, ±2000 dps = 0x23
  uint8_t fullScaleCode() const { return 0x23; }

 private:
  bool write(uint8_t reg, uint8_t v);
  bool read(uint8_t reg, uint8_t* buf, uint8_t n);
  bool readFifoWords(int16_t* words, int n);
  bool restartFifo();
  TwoWire* bus_ = nullptr;
  uint8_t addr_ = 0;
  bool ok_ = false;
  bool powered_ = false;
  uint8_t odr_ = 0;
  uint16_t discard_ = 0;   // samples still to drop after START (gyro start-up)
  uint32_t period_us_ = 0;
};

}  // namespace stepd

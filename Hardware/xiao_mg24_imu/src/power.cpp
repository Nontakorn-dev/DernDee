#include "power.h"
#include "../config.h"
#if STEPD_USE_LOWPOWER_SLEEP || STEPD_USE_DEEP_SLEEP
#include <ArduinoLowPower.h>
#endif

namespace stepd {
namespace {

void flashShiftOut(uint8_t data) {
  for (int i = 7; i >= 0; --i) {
    digitalWrite(PIN_FLASH_MOSI, (data >> i) & 1 ? HIGH : LOW);
    digitalWrite(PIN_FLASH_CLK, HIGH);
    delayMicroseconds(1);
    digitalWrite(PIN_FLASH_CLK, LOW);
    delayMicroseconds(1);
  }
}

}  // namespace

void Power::powerDownFlash() {
  pinMode(PIN_FLASH_CS, OUTPUT);
  pinMode(PIN_FLASH_CLK, OUTPUT);
  pinMode(PIN_FLASH_MOSI, OUTPUT);
  pinMode(PIN_FLASH_MISO, INPUT);
  digitalWrite(PIN_FLASH_CS, HIGH);
  digitalWrite(PIN_FLASH_CLK, LOW);
  digitalWrite(PIN_FLASH_MOSI, LOW);
  delayMicroseconds(5);
  // 0xB9: JEDEC SPI Flash Deep Power-Down (drops onboard 4 MB flash to <1 uA)
  digitalWrite(PIN_FLASH_CS, LOW);
  flashShiftOut(0xB9);
  digitalWrite(PIN_FLASH_CS, HIGH);
  delayMicroseconds(5);
}

void Power::begin() {
  pinMode(PIN_MIC_POWER, OUTPUT);
  digitalWrite(PIN_MIC_POWER, LOW);
  pinMode(PIN_BAT_ENABLE, OUTPUT);
  digitalWrite(PIN_BAT_ENABLE, LOW);
  pinMode(PIN_RF_SWITCH_POWER, OUTPUT);
  digitalWrite(PIN_RF_SWITCH_POWER, HIGH);
  pinMode(PIN_RF_SWITCH_SELECT, OUTPUT);
  digitalWrite(PIN_RF_SWITCH_SELECT, LOW);
  pinMode(PIN_USER_LED, OUTPUT);
  led(false);
  powerDownFlash();
  analogReadResolution(12);
}

void Power::led(bool on) { digitalWrite(PIN_USER_LED, (on ^ LED_ACTIVE_LOW) ? HIGH : LOW); }

Battery Power::readBattery() {
  digitalWrite(PIN_BAT_ENABLE, HIGH);
  delay(BAT_SETTLE_MS);
  uint32_t sum = 0;
  for (int i = 0; i < 4; ++i) sum += static_cast<uint32_t>(analogRead(PIN_BAT_SENSE));
  digitalWrite(PIN_BAT_ENABLE, LOW);
  const float mv = (static_cast<float>(sum) / 4.0f) * BAT_ADC_REF_MV / 4095.0f * 2.0f;   // 2:1 divider
  Battery b{static_cast<uint16_t>(mv), 0};
  // single-cell LiPo, rough linear map 3.30 V → 0 %, 4.15 V → 100 %
  const int pct = static_cast<int>((mv - 3300.0f) * 100.0f / 850.0f);
  b.pct = static_cast<uint8_t>(pct < 0 ? 0 : pct > 100 ? 100 : pct);
  return b;
}

void Power::sleep(uint32_t ms) {
  if (!ms) return;
#if STEPD_USE_LOWPOWER_SLEEP
  LowPower.sleep(ms);
#else
  delay(ms);
#endif
}

void Power::enterDeepSleep() {
  led(false);
  digitalWrite(PIN_BAT_ENABLE, LOW);
  digitalWrite(PIN_MIC_POWER, LOW);
  pinMode(PIN_IMU_POWER, OUTPUT);
  digitalWrite(PIN_IMU_POWER, LOW);
  digitalWrite(PIN_RF_SWITCH_POWER, LOW);
  digitalWrite(PIN_RF_SWITCH_SELECT, LOW);
  powerDownFlash();
  delay(5);
#if STEPD_USE_DEEP_SLEEP
  LowPower.deepSleep();
#endif
}

}  // namespace stepd

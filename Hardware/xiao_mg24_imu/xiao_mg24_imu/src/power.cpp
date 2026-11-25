#include "power.h"
#include "../config.h"
#if STEPD_USE_LOWPOWER_SLEEP
#include <ArduinoLowPower.h>
#endif

namespace stepd {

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

}  // namespace stepd

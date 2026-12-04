// Power housekeeping: rails that stay off, gated battery measurement, LED, and the loop sleep.
#pragma once
#include <Arduino.h>

namespace stepd {

struct Battery { uint16_t mv; uint8_t pct; };

class Power {
 public:
  void begin();                 // mic rail off, flash deep power-down, LED off, divider off, RF switch -> onboard antenna
  Battery readBattery();        // divider powered for a few ms only
  void led(bool on);
  void sleep(uint32_t ms);      // EM2 via ArduinoLowPower when enabled, else delay()
  void powerDownFlash();        // send 0xB9 Deep Power-Down to the onboard 4 MB SPI flash
  void enterDeepSleep();        // shut down all peripheral rails and enter EM4 (~2 uA)
};

}  // namespace stepd

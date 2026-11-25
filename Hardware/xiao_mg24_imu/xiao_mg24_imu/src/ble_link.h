// BLE side of the node on the Silicon Labs "BLE (Silabs)" stack (BGAPI, dynamic GATT).
// sl_bt_on_event() runs in the stack's context and only copies what loop() needs into a small
// single-producer / single-consumer queue; every sl_bt_* command is issued from loop().
#pragma once
#include <Arduino.h>
#include <atomic>
#include "stepd_protocol.h"
#include "../config.h"

namespace stepd {

enum class BleEvtType : uint8_t { Boot, Opened, Closed, Mtu, Write, Cccd, Overflow };

struct BleEvent {
  BleEvtType type;
  uint8_t conn;
  uint16_t handle;   // Write / Cccd: characteristic handle
  uint16_t value;    // Mtu: ATT MTU · Cccd: client config flags · Closed: reason
  uint8_t len;       // Write: payload length
  uint8_t data[16];  // Write: payload (CTRL commands are ≤ 8 bytes)
};

class BleLink {
 public:
  static constexpr uint8_t kNoConnection = 0xFF;

  // stack booted: TX power, MTU, GATT database, advertising data. Name "StepD-XXXX".
  bool begin();
  // from sl_bt_on_event only
  void push(const BleEvent& e);
  // from loop(): next queued event
  bool poll(BleEvent& e);
  // apply one event to the link bookkeeping (connection, MTU, notification subscriptions)
  void apply(const BleEvent& e);

  bool advertise(uint32_t interval);   // 0.625 ms units; restarts with the new interval
  void stopAdvertising();
  void setConnParams(const ConnParams& p);
  void disconnect();
  void preferFastPhy();
  // after a queue overflow: true if the connection we think we have still exists
  bool resync();

  // false → the stack's TX queue is full (try again later; nothing was sent)
  bool notifyData(const uint8_t* p, size_t n);
  bool notifyStatus(const uint8_t* p, size_t n);
  void setStatusValue(const uint8_t* p, size_t n);   // for GATT reads
  void setBattery(uint8_t pct);

  bool connected() const { return conn_ != kNoConnection; }
  bool dataEnabled() const { return connected() && data_notify_; }
  bool statusEnabled() const { return connected() && status_notify_; }
  uint16_t mtu() const { return mtu_; }
  bool isCtrl(uint16_t handle) const { return handle == ctrl_; }
  const char* name() const { return name_; }

  uint8_t failStep() const { return fail_step_; }
  uint32_t failCode() const { return fail_code_; }

 private:
  bool chk(uint8_t step, uint32_t status);
  uint8_t fail_step_ = 0;
  uint32_t fail_code_ = 0;
  static constexpr uint8_t kQueue = 32;   // power of two
  BleEvent q_[kQueue];
  std::atomic<uint8_t> head_{0}, tail_{0};
  std::atomic<bool> overflowed_{false};
  uint8_t conn_ = kNoConnection;
  uint8_t adv_ = 0xFF;
  uint16_t mtu_ = 23;
  uint16_t data_ = 0, ctrl_ = 0, status_ = 0, battery_ = 0;
  bool data_notify_ = false, status_notify_ = false, battery_notify_ = false;
  bool ready_ = false;
  char name_[16] = "StepD";
};

extern BleLink ble;

}  // namespace stepd

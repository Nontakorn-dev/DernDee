#include "ble_link.h"
#include <string.h>

#if !defined(ARDUINO_SILABS_STACK_BLE_SILABS) && !defined(BLE_STACK_SILABS)
#error "Select Tools > Protocol stack > \"BLE (Silabs)\" (board option protocol_stack=ble_silabs)."
#endif
#include "sl_bt_api.h"

namespace stepd {

BleLink ble;

void BleLink::push(const BleEvent& e) {
  const uint8_t h = head_.load(std::memory_order_relaxed);
  const uint8_t next = static_cast<uint8_t>((h + 1) & (kQueue - 1));
  if (next == tail_.load(std::memory_order_acquire)) {
    overflowed_.store(true, std::memory_order_release);   // loop() reports it and re-syncs
    return;
  }
  q_[h] = e;
  head_.store(next, std::memory_order_release);
}

bool BleLink::poll(BleEvent& e) {
  if (overflowed_.exchange(false, std::memory_order_acq_rel)) { e = BleEvent{}; e.type = BleEvtType::Overflow; return true; }
  const uint8_t t = tail_.load(std::memory_order_relaxed);
  if (t == head_.load(std::memory_order_acquire)) return false;
  e = q_[t];
  tail_.store(static_cast<uint8_t>((t + 1) & (kQueue - 1)), std::memory_order_release);
  return true;
}

void BleLink::apply(const BleEvent& e) {
  // a connection-scoped event while we think we are not connected: the Opened event was dropped
  if (conn_ == kNoConnection && (e.type == BleEvtType::Write || e.type == BleEvtType::Cccd || e.type == BleEvtType::Mtu) && e.conn != kNoConnection) {
    conn_ = e.conn;
    mtu_ = 23;
  }
  switch (e.type) {
    case BleEvtType::Opened: conn_ = e.conn; mtu_ = 23; data_notify_ = status_notify_ = battery_notify_ = false; break;
    case BleEvtType::Closed: if (e.conn == conn_) { conn_ = kNoConnection; data_notify_ = status_notify_ = battery_notify_ = false; } break;
    case BleEvtType::Mtu: mtu_ = e.value; break;
    case BleEvtType::Cccd: {
      const bool on = (e.value & 0x1) != 0;   // sl_bt_gatt_server_notification
      if (e.handle == data_) data_notify_ = on;
      else if (e.handle == status_) status_notify_ = on;
      else if (e.handle == battery_) battery_notify_ = on;
      break;
    }
    default: break;
  }
}

static bool ok(sl_status_t s) { return s == SL_STATUS_OK; }

// remembers the first GATT/advertising build step that failed (for the serial log)
bool BleLink::chk(uint8_t step, uint32_t status) {
  if (status == SL_STATUS_OK) return true;
  if (!fail_step_) { fail_step_ = step; fail_code_ = status; }
  return false;
}

bool BleLink::begin() {
  int16_t set_min = 0, set_max = 0;
  sl_bt_system_set_tx_power(TX_POWER_DECI_DBM, TX_POWER_DECI_DBM, &set_min, &set_max);
  uint16_t mtu_out = 0;
  sl_bt_gatt_server_set_max_mtu(MAX_MTU, &mtu_out);

  bd_addr addr;
  uint8_t addr_type = 0;
  if (ok(sl_bt_system_get_identity_address(&addr, &addr_type)))
    snprintf(name_, sizeof name_, "%s%02X%02X", STEPD_NAME_PREFIX, addr.addr[1], addr.addr[0]);

  uint16_t session = 0;
  if (!ok(sl_bt_gattdb_new_session(&session))) return false;
  bool good = true;

  // Generic Access: device name
  {
    const uint8_t uuid[2] = {0x00, 0x18};
    uint16_t svc = 0, chr = 0;
    good &= chk(1, sl_bt_gattdb_add_service(session, sl_bt_gattdb_primary_service, 0, sizeof uuid, uuid, &svc));
    const sl_bt_uuid_16_t name_uuid = {{0x00, 0x2A}};
    good &= chk(2, sl_bt_gattdb_add_uuid16_characteristic(session, svc, SL_BT_GATTDB_CHARACTERISTIC_READ, 0, 0, name_uuid,
                                                     sl_bt_gattdb_fixed_length_value, static_cast<uint16_t>(strlen(name_)),
                                                     strlen(name_), reinterpret_cast<const uint8_t*>(name_), &chr));
    good &= chk(3, sl_bt_gattdb_start_characteristic(session, chr));
    good &= chk(4, sl_bt_gattdb_start_service(session, svc));
  }
  // Battery Service 0x180F / Battery Level 0x2A19
  {
    const uint8_t uuid[2] = {0x0F, 0x18};
    uint16_t svc = 0;
    const uint8_t init = 100;
    good &= chk(5, sl_bt_gattdb_add_service(session, sl_bt_gattdb_primary_service, 0, sizeof uuid, uuid, &svc));
    const sl_bt_uuid_16_t lvl = {{0x19, 0x2A}};
    good &= chk(6, sl_bt_gattdb_add_uuid16_characteristic(session, svc, SL_BT_GATTDB_CHARACTERISTIC_READ | SL_BT_GATTDB_CHARACTERISTIC_NOTIFY, 0, 0, lvl,
                                                     sl_bt_gattdb_fixed_length_value, 1, 1, &init, &battery_));
    good &= chk(7, sl_bt_gattdb_start_characteristic(session, battery_));
    good &= chk(8, sl_bt_gattdb_start_service(session, svc));
  }
  // StepD service (advertised) with DATA / CTRL / STATUS
  {
    uint16_t svc = 0;
    good &= chk(9, sl_bt_gattdb_add_service(session, sl_bt_gattdb_primary_service, SL_BT_GATTDB_ADVERTISED_SERVICE, 16, kUuidService, &svc));
    uuid_128 u;
    memcpy(u.data, kUuidData, 16);
    good &= chk(10, sl_bt_gattdb_add_uuid128_characteristic(session, svc, SL_BT_GATTDB_CHARACTERISTIC_NOTIFY, 0, 0, u,
                                                      sl_bt_gattdb_variable_length_value, kMaxPacketBytes, 0, nullptr, &data_));
    good &= chk(11, sl_bt_gattdb_start_characteristic(session, data_));
    memcpy(u.data, kUuidCtrl, 16);
    good &= chk(12, sl_bt_gattdb_add_uuid128_characteristic(session, svc, SL_BT_GATTDB_CHARACTERISTIC_WRITE | SL_BT_GATTDB_CHARACTERISTIC_WRITE_NO_RESPONSE, 0, 0, u,
                                                      sl_bt_gattdb_variable_length_value, 20, 0, nullptr, &ctrl_));
    good &= chk(13, sl_bt_gattdb_start_characteristic(session, ctrl_));
    memcpy(u.data, kUuidStatus, 16);
    uint8_t zero[kStatusBytes] = {0};
    good &= chk(14, sl_bt_gattdb_add_uuid128_characteristic(session, svc, SL_BT_GATTDB_CHARACTERISTIC_READ | SL_BT_GATTDB_CHARACTERISTIC_NOTIFY, 0, 0, u,
                                                      sl_bt_gattdb_fixed_length_value, kStatusBytes, kStatusBytes, zero, &status_));
    good &= chk(15, sl_bt_gattdb_start_characteristic(session, status_));
    good &= chk(16, sl_bt_gattdb_start_service(session, svc));
  }
  good &= chk(17, sl_bt_gattdb_commit(session));

  good &= chk(18, sl_bt_advertiser_create_set(&adv_));
  // advertising packet: flags + the 128-bit service UUID (the web client filters on it)
  uint8_t adv[3 + 2 + 16] = {0x02, 0x01, 0x06, 0x11, 0x07};
  memcpy(adv + 5, kUuidService, 16);
  good &= chk(19, sl_bt_legacy_advertiser_set_data(adv_, sl_bt_advertiser_advertising_data_packet, sizeof adv, adv));
  // scan response: complete local name
  uint8_t sr[2 + sizeof name_];
  const uint8_t nlen = static_cast<uint8_t>(strlen(name_));
  sr[0] = static_cast<uint8_t>(nlen + 1);
  sr[1] = 0x09;
  memcpy(sr + 2, name_, nlen);
  good &= chk(20, sl_bt_legacy_advertiser_set_data(adv_, sl_bt_advertiser_scan_response_packet, static_cast<size_t>(nlen + 2), sr));
  ready_ = good;
  return good;
}

bool BleLink::advertise(uint32_t interval) {
  if (adv_ == 0xFF) return false;
  sl_bt_advertiser_stop(adv_);
  if (!ok(sl_bt_advertiser_set_timing(adv_, interval, interval + interval / 8, 0, 0))) return false;
  return ok(sl_bt_legacy_advertiser_start(adv_, sl_bt_legacy_advertiser_connectable));
}

void BleLink::stopAdvertising() { if (adv_ != 0xFF) sl_bt_advertiser_stop(adv_); }

void BleLink::setConnParams(const ConnParams& p) {
  if (connected()) sl_bt_connection_set_parameters(conn_, p.min_int, p.max_int, p.latency, p.timeout, 0, 0xFFFF);
}

bool BleLink::resync() {
  if (!connected()) return false;
  // a cheap command on the connection handle: fails once the connection is gone
  int8_t rssi = 0;
  if (ok(sl_bt_connection_get_median_rssi(conn_, &rssi))) return true;
  conn_ = kNoConnection;
  data_notify_ = status_notify_ = battery_notify_ = false;
  return false;
}

void BleLink::preferFastPhy() { if (connected()) sl_bt_connection_set_preferred_phy(conn_, sl_bt_gap_phy_2m, sl_bt_gap_phy_1m | sl_bt_gap_phy_2m); }

void BleLink::disconnect() { if (connected()) sl_bt_connection_close(conn_); }

bool BleLink::notifyData(const uint8_t* p, size_t n) {
  if (!dataEnabled() || n + 3 > mtu_) return false;
  return ok(sl_bt_gatt_server_send_notification(conn_, data_, n, p));
}

bool BleLink::notifyStatus(const uint8_t* p, size_t n) {
  setStatusValue(p, n);
  // nobody subscribed, or an MTU too small for it: the value is still readable, and DATA must not
  // be blocked behind a notification the stack would refuse forever
  if (!statusEnabled() || n + 3 > mtu_) return true;
  return ok(sl_bt_gatt_server_send_notification(conn_, status_, n, p));
}

void BleLink::setStatusValue(const uint8_t* p, size_t n) { if (status_) sl_bt_gatt_server_write_attribute_value(status_, 0, n, p); }

void BleLink::setBattery(uint8_t pct) {
  if (!battery_) return;
  sl_bt_gatt_server_write_attribute_value(battery_, 0, 1, &pct);
  if (connected() && battery_notify_) sl_bt_gatt_server_send_notification(conn_, battery_, 1, &pct);
}

}  // namespace stepd

// Stack event callback: copy, enqueue, return. No BGAPI commands here.
void sl_bt_on_event(sl_bt_msg_t* evt) {
  using namespace stepd;
  BleEvent e{};
  switch (SL_BT_MSG_ID(evt->header)) {
    case sl_bt_evt_system_boot_id: e.type = BleEvtType::Boot; break;
    case sl_bt_evt_connection_opened_id: e.type = BleEvtType::Opened; e.conn = evt->data.evt_connection_opened.connection; break;
    case sl_bt_evt_connection_closed_id:
      e.type = BleEvtType::Closed; e.conn = evt->data.evt_connection_closed.connection; e.value = evt->data.evt_connection_closed.reason; break;
    case sl_bt_evt_gatt_mtu_exchanged_id: e.type = BleEvtType::Mtu; e.conn = evt->data.evt_gatt_mtu_exchanged.connection; e.value = evt->data.evt_gatt_mtu_exchanged.mtu; break;
    case sl_bt_evt_gatt_server_characteristic_status_id:
      if (evt->data.evt_gatt_server_characteristic_status.status_flags != sl_bt_gatt_server_client_config) return;
      e.type = BleEvtType::Cccd;
      e.conn = evt->data.evt_gatt_server_characteristic_status.connection;
      e.handle = evt->data.evt_gatt_server_characteristic_status.characteristic;
      e.value = evt->data.evt_gatt_server_characteristic_status.client_config_flags;
      break;
    case sl_bt_evt_gatt_server_attribute_value_id: {
      const auto& a = evt->data.evt_gatt_server_attribute_value;
      e.type = BleEvtType::Write;
      e.conn = a.connection;
      e.handle = a.attribute;
      e.len = a.value.len > sizeof e.data ? static_cast<uint8_t>(sizeof e.data) : a.value.len;
      memcpy(e.data, a.value.data, e.len);
      if (a.value.len > sizeof e.data) e.len = 0xFF;   // oversized: reported as a bad command
      break;
    }
    default: return;
  }
  ble.push(e);
}

// Native iOS / iPadOS (CoreBluetooth) & Android BLE transport via `@capacitor-community/bluetooth-le`.
// Designed for maximum clinical stability on iPhone & iPad:
//  - Uses Apple CoreBluetooth directly (no Safari Web Bluetooth limits)
//  - Auto-restores remembered peripherals on app launch via `getDevices(deviceIds)` & `getConnectedDevices`
//  - Sets Thai display strings for the native BLE chooser
//  - Serialized GATT queue with timeouts + retry on `startNotifications`
//  - Cleans up `stopNotifications` and listeners on drop so callbacks never double-fire
//  - Coalesces rapid ACK / GET_STATUS writes and drops stale writes on disconnect
//  - Watches Bluetooth power state (`onEnabledChanged`) to recover immediately if BT is toggled on iPad
import { SERVICE_UUID, DATA_UUID, CTRL_UUID, STATUS_UUID, OP } from './protocol.js';
import { ensureRustCore } from './rustCore.js';

const BACKOFF_MS = [500, 1000, 2000, 3500, 5000];
const OP_TIMEOUT_MS = 10000;
const NOTIFY_RETRIES = 2;
const BATTERY_SERVICE_UUID = '0000180f-0000-1000-8000-00805f9b34fb';
const BATTERY_LEVEL_UUID = '00002a19-0000-1000-8000-00805f9b34fb';
const passThrough = (fn) => fn();

function getCapBle() {
  if (globalThis.__STEPD_NATIVE__?.BluetoothLe) {
    return globalThis.__STEPD_NATIVE__.BluetoothLe;
  }
  const cap = globalThis.Capacitor;
  if (!cap?.Plugins?.BluetoothLe) return null;
  if (typeof cap.isNativePlatform === 'function' && !cap.isNativePlatform()) {
    return null;
  }
  return cap.Plugins.BluetoothLe;
}

export function isCapacitorBleAvailable() {
  return Boolean(getCapBle());
}

// @capacitor-community/bluetooth-le v7 iOS `Conversion.swift:stringToData` requires contiguous
// even-length hex with NO spaces (spaces trigger a native Swift `fatalError` crash!).
function bytesToHex(bytes) {
  return Array.from(bytes, (b) => (Number(b) & 0xff).toString(16).padStart(2, '0')).join('');
}

function hexOrViewToUint8Array(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof DataView) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (typeof value === 'string') {
    const clean = value.replace(/[^0-9a-fA-F]/g, '');
    const out = new Uint8Array(clean.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    return out;
  }
  return new Uint8Array(value || []);
}

let capInitPromise = null;

function withTimeout(promise, ms, message) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}

async function ensureCapInit() {
  const ble = getCapBle();
  if (!ble) throw new Error('Capacitor BluetoothLe plugin not available');
  if (!capInitPromise) {
    capInitPromise = (async () => {
      try {
        await withTimeout(
          ble.initialize({ androidNeverForLocation: true }),
          8000,
          'เปิดระบบบลูทูธไม่สำเร็จ กรุณาตรวจสอบสิทธิ์ Bluetooth ในการตั้งค่า iPhone/iPad แล้วลองใหม่',
        );
        if (typeof ble.setDisplayStrings === 'function') {
          await ble.setDisplayStrings({
            scanning: 'กำลังค้นหาเซนเซอร์ StepD…',
            cancel: 'ยกเลิก',
            availableDevices: 'เซนเซอร์ StepD ที่พบ',
            noDeviceFound: 'ไม่พบเซนเซอร์ กรุณาเปิดสวิตช์เซนเซอร์แล้วลองใหม่',
          }).catch(() => {});
        }
        // IMPORTANT: Never return the Capacitor Proxy from an async function (JS Promise resolution
        // accesses `.then` on returned Proxies, which hangs Capacitor's registerPlugin Proxy!).
        return true;
      } catch (err) {
        capInitPromise = null;
        throw err;
      }
    })();
  }
  await capInitPromise;
}

export async function requestCapacitorSensor() {
  await ensureRustCore();
  await ensureCapInit();
  const ble = getCapBle();
  if (typeof ble.isEnabled === 'function') {
    const res = await ble.isEnabled().catch(() => ({ value: true }));
    if (res && res.value === false) {
      throw new Error('กรุณาเปิดบลูทูธบน iPad / iPhone ก่อนเพิ่มเซนเซอร์');
    }
  }
  const device = await ble.requestDevice({
    services: [SERVICE_UUID],
    optionalServices: [BATTERY_SERVICE_UUID],
    displayMode: 'list',
  });
  return {
    id: device.deviceId,
    name: device.name || 'StepD',
    isCapacitor: true,
  };
}

let activeScanHandle = null;

/**
 * Starts a native CoreBluetooth LE scan and streams discovered peripherals to `onDevice`.
 * Much more reliable on iOS/iPadOS than `requestDevice()`'s UIAlertController/sheet modal.
 */
export async function startCapacitorScan({ onDevice, onStatus, allDevices = false } = {}) {
  await ensureRustCore();
  onStatus?.('กำลังเปิดระบบ CoreBluetooth…');
  await ensureCapInit();
  const ble = getCapBle();

  if (typeof ble.isEnabled === 'function') {
    const res = await withTimeout(ble.isEnabled(), 5000, 'ตรวจสอบสถานะบลูทูธไม่สำเร็จ').catch(() => ({ value: true }));
    if (res && res.value === false) {
      throw new Error('บลูทูธปิดอยู่ กรุณาเปิดบลูทูธใน Control Center ของ iPhone / iPad แล้วลองใหม่');
    }
  }

  await stopCapacitorScan();

  if (typeof ble.addListener === 'function') {
    activeScanHandle = await ble.addListener('onScanResult', (res) => {
      const dev = res?.device;
      if (!dev?.deviceId) return;
      const name = dev.name || res?.localName || '';
      const uuids = Array.isArray(res?.uuids) ? res.uuids.map((u) => String(u).toLowerCase()) : [];
      const isStepD =
        uuids.includes(SERVICE_UUID) ||
        /^StepD/i.test(name);
      if (!allDevices && !isStepD) return;
      onDevice?.({
        id: dev.deviceId,
        name: name || `BLE (${dev.deviceId.slice(0, 6)})`,
        rssi: typeof res?.rssi === 'number' ? res.rssi : null,
        isStepD,
        isCapacitor: true,
      });
    });
  }

  onStatus?.(allDevices ? 'กำลังสแกนอุปกรณ์ BLE ทั้งหมดรอบตัว…' : 'กำลังสแกนหาเซนเซอร์ StepD MG24…');
  // Use allowDuplicates on filtered StepD scans so iOS delivers scan-response localName updates
  // (StepD-XXXX) and live RSSI proximity without flooding unrelated BLE traffic.
  const scanOptions = allDevices
    ? { allowDuplicates: false }
    : { services: [SERVICE_UUID], allowDuplicates: true };
  await withTimeout(
    ble.requestLEScan(scanOptions),
    6000,
    'เริ่มสแกนบลูทูธไม่สำเร็จ กรุณาตรวจสอบสิทธิ์ Bluetooth ในการตั้งค่า',
  );
}

export async function stopCapacitorScan() {
  if (activeScanHandle) {
    try { await activeScanHandle.remove?.(); } catch { /* ignore */ }
    activeScanHandle = null;
  }
  const ble = getCapBle();
  if (ble && typeof ble.stopLEScan === 'function') {
    await ble.stopLEScan().catch(() => {});
  }
}

export async function openCapacitorAppSettings() {
  const ble = getCapBle();
  if (ble && typeof ble.openAppSettings === 'function') {
    await ble.openAppSettings().catch(() => {});
  }
}

/**
 * Retrieves previously paired StepD MG24 sensors on iOS/iPadOS via CoreBluetooth
 * `retrievePeripherals(withIdentifiers:)` and currently connected peripherals.
 */
export async function knownCapacitorSensors(savedDeviceIds = []) {
  const ble = getCapBle();
  if (!ble || savedDeviceIds.length === 0) return [];
  try {
    await ensureCapInit();
    const seen = new Map();
    if (typeof ble.getDevices === 'function') {
      const res = await ble.getDevices({ deviceIds: savedDeviceIds }).catch(() => ({ devices: [] }));
      for (const d of res?.devices || []) {
        if (d?.deviceId) seen.set(d.deviceId, { id: d.deviceId, name: d.name || 'StepD', isCapacitor: true });
      }
    }
    if (typeof ble.getConnectedDevices === 'function') {
      const res = await ble.getConnectedDevices({ services: [SERVICE_UUID] }).catch(() => ({ devices: [] }));
      for (const d of res?.devices || []) {
        if (d?.deviceId) seen.set(d.deviceId, { id: d.deviceId, name: d.name || 'StepD', isCapacitor: true });
      }
    }
    return [...seen.values()];
  } catch {
    return [];
  }
}

export async function watchCapacitorBluetoothEnabled(onChange) {
  const ble = getCapBle();
  if (!ble || typeof ble.addListener !== 'function' || typeof ble.startEnabledNotifications !== 'function') {
    return () => {};
  }
  try {
    await ensureCapInit();
    const handle = await ble.addListener('onEnabledChanged', (res) => {
      onChange?.(Boolean(res?.value));
    });
    await ble.startEnabledNotifications().catch(() => {});
    return () => {
      try { handle?.remove?.(); } catch { /* ignore */ }
      ble.stopEnabledNotifications?.().catch(() => {});
    };
  } catch {
    return () => {};
  }
}

export class CapacitorBleLink {
  constructor(device, { scope, connectGate = passThrough, onData, onStatus, onBattery, onState } = {}) {
    this.device = device;
    this.deviceId = device.id || device.deviceId;
    this.scope = scope.child('cap-ble:' + (device.name || this.deviceId));
    this.connectGate = connectGate;
    Object.assign(this, { onData, onStatus, onBattery, onState });
    this.state = 'idle';
    this.attempt = 0;
    this.reconnects = 0;
    this.writeFailures = 0;
    this.lastError = null;
    this.transport = 'capacitor-ble';
    this.generation = 0;
    this.queue = Promise.resolve();
    this.retry = null;
    this._hasConnectedOnce = false;
    this._pendingCoalesced = new Map();
    this._notifyHandles = [];
    this._subscribed = false;
  }

  get name() { return this.device.name || 'StepD'; }
  get id() { return this.deviceId; }
  get closed() { return this.scope.disposed; }

  set(state) {
    if (this.state === state) return;
    this.state = state;
    this.onState?.(state);
  }

  op(fn, label = 'gatt') {
    const run = this.queue.then(() => new Promise((resolve, reject) => {
      if (this.closed) {
        reject(new Error(`sensor ${label} aborted: link closed`));
        return;
      }
      const cancel = this.scope.timeout(() => reject(new Error(`sensor ${label} timed out`)), OP_TIMEOUT_MS);
      Promise.resolve().then(fn).then(
        (value) => { cancel(); resolve(value); },
        (error) => { cancel(); reject(error); },
      );
    }));
    this.queue = run.catch(() => {});
    return run;
  }

  async _startNotifyWithRetry(ble, characteristic, label, generation) {
    let lastErr = null;
    for (let attempt = 0; attempt <= NOTIFY_RETRIES; attempt++) {
      if (generation !== this.generation || this.closed) return;
      try {
        await this.op(
          () => ble.startNotifications({ deviceId: this.deviceId, service: SERVICE_UUID, characteristic }),
          label,
        );
        return;
      } catch (err) {
        lastErr = err;
        if (attempt < NOTIFY_RETRIES) {
          await this.scope.sleep(200 * (attempt + 1));
        }
      }
    }
    throw lastErr;
  }

  async connect() {
    if (this.closed || this.state === 'connected' || this.state === 'connecting') return;
    this.retry?.();
    this.retry = null;
    const generation = ++this.generation;
    this.set('connecting');
    try {
      await ensureRustCore();
      await ensureCapInit();
      const ble = getCapBle();
      await this.connectGate(async () => {
        if (generation !== this.generation || this.closed) return;
        // Register disconnect listener BEFORE connect() so instant disconnects are never missed.
        if (typeof ble.addListener === 'function') {
          const hDisc = await ble.addListener(`disconnected|${this.deviceId}`, () => {
            if (generation === this.generation) this.lost();
          });
          this._notifyHandles.push(hDisc);
        }
        await this.op(() => ble.connect({ deviceId: this.deviceId, timeout: OP_TIMEOUT_MS }), 'connect');
        // Android high connection priority (ignored cleanly on iOS CoreBluetooth)
        if (typeof ble.requestConnectionPriority === 'function') {
          await ble.requestConnectionPriority({ deviceId: this.deviceId, connectionPriority: 1 }).catch(() => {});
        }
        if (typeof ble.getServices === 'function') {
          await this.op(() => ble.getServices({ deviceId: this.deviceId }), 'services').catch(() => {});
        }
        if (generation !== this.generation || this.closed) return;

        if (typeof ble.addListener === 'function') {
          const svc = SERVICE_UUID.toLowerCase();
          const hData = await ble.addListener(`notification|${this.deviceId}|${svc}|${DATA_UUID.toLowerCase()}`, (ev) => {
            if (generation === this.generation) this.onData?.(hexOrViewToUint8Array(ev?.value));
          });
          this._notifyHandles.push(hData);
          const hStatus = await ble.addListener(`notification|${this.deviceId}|${svc}|${STATUS_UUID.toLowerCase()}`, (ev) => {
            if (generation === this.generation) this.onStatus?.(hexOrViewToUint8Array(ev?.value));
          });
          this._notifyHandles.push(hStatus);
        }

        await this._startNotifyWithRetry(ble, DATA_UUID, 'data notify', generation);
        await this._startNotifyWithRetry(ble, STATUS_UUID, 'status notify', generation);
        this._subscribed = true;
      });
      if (generation !== this.generation || this.closed) return;

      // Optional battery service
      try {
        const res = await this.op(() => ble.read({
          deviceId: this.deviceId,
          service: BATTERY_SERVICE_UUID,
          characteristic: BATTERY_LEVEL_UUID,
        }), 'battery');
        const b = hexOrViewToUint8Array(res?.value);
        if (b.length > 0) this.onBattery?.(b[0]);
      } catch { /* optional */ }

      if (generation !== this.generation || this.closed) return;
      if (this._hasConnectedOnce) this.reconnects++;
      this._hasConnectedOnce = true;
      this.attempt = 0;
      this.writeFailures = 0;
      this.lastError = null;
      this.set('connected');
    } catch (err) {
      if (this.closed || generation !== this.generation) return;
      this.lastError = String(err?.message || err);
      this.dropGatt();
      this.lost();
    }
  }

  _clearListeners() {
    for (const h of this._notifyHandles) {
      try { h?.remove?.(); } catch { /* ignore */ }
    }
    this._notifyHandles = [];
  }

  dropGatt() {
    this._clearListeners();
    const ble = getCapBle();
    if (ble) {
      if (this._subscribed && typeof ble.stopNotifications === 'function') {
        ble.stopNotifications({ deviceId: this.deviceId, service: SERVICE_UUID, characteristic: DATA_UUID }).catch(() => {});
        ble.stopNotifications({ deviceId: this.deviceId, service: SERVICE_UUID, characteristic: STATUS_UUID }).catch(() => {});
      }
      this._subscribed = false;
      ble.disconnect({ deviceId: this.deviceId }).catch(() => {});
    }
  }

  lost() {
    if (this.closed) return;
    this.generation++;
    this._pendingCoalesced.clear();
    this._clearListeners();
    this._subscribed = false;
    this.set('reconnecting');
    if (this.retry) return;
    const wait = BACKOFF_MS[Math.min(this.attempt++, BACKOFF_MS.length - 1)] + Math.round(Math.random() * 200);
    this.retry = this.scope.timeout(() => {
      this.retry = null;
      this.state = 'idle';
      this.connect();
    }, wait);
  }

  reset() {
    if (this.closed) return;
    this.dropGatt();
    this.lost();
  }

  async write(bytes) {
    if (this.state !== 'connected') return false;
    const ble = getCapBle();
    if (!ble) return false;
    const opCode = bytes?.[0];
    const coalesced = opCode === OP.ACK || opCode === OP.GET_STATUS;
    const writeGen = this.generation;
    if (coalesced) this._pendingCoalesced.set(opCode, bytes);

    try {
      await this.op(async () => {
        if (writeGen !== this.generation || this.state !== 'connected') return;
        let payload = bytes;
        if (coalesced) {
          const latest = this._pendingCoalesced.get(opCode);
          if (!latest) return;
          this._pendingCoalesced.delete(opCode);
          payload = latest;
        }
        if (!payload || !payload.length) return;
        const params = {
          deviceId: this.deviceId,
          service: SERVICE_UUID,
          characteristic: CTRL_UUID,
          value: bytesToHex(payload),
        };
        try {
          await ble.write(params);
        } catch (err) {
          if (typeof ble.writeWithoutResponse === 'function') {
            await ble.writeWithoutResponse(params);
            return;
          }
          throw err;
        }
      }, 'write');
      this.writeFailures = 0;
      return true;
    } catch (err) {
      if (this.closed) return false;
      this.writeFailures++;
      const msg = String(err?.message || err);
      this.lastError = msg;
      // Recover zombie/dropped idle links immediately instead of silently failing commands like Blink LED.
      if (
        writeGen === this.generation &&
        this.state === 'connected' &&
        (this.writeFailures >= 2 || /not connected|disconnect|timed? ?out|peripheral|invalid/i.test(msg))
      ) {
        this.reset();
      }
      return false;
    }
  }

  close() {
    this._pendingCoalesced.clear();
    this.scope.dispose();
    this.set('closed');
    this.dropGatt();
  }
}

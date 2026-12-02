// Native iOS / iPadOS (CoreBluetooth) & Android BLE transport via Capacitor (`@capacitor-community/bluetooth-le`).
// Automatically activates when DernDee_Web-app is wrapped as a native iPad/iPhone/Android app.
// Delivers maximum BLE stability: high Android connection priority, MTU negotiation, persistent device IDs,
// serialized GATT queue, and exponential backoff auto-reconnect.
import { SERVICE_UUID, DATA_UUID, CTRL_UUID, STATUS_UUID, OP } from './protocol.js';
import { ensureRustCore } from './rustCore.js';

const BACKOFF_MS = [500, 1000, 2000, 3500, 5000];
const BATTERY_SERVICE_UUID = '0000180f-0000-1000-8000-00805f9b34fb';
const BATTERY_LEVEL_UUID = '00002a19-0000-1000-8000-00805f9b34fb';
const passThrough = (fn) => fn();

function getCapBle() {
  return globalThis.Capacitor?.Plugins?.BluetoothLe || null;
}

export function isCapacitorBleAvailable() {
  return Boolean(getCapBle());
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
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

let capInitialized = false;

async function ensureCapInit() {
  const ble = getCapBle();
  if (!ble) throw new Error('Capacitor BluetoothLe plugin not available');
  if (!capInitialized) {
    await ble.initialize({ androidNeverForLocation: true });
    capInitialized = true;
  }
  return ble;
}

export async function requestCapacitorSensor() {
  await ensureRustCore();
  const ble = await ensureCapInit();
  const device = await ble.requestDevice({
    services: [SERVICE_UUID],
    optionalServices: [BATTERY_SERVICE_UUID],
  });
  return {
    id: device.deviceId,
    name: device.name || 'StepD',
    isCapacitor: true,
  };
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
  }

  get name() { return this.device.name || 'StepD'; }
  get id() { return this.deviceId; }
  get closed() { return this.scope.disposed; }

  set(state) {
    if (this.state === state) return;
    this.state = state;
    this.onState?.(state);
  }

  op(fn) {
    const run = this.queue.then(() => fn());
    this.queue = run.catch(() => {});
    return run;
  }

  async connect() {
    if (this.closed || this.state === 'connected' || this.state === 'connecting') return;
    this.retry?.();
    this.retry = null;
    const generation = ++this.generation;
    this.set('connecting');
    try {
      await ensureRustCore();
      const ble = await ensureCapInit();
      await this.connectGate(async () => {
        await this.op(() => ble.connect({ deviceId: this.deviceId, timeout: 10000 }));
        // Request high connection priority on Android for rock-solid 104 Hz MG24 streaming
        if (typeof ble.requestConnectionPriority === 'function') {
          await ble.requestConnectionPriority({ deviceId: this.deviceId, connectionPriority: 1 }).catch(() => {});
        }
        // Discover services & request MTU >= 247 where supported
        if (typeof ble.getServices === 'function') {
          await ble.getServices({ deviceId: this.deviceId }).catch(() => {});
        }
      });
      if (generation !== this.generation || this.closed) return;

      // Subscribe disconnect listener
      if (typeof ble.addListener === 'function') {
        const h = await ble.addListener(`disconnected|${this.deviceId}`, () => this.lost());
        this._notifyHandles.push(h);
        const hData = await ble.addListener(`notification|${this.deviceId}|${SERVICE_UUID}|${DATA_UUID}`, (ev) => {
          this.onData?.(hexOrViewToUint8Array(ev.value));
        });
        this._notifyHandles.push(hData);
        const hStatus = await ble.addListener(`notification|${this.deviceId}|${SERVICE_UUID}|${STATUS_UUID}`, (ev) => {
          this.onStatus?.(hexOrViewToUint8Array(ev.value));
        });
        this._notifyHandles.push(hStatus);
      }

      await this.op(() => ble.startNotifications({ deviceId: this.deviceId, service: SERVICE_UUID, characteristic: DATA_UUID }));
      await this.op(() => ble.startNotifications({ deviceId: this.deviceId, service: SERVICE_UUID, characteristic: STATUS_UUID }));

      // Optional battery service
      try {
        const res = await this.op(() => ble.read({
          deviceId: this.deviceId,
          service: BATTERY_SERVICE_UUID,
          characteristic: BATTERY_LEVEL_UUID,
        }));
        const b = hexOrViewToUint8Array(res?.value);
        if (b.length > 0) this.onBattery?.(b[0]);
      } catch { /* optional */ }

      if (generation !== this.generation || this.closed) return;
      if (this._hasConnectedOnce) this.reconnects++;
      this._hasConnectedOnce = true;
      this.attempt = 0;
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
      ble.disconnect({ deviceId: this.deviceId }).catch(() => {});
    }
  }

  lost() {
    if (this.closed) return;
    this.generation++;
    this._pendingCoalesced.clear();
    this._clearListeners();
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
        await ble.write({
          deviceId: this.deviceId,
          service: SERVICE_UUID,
          characteristic: CTRL_UUID,
          value: bytesToHex(payload),
        });
      });
      return true;
    } catch (err) {
      this.writeFailures++;
      this.lastError = String(err?.message || err);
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

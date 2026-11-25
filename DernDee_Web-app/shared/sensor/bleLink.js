// Web Bluetooth link to one StepD sensor (XIAO MG24 Sense).
//
// Stability rules:
//  - Every GATT operation goes through one serial queue (Chrome rejects overlapping operations)
//    and has a timeout, so a stalled step can never leave the link stuck on "connecting".
//  - Each connection attempt gets its own scope: characteristic listeners of a dead link are
//    removed before the next attempt, and a late result from an old attempt is ignored (generation).
//  - Connection set-up is serialized across sensors through `connectGate` (parallel GATT connects
//    are a common cause of GATT error 133 on Android).
//  - A dropped link reconnects with backoff until close() is called.
import { SERVICE_UUID, DATA_UUID, CTRL_UUID, STATUS_UUID } from './protocol.js';

const BACKOFF_MS = [500, 1000, 2000, 4000, 5000];
const OP_TIMEOUT_MS = 10000;
const passThrough = (fn) => fn();

export function bleSupport() {
  if (typeof navigator === 'undefined' || !navigator.bluetooth) {
    return { ok: false, reason: 'เบราว์เซอร์นี้เชื่อมต่อบลูทูธไม่ได้ ลองใช้ Chrome หรือ Edge บนแท็บเล็ต Android หรือคอมพิวเตอร์ (iPhone/iPad ยังไม่รองรับ)' };
  }
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return { ok: false, reason: 'ต้องเปิดผ่าน https จึงจะเชื่อมต่อเซนเซอร์ได้' };
  }
  return { ok: true, reason: '' };
}

// the browser's chooser, filtered to StepD sensors (must run inside a user gesture)
export function requestSensor() {
  return navigator.bluetooth.requestDevice({ filters: [{ services: [SERVICE_UUID] }], optionalServices: ['battery_service'] });
}

// sensors this site was given before (Chrome with persistent permissions); [] when unsupported
export async function knownSensors() {
  try { return (await navigator.bluetooth?.getDevices?.()) || []; } catch { return []; }
}

export class BleLink {
  constructor(device, { scope, connectGate = passThrough, onData, onStatus, onBattery, onState } = {}) {
    this.device = device;
    this.scope = scope.child('ble:' + (device.name || device.id));
    this.connectGate = connectGate;
    Object.assign(this, { onData, onStatus, onBattery, onState });
    this.state = 'idle';
    this.attempt = 0;
    this.generation = 0;
    this.queue = Promise.resolve();
    this.chars = null;
    this.gattScope = null;
    this.retry = null;
    this.scope.listen(device, 'gattserverdisconnected', () => this.lost());
  }

  get name() { return this.device.name || 'StepD'; }
  get id() { return this.device.id; }
  get closed() { return this.scope.disposed; }

  set(state) {
    if (this.state === state) return;
    this.state = state;
    this.onState?.(state);
  }

  // run one GATT operation after the previous one settles
  op(fn, label) {
    const run = this.queue.then(() => new Promise((resolve, reject) => {
      const cancel = this.scope.timeout(() => reject(new Error(`sensor ${label} timed out`)), OP_TIMEOUT_MS);
      Promise.resolve().then(fn).then(
        (value) => { cancel(); resolve(value); },
        (error) => { cancel(); reject(error); },
      );
    }));
    this.queue = run.catch(() => {});
    return run;
  }

  async connect() {
    if (this.closed || this.state === 'connected' || this.state === 'connecting') return;
    this.retry?.();
    this.retry = null;
    const generation = ++this.generation;
    const gattScope = this.scope.child('gatt');
    this.gattScope = gattScope;
    this.set('connecting');
    try {
      const chars = await this.connectGate(() => this.discover());
      if (generation !== this.generation || gattScope.disposed) return;
      gattScope.listen(chars.data, 'characteristicvaluechanged', (e) => this.onData?.(e.target.value));
      gattScope.listen(chars.status, 'characteristicvaluechanged', (e) => this.onStatus?.(e.target.value));
      await this.op(() => chars.data.startNotifications(), 'data notify');
      await this.op(() => chars.status.startNotifications(), 'status notify');
      await this.subscribeBattery(chars.server, gattScope);
      if (generation !== this.generation || gattScope.disposed) return;
      this.chars = chars;
      this.attempt = 0;
      this.set('connected');
    } catch (error) {
      if (this.closed || generation !== this.generation) return;
      if (this.attempt === 0) console.warn(`sensor ${this.name}: connect failed`, error);
      this.dropGatt();
      this.lost();
    }
  }

  async discover() {
    const server = await this.op(() => this.device.gatt.connect(), 'connect');
    const service = await this.op(() => server.getPrimaryService(SERVICE_UUID), 'service');
    const data = await this.op(() => service.getCharacteristic(DATA_UUID), 'data characteristic');
    const ctrl = await this.op(() => service.getCharacteristic(CTRL_UUID), 'ctrl characteristic');
    const status = await this.op(() => service.getCharacteristic(STATUS_UUID), 'status characteristic');
    return { server, data, ctrl, status };
  }

  // the battery service is optional: a sensor without it still streams
  async subscribeBattery(server, gattScope) {
    try {
      const service = await this.op(() => server.getPrimaryService('battery_service'), 'battery');
      const level = await this.op(() => service.getCharacteristic('battery_level'), 'battery');
      gattScope.listen(level, 'characteristicvaluechanged', (e) => this.onBattery?.(e.target.value.getUint8(0)));
      const value = await this.op(() => level.readValue(), 'battery');
      this.onBattery?.(value.getUint8(0));
      await this.op(() => level.startNotifications(), 'battery notify').catch(() => {});
    } catch { /* no battery service */ }
  }

  dropGatt() {
    try { if (this.device.gatt?.connected) this.device.gatt.disconnect(); } catch { /* already gone */ }
  }

  // GATT went away (or connect failed): forget this connection and retry with backoff
  lost() {
    if (this.closed) return;
    this.generation++;
    this.gattScope?.dispose();
    this.gattScope = null;
    this.chars = null;
    this.set('reconnecting');
    if (this.retry) return;   // the disconnect event and a failed connect() both land here
    const wait = BACKOFF_MS[Math.min(this.attempt++, BACKOFF_MS.length - 1)];
    this.retry = this.scope.timeout(() => { this.retry = null; this.state = 'idle'; this.connect(); }, wait);
  }

  // a link that is "connected" but no longer delivers anything: tear it down and start over
  reset() {
    if (this.closed) return;
    this.dropGatt();
    this.lost();
  }

  // write a CTRL command; resolves false when not connected or the write failed
  async write(bytes) {
    const ctrl = this.chars?.ctrl;
    if (!ctrl || this.state !== 'connected') return false;
    try {
      await this.op(() => (ctrl.writeValueWithResponse ? ctrl.writeValueWithResponse(bytes) : ctrl.writeValue(bytes)), 'write');
      return true;
    } catch (error) {
      console.warn(`sensor ${this.name}: write failed`, error);
      return false;
    }
  }

  close() {
    this.scope.dispose();
    this.set('closed');
    this.dropGatt();
  }
}

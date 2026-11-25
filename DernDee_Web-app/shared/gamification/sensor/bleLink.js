// Web Bluetooth link to one StepD sensor. Every GATT operation goes through one serial queue
// (Chrome rejects overlapping operations), notifications are handed to the caller untouched,
// and a dropped link reconnects with backoff 0.5 / 1 / 2 / 4 / 5 s until close() is called.
import { SERVICE_UUID, DATA_UUID, CTRL_UUID, STATUS_UUID } from './protocol.js';

const BACKOFF_MS = [500, 1000, 2000, 4000, 5000];
// one GATT step may not hang the link forever (a stalled discovery left the card on "กำลังเชื่อม...")
const OP_TIMEOUT_MS = 10000;

export function bleSupport() {
  if (typeof navigator === 'undefined' || !navigator.bluetooth) {
    return { ok: false, reason: 'เบราว์เซอร์นี้เชื่อมต่อบลูทูธไม่ได้ ลองใช้ Chrome หรือ Edge บนแท็บเล็ต Android หรือคอมพิวเตอร์ (iPhone/iPad ยังไม่รองรับ)' };
  }
  if (typeof window !== 'undefined' && window.isSecureContext === false) return { ok: false, reason: 'ต้องเปิดผ่าน https จึงจะเชื่อมต่อเซนเซอร์ได้' };
  return { ok: true, reason: '' };
}

// the browser's chooser, filtered to StepD sensors
export function requestSensor() {
  return navigator.bluetooth.requestDevice({ filters: [{ services: [SERVICE_UUID] }], optionalServices: ['battery_service'] });
}

// sensors this site was given before (Chrome with the permissions backend); [] when unsupported
export async function knownSensors() {
  try { return (await navigator.bluetooth?.getDevices?.()) || []; } catch { return []; }
}

export class BleLink {
  constructor(device, { scope, onData, onStatus, onBattery, onState } = {}) {
    this.device = device;
    this.scope = scope.child('ble:' + (device.name || device.id));
    Object.assign(this, { onData, onStatus, onBattery, onState });
    this.state = 'idle';
    this.attempt = 0;
    this.q = Promise.resolve();
    this.chars = null;
    this.handlers = {
      data: (e) => this.onData?.(e.target.value),
      status: (e) => this.onStatus?.(e.target.value),
      battery: (e) => this.onBattery?.(e.target.value.getUint8(0)),
      gone: () => this.lost(),
    };
    this.scope.listen(device, 'gattserverdisconnected', this.handlers.gone);
  }

  get name() { return this.device.name || 'StepD'; }
  get id() { return this.device.id; }

  set(state) { if (this.state !== state) { this.state = state; this.onState?.(state); } }

  // run one GATT operation after the previous one settles
  op(fn, label = 'gatt') {
    const run = this.q.then(() => new Promise((resolve, reject) => {
      const cancel = this.scope.timeout(() => reject(new Error(`sensor ${label} timed out`)), OP_TIMEOUT_MS);
      Promise.resolve().then(fn).then(
        (v) => { cancel?.(); resolve(v); },
        (e) => { cancel?.(); reject(e); },
      );
    }));
    this.q = run.catch(() => {});
    return run;
  }

  async connect() {
    if (this.scope.disposed || this.state === 'connected' || this.state === 'connecting') return;
    this.retry?.();   // a manual connect replaces a pending retry
    this.retry = null;
    this.set('connecting');
    try {
      const server = await this.op(() => this.device.gatt.connect(), 'connect');
      const svc = await this.op(() => server.getPrimaryService(SERVICE_UUID), 'service');
      const [data, ctrl, status] = await Promise.all([DATA_UUID, CTRL_UUID, STATUS_UUID].map((u) => this.op(() => svc.getCharacteristic(u), 'characteristic')));
      this.chars = { data, ctrl, status };
      this.scope.listen(data, 'characteristicvaluechanged', this.handlers.data);
      this.scope.listen(status, 'characteristicvaluechanged', this.handlers.status);
      await this.op(() => data.startNotifications(), 'data notify');
      await this.op(() => status.startNotifications(), 'status notify');
      try {
        const bsvc = await this.op(() => server.getPrimaryService('battery_service'), 'battery');
        const lvl = await this.op(() => bsvc.getCharacteristic('battery_level'), 'battery');
        this.scope.listen(lvl, 'characteristicvaluechanged', this.handlers.battery);
        const v = await this.op(() => lvl.readValue(), 'battery');
        this.onBattery?.(v.getUint8(0));
        await this.op(() => lvl.startNotifications(), 'battery').catch(() => {});
      } catch { /* battery service is optional */ }
      if (this.scope.disposed) { this.device.gatt.disconnect(); return; }
      this.attempt = 0;
      this.set('connected');
    } catch (e) {
      if (this.scope.disposed) return;
      console.warn('sensor connect failed', e);
      // drop a half-open link so the retry starts clean (its disconnect event lands in lost() too)
      try { if (this.device.gatt?.connected) this.device.gatt.disconnect(); } catch { /* already gone */ }
      this.lost();
    }
  }

  // GATT went away (or connect failed): retry with backoff while not closed
  lost() {
    if (this.scope.disposed) return;
    this.chars = null;
    this.set('reconnecting');
    // a disconnect event and the failed connect() both land here: keep one retry pending
    if (this.retry) return;
    const wait = BACKOFF_MS[Math.min(this.attempt++, BACKOFF_MS.length - 1)];
    this.retry = this.scope.timeout(() => { this.retry = null; this.state = 'idle'; this.connect(); }, wait);
  }

  // write a CTRL command; false when not connected
  async write(bytes) {
    const c = this.chars?.ctrl;
    if (!c || this.state !== 'connected') return false;
    try {
      await this.op(() => (c.writeValueWithResponse ? c.writeValueWithResponse(bytes) : c.writeValue(bytes)), 'write');
      return true;
    } catch (e) {
      console.warn('sensor write failed', e);
      return false;
    }
  }

  close() {
    this.scope.dispose();
    this.set('closed');
    try { if (this.device.gatt?.connected) this.device.gatt.disconnect(); } catch { /* already gone */ }
  }
}

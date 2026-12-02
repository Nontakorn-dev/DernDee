// Hardened Web Bluetooth link to one StepD sensor (XIAO MG24 Sense).
//
// Mobile & iPad stability rules:
//  - Every GATT operation runs through a serialized queue with timeout (prevents Chrome/Android GATT 133).
//  - On Android / iOS WebBLE (Bluefy), adds short settle pacing + bounded retry on startNotifications().
//  - Idempotent control writes (ACK / GET_STATUS) are coalesced (latest-only) and flushed on disconnect,
//    preventing post-reconnect write storms and GATT queue backpressure.
//  - Remembered devices on Android Chrome briefly await watchAdvertisements() before gatt.connect().
//  - Each connection attempt gets a generation token and child scope so stale listeners never leak.
//  - Cross-sensor handshakes are serialized via `connectGate`, with jittered backoff on reconnect.
import { SERVICE_UUID, DATA_UUID, CTRL_UUID, STATUS_UUID, OP } from './protocol.js';
import { ensureRustCore } from './rustCore.js';

const BACKOFF_MS = [500, 1000, 2000, 3500, 5000];
const OP_TIMEOUT_MS = 10000;
const WATCH_ADV_TIMEOUT_MS = 1800;
const NOTIFY_RETRIES = 2;
const passThrough = (fn) => fn();

export function detectBlePlatform() {
  if (globalThis.__STEPD_NATIVE__?.BluetoothLe) {
    return 'capacitor';
  }
  const cap = globalThis.Capacitor;
  if (cap?.Plugins?.BluetoothLe && (typeof cap.isNativePlatform !== 'function' || cap.isNativePlatform())) {
    return 'capacitor';
  }
  const ua = typeof navigator !== 'undefined' ? String(navigator.userAgent || '') : '';
  const isTouchMac =
    typeof navigator !== 'undefined' &&
    navigator.platform === 'MacIntel' &&
    (navigator.maxTouchPoints || 0) > 1;
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || isTouchMac;
  const isAndroid = /Android/i.test(ua);
  const hasWebBle = typeof navigator !== 'undefined' && Boolean(navigator.bluetooth);

  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return 'insecure';
  }
  if (isIOS) {
    return hasWebBle ? 'ios-webble' : 'ios-safari';
  }
  if (isAndroid) {
    return hasWebBle ? 'android-chrome' : 'android-unsupported';
  }
  return hasWebBle ? 'desktop' : 'unsupported';
}

export function bleSupport() {
  const platform = detectBlePlatform();
  if (platform === 'capacitor') {
    return { ok: true, platform, transport: 'capacitor-ble', reason: '' };
  }
  if (platform === 'insecure') {
    return {
      ok: false,
      platform,
      transport: 'none',
      reason: 'ต้องเปิดผ่าน https จึงจะเชื่อมต่อเซนเซอร์บลูทูธได้ (หรือเชื่อมต่อผ่าน StepD Box ในวง Wi-Fi เดียวกัน)',
    };
  }
  if (platform === 'ios-safari') {
    return {
      ok: false,
      platform,
      transport: 'stepd-box',
      canUseBoxBridge: true,
      reason:
        'Safari บน iPhone/iPad ยังไม่รองรับ Web Bluetooth โดยตรง — แนะนำเชื่อมต่อผ่าน StepD Box (Wi-Fi เดียวกัน) หรือเปิดในแอป StepD (Capacitor) / Bluefy เพื่อความเสถียรสูงสุด',
    };
  }
  if (platform === 'android-unsupported' || platform === 'unsupported') {
    return {
      ok: false,
      platform,
      transport: 'stepd-box',
      canUseBoxBridge: true,
      reason:
        'เบราว์เซอร์นี้ยังไม่รองรับบลูทูธโดยตรง กรุณาใช้ Chrome/Edge บน Android หรือเชื่อมต่อผ่าน StepD Box',
    };
  }
  return { ok: true, platform, transport: 'web-ble', reason: '' };
}

// the browser's chooser, filtered to StepD sensors (must run inside a user gesture)
export async function requestSensor() {
  await ensureRustCore();
  return navigator.bluetooth.requestDevice({
    filters: [{ services: [SERVICE_UUID] }],
    optionalServices: ['battery_service'],
  });
}

// sensors this site was given before (Chrome with persistent permissions); [] when unsupported
export async function knownSensors() {
  try {
    return (await navigator.bluetooth?.getDevices?.()) || [];
  } catch {
    return [];
  }
}

function isMobileWebBle() {
  const p = detectBlePlatform();
  return p === 'android-chrome' || p === 'ios-webble';
}

export class BleLink {
  constructor(device, { scope, connectGate = passThrough, onData, onStatus, onBattery, onState } = {}) {
    this.device = device;
    this.scope = scope.child('ble:' + (device.name || device.id));
    this.connectGate = connectGate;
    Object.assign(this, { onData, onStatus, onBattery, onState });
    this.state = 'idle';
    this.attempt = 0;
    this.reconnects = 0;
    this.writeFailures = 0;
    this.lastError = null;
    this.transport = 'web-ble';
    this.generation = 0;
    this.queue = Promise.resolve();
    this.chars = null;
    this.gattScope = null;
    this.retry = null;
    this._pendingCoalesced = new Map();
    this._hasConnectedOnce = false;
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

  async _mobileSettle(ms) {
    if (!isMobileWebBle() || ms <= 0 || this.closed) return;
    await this.scope.sleep(ms);
  }

  // Android Chrome often fails gatt.connect() on remembered devices until an advertisement is seen.
  async _awaitAdvertisementIfSupported() {
    if (!isMobileWebBle() || typeof this.device.watchAdvertisements !== 'function') return;
    if (this.device.gatt?.connected) return;
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    try {
      await Promise.race([
        new Promise((resolve) => {
          const onAdv = () => {
            this.device.removeEventListener?.('advertisementreceived', onAdv);
            resolve(true);
          };
          this.device.addEventListener?.('advertisementreceived', onAdv, { once: true });
          Promise.resolve(this.device.watchAdvertisements(ac ? { signal: ac.signal } : undefined)).catch(() => resolve(false));
        }),
        this.scope.sleep(WATCH_ADV_TIMEOUT_MS),
      ]);
    } catch {
      // Optional optimization; proceed directly to gatt.connect()
    } finally {
      ac?.abort();
    }
  }

  async _startNotificationsWithRetry(char, label, generation) {
    const retries = isMobileWebBle() ? NOTIFY_RETRIES : 0;
    let lastErr = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (generation !== this.generation || this.closed) return;
      try {
        await this.op(() => char.startNotifications(), label);
        return;
      } catch (err) {
        lastErr = err;
        if (attempt < retries) {
          await this.scope.sleep(220 * (attempt + 1));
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
    const gattScope = this.scope.child('gatt');
    this.gattScope = gattScope;
    this.set('connecting');
    try {
      await ensureRustCore();
      const chars = await this.connectGate(() => this.discover(generation));
      if (generation !== this.generation || gattScope.disposed) return;
      gattScope.listen(chars.data, 'characteristicvaluechanged', (e) => this.onData?.(e.target.value));
      gattScope.listen(chars.status, 'characteristicvaluechanged', (e) => this.onStatus?.(e.target.value));
      await this._mobileSettle(100);
      await this._startNotificationsWithRetry(chars.data, 'data notify', generation);
      await this._mobileSettle(80);
      await this._startNotificationsWithRetry(chars.status, 'status notify', generation);
      await this.subscribeBattery(chars.server, gattScope);
      if (generation !== this.generation || gattScope.disposed) return;
      this.chars = chars;
      if (this._hasConnectedOnce) this.reconnects++;
      this._hasConnectedOnce = true;
      this.attempt = 0;
      this.lastError = null;
      this.set('connected');
    } catch (error) {
      if (this.closed || generation !== this.generation) return;
      this.lastError = String(error?.message || error);
      if (this.attempt === 0) console.warn(`sensor ${this.name}: connect failed`, error);
      this.dropGatt();
      this.lost();
    }
  }

  async discover(generation) {
    if (this._hasConnectedOnce) {
      await this._awaitAdvertisementIfSupported();
    }
    if (generation !== this.generation || this.closed) throw new Error('connect superseded');
    const server = await this.op(() => this.device.gatt.connect(), 'connect');
    await this._mobileSettle(120);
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

  // GATT went away (or connect failed): forget this connection and retry with jittered backoff
  lost() {
    if (this.closed) return;
    this.generation++;
    this._pendingCoalesced.clear();
    this.gattScope?.dispose();
    this.gattScope = null;
    this.chars = null;
    this.set('reconnecting');
    if (this.retry) return;
    const base = BACKOFF_MS[Math.min(this.attempt++, BACKOFF_MS.length - 1)];
    const jitter = isMobileWebBle() ? Math.round(Math.random() * 250) : 0;
    this.retry = this.scope.timeout(() => {
      this.retry = null;
      this.state = 'idle';
      this.connect();
    }, base + jitter);
  }

  // a link that is "connected" but no longer delivers anything: tear it down and start over
  reset() {
    if (this.closed) return;
    this.dropGatt();
    this.lost();
  }

  // write a CTRL command; coalesces idempotent ACK / GET_STATUS to prevent mobile GATT backpressure
  async write(bytes) {
    const ctrl = this.chars?.ctrl;
    if (!ctrl || this.state !== 'connected') return false;
    const opCode = bytes?.[0];
    const coalesced = opCode === OP.ACK || opCode === OP.GET_STATUS;
    const writeGen = this.generation;

    if (coalesced) {
      this._pendingCoalesced.set(opCode, bytes);
    }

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
        if (typeof ctrl.writeValueWithResponse === 'function') {
          try {
            await ctrl.writeValueWithResponse(payload);
            return;
          } catch (err) {
            // Some iPad WebBLE / Bluefy builds only allow writeValueWithoutResponse or writeValue
            if (typeof ctrl.writeValueWithoutResponse === 'function') {
              await ctrl.writeValueWithoutResponse(payload);
              return;
            }
            throw err;
          }
        }
        await ctrl.writeValue(payload);
      }, 'write');
      return true;
    } catch (error) {
      if (this.closed) return false;
      this.writeFailures++;
      this.lastError = String(error?.message || error);
      console.warn(`sensor ${this.name}: write failed`, error);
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

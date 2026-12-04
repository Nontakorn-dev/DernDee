// All paired StepD sensors: unified Rust-WASM core (`stepd-core` + `stepd-imu`) with 3 mobile/iPad-grade
// transports (Hardened Web Bluetooth, Native Capacitor CoreBluetooth/Android BLE, and StepD Box LAN Bridge).
//
// Consumers:
//   hub.stream({ odr, captureNeutral }) → release()   stream while at least one lease is open (acquires Wake Lock)
//   hub.onFrame(fn)    live per-segment tilt frames { segments: { trunk: { tilt, lean }, … }, t }
//   hub.onSamples(fn)  every sample exactly once, in order, in physical units (g, deg/s)
//   hub.onChange(fn)   connection / battery / fault summary changed
//   hub.connectBox(url) / hub.disconnectBox()  iPad/iPhone Safari Wi-Fi bridge to StepD Box Rust BLE
import { BleLink, bleSupport, requestSensor, knownSensors } from './bleLink.js';
import {
  CapacitorBleLink,
  isCapacitorBleAvailable,
  requestCapacitorSensor,
  knownCapacitorSensors,
  watchCapacitorBluetoothEnabled,
  startCapacitorScan,
  stopCapacitorScan,
  openCapacitorAppSettings,
} from './capacitorBleLink.js';
import { StepdBoxBridge } from './boxBridge.js';
import { Reassembler } from './reassembler.js';
import { TiltTracker } from './orientation.js';
import { ensureRustCore, rustCoreStatus } from './rustCore.js';
import {
  encodeStart, encodeStop, encodeSetRole, encodeIdentify, encodeGetStatus, toPhysical,
  PROFILE, STATUS_FLAG, STATE, DATA_FLAG, odrHz,
} from './protocol.js';
import { roleId, roleName } from './roles.js';

export const ODR_CODE = { HZ_52: 2, HZ_104: 3 };

const STALE_MS = 1000;
const TICK_MS = 250;
const RESTART_MS = 2000;        // at most one automatic START per sensor in this window
const IMU_RETRY_MS = 10000;     // IMU fault: retry START less often
const CAPTURE_TIMEOUT_MS = 4000;
const NEUTRAL_SECONDS = 2;
const SILENT_POKE_MS = 3000;    // streaming but nothing received: ask for STATUS
const SILENT_RESET_MS = 8000;   // still nothing: the link is dead even if GATT says connected
const ROLES_KEY = 'sensor.roles';
const BOX_URL_KEY = 'box.url';
const GATE_HOLD_MS = 4000;      // a sensor that is off cannot hold up the others' reconnects longer

// One GATT handshake at a time across all sensors. A handshake that hangs (the sensor is out of
// range) releases the gate after GATE_HOLD_MS; it still runs to its own timeout.
function createGate(sleep) {
  let tail = Promise.resolve();
  return (fn) => {
    const run = tail.then(fn);
    tail = Promise.race([run.catch(() => {}), sleep(GATE_HOLD_MS)]);
    return run;
  };
}

export function createSensorHub({ scope, store, now = () => performance.now() } = {}) {
  const hubScope = scope.child('sensors');
  const nodes = new Map();
  const changeListeners = new Set();
  const frameListeners = new Set();
  const sampleListeners = new Set();
  const leases = new Set();
  const roles = store?.getJSON(ROLES_KEY, {}) || {};
  const connectGate = createGate((ms) => hubScope.sleep(ms));
  let odr = null;   // ODR code while streaming, null when stopped
  let wakeLock = null;

  const notify = (set, value) => { for (const fn of set) { try { fn(value); } catch (e) { console.error(e); } } };
  const emit = () => notify(changeListeners, api.summary());
  const saveRoles = () => store?.setJSON(ROLES_KEY, roles);

  const boxBridge = new StepdBoxBridge({
    scope: hubScope,
    now,
    onUpdate: () => emit(),
    onFrame: () => {
      if (frameListeners.size) notify(frameListeners, frame());
    },
  });

  // Keep mobile & iPad screens awake while streaming so the OS does not throttle BLE/timers mid-exercise.
  // Uses native UIKit `KeepAwake` on iOS/iPadOS Capacitor, falling back to Web Screen Wake Lock.
  async function syncWakeLock() {
    const nativeKeepAwake = globalThis.__STEPD_NATIVE__?.KeepAwake || globalThis.Capacitor?.Plugins?.KeepAwake;
    if (nativeKeepAwake) {
      try {
        if (leases.size > 0) await nativeKeepAwake.keepAwake();
        else await nativeKeepAwake.allowSleep();
      } catch { /* ignore */ }
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.wakeLock) return;
    if (leases.size > 0) {
      if (wakeLock) return;
      try {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener?.('release', () => { wakeLock = null; });
      } catch {
        wakeLock = null;
      }
    } else if (wakeLock) {
      try { await wakeLock.release(); } catch { /* already released */ }
      wakeLock = null;
    }
  }

  // Mobile/iPad foreground recovery: refresh grace timers and poke STATUS instead of tearing down live BLE.
  const onForeground = () => {
    if (typeof document !== 'undefined' && document.visibilityState && document.visibilityState !== 'visible') return;
    const t = now();
    for (const n of nodes.values()) {
      if (n.state === 'connected') {
        n.lastRxAt = t;
        if (odr) n.link.write(encodeGetStatus());
      } else if (n.state === 'reconnecting') {
        n.link.connect();
      }
    }
    if (leases.size > 0) syncWakeLock();
  };

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    hubScope.listen(document, 'visibilitychange', onForeground);
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    hubScope.listen(window, 'pageshow', onForeground);
    hubScope.listen(window, 'stepd:app-state', (ev) => {
      if (ev?.detail?.isActive) onForeground();
    });
  }

  // Lazy-start CoreBluetooth power-state watcher once BLE is actually initialized (avoids early init race on iOS).
  let capWatcherStarted = false;
  function ensureCapWatcher() {
    if (capWatcherStarted || !isCapacitorBleAvailable()) return;
    capWatcherStarted = true;
    watchCapacitorBluetoothEnabled((enabled) => {
      if (!enabled) return;
      for (const n of nodes.values()) {
        if (n.state !== 'connected') {
          n.link.attempt = 0;
          n.link.connect();
        }
      }
    }).then((unwatch) => hubScope.add(unwatch)).catch(() => { capWatcherStarted = false; });
  }

  function frame(t = now()) {
    const segments = {};
    if (boxBridge.state === 'connected' && t - boxBridge.lastFrameAt < STALE_MS * 2) {
      Object.assign(segments, boxBridge.segments);
    }
    for (const n of nodes.values()) {
      if (!n.role || t - n.lastLiveAt >= STALE_MS) continue;
      segments[n.role] = { tilt: n.tilt.tilt, lean: n.tilt.lean(), calibrated: n.tilt.calibrated };
    }
    return { segments, t };
  }

  function startStream(n, { capture = false } = {}) {
    n.lastStartAt = now();
    n.lastRxAt = now();
    n.odr = odr;
    n.lastT = null;
    n.rebooted = false;
    n.tilt.resync();
    n.rx.beginStream(odr);
    n.link.write(encodeStart(odr, PROFILE.REALTIME));
    if (capture) n.tilt.captureNeutral(NEUTRAL_SECONDS);
    else if (!n.tilt.calibrated) {
      n.settling = true;
      n.tilt.captureNeutral(NEUTRAL_SECONDS, () => { n.settling = false; emit(); });
    }
  }

  function checkRestart(n, t = now()) {
    const st = n.status;
    if (!odr || n.state !== 'connected' || !st || t - n.lastStartAt < RESTART_MS) return;
    if (st.flags & STATUS_FLAG.LOW_BATT && st.state !== STATE.STREAMING) return;
    if (st.state === STATE.IMU_ERROR) { if (t - n.lastStartAt >= IMU_RETRY_MS) startStream(n); return; }
    const idle = st.state === STATE.IDLE;
    const drained = st.state === STATE.STOPPED_WITH_DATA && (n.rx.epoch !== st.epoch || n.rx.next >= st.headSeq);
    if (n.rebooted || idle || drained) startStream(n);
  }

  function checkSilence(n, t) {
    if (!odr || n.state !== 'connected') return;
    const silent = t - n.lastRxAt;
    if (silent >= SILENT_RESET_MS) {
      console.warn(`sensor ${n.name}: no data for ${Math.round(silent / 1000)} s, reconnecting`);
      n.lastRxAt = t;
      n.link.reset();
    } else if (silent >= SILENT_POKE_MS && t - n.lastPokeAt >= 1000) {
      n.lastPokeAt = t;
      n.link.write(encodeGetStatus());
    }
  }

  function onConnected(n) {
    n.lastRxAt = now();
    n.link.write(encodeGetStatus());
    if (n.identifyOnConnect) {
      n.identifyOnConnect = false;
      n.link.write(encodeIdentify(3));
    }
    if (odr && (n.rx.epoch === null || n.odr !== odr)) startStream(n);
    else n.rx.onConnected();
  }

  function add(device, { identifyOnConnect = false } = {}) {
    if (nodes.has(device.id)) return nodes.get(device.id);
    const n = {
      id: device.id, name: device.name || 'StepD', role: roles[device.id] || null, battery: null, status: null,
      state: 'idle', lastLiveAt: -Infinity, lastRxAt: -Infinity, lastPokeAt: -Infinity, lastT: null,
      tilt: new TiltTracker(), lost: 0, lastStartAt: -Infinity, rebooted: false, settling: false, odr: null,
      identifyOnConnect,
    };
    n.rx = new Reassembler({
      now,
      send: (bytes) => n.link.write(bytes),
      onLive: (s) => {
        const dt = n.lastT == null ? 0 : ((s.tMs - n.lastT) >>> 0) / 1000;
        n.lastT = s.tMs;
        n.tilt.update(toPhysical(s.s), dt);
        if (s.flags & DATA_FLAG.BACKLOG || n.settling) return;
        n.lastLiveAt = now();
        if (frameListeners.size) notify(frameListeners, frame());
      },
      onOrdered: (s) => {
        if (!sampleListeners.size) return;
        notify(sampleListeners, {
          sensorId: n.id, role: n.role, seq: s.seq, tMs: s.tMs,
          backlog: !!(s.flags & DATA_FLAG.BACKLOG), ...toPhysical(s.s),
        });
      },
      onGap: (g) => { n.lost += g.count; emit(); },
      onStatus: (st) => {
        const prev = n.status;
        n.status = st;
        if (prev && prev.bootId !== st.bootId) n.rebooted = true;
        const prevBattery = n.battery;
        if (st.batteryPct) n.battery = st.batteryPct;
        let roleChanged = false;
        const boardRole = st.role ? roleName(st.role) : 'none';
        if (!roles[n.id] && boardRole !== 'none') {
          const taken = [...nodes.values()].some((m) => m !== n && m.role === boardRole);
          if (!taken && n.role !== boardRole) {
            n.role = boardRole;
            roles[n.id] = boardRole;
            saveRoles();
            roleChanged = true;
          }
        }
        const low = !!(st.flags & STATUS_FLAG.LOW_BATT), wasLow = !!(prev && prev.flags & STATUS_FLAG.LOW_BATT);
        if (
          roleChanged ||
          prevBattery !== n.battery ||
          prev?.state !== st.state ||
          low !== wasLow ||
          st.flags & STATUS_FLAG.RING_OVERFLOW
        ) {
          emit();
        }
      },
    });
    const LinkCtor = device.isCapacitor ? CapacitorBleLink : BleLink;
    n.link = new LinkCtor(device, {
      scope: hubScope,
      connectGate,
      onData: (v) => { n.lastRxAt = now(); n.rx.handleData(v); },
      onStatus: (v) => { n.lastRxAt = now(); n.rx.handleStatus(v); checkRestart(n); },
      onBattery: (pct) => { n.battery = pct; emit(); },
      onState: (state) => {
        n.state = state;
        if (state === 'connected') onConnected(n);
        else n.rx.onDisconnected();
        emit();
      },
    });
    nodes.set(device.id, n);
    n.link.connect();
    emit();
    return n;
  }

  function applyLeases({ capture = false } = {}) {
    const wanted = leases.size ? Math.max(...[...leases].map((l) => l.odr)) : null;
    const changed = wanted !== odr;
    odr = wanted;
    syncWakeLock();
    for (const n of nodes.values()) {
      if (n.state !== 'connected') continue;
      if (!odr) n.link.write(encodeStop());
      else if (changed || capture) startStream(n, { capture });
    }
  }

  hubScope.interval(() => {
    const t = now();
    for (const n of nodes.values()) {
      n.rx.tick(t);
      checkRestart(n, t);
      checkSilence(n, t);
    }
  }, TICK_MS);

  hubScope.add(() => {
    if (wakeLock) { wakeLock.release?.().catch(() => {}); wakeLock = null; }
    for (const n of nodes.values()) {
      n.link.write(encodeStop()).finally(() => n.link.close());
      n.tilt.dispose?.();
      n.rx.dispose?.();
    }
    nodes.clear();
    changeListeners.clear();
    frameListeners.clear();
    sampleListeners.clear();
    leases.clear();
  });

  const subscribe = (set) => (fn) => { set.add(fn); return () => set.delete(fn); };

  const api = {
    support: bleSupport,
    coreStatus: rustCoreStatus,
    frame,
    get streaming() { return odr != null || boxBridge.state === 'connected'; },
    get sampleRateHz() { return odr ? odrHz(odr) : null; },

    async pair() {
      await ensureRustCore();
      if (isCapacitorBleAvailable()) {
        const device = await requestCapacitorSensor();
        ensureCapWatcher();
        return add(device, { identifyOnConnect: true });
      }
      const ok = bleSupport();
      if (!ok.ok) throw new Error(ok.reason);
      return add(await requestSensor(), { identifyOnConnect: true });
    },

    canNativeScan() {
      return isCapacitorBleAvailable();
    },

    startNativeScan(opts) {
      return startCapacitorScan(opts);
    },

    stopNativeScan() {
      return stopCapacitorScan();
    },

    async connectNativeDevice(device, { keepScanning = false, identify = true } = {}) {
      if (!keepScanning) await stopCapacitorScan();
      ensureCapWatcher();
      return add(
        {
          id: device.id,
          name: device.name || 'StepD',
          isCapacitor: true,
        },
        { identifyOnConnect: identify },
      );
    },

    openNativeSettings() {
      return openCapacitorAppSettings();
    },

    connectBox(url) {
      const target = url || store?.getJSON(BOX_URL_KEY, 'ws://stepd-box.local:8080/ws');
      store?.setJSON(BOX_URL_KEY, target);
      boxBridge.connect(target);
      return boxBridge.status();
    },

    disconnectBox() {
      store?.setJSON(BOX_URL_KEY, null);
      boxBridge.disconnect();
    },

    boxStatus() {
      return boxBridge.status();
    },

    async restore() {
      await ensureRustCore();
      const savedBoxUrl = store?.getJSON(BOX_URL_KEY, null);
      if (savedBoxUrl && typeof savedBoxUrl === 'string') {
        boxBridge.connect(savedBoxUrl);
      }
      if (isCapacitorBleAvailable()) {
        const savedIds = Object.keys(roles);
        if (savedIds.length === 0) return 0;
        const capList = await knownCapacitorSensors(savedIds);
        if (capList.length > 0) ensureCapWatcher();
        for (const device of capList) add(device);
        return capList.length;
      }
      if (!bleSupport().ok) return 0;
      const list = await knownSensors();
      for (const device of list) if (roles[device.id]) add(device);
      return list.length;
    },

    setRole(id, role) {
      if (String(id).startsWith('box:')) {
        boxBridge.setRole(id, role);
        return;
      }
      const n = nodes.get(id);
      if (!n) return;
      for (const m of nodes.values()) {
        if (m !== n && role && m.role === role) { m.role = null; delete roles[m.id]; }
      }
      n.role = role || null;
      if (role) roles[id] = role; else delete roles[id];
      saveRoles();
      n.link.write(encodeSetRole(roleId(role)));
      emit();
    },

    async identify(id, seconds = 5) {
      if (String(id).startsWith('box:')) {
        boxBridge.identify(id);
        return true;
      }
      const n = nodes.get(id);
      if (!n || n.state !== 'connected') return false;
      const ok = await n.link.write(encodeIdentify(seconds));
      return ok !== false;
    },

    reconnect(id) {
      if (String(id).startsWith('box:')) return;
      const n = nodes.get(id);
      if (!n) return;
      n.link.attempt = 0;
      if (n.state === 'connected') n.link.reset();
      else {
        n.link.retry?.();
        n.link.retry = null;
        n.link.state = 'idle';
        n.link.connect();
      }
    },

    waitConnected(id, timeoutMs = 6000) {
      const n = nodes.get(id);
      if (!n) return Promise.resolve(false);
      if (n.state === 'connected') return Promise.resolve(true);
      return new Promise((resolve) => {
        let done = false;
        const finish = (val) => {
          if (done) return;
          done = true;
          unsub();
          cancelTimer();
          resolve(val);
        };
        const unsub = api.onChange(() => {
          const cur = nodes.get(id);
          if (!cur) finish(false);
          else if (cur.state === 'connected') finish(true);
        });
        const cancelTimer = hubScope.timeout(() => finish(false), timeoutMs);
      });
    },

    remove(id) {
      if (String(id).startsWith('box:')) return;
      const n = nodes.get(id);
      if (!n) return;
      n.link.write(encodeStop()).finally(() => n.link.close());
      n.tilt.dispose?.();
      n.rx.dispose?.();
      nodes.delete(id);
      delete roles[id];
      saveRoles();
      emit();
    },

    stream({ odr: odrCode = ODR_CODE.HZ_52, captureNeutral = false } = {}) {
      const lease = { odr: odrCode };
      leases.add(lease);
      for (const n of nodes.values()) n.lost = 0;
      applyLeases({ capture: captureNeutral });
      let released = false;
      return () => {
        if (released || hubScope.disposed) return;
        released = true;
        leases.delete(lease);
        applyLeases();
      };
    },

    captureNeutral(seconds = NEUTRAL_SECONDS) {
      const t = now();
      const live = [...nodes.values()].filter((n) => t - n.lastLiveAt < STALE_MS);
      if (live.length === 0 && boxBridge.state === 'connected') {
        boxBridge.send({ type: 'start_calibration' });
        return Promise.resolve([true]);
      }
      return Promise.all(live.map((n) => Promise.race([
        new Promise((resolve) => n.tilt.captureNeutral(seconds, resolve)),
        hubScope.sleep(seconds * 1000 + CAPTURE_TIMEOUT_MS).then(() => false),
      ])));
    },

    summary(t = now()) {
      const directList = [...nodes.values()].map((n) => {
        const st = n.status;
        const lowBattery = !!(st && st.flags & STATUS_FLAG.LOW_BATT);
        let fault = null;
        if (st?.state === STATE.IMU_ERROR) fault = 'imu';
        else if (lowBattery && st.state !== STATE.STREAMING) fault = 'battery';
        return {
          id: n.id, name: n.name, role: n.role, state: n.state, battery: n.battery,
          live: t - n.lastLiveAt < STALE_MS, firmware: st?.fw ?? null,
          lost: Math.max(n.lost, st && st.epoch === n.rx.epoch ? st.lostSamples : 0),
          retransmitted: n.rx.stats.retransmitted,
          reconnects: n.link.reconnects || 0,
          transport: n.link.transport || 'web-ble',
          lowBattery, settling: n.settling, fault,
        };
      });
      const list = boxBridge.state === 'connected' ? [...directList, ...boxBridge.nodes] : directList;
      const batteries = list.map((n) => n.battery).filter((b) => b != null);
      let fault = null;
      if (list.some((n) => n.fault === 'battery')) fault = 'battery';
      else if (list.some((n) => n.fault === 'imu')) fault = 'imu';
      return {
        nodes: list,
        connected: list.filter((n) => n.state === 'connected').length,
        lowestBattery: batteries.length ? Math.min(...batteries) : null,
        settling: list.some((n) => n.settling),
        fault,
        core: rustCoreStatus().engine,
        box: boxBridge.status(),
      };
    },

    onChange: subscribe(changeListeners),
    onFrame: subscribe(frameListeners),
    onSamples: subscribe(sampleListeners),
    dispose: () => hubScope.dispose(),
  };
  return api;
}

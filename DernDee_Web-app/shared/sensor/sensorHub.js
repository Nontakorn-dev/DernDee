// All paired StepD sensors: Web Bluetooth links, lossless reassembly, per-segment tilt and the
// status the UI shows (connected count, lowest battery, losses). One hub serves the whole app
// (see sensorService.js), so a sensor paired once stays connected across pages.
//
// Consumers:
//   hub.stream({ odr, captureNeutral }) → release()   stream while at least one lease is open
//   hub.onFrame(fn)    live per-segment tilt frames { segments: { trunk: { tilt, lean }, … }, t }
//   hub.onSamples(fn)  every sample exactly once, in order, in physical units (g, deg/s)
//   hub.onChange(fn)   connection / battery / fault summary changed
// Everything the hub starts belongs to the scope it is given.
import { BleLink, bleSupport, requestSensor, knownSensors } from './bleLink.js';
import { Reassembler } from './reassembler.js';
import { TiltTracker } from './orientation.js';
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

  const notify = (set, value) => { for (const fn of set) { try { fn(value); } catch (e) { console.error(e); } } };
  const emit = () => notify(changeListeners, api.summary());
  const saveRoles = () => store?.setJSON(ROLES_KEY, roles);

  function frame(t = now()) {
    const segments = {};
    for (const n of nodes.values()) {
      if (!n.role || t - n.lastLiveAt >= STALE_MS) continue;
      segments[n.role] = { tilt: n.tilt.tilt, lean: n.tilt.lean(), calibrated: n.tilt.calibrated };
    }
    return { segments, t };
  }

  // capture: take a new neutral pose from the next 2 s (a game starts). An automatic restart keeps
  // the existing neutral: the sensor is still strapped in the same place and the limb may be
  // anywhere. Only a sensor that never had a neutral captures on restart, and it stays "not live"
  // (the game waits) until that capture completes.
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

  // While streaming, a sensor that is connected but no longer streaming gets a new START: it
  // rebooted (new boot id / idle), or it stopped after the drop grace and we already have its whole
  // backlog. Rate-limited so a STATUS sent just before our START cannot cause a loop.
  function checkRestart(n, t = now()) {
    const st = n.status;
    if (!odr || n.state !== 'connected' || !st || t - n.lastStartAt < RESTART_MS) return;
    // a sensor that refused START for a low battery is not restarted: the patient must charge it
    if (st.flags & STATUS_FLAG.LOW_BATT && st.state !== STATE.STREAMING) return;
    if (st.state === STATE.IMU_ERROR) { if (t - n.lastStartAt >= IMU_RETRY_MS) startStream(n); return; }
    const idle = st.state === STATE.IDLE;
    const drained = st.state === STATE.STOPPED_WITH_DATA && (n.rx.epoch !== st.epoch || n.rx.next >= st.headSeq);
    if (n.rebooted || idle || drained) startStream(n);
  }

  // GATT can report "connected" while nothing arrives any more (radio stalled, sensor hung).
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
    // a sensor that missed a rate change while away starts a new stream at the current rate
    if (odr && (n.rx.epoch === null || n.odr !== odr)) startStream(n);
    else n.rx.onConnected();
  }

  function add(device) {
    if (nodes.has(device.id)) return nodes.get(device.id);
    const n = {
      id: device.id, name: device.name || 'StepD', role: roles[device.id] || null, battery: null, status: null,
      state: 'idle', lastLiveAt: -Infinity, lastRxAt: -Infinity, lastPokeAt: -Infinity, lastT: null,
      tilt: new TiltTracker(), lost: 0, lastStartAt: -Infinity, rebooted: false, settling: false, odr: null,
    };
    n.rx = new Reassembler({
      now,
      send: (bytes) => n.link.write(bytes),
      onLive: (s) => {
        const dt = n.lastT == null ? 0 : ((s.tMs - n.lastT) >>> 0) / 1000;
        n.lastT = s.tMs;
        n.tilt.update(toPhysical(s.s), dt);
        // backlog replayed after a reconnect keeps the tilt filter continuous but is old movement:
        // it must not drive a game or mark the sensor live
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
        if (st.batteryPct) n.battery = st.batteryPct;
        if (!roles[n.id] && st.role) n.role = roleName(st.role);
        const low = !!(st.flags & STATUS_FLAG.LOW_BATT), wasLow = !!(prev && prev.flags & STATUS_FLAG.LOW_BATT);
        if (prev?.state !== st.state || low !== wasLow || st.flags & STATUS_FLAG.RING_OVERFLOW) emit();
      },
    });
    n.link = new BleLink(device, {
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

  // the stream rate is the highest any open lease asked for
  function applyLeases({ capture = false } = {}) {
    const wanted = leases.size ? Math.max(...[...leases].map((l) => l.odr)) : null;
    const changed = wanted !== odr;
    odr = wanted;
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
    // stop streaming (the sensor drops back to slow advertising), then let go of the link
    for (const n of nodes.values()) n.link.write(encodeStop()).finally(() => n.link.close());
    nodes.clear();
    changeListeners.clear();
    frameListeners.clear();
    sampleListeners.clear();
    leases.clear();
  });

  const subscribe = (set) => (fn) => { set.add(fn); return () => set.delete(fn); };

  const api = {
    support: bleSupport,
    frame,
    get streaming() { return odr != null; },
    get sampleRateHz() { return odr ? odrHz(odr) : null; },

    async pair() {
      const ok = bleSupport();
      if (!ok.ok) throw new Error(ok.reason);
      return add(await requestSensor());
    },

    // reconnect sensors paired on an earlier visit (when the browser allows it)
    async restore() {
      if (!bleSupport().ok) return 0;
      const list = await knownSensors();
      for (const device of list) if (roles[device.id]) add(device);
      return list.length;
    },

    setRole(id, role) {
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

    identify(id) { nodes.get(id)?.link.write(encodeIdentify(3)); },

    remove(id) {
      const n = nodes.get(id);
      if (!n) return;
      n.link.write(encodeStop()).finally(() => n.link.close());
      nodes.delete(id);
      delete roles[id];
      saveRoles();
      emit();
    },

    // Stream from every connected sensor (and any that connects later) until release() is called.
    // captureNeutral: the next 2 s become each sensor's neutral pose (a game starts). Losses are
    // counted per lease from here.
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

    // stand / sit still: the next `seconds` become each sensor's neutral pose.
    // Resolves to one boolean per live sensor ([] when none is streaming); a capture that cannot
    // finish (the stream stopped) resolves false after a timeout instead of waiting forever.
    captureNeutral(seconds = NEUTRAL_SECONDS) {
      const t = now();
      const live = [...nodes.values()].filter((n) => t - n.lastLiveAt < STALE_MS);
      return Promise.all(live.map((n) => Promise.race([
        new Promise((resolve) => n.tilt.captureNeutral(seconds, resolve)),
        hubScope.sleep(seconds * 1000 + CAPTURE_TIMEOUT_MS).then(() => false),
      ])));
    },

    summary(t = now()) {
      const list = [...nodes.values()].map((n) => {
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
          lowBattery, settling: n.settling, fault,
        };
      });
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
      };
    },

    onChange: subscribe(changeListeners),
    onFrame: subscribe(frameListeners),
    onSamples: subscribe(sampleListeners),
    dispose: () => hubScope.dispose(),
  };
  return api;
}

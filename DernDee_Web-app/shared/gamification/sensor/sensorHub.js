// All paired StepD sensors for one app instance: Web Bluetooth links, lossless reassembly,
// per-segment tilt and the status the UI shows (connected count, lowest battery, losses).
// The hub owns no global state; everything it starts belongs to the scope it is given.
import { BleLink, bleSupport, requestSensor, knownSensors } from './bleLink.js';
import { Reassembler } from './reassembler.js';
import { TiltTracker } from './orientation.js';
import { encodeStart, encodeStop, encodeSetRole, encodeIdentify, encodeGetStatus, toPhysical, PROFILE, STATUS_FLAG, STATE, DATA_FLAG } from './protocol.js';
import { roleId, roleName } from './channels.js';

const STALE_MS = 1000;
const GAME_ODR = 2;   // 52 Hz is plenty for games and halves IMU + radio current vs 104 Hz
const RESTART_MS = 2000;   // at most one automatic START per sensor in this window
const IMU_RETRY_MS = 10000;  // IMU fault: retry START less often
const CAPTURE_TIMEOUT_MS = 4000;

export function createSensorHub({ scope, store, now = () => performance.now(), onFrame, onOrdered } = {}) {
  const hubScope = scope.child('sensors');
  const nodes = new Map();
  const listeners = new Set();
  const roles = store?.getJSON('sensor.roles', {}) || {};
  let streaming = false;

  const emit = () => { const s = api.summary(); for (const fn of listeners) fn(s); };

  function frame(t = now()) {
    const segments = {};
    for (const n of nodes.values()) {
      if (!n.role || t - n.lastLiveAt >= STALE_MS) continue;
      segments[n.role] = { tilt: n.tilt.tilt, lean: n.tilt.lean(), calibrated: n.tilt.calibrated };
    }
    return { segments, t };
  }

  // capture: take a new neutral pose from the first 2 s (game start). An automatic restart keeps the
  // existing neutral: the sensor is still strapped in the same place, and the limb may be anywhere.
  // Only a sensor that never had a neutral captures on restart, and it stays "not live" (the game
  // waits, the card asks the patient to return to the start pose) until that capture completes.
  function startStream(n, { capture = false } = {}) {
    n.lastStartAt = now();
    n.lastT = null;
    n.rebooted = false;
    n.tilt.resync();
    n.rx.beginStream(GAME_ODR);
    n.link.write(encodeStart(GAME_ODR, PROFILE.REALTIME));
    if (capture) n.tilt.captureNeutral(2);
    else if (!n.tilt.calibrated) {
      n.settling = true;
      n.tilt.captureNeutral(2, () => { n.settling = false; emit(); });
    }
  }

  // While a game wants data, a sensor that is connected but no longer streaming gets a new START:
  // it rebooted (new boot id / idle), or it stopped after the drop grace and we already have its
  // whole backlog. Rate-limited so a STATUS sent just before our START cannot cause a loop.
  function checkRestart(n, t = now()) {
    const st = n.status;
    if (!streaming || n.state !== 'connected' || !st || t - n.lastStartAt < RESTART_MS) return;
    // a node that parked or refused START for a low battery is not restarted: the patient must charge it
    if (st.flags & STATUS_FLAG.LOW_BATT && st.state !== STATE.STREAMING) return;
    if (st.state === STATE.IMU_ERROR) { if (t - n.lastStartAt >= IMU_RETRY_MS) startStream(n); return; }
    const idle = st.state === STATE.IDLE;
    const drained = st.state === STATE.STOPPED_WITH_DATA && (n.rx.epoch !== st.epoch || n.rx.next >= st.headSeq);
    if (n.rebooted || idle || drained) startStream(n);
  }

  function add(device) {
    if (nodes.has(device.id)) return nodes.get(device.id);
    const n = {
      id: device.id, name: device.name || 'StepD', role: roles[device.id] || null, battery: null, status: null,
      state: 'idle', lastLiveAt: -Infinity, lastT: null, tilt: new TiltTracker(), lost: 0, lastStartAt: -Infinity, rebooted: false, settling: false,
    };
    n.rx = new Reassembler({
      now,
      send: (b) => n.link.write(b),
      onLive: (s) => {
        const dt = n.lastT == null ? 0 : ((s.tMs - n.lastT) >>> 0) / 1000;
        n.lastT = s.tMs;
        n.tilt.update(toPhysical(s.s), dt);
        // backlog replayed after a reconnect keeps the tilt filter continuous but is old movement:
        // it must not drive the game or mark the sensor live
        if (s.flags & DATA_FLAG.BACKLOG || n.settling) return;
        n.lastLiveAt = now();
        onFrame?.(frame());
      },
      onOrdered: (s) => onOrdered?.(n.role, s),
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
      onData: (v) => n.rx.handleData(v),
      onStatus: (v) => { n.rx.handleStatus(v); checkRestart(n); },
      onBattery: (pct) => { n.battery = pct; emit(); },
      onState: (state) => {
        n.state = state;
        if (state === 'connected') {
          n.link.write(encodeGetStatus());
          if (streaming && n.rx.epoch === null) startStream(n);
          else n.rx.onConnected();
        } else n.rx.onDisconnected();
        emit();
      },
    });
    nodes.set(device.id, n);
    n.link.connect();
    emit();
    return n;
  }

  hubScope.interval(() => { const t = now(); for (const n of nodes.values()) { n.rx.tick(t); checkRestart(n, t); } }, 250);
  hubScope.add(() => {
    // stop streaming (the sensor drops back to slow advertising), then let go of the link
    for (const n of nodes.values()) n.link.write(encodeStop()).finally(() => n.link.close());
    nodes.clear();
    listeners.clear();
  });

  const api = {
    support: bleSupport,
    frame,

    async pair() {
      const ok = bleSupport();
      if (!ok.ok) throw new Error(ok.reason);
      const device = await requestSensor();
      return add(device);
    },

    // reconnect sensors paired on an earlier visit (when the browser allows it)
    async restore() {
      if (!bleSupport().ok) return 0;
      const list = await knownSensors();
      for (const d of list) if (roles[d.id]) add(d);
      return list.length;
    },

    setRole(id, role) {
      const n = nodes.get(id);
      if (!n) return;
      for (const m of nodes.values()) if (m !== n && m.role === role) { m.role = null; delete roles[m.id]; }
      n.role = role;
      roles[id] = role;
      store?.setJSON('sensor.roles', roles);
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
      store?.setJSON('sensor.roles', roles);
      emit();
    },

    // stream while a game is open; the ring keeps everything across short drops
    // a game opened: losses are counted per game from here (restarts inside it keep adding up)
    start() {
      streaming = true;
      for (const n of nodes.values()) {
        n.lost = 0;
        if (n.state === 'connected') startStream(n, { capture: true });
      }
    },
    stop() {
      streaming = false;
      for (const n of nodes.values()) if (n.state === 'connected') n.link.write(encodeStop());
    },

    // stand / sit still: the next `seconds` become each sensor's neutral pose
    // Resolves to one boolean per live sensor ([] when none is streaming); a capture that cannot
    // finish (the stream stopped) resolves false after a timeout instead of waiting forever.
    captureNeutral(seconds = 2) {
      const t = now();
      const live = [...nodes.values()].filter((n) => t - n.lastLiveAt < STALE_MS);
      return Promise.all(live.map((n) => Promise.race([
        new Promise((res) => n.tilt.captureNeutral(seconds, res)),
        hubScope.sleep(seconds * 1000 + CAPTURE_TIMEOUT_MS).then(() => false),
      ])));
    },

    summary(t = now()) {
      const list = [...nodes.values()].map((n) => ({
        id: n.id, name: n.name, role: n.role, state: n.state, battery: n.battery,
        live: t - n.lastLiveAt < STALE_MS, firmware: n.status?.fw ?? null,
        lost: Math.max(n.lost, n.status && n.status.epoch === n.rx.epoch ? n.status.lostSamples : 0), retransmitted: n.rx.stats.retransmitted,
        lowBattery: !!(n.status && n.status.flags & STATUS_FLAG.LOW_BATT),
        settling: n.settling,
        fault: n.status?.state === STATE.IMU_ERROR ? 'imu' : n.status && n.status.flags & STATUS_FLAG.LOW_BATT && n.status.state !== STATE.STREAMING ? 'battery' : null,
      }));
      const bat = list.map((n) => n.battery).filter((b) => b != null);
      const fault = list.find((n) => n.fault === 'battery') ? 'battery' : list.find((n) => n.fault === 'imu') ? 'imu' : null;
      return { nodes: list, connected: list.filter((n) => n.state === 'connected').length, lowestBattery: bat.length ? Math.min(...bat) : null, settling: list.some((n) => n.settling), fault };
    },

    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    dispose: () => hubScope.dispose(),
  };
  return api;
}

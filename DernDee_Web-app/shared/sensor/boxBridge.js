// StepD Box LAN Bridge — lets iPhone & iPad Safari (and any tablet/phone) connect over Wi-Fi WebSocket
// to StepD Box's native Rust BLE engine (Raspberry Pi 5 / Orange Pi / Mac).
// Zero app-store install required on iPad; BLE stays rock-solid on the native Rust btleplug supervisor.

const ROLE_FROM_BOX = {
  trunk: 'trunk',
  left_thigh: 'thighL',
  right_thigh: 'thighR',
  left_shank: 'shankL',
  right_shank: 'shankR',
  left_foot: 'footL',
  right_foot: 'footR',
};

const ROLE_TO_BOX = Object.fromEntries(Object.entries(ROLE_FROM_BOX).map(([k, v]) => [v, k]));

export function normalizeBoxWsUrl(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return 'ws://stepd-box.local:8080/ws';
  if (/^wss?:\/\//i.test(trimmed)) {
    return trimmed.endsWith('/ws') ? trimmed : trimmed.replace(/\/$/, '') + '/ws';
  }
  if (/^https?:\/\//i.test(trimmed)) {
    const ws = trimmed.replace(/^http/i, 'ws').replace(/\/$/, '');
    return ws.endsWith('/ws') ? ws : ws + '/ws';
  }
  const hasPort = /:\d+/.test(trimmed);
  const host = trimmed.replace(/\/.*$/, '');
  return `ws://${hasPort ? host : `${host}:8080`}/ws`;
}

export class StepdBoxBridge {
  constructor({ scope, now = () => performance.now(), onUpdate, onFrame } = {}) {
    this.scope = scope.child('box-bridge');
    this.now = now;
    this.onUpdate = onUpdate;
    this.onFrame = onFrame;
    this.url = null;
    this.state = 'disconnected'; // disconnected | connecting | connected | reconnecting
    this.error = null;
    this.ws = null;
    this.retry = null;
    this.attempt = 0;
    this.nodes = [];
    this.segments = {};
    this.lastFrameAt = -Infinity;
    this.scope.add(() => this.disconnect());
  }

  connect(rawUrl) {
    const url = normalizeBoxWsUrl(rawUrl);
    this.disconnect();
    this.url = url;
    this.error = null;
    this.attempt = 0;
    this._open();
  }

  _open() {
    if (!this.url || this.scope.disposed) return;
    if (typeof WebSocket === 'undefined') {
      this.error = 'WebSocket ไม่พร้อมใช้งานในสภาพแวดล้อมนี้';
      this.state = 'disconnected';
      this.onUpdate?.();
      return;
    }
    this.state = this.attempt === 0 ? 'connecting' : 'reconnecting';
    this.onUpdate?.();

    let ws;
    try {
      ws = new WebSocket(this.url);
    } catch (err) {
      this.error = String(err?.message || err);
      this._scheduleRetry();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.attempt = 0;
      this.error = null;
      this.state = 'connected';
      this.send({ type: 'scan_sensors' });
      this.onUpdate?.();
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      try {
        const msg = JSON.parse(ev.data);
        this._handleEvent(msg);
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onerror = () => {
      if (this.ws !== ws) return;
      this.error = 'ไม่สามารถเชื่อมต่อ StepD Box ได้ กรุณาตรวจสอบว่าอยู่ Wi-Fi เดียวกัน';
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.url && !this.scope.disposed) {
        this._scheduleRetry();
      }
    };
  }

  _scheduleRetry() {
    this.state = 'reconnecting';
    this.onUpdate?.();
    const wait = Math.min(5000, 600 * Math.pow(1.6, this.attempt++));
    this.retry = this.scope.timeout(() => {
      this.retry = null;
      this._open();
    }, wait);
  }

  _handleEvent(ev) {
    if (ev.type === 'sensors_updated' && Array.isArray(ev.sensors)) {
      this.nodes = ev.sensors
        .filter((s) => s.position !== 'force_plate' && s.state !== 'disconnected')
        .map((s) => ({
          id: `box:${s.device_id || s.position}`,
          deviceId: s.device_id || s.position,
          name: s.device_name || s.position,
          role: ROLE_FROM_BOX[s.position] || null,
          state: s.state === 'streaming' || s.state === 'connected' ? 'connected' : s.state === 'reconnecting' ? 'reconnecting' : 'connecting',
          battery: s.battery_pct ?? null,
          live: s.state === 'streaming',
          firmware: s.firmware_version ?? null,
          lost: s.lost_samples ?? 0,
          retransmitted: s.retransmitted_samples ?? 0,
          reconnects: s.reconnect_attempts ?? 0,
          lowBattery: s.battery_pct != null && s.battery_pct <= 15,
          settling: false,
          fault: null,
          transport: 'stepd-box',
        }));
      this.onUpdate?.();
      return;
    }

    if (ev.type === 'telemetry_tick' && ev.telemetry) {
      const tm = ev.telemetry;
      const segs = {};
      if (tm.trunk_tilt_deg != null) {
        segs.trunk = {
          tilt: tm.trunk_tilt_deg,
          lean: Array.isArray(tm.trunk_lean_deg) ? tm.trunk_lean_deg : [0, tm.trunk_tilt_deg],
          calibrated: true,
        };
      }
      const scalarMap = [
        ['thighL', tm.left_thigh_tilt_deg],
        ['thighR', tm.right_thigh_tilt_deg],
        ['shankL', tm.left_shank_tilt_deg],
        ['shankR', tm.right_shank_tilt_deg],
        ['footL', tm.left_foot_tilt_deg],
        ['footR', tm.right_foot_tilt_deg],
      ];
      for (const [role, val] of scalarMap) {
        if (val != null) segs[role] = { tilt: val, lean: [0, 0], calibrated: true };
      }
      this.segments = segs;
      this.lastFrameAt = this.now();
      this.onFrame?.({ segments: segs, t: this.lastFrameAt });
    }
  }

  send(cmd) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(cmd));
      return true;
    }
    return false;
  }

  setRole(boxNodeId, role) {
    const deviceId = String(boxNodeId).replace(/^box:/, '');
    const position = ROLE_TO_BOX[role];
    if (!position) return false;
    return this.send({ type: 'set_sensor_role', device_id: deviceId, position });
  }

  identify(boxNodeId) {
    const deviceId = String(boxNodeId).replace(/^box:/, '');
    return this.send({ type: 'identify_sensor', device_id: deviceId, seconds: 3 });
  }

  disconnect() {
    this.retry?.();
    this.retry = null;
    this.url = null;
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try { old.close(); } catch { /* ignore */ }
    }
    this.nodes = [];
    this.segments = {};
    this.state = 'disconnected';
    this.onUpdate?.();
  }

  status() {
    return {
      connected: this.state === 'connected',
      state: this.state,
      url: this.url,
      error: this.error,
      sensorCount: this.nodes.length,
    };
  }
}

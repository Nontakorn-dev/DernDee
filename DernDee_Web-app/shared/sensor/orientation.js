// Per-sensor tilt from raw accel + gyro (no magnetometer): a gravity-vector complementary filter.
// Powered by the canonical Rust core (`stepd-imu::TiltTracker` via WebAssembly).
// Mounting convention for lean (trunk): sensor +X points forward (anterior). Docs: gamification.md.
import { getWasmExports } from './rustCore.js';

const D = 180 / Math.PI;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp1 = (x) => Math.max(-1, Math.min(1, x));

export class TiltTracker {
  constructor({ tau = 0.5, learnDeg = 8 } = {}) {
    this.tau = tau;
    this.learnDeg = learnDeg;
    this.g = null;
    this.g0 = null;
    this.axis = null;
    this.capture = null;
    this.tilt = 0;
    this._wasmHandle = 0;
    this._captureDoneCb = null;
    this._attachWasm();
  }

  _attachWasm() {
    if (this._wasmHandle) return true;
    const wasm = getWasmExports();
    if (!wasm) return false;
    this._wasmHandle = wasm.stepd_tilt_create(this.tau, this.learnDeg);
    if (this.g0) wasm.stepd_tilt_set_neutral(this._wasmHandle, this.g0[0], this.g0[1], this.g0[2]);
    if (this.axis) wasm.stepd_tilt_set_axis(this._wasmHandle, 1, this.axis[0], this.axis[1], this.axis[2]);
    return true;
  }

  // ax..az in g, gx..gz in deg/s, dt in s
  update({ ax, ay, az, gx, gy, gz }, dt) {
    const wasm = getWasmExports();
    if (wasm && this._attachWasm()) {
      this.tilt = wasm.stepd_tilt_update(this._wasmHandle, ax, ay, az, gx, gy, gz, dt);
      if (wasm.stepd_tilt_last_capture_done(this._wasmHandle)) {
        const done = this._captureDoneCb;
        this._captureDoneCb = null;
        done?.(true);
      }
      return this.tilt;
    }

    // Pre-WASM fallback (only if called in browser before ~2 ms async WASM init completes)
    const a = [ax, ay, az], am = Math.hypot(ax, ay, az);
    if (!this.g) { this.g = am > 0.2 ? norm(a) : [0, 0, 1]; }
    else if (dt > 0 && dt < 0.5) {
      const w = [gx / D, gy / D, gz / D], c = cross(w, this.g);
      this.g = norm([this.g[0] - c[0] * dt, this.g[1] - c[1] * dt, this.g[2] - c[2] * dt]);
      const trust = Math.max(0, 1 - Math.abs(am - 1) * 4);
      if (trust > 0 && am > 0.2) {
        const k = Math.min(1, (dt / this.tau) * trust), an = norm(a);
        this.g = norm([this.g[0] + (an[0] - this.g[0]) * k, this.g[1] + (an[1] - this.g[1]) * k, this.g[2] + (an[2] - this.g[2]) * k]);
      }
    }
    if (this.capture && dt > 0 && dt < 0.5) {
      const c = this.capture;
      c.sum[0] += this.g[0]; c.sum[1] += this.g[1]; c.sum[2] += this.g[2];
      c.t += dt;
      if (c.t >= c.seconds) { this.setNeutral(norm(c.sum)); const done = c.done; this.capture = null; done?.(true); }
    }
    this.tilt = this.computeTilt();
    return this.tilt;
  }

  captureNeutral(seconds = 2, done) {
    if (this._captureDoneCb) this._captureDoneCb(false);
    this._captureDoneCb = done || null;
    const wasm = getWasmExports();
    if (wasm && this._attachWasm()) {
      wasm.stepd_tilt_capture_neutral(this._wasmHandle, seconds);
      return;
    }
    this.capture?.done?.(false);
    this.capture = { seconds, t: 0, sum: [0, 0, 0], done };
  }

  setNeutral(g0) {
    this.g0 = norm(g0);
    this.axis = null;
    const wasm = getWasmExports();
    if (wasm && this._attachWasm()) {
      wasm.stepd_tilt_set_neutral(this._wasmHandle, g0[0], g0[1], g0[2]);
    }
  }

  resync() {
    this.g = null;
    const wasm = getWasmExports();
    if (wasm && this._wasmHandle) {
      wasm.stepd_tilt_resync(this._wasmHandle);
    }
  }

  setAxis(axis) {
    this.axis = axis ? norm(axis) : null;
    const wasm = getWasmExports();
    if (wasm && this._attachWasm()) {
      if (axis) wasm.stepd_tilt_set_axis(this._wasmHandle, 1, axis[0], axis[1], axis[2]);
      else wasm.stepd_tilt_set_axis(this._wasmHandle, 0, 0, 0, 0);
    }
  }

  get calibrated() {
    const wasm = getWasmExports();
    if (wasm && this._wasmHandle) {
      return wasm.stepd_tilt_calibrated(this._wasmHandle) !== 0;
    }
    return !!this.g0;
  }

  computeTilt() {
    if (!this.g || !this.g0) return 0;
    const ang = Math.acos(clamp1(dot(this.g, this.g0))) * D;
    const ax = cross(this.g0, this.g);
    if (!this.axis && ang >= this.learnDeg) this.axis = norm(ax);
    if (!this.axis) return ang;
    return dot(ax, this.axis) < 0 ? -ang : ang;
  }

  lean() {
    const wasm = getWasmExports();
    if (wasm && this._wasmHandle) {
      return [
        wasm.stepd_tilt_lean_x(this._wasmHandle),
        wasm.stepd_tilt_lean_y(this._wasmHandle),
      ];
    }
    if (!this.g || !this.g0) return [0, 0];
    const g0 = this.g0;
    const fx = norm([1 - g0[0] * g0[0], -g0[0] * g0[1], -g0[0] * g0[2]]);
    const sx = cross(g0, fx);
    const up = dot(this.g, g0);
    return [Math.atan2(dot(this.g, sx), up) * D, Math.atan2(-dot(this.g, fx), up) * D];
  }

  dispose() {
    const wasm = getWasmExports();
    if (wasm && this._wasmHandle) {
      wasm.stepd_tilt_destroy(this._wasmHandle);
      this._wasmHandle = 0;
    }
  }
}

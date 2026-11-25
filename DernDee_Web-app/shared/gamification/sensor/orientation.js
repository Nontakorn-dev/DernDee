// Per-sensor tilt from raw accel + gyro (no magnetometer): a gravity-vector complementary filter.
//   g (unit, sensor frame) is propagated with the gyro (dg/dt = −ω × g) and pulled toward the
//   measured accel direction while |a| ≈ 1 g. A 2 s still pose gives the neutral g0;
//   tilt = acos(g · g0), signed by the rotation axis learned on the first clear excursion.
// Mounting convention for lean (trunk): sensor +X points forward (anterior). Docs: gamification.md.
const D = 180 / Math.PI;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp1 = (x) => Math.max(-1, Math.min(1, x));

export class TiltTracker {
  constructor({ tau = 0.5, learnDeg = 8 } = {}) {
    this.tau = tau;            // seconds: accel correction time constant
    this.learnDeg = learnDeg;
    this.g = null;
    this.g0 = null;
    this.axis = null;
    this.capture = null;
    this.tilt = 0;
  }

  // ax..az in g, gx..gz in deg/s, dt in s
  update({ ax, ay, az, gx, gy, gz }, dt) {
    const a = [ax, ay, az], am = Math.hypot(ax, ay, az);
    if (!this.g) { this.g = am > 0.2 ? norm(a) : [0, 0, 1]; }
    else if (dt > 0 && dt < 0.5) {
      const w = [gx / D, gy / D, gz / D], c = cross(w, this.g);
      this.g = norm([this.g[0] - c[0] * dt, this.g[1] - c[1] * dt, this.g[2] - c[2] * dt]);
      // trust the accelerometer only when it is close to 1 g (not during quick moves)
      const trust = Math.max(0, 1 - Math.abs(am - 1) * 4);
      if (trust > 0 && am > 0.2) {
        const k = Math.min(1, (dt / this.tau) * trust), an = norm(a);
        this.g = norm([this.g[0] + (an[0] - this.g[0]) * k, this.g[1] + (an[1] - this.g[1]) * k, this.g[2] + (an[2] - this.g[2]) * k]);
      }
    }
    // the neutral pose is averaged over accepted samples only: a first sample after a gap (dt rejected
    // above) must not complete a capture with a stale gravity estimate
    if (this.capture && dt > 0 && dt < 0.5) {
      const c = this.capture;
      c.sum[0] += this.g[0]; c.sum[1] += this.g[1]; c.sum[2] += this.g[2];
      c.t += dt;
      if (c.t >= c.seconds) { this.setNeutral(norm(c.sum)); const done = c.done; this.capture = null; done?.(true); }
    }
    this.tilt = this.computeTilt();
    return this.tilt;
  }

  // average the next `seconds` of gravity as the neutral pose
  captureNeutral(seconds = 2, done) {
    this.capture?.done?.(false);
    this.capture = { seconds, t: 0, sum: [0, 0, 0], done };
  }

  setNeutral(g0) { this.g0 = norm(g0); this.axis = null; }
  // a new stream (sensor restarted): re-seed gravity from the next accelerometer reading instead of
  // carrying the estimate from the moment the old stream died. The neutral pose is kept.
  resync() { this.g = null; }
  // axis in the direction of g0 × g for a positive excursion
  setAxis(axis) { this.axis = axis ? norm(axis) : null; }
  get calibrated() { return !!this.g0; }

  computeTilt() {
    if (!this.g || !this.g0) return 0;
    const ang = Math.acos(clamp1(dot(this.g, this.g0))) * D;
    const ax = cross(this.g0, this.g);
    if (!this.axis && ang >= this.learnDeg) this.axis = norm(ax);
    if (!this.axis) return ang;
    return dot(ax, this.axis) < 0 ? -ang : ang;
  }

  // lean from neutral split into forward (+X) and sideways components, in degrees
  lean() {
    if (!this.g || !this.g0) return [0, 0];
    const g0 = this.g0;
    const fx = norm([1 - g0[0] * g0[0], -g0[0] * g0[1], -g0[0] * g0[2]]);   // sensor X projected off g0
    const sx = cross(g0, fx);
    const up = dot(this.g, g0);
    return [Math.atan2(dot(this.g, sx), up) * D, Math.atan2(-dot(this.g, fx), up) * D];
  }
}

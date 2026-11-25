// Signal sources for the games (the choice between them lives in inputSource.js).
//
//   sim     – a simulated patient that follows what the game asks for, with reaction delay,
//             under/overshoot, tremor and occasional quick drops (demo, so the UX moves on its own)
//   manual  – drag / arrow keys for trying the game by hand (demo)
//   device  – real StepD sensors through sensor/sensorHub.js, or frames a host pushes in with
//             app.pushSensorFrame({ segments: { trunk: { tilt } } }) — see each game's signal.roles
import { store } from './store.js';

const gauss = () => {
  let u = 0, v = 0;
  while (!u) u = Math.random();
  while (!v) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};
const rnd = (a, b) => a + Math.random() * (b - a);

// N-dimensional simulated movement (1 = joint angle, 2 = centre of pressure).
export class SimMotion {
  constructor(rest, { tremor = 0.4, error = 0.35, delay = [0.25, 0.7] } = {}) {
    this.rest = [].concat(rest);
    this.n = this.rest.length;
    this.v = [...this.rest];
    this.vel = new Array(this.n).fill(0);
    this.goal = [...this.rest];
    this.drift = new Array(this.n).fill(0);
    this.omega = 3;
    this.tremor = tremor;
    this.error = error;
    this.delay = delay;
    this.intent = null;
    this.timer = 0;
    this.settle = 0;
    this.t = Math.random() * 5;
  }

  // to: target value(s); tol: band half-width the patient is aiming for; opts.delay=0 for exact timing
  aim(to, tol = 0, opts = {}) {
    const key = [].concat(to).map((x) => x.toFixed(3)).join(',') + '|' + tol;
    if (this.intent && this.intent.key === key) return;
    this.intent = { to: [].concat(to), tol, key, opts };
    this.timer = opts.delay ?? rnd(this.delay[0], this.delay[1]);
    this.corrected = false;
    if (this.timer <= 0) this.commit();
  }

  commit(precise = false) {
    const { to, tol, opts } = this.intent;
    const err = precise ? this.error * 0.3 : this.error;
    this.goal = to.map((x) => x + gauss() * tol * err);
    const back = this.distTo(this.rest) > this.distTo(to);   // heading home
    const fast = Math.random() < 0.22;
    this.omega = opts.omega ?? (back ? (fast ? rnd(4.2, 5.6) : rnd(1.5, 2.3)) : rnd(2.3, 3.4));
    this.settle = 0;
  }

  distTo(p) { return Math.hypot(...this.v.map((x, i) => x - p[i])); }

  update(dt) {
    dt = Math.max(0, dt);
    this.t += dt;
    if (this.timer > 0) { this.timer -= dt; if (this.timer <= 0) this.commit(); }
    const w = this.omega;
    let speed = 0;
    for (let i = 0; i < this.n; i++) {
      const a = w * w * (this.goal[i] - this.v[i]) - 2 * w * this.vel[i];
      this.vel[i] += a * dt;
      this.v[i] += this.vel[i] * dt;
      speed += Math.abs(this.vel[i]);
      this.drift[i] += gauss() * Math.sqrt(dt) * this.tremor * 1.2 - this.drift[i] * dt * 0.9;
    }
    // a real patient notices an undershoot and pushes a little further
    if (this.intent && this.timer <= 0 && !this.corrected && this.intent.tol > 0) {
      this.settle = speed < this.intent.tol * 0.6 ? this.settle + dt : 0;
      if (this.settle > 0.5 && this.distTo(this.intent.to) > this.intent.tol * 0.9) { this.corrected = true; this.commit(true); }
    }
    const tr = (k) => this.tremor * (Math.sin(this.t * 31.4 + k) * 0.5 + Math.sin(this.t * 13.1 + k * 2) * 0.3);
    return this.v.map((x, i) => x + this.drift[i] + tr(i));
  }
}

// Manual control: arrows / WASD or pointer drag. Values stay where you leave them.
// Keys count only while manual mode is active and focus is not on a button or field; a drag ends
// on pointerup, pointercancel, lost capture or when the window loses focus (nothing sticks).
const INTERACTIVE = 'button, a, input, select, textarea, [role="switch"], [role="radio"], [contenteditable="true"]';
export class Manual {
  constructor({ dims = 1, min = 0, max = 1, rest = 0, rate = 1, horizontal = false, pulse = false } = {}) {
    Object.assign(this, { dims, min: [].concat(min), max: [].concat(max), rate, horizontal, pulse });
    this.v = [].concat(rest).slice();
    this.rest = this.v.slice();
    this.keys = new Set();
    this.drag = null;
    this.held = [false, false];
  }

  // el: the canvas the patient drags on; scope owns the listeners; active(): manual mode on?
  attach(el, scope, active = () => true) {
    // composedPath()[0] is the real target inside the shadow root (e.target is retargeted to the host)
    const keyTarget = (e) => { const t = (e.composedPath && e.composedPath()[0]) || e.target; return !(t && t.closest && t.closest(INTERACTIVE)); };
    const kd = (e) => {
      if (!active() || !keyTarget(e)) return;
      this.keys.add(e.key);
      if (e.key.startsWith('Arrow') || e.key === ' ') e.preventDefault();
    };
    const ku = (e) => this.keys.delete(e.key);
    const release = () => { this.drag = null; this.held = [false, false]; this.keys.clear(); };
    const pd = (e) => {
      if (!active()) return;
      const r = el.getBoundingClientRect();
      if (this.pulse) { this.held[e.clientX - r.left < r.width / 2 ? 0 : 1] = true; return; }
      this.drag = { x: e.clientX, y: e.clientY, v: this.v.slice(), span: Math.max(120, r.height * 0.45) };
      try { el.setPointerCapture?.(e.pointerId); } catch { /* pointer already gone */ }
    };
    const pm = (e) => {
      if (!this.drag) return;
      const span = (i) => this.max[i] - this.min[i];
      const dx = (e.clientX - this.drag.x) / this.drag.span;
      const dy = (this.drag.y - e.clientY) / this.drag.span;
      if (this.dims === 1) this.v[0] = this.clampI(0, this.drag.v[0] + (this.horizontal ? dx : dy) * span(0));
      else { this.v[0] = this.clampI(0, this.drag.v[0] + dx * span(0)); this.v[1] = this.clampI(1, this.drag.v[1] + dy * span(1)); }
    };
    const pu = () => { this.drag = null; this.held = [false, false]; };
    scope.listen(window, 'keydown', kd);
    scope.listen(window, 'keyup', ku);
    scope.listen(window, 'blur', release);
    scope.listen(el, 'pointerdown', pd);
    scope.listen(el, 'pointermove', pm);
    scope.listen(el, 'pointerup', pu);
    scope.listen(el, 'pointercancel', pu);
    scope.listen(el, 'lostpointercapture', pu);
    scope.listen(window, 'pointerup', pu);
    scope.add(release);
  }
  clampI(i, x) { return Math.min(this.max[i], Math.max(this.min[i], x)); }
  update(dt) {
    const k = this.keys, has = (...a) => a.some((x) => k.has(x));
    if (this.pulse) {
      // march: hold ← / → (or left / right half of the screen) to lift that knee
      const want = [has('ArrowLeft', 'a', 'A') || this.held[0], has('ArrowRight', 'd', 'D') || this.held[1]];
      for (let i = 0; i < 2; i++) {
        const goal = want[i] ? this.max[i] * 0.85 : this.rest[i];
        this.v[i] += (goal - this.v[i]) * (1 - Math.exp(-6 * dt));
      }
      return this.v.slice();
    }
    const s = (i) => (this.max[i] - this.min[i]) * this.rate * dt * 0.5;
    if (this.dims === 1) {
      const up = this.horizontal ? has('ArrowRight', 'd', 'D') : has('ArrowUp', 'w', 'W', ' ');
      const dn = this.horizontal ? has('ArrowLeft', 'a', 'A') : has('ArrowDown', 's', 'S');
      if (up) this.v[0] = this.clampI(0, this.v[0] + s(0));
      if (dn) this.v[0] = this.clampI(0, this.v[0] - s(0));
    } else {
      if (has('ArrowRight', 'd', 'D')) this.v[0] = this.clampI(0, this.v[0] + s(0));
      if (has('ArrowLeft', 'a', 'A')) this.v[0] = this.clampI(0, this.v[0] - s(0));
      if (has('ArrowUp', 'w', 'W')) this.v[1] = this.clampI(1, this.v[1] + s(1));
      if (has('ArrowDown', 's', 'S')) this.v[1] = this.clampI(1, this.v[1] - s(1));
    }
    return this.v.slice();
  }
}

// Settings remembered on this device (namespaced by store.js).
export const prefs = {
  // demo signal when no sensor drives the game: 'sim' or 'manual'
  get mode() { const m = store.get('mode', 'sim'); return m === 'manual' ? 'manual' : 'sim'; },
  set mode(v) { store.set('mode', v === 'manual' ? 'manual' : 'sim'); },
  // 'game' = the 3D scenes, 'simple' = the plain instrument view
  get view() { return store.get('view', 'game') === 'simple' ? 'simple' : 'game'; },
  set view(v) { store.set('view', v === 'simple' ? 'simple' : 'game'); },
};

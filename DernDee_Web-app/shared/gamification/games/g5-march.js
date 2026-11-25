import * as THREE from 'three/webgpu';
import { C, V, group, cyl, ball, torus, Track, basic, halo, bunting, stringLights, clamp, damp, lerp, ease } from '../core/kit.js';
import { BASE } from '../core/body.js';
import { pc } from './common.js';
import { pairTilt } from '../sensor/channels.js';

// Hip flexors — marching in place to a slow beat. Two festival drums: lifting the left
// knee raises the left drumstick, the right knee the right one. A white ring closes in
// on the drum that is up next; lift into the orange band as it closes and the drum booms.
// ด่าน 1–3: a higher knee lift each level
const BANDS = [[40, 75], [48, 78], [55, 80]];
let [LO, HI] = BANDS[0];
const BEAT = 1.6, MAXV = 80, WINDOW = 0.6, STEPS = 16, LEAD = 0.4;
const DX = 1.2, Z = 0.55, HEAD_Y = 0.95, RISE = 1.45;
const hash = (k) => { const x = Math.sin(k * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const pose = (v) => ({ ...BASE, trunk: 4, hipL: v[0], hipR: v[1], kneeL: v[0] * 1.2, kneeR: v[1] * 1.2, ankleL: -v[0] * 0.15, ankleR: -v[1] * 0.15, shL: 42, shR: 42, elL: 28, elR: 28 });

class MarchSession {
  constructor() {
    this.o = { reps: STEPS, hold: 0, minLower: 0 };
    this.t = 0; this.phase = 'go'; this.phaseT = 0; this.rep = 0; this.k = 0; this.t0 = 2.4;
    this.records = []; this.holdT = 0; this.holdProgress = 0; this.cur = null; this.fired = -1;
  }
  get side() { return this.k % 2; }
  get beat() { return BEAT; }
  get tgt() { const b = { lo: LO, hi: HI }; return this.side === 0 ? [b, null] : [null, b]; }
  beatTime(k) { return this.t0 + k * BEAT; }
  update(dt, v) {
    const ev = [];
    if (this.phase === 'done') return ev;
    this.t += dt; this.phaseT += dt;
    const tk = this.beatTime(this.k);
    if (this.fired < this.k && this.t >= tk) { this.fired = this.k; ev.push('beat'); }
    if (this.t >= tk - WINDOW) {
      const c = (this.cur ??= { side: this.side, peak: -Infinity, hitT: null, tk });
      const a = v[c.side];
      c.peak = Math.max(c.peak, a);
      if (c.hitT == null && a >= LO) { c.hitT = this.t; ev.push('hit'); }
    }
    if (this.t >= tk + WINDOW) {
      const c = this.cur;
      c.success = c.hitT != null;
      c.err = c.success ? c.hitT - tk : null;
      this.records.push(c);
      this.cur = null;
      this.rep++; this.k++;
      ev.push('rep');
      if (this.rep >= STEPS) { this.phase = 'done'; ev.push('done'); }
    }
    return ev;
  }
  stats() {
    const R = this.records, ok = R.filter((r) => r.success);
    return {
      n: R.length, success: ok.length,
      peak: R.reduce((s, r) => s + r.peak, 0) / (R.length || 1),
      peaks: R.map((r) => r.peak),
      rhythm: ok.filter((r) => Math.abs(r.err) < 0.35).length / (R.length || 1),
      errMs: ok.length ? (ok.reduce((s, r) => s + Math.abs(r.err), 0) / ok.length) * 1000 : 0,
    };
  }
}

// simulated patient: lifts a little before the beat; the right side is a bit weaker
function marchAim(sim, t, t0) {
  const ph = (t - t0 + LEAD) / BEAT;
  const k = Math.floor(ph);
  const f = (ph - k) * BEAT - (hash(k) - 0.5) * 0.3;
  const side = ((k % 2) + 2) % 2;
  if (k >= 0 && f > 0 && f < 0.8) {
    const lift = side === 0 ? 58 : 51 + (hash(k + 9) < 0.15 ? -16 : 0);
    sim.aim(side === 0 ? [lift, 0] : [0, lift], 8, { delay: 0, omega: 6 });
  } else sim.aim([0, 0], 0, { delay: 0, omega: 5 });
}
const demoNext = (t) => { const k = Math.max(0, Math.ceil((t - 0.6 - WINDOW) / BEAT)); return { k, ahead: 0.6 + k * BEAT - t }; };

function drum() {
  const g = group();
  const lacquer = { rough: 0.32, env: 0.7 };
  const body = cyl(0.44, 0.36, 0.62, 0xc4473d, lacquer, 48);
  body.position.y = HEAD_Y - 0.31;
  const head = cyl(0.45, 0.45, 0.04, 0xf7efe0, { rough: 0.7 }, 48);
  head.position.y = HEAD_Y;
  const bands = [HEAD_Y - 0.06, HEAD_Y - 0.31, HEAD_Y - 0.58].map((y, i) => {
    const b = torus(lerp(0.445, 0.37, (HEAD_Y - y) / 0.62), i === 1 ? 0.022 : 0.016, i === 1 ? 0x2f9e7a : C.gold, { metal: i === 1 ? 0 : 0.6, rough: 0.3 });
    b.rotation.x = Math.PI / 2;
    b.position.y = y;
    return b;
  });
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2, s = ball(0.022, C.gold, { metal: 0.6, rough: 0.3 }, 10);
    s.position.set(Math.cos(a) * 0.45, HEAD_Y - 0.03, Math.sin(a) * 0.45);
    g.add(s);
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    const leg = cyl(0.03, 0.035, 0.36, C.woodDeep, undefined, 10);
    leg.position.set(Math.cos(a) * 0.28, 0.17, Math.sin(a) * 0.28);
    g.add(leg);
  }
  g.add(body, head, ...bands);
  g.userData = { head };
  return g;
}

function stick() {
  const g = group();
  const shaft = cyl(0.025, 0.03, 0.6, C.wood, undefined, 12);
  shaft.rotation.z = -1.1;
  shaft.position.set(0.27, 0.13, 0);
  const pad = ball(0.11, 0xe2665a, { rough: 0.8 }, 24);
  const wrap = torus(0.1, 0.02, C.gold, { metal: 0.5, rough: 0.3 });
  wrap.rotation.y = Math.PI / 2;
  g.add(shaft, pad, wrap);
  return g;
}

export default {
  id: 'march',
  name: 'ตีกลองยาว',
  action: 'ยกเข่าสลับตามจังหวะ',
  blurb: 'ยืนจับที่ช่วยเดิน แล้วยกเข่าซ้าย–ขวาสลับกัน ให้ถึงเป้าหมายและตรงจังหวะกลอง',
  howto: 'ยืนจับที่ช่วยเดินให้มั่นคง เมื่อวงกลมสีขาวหดเข้าหากลองใบไหน ให้ยกเข่าข้างนั้นขึ้น ซ้ายตีกลองซ้าย ขวาตีกลองขวา',
  muscle: { th: 'กล้ามเนื้องอสะโพก', en: 'Hip Flexors · Iliopsoas' },
  region: 'hip',
  posture: 'ยืน · จับที่ช่วยเดิน',
  sensors: 'IMU ต้นขา–หน้าแข้ง ซ้าย/ขวา',
  channels: ['hipL', 'hipR'],
  collect: 'drum',
  cueIcon: 'picto',
  plan: `${STEPS} ก้าว · จังหวะช้า ${Math.round(60 / BEAT)} ก้าว/นาที`,
  unitWord: 'ก้าว',
  reps: STEPS,
  manualHint: 'กดค้าง ← / → หรือแตะซ้าย–ขวาของจอ เพื่อยกเข่า',
  meter: { type: 'dual', label: 'มุมงอสะโพก', min: -5, max: 90 },
  start: [-5, 12],
  signal: { rest: [0, 0], sim: { tremor: 0.4 }, manual: { min: [0, 0], max: [70, 70], pulse: true }, fromDevice: (f) => [f.hipL, f.hipR], roles: ['thighL', 'thighR'], fromSegments: pairTilt('thighL', 'thighR') },
  kit: 'imu',
  target: () => [{ lo: LO, hi: HI }, null],
  levels: BANDS.map(([lo, hi]) => ({ label: `${lo}–${hi}°` })),
  setLevel(i) { [LO, HI] = BANDS[i] ?? BANDS[0]; },
  inTarget: (v, t) => !!t && t.some((b, i) => b && v[i] >= b.lo),
  near: (v, t) => (t ? Math.max(...t.map((b, i) => (b ? clamp(v[i] / LO) : 0))) : 0),
  createSession: () => new MarchSession(),
  drive: (sim, s) => marchAim(sim, s.t, s.t0),
  demo: (sim, t) => marchAim(sim, t, 0.6),
  backdrop: {
    sky: [0x5b6cc0, 0xf0a3a6, 0xffd39c],
    ground: 0xd9a587,
    light: { hemi: 1.0, sky: 0xffd8c8, ground: 0x9a6a5a, key: 0xffd7b0, keyI: 1.45, dir: [-5, 5, 7] },
    sun: { x: -2, y: 1.6, z: -30, r: 1.9, color: 0xffd7a0, glow: 1.1, halo: 0.45 },
    layers: [
      { z: -24, y: 1.4, amp: 0.5, freq: 0.15, seed: 4, color: 0xcf8e9c, deco: [['wat', 0.6, 1.9], ['chedi', -6.2, 1.4], ['chedi', 6.8, 1.3]] },
      { z: -15, y: 0.65, amp: 0.3, freq: 0.27, seed: 1, color: 0xa96d86, deco: [['palm', -4.8, 1.1], ['raintree', -2.8, 1.0], ['palm', 4.5, 1.15], ['palm', 5.6, 0.9]] },
      { z: -9, y: 0.28, amp: 0.12, freq: 0.45, seed: 3, color: 0x80536e, deco: [['stall', -4.6, 1.0], ['stall', 4.7, 1.0]] },
    ],
    front: { color: 0x5e3b55, leaves: [[-2.75, -0.35, 1.0], [2.8, -0.3, 1.05]] },
    motes: { color: 0xffe2b0 },
    clouds: [[-6, 4.6, -22, 1.4], [6, 5.4, -24, 1.7]],
    cloudColor: 0xffe7d6,
  },
  camera: { target: [0, 1.35, 0], from: [0, 1.7, 10], w: 6.4, h: 3.9, portrait: { x: 0, w: 3.8 } },
  cues: {
    ready: ['picto', 'เตรียมยกเข่าซ้าย'],
    go: (s) => ['picto', s.side === 0 ? 'ยกเข่าซ้าย' : 'ยกเข่าขวา'],
    great: ['check', 'ตีกลองครบแล้ว'],
  },
  feedback: () => null,
  picto: {
    view: 'side', walker: true, loop: true, muscle: ['hipflex', 1],
    pose: (s, t, live) => (live ? pose(s) : pose([Math.max(0, Math.sin(t * 2.4)) * 55, Math.max(0, -Math.sin(t * 2.4)) * 55])),
    fromSignal: (v, st) => [v, st.session ? (st.session.side === 0 ? [57, 0] : [0, 57]) : undefined],
  },

  build({ scene, burst, ripples, hud, runner, sfx, after }) {
    bunting(scene, V(-4.6, 3.55, -1.2), V(4.6, 3.6, -1.2), { sag: 0.55, n: 22 });
    stringLights(scene, V(-4.6, 3.15, -2.2), V(4.6, 3.25, -2.2), { sag: 0.5, n: 20 });

    const sides = [-1, 1].map((sx, i) => {
      const d = drum();
      d.position.set(sx * DX, 0, Z);
      scene.add(d);
      const s = stick();
      scene.add(s);
      const x = sx * DX;
      const track = new Track(scene, (u) => V(x, HEAD_Y + 0.2 + u * RISE, Z - 0.12), { lo: LO / MAXV, hi: HI / MAXV, home: false });
      const glow = halo(0xffe0a0, 1.1, 0);
      glow.position.set(x, HEAD_Y + 0.05, Z - 0.3);
      scene.add(glow);
      const ring = torus(1, 0.03, 0xffffff, {}, Math.PI * 2);
      ring.material = basic(0xffffff, { glow: 1.6, opacity: 0, unique: true });
      scene.add(ring);
      return { d, s, x, sx, track, glow, ring, lift: 0, strike: 0, i };
    });

    return {
      update(dt, v, st) {
        const s = st.session;
        const next = s ? { k: s.k, ahead: s.beatTime(s.k) - s.t } : demoNext(st.t);
        const activeSide = next.k % 2;
        sides.forEach((p) => {
          const u = clamp(v[p.i] / MAXV, 0, 1);
          p.lift = damp(p.lift, u, 12, dt);
          p.strike = Math.max(0, p.strike - dt * 4);
          const y = HEAD_Y + 0.2 + p.lift * RISE;
          const sy = lerp(y, HEAD_Y + 0.12, ease(Math.min(1, p.strike * 1.6)));
          p.s.position.set(p.x + p.sx * 0.05, sy, Z + 0.05);
          p.s.rotation.y = p.sx < 0 ? Math.PI : 0;   // handles point outward
          const active = p.i === activeSide && !(s && s.phase === 'done');
          p.track.dim(!active);
          p.track.update(dt, st.t, { pos: p.lift, near: clamp(v[p.i] / LO), hit: v[p.i] >= LO });
          // the timing ring closes onto the active drum's band
          const k = clamp(next.ahead / BEAT);
          p.ring.visible = active;
          p.ring.position.set(p.x, HEAD_Y + 0.2 + ((LO + HI) / 2 / MAXV) * RISE, Z - 0.1);
          p.ring.scale.setScalar(0.34 + k * 0.5);
          p.ring.material.opacity = active ? 0.25 + (1 - k) * 0.65 : 0;
          p.glow.material.opacity = damp(p.glow.material.opacity, p.strike > 0 ? 0.6 : active ? 0.12 : 0, 8, dt);
          const sq = 1 - Math.sin(Math.min(1, p.strike) * Math.PI) * 0.06;
          p.d.scale.set(1 + (1 - sq) * 0.6, sq, 1 + (1 - sq) * 0.6);
        });
        if (!s) {   // intro: drums answer the demo patient too
          sides.forEach((p) => {
            const lifted = v[p.i] >= LO;
            if (lifted && !p.wasUp) { p.strike = 1; ripples.emit(V(p.x, HEAD_Y + 0.1, Z), { flat: true, size: 0.8, dur: 0.6 }); }
            p.wasUp = lifted;
          });
        }
      },
      anchor: () => { const s = runner.session, side = s ? s.k % 2 : 0, p = sides[side]; return V(p.x, HEAD_Y + 0.6, Z); },
      onEvent(e, s) {
        if (e === 'beat') { sfx.tick(s.k % 2 === 0); hud.pulse(); }
        if (e === 'hit') {
          const p = sides[s.k % 2];
          p.strike = 1;
          sfx.drum(p.i === 0);
          const at = V(p.x, HEAD_Y + 0.15, Z);
          ripples.emit(at, { flat: true, size: 1.0, dur: 0.8 });
          ripples.emit(at.clone().add(V(0, 0.2, 0.2)), { size: 0.9, dur: 0.7 });
          burst.emit(at.clone().add(V(0, 0.3, 0)), 18, { speed: 1.4, up: 2 });
          runner.win(at.clone().add(V(0, 0.5, 0)), true);
        }
        if (e === 'rep') {
          const r = s.records[s.records.length - 1];
          if (!r.success) runner.streak = 0;
          if (s.phase !== 'done') runner.cue('go');
        }
      },
      onStart() { runner.cue('go'); },
      onFinish() {
        sides.forEach((p, i) => [0, 0.3, 0.6].forEach((d) => after(d + i * 0.15, () => { p.strike = 1; sfx.drum(i === 0); })));
      },
    };
  },

  summary(s) {
    return {
      score: (s.success / s.n + s.rhythm + Math.min(1, s.peak / 55)) / 3,
      tiles: [
        { k: 'ช่วงการเคลื่อนไหว', v: Math.round(s.peak), u: '°', n: 'มุมงอสะโพกเฉลี่ย' },
        { k: 'ตรงจังหวะ', v: pc(s.rhythm), u: '%', n: `คลาดเคลื่อนเฉลี่ย ${Math.round(s.errMs)} มิลลิวินาที` },
        { k: 'ตีกลองได้', v: s.success, u: `/ ${s.n}`, n: `ยกถึง ${LO}° ขึ้นไป` },
      ],
      chart: { label: 'มุมงอสะโพกสูงสุดแต่ละก้าว (สลับ ซ้าย–ขวา)', values: s.peaks, lo: LO, hi: HI, min: 0, max: 90, unit: '°' },
    };
  },
};

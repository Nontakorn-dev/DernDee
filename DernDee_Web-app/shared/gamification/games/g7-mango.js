import * as THREE from 'three/webgpu';
import { C, V, group, cyl, ball, lathe, Track, mat, clamp, damp, lerp, ease, easeOutBack, rand } from '../core/kit.js';
import { BASE } from '../core/body.js';
import { oneD, band, pc, score3 } from './common.js';
import { meanTilt } from '../sensor/channels.js';

// Plantar flexors — heel raise holding a chair. Rising on the toes lifts the bamboo
// mango picker (ไม้สอย) up to the fruit; hold in the band and the mango drops into it.
// A three-part tempo bar (up · hold · down) paces the rhythm.
// ด่าน 1–3: higher on the toes each level; the mango hangs over the band
const LEVELS = [band(15, 26), band(18, 28), band(21, 30)];
let TARGET = LEVELS[0];
const MAXV = 30;
const UP = 1.5, DOWN = 1.5, N = 8;
const X = 0.25, Z = 0.4, CUP0 = 1.35, RISE = 1.2;
const cupY = (u) => CUP0 + u * RISE;
let FRUIT_Y = cupY(TARGET.to / MAXV) + 0.36;
const rhythmOf = (r) => clamp(1 - (Math.abs(r.rise - UP) / UP + Math.abs(r.lower - DOWN) / DOWN) / 2);

function mango(s = 1) {
  const geo = new THREE.SphereGeometry(0.2, 32, 24);
  const p = geo.attributes.position, c = new Float32Array(p.count * 3), top = new THREE.Color(0xf6c84a), bot = new THREE.Color(0xf08a3c), t = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const k = clamp((0.2 - p.getY(i)) / 0.4 + p.getX(i) * 1.2);
    t.copy(top).lerp(bot, k * 0.8);
    c.set([t.r, t.g, t.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  const m = new THREE.Mesh(geo, mat(0xffffff, { vc: true, rough: 0.45, env: 0.6, emissive: 0xffb84a, ei: 0, unique: true }));
  m.scale.set(0.85 * s, 1.15 * s, 0.8 * s);
  m.castShadow = true;
  const leaf = ball(0.05, C.leafDeep, undefined, 12);
  leaf.scale.set(2.2, 0.3, 0.8);
  leaf.position.set(0.06, 0.2, 0);
  leaf.rotation.z = 0.4;
  m.add(leaf);
  return m;
}

export default oneD({
  id: 'mango',
  name: 'สอยมะม่วง',
  action: 'เขย่งปลายเท้า',
  blurb: 'ยืนจับพนักเก้าอี้ เขย่งยกไม้สอยมะม่วง ค้างจนผลไม้หล่น แล้วค่อยๆ ลดส้นเท้า',
  howto: 'ยืนจับพนักเก้าอี้ แล้วเขย่งปลายเท้าขึ้นช้าๆ ไม้สอยจะยกขึ้นหามะม่วง ค้างไว้ในแถบสีส้มจนมะม่วงหล่นลงตะกร้อ แล้วค่อยๆ ลดส้นเท้าลง',
  muscle: { th: 'กล้ามเนื้อน่อง', en: 'Gastrocnemius–Soleus · Plantar Flexors' },
  region: 'ankle',
  posture: 'ยืน · จับเก้าอี้',
  sensors: 'IMU หน้าแข้ง–เท้า · แรงใต้เท้า',
  channels: ['ankleL', 'ankleR', 'forceFore'],
  collect: 'mango',
  cueIcon: 'picto',
  reps: N,
  hold: 1,
  minLower: DOWN,
  start: [-3, 4],
  target: () => TARGET,
  levels: LEVELS.map((t) => ({ label: `${t.lo}–${t.hi}°` })),
  setLevel(i) { TARGET = LEVELS[i] ?? LEVELS[0]; FRUIT_Y = cupY(TARGET.to / MAXV) + 0.36; },
  plan: `${N} ครั้ง · ขึ้น ${UP} · ค้าง 1 · ลง ${DOWN} วินาที`,
  meter: { type: 'vbar', label: 'มุมเขย่ง', unit: '°', min: -3, max: MAXV + 2 },
  signal: { rest: 0, sim: { tremor: 0.25 }, manual: { min: -3, max: MAXV + 2, rate: 0.9 }, fromDevice: (f) => -((f.ankleL + f.ankleR) / 2), roles: [['footL', 'footR']], fromSegments: meanTilt('footL', 'footR') },
  kit: 'imu',
  backdrop: {
    sky: [0x6fbde8, 0xbfe4f2, 0xf3faf0],
    ground: 0xa3d283,
    light: { hemi: 1.1, keyI: 1.6, dir: [3, 7, 6] },
    sun: { x: 9, y: 6.5, z: -30, r: 1.3, color: 0xfff6dc, glow: 1.05 },
    layers: [
      { z: -24, y: 1.6, amp: 0.7, freq: 0.14, seed: 6, color: 0xc4e2d3, deco: [['raintree', -7, 1.3], ['tree', 6.5, 1.3], ['chedi', -2.5, 1.2]] },
      { z: -15, y: 0.85, amp: 0.4, freq: 0.24, seed: 3, color: 0x9ccda9, deco: [['tree', -6, 1.3], ['tree', -3.6, 1.1], ['raintree', 4.4, 1.2], ['palm', 1.8, 1.0], ['palm', 7.2, 1.0]] },
      { z: -9, y: 0.35, amp: 0.18, freq: 0.42, seed: 9, color: 0x78b687, fringe: true, deco: [['tree', -5.4, 1.0], ['banana', -3.1, 0.85], ['bamboo', 5.6, 0.9]] },
    ],
    front: { color: 0x4d8f62, leaves: [[-2.75, -0.35, 1.0], [2.8, -0.3, 1.05]] },
    motes: { color: 0xfffbe0 },
    clouds: [[-5, 5.4, -22, 1.6], [5, 6.0, -24, 2.0], [-11, 4.8, -20, 1.2]],
  },
  camera: { target: [0, 1.6, 0], from: [0, 1.9, 10], w: 6.4, h: 4.2, portrait: { x: 0.75, w: 4.1 } },
  cues: {
    ready: ['picto', 'ยืนเต็มเท้า'],
    home: ['picto', 'ลดส้นเท้าลงก่อน'],
    go: ['picto', 'เขย่งขึ้นช้าๆ'],
    again: ['picto', 'เขย่งอีกนิด'],
    hold: ['hold', 'ค้างไว้'],
    return: ['picto', 'ค่อยๆ ลดส้นเท้าลง'],
    great: ['check', 'มะม่วงเต็มตะกร้าแล้ว'],
  },
  feedback: (rec) => (rhythmOf(rec) > 0.7 ? ['จังหวะดีมาก', 'good'] : rec.lower < DOWN * 0.7 ? ['ลงช้ากว่านี้อีกนิด', 'warm'] : ['ดีมาก', 'good']),
  picto: { view: 'side', chairFront: true, pose: (s) => ({ ...BASE, trunk: 2, ankleL: -20.5 * s, ankleR: -20.5 * s, kneeL: 2, kneeR: 2, shL: 40, shR: 40, elL: 16, elR: 16 }), muscle: ['shankR', -1] },

  build({ scene, burst, tweens, ripples, hud }) {
    // a mango branch reaching in from the top
    const curve = new THREE.CatmullRomCurve3([V(-4.2, 4.6, -0.4), V(-2.2, 3.85, -0.1), V(-0.4, 3.55, 0.25), V(1.4, 3.75, 0.3), V(2.6, 4.3, 0.1)]);
    const branch = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, 0.07, 10, false), mat(0x7a5236, { rough: 0.8 }));
    branch.castShadow = true;
    scene.add(branch);
    for (let i = 0; i < 26; i++) {
      const p = curve.getPoint(i / 25).add(V(rand(-0.15, 0.15), rand(-0.05, 0.2), rand(-0.2, 0.2)));
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), mat(i % 3 ? 0x3f8f5a : 0x5aa86a, { rough: 0.55 }));
      l.scale.set(2.6, 0.32, 0.8);
      l.position.copy(p);
      l.rotation.set(rand(-0.4, 0.4), rand(0, 3), rand(-0.9, -0.2) * (i % 2 ? 1 : -1));
      l.castShadow = true;
      scene.add(l);
    }
    [[-1.6, 3.5], [1.9, 3.7]].forEach(([x, y]) => { const m = mango(0.55); m.material.color.setHex(0x9fd06a); m.position.set(x, y, 0.15); scene.add(m); });

    const stemTop = V(X, 3.58, Z - 0.1);
    let fruit = null;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1, 6), mat(0x4f7a3a));
    scene.add(stem);
    const newFruit = (instant) => {
      const m = mango(1.15);
      m.position.set(X, FRUIT_Y, Z);
      m.scale.multiplyScalar(instant ? 1 : 0.01);
      if (!instant) { const s0 = m.scale.clone().multiplyScalar(100); tweens.add(0.6, (u) => m.scale.copy(s0).multiplyScalar(Math.max(0.01, easeOutBack(u)))); }
      scene.add(m);
      fruit = m;
      stem.visible = true;
    };
    newFruit(true);
    const stemLen = stemTop.y - (FRUIT_Y + 0.22);
    stem.scale.y = stemLen;
    stem.position.set(X, FRUIT_Y + 0.22 + stemLen / 2, Z);

    // bamboo picker with a woven cup
    const picker = group();
    const pole = cyl(0.035, 0.04, CUP0 + 0.25, C.bamboo, { rough: 0.5 }, 12);
    pole.position.y = (CUP0 + 0.25) / 2 - 0.25;
    picker.add(pole);
    for (let y = 0.1; y < CUP0; y += 0.38) { const n = cyl(0.045, 0.045, 0.025, 0xb89c58, undefined, 12); n.position.y = y; picker.add(n); }
    const cup = lathe([[0.06, -0.12], [0.16, -0.08], [0.24, 0.04], [0.27, 0.12], [0.25, 0.13], [0.22, 0.05], [0.14, -0.05], [0.05, -0.09]], 0xc89a5c, { rough: 0.9, side: true }, 32);
    cup.position.y = CUP0 + 0.12;
    const prongs = [-1, 1].map((s) => { const p = cyl(0.012, 0.015, 0.26, C.bamboo, undefined, 8); p.position.set(s * 0.2, CUP0 + 0.3, 0); p.rotation.z = -s * 0.25; return p; });
    picker.add(cup, ...prongs);
    scene.add(picker);
    const track = new Track(scene, (u) => V(X + 0.72, cupY(u) + 0.12, Z), { lo: TARGET.lo / MAXV, hi: TARGET.hi / MAXV });

    // collection basket
    const basket = group();
    const body = lathe([[0.3, 0], [0.42, 0.06], [0.5, 0.3], [0.52, 0.36], [0.48, 0.36], [0.46, 0.3], [0.38, 0.08], [0.001, 0.04]], 0xc69a5c, { rough: 0.95, side: true }, 40);
    basket.add(body);
    basket.position.set(2.2, 0, Z + 0.3);
    scene.add(basket);
    const picked = [];
    let k = 0;

    return {
      update(dt, a, st) {
        const u = clamp(a / MAXV, -0.05, 1.05);
        k = damp(k, u, 12, dt);
        picker.position.set(X, k * RISE, Z);
        if (fruit && !fruit.userData.caught) {
          fruit.material.emissiveIntensity = damp(fruit.material.emissiveIntensity, st.hit ? 0.45 : 0, 6, dt);
          fruit.rotation.z = Math.sin(st.t * (st.phase === 'hold' ? 20 : 1.4)) * (st.phase === 'hold' ? 0.1 * st.holdK : 0.04);
        }
        if (fruit && fruit.userData.caught) fruit.position.set(X, cupY(k) + 0.25, Z);
        track.update(dt, st.t, { pos: k, near: st.near, hit: st.hit, home: st.phase === 'return' || st.phase === 'ready' || st.phase === 'settle' });
        const s = st.session;
        if (s && st.state === 'play') {
          const p = s.phase, t = s.phaseT;
          hud.tempo([
            { k: p === 'go' ? Math.min(1, t / UP) : p === 'ready' ? 0 : 1 },
            { k: p === 'hold' ? s.holdProgress : p === 'return' || p === 'settle' ? 1 : 0, hold: true },
            { k: p === 'return' ? Math.min(1, t / DOWN) : p === 'settle' ? 1 : 0 },
          ]);
        }
      },
      anchor: () => V(X, FRUIT_Y, Z),
      onSuccess() {
        fruit.userData.caught = true;
        fruit.material.emissiveIntensity = 0;
        fruit.rotation.z = 0;
        stem.visible = false;
        burst.emit(V(X, FRUIT_Y, Z), 28, { speed: 1.5, up: 1.6 });
        ripples.emit(V(X, FRUIT_Y, Z + 0.2), { size: 0.8 });
      },
      onReturned() {
        const m = fruit, i = picked.length;
        fruit = null;
        m.userData.caught = false;
        const from = m.position.clone();
        const to = basket.position.clone().add(V(((i % 3) - 1) * 0.2, 0.32 + Math.floor(i / 3) * 0.14, ((i % 2) - 0.5) * 0.12));
        tweens.add(0.9, (e) => { m.position.lerpVectors(from, to, e); m.position.y += Math.sin(e * Math.PI) * 0.7; m.rotation.z += 0.1; m.scale.setScalar(lerp(1.15, 0.7, e)); m.scale.y *= 1.35; }, { done: () => burst.emit(to.clone().add(V(0, 0.25, 0)), 12, { speed: 1, up: 1.3 }) });
        picked.push(m);
        tweens.add(0.1, () => {}, { delay: 0.6, done: () => newFruit(false) });
      },
      onFinish() { tweens.add(0.8, (e) => basket.scale.setScalar(1 + Math.sin(e * Math.PI) * 0.15)); },
      reset() { picked.forEach((m) => scene.remove(m)); picked.length = 0; if (fruit) scene.remove(fruit); newFruit(true); },
    };
  },

  summary(s, session) {
    const rhythm = session.records.reduce((a, r) => a + rhythmOf(r), 0) / (session.records.length || 1);
    return {
      score: score3(Math.min(1, s.peak / 20), rhythm, s.success / session.o.reps),
      tiles: [
        { k: 'ช่วงการเคลื่อนไหว', v: Math.round(s.peak), u: '°', n: 'มุมเขย่งข้อเท้าเฉลี่ย' },
        { k: 'คุมจังหวะ', v: pc(rhythm), u: '%', n: `ขึ้น ${UP} · ลง ${DOWN} วินาที` },
        { k: 'มะม่วงที่สอยได้', v: s.success, u: `/ ${session.o.reps}`, n: 'เขย่งถึงและค้างไว้ครบ' },
      ],
      chart: { label: 'มุมเขย่งสูงสุดแต่ละครั้ง', values: s.peaks, lo: TARGET.lo, hi: TARGET.hi, min: 0, max: 32, unit: '°' },
    };
  },
});

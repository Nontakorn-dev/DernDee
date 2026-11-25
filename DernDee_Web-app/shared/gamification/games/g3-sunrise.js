import * as THREE from 'three/webgpu';
import { V, group, Track, basic, halo, clamp, damp, lerp, ease, rad, rand } from '../core/kit.js';
import { BASE } from '../core/body.js';
import { oneD, band, pc, sec, score3 } from './common.js';
import { tilt } from '../sensor/channels.js';

// Hip extensors — sit-to-stand. Standing up lifts the sun along its arc over a Thai
// countryside at dawn; the whole landscape warms into day. Sitting down slowly lets it set.
// Signal: thigh inclination from horizontal (0 seated → 90 standing).
// ด่าน 1–3: a straighter stand, held a little longer each level
const LEVELS = [band(76, 92), band(80, 93), band(84, 94)], HOLDS = [1.5, 2, 2.5];
let TARGET = LEVELS[0];
const MAXV = 95;
const ARC = { cx: 0.7, cy: 0.25, r: 3.0, z: -6, from: 180, sweep: 112 };
const arcAt = (u) => { const a = rad(ARC.from - u * ARC.sweep); return V(ARC.cx + Math.cos(a) * ARC.r, ARC.cy + Math.sin(a) * ARC.r, ARC.z); };
const stsPose = (x) => {
  const p = clamp(x / 90), thigh = 90 * (1 - p), rise = Math.sin(Math.PI * Math.pow(p, 0.75));
  return {
    ...BASE, trunk: 38 * rise, neck: 20 * rise, hipL: thigh, hipR: thigh,
    kneeL: thigh + 12 * Math.sin(Math.PI * p), kneeR: thigh + 12 * Math.sin(Math.PI * p),
    ankleL: 12 * Math.sin(Math.PI * p), ankleR: 12 * Math.sin(Math.PI * p),
    shL: lerp(26, 8, p) + 44 * rise, shR: lerp(26, 8, p) + 44 * rise, elL: lerp(45, 12, p), elR: lerp(45, 12, p),
  };
};

const col = (h) => new THREE.Color(h);
const DAWN = { sky: [0x7e86c8, 0xe4b0c4, 0xffd2ae].map(col), layers: [0xcaa6c6, 0xa88cbc, 0x7f6fa6].map(col), front: col(0x5a5288), ground: col(0xe6dcef), key: col(0xffb98a) };
const DAY = { sky: [0x7dc2e6, 0xc9e6ee, 0xfff1d8].map(col), layers: [0xbfdcd0, 0x9ccbb0, 0x78b48c].map(col), front: col(0x4f8f68), ground: col(0xffffff), key: col(0xfff2dc) };

export default oneD({
  id: 'sunrise',
  name: 'ตะวันขึ้น',
  action: 'ลุกขึ้นยืนจากเก้าอี้',
  blurb: 'ลุกจากเก้าอี้ให้พระอาทิตย์ขึ้น ค้างในช่วงเป้าหมาย แล้วค่อยๆ นั่งลง',
  howto: 'วางเท้าให้มั่นคง โน้มตัวมาข้างหน้าแล้วลุกขึ้นยืน พระอาทิตย์จะขึ้นตามเส้นจุด ยืนค้างไว้ในแถบสีส้ม แล้วค่อยๆ นั่งลงช้าๆ',
  muscle: { th: 'กล้ามเนื้อเหยียดสะโพก', en: 'Hip Extensors' },
  region: 'hip',
  posture: 'นั่ง → ยืน',
  sensors: 'IMU ต้นขา · แรงใต้เท้า',
  channels: ['thighPitch', 'forceL', 'forceR'],
  collect: 'sun',
  cueIcon: 'picto',
  reps: 6,
  hold: 1.5,
  minLower: 2,
  start: [-4, 8],
  target: () => TARGET,
  levels: LEVELS.map((t, i) => ({ label: `${t.lo}–${t.hi}°`, hold: HOLDS[i] })),
  setLevel(i) { TARGET = LEVELS[i] ?? LEVELS[0]; },
  meter: { type: 'vbar', label: 'มุมต้นขา', unit: '°', min: -5, max: MAXV, sub: { label: 'ลงน้ำหนัก' } },
  signal: { rest: 0, sim: { tremor: 0.5 }, manual: { min: -5, max: MAXV, rate: 0.9 }, fromDevice: (f) => f.thighPitch, roles: ['thighR'], fromSegments: tilt('thighR') },
  kit: 'imu',
  // weight share needs force sensors: null (hidden) when a real IMU drives the game without them
  meterSub: (v, st, world) => (world ? world.share() : 0.5),
  backdrop: {
    sky: [0x7e86c8, 0xe4b0c4, 0xffd2ae],
    ground: 0xa5d08a,
    light: { hemi: 1.05, keyI: 1.4, dir: [-3, 5, 7] },
    layers: [
      { z: -24, y: 1.7, amp: 0.8, freq: 0.14, seed: 3, color: 0xcaa6c6, deco: [['wat', -7, 1.5], ['chedi', 7.5, 1.6], ['chedi', 9, 1.1]] },
      { z: -15, y: 0.9, amp: 0.45, freq: 0.24, seed: 5, color: 0xa88cbc, deco: [['palm', -5, 1.15], ['palm', -3.9, 0.95], ['palm', 5.6, 1.2], ['raintree', 3.2, 1.0]] },
      { z: -9, y: 0.4, amp: 0.22, freq: 0.4, seed: 8, color: 0x7f6fa6, fringe: true, deco: [['palm', -6.2, 1.0], ['tree', 4.8, 1.0], ['bamboo', -2.6, 0.85], ['palm', 6.8, 0.9]] },
    ],
    front: { color: 0x5a5288, leaves: [[-2.75, -0.35, 1.0], [2.8, -0.3, 1.05]] },
    motes: { color: 0xfff1d0 },
    clouds: [[-7, 5.0, -22, 1.5], [4, 5.8, -24, 1.9]],
  },
  camera: { target: [0, 1.4, 0], from: [0, 1.75, 10], w: 6.6, h: 4.2, portrait: { x: 0.25, w: 4.0 } },   // the sun peaks near y 3.3, 6 m back
  demoCycle: 6.6,
  cues: {
    ready: ['picto', 'นั่งให้มั่นคง'],
    home: ['picto', 'นั่งลงบนเก้าอี้ก่อน'],
    go: ['picto', 'ลุกขึ้นยืน'],
    again: ['picto', 'ยืดตัวให้ตรงอีกนิด'],
    hold: ['hold', 'ยืนตรง ค้างไว้'],
    return: ['picto', 'ค่อยๆ นั่งลง'],
    great: ['check', 'ตะวันส่องสว่างแล้ว'],
  },
  feedback: (rec) => (rec.lower >= 1.5 ? ['นั่งลงนุ่มนวลดีมาก', 'good'] : ['นั่งลงช้ากว่านี้อีกนิด', 'warm']),
  picto: { view: 'side', seat: 0.41, chairBack: true, pose: (s) => stsPose(84 * s), muscle: ['glutes', -1] },

  build({ scene, stage, burst, tweens, ripples, billboard, after, signals, runner }) {
    let share = 0.5;
    const loads = [];
    const track = new Track(scene, arcAt, { lo: TARGET.lo / MAXV, hi: TARGET.hi / MAXV, width: 0.05, rail: 0.016 });

    // the sun: warm disc, soft halo and a ring of rays that opens at the top
    const sun = group();
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.62, 64), basic(0xffd27a, { glow: 1.35, unique: true }));
    const inner = new THREE.Mesh(new THREE.CircleGeometry(0.5, 64), basic(0xffe9b0, { glow: 1.45, unique: true }));
    inner.position.z = 0.01;
    const glow = halo(0xffc26b, 2.6, 0.5);
    glow.position.z = -0.05;
    const rays = group();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.42), basic(0xffd27a, { glow: 1.3, opacity: 0.9, unique: true }));
      r.position.set(Math.cos(a) * 0.95, Math.sin(a) * 0.95, -0.02);
      r.rotation.z = a - Math.PI / 2;
      rays.add(r);
    }
    rays.scale.setScalar(0.01);
    sun.add(glow, rays, disc, inner);
    scene.add(sun);

    // a few birds that cross the sky after each success
    const birdShape = new THREE.Shape();
    birdShape.moveTo(-0.16, 0.05); birdShape.quadraticCurveTo(-0.07, 0.07, 0, -0.01); birdShape.quadraticCurveTo(0.07, 0.07, 0.16, 0.05); birdShape.quadraticCurveTo(0.07, 0.02, 0, -0.04); birdShape.quadraticCurveTo(-0.07, 0.02, -0.16, 0.05);
    const birdGeo = new THREE.ShapeGeometry(birdShape);
    const birdMat = basic(0x4b4766, { side: true });
    const birds = [];
    const flock = () => {
      for (let i = 0; i < 5; i++) {
        const b = new THREE.Mesh(birdGeo, birdMat);
        b.position.set(-6.5 - Math.abs(i - 2) * 0.45, 3.2 + rand(-0.2, 0.3) - Math.abs(i - 2) * 0.12, -4 + i * 0.1);
        b.userData = { v: rand(1.3, 1.6), ph: rand(0, 6) };
        scene.add(b);
        birds.push(b);
      }
    };

    let k = 0, rayK = 0, bias = 0.04;
    const tmp = new THREE.Color();
    return {
      update(dt, x, st) {
        const u = clamp(x / MAXV, 0, 1);
        k = damp(k, u, 5, dt);
        sun.position.copy(arcAt(k));
        rays.rotation.z += dt * 0.35;
        rayK = damp(rayK, st.hit ? 1 : 0, 4, dt);
        rays.scale.setScalar(0.01 + rayK);
        glow.scale.setScalar(1 + rayK * 0.35 + Math.sin(st.t * 2) * 0.03);
        track.update(dt, st.t, { pos: k, near: st.near, hit: st.hit, home: st.phase === 'return' || st.phase === 'ready' || st.phase === 'settle' });

        // dawn → day as the sun climbs
        const e = ease(clamp(k / 0.85));
        stage.sky.forEach((s, i) => s.value.copy(tmp.copy(DAWN.sky[i]).lerp(DAY.sky[i], e)));
        stage.layers.forEach((L, i) => { const d = DAWN.layers[i] ? i : DAWN.layers.length - 1; L.userData.top.value.copy(DAWN.layers[d]).lerp(DAY.layers[d], e); L.userData.haze.value.copy(stage.sky[2].value); });
        stage.front.material.color.copy(DAWN.front).lerp(DAY.front, e);
        stage.ground.material.color.copy(DAWN.ground).lerp(DAY.ground, e);
        stage.key.color.copy(DAWN.key).lerp(DAY.key, e);
        stage.key.intensity = lerp(1.0, 1.6, e);
        stage.hemi.intensity = lerp(0.85, 1.15, e);

        // left / right loading: measured by force sensors, simulated only in the demo modes. A real
        // thigh IMU alone measures no weight, so nothing is shown, scored or saved for it.
        const f = signals.frame();
        if (f && f.forceL != null && f.forceR != null) share = f.forceR / Math.max(1e-6, f.forceL + f.forceR);
        else if (runner.source === 'device') share = null;
        else share = damp(share ?? 0.5, 0.5 + bias + Math.sin(st.t * 1.3) * 0.015 * (1 - u), 3, dt);
        if (st.phase === 'hold' && share != null) loads.push(share);

        for (const b of birds) {
          b.position.x += dt * b.userData.v;
          b.scale.y = 0.7 + Math.abs(Math.sin(st.t * 7 + b.userData.ph)) * 0.6;
        }
        for (let i = birds.length - 1; i >= 0; i--) if (birds[i].position.x > 7.5) { scene.remove(birds[i]); birds.splice(i, 1); }
      },
      anchor: () => sun.position.clone(),
      onStart() { loads.length = 0; },
      onGo() { bias = (Math.random() - 0.5) * 0.14 + 0.03; },
      onSuccess() {
        flock();
        burst.emit(sun.position.clone().add(V(0, 0, 0.3)), 36, { speed: 1.8, up: 1.4 });
        ripples.emit(sun.position.clone().add(V(0, 0, 0.2)), { size: 2.0, dur: 1.4 });
      },
      onFinish() { flock(); after(0.9, flock); },
      share: () => share,
      loads,
    };
  },

  summary(s, session, world) {
    const loads = world?.loads || [];
    const tiles = [
      { k: 'รอบที่สมบูรณ์', v: s.complete, u: `/ ${session.o.reps}`, n: 'ยืนครบและนั่งลงช้า' },
      { k: 'ควบคุมช่วงลง', v: pc(s.lower), u: '%', n: `นั่งลงเฉลี่ย ${sec(s.lowerSec)} วิ` },
    ];
    let score = score3(s.complete / session.o.reps, s.lower);
    // weight share only when it was actually measured (force sensors) or simulated in a demo
    if (loads.length) {
      const avgShare = loads.reduce((a, b) => a + b, 0) / loads.length;
      const sym = 1 - Math.min(1, Math.abs(avgShare - 0.5) * 4);
      const L = Math.round((1 - avgShare) * 100);
      score = score3(s.complete / session.o.reps, s.lower, sym);
      tiles.push({ k: 'ลงน้ำหนัก ซ้าย : ขวา', v: `${L}:${100 - L}`, u: '', n: sym > 0.8 ? 'สมดุลดี' : 'ลงน้ำหนักข้างเดียวมากไป' });
    }
    return {
      score,
      tiles,
      chart: { label: 'มุมต้นขาสูงสุดแต่ละครั้ง', values: s.peaks, lo: TARGET.lo, hi: TARGET.hi, min: 0, max: 95, unit: '°' },
    };
  },
});

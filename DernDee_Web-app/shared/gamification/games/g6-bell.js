import * as THREE from 'three/webgpu';
import { C, V, group, rbox, cyl, ball, lathe, Track, basic, mat, halo, stringLights, clamp, damp, lerp } from '../core/kit.js';
import { BASE } from '../core/body.js';
import { oneD, band, pc, sec, score3 } from './common.js';
import { tilt } from '../sensor/channels.js';

// Knee flexors — standing hamstring curl holding a chair. A temple-fair strength tester
// (ตีระฆังวัดแรง): bending the knee slides the golden puck up the tower and the bulbs light
// up behind it; hold in the orange band and the bell rings.
// ด่าน 1–3: a deeper knee bend each level
const LEVELS = [band(65, 90), band(72, 94), band(80, 98)];
let TARGET = LEVELS[0];
const MAXV = 100;
const X = 0.2, Z = 0.35, Y0 = 0.42, H = 2.75, N_BULBS = 13;
const pose = (k) => ({ ...BASE, trunk: 6, neck: 4, kneeR: k, hipR: 3 + k * 0.05, ankleR: -12 * (k / 90), shL: 40, shR: 40, elL: 16, elR: 16 });

function boardTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 1024;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 1024, 0, 0);
  grd.addColorStop(0, '#5fc3a8'); grd.addColorStop(0.45, '#f6d36b'); grd.addColorStop(0.75, '#f4a53c'); grd.addColorStop(1, '#ec6f5f');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 1024);
  g.fillStyle = 'rgba(255,255,255,.55)';
  for (let i = 1; i < 10; i++) g.fillRect(14, 1024 - i * 102, 100, 6);
  g.fillStyle = 'rgba(255,255,255,.18)';
  g.fillRect(52, 0, 24, 1024);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export default oneD({
  id: 'bell',
  name: 'ตีระฆังวัดแรง',
  action: 'งอเข่า ยกส้นเท้าไปด้านหลัง',
  blurb: 'ยืนจับพนักเก้าอี้ งอเข่าไปด้านหลังเพื่อยกลูกตุ้ม ค้างจนระฆังดัง แล้ววางเท้าลง',
  howto: 'ยืนจับพนักเก้าอี้ แล้วงอเข่าขวาไปด้านหลัง ลูกตุ้มทองจะไต่ขึ้นเสา ค้างไว้ในแถบสีส้มจนระฆังดัง แล้วค่อยๆ วางเท้าลง',
  muscle: { th: 'กล้ามเนื้องอเข่า', en: 'Hamstrings · Knee Flexors' },
  region: 'knee',
  posture: 'ยืน · จับเก้าอี้',
  sensors: 'IMU ต้นขา–หน้าแข้ง',
  channels: ['kneeR'],
  collect: 'bell',
  cueIcon: 'picto',
  reps: 8,
  hold: 1,
  minLower: 1.4,
  start: [-3, 10],
  target: () => TARGET,
  levels: LEVELS.map((t) => ({ label: `${t.lo}–${t.hi}°` })),
  setLevel(i) { TARGET = LEVELS[i] ?? LEVELS[0]; },
  meter: { type: 'vbar', label: 'มุมงอเข่า', unit: '°', min: -5, max: MAXV },
  signal: { rest: 0, sim: { tremor: 0.6 }, manual: { min: -5, max: MAXV, rate: 1 }, fromDevice: (f) => f.kneeR, roles: ['shankR'], fromSegments: tilt('shankR') },
  kit: 'imu',
  backdrop: {
    sky: [0x0f1838, 0x28397a, 0x7460a6],
    ground: 0x34335f,
    light: { hemi: 0.75, sky: 0x8a90d8, ground: 0x2a2850, key: 0xffe2c0, keyI: 1.0, dir: [-4, 6, 7], rim: 0xa8b8ff, rimI: 0.7 },
    env: 0.5,
    sun: { x: -8, y: 6.6, z: -30, r: 0.8, color: 0xfff3d6, glow: 1.1, halo: 0.3 },
    stars: true,
    layers: [
      { z: -24, y: 1.1, amp: 0.45, freq: 0.16, seed: 5, color: 0x383c78, haze: 0x5a5294, deco: [['ferris', -5.6, 1.5], ['wat', 5.8, 1.4]] },
      { z: -15, y: 0.55, amp: 0.25, freq: 0.27, seed: 2, color: 0x2a2e66, haze: 0x4a4a88, deco: [['stall', -3.6, 1.1], ['stall', 3.9, 1.05], ['palm', 6.5, 1.0], ['palm', -6.4, 0.9]] },
      { z: -9, y: 0.22, amp: 0.1, freq: 0.45, seed: 8, color: 0x1f2252, haze: 0x3b3c78, fringe: true, deco: [['tree', -5.1, 1.0], ['banana', 4.9, 0.9]] },
    ],
    front: { color: 0x17183e, leaves: [[-2.75, -0.35, 1.0], [2.8, -0.3, 1.05]] },
    motes: { color: 0xffe08a, n: 16, glow: 1.8, blink: true, size: 0.022 },
  },
  camera: { target: [0, 1.85, 0], from: [0, 2.2, 10], w: 6.4, h: 4.4, portrait: { x: 0.25, w: 3.0 } },   // tall enough for the bell and crown (≈3.9)
  cues: {
    ready: ['picto', 'ยืนตรง จับเก้าอี้'],
    home: ['picto', 'วางเท้าลงก่อน'],
    go: ['picto', 'งอเข่าไปข้างหลัง'],
    again: ['picto', 'งออีกนิด'],
    hold: ['hold', 'ค้างไว้'],
    return: ['picto', 'ค่อยๆ วางเท้าลง'],
    great: ['check', 'ระฆังดังครบแล้ว'],
  },
  feedback: (rec) => (rec.lower >= 1.05 ? ['คุมขาได้ดีมาก', 'good'] : ['วางเท้าช้าลงอีกนิด', 'warm']),
  picto: { view: 'side', chairFront: true, pose: (s) => pose(77.5 * s), muscle: ['thighR', -1] },

  build({ scene, burst, ripples, billboard, sfx }) {
    stringLights(scene, V(-4.6, 3.75, -1.6), V(4.6, 3.85, -1.6), { sag: 0.7, n: 20 });
    stringLights(scene, V(-4.6, 3.2, -2.8), V(4.6, 3.3, -2.8), { sag: 0.5, n: 18, color: 0xffb0c0 });

    // the tower
    const tower = group();
    const base = rbox(1.25, 0.22, 0.8, 0.06, C.red, { rough: 0.4, env: 0.6 });
    base.position.y = 0.11;
    const trim = rbox(1.3, 0.05, 0.84, 0.02, C.gold, { metal: 0.6, rough: 0.3 });
    trim.position.y = 0.22;
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.48, H + 0.3, 0.1), [mat(0xf3ead8), mat(0xf3ead8), mat(0xf3ead8), mat(0xf3ead8), new THREE.MeshStandardMaterial({ map: boardTexture(), roughness: 0.6 }), mat(0xf3ead8)]);
    board.position.set(0, Y0 + H / 2, 0);
    board.castShadow = board.receiveShadow = true;
    tower.add(base, trim, board);
    const bulbsL = [], bulbsR = [];
    for (const sx of [-1, 1]) {
      const post = cyl(0.05, 0.06, H + 0.55, C.red, { rough: 0.4, env: 0.6 }, 16);
      post.position.set(sx * 0.36, (H + 0.55) / 2 + 0.2, 0);
      tower.add(post);
      for (let i = 0; i < N_BULBS; i++) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 10), basic(0x6a5a50, { unique: true }));
        b.position.set(sx * 0.36, Y0 + 0.05 + (i / (N_BULBS - 1)) * H, 0.07);
        tower.add(b);
        (sx < 0 ? bulbsL : bulbsR).push(b);
      }
    }
    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.05, 12, 40, Math.PI), mat(C.gold, { metal: 0.6, rough: 0.3 }));
    crown.position.y = Y0 + H + 0.32;
    tower.add(crown);
    const bellPiv = group();
    bellPiv.position.y = Y0 + H + 0.62;
    const bellMat = mat(C.gold, { metal: 0.65, rough: 0.25, emissive: 0xffc65a, ei: 0, unique: true });
    const bell = lathe([[0.001, 0.0], [0.08, 0.0], [0.13, -0.05], [0.16, -0.16], [0.2, -0.3], [0.27, -0.38], [0.24, -0.39]], C.gold, undefined, 40);
    bell.material = bellMat;
    bellPiv.add(bell);
    tower.add(bellPiv);
    const bellGlow = billboard(halo(0xffd98a, 1.1, 0));
    bellGlow.position.set(0, Y0 + H + 0.42, -0.05);
    tower.add(bellGlow);
    const mallet = group();
    const handle = cyl(0.035, 0.04, 1.1, C.woodDeep, undefined, 10);
    handle.position.y = 0.55;
    const head = rbox(0.42, 0.22, 0.22, 0.06, C.wood);
    head.position.y = 1.12;
    mallet.add(handle, head);
    mallet.position.set(0.95, 0, 0.25);
    mallet.rotation.z = 0.35;
    tower.add(mallet);
    tower.position.set(X, 0, Z);
    scene.add(tower);

    const puck = rbox(0.4, 0.17, 0.2, 0.07, C.gold, { metal: 0.6, rough: 0.22, emissive: 0xffc65a, ei: 0, unique: true });
    scene.add(puck);
    const track = new Track(scene, (u) => V(X - 0.72, Y0 + u * H, Z + 0.05), { lo: TARGET.lo / MAXV, hi: TARGET.hi / MAXV });

    let k = 0, swing = 0, swingV = 0, flash = 0, wasHit = false;
    return {
      update(dt, x, st) {
        const u = clamp(x / MAXV, 0, 1);
        k = damp(k, u, 10, dt);
        puck.position.set(X, Y0 + k * H, Z + 0.12);
        puck.material.emissiveIntensity = damp(puck.material.emissiveIntensity, st.hit ? 0.6 : 0, 8, dt);
        track.update(dt, st.t, { pos: k, near: st.near, hit: st.hit, home: st.phase === 'return' || st.phase === 'ready' || st.phase === 'settle' });
        flash = Math.max(0, flash - dt);
        const lit = (i) => i / (N_BULBS - 1) <= k + 0.02 || (flash > 0 && Math.floor(flash * 10) % 2 === 0);
        [...bulbsL, ...bulbsR].forEach((b, j) => {
          const i = j % N_BULBS;
          b.material.color.setHex(lit(i) ? 0xffd98a : 0x6a5a50).multiplyScalar(lit(i) ? 2.2 : 1);
        });
        if (st.hit && !wasHit) { swingV += 3; if (st.phase === 'demo') sfx.ding(); }
        wasHit = st.hit;
        swingV += (-22 * swing - 1.6 * swingV) * dt;
        swing += swingV * dt;
        bellPiv.rotation.z = swing * 0.3;
        bellMat.emissiveIntensity = damp(bellMat.emissiveIntensity, st.hit ? 0.5 + Math.abs(swing) : 0, 6, dt);
        bellGlow.material.opacity = damp(bellGlow.material.opacity, st.hit ? 0.5 : 0, 6, dt);
      },
      anchor: () => V(X, Y0 + H + 0.45, Z),
      onHold() { sfx.ding(); swingV += 2; },
      onSuccess() {
        flash = 1.2;
        swingV += 5;
        const at = V(X, Y0 + H + 0.45, Z);
        burst.emit(at, 36, { speed: 2, up: 2 });
        ripples.emit(at.clone().add(V(0, 0, 0.2)), { size: 1.2 });
      },
      onFinish() { flash = 2.5; swingV += 6; },
    };
  },

  summary(s, session) {
    return {
      score: score3(Math.min(1, s.peak / 77), s.lower, s.success / session.o.reps),
      tiles: [
        { k: 'มุมเข่าเฉลี่ย', v: Math.round(s.peak), u: '°', n: `เป้าหมาย ${TARGET.lo}–${TARGET.hi}°` },
        { k: 'ควบคุมขากลับ', v: pc(s.lower), u: '%', n: `วางเท้าลงเฉลี่ย ${sec(s.lowerSec)} วิ` },
        { k: 'ระฆังที่ดัง', v: s.success, u: `/ ${session.o.reps}`, n: 'ถึงแถบเป้าและค้างครบ' },
      ],
      chart: { label: 'มุมงอเข่าสูงสุดแต่ละครั้ง', values: s.peaks, lo: TARGET.lo, hi: TARGET.hi, min: 0, max: 100, unit: '°' },
    };
  },
});

import * as THREE from 'three/webgpu';
import { C, V, group, cyl, ball, torus, lathe, flower, Track, basic, mat, halo, clamp, damp, lerp, ease, easeOutBack, rad } from '../core/kit.js';
import { SEATED } from '../core/body.js';
import { oneD, band, pc, sec, score3 } from './common.js';
import { tilt } from '../sensor/channels.js';

// Rectus abdominis — seated forward lean. Leaning tips the big watering can; the dotted
// arc is the path of the spout and the glowing band is where water pours. Hold there
// until the flower opens; each bloom is planted in the garden bed behind.
// ด่าน 1–3: the band moves toward a fuller forward lean
const LEVELS = [band(25, 40), band(30, 43), band(35, 46)];
let TARGET = LEVELS[0];
const GAIN = 1.9, TILT_MAX = 90;                   // can tilt = trunk angle × GAIN
const PIVOT = V(-0.85, 1.95, 0.4), CAN_S = 2.0;
const TYPES = ['marigold', 'hibiscus', 'jasmine', 'sunflower', 'orchid', 'frangipani', 'bougain', 'lotus'];

function wateringCan() {
  const g = group();
  const enamel = { rough: 0.28, metal: 0.05, env: 0.8 };
  const body = lathe([[0.001, -0.35], [0.19, -0.35], [0.2, -0.33], [0.2, -0.08], [0.17, -0.02], [0.08, 0.02], [0.001, 0.02]], 0x2fa596, enamel, 48);
  const band1 = torus(0.2, 0.012, C.gold, { metal: 0.6, rough: 0.25 });
  band1.rotation.x = Math.PI / 2;
  band1.position.y = -0.3;
  const band2 = band1.clone();
  band2.position.y = -0.12;
  const handle = torus(0.13, 0.024, 0x23877a, enamel, Math.PI * 1.1);
  handle.position.set(-0.04, 0.0, 0);
  handle.rotation.z = 0.15;
  const a = 0.95, dir = new THREE.Vector2(Math.sin(a), Math.cos(a));
  const spout = cyl(0.02, 0.04, 0.5, 0x2fa596, enamel, 18);
  spout.rotation.z = -a;
  spout.position.set(0.17 + dir.x * 0.23, -0.3 + dir.y * 0.23, 0);
  const rose = cyl(0.075, 0.03, 0.06, C.gold, { metal: 0.6, rough: 0.25 }, 24);
  rose.rotation.z = -a;
  rose.position.set(0.17 + dir.x * 0.5, -0.3 + dir.y * 0.5, 0);
  const tip = group();
  tip.position.set(0.17 + dir.x * 0.55, -0.3 + dir.y * 0.55, 0);
  g.add(body, band1, band2, handle, spout, rose, tip);
  g.userData = { tip, spoutDeg: 90 - THREE.MathUtils.radToDeg(a), glow: body.material };
  return g;
}

function bigPot() {
  const g = group();
  const pot = lathe([[0.001, 0], [0.28, 0], [0.33, 0.06], [0.42, 0.5], [0.47, 0.56], [0.47, 0.64], [0.42, 0.64], [0.4, 0.58], [0.001, 0.58]], 0xd9825a, { rough: 0.75 }, 48);
  const bandRing = torus(0.405, 0.018, 0xf3e3c8, { rough: 0.7 });
  bandRing.rotation.x = Math.PI / 2;
  bandRing.position.y = 0.36;
  const soil = cyl(0.4, 0.4, 0.02, 0x5e4635, undefined, 40);
  soil.position.y = 0.59;
  g.add(pot, bandRing, soil);
  return g;
}

function plant(type) {
  const g = group();
  const stem = cyl(0.016, 0.022, 0.62, 0x3f9b63, undefined, 10);
  stem.position.y = 0.31;
  g.add(stem);
  [[0.1, 0.18, 0.6], [-0.1, 0.3, -0.6], [0.09, 0.42, 0.5]].forEach(([x, y, r]) => {
    const l = ball(0.085, 0x5fb36f, undefined, 14);
    l.scale.set(1.8, 0.32, 0.8);
    l.position.set(x, y, 0);
    l.rotation.z = r;
    g.add(l);
  });
  const f = flower(type);
  f.position.y = 0.64;
  f.scale.setScalar(1.7);
  g.add(f);
  g.userData.flower = f;
  return g;
}

export default oneD({
  id: 'watering',
  name: 'รดน้ำต้นไม้',
  action: 'โน้มตัวไปข้างหน้า',
  blurb: 'นั่งโน้มตัวเอียงบัวรดน้ำ ค้างในช่วงเป้าหมายจนดอกไม้บาน แล้วค่อยๆ กลับนั่งตรง',
  howto: 'นั่งหลังตรง แล้วโน้มตัวไปข้างหน้า บัวรดน้ำจะเอียงตาม ค้างไว้ในแถบสีส้มจนดอกไม้บาน แล้วกลับนั่งตรงช้าๆ',
  muscle: { th: 'กล้ามเนื้อหน้าท้อง', en: 'Rectus Abdominis' },
  region: 'trunk',
  posture: 'นั่ง',
  sensors: 'IMU ลำตัว–เชิงกราน · CoP เบาะ',
  channels: ['trunkPitch'],
  collect: 'flower',
  cueIcon: 'picto',
  reps: 8,
  hold: 2,
  minLower: 1.4,
  start: [-6, 7],
  target: () => TARGET,
  levels: LEVELS.map((t) => ({ label: `${t.lo}–${t.hi}°` })),
  setLevel(i) { TARGET = LEVELS[i] ?? LEVELS[0]; },
  meter: { type: 'vbar', label: 'มุมโน้มตัว', unit: '°', min: -5, max: 50 },
  signal: { rest: 0, sim: { tremor: 0.45 }, manual: { min: -5, max: 50, rate: 1 }, fromDevice: (f) => f.trunkPitch, roles: ['trunk'], fromSegments: tilt('trunk') },
  kit: 'imu',
  backdrop: {
    sky: [0x86c5e3, 0xcde7ed, 0xf6efdc],
    ground: 0xa8d08c,
    light: { hemi: 1.1, keyI: 1.55, dir: [-4, 6, 6] },
    sun: { x: -11, y: 6.5, z: -30, r: 1.4, color: 0xfff2cf, glow: 1.05 },
    layers: [
      { z: -24, y: 2.4, amp: 1.1, freq: 0.12, seed: 1, color: 0xcbe2d9 },
      { z: -16, y: 1.3, amp: 0.6, freq: 0.2, seed: 4, color: 0xadd4c0, deco: [['chedi', -8.5, 1.6], ['raintree', -4.2, 1.2], ['palm', 6.5, 1.2], ['palm', 7.7, 1.0], ['tree', 3.4, 1.1]] },
      { z: -9, y: 0.6, amp: 0.35, freq: 0.33, seed: 2, color: 0x8cc4a1, deco: [['tree', -5.6, 1.1], ['raintree', 4.6, 1.15], ['bamboo', -3.2, 0.9], ['palm', 6.9, 0.95]] },
      { z: -4.5, y: 0.16, amp: 0.08, freq: 0.6, seed: 7, color: 0x7db88f, fringe: true, mistAmt: 0.35, deco: [['bush', -4.2, 0.9], ['banana', 4.4, 0.9], ['bush', 3.3, 0.7]] },
    ],
    motes: { color: 0xfff6d8 },
    clouds: [[-6, 5.2, -22, 1.6], [3, 6.2, -24, 2.1], [9, 4.6, -20, 1.3]],
    front: { color: 0x5d9a72, leaves: [[-2.75, -0.35, 1.0], [2.8, -0.3, 1.05]] },
  },
  camera: { target: [0, 1.2, 0], from: [0, 1.7, 10], w: 6.4, h: 3.7, portrait: { x: -0.55, w: 3.4 } },
  cues: {
    ready: ['picto', 'นั่งหลังตรง'],
    home: ['picto', 'นั่งตัวตรงก่อนนะ'],
    go: ['picto', 'โน้มตัวไปข้างหน้า'],
    again: ['picto', 'โน้มอีกนิด'],
    hold: ['hold', 'ค้างไว้ รดน้ำ'],
    return: ['picto', 'กลับนั่งตรงช้าๆ'],
    great: ['check', 'ดอกไม้บานครบแล้ว'],
  },
  picto: { view: 'side', seat: 0.41, pose: (s) => ({ ...SEATED, trunk: 32.5 * s, neck: 12 * s, shL: 55, shR: 55, elL: 30, elR: 30 }), muscle: ['trunk', 1] },

  build({ scene, burst, tweens, ripples, sfx, runner }) {
    const can = wateringCan();
    can.scale.setScalar(CAN_S);
    can.position.copy(PIVOT);
    scene.add(can);
    const tipL = can.userData.tip.position.clone().multiplyScalar(CAN_S);
    const R = tipL.length(), phi0 = Math.atan2(tipL.y, tipL.x);
    const tipAt = (deg) => V(PIVOT.x + Math.cos(phi0 - rad(deg)) * R, PIVOT.y + Math.sin(phi0 - rad(deg)) * R, PIVOT.z);
    const RT = 0.78;   // compact dial around the pivot, clear of the pot
    const track = new Track(scene, (u) => V(PIVOT.x + Math.cos(phi0 - rad(u * TILT_MAX)) * RT, PIVOT.y + Math.sin(phi0 - rad(u * TILT_MAX)) * RT, PIVOT.z + 0.48), { lo: (TARGET.lo * GAIN) / TILT_MAX, hi: (TARGET.hi * GAIN) / TILT_MAX });

    // the pot sits right where the water lands at the target lean
    const aim = tipAt(TARGET.to * GAIN);
    const POT = V(aim.x + 0.32, 0, PIVOT.z);
    const pot = bigPot();
    pot.position.copy(POT);
    scene.add(pot);
    let current = null, grow = 0, open = 0, done = 0;
    const newPlant = (instant) => {
      const p = plant(TYPES[done % TYPES.length]);
      p.position.set(POT.x, 0.6, POT.z);
      p.scale.setScalar(instant ? 0.35 : 0.01);
      if (!instant) tweens.add(0.6, (u) => p.scale.setScalar(Math.max(0.01, easeOutBack(u) * 0.35)));
      scene.add(p);
      current = p;
      grow = 0; open = 0;
    };
    newPlant(true);

    // finished blooms line the garden bed at the back
    const bedX = (i) => -2.9 + i * 0.83;
    const bed = [];

    const drops = [];
    const dropMat = basic(0x9fe3ee, { glow: 1.15, opacity: 0.9 });
    const dropGeo = new THREE.SphereGeometry(0.03, 8, 6);
    for (let i = 0; i < 80; i++) { const m = new THREE.Mesh(dropGeo, dropMat); m.visible = false; scene.add(m); drops.push({ m, v: V() }); }
    let di = 0, acc = 0, splashT = 0, tilt = 0, demoHold = 0;
    const tipW = V();
    const glowHalo = halo(0xffd27a, 0.45, 0);
    scene.add(glowHalo);

    return {
      update(dt, v, st) {
        tilt = damp(tilt, clamp(v * GAIN, -8, TILT_MAX), 12, dt);
        can.rotation.z = -rad(tilt);
        track.update(dt, st.t, { pos: tilt / TILT_MAX, near: st.near, hit: st.hit, home: st.phase === 'return' || st.phase === 'ready' || st.phase === 'settle' });
        const g = can.userData.glow;
        g.emissive.setHex(0xffc66b);
        g.emissiveIntensity = damp(g.emissiveIntensity, st.hit ? 0.35 : 0, 6, dt);

        // water pours once the spout dips below level
        const pour = clamp((tilt - can.userData.spoutDeg + 6) / 16);
        can.updateMatrixWorld(true);
        can.userData.tip.getWorldPosition(tipW);
        glowHalo.position.copy(tipW);
        glowHalo.material.opacity = st.hit ? 0.35 : 0;
        const ang = rad(can.userData.spoutDeg - tilt);
        acc += dt * 70 * pour;
        while (acc > 1) {
          acc -= 1;
          const d = drops[di++ % drops.length];
          d.m.position.copy(tipW).add(V((Math.random() - 0.5) * 0.06, 0, (Math.random() - 0.5) * 0.08));
          d.v.set(Math.cos(ang), Math.sin(ang), 0).multiplyScalar(0.6 + Math.random() * 0.3);
          d.m.visible = true;
        }
        const soilY = 0.62;
        for (const d of drops) {
          if (!d.m.visible) continue;
          d.v.y -= 9 * dt;
          d.m.position.addScaledVector(d.v, dt);
          if (d.m.position.y < soilY) d.m.visible = false;
        }
        splashT -= dt;
        if (pour > 0.6 && splashT < 0) { ripples.emit(V(POT.x - 0.08, soilY + 0.01, POT.z), { flat: true, size: 0.5, dur: 0.7 }); splashT = 0.32; }

        if (st.phase === 'demo') {
          demoHold = pour > 0.6 ? demoHold + dt : Math.max(0, demoHold - dt * 0.6);
          grow = damp(grow, Math.min(1, demoHold * 0.6), 4, dt);
          open = damp(open, clamp((demoHold - 1) / 1.2), 4, dt);
        } else {
          if (st.phase === 'hold') { grow = Math.max(grow, Math.min(1, 0.25 + st.holdK)); open = Math.max(open, ease(st.holdK)); }
          else if (pour > 0.5) grow = Math.max(grow, 0.2);
        }
        if (current) {
          current.scale.setScalar(damp(current.scale.x, 0.35 + grow * 0.65, 6, dt));
          current.userData.flower.userData.open(open);
          current.rotation.z = Math.sin(st.t * 1.2) * 0.03;
        }
        bed.forEach((b, i) => { b.rotation.z = Math.sin(st.t * 1.1 + i) * 0.04; });
      },
      anchor: () => V(POT.x, 1.75, POT.z),
      onSuccess() {
        open = 1; grow = 1;
        const at = current.userData.flower.getWorldPosition(V());
        tweens.add(0.5, (u) => current.userData.flower.scale.setScalar(1.7 * (1 + Math.sin(u * Math.PI) * 0.3)));
        burst.emit(at, 34, { speed: 1.8, up: 2.2 });
        ripples.emit(at, { size: 0.8 });
      },
      onReturned() {
        // the bloom moves to the garden bed and a new sprout appears
        const p = current, i = done++;
        const from = p.position.clone(), to = V(bedX(i), 0, -1.6);
        tweens.add(1.1, (u) => {
          p.position.lerpVectors(from, to, ease(u));
          p.position.y = lerp(from.y, 0, u) + Math.sin(u * Math.PI) * 0.9;
          p.scale.setScalar(lerp(1, 0.75, u));
        }, { done: () => { bed.push(p); if (done < (runner.session?.o.reps ?? 8)) newPlant(false); } });
        sfx.water();
      },
      onFinish() { bed.forEach((b, i) => tweens.add(0.5, (u) => b.scale.setScalar(0.75 * (1 + Math.sin(u * Math.PI) * 0.35)), { delay: i * 0.12 })); },
      reset() { bed.forEach((b) => scene.remove(b)); bed.length = 0; done = 0; if (current) scene.remove(current); newPlant(true); },
    };
  },

  summary(s) {
    return {
      score: score3(s.accuracy, Math.min(1, s.hold / 2), s.returnAcc),
      tiles: [
        { k: 'ความแม่นยำ', v: pc(s.accuracy), u: '%', n: `อยู่ในช่วง ${TARGET.lo}–${TARGET.hi}°` },
        { k: 'เวลาค้างเฉลี่ย', v: sec(s.hold), u: 'วิ', n: 'เป้าหมาย 2 วินาที' },
        { k: 'กลับจุดเริ่ม', v: pc(s.returnAcc), u: '%', n: `ใช้เวลากลับ ${sec(s.lowerSec)} วิ` },
      ],
      chart: { label: 'มุมโน้มสูงสุดแต่ละครั้ง', values: s.peaks, lo: TARGET.lo, hi: TARGET.hi, min: 0, max: 50, unit: '°' },
    };
  },
});

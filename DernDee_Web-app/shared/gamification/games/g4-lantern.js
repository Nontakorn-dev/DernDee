import * as THREE from 'three/webgpu';
import { C, V, group, cyl, rbox, ball, torus, paperLantern, Track, stringLights, clamp, damp, lerp, ease, easeOutBack } from '../core/kit.js';
import { SEATED } from '../core/body.js';
import { oneD, band, pc, sec, score3 } from './common.js';
import { tilt } from '../sensor/channels.js';

// Knee extensors — seated long-arc quad. Straightening the knee pushes a bamboo lantern
// pole (ไม้ค้ำโคม) up through the rings of its post, carrying the paper lantern on its hook;
// the lantern glows brighter as it rises. Hold it in the band and it slips off the hook
// and floats into the night sky, where the lanterns gather as the set goes on.
// Signal: knee extension from the seated 90° position (0 = foot down, 90 = knee straight).
// ด่าน 1–3: the band moves toward a fully straight knee
const LEVELS = [band(60, 80), band(66, 84), band(72, 88)];
let TARGET = LEVELS[0];
const MAXV = 90;
const LX = 0.42, PX = LX - 0.44, Z = 0.4, LOW = 0.95, RISE = 2.25, HANG = 0.5, POLE_L = 3.4;
const COLORS = [0xf26b4f, 0xf4a53c, 0xec6f8f, 0xf26b4f, 0xf6c04a, 0xe2665a, 0xf4a53c, 0xec6f8f];
const SKY_SLOTS = Array.from({ length: 8 }, (_, i) => V(-3.4 + i * 0.97, 3.25 + Math.sin(i * 2.1) * 0.35, -2.6));

export default oneD({
  id: 'lantern',
  name: 'ชักโคมขึ้นฟ้า',
  action: 'เหยียดเข่าให้ตรง',
  blurb: 'นั่งเหยียดเข่ายกโคมขึ้น ค้างในช่วงเป้าหมายจนโคมลอย แล้วค่อยๆ วางเท้าลง',
  howto: 'นั่งหลังตรง แล้วเหยียดเข่าขึ้นช้าๆ ไม้ไผ่จะค่อยๆ ดันโคมขึ้นไป ค้างไว้ในแถบสีส้มจนโคมหลุดลอยขึ้นฟ้า แล้วค่อยๆ วางเท้าลง',
  muscle: { th: 'กล้ามเนื้อเหยียดเข่า', en: 'Quadriceps · Knee Extensors' },
  region: 'knee',
  posture: 'นั่ง',
  sensors: 'IMU ต้นขา–หน้าแข้ง',
  channels: ['kneeR'],
  collect: 'lantern',
  cueIcon: 'picto',
  reps: 8,
  hold: 1.5,
  minLower: 1.6,
  start: [-3, 8],
  target: () => TARGET,
  levels: LEVELS.map((t) => ({ label: `${t.lo}–${t.hi}°` })),
  setLevel(i) { TARGET = LEVELS[i] ?? LEVELS[0]; },
  meter: { type: 'vbar', label: 'มุมเหยียดเข่า', unit: '°', min: -5, max: MAXV },
  signal: { rest: 0, sim: { tremor: 0.6 }, manual: { min: -5, max: MAXV, rate: 1 }, fromDevice: (f) => 90 - f.kneeR, roles: ['shankR'], fromSegments: tilt('shankR') },
  kit: 'imu',
  backdrop: {
    sky: [0x1b2350, 0x4b3f80, 0xf09c7c],
    ground: 0x3a3766,
    light: { hemi: 0.75, sky: 0x8a80c8, ground: 0x2a2850, key: 0xffd2a8, keyI: 0.95, dir: [-4, 5, 6], rim: 0x9fb4ff, rimI: 0.6 },
    env: 0.45,
    sun: { x: 7.5, y: 6.2, z: -30, r: 0.9, color: 0xfff3d6, glow: 1.15, halo: 0.3 },
    stars: true,
    layers: [
      { z: -24, y: 1.3, amp: 0.6, freq: 0.15, seed: 2, color: 0x5d4f8e, deco: [['wat', -6.5, 1.6], ['chedi', 6, 1.5], ['chedi', 7.6, 1.0]] },
      { z: -15, y: 0.7, amp: 0.35, freq: 0.25, seed: 6, color: 0x433a7c, haze: 0x6a5a9a, deco: [['palm', -4.6, 1.1], ['palm', -3.5, 0.9], ['palm', 4.3, 1.2], ['raintree', 2.4, 1.0]] },
      { z: -9, y: 0.3, amp: 0.15, freq: 0.42, seed: 9, color: 0x2e2a66, haze: 0x4a3f7a, fringe: true, deco: [['stilt', -5.6, 1.0], ['stilt', 5.5, 0.95], ['banana', 3.8, 0.9], ['palm', 6.7, 1.0]] },
    ],
    front: { color: 0x1f1c4a, leaves: [[-2.75, -0.35, 1.0], [2.8, -0.3, 1.05]] },
    motes: { color: 0xffe08a, n: 18, glow: 1.8, blink: true, size: 0.022 },
  },
  camera: { target: [0, 1.55, 0], from: [0, 1.85, 10], w: 6.4, h: 4.3, portrait: { x: 0.1, w: 3.0 } },
  cues: {
    ready: ['picto', 'วางเท้าราบกับพื้น'],
    home: ['picto', 'วางเท้าลงก่อน'],
    go: ['picto', 'เหยียดเข่าขึ้น'],
    again: ['picto', 'เหยียดอีกนิด'],
    hold: ['hold', 'ค้างไว้'],
    return: ['picto', 'ค่อยๆ วางเท้าลง'],
    great: ['check', 'โคมลอยเต็มฟ้าแล้ว'],
  },
  picto: { view: 'side', seat: 0.41, chairBack: true, pose: (s) => ({ ...SEATED, kneeR: 90 - 70 * s, ankleR: 6 * s, shL: 18, shR: 18, elL: 62, elR: 62 }), muscle: ['thighR', 1] },

  build({ scene, burst, tweens, ripples, billboard }) {
    // the post: a stone foot, a wooden upright and two rings the pole slides through
    const post = group();
    const foot = rbox(0.62, 0.14, 0.5, 0.05, 0x8a8f9a, { rough: 0.9 });
    foot.position.set(PX - 0.12, 0.07, 0);
    const upright = rbox(0.17, 1.55, 0.17, 0.04, C.woodDeep);
    upright.position.set(PX - 0.22, 0.85, 0);
    post.add(foot, upright);
    for (const y of [0.55, 1.4]) {
      const bracket = rbox(0.2, 0.06, 0.09, 0.02, C.woodDeep);
      bracket.position.set(PX - 0.11, y, 0);
      const ring = torus(0.07, 0.018, C.gold, { metal: 0.55, rough: 0.3 });
      ring.rotation.x = Math.PI / 2;
      ring.position.set(PX, y, 0);
      post.add(bracket, ring);
    }
    post.position.z = Z;
    scene.add(post);

    // the sliding bamboo pole with a hook at its tip
    const pole = group();
    const shaft = cyl(0.042, 0.048, POLE_L, C.bamboo, { rough: 0.45 }, 16);
    shaft.position.y = -POLE_L / 2;
    pole.add(shaft);
    for (let y = -0.3; y > -POLE_L; y -= 0.42) { const n = cyl(0.052, 0.052, 0.03, 0xb89c58, undefined, 16); n.position.y = y; pole.add(n); }
    const hook = torus(0.22, 0.017, 0x6b4a2e, { rough: 0.6 }, Math.PI * 1.08);
    hook.position.set(0.22, 0, 0);
    hook.rotation.z = -0.05;
    const tipCap = ball(0.05, C.gold, { metal: 0.6, rough: 0.3 }, 14);
    tipCap.position.y = 0.02;
    pole.add(hook, tipCap);
    const string = cyl(0.006, 0.006, HANG - 0.36, 0xd8c08a, undefined, 6);
    string.position.set(LX - PX, -(HANG - 0.36) / 2 - 0.02, 0);
    pole.add(string);
    scene.add(pole);
    stringLights(scene, V(-4.4, 3.55, -1.4), V(4.4, 3.7, -1.4), { sag: 0.6, n: 18 });

    const at = (u) => V(LX, LOW + u * RISE, Z);
    const track = new Track(scene, (u) => V(LX + 0.62, LOW + u * RISE, Z), { lo: TARGET.lo / MAXV, hi: TARGET.hi / MAXV });

    let lamp = null, made = 0, k = 0;
    const sky = [];
    const newLamp = (instant) => {
      const l = paperLantern(COLORS[made % COLORS.length], 0.34);
      billboard(l.userData.halo);
      l.position.copy(at(0));
      l.scale.setScalar(instant ? 1 : 0.01);
      if (!instant) tweens.add(0.6, (u) => l.scale.setScalar(Math.max(0.01, easeOutBack(u))));
      scene.add(l);
      lamp = l;
      made++;
    };
    newLamp(true);

    return {
      update(dt, e, st) {
        const u = clamp(e / MAXV, 0, 1);
        k = damp(k, u, 9, dt);
        pole.position.set(PX, at(k).y + HANG + 0.05, Z);
        pole.rotation.z = Math.sin(st.t * 1.3) * 0.004;
        string.visible = !!lamp;
        if (lamp) {
          lamp.position.copy(at(k));
          lamp.rotation.z = Math.sin(st.t * 1.6) * 0.04;
          lamp.userData.glow.emissiveIntensity = 0.35 + k * 1.3 + (st.hit ? 0.5 : 0);
          lamp.userData.halo.material.opacity = 0.12 + k * 0.4 + (st.hit ? 0.2 : 0);
        }
        track.update(dt, st.t, { pos: k, near: st.near, hit: st.hit, home: st.phase === 'return' || st.phase === 'ready' || st.phase === 'settle' });
        sky.forEach((l, i) => {
          l.position.y = l.userData.y + Math.sin(st.t * 0.8 + i) * 0.05;
          l.userData.glow.emissiveIntensity = 1.3 + Math.sin(st.t * 3 + i * 1.7) * 0.25;
        });
      },
      anchor: () => (lamp ? lamp.position.clone() : at(0.8)),
      onSuccess() {
        // the lantern floats free into its place in the sky
        const l = lamp, from = l.position.clone(), to = SKY_SLOTS[sky.length % SKY_SLOTS.length].clone();
        lamp = null;
        burst.emit(from, 30, { speed: 1.6, up: 1.8 });
        ripples.emit(from, { size: 1.0 });
        l.userData.y = to.y;
        tweens.add(2.2, (u) => {
          const e = ease(u);
          l.position.set(lerp(from.x, to.x, e) + Math.sin(u * 6) * 0.1, lerp(from.y, to.y, e), lerp(from.z, to.z, e));
          l.scale.setScalar(lerp(1, 0.6, e));
          l.userData.glow.emissiveIntensity = 1.6;
          l.userData.halo.material.opacity = 0.55;
        }, { done: () => sky.push(l) });
      },
      onReturned() { newLamp(false); },
      onFinish() { sky.forEach((l, i) => tweens.add(0.7, (u) => l.scale.setScalar(0.6 * (1 + Math.sin(u * Math.PI) * 0.4)), { delay: i * 0.1 })); },
      reset() { sky.forEach((l) => scene.remove(l)); sky.length = 0; if (lamp) scene.remove(lamp); made = 0; newLamp(true); },
    };
  },

  summary(s, session) {
    return {
      score: score3(s.complete / session.o.reps, s.lower, Math.min(1, s.peak / 70)),
      tiles: [
        { k: 'รอบที่สมบูรณ์', v: s.complete, u: `/ ${session.o.reps}`, n: 'ถึงเป้าและลดขาลงช้า' },
        { k: 'ควบคุมช่วงลง', v: pc(s.lower), u: '%', n: `วางเท้าลงเฉลี่ย ${sec(s.lowerSec)} วิ` },
        { k: 'เหยียดเข่าเฉลี่ย', v: Math.round(s.peak), u: '°', n: `เป้าหมาย ${TARGET.lo}–${TARGET.hi}°` },
      ],
      chart: { label: 'มุมเหยียดเข่าสูงสุดแต่ละครั้ง', values: s.peaks, lo: TARGET.lo, hi: TARGET.hi, min: 0, max: 90, unit: '°' },
    };
  },
});

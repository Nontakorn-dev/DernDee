import * as THREE from 'three/webgpu';
import { C, V, group, rbox, cyl, ball, lathe, Track, mat, basic, bunting, damp, clamp, easeOutBack, rad } from '../core/kit.js';
import { oneD, band, sec, score3 } from './common.js';

// Hip abductors — standing lateral weight shift on split force plates (mirror view: the
// patient's right is screen right). Shifting weight tips a big market scale; the needle
// runs along the dotted arc to the orange band, hold and a fruit drops into that pan.
// Signal: share of body weight on the right foot (0..1).
// ด่าน 1–3: more of the body weight over one leg each level
const SHARES = [[0.66, 0.8], [0.7, 0.84], [0.74, 0.88]];
let RIGHT, LEFT;
const setShare = ([lo, hi]) => { RIGHT = band(lo, hi); LEFT = band(1 - hi, 1 - lo); };
setShare(SHARES[0]);
const tgtOf = (rep) => ({ ...(rep % 2 ? LEFT : RIGHT), side: rep % 2 ? 'L' : 'R' });
const BEAM_MAX = 30, PIVOT = V(0, 2.05, 0.3), ARM = 1.45, NEEDLE = 1.0;
const FRUITS = [[0xf08a2c, 0.11], [0xf8c24b, 0.1], [0x7a3f8a, 0.095], [0xd8443a, 0.09], [0x9fd06a, 0.1]];

function fruit(i) {
  const [c, r] = FRUITS[i % FRUITS.length];
  const f = ball(r, c, { rough: 0.45, env: 0.6 }, 24);
  const leaf = ball(r * 0.45, C.leafDeep, undefined, 10);
  leaf.scale.set(1.8, 0.35, 0.8);
  leaf.position.set(r * 0.3, r, 0);
  f.add(leaf);
  return f;
}

export default oneD({
  id: 'scale',
  name: 'ตาชั่งผลไม้',
  action: 'ถ่ายน้ำหนักซ้าย–ขวา',
  blurb: 'ยืนถ่ายน้ำหนักซ้าย–ขวาตามเป้าหมาย ค้างให้ผลไม้หล่นลงจาน แล้วกลับมายืนตรงกลาง',
  howto: 'ยืนบนแผ่นวัดแรงสองข้าง แล้วถ่ายน้ำหนักไปข้างที่บอก ตาชั่งจะเอียงตาม ค้างไว้ในแถบสีส้มจนผลไม้หล่นลงจาน แล้วกลับมายืนตรงกลาง',
  muscle: { th: 'กล้ามเนื้อกางสะโพก', en: 'Gluteus Medius · Hip Abductors' },
  region: 'hip',
  posture: 'ยืน',
  sensors: 'แผ่นวัดแรงแยกรายเท้า',
  channels: ['forceL', 'forceR'],
  collect: 'orange',
  cueIcon: 'picto',
  reps: 8,
  hold: 2,
  minLower: 0.8,
  start: [0.44, 0.56],
  target: tgtOf,
  levels: SHARES.map(([lo, hi]) => ({ label: `${Math.round(lo * 100)}–${Math.round(hi * 100)}%` })),
  setLevel(i) { setShare(SHARES[i] ?? SHARES[0]); },
  amount: (v, t) => (t.side === 'R' ? v : 1 - v),
  near: (v, t) => (t ? clamp((t.side === 'R' ? v - 0.5 : 0.5 - v) / 0.16) : 0),
  meter: { type: 'split', label: 'น้ำหนัก (%)', min: 0, max: 1 },
  signal: { rest: 0.5, sim: { tremor: 0.004, error: 0.3 }, manual: { min: 0.05, max: 0.95, rate: 0.8, horizontal: true }, fromDevice: (f) => (f.forceL != null && f.forceR != null ? f.forceR / Math.max(1e-6, f.forceL + f.forceR) : null), roles: [] },
  kit: 'plate',
  manualHint: 'ลากซ้าย–ขวาบนฉาก หรือกดปุ่มลูกศร ← →',
  backdrop: {
    sky: [0x95cbe8, 0xf3e2c8, 0xffe4be],
    ground: 0xe8d0a8,
    light: { hemi: 1.1, ground: 0xb08a68, key: 0xfff0d8, keyI: 1.5, dir: [-4, 7, 7] },
    sun: { x: 8.5, y: 5.5, z: -30, r: 1.4, color: 0xfff0d0, glow: 1.05 },
    layers: [
      { z: -24, y: 1.2, amp: 0.5, freq: 0.15, seed: 1, color: 0xe6d3b9, deco: [['wat', -5.6, 1.4], ['chedi', 5.6, 1.4]] },
      { z: -15, y: 0.55, amp: 0.25, freq: 0.27, seed: 5, color: 0xd5b594, deco: [['stall', -4.3, 1.1], ['stall', -1.8, 1.0], ['stall', 1.9, 1.05], ['stall', 4.4, 1.1]] },
      { z: -9, y: 0.22, amp: 0.1, freq: 0.45, seed: 3, color: 0xba9172, deco: [['stall', -5.3, 1.0], ['stall', 5.4, 1.0], ['palm', 6.8, 1.0]] },
    ],
    front: { color: 0x8a6a52, leaves: [[-2.75, -0.35, 1.0], [2.8, -0.3, 1.05]] },
    motes: { color: 0xfff4dc },
    clouds: [[-6, 5.6, -22, 1.5], [5, 6.3, -24, 1.9]],
  },
  camera: { target: [0, 1.55, 0], from: [0, 1.85, 10], w: 6.4, h: 4.0, portrait: { x: 0, w: 4.3 } },
  cues: {
    ready: ['picto', 'ยืนลงน้ำหนักเท่ากัน'],
    home: ['picto', 'กลับมายืนตรงกลาง'],
    go: (s) => ['picto', s.tgt.side === 'R' ? 'ถ่ายน้ำหนักไปทางขวา' : 'ถ่ายน้ำหนักไปทางซ้าย'],
    again: ['picto', 'อีกนิด'],
    hold: ['hold', 'ค้างไว้'],
    return: ['picto', 'กลับมาตรงกลาง'],
    great: ['check', 'ชั่งผลไม้ครบแล้ว'],
  },
  feedback: (rec) => (rec.restN && rec.restErr / rec.restN < 0.5 ? ['กลับกลางได้ดีมาก', 'good'] : ['ดีมาก', 'good']),
  picto: {
    view: 'front', loop: true, muscle: ['abductors', 0],
    pose: (s, t) => Math.sin(t * 1.3) * 0.5 * s + 0.5,
    fromSignal: (v, st) => [v, st.phase === 'return' || st.phase === 'settle' ? 0.5 : st.tgt?.to],
  },

  build({ scene, burst, tweens, ripples }) {
    bunting(scene, V(-4.6, 3.65, -1.4), V(4.6, 3.7, -1.4), { sag: 0.5, n: 22 });

    // base, post, dial
    const brass = { metal: 0.6, rough: 0.28 };
    const base = rbox(0.9, 0.16, 0.6, 0.06, C.woodDeep);
    base.position.set(0, 0.08, PIVOT.z);
    const post = cyl(0.06, 0.08, PIVOT.y - 0.1, C.red, { rough: 0.4, env: 0.6 }, 18);
    post.position.set(0, (PIVOT.y + 0.1) / 2, PIVOT.z);
    const dial = new THREE.Mesh(new THREE.CircleGeometry(NEEDLE + 0.18, 64, 0, Math.PI), mat(0xfbf5ea, { rough: 0.6, opacity: 0.55 }));
    dial.position.set(0, PIVOT.y, PIVOT.z - 0.08);
    const dialRim = new THREE.Mesh(new THREE.TorusGeometry(NEEDLE + 0.18, 0.025, 10, 64, Math.PI), mat(C.gold, brass));
    dialRim.position.copy(dial.position);
    scene.add(base, post, dial, dialRim);

    const beam = group();
    beam.position.copy(PIVOT);
    const bar = rbox(ARM * 2 + 0.2, 0.09, 0.09, 0.04, C.gold, brass);
    const hub = cyl(0.1, 0.1, 0.16, C.gold, brass, 24);
    hub.rotation.x = Math.PI / 2;
    const needle = rbox(0.045, NEEDLE, 0.03, 0.015, C.red);
    needle.position.set(0, NEEDLE / 2, 0.06);
    beam.add(bar, hub, needle);
    scene.add(beam);
    const pans = {}, piles = { L: [], R: [] };
    for (const [side, x] of [['L', -ARM], ['R', ARM]]) {
      const hang = group();
      hang.position.x = x;
      const pan = group();
      const dishMat = mat(C.gold, { ...brass, emissive: 0xffc66b, ei: 0, unique: true });
      const dish = lathe([[0.001, -0.06], [0.22, -0.06], [0.38, 0.02], [0.42, 0.06], [0.39, 0.06], [0.001, -0.02]], C.gold, undefined, 40);
      dish.material = dishMat;
      pan.add(dish);
      pan.position.y = -0.85;
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        hang.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([V(0, 0, 0), V(Math.cos(a) * 0.36, -0.82, Math.sin(a) * 0.36)]), new THREE.LineBasicMaterial({ color: 0x7a6a50 })));
      }
      hang.add(pan);
      beam.add(hang);
      pans[side] = { hang, pan, dishMat };
    }

    let track = null, trackSide = '';
    const needleAt = (side) => (u) => { const a = rad(u * BEAM_MAX) * (side === 'R' ? 1 : -1); return V(PIVOT.x + Math.sin(a) * (NEEDLE + 0.08), PIVOT.y + Math.cos(a) * (NEEDLE + 0.08), PIVOT.z - 0.02); };
    const makeTrack = (t) => {
      if (track) { scene.remove(track.g); track.g.traverse((m) => m.geometry?.dispose()); }
      const lo = t.side === 'R' ? (t.lo - 0.5) / 0.5 : (0.5 - t.hi) / 0.5, hi = t.side === 'R' ? (t.hi - 0.5) / 0.5 : (0.5 - t.lo) / 0.5;
      track = new Track(scene, needleAt(t.side), { lo, hi, width: 0.04 });
      trackSide = t.side;
    };

    let hover = null, tilt = 0, curSide = 'R', made = 0;
    const panWorld = (side) => pans[side].pan.getWorldPosition(V());
    const showHover = (side) => {
      if (hover) scene.remove(hover);
      const h = (hover = fruit(made));
      h.userData.side = side;
      h.scale.setScalar(0.01);
      scene.add(h);
      tweens.add(0.5, (u) => h.scale.setScalar(Math.max(0.01, easeOutBack(u)) * 1.5));
    };

    return {
      update(dt, r, st) {
        tilt = damp(tilt, -(r - 0.5) * 2 * BEAM_MAX, 7, dt);
        beam.rotation.z = rad(tilt);
        for (const s of ['L', 'R']) pans[s].hang.rotation.z = -beam.rotation.z;
        const side = (curSide = st.tgt.side);
        if (side !== trackSide) makeTrack(st.tgt);
        track.update(dt, st.t, { pos: (side === 'R' ? -tilt : tilt) / BEAM_MAX, near: st.near, hit: st.hit, home: st.phase === 'return' || st.phase === 'ready' || st.phase === 'settle' });
        pans[side].dishMat.emissiveIntensity = damp(pans[side].dishMat.emissiveIntensity, st.hit ? 0.45 : 0, 6, dt);
        pans[side === 'R' ? 'L' : 'R'].dishMat.emissiveIntensity = 0;
        const active = st.phase === 'go' || st.phase === 'hold' || st.phase === 'demo' || st.phase === 'ready';
        if (active && (!hover || hover.userData.side !== side)) showHover(side);
        if (hover) {
          const p = panWorld(hover.userData.side);
          hover.position.set(p.x, p.y + 0.62 + Math.sin(st.t * 2) * 0.04, p.z);
          hover.rotation.y += dt;
        }
      },
      anchor: () => panWorld(curSide).add(V(0, 0.9, 0)),
      onSuccess(rec, s) {
        const side = s.tgt.side, f = hover;
        hover = null;
        made++;
        if (!f) return;
        const pile = piles[side], i = pile.length;
        const local = V(((i % 3) - 1) * 0.15, 0.1 + Math.floor(i / 3) * 0.11, ((i % 2) - 0.5) * 0.12);
        const from = f.position.clone();
        pans[side].pan.updateMatrixWorld(true);
        const to = pans[side].pan.localToWorld(local.clone());
        tweens.add(0.45, (u) => f.position.lerpVectors(from, to, u * u), {
          done: () => {
            scene.remove(f);
            f.position.copy(local);
            f.scale.setScalar(1);
            pans[side].pan.add(f);
            burst.emit(to, 22, { speed: 1.3, up: 1.5 });
            ripples.emit(to.clone().add(V(0, 0.05, 0)), { flat: true, size: 0.8 });
          },
        });
        pile.push(f);
      },
      reset() { for (const s of ['L', 'R']) { piles[s].forEach((f) => f.parent && f.parent.remove(f)); piles[s].length = 0; } },
    };
  },

  summary(s, session) {
    const R = session.records;
    const share = R.length ? R.reduce((a, r) => a + r.peak, 0) / R.length : 0.5;
    const outBack = R.filter((r) => r.success && r.restN && r.restErr / r.restN < 0.6).length;
    const pctShare = Math.round(share * 100);
    return {
      score: score3(Math.min(1, (share - 0.5) / 0.22), Math.min(1, s.hold / 2), outBack / session.o.reps),
      tiles: [
        { k: 'สัดส่วนแรง ข้างที่ถ่าย', v: `${pctShare}:${100 - pctShare}`, u: '', n: `เป้าหมาย ${Math.round(RIGHT.lo * 100)}–${Math.round(RIGHT.hi * 100)}%` },
        { k: 'เวลาค้างเฉลี่ย', v: sec(s.hold), u: 'วิ', n: 'เป้าหมาย 2 วินาที' },
        { k: 'รอบไป–กลับสำเร็จ', v: outBack, u: `/ ${session.o.reps}`, n: `ขวา ${Math.ceil(session.o.reps / 2)} · ซ้าย ${Math.floor(session.o.reps / 2)}` },
      ],
      chart: { label: 'น้ำหนักบนข้างที่ถ่ายสูงสุด (สลับ ขวา–ซ้าย)', values: R.map((r) => Math.round(r.peak * 100)), lo: Math.round(RIGHT.lo * 100), hi: Math.round(RIGHT.hi * 100), min: 40, max: 100, unit: '%' },
    };
  },
});

import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { V, ball, cylBetween, Track, mat, basic, halo, damp, clamp, ease, easeOutBack, rand } from '../core/kit.js';
import { positionLocal, sin, time, vec3 } from 'three/tsl';
import { SEATED } from '../core/body.js';
import { pc, sec, score3 } from './common.js';
import { leanVector } from '../sensor/channels.js';

// Back extensors — seated trunk control read from the seat centre of pressure (CoP).
// A clear lotus pond seen from above: leaning moves the glowing pearl along the dotted
// path to the one lotus bud that is waiting. Hold on it until it opens, then come home.
// ด่าน 1–3: the lotus waits further out each level
const REACHES = [1, 1.12, 1.25];
let REACH = REACHES[0];
const RP = 2.0, HOME_R = 0.13, SURF = 0, FLOOR = -0.5, FLOWER_S = 1.4;
const POND_W = 18, POND_D = 13.5;   // wide enough for phones held sideways
const DIRS = [
  { a: 90, th: 'ไปข้างหน้า' }, { a: 0, th: 'ไปทางขวา' }, { a: 180, th: 'ไปทางซ้าย' },
  { a: 45, th: 'ไปหน้า–ขวา' }, { a: 135, th: 'ไปหน้า–ซ้าย' }, { a: 270, th: 'ไปข้างหลัง' },
];
const tgtOf = (rep) => {
  const d = DIRS[rep % DIRS.length], a = (d.a * Math.PI) / 180, dist = (d.a === 270 ? 0.44 : 0.58) * REACH;
  return { x: Math.cos(a) * dist, y: Math.sin(a) * dist, r: 0.16, dist, to: [Math.cos(a) * dist, Math.sin(a) * dist], tol: 0.1, a: d.a, th: d.th, i: rep % DIRS.length };
};
const dist = (v, t) => Math.hypot(v[0] - t.x, v[1] - t.y);
const toPond = (x, y, h = 0) => V(x * RP, h, -y * RP);
const rotOf = (a) => 90 - a;   // forward lean = away from the viewer = up on screen

function canvasTex(w, h, paint) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// soft blob drawn with a radial gradient (canvas `filter` blur is not available in Safari)
function softBlob(g, x, y, rx, ry, rot, rgb, a) {
  g.save();
  g.translate(x, y); g.rotate(rot); g.scale(1, ry / rx);
  const grd = g.createRadialGradient(0, 0, 0, 0, 0, rx);
  grd.addColorStop(0, `rgba(${rgb},${a})`); grd.addColorStop(0.55, `rgba(${rgb},${a * 0.6})`); grd.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grd;
  g.fillRect(-rx, -rx, rx * 2, rx * 2);
  g.restore();
}

// clean pond bed: light jade in the middle, deeper toward the banks, smooth pebbles only near the edges
const bedTexture = () => canvasTex(2048, 1536, (g, w, h) => {
  const grd = g.createRadialGradient(w / 2, h * 0.48, w * 0.04, w / 2, h / 2, w * 0.58);
  grd.addColorStop(0, '#6cbcaa'); grd.addColorStop(0.45, '#52a294'); grd.addColorStop(0.8, '#3a8077'); grd.addColorStop(1, '#2c6763');
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 34; i++) softBlob(g, rand(0, w), rand(0, h), rand(160, 380), rand(110, 260), rand(0, 3), i % 2 ? '235,255,240' : '24,72,70', 0.07);
  for (let i = 0; i < 900; i++) {
    const x = rand(0, w), y = rand(0, h), e = Math.max(Math.abs(x / w - 0.5) * 2.2, Math.abs(y / h - 0.5) * 1.6);
    if (Math.random() > e ** 3) continue;
    const s = rand(7, 20);
    softBlob(g, x + s * 0.25, y + s * 0.3, s * 1.2, s * 0.95, rand(0, 3), '20,58,56', 0.22);
    softBlob(g, x, y, s, s * rand(0.65, 0.85), rand(0, 3), ['118,150,136', '96,132,122', '140,160,140'][i % 3], 0.75);
  }
});

// caustic light: soft lines along the cell edges of a tileable Voronoi pattern, its domain warped so the
// cells curve like real ripple light (seamless, and no canvas blur needed)
const causticImage = () => {
  const N = 256, pts = Array.from({ length: 9 }, () => [Math.random() * N, Math.random() * N]), TAU = Math.PI * 2;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d'), img = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let f1 = 1e9, f2 = 1e9;
    const wx = x + 10 * Math.sin((TAU * y * 2) / N) + 5 * Math.sin((TAU * (x + y) * 3) / N), wy = y + 10 * Math.sin((TAU * x * 2) / N + 1.3) + 5 * Math.cos((TAU * (x - y) * 3) / N);
    for (const [px, py] of pts) for (let ox = -N; ox <= N; ox += N) for (let oy = -N; oy <= N; oy += N) {
      const d = Math.hypot(wx - px - ox, wy - py - oy);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
    const i = (y * N + x) * 4;
    img.data[i] = 230; img.data[i + 1] = 255; img.data[i + 2] = 246;
    img.data[i + 3] = 255 * Math.exp(-(f2 - f1) / 4.5) ** 1.4;
  }
  g.putImageData(img, 0, 0);
  return c;
};
const causticTexture = (img, repeat) => {
  const t = new THREE.CanvasTexture(img);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat * 0.75);
  return t;
};

// lotus leaf (ใบบัวหลวง): round with no notch, blue-green, pale where the stalk meets it, fine forked veins
const leafTexture = (hue) => canvasTex(512, 512, (g, w) => {
  const c = w / 2, grd = g.createRadialGradient(c, c, 0, c, c, c);
  grd.addColorStop(0, `hsl(${hue - 32}, 50%, 70%)`); grd.addColorStop(0.07, `hsl(${hue - 12}, 40%, 54%)`);
  grd.addColorStop(0.75, `hsl(${hue}, 36%, 42%)`); grd.addColorStop(0.95, `hsl(${hue - 6}, 34%, 46%)`); grd.addColorStop(1, `hsl(${hue - 14}, 40%, 58%)`);
  g.fillStyle = grd;
  g.fillRect(0, 0, w, w);
  g.strokeStyle = `hsla(${hue - 22}, 45%, 74%, 0.3)`;
  g.lineWidth = 2.4;
  const at = (a, r) => [c + Math.cos(a) * r, c + Math.sin(a) * r];
  for (let i = 0; i < 21; i++) {
    const a = (i / 21) * Math.PI * 2, m = 0.6 * c;
    g.beginPath();
    g.moveTo(...at(a, 16)); g.lineTo(...at(a, m)); g.lineTo(...at(a - 0.07, c * 0.98));
    g.moveTo(...at(a, m)); g.lineTo(...at(a + 0.07, c * 0.98));
    g.stroke();
  }
});
// gently cupped disc with a soft wavy rim
function leafGeometry(r, cup, seed) {
  const geo = new THREE.RingGeometry(0.004, r, 72, 8), p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), q = Math.hypot(x, y) / r, a = Math.atan2(y, x);
    p.setZ(i, r * (cup * q * q + 0.03 * q ** 4 * Math.sin(a * 6 + seed) + 0.018 * q ** 6 * Math.sin(a * 13 + seed * 2)));
  }
  geo.computeVertexNormals();
  return geo.rotateX(-Math.PI / 2);
}
const LEAF_MAT = {};
function leaf(r, { hue = 106, cup = 0.05, seed = rand(0, 6) } = {}) {
  LEAF_MAT[hue] ??= new THREE.MeshStandardMaterial({ map: leafTexture(hue), roughness: 0.6, side: THREE.DoubleSide });
  const m = new THREE.Mesh(leafGeometry(r, cup, seed), LEAF_MAT[hue]);
  m.rotation.y = seed;
  m.castShadow = true;
  return m;
}
// a leaf held above the water on its stalk, more deeply cupped and tipped
function raisedLeaf(r, h, seed) {
  const g = new THREE.Group(), l = leaf(r, { hue: 100, cup: 0.17, seed });
  l.position.y = h;
  l.rotation.set(0.22 * Math.sin(seed), seed, 0.22 * Math.cos(seed));
  g.add(cylBetween(V(0, FLOOR, 0), V(0, h, 0), 0.011, 0x7f9f56), l);
  return g;
}

// sacred lotus (บัวหลวง): broad pointed petals, cream at the base to deep pink at the tip, around a seed pod
const PETAL_TONES = [new THREE.Color(0xfdf1f3), new THREE.Color(0xf6b6ca), new THREE.Color(0xe0669a)];
function petalGeometry(len, wid) {
  const NU = 12, NV = 8, pos = [], col = [], idx = [], c = new THREE.Color();
  for (let i = 0; i <= NU; i++) {
    const u = i / NU, w = wid * (0.22 * (1 - u) + 0.78 * Math.sin(Math.PI * u ** 0.85));
    for (let j = 0; j <= NV; j++) {
      const v = (j / NV) * 2 - 1;
      // concave toward the flower centre (-z), tip curling inward
      pos.push(v * w, u * len, -(0.55 * v * v * w + 0.22 * u * u * len));
      c.copy(PETAL_TONES[0]).lerp(PETAL_TONES[1], Math.min(1, u * 1.7)).lerp(PETAL_TONES[2], Math.max(0, (u - 0.5) / 0.5) * 0.85 + Math.abs(v) * 0.08);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = i * (NV + 1) + j, b = a + NV + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
// seed pod with its ring of stamens, shared by every flower
let POD = null;
function podParts() {
  if (POD) return POD;
  const pod = new THREE.CylinderGeometry(0.05, 0.03, 0.05, 22).translate(0, 0.03, 0);
  const holes = mergeGeometries(Array.from({ length: 8 }, (_, i) => {
    const a = i * 2.4, r = i ? 0.03 : 0;
    return new THREE.CircleGeometry(0.0065, 10).rotateX(-Math.PI / 2).translate(Math.cos(a) * r, 0.0555, Math.sin(a) * r);
  }));
  const stamens = mergeGeometries(Array.from({ length: 26 }, (_, i) => {
    const a = (i / 26) * Math.PI * 2, s = new THREE.CylinderGeometry(0.0022, 0.0032, 0.05, 5);
    return s.translate(0, 0.025, 0).rotateZ(-0.55).translate(0.044, 0.008, 0).rotateY(a);
  }));
  POD = [[pod, mat(0xd2d468, { rough: 0.6 })], [holes, mat(0x8f9a3c, { rough: 0.8 })], [stamens, mat(0xf4c94e, { rough: 0.5 })]];
  return POD;
}
const PETAL_GEO = [], PETAL_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
const LAYERS = [ // count, length, width, base radius, [bud, bloom] lean
  [8, 0.25, 0.13, 0.055, [0.14, 1.3]],
  [7, 0.21, 0.11, 0.045, [0.06, 0.95]],
  [5, 0.17, 0.09, 0.035, [0.0, 0.6]],
];
// opens with .userData.open(k): k 0 → a closed pointed bud, 1 → full bloom
function lotusFlower() {
  const g = new THREE.Group(), head = new THREE.Group(), petals = [];
  LAYERS.forEach(([n, len, wid, rb, lean], l) => {
    PETAL_GEO[l] ??= petalGeometry(len, wid);
    for (let i = 0; i < n; i++) {
      const piv = new THREE.Group(), p = new THREE.Mesh(PETAL_GEO[l], PETAL_MAT);
      piv.rotation.y = (i / n) * Math.PI * 2 + l * 0.45;
      p.position.z = rb;
      p.castShadow = true;
      piv.add(p);
      head.add(piv);
      petals.push({ p, lean });
    }
  });
  for (const [geo, m] of podParts()) head.add(new THREE.Mesh(geo, m));
  g.add(head);
  const open = (k) => {
    for (const { p, lean } of petals) p.rotation.x = lean[0] + (lean[1] - lean[0]) * k;
    head.scale.setScalar(0.72 + 0.28 * k);
  };
  open(0);
  g.userData = { head, open };
  return g;
}
// a lotus standing on its stalk above the leaves
function standingLotus(h, k) {
  const g = new THREE.Group(), f = lotusFlower();
  f.userData.open(k);
  f.position.y = h;
  g.add(cylBetween(V(0, FLOOR, 0), V(0, h + 0.01, 0), 0.009, 0x86a65a), f);
  return g;
}

// koi seen from above: tapered body with its variety's pattern on the back, soft fins and a fanned tail
const KOI = [
  { base: 0xfdf8f2, spots: [[0xe5432c, 0.15, 0]] },                         // kohaku
  { base: 0xfdf8f2, spots: [[0xe24a2a, 0.25, 1.7], [0x2b2b31, 0.95, 4.1]] },  // sanke
  { base: 0xf3b23c, spots: [], metal: 0.35 },                               // yamabuki
  { base: 0x2c2c33, spots: [[0xe8582e, 0.2, 2.6], [0xfdf8f2, 0.55, 5.3]] },   // showa
];
function koi(i) {
  const v = KOI[i % KOI.length], prof = [[0, 0], [0.026, 0.012], [0.046, 0.045], [0.056, 0.1], [0.054, 0.16], [0.044, 0.23], [0.03, 0.29], [0.016, 0.34], [0.011, 0.37], [0.0, 0.38]];
  const geo = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 24);
  geo.rotateX(Math.PI / 2).translate(0, 0, -0.16).scale(1, 0.6, 1);
  const p = geo.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color(), s = new THREE.Color();
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k), y = p.getY(k), z = p.getZ(k), t = (z + 0.16) / 0.38;
    c.set(v.base);
    if (y > -0.01) for (const [hex, th, seed] of v.spots) {
      const n = Math.sin(t * 10 + seed) * Math.cos(x * 40 + t * 5 + seed * 1.3) + 0.5 * Math.sin(t * 19 - seed * 2);
      if (n > th) c.lerp(s.set(hex), Math.min(1, (n - th) * 6));
    }
    if (y < -0.012) c.lerp(s.set(0xfdf8f2), 0.6);
    c.toArray(col, k * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const body = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: v.metal ?? 0 }));
  body.castShadow = true;
  const finTone = v.base === 0x2c2c33 ? 0x55555c : v.base === 0xf3b23c ? 0xf6c86a : 0xfff4ea;
  const fan = new THREE.Shape();
  fan.moveTo(0, 0); fan.quadraticCurveTo(0.06, 0.04, 0.07, 0.12); fan.quadraticCurveTo(0.025, 0.085, 0, 0.095); fan.quadraticCurveTo(-0.025, 0.085, -0.07, 0.12); fan.quadraticCurveTo(-0.06, 0.04, 0, 0);
  const tail = new THREE.Mesh(new THREE.ShapeGeometry(fan, 8), mat(finTone, { side: true, opacity: 0.6 }));
  tail.rotation.x = Math.PI / 2;
  const tailPiv = new THREE.Group();
  tailPiv.position.z = 0.19;
  tailPiv.add(tail);
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0); finShape.quadraticCurveTo(0.075, 0.0, 0.07, 0.06); finShape.quadraticCurveTo(0.03, 0.06, 0, 0);
  const finGeo = new THREE.ShapeGeometry(finShape, 6);
  const fins = [-1, 1].map((sx) => {
    const f = new THREE.Mesh(finGeo, mat(finTone, { side: true, opacity: 0.65 }));
    f.rotation.set(Math.PI / 2, 0, 0);
    f.scale.x = sx;
    f.position.set(sx * 0.04, -0.01, -0.07);
    return f;
  });
  const g = new THREE.Group();
  g.add(body, tailPiv, ...fins);
  g.scale.setScalar(1.3);
  g.userData = { tailPiv, fins };
  return g;
}

// a single fallen petal drifting on the surface
function floatingPetal() {
  PETAL_GEO[0] ??= petalGeometry(...LAYERS[0].slice(1, 3));
  const m = new THREE.Mesh(PETAL_GEO[0], PETAL_MAT);
  m.rotation.order = 'YXZ';
  m.rotation.x = -Math.PI / 2 + 0.25;
  m.scale.setScalar(0.8);
  m.castShadow = true;
  const g = new THREE.Group();
  g.add(m);
  return g;
}

export default {
  id: 'marble',
  name: 'ไข่มุกในสระบัว',
  action: 'เอนตัวพาไข่มุกไปที่ดอกบัว',
  blurb: 'นั่งเอนตัวตามลูกศร พาไข่มุกไปถึงดอกบัว ค้างจนบัวบาน แล้วกลับมาตรงกลาง',
  howto: 'นั่งหลังตรง แล้วเอนตัวช้าๆ ไปทางที่ลูกศรบอก ไข่มุกจะเลื่อนตามเส้นจุดไปที่ดอกบัว ค้างไว้จนบัวบาน แล้วกลับมานั่งตรง',
  muscle: { th: 'กล้ามเนื้อหลัง', en: 'Back Extensors' },
  region: 'trunk',
  posture: 'นั่ง',
  sensors: 'CoP เบาะ · IMU ลำตัว–เชิงกราน',
  channels: ['copX', 'copY'],
  collect: 'lotus',
  cueIcon: 'arrow',
  plan: '6 ทิศ · ค้าง 2 วินาที',
  reps: 6,
  manualHint: 'ลากบนฉากเพื่อเอนตัว หรือกดลูกศร ← ↑ → ↓',
  meter: { type: 'radar', label: 'แรงกดที่เบาะ', min: -1, max: 1 },
  signal: { rest: [0, 0], sim: { tremor: 0.012, error: 0.4 }, manual: { min: [-1, -1], max: [1, 1], rate: 0.9 }, fromDevice: (f) => [f.copX, f.copY], roles: ['trunk'], fromSegments: leanVector('trunk', 18) },
  kit: 'imu',
  target: tgtOf,
  levels: REACHES.map((k) => ({ label: `${Math.round((0.58 * k - 0.16) * 100)}–${Math.round((0.58 * k + 0.16) * 100)}%` })),
  setLevel(i) { REACH = REACHES[i] ?? REACHES[0]; },
  start: null,
  inTarget: (v, t) => !!t && dist(v, t) < t.r,
  inStartForCue: (v) => Math.hypot(v[0], v[1]) < HOME_R,
  near: (v, t) => (t ? clamp(1 - (dist(v, t) - t.r) / t.dist) : 0),
  session: () => ({
    reps: 6, hold: 2, minLower: 1.2, settle: 0.6,
    target: tgtOf,
  levels: REACHES.map((k) => ({ label: `${Math.round((0.58 * k - 0.16) * 100)}–${Math.round((0.58 * k + 0.16) * 100)}%` })),
  setLevel(i) { REACH = REACHES[i] ?? REACHES[0]; },
    inStart: (v) => Math.hypot(v[0], v[1]) < HOME_R,
    inTarget: (v, t) => dist(v, t) < t.r,
    err: (v, t) => Math.min(1, dist(v, t) / t.r),
    restErr: (v) => Math.min(1, Math.hypot(v[0], v[1]) / HOME_R),
    amount: (v, t) => (v[0] * t.x + v[1] * t.y) / Math.hypot(t.x, t.y),
    easier: (t) => ({ ...t, x: t.x * 0.8, y: t.y * 0.8, dist: t.dist * 0.8, to: [t.x * 0.8, t.y * 0.8], r: t.r * 1.15 }),
  }),
  backdrop: {
    sky: [0x8fd0e0, 0xc6e8ec, 0xeef7f2],
    light: { hemi: 1.05, keyI: 1.45, dir: [-3, 9, 5], sky: 0xe6f6f4, ground: 0x2f7a72 },
    env: 0.8,
  },
  camera: { target: [0, -0.1, 0.15], from: [0, 9, 4.6], w: 6.4, h: 4.9, fov: 30, portrait: { x: 0, w: 4.0 } },
  cues: {
    ready: ['arrow', 'นั่งหลังตรง', { rot: 0 }],
    home: ['arrow', 'กลับมานั่งตรง', { rot: 0 }],
    go: (s) => ['arrow', 'เอน' + s.tgt.th, { rot: rotOf(s.tgt.a) }],
    again: (s) => ['arrow', 'เอนอีกนิด', { rot: rotOf(s.tgt.a) }],
    hold: ['hold', 'ค้างไว้ ให้บัวบาน'],
    return: (s) => ['arrow', 'กลับมาตรงกลาง', { rot: rotOf(s.tgt.a + 180) }],
    great: ['check', 'บัวบานครบทุกดอก'],
  },
  feedback: (rec) => (rec.holdN && rec.holdErr / rec.holdN < 0.45 ? ['แม่นยำมาก', 'good'] : ['ดีมาก', 'good']),
  picto: {
    view: 'side', seat: 0.41, loop: true, muscle: ['trunk', -1],
    pose: (s, t, live) => ({ ...SEATED, trunk: (live ? s : Math.sin(t * 1.4)) * 20, shL: 22, shR: 22, elL: 58, elR: 58 }),
    fromSignal: (v, st) => [v[1], st.tgt ? st.tgt.y / 0.58 : 0],
  },

  build({ scene, burst, tweens, ripples, sfx, billboard }) {
    // the pond is wide on screen: let the key light's shadows reach the banks
    scene.traverse((o) => { if (o.isDirectionalLight && o.castShadow) Object.assign(o.shadow.camera, { left: -8, right: 8, top: 6, bottom: -5 }); });

    // pond bed, two drifting layers of caustic light, then a clear water surface above
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(POND_W, POND_D), new THREE.MeshStandardMaterial({ map: bedTexture(), roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR;
    floor.receiveShadow = true;
    scene.add(floor);
    const cimg = causticImage(), caustics = [5.8, 4.3].map((rep, i) => {
      const t = causticTexture(cimg, rep), m = new THREE.Mesh(new THREE.PlaneGeometry(POND_W, POND_D), basic(0xffffff, { map: t, additive: true, opacity: 0.06, unique: true }));
      m.rotation.set(-Math.PI / 2, 0, i * 0.6);
      m.position.y = FLOOR + 0.01 + i * 0.005;
      scene.add(m);
      return t;
    });
    const waterMat = new THREE.MeshStandardNodeMaterial({ color: 0x7fd6d2, roughness: 0.14, metalness: 0.0, transparent: true, opacity: 0.3 });
    waterMat.positionNode = positionLocal.add(vec3(0, 0, sin(positionLocal.x.mul(2.2).add(time.mul(1.1))).mul(sin(positionLocal.y.mul(1.7).add(time.mul(0.7)))).mul(0.012)));
    waterMat.depthWrite = false;
    const water = new THREE.Mesh(new THREE.PlaneGeometry(POND_W, POND_D, 90, 66), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = SURF;
    water.renderOrder = 1;
    scene.add(water);

    // lotus growing along the left and right banks frames the open water where the game is played;
    // the far and near edges get a few clumps too, which only portrait screens reach
    const seedOf = (x, z) => x * 3.1 + z * 1.7;
    [[-3.3, -1.6, 0.55], [-4.35, -0.85, 0.62], [-3.55, 0.65, 0.5], [-4.6, 1.3, 0.58], [-3.0, 2.05, 0.45], [-4.9, -2.3, 0.5], [-2.55, -2.45, 0.34], [-2.3, 2.75, 0.3],
      [3.3, -1.45, 0.52], [4.4, -0.55, 0.6], [3.5, 0.95, 0.48], [4.85, -2.05, 0.5], [3.0, 2.3, 0.4], [4.2, 1.85, 0.46], [2.6, -2.55, 0.3], [1.7, 2.75, 0.28],
      [-1.25, -2.55, 0.46], [0.15, -2.8, 0.5], [1.35, -2.4, 0.42], [-0.6, -3.4, 0.42], [1.0, -3.45, 0.44],
      [-1.0, 2.2, 0.44], [0.55, 2.45, 0.5], [-0.35, 3.15, 0.42], [1.55, 2.05, 0.36]].forEach(([x, z, r]) => {
      const l = leaf(r, { seed: seedOf(x, z), hue: 104 + (Math.round(x * 7 + z * 3) % 3) * 4 });
      l.position.set(x, SURF + 0.028, z);
      scene.add(l);
    });
    [[-4.05, -1.95, 0.5, 0.42], [-4.15, 2.35, 0.48, 0.34], [4.2, -1.75, 0.5, 0.4], [4.75, 0.95, 0.5, 0.34]].forEach(([x, z, r, h]) => {
      const l = raisedLeaf(r, h, seedOf(x, z));
      l.position.set(x, SURF, z);
      scene.add(l);
    });
    [[-3.35, -0.95, 0.3, 1], [-3.15, 1.4, 0.24, 0.85], [3.55, -0.35, 0.28, 1], [3.4, 1.6, 0.24, 0.9], [-3.95, 0.05, 0.5, 0], [4.0, 0.35, 0.46, 0], [2.95, -2.2, 0.4, 0.12], [-2.75, -2.05, 0.36, 0.2],
      [0.5, -3.05, 0.3, 1], [-0.75, -2.85, 0.42, 0], [-0.95, 2.65, 0.4, 0.1], [0.15, 2.95, 0.26, 0.9]].forEach(([x, z, h, k]) => {
      const f = standingLotus(h, k);
      f.position.set(x, SURF, z);
      f.rotation.y = seedOf(x, z);
      scene.add(f);
    });
    const petals = [[-2.4, 0.95], [2.35, -0.95], [-1.9, -1.9], [2.1, 1.35]].map(([x, z], i) => {
      const p = floatingPetal();
      p.position.set(x, SURF + 0.03, z);
      p.rotation.y = i * 1.9;
      scene.add(p);
      return { p, x, z, ph: i * 1.3 };
    });
    const fish = [0, 1, 2, 3].map((i) => { const k = koi(i); scene.add(k); return { k, ph: i * 1.6, sp: 0.15 + i * 0.025, rx: 2.5 + (i % 2) * 0.5, rz: 1.55 + (i % 3) * 0.3, y: -0.2 - (i % 2) * 0.08 }; });

    // a big leaf in the middle is home; one lotus bud waits on its own leaf at the active target
    const home = leaf(0.52, { hue: 98, cup: 0.03, seed: 0.4 });
    home.position.y = SURF + 0.032;
    scene.add(home);
    const lotus = DIRS.map((_, i) => {
      const t = tgtOf(i), p = toPond(t.x, t.y);
      const lp = leaf(0.44, { seed: i * 1.3 });
      lp.position.set(p.x, SURF + 0.032, p.z);
      const f = lotusFlower();
      f.scale.setScalar(FLOWER_S);
      f.position.set(p.x, SURF + 0.05, p.z);
      const g = new THREE.Group();
      g.add(lp, f);
      g.visible = false;
      scene.add(g);
      return { g, f, open: 0, done: false };
    });
    const budGlow = billboard(halo(0xffc66b, 0.9, 0));
    scene.add(budGlow);

    const pearl = ball(0.2, 0xfff6f8, { rough: 0.1, metal: 0.1, env: 1.3, emissive: 0xffeef4, ei: 0.2 }, 48);
    pearl.position.y = SURF + 0.22;
    scene.add(pearl);
    const pearlGlow = billboard(halo(0xffffff, 0.65, 0.35));
    scene.add(pearlGlow);

    let track = null, trackFor = -1, rippleT = 0;
    const last = V();
    const makeTrack = (t) => {
      if (track) { scene.remove(track.g); track.g.traverse((m) => m.geometry?.dispose()); }
      const dir = V(Math.cos((t.a * Math.PI) / 180), 0, -Math.sin((t.a * Math.PI) / 180));
      track = new Track(scene, (u) => dir.clone().multiplyScalar(u * RP * 0.92).setY(SURF + 0.08), { lo: (t.dist - t.r) / 0.92, hi: (t.dist + t.r) / 0.92, width: 0.05, rail: 0.016 });
      track.home.rotation.x = -Math.PI / 2;
      track.home.scale.setScalar(2.6);
      trackFor = t.i;
      const L = lotus[t.i];
      lotus.forEach((o) => { if (o !== L && !o.done) o.g.visible = false; });   // e.g. a stale target from before a replay
      if (!L.g.visible) { L.g.visible = true; L.g.scale.setScalar(0.01); tweens.add(0.6, (u) => L.g.scale.setScalar(Math.max(0.01, easeOutBack(u)))); }
    };
    const flies = [];

    return {
      update(dt, v, st) {
        const p = toPond(v[0], v[1]);
        pearl.position.x = p.x; pearl.position.z = p.z;
        pearl.rotation.x += dt * 0.5;
        pearlGlow.position.set(p.x, SURF + 0.25, p.z);
        pearlGlow.material.opacity = 0.28 + (st.hit ? 0.3 : 0);
        rippleT -= dt;
        if (last.distanceTo(p) > 0.02 && rippleT < 0) { ripples.emit(V(p.x, SURF + 0.03, p.z), { flat: true, size: 0.45, dur: 0.9 }); rippleT = 0.4; }
        last.copy(p);

        const t = st.tgt;
        if (t && t.i !== trackFor) makeTrack(t);
        if (track && t) {
          const a = (t.a * Math.PI) / 180;
          track.update(dt, st.t, { pos: (v[0] * Math.cos(a) + v[1] * Math.sin(a)) / 0.92, near: st.near, hit: st.hit, home: st.phase === 'return' || st.phase === 'ready', visible: st.phase !== 'settle' });
        }
        if (t) {
          const L = lotus[t.i];
          if (!L.done) L.open = st.phase === 'demo' ? damp(L.open, st.hit ? 1 : 0, 2, dt) : Math.max(L.open * 0.985, ease(st.holdK));
          const tp = toPond(t.x, t.y);
          budGlow.position.set(tp.x, SURF + 0.12, tp.z);
          budGlow.material.opacity = L.done ? 0 : 0.25 + Math.sin(st.t * 3) * 0.08 + st.near * 0.2;
        }
        lotus.forEach((L) => L.f.userData.open(L.open));
        fish.forEach((f) => {
          const a = st.t * f.sp + f.ph, a2 = a + 0.05;
          const pos = V(Math.cos(a) * f.rx, f.y, Math.sin(a * 1.3) * f.rz), nxt = V(Math.cos(a2) * f.rx, f.y, Math.sin(a2 * 1.3) * f.rz);
          f.k.position.copy(pos);
          f.k.lookAt(nxt);
          f.k.rotateY(Math.PI + Math.sin(st.t * 3 + f.ph) * 0.06);
          f.k.userData.tailPiv.rotation.y = Math.sin(st.t * 3 + f.ph) * 0.4;
          f.k.userData.fins.forEach((fin, j) => { fin.rotation.y = (j ? -1 : 1) * (0.2 + Math.sin(st.t * 2 + f.ph + j) * 0.15); });
        });
        caustics[0].offset.set(st.t * 0.006, st.t * 0.004);
        caustics[1].offset.set(-st.t * 0.005, st.t * 0.007);
        petals.forEach((q) => { q.p.position.set(q.x + Math.sin(st.t * 0.12 + q.ph) * 0.18, SURF + 0.03, q.z + Math.cos(st.t * 0.1 + q.ph) * 0.12); q.p.rotation.y += dt * 0.05; });
        flies.forEach((f, i) => {
          const a = st.t * 0.35 + i * 1.05;
          f.position.set(Math.cos(a) * 2.6, 0.9 + Math.sin(st.t * 1.3 + i) * 0.15, Math.sin(a) * 1.9);
        });
      },
      anchor: () => { const t = tgtOf(Math.max(0, trackFor)); return toPond(t.x, t.y, 0.3); },
      onSuccess(rec, s) {
        const L = lotus[s.tgt.i];
        L.done = true;
        L.open = 1;
        const at = L.f.getWorldPosition(V());
        burst.emit(at.clone().add(V(0, 0.1, 0)), 32, { speed: 1.6, up: 2 });
        ripples.emit(at.clone().add(V(0, 0.03, 0)), { flat: true, size: 1.4 });
        const fly = billboard(halo(0xffe58a, 0.3, 0.9));
        fly.position.copy(at);
        scene.add(fly);
        flies.push(fly);
        sfx.sparkle();
      },
      onFinish() { lotus.forEach((L, i) => tweens.add(0.6, (u) => L.f.scale.setScalar(FLOWER_S * (1 + Math.sin(u * Math.PI) * 0.3)), { delay: i * 0.15 })); },
      reset() {
        lotus.forEach((L) => { L.done = false; L.open = 0; L.g.visible = false; });
        trackFor = -1;
        flies.forEach((f) => scene.remove(f));
        flies.length = 0;
      },
    };
  },

  summary(s) {
    return {
      score: score3(s.accuracy, Math.min(1, s.hold / 2), s.returnAcc),
      tiles: [
        { k: 'ความแม่นยำ', v: pc(s.accuracy), u: '%', n: 'ระยะจากกลางดอกบัวขณะค้าง' },
        { k: 'เวลาค้างเฉลี่ย', v: sec(s.hold), u: 'วิ', n: 'เป้าหมาย 2 วินาที' },
        { k: 'กลับจุดเริ่ม', v: pc(s.returnAcc), u: '%', n: `ใช้เวลากลับ ${sec(s.lowerSec)} วิ` },
      ],
      chart: { label: 'ระยะเอนสูงสุดแต่ละทิศ (% ของรัศมี)', values: s.peaks.map((x) => Math.round(x * 100)), lo: Math.round((0.58 * REACH - 0.16) * 100), hi: Math.round((0.58 * REACH + 0.16) * 100), min: 0, max: 100, unit: '%' },
    };
  },
};

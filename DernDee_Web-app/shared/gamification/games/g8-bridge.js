import * as THREE from 'three/webgpu';
import { C, V, group, rbox, cyl, ball, torus, lathe, cylBetween, Track, mat, waterMaterial, flower, stringLights, paperLantern, clamp, damp, lerp, ease, rad } from '../core/kit.js';
import { SEATED } from '../core/body.js';
import { produce, pile, radius } from './produce.js';
import { oneD, band, sec, score3 } from './common.js';
import { tilt } from '../sensor/channels.js';

// Dorsiflexors — seated toe raise. Lifting the toes turns the big wooden wheel and raises
// the canal drawbridge, just like the foot tipping up. Hold it in the band while the
// floating-market boat glides underneath toward you.
// ด่าน 1–3: more lift at the ankle each level
const LEVELS = [band(14, 24), band(16, 26), band(18, 28)];
let TARGET = LEVELS[0];
const MAXV = 28, ANG = 88;   // opens nearly upright
// hinge sits 6 cm off the pier edge so the leaf's corner clears it when raised; lowered, it meets both piers flush
const HALF = 1.2, DECK_Y = 0.33, HINGE = V(-HALF + 0.06, DECK_Y - 0.06, 0.25), LEAF = 2 * HALF - 0.06, WAIT = -2.6;

function canvasTex(w, h, paint, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
// wooden planks with soft seams
const planks = (n, tones, repeat) => canvasTex(512, 512, (g, w, h) => {
  const pw = w / n;
  for (let i = 0; i < n; i++) {
    g.fillStyle = tones[i % tones.length];
    g.fillRect(i * pw, 0, pw, h);
    g.fillStyle = 'rgba(60,35,20,.35)';
    g.fillRect(i * pw, 0, 3, h);
    for (let k = 0; k < 6; k++) { g.fillStyle = 'rgba(255,240,220,.06)'; g.fillRect(i * pw + 6 + Math.random() * (pw - 12), Math.random() * h, 2, 30 + Math.random() * 80); }
  }
}, repeat);

// woven bamboo for the boat canopy (ประทุน)
const weave = () => canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#d9b77a';
  g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 16) for (let x = 0; x < w; x += 16) {
    g.fillStyle = (x / 16 + y / 16) % 2 ? 'rgba(140,96,45,.45)' : 'rgba(255,240,200,.25)';
    g.fillRect(x + 1, y + 1, 14, 14);
  }
}, [3, 2]);

const bricks = () => canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#efd9bd';
  g.fillRect(0, 0, w, h);
  const tones = ['#d3a77c', '#c99c70', '#dab087', '#c4946a'];
  for (let r = 0; r < 8; r++) for (let c = -1; c < 5; c++) {
    g.fillStyle = tones[(r * 3 + c + 8) % 4];
    g.fillRect(c * 64 + (r % 2) * 32 + 3, r * 32 + 3, 58, 26);
  }
}, [1.5, 1]);

// floating-market sampan (เรือพาย). Every fitting is sized from the hull's own cross-section,
// so seats, floorboards and cargo sit inside the boat and the floor keeps the water out.
function makeHull(L, W, D) {
  const shape = (u) => {
    const au = Math.min(1, Math.abs(u));
    const w = W * Math.pow(Math.max(0, 1 - Math.pow(au, 2.3)), 0.55);
    const top = 0.07 + 0.22 * Math.pow(au, 3.2);
    const d = D * Math.pow(Math.max(0, 1 - Math.pow(au, 3)), 0.5) + (top - 0.07);
    return { w, top, d };
  };
  // inside half-width of the hull at height y
  const hw = (u, y) => { const { w, top, d } = shape(u); const c = (top - y) / Math.max(d, 1e-4); return c >= 1 ? 0 : w * Math.sqrt(Math.max(0, 1 - c * c)); };
  return { shape, hw, L };
}

function hullGeometry(H, hue, NU = 48, NV = 16) {
  const { shape, L } = H, pos = [], uv = [], col = [], idx = [];
  const band = new THREE.Color(hue), stripe = new THREE.Color(0xf3e3c8), wood = new THREE.Color(0x5e3d26);
  for (let i = 0; i <= NU; i++) {
    const u = (i / NU) * 2 - 1, { w, top, d } = shape(u);
    for (let j = 0; j <= NV; j++) {
      const v = (j / NV) * Math.PI - Math.PI / 2, y = top - Math.cos(v) * d;
      pos.push(Math.sin(v) * w, y, (u * L) / 2);
      uv.push(j / NV, i / NU);
      const below = top - y, c = below < 0.045 ? band : below < 0.06 ? stripe : wood;
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = i * (NV + 1) + j, b = a + NV + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function boat(hue, cargo) {
  const g = group();
  const L = 1.9, H = makeHull(L, 0.32, 0.2), { shape, hw } = H;
  const at = (z) => (z * 2) / L;   // z position → hull parameter u
  const geo = hullGeometry(H, hue);
  const outer = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, side: THREE.FrontSide }));
  const inner = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xa8774b, roughness: 0.75, side: THREE.BackSide }));
  outer.castShadow = true;
  g.add(outer, inner);

  // floorboards just above the waterline
  const FLOOR = 0.0, outline = [];
  for (let i = 0; i <= 40; i++) { const z = -L / 2 + (i / 40) * L; outline.push([-hw(at(z), FLOOR) * 0.98, z]); }
  for (let i = 40; i >= 0; i--) { const z = -L / 2 + (i / 40) * L; outline.push([hw(at(z), FLOOR) * 0.98, z]); }
  const fShape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
  const floor = new THREE.Mesh(new THREE.ShapeGeometry(fShape), new THREE.MeshStandardMaterial({ map: planks(6, ['#c89a68', '#bb8c5c', '#d1a372'], [2, 1]), roughness: 0.8 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR + 0.004;
  floor.receiveShadow = true;
  g.add(floor);

  // gunwale rails following the sheer
  for (const sx of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= 40; i++) { const u = (i / 40) * 2 - 1, { w, top } = shape(u); pts.push(V(sx * w, top, (u * L) / 2)); }
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.02, 8, false), mat(0xc8965f, { rough: 0.5 })));
  }
  // thwarts sized to the hull at their height
  const seat = (z) => {
    const u = at(z), y = shape(u).top - 0.045, w = hw(u, y) * 2 - 0.01;
    const b = rbox(w, 0.025, 0.11, 0.01, 0x8a5f3c);
    b.position.set(0, y, z);
    g.add(b);
    return y + 0.013;
  };
  const frontSeat = seat(0.5);
  seat(-0.66);

  // woven canopy resting on the gunwales, dark hoops at each end
  const CZ = -0.2, cu = at(CZ), cr = shape(cu).w - 0.005, cy = shape(cu).top;
  const canopy = new THREE.Mesh(new THREE.CylinderGeometry(cr, cr, 0.56, 28, 1, true, -Math.PI / 2, Math.PI), new THREE.MeshStandardMaterial({ map: weave(), roughness: 0.85, side: THREE.DoubleSide }));
  canopy.rotation.x = -Math.PI / 2;
  canopy.position.set(0, cy, CZ);
  canopy.castShadow = true;
  g.add(canopy);
  for (const z of [CZ - 0.28, CZ + 0.28]) { const hoop = torus(cr, 0.02, 0x7a5232, { rough: 0.6 }, Math.PI); hoop.position.set(0, cy, z); g.add(hoop); }

  // a round basket of goods amidships, on the floor
  const bz = 0.18, basket = group();
  const side = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.08, 28, 1, true), new THREE.MeshStandardMaterial({ map: weave(), roughness: 0.9, side: THREE.DoubleSide }));
  side.position.y = 0.04;
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.13, 28), mat(0xb88a52));
  bottom.rotation.x = -Math.PI / 2;
  bottom.position.y = 0.006;
  const rimB = torus(0.15, 0.012, 0x8a5f3c);
  rimB.rotation.x = Math.PI / 2;
  rimB.position.y = 0.08;
  basket.add(side, bottom, rimB);
  basket.position.set(0, FLOOR, bz);
  g.add(basket);
  fillBasket(g, bz, LOADS[cargo]);

  // straw hat (งอบ) resting on the front seat
  const hat = lathe([[0.001, 0.0], [0.17, -0.004], [0.19, 0.0], [0.18, 0.008], [0.13, 0.035], [0.07, 0.072], [0.03, 0.096], [0.001, 0.1]], 0xe6c98a, { rough: 0.8 }, 32);
  hat.material = new THREE.MeshStandardMaterial({ map: weave(), color: 0xf1dca6, roughness: 0.85 });
  hat.position.set(0.02, frontSeat + 0.004, 0.5);
  hat.scale.setScalar(0.85);
  g.add(hat);

  // stern sculling oar (แจว): a short post below the canopy line, oar trailing into the water
  const sternY = shape(at(-0.78)).top;
  const postTop = V(0.06, 0.27, -0.78), blade = V(0.1, -0.03, -1.4);
  const post = cyl(0.016, 0.02, 0.27, 0x6b4a32, undefined, 10);
  post.position.set(0.06, 0.135, -0.78);
  g.add(post, cylBetween(postTop, blade, 0.013, 0x8a5f3c));
  const oarBlade = rbox(0.1, 0.01, 0.26, 0.03, 0x8a5f3c);
  oarBlade.position.copy(blade).add(V(0, 0.02, 0.06));
  oarBlade.rotation.x = 0.45;
  g.add(oarBlade);
  void sternY;

  // marigold garland and ribbons tied at the bow (พวงมาลัยหัวเรือ)
  const stem = V(0, shape(1).top - 0.04, L / 2 - 0.02);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const b = ball(0.017, i % 3 === 2 ? 0xffffff : C.marigold, undefined, 8);
    b.position.set(stem.x + Math.cos(a) * 0.045, stem.y, stem.z - 0.03 + Math.sin(a) * 0.045);
    g.add(b);
  }
  [0xe86bb0, 0x6fc07f, 0xf6d36b].forEach((c, i) => { const r = rbox(0.018, 0.13, 0.004, 0.002, c); r.position.set(stem.x + (i - 1) * 0.022, stem.y - 0.07, stem.z - 0.01); g.add(r); });

  g.scale.setScalar(1.05);
  return g;
}

// what each boat brings to market: basket rings bottom-up, something on top of the heap,
// and [kind, x, z, yaw, scale, y] on the floorboards (canopy runs z -0.48…0.08, bow is +z)
const LOADS = {
  fruit: {
    basket: ['mangosteen', 'rambutan'],
    floor: [['pomelo', -0.17, -0.02], ['coconut', 0.17, -0.03, 0.4], ['coconut', -0.09, -0.22, 1.2], ['pomelo', 0.1, -0.25, 2], ['bananas', 0, 0.68, -Math.PI / 2]],
  },
  veg: {
    basket: ['lime'],
    top: 'chilies',
    floor: [
      ['pumpkin', -0.17, -0.03, 0.3], ['cabbage', 0.17, -0.05, 0.08],
      ['corn', 0, -0.28, 0.05], ['corn', 0.01, -0.335, -0.04], ['corn', 0.02, -0.307, 0.1, 1, 0.042],
      ['morningGlory', -0.035, 0.68, -Math.PI / 2, 0.8], ['morningGlory', 0.035, 0.67, -Math.PI / 2 + 0.08, 0.8],
    ],
  },
  mixed: {
    basket: ['orange'],
    floor: [['bananas', -0.16, -0.05, -Math.PI / 2 + 0.15], ['coconut', 0.17, -0.02, 2.2], ['pumpkin', 0.05, -0.27, 1.1]],
    bow: ['mango', [[-0.036, 0, 0.635, 0.1], [0.036, 0, 0.655, -0.15], [0, 0, 0.725, 0.05]]],
  },
};

// heap the round basket in a low dome (rings packed inward and upward), then lay out the rest of the load
function fillBasket(g, bz, load) {
  const r = radius(load.basket[0]), rings = [], spots = {};
  for (let R = 0.136 - r; ; R -= r * 1.7) {
    if (R < r * 0.6) { rings.push([0, 1]); break; }
    rings.push(R < r * 1.16 ? [r * 1.16, 3] : [R, Math.floor((2 * Math.PI * R) / (2.05 * r))]);
  }
  let y = 0.05, prev = null, i = 0;
  rings.forEach(([R, n], l) => {
    if (prev != null) y += Math.sqrt(Math.max(0, 4 * r * r - (prev - R) ** 2)) * 0.85;
    prev = R;
    const kind = load.basket[Math.min(l, load.basket.length - 1)];
    for (let k = 0; k < n; k++, i++) {
      const a = (k / n) * Math.PI * 2 + l * 0.6;
      (spots[kind] ??= []).push([Math.cos(a) * R, y, bz + Math.sin(a) * R, Math.PI / 2 - a + Math.sin(i * 7.3) * 0.3, Math.sin(i * 3.1) * 0.12]);
    }
  });
  for (const kind in spots) g.add(pile(kind, spots[kind]));
  if (load.top) { const t = produce(load.top); t.position.set(0, y + 2 * r - 0.035, bz); g.add(t); }
  if (load.bow) g.add(pile(load.bow[0], load.bow[1]));
  for (const [kind, x, z, yaw = 0, s = 1, py = 0] of load.floor) {
    const p = produce(kind);
    p.position.set(x, py, z);
    p.rotation.y = yaw;
    p.scale.setScalar(s);
    g.add(p);
  }
}

function pottedShrub() {
  const g = group();
  const pot = cyl(0.13, 0.1, 0.2, C.terracotta, undefined, 18);
  pot.position.y = 0.1;
  const bush = ball(0.17, 0x5fa86c, { rough: 0.8 }, 20);
  bush.scale.y = 0.85;
  bush.position.y = 0.32;
  g.add(pot, bush);
  for (let i = 0; i < 5; i++) { const d = ball(0.028, C.marigold, undefined, 10); const a = i * 1.3; d.position.set(Math.cos(a) * 0.13, 0.36 + (i % 2) * 0.06, Math.sin(a) * 0.13); g.add(d); }
  return g;
}

export default oneD({
  id: 'bridge',
  name: 'ยกสะพานตลาดน้ำ',
  action: 'กระดกปลายเท้าขึ้น',
  blurb: 'นั่งกระดกปลายเท้าเพื่อยกสะพาน ค้างในช่วงเป้าหมายให้เรือผ่าน แล้ววางเท้าลง',
  howto: 'นั่งวางเท้าราบ แล้วกระดกปลายเท้าขึ้น วงล้อจะหมุนยกสะพานขึ้นเหมือนปลายเท้า ค้างไว้ในแถบสีส้มจนเรือผ่าน แล้ววางเท้าลง',
  muscle: { th: 'กล้ามเนื้อกระดกข้อเท้า', en: 'Tibialis Anterior · Dorsiflexors' },
  region: 'ankle',
  posture: 'นั่ง',
  sensors: 'IMU หน้าแข้ง–เท้า',
  channels: ['ankleR'],
  collect: 'boat',
  cueIcon: 'picto',
  reps: 8,
  hold: 1.6,
  minLower: 1,
  start: [-3, 4],
  target: () => TARGET,
  levels: LEVELS.map((t) => ({ label: `${t.lo}–${t.hi}°` })),
  setLevel(i) { TARGET = LEVELS[i] ?? LEVELS[0]; },
  meter: { type: 'vbar', label: 'มุมกระดกข้อเท้า', unit: '°', min: -5, max: MAXV + 2 },
  signal: { rest: 0, sim: { tremor: 0.3 }, manual: { min: -5, max: MAXV + 2, rate: 0.9 }, fromDevice: (f) => f.ankleR, roles: ['footR'], fromSegments: tilt('footR') },
  kit: 'imu',
  backdrop: {
    sky: [0x80c4e4, 0xcbe8ef, 0xfff0dc],
    light: { hemi: 1.1, ground: 0x5fb3bf, keyI: 1.5, dir: [-4, 7, 7] },
    sun: { x: -9, y: 6.6, z: -30, r: 1.3, color: 0xfff4d8, glow: 1.0 },
    layers: [
      { z: -24, y: 1.2, amp: 0.5, freq: 0.15, seed: 7, color: 0xcadcd7, deco: [['wat', -6, 1.4], ['palm', 5, 1.1], ['palm', 6.2, 0.9]] },
      { z: -15, y: 0.55, amp: 0.25, freq: 0.26, seed: 4, color: 0xb8a990, deco: [['stilt', -5.2, 1.1], ['stilt', -3.5, 0.95], ['stilt', 3.6, 1.05], ['stilt', 5.3, 1.1], ['palm', 1.6, 1.0]] },
      { z: -9, y: 0.2, amp: 0.1, freq: 0.45, seed: 2, color: 0x927c64, deco: [['stilt', -4.9, 1.0], ['stilt', 4.9, 0.95], ['palm', -6.4, 1.0], ['banana', 6.4, 0.9]] },
    ],
    front: { color: 0x4f7a5c, leaves: [[-2.75, -0.35, 1.0], [2.8, -0.3, 1.05]] },
    motes: { color: 0xfffbe6 },
    clouds: [[-6, 5.2, -22, 1.5], [4, 6.0, -24, 1.9]],
  },
  camera: { target: [0, 0.9, -0.5], from: [0, 2.35, 10], w: 6.6, h: 3.8, portrait: { x: -0.45, w: 4.2 } },
  cues: {
    ready: ['picto', 'วางเท้าราบกับพื้น'],
    home: ['picto', 'วางเท้าลงก่อน'],
    go: ['picto', 'กระดกปลายเท้าขึ้น'],
    again: ['picto', 'กระดกอีกนิด'],
    hold: ['hold', 'ค้างไว้ ให้เรือผ่าน'],
    return: ['picto', 'วางเท้าลง'],
    great: ['check', 'เรือผ่านครบทุกลำ'],
  },
  feedback: (rec) => (rec.peak >= TARGET.lo ? ['เข้าเกณฑ์ เก่งมาก', 'good'] : ['ดีมาก', 'good']),
  picto: { view: 'side', seat: 0.41, zoomFeet: true, pose: (s) => ({ ...SEATED, ankleR: 19 * s, kneeL: 84, kneeR: 84, shL: 18, shR: 18, elL: 62, elR: 62 }), muscle: ['shankR', 1] },

  build({ scene, burst, tweens, ripples, billboard, sfx }) {
    const water = new THREE.Mesh(new THREE.PlaneGeometry(40, 16, 80, 40), waterMaterial(0x5fb7c4, 1));
    water.rotation.x = -Math.PI / 2;
    water.position.z = 1;
    water.receiveShadow = true;
    scene.add(water);

    // plank piers on both banks, with posts, potted marigolds and lanterns
    const deckTex = planks(8, ['#b98a5c', '#c29467', '#ad7f53', '#bd8f60'], [1, 3]);
    for (const sx of [-1, 1]) {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.12, 7), [mat(0x8f6a46), mat(0x8f6a46), new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.85 }), mat(0x8f6a46), mat(0x8f6a46), mat(0x8f6a46)]);
      deck.position.set(sx * (HALF + 1.85), DECK_Y - 0.06, -2.6);
      deck.castShadow = deck.receiveShadow = true;
      scene.add(deck);
      for (let z = -5.6; z < -0.6; z += 1.1) { const post = cyl(0.07, 0.07, 0.8, 0x6b4a32, undefined, 12); post.position.set(sx * (HALF + 0.08), -0.19, z); scene.add(post); }
      const pot = pottedShrub(); pot.position.set(sx * 1.95, DECK_Y, 0.3); scene.add(pot);
      const lp = cyl(0.03, 0.035, 1.5, 0x6b4a32, undefined, 10);
      lp.position.set(sx * (HALF + 0.35), DECK_Y + 0.75, -1.2);
      const lamp = paperLantern(sx < 0 ? 0xf26b4f : C.marigold, 0.13);
      lamp.position.set(sx * (HALF + 0.35), DECK_Y + 1.4, -1.2);
      lamp.userData.glow.emissiveIntensity = 1.2;
      billboard(lamp.userData.halo);
      lamp.userData.halo.material.opacity = 0.35;
      scene.add(lp, lamp);
    }
    stringLights(scene, V(-HALF - 0.35, DECK_Y + 1.55, -1.2), V(HALF + 0.35, DECK_Y + 1.6, -1.2), { sag: 0.25, n: 10 });
    // lily pads drifting along the banks
    [[-1.6, 2.0], [1.4, 1.5], [-0.9, -3.5], [0.8, -4.2], [2.6, 2.6], [-2.8, 1.2]].forEach(([x, z], i) => {
      const p = new THREE.Mesh(new THREE.CircleGeometry(0.2 + (i % 2) * 0.06, 32, 0.15, Math.PI * 2 - 0.3), mat(i % 2 ? 0x5fae6a : 0x6cbb73, { rough: 0.6 }));
      p.rotation.x = -Math.PI / 2;
      p.position.set(x, 0.03, z);
      scene.add(p);
      if (i === 1) { const f = flower('lotus'); f.userData.open(1); f.scale.setScalar(1.8); f.position.set(x, 0.06, z); scene.add(f); }
    });

    // abutments and the wheel that turns with the bridge
    const brick = new THREE.MeshStandardMaterial({ map: bricks(), roughness: 0.9 });
    // brick footings under each pier end: their tops meet the deck underside exactly
    const footTop = DECK_Y - 0.12, footH = footTop + 0.5;
    for (const sx of [-1, 1]) {
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.6, footH, 1.5), brick);
      foot.position.set(sx * (HALF + 0.25), footTop - footH / 2, HINGE.z);
      foot.castShadow = foot.receiveShadow = true;
      scene.add(foot);
    }
    const FRONT = HINGE.z + 0.75;     // front face of the footings
    const wheel = group();
    const rimW = torus(0.42, 0.045, 0x7a4a2c, { rough: 0.6 });
    const hub = cyl(0.09, 0.09, 0.12, C.gold, { metal: 0.6, rough: 0.3 }, 20);
    hub.rotation.x = Math.PI / 2;
    wheel.add(rimW, hub);
    for (let i = 0; i < 6; i++) { const sp = rbox(0.05, 0.8, 0.04, 0.02, 0x7a4a2c); sp.rotation.z = (i / 6) * Math.PI; wheel.add(sp); }
    wheel.position.set(HINGE.x, HINGE.y, FRONT + 0.12);
    const axle = cyl(0.05, 0.05, 0.16, 0x4a3a2a, { metal: 0.3 }, 14);
    axle.rotation.x = Math.PI / 2;
    axle.position.set(HINGE.x, HINGE.y, FRONT + 0.05);
    scene.add(wheel, axle);

    // the bridge leaf: plank deck, solid red rails with gold caps
    const leaf = group();
    leaf.position.copy(HINGE);
    const leafTex = planks(10, ['#c08a55', '#b77f4c', '#c99460'], [3, 1]);
    const deckMat = new THREE.MeshStandardMaterial({ map: leafTex, roughness: 0.7, emissive: new THREE.Color(0xffc66b), emissiveIntensity: 0 });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(LEAF, 0.12, 1.1), [mat(0x8f6a46), mat(0x8f6a46), deckMat, mat(0x8f6a46), mat(0x8f6a46), mat(0x8f6a46)]);
    deck.position.x = LEAF / 2;
    deck.castShadow = deck.receiveShadow = true;
    leaf.add(deck);
    for (const z of [-0.52, 0.52]) {
      const panel = rbox(LEAF - 0.1, 0.18, 0.05, 0.02, C.red, { rough: 0.45, env: 0.5 });
      panel.position.set(LEAF / 2, 0.15, z);
      const cap = rbox(LEAF - 0.06, 0.035, 0.08, 0.015, C.gold, { metal: 0.6, rough: 0.3 });
      cap.position.set(LEAF / 2, 0.255, z);
      leaf.add(panel, cap);
    }
    scene.add(leaf);

    // compact dial around the wheel: home at flat, orange band where the boat can pass
    const RT = 0.6;
    const track = new Track(scene, (u) => V(HINGE.x + Math.cos(rad(u * ANG)) * RT, HINGE.y + Math.sin(rad(u * ANG)) * RT, FRONT + 0.22), { lo: TARGET.lo / MAXV, hi: TARGET.hi / MAXV, width: 0.04 });

    const hues = [C.teal, 0xe2665a, 0x7fb4d4, C.marigold];
    const cargos = ['fruit', 'veg', 'mixed', 'veg'];
    let made = 0, k = 0, wakeT = 0;
    const fleet = [];
    const launch = (z, instant) => {
      const b = boat(hues[made % 4], cargos[made % 4]);
      made++;
      b.position.set(0, 0.05, instant ? z : -7);
      scene.add(b);
      if (!instant) tweens.add(2.4, (u) => { b.position.z = lerp(-7, z, ease(u)); });
      fleet.push(b);
      return b;
    };
    let cur = launch(WAIT, true);
    let next = launch(WAIT - 2.4, true);

    return {
      update(dt, a, st) {
        k = damp(k, clamp(a / MAXV, -0.05, 1.05), 12, dt);
        const ang = rad(Math.max(0, k) * ANG);
        leaf.rotation.z = ang;
        wheel.rotation.z = ang * 1.6;
        deckMat.emissiveIntensity = damp(deckMat.emissiveIntensity, st.hit ? 0.25 : 0, 6, dt);
        track.update(dt, st.t, { pos: k, near: st.near, hit: st.hit, home: st.phase === 'return' || st.phase === 'ready' || st.phase === 'settle' });
        if (cur && !cur.userData.leaving) {
          if (st.phase === 'hold') cur.position.z = Math.max(cur.position.z, lerp(WAIT, 1.0, st.holdK));
          if (st.phase === 'demo') cur.position.z = st.hit ? Math.min(1.0, cur.position.z + dt * 1.2) : Math.max(WAIT, cur.position.z - dt * 0.5);
        }
        wakeT -= dt;
        fleet.forEach((b, i) => {
          b.rotation.z = Math.sin(st.t * 1.4 + i) * 0.025;
          b.position.y = 0.05 + Math.sin(st.t * 1.8 + i) * 0.012;
        });
        if (cur && wakeT < 0) { ripples.emit(V(0, 0.04, cur.position.z + 0.9), { flat: true, size: 0.7, dur: 1.4 }); wakeT = 0.9; }
      },
      anchor: () => (cur ? cur.position.clone().add(V(0, 1.0, 0)) : V(0, 1.4, 0.4)),
      onSuccess() {
        const b = cur;
        b.userData.leaving = true;
        const z0 = b.position.z;
        burst.emit(V(0, 1.1, z0), 26, { speed: 1.5, up: 1.6 });
        sfx.water();
        // through the bridge, then a gentle turn to sail off along the right bank
        const P0 = V(0, 0, z0), P1 = V(0, 0, 2.6), P2 = V(5, 0, 2.9);
        tweens.add(3.2, (u) => {
          const e = ease(u), a = 1 - e;
          const x = 2 * a * e * P1.x + e * e * P2.x, z = a * a * P0.z + 2 * a * e * P1.z + e * e * P2.z;
          const dx = 2 * a * (P1.x - P0.x) + 2 * e * (P2.x - P1.x), dz = 2 * a * (P1.z - P0.z) + 2 * e * (P2.z - P1.z);
          b.position.x = x; b.position.z = z;
          b.rotation.y = Math.atan2(dx, dz);
        }, { done: () => { scene.remove(b); fleet.splice(fleet.indexOf(b), 1); } });
        cur = null;
      },
      onReturned() {
        cur = next;
        const b = cur, z0 = b.position.z;   // the tween keeps its own boat: `cur` is cleared on the next success
        tweens.add(1.4, (u) => { b.position.z = lerp(z0, WAIT, ease(u)); });
        next = launch(WAIT - 2.4, false);
      },
      reset() { fleet.forEach((b) => scene.remove(b)); fleet.length = 0; made = 0; cur = launch(WAIT, true); next = launch(WAIT - 2.4, true); },
    };
  },

  summary(s, session) {
    const ok = session.records.filter((r) => r.success && r.peak >= TARGET.lo).length;
    return {
      score: score3(Math.min(1, s.peak / 19), ok / session.o.reps, Math.min(1, s.hold / 1.6)),
      tiles: [
        { k: 'มุมข้อเท้าเฉลี่ย', v: Math.round(s.peak), u: '°', n: `เป้าหมาย ${TARGET.lo}–${TARGET.hi}°` },
        { k: 'รอบที่เข้าเกณฑ์', v: ok, u: `/ ${session.o.reps}`, n: 'ถึงมุมเป้าและค้างครบ' },
        { k: 'เวลาค้างเฉลี่ย', v: sec(s.hold), u: 'วิ', n: 'เป้าหมาย 1.6 วินาที' },
      ],
      chart: { label: 'มุมกระดกข้อเท้าสูงสุดแต่ละครั้ง', values: s.peaks, lo: TARGET.lo, hi: TARGET.hi, min: 0, max: 30, unit: '°' },
    };
  },
});

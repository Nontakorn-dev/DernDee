import * as THREE from 'three/webgpu';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { V, mat, clamp } from '../core/kit.js';

// Floating-market produce for the market boats. Every item is a single vertex-coloured geometry whose
// origin is where it rests, so a whole basketful draws as one instanced mesh. Sizes are relative to the
// boat and a little generous, so each fruit or vegetable reads at a glance.
const col = new THREE.Color(), col2 = new THREE.Color(), tmp = new THREE.Vector3(), q = new THREE.Quaternion();

// position + normal only (welded), so parts from different primitives can be merged
function solid(geo) {
  geo.deleteAttribute('uv');
  geo.deleteAttribute('normal');
  geo = mergeVertices(geo);
  geo.computeVertexNormals();
  return geo;
}
function warp(geo, fn) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { fn(tmp.fromBufferAttribute(p, i)); p.setXYZ(i, tmp.x, tmp.y, tmp.z); }
  geo.computeVertexNormals();
  return geo;
}
// bake a colour into every vertex; fn reads the vertex position and sets `col`
function paint(geo, fn) {
  const p = geo.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { fn(tmp.fromBufferAttribute(p, i)); col.toArray(c, i * 3); }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo;
}
const flat = (geo, hex) => paint(geo, () => col.set(hex));
const ball = (r, w = 20, h = 14) => solid(new THREE.SphereGeometry(r, w, h));
// a leaf or sepal: thin ellipsoid running from the origin along +z
const leaf = (len, wid) => ball(1, 10, 6).scale(wid / 2, wid * 0.12, len / 2).translate(0, 0, len / 2);
function rod(a, b, r, seg = 5) {
  const d = b.clone().sub(a), g = solid(new THREE.CylinderGeometry(r, r, d.length(), seg));
  return g.applyQuaternion(q.setFromUnitVectors(V(0, 1, 0), d.normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}
// tube along pts whose radius follows f(t), so the ends close to a point
function taper(pts, r, f, radial = 8, seg = 18) {
  const curve = new THREE.CatmullRomCurve3(pts), geo = new THREE.TubeGeometry(curve, seg, r, radial, false);
  const p = geo.attributes.position, c = new THREE.Vector3();
  for (let k = 0; k < p.count; k++) {
    const t = Math.floor(k / (radial + 1)) / seg;
    curve.getPointAt(t, c);
    tmp.fromBufferAttribute(p, k).sub(c).multiplyScalar(f(t)).add(c);
    p.setXYZ(k, tmp.x, tmp.y, tmp.z);
  }
  return solid(geo);
}
const merge = (parts, lift = 0) => mergeGeometries(parts).translate(0, lift, 0);

const KINDS = {
  // มังคุด: deep purple, a green four-sepal cap and a stub stem
  mangosteen: { r: 0.04, rough: 0.35, make() {
    const parts = [paint(warp(ball(0.04), (v) => { v.y *= 0.86; }), (v) => col.set(0x48183a).lerp(col2.set(0x6e2c50), clamp(v.y / 0.034, 0, 1) * 0.45))];
    for (let i = 0; i < 4; i++) parts.push(flat(leaf(0.027, 0.021).rotateX(0.25).rotateY(i * Math.PI / 2 + 0.4).translate(0, 0.035, 0), 0x5d8a3a));
    parts.push(flat(solid(new THREE.CylinderGeometry(0.004, 0.006, 0.022, 6)).translate(0, 0.045, 0), 0x6b5a2a));
    return merge(parts, 0.0344);
  } },
  // เงาะ: red with soft spines turning yellow-green at the tips
  rambutan: { r: 0.04, rough: 0.8, make() {
    const r = 0.028, n = 56, parts = [flat(ball(r, 16, 12), 0xb4262a)];
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n, s = Math.sqrt(1 - y * y), a = i * 2.39996;
      const spike = solid(new THREE.ConeGeometry(0.0045, 0.017, 4)).translate(0, r + 0.006, 0).applyQuaternion(q.setFromUnitVectors(V(0, 1, 0), V(Math.cos(a) * s, y, Math.sin(a) * s)));
      parts.push(paint(spike, (v) => col.set(0xc8302a).lerp(col2.set(0xd2c44e), clamp((v.length() - r - 0.004) / 0.012, 0, 1))));
    }
    return merge(parts, r);
  } },
  // มะม่วง: golden, lying on its side with the beak at +z
  mango: { r: 0.035, rough: 0.4, make() {
    const R = 0.05, body = warp(ball(R, 22, 16), (v) => {
      const t = v.z / R;
      v.set(v.x * 0.64 * (1 - 0.14 * t), v.y * 0.58 - 0.012 * Math.max(0, t) ** 2, v.z * 1.1);
    });
    paint(body, (v) => col.set(0xf6cd4a).lerp(col2.set(0xea9a34), clamp(-v.z / 0.055, 0, 1) * 0.85));
    return merge([body, flat(solid(new THREE.CylinderGeometry(0.003, 0.004, 0.012, 5)).rotateX(Math.PI / 2).translate(0, 0.004, -0.056), 0x6b5a2a)], 0.03);
  } },
  orange: { r: 0.036, rough: 0.6, make() {
    const body = paint(warp(ball(0.036), (v) => { v.y *= 0.9; }), (v) => col.set(0xf2952c).lerp(col2.set(0xf6b13e), clamp(v.y / 0.032, 0, 1) * 0.4));
    return merge([body, flat(solid(new THREE.CylinderGeometry(0.004, 0.005, 0.007, 6)).translate(0, 0.033, 0), 0x5a7a2e)], 0.0324);
  } },
  lime: { r: 0.024, rough: 0.45, make() {
    return merge([paint(warp(ball(0.024, 16, 12), (v) => { v.z *= 1.12; }), (v) => col.set(0x6fb236).lerp(col2.set(0x9fcf52), clamp(v.y / 0.024, 0, 1) * 0.5))], 0.024);
  } },
  // a small heap of bird's-eye chillies, mostly red with a few green
  chilies: { r: 0.05, rough: 0.3, make() {
    const body = taper([V(0, 0, 0), V(0.024, 0.003, 0), V(0.044, 0, 0.004), V(0.058, -0.004, 0.011)], 0.0075, (t) => Math.min(1, 0.7 + t * 4) * (1 - 0.9 * t ** 1.8), 6, 12);
    const cap = solid(new THREE.CylinderGeometry(0.006, 0.0075, 0.008, 6)).rotateZ(Math.PI / 2).translate(-0.002, 0, 0);
    const stem = rod(V(-0.004, 0, 0), V(-0.016, 0.004, 0.002), 0.0018);
    const parts = [];
    for (let i = 0; i < 11; i++) {
      const a = i * 2.39996, d = 0.012 + 0.032 * Math.sqrt(i / 11), yaw = a * 1.7 + i;
      const tr = (g) => g.clone().rotateY(yaw).rotateZ((i % 3) * 0.08).translate(Math.cos(a) * d - 0.03 * Math.cos(yaw), (i > 7 ? 0.011 : 0) + 0.0075, Math.sin(a) * d + 0.03 * Math.sin(yaw));
      parts.push(tr(flat(body.clone(), i % 4 === 3 ? 0x4c9a2e : 0xd8261c)), tr(flat(cap.clone(), 0x3f7a2a)), tr(flat(stem.clone(), 0x5a8a34)));
    }
    return merge(parts);
  } },
  // หวีกล้วย: two rows of curved fingers rising from the crown, fingers along +x
  bananas: { r: 0.09, rough: 0.5, make() {
    const L = 0.16, pts = [];
    for (let k = 0; k <= 6; k++) { const t = k / 6; pts.push(V(t * L, 0.05 * t * t, 0)); }
    const finger = paint(taper(pts, 0.017, (t) => Math.min(1, 0.4 + t * 5) * (1 - 0.85 * t ** 5), 7), (v) => {
      const t = v.x / L;
      col.set(0xf4d24a);
      if (t < 0.14) col.lerp(col2.set(0x9a9c3c), 1 - t / 0.14);
      if (t > 0.93) col.lerp(col2.set(0x4a3a20), (t - 0.93) / 0.07);
    });
    const parts = [], row = (n, y, x) => {
      for (let i = 0; i < n; i++) { const s = n > 1 ? i / (n - 1) - 0.5 : 0; parts.push(finger.clone().rotateY(-s * 0.5).translate(x, y, s * 0.1)); }
    };
    row(5, 0.016, 0);
    row(4, 0.036, -0.006);
    parts.push(flat(solid(new THREE.CylinderGeometry(0.018, 0.018, 0.12, 10)).rotateX(Math.PI / 2).translate(-0.012, 0.026, 0), 0x7f8436));
    parts.push(flat(solid(new THREE.CylinderGeometry(0.01, 0.012, 0.045, 8)).rotateZ(Math.PI / 2).translate(-0.04, 0.03, 0), 0x6a6a34));
    return merge(parts).translate(-0.05, 0, 0);
  } },
  // มะพร้าวอ่อน: whole young green coconut with its brown calyx on top
  coconut: { r: 0.072, rough: 0.45, make() {
    const R = 0.07, H = R * 1.08;
    const body = warp(ball(R, 24, 16), (v) => { const k = 1 + 0.03 * Math.cos(Math.atan2(v.z, v.x) * 3); v.x *= k; v.z *= k; v.y *= 1.08; });
    paint(body, (v) => col.set(0x8ab84e).lerp(col2.set(0x4c8c36), clamp((v.y / H + 1) / 2, 0, 1)));
    const parts = [body, flat(solid(new THREE.CylinderGeometry(0.02, 0.026, 0.012, 12)).translate(0, H - 0.002, 0), 0x9a7a44)];
    for (let i = 0; i < 3; i++) parts.push(flat(leaf(0.034, 0.026).rotateX(0.3).rotateY(i * 2.094).translate(0, H + 0.002, 0), 0x86663a));
    parts.push(flat(solid(new THREE.CylinderGeometry(0.006, 0.008, 0.016, 6)).translate(0, H + 0.01, 0), 0x6b5232));
    return merge(parts, H);
  } },
  // ส้มโอ: big pale yellow-green pomelo, narrowing a little toward the stem
  pomelo: { r: 0.075, rough: 0.6, make() {
    const R = 0.075, body = warp(ball(R, 24, 16), (v) => { if (v.y > 0) { const k = 1 - 0.2 * (v.y / R) ** 2; v.x *= k; v.z *= k; v.y *= 1.08; } });
    paint(body, (v) => col.set(0xd0d872).lerp(col2.set(0xa6c252), clamp(v.y / (R * 1.08), 0, 1) * 0.8));
    return merge([body, flat(solid(new THREE.CylinderGeometry(0.004, 0.006, 0.02, 6)).translate(0, R * 1.08 + 0.006, 0), 0x5a6a2a)], R);
  } },
  // ฟักทองไทย: squat, ribbed, dark green skin with ochre grooves and mottling
  pumpkin: { r: 0.085, rough: 0.7, make() {
    const R = 0.085, lobes = 9, H = R * 0.62;
    const body = warp(ball(R, 40, 20), (v) => {
      const a = Math.atan2(v.z, v.x), rib = 0.92 + 0.08 * Math.abs(Math.cos((a * lobes) / 2)) ** 0.6;
      const rho = Math.hypot(v.x, v.z) / R;
      v.x *= rib; v.z *= rib;
      v.y = v.y * 0.62 - Math.sign(v.y) * 0.018 * Math.max(0, 1 - rho) ** 3;
    });
    paint(body, (v) => {
      const groove = 1 - Math.abs(Math.cos((Math.atan2(v.z, v.x) * lobes) / 2));
      col.set(0x3f5e36);
      if (Math.sin(v.x * 170 + Math.sin(v.z * 130) * 2) * Math.sin(v.z * 160) * Math.sin(v.y * 190) > 0.35) col.lerp(col2.set(0x9a9a4e), 0.6);
      col.lerp(col2.set(0xc2a24e), clamp((groove - 0.75) * 4, 0, 1));
    });
    const stem = flat(taper([V(0, 0, 0), V(0.004, 0.018, 0), V(0.016, 0.03, 0.002)], 0.011, (t) => 1 - 0.35 * t, 7, 6), 0x6a6a3a).translate(0, H - 0.026, 0);
    return merge([body, stem], H);
  } },
  // ผักกาดขาว: napa cabbage on its side, root at -z. Five outer leaves, each a white midrib
  // fanning into a crinkled green blade toward the top.
  cabbage: { r: 0.055, rough: 0.75, make() {
    const R = 0.052, half = 0.1;
    const edge = (v) => { const s = ((Math.atan2(v.y, v.x) + Math.PI) / (2 * Math.PI)) * 5; return Math.abs((s % 1) - 0.5) * 2; }; // 0 mid-leaf, 1 at its edges
    const body = warp(ball(R, 60, 24).rotateX(Math.PI / 2), (v) => {
      const t = Math.max(0, v.z / R), a = Math.atan2(v.y, v.x), d = edge(v);
      const k = (1 + 0.1 * t) * (1 + 0.05 * (1 - d * d)) + 0.035 * t * Math.sin(a * 23 + t * 9);
      v.x *= k; v.y *= k * 0.94; v.z *= half / R;
    });
    paint(body, (v) => {
      const t = v.z / half, d = edge(v);
      col.set(0xdfecbe).lerp(col2.set(0x9cd06c), clamp((t + 0.6) / 0.8, 0, 1)).lerp(col2.set(0x5fa844), clamp((t - 0.2) / 0.8, 0, 1));
      col.lerp(col2.set(0x4a8a3a), clamp((d - 0.8) * 5, 0, 1) * clamp(t + 0.2, 0, 1));
      col.lerp(col2.set(0xf1f4de), clamp((0.38 * (1 - 0.5 * t) - d) * 6, 0, 1));
    });
    return merge([body], R * 1.04);
  } },
  // ข้าวโพด: yellow cob along +x with a tuft of silk, green husk leaves wrapped around its lower half
  corn: { r: 0.03, rough: 0.6, make() {
    const cob = paint(solid(new THREE.CapsuleGeometry(0.022, 0.1, 6, 16)), (v) => {
      col.set(0xf4cc4c);
      if (Math.sin(Math.atan2(v.z, v.x) * 16) > 0.7 || Math.sin(v.y * 320) > 0.8) col.lerp(col2.set(0xd6a232), 0.6);
    }).rotateZ(-Math.PI / 2);
    const parts = [cob];
    for (let i = 0; i < 7; i++) { const a = i * 0.9; parts.push(flat(rod(V(0.068, 0.002, 0), V(0.1, 0.004 + Math.sin(a) * 0.012, Math.cos(a) * 0.012), 0.0016, 4), i % 2 ? 0xc8925a : 0x8a5a2a)); }
    for (const [a, hex] of [[0, 0x86b04e], [1.15, 0x9cc25e], [-1.15, 0x7aa848]]) parts.push(flat(leaf(0.13, 0.05).rotateY(Math.PI / 2).translate(-0.078, -0.024, 0).rotateX(a), hex));
    parts.push(flat(rod(V(-0.11, 0, 0), V(-0.076, 0, 0), 0.01, 7), 0xb8c27a));
    return merge(parts, 0.025);
  } },
  // ผักบุ้ง: a bundle of hollow stems tied with a red rubber band, leaves at the +x end
  morningGlory: { r: 0.03, rough: 0.6, make() {
    const parts = [];
    for (let i = 0; i < 11; i++) {
      const a = i * 2.39996, rr = 0.014 * Math.sqrt((i + 0.5) / 11), y = Math.sin(a) * rr, z = Math.cos(a) * rr;
      parts.push(flat(rod(V(-0.12, y, z), V(0.08, y * 1.6, z * 1.8), 0.0035), 0x8cbc52));
      for (let k = 0; k < 2; k++) parts.push(flat(leaf(0.046, 0.02).rotateY(Math.PI / 2 + (k ? 0.5 : -0.5) + Math.sin(a) * 0.3).translate(0.06 + k * 0.03, y * 1.8 + 0.004, z * 2.2), k ? 0x3f8a3a : 0x4a9a40));
    }
    parts.push(flat(solid(new THREE.TorusGeometry(0.017, 0.004, 6, 18)).rotateY(Math.PI / 2).translate(-0.07, 0, 0), 0xd8261c));
    return merge(parts, 0.02);
  } },
};

const built = {};
const geometry = (kind) => (built[kind] ??= KINDS[kind].make());
const material = (kind) => mat(0xffffff, { rough: KINDS[kind].rough, env: 0.5, vc: true });
export const radius = (kind) => KINDS[kind].r;

// one item resting at its origin
export function produce(kind) {
  const m = new THREE.Mesh(geometry(kind), material(kind));
  m.castShadow = true;
  return m;
}

// many of one kind in a single draw call; each spot is [x, y, z, yaw, tilt]
export function pile(kind, spots) {
  const m = new THREE.InstancedMesh(geometry(kind), material(kind), spots.length), o = new THREE.Object3D();
  spots.forEach(([x, y, z, yaw = 0, tilt = 0], i) => {
    o.position.set(x, y, z);
    o.rotation.set(tilt, yaw, tilt * 0.6);
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
  });
  m.castShadow = true;
  return m;
}

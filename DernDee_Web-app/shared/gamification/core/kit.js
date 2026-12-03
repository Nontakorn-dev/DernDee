import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Tweens } from './tweens.js';

export const waterTime = { value: 0 };
export function setWaterTime(t) { waterTime.value = t; }

// Hero-object palette. Scenery colours live in each game's backdrop.
export const C = {
  cream: 0xf8f2e7, stone: 0xe8e4da, wood: 0xd3a26e, woodDeep: 0x9a6e47, bamboo: 0xdcc47c,
  leaf: 0x6fc07f, leafDeep: 0x3f9b63, marigold: 0xf4a53c, mango: 0xf8c24b, coral: 0xec6f5f,
  pink: 0xf39ab4, white: 0xffffff, teal: 0x12a597, water: 0x82d2de, terracotta: 0xd9825a,
  gold: 0xe9b949, red: 0xc4473d, navy: 0x2f4a63,
};

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const inv = (a, b, x) => clamp((x - a) / (b - a));
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const ease = (t) => t * t * (3 - 2 * t);
export const easeOutBack = (t) => 1 + 2.4 * Math.pow(t - 1, 3) + 1.4 * Math.pow(t - 1, 2);
export const rad = THREE.MathUtils.degToRad;
export const rand = (a, b) => a + Math.random() * (b - a);
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---------- materials & primitives ----------
let cache = new Map();
export function resetMaterials() { cache = new Map(); }

// cache key from the option values (textures by uuid); only built for shared materials
const keyOf = (kind, hex, o) => kind + (typeof hex === 'object' && hex?.isColor ? hex.getHexString() : hex) + Object.keys(o).sort()
  .map((k) => { const v = o[k]; return k + ':' + (v && v.isTexture ? v.uuid : v && v.isColor ? v.getHexString() : String(v)); }).join(',');

export function mat(hex, o = {}) {
  const key = o.unique ? null : keyOf('s', hex, o);
  if (key && cache.has(key)) return cache.get(key);
  const rough = o.rough ?? 0.6;
  const metal = o.metal ?? 0;
  const m = new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal });
  if (metal < 0.25 && rough >= 0.45 && !o.flat) {
    m.bumpMap = craftGrainTexture();
    m.bumpScale = 0.008;
  }
  if (o.emissive != null) { m.emissive = new THREE.Color(o.emissive); m.emissiveIntensity = o.ei ?? 0.5; }
  if (o.opacity != null) { m.transparent = true; m.opacity = o.opacity; m.depthWrite = o.depthWrite ?? false; }
  if (o.vc) m.vertexColors = true;
  if (o.side) m.side = THREE.DoubleSide;
  if (o.env != null) m.envMapIntensity = o.env;
  if (key) cache.set(key, m);
  return m;
}

// unlit colour; `glow` > 1 pushes it past the bloom threshold
export function basic(hex, o = {}) {
  const key = o.unique ? null : keyOf('b', hex, o);
  if (key && cache.has(key)) return cache.get(key);
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(o.glow ?? 1) });
  if (o.opacity != null) { m.transparent = true; m.opacity = o.opacity; m.depthWrite = false; }
  if (o.additive) { m.blending = THREE.AdditiveBlending; m.transparent = true; m.depthWrite = false; }
  if (o.side) m.side = THREE.DoubleSide;
  if (o.map) m.map = o.map;
  if (key) cache.set(key, m);
  return m;
}

const shade = (m, cast = true, receive = true) => { m.castShadow = cast; m.receiveShadow = receive; return m; };
export const rbox = (w, h, d, r, hex, o) => shade(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2, h / 2, d / 2)), mat(hex, o)));
export const cyl = (rt, rb, h, hex, o, seg = 32) => shade(new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat(hex, o)));
export const ball = (r, hex, o, seg = 32) => shade(new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.round(seg * 0.7)), mat(hex, o)));
export const cone = (r, h, hex, o, seg = 24) => shade(new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), mat(hex, o)));
export const torus = (r, t, hex, o, arc = Math.PI * 2) => shade(new THREE.Mesh(new THREE.TorusGeometry(r, t, 16, 72, arc), mat(hex, o)), false, false);
export const lathe = (pts, hex, o, seg = 48) => shade(new THREE.Mesh(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg), mat(hex, o)));
export function group(...kids) { const g = new THREE.Group(); kids.forEach((k) => k && g.add(k)); return g; }
export function cylBetween(a, b, r, hex, o) {
  const d = b.clone().sub(a), len = d.length();
  const c = cyl(r * 0.85, r, len, hex, o, 14);
  c.position.copy(a).add(b).multiplyScalar(0.5);
  c.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
  return c;
}

function radialTexture(stops) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  stops.forEach(([k, col]) => grd.addColorStop(k, col));
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// one shared soft-glow texture (a new 256² canvas per halo used to hitch every success)
let glowTex = null;
export const glowTexture = () => {
  if (!glowTex) {
    glowTex = radialTexture([[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,.55)'], [0.6, 'rgba(255,255,255,.12)'], [1, 'rgba(255,255,255,0)']]);
    glowTex.userData = { shared: true };
  }
  return glowTex;
};

// subtle tactile paper/clay micro-grain shared across all matte diorama props (0 network cost)
let grainTex = null;
function craftGrainTexture() {
  if (grainTex) return grainTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const img = g.createImageData(128, 128);
  const d = img.data;
  let s = 1337;
  for (let i = 0; i < d.length; i += 4) {
    s = (s * 16807) % 2147483647;
    const v = 114 + (s % 28);
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  // soft horizontal fiber wisps for handcrafted paper-cut feel
  g.fillStyle = 'rgba(255,255,255,0.08)';
  for (let y = 0; y < 128; y += 5) {
    g.fillRect((y * 19) % 90, y, 28, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  t.userData = { shared: true };
  grainTex = t;
  return t;
}

// soft feathered sunbeams behind cfg.sun (single shared texture, 0 extra render pass)
let sunbeamTex = null;
function sunbeamTexture() {
  if (sunbeamTex) return sunbeamTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.translate(128, 128);
  const rays = 12;
  for (let i = 0; i < rays; i++) {
    g.save();
    g.rotate((i / rays) * Math.PI * 2);
    const grd = g.createLinearGradient(0, 0, 0, 126);
    grd.addColorStop(0, 'rgba(255,248,225,0.55)');
    grd.addColorStop(0.45, 'rgba(255,240,200,0.16)');
    grd.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(-14, 126);
    g.lineTo(14, 126);
    g.closePath();
    g.fill();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.userData = { shared: true };
  sunbeamTex = t;
  return t;
}

// soft glow sprite (camera-facing disc) for suns, lanterns and bulbs
export function halo(hex, r, opacity = 0.6) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(r, 48), basic(hex, { map: glowTexture(), additive: true, opacity, unique: true }));
  m.renderOrder = 2;
  return m;
}

function envTexture(sky, groundHex) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  const hex = (h) => '#' + new THREE.Color(h).getHexString();
  const grd = g.createLinearGradient(0, 0, 0, 128);
  grd.addColorStop(0, hex(sky[0])); grd.addColorStop(0.42, hex(sky[1])); grd.addColorStop(0.5, hex(sky[2])); grd.addColorStop(0.56, hex(groundHex)); grd.addColorStop(1, hex(groundHex));
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 128);
  const s = g.createRadialGradient(60, 34, 0, 60, 34, 34);
  s.addColorStop(0, 'rgba(255,250,235,1)'); s.addColorStop(1, 'rgba(255,250,235,0)');
  g.fillStyle = s;
  g.fillRect(0, 0, 256, 128);
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------- paper-cut silhouettes for the scenery layers ----------
const ridgeY = (L, x) => L.y + L.amp * (0.6 * Math.sin(x * L.freq + L.seed) + 0.3 * Math.sin(x * L.freq * 2.3 + L.seed * 1.7) + 0.1 * Math.sin(x * L.freq * 5.3 + L.seed * 2.9));

function poly(pts) { const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath(); return s; }
function circle(x, y, r) { const s = new THREE.Shape(); s.absarc(x, y, r, 0, Math.PI * 2, false); return s; }
function ellipse(x, y, rx, ry, rot = 0) { const s = new THREE.Shape(); s.absellipse(x, y, rx, ry, 0, Math.PI * 2, false, rot); return s; }

// deterministic jitter so every silhouette is irregular but stable
const seeded = (seed) => { let v = Math.abs(Math.sin(seed * 12.9898 + 78.233)) * 43758.5453; return () => { v = (v * 9301 + 49297) % 233280; return v / 233280; }; };

// a tapered, gently curving leaf or blade along a quadratic spine
function blade(x0, y0, ang, len, droop, w, tip = 0.15) {
  const ex = x0 + Math.cos(ang) * len, ey = y0 + Math.sin(ang) * len - droop;
  const cx = x0 + Math.cos(ang) * len * 0.55, cy = y0 + Math.sin(ang) * len * 0.55 + droop * 0.2;
  const N = 12, up = [], dn = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = 1 - t;
    const px = a * a * x0 + 2 * a * t * cx + t * t * ex, py = a * a * y0 + 2 * a * t * cy + t * t * ey;
    const tx = 2 * a * (cx - x0) + 2 * t * (ex - cx), ty = 2 * a * (cy - y0) + 2 * t * (ey - cy), tl = Math.hypot(tx, ty) || 1;
    const wd = w * Math.pow(Math.sin(Math.PI * Math.min(1, t * (1 - tip) + tip * 0.5 + 0.02)), 0.75) * (1 - t * 0.35);
    up.push([px - (ty / tl) * wd, py + (tx / tl) * wd]);
    dn.push([px + (ty / tl) * wd, py - (tx / tl) * wd]);
  }
  return poly(up.concat(dn.reverse()));
}

// trunk polygon along a slight curve, tapering to the top
function trunk(x, y, h, w0, w1, lean = 0) {
  const pts = [], back = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8, px = x + lean * t * t, py = y - 0.3 + (h + 0.3) * t, w = w0 + (w1 - w0) * t;
    pts.push([px - w / 2, py]); back.push([px + w / 2, py]);
  }
  return poly(pts.concat(back.reverse()));
}

const DECO = {
  // broadleaf tree: forked trunk and an irregular, cloud-like crown
  tree(x, y, s) {
    const r = seeded(x * 3.1 + s);
    const out = [trunk(x, y, 0.75 * s, 0.13 * s, 0.07 * s), blade(x, y + 0.45 * s, 2.2, 0.42 * s, -0.05 * s, 0.035 * s), blade(x, y + 0.5 * s, 0.9, 0.4 * s, -0.04 * s, 0.032 * s)];
    [[0, 1.12, 0.44], [-0.4, 0.98, 0.34], [0.42, 1.0, 0.36], [-0.18, 1.38, 0.34], [0.22, 1.4, 0.32], [-0.64, 0.8, 0.22], [0.66, 0.82, 0.24], [0.02, 0.86, 0.32], [0.04, 1.62, 0.2], [-0.42, 1.24, 0.24], [0.46, 1.24, 0.24]]
      .forEach(([dx, dy, rr]) => out.push(circle(x + (dx + (r() - 0.5) * 0.1) * s, y + (dy + (r() - 0.5) * 0.08) * s, rr * s * (0.88 + r() * 0.24))));
    return out;
  },
  // rain tree (จามจุรี): short trunk, spreading limbs, wide umbrella crown
  raintree(x, y, s) {
    const r = seeded(x * 1.7 + s);
    const out = [trunk(x, y, 0.55 * s, 0.2 * s, 0.13 * s), blade(x, y + 0.5 * s, 2.5, 0.75 * s, -0.12 * s, 0.05 * s), blade(x, y + 0.5 * s, 0.65, 0.75 * s, -0.12 * s, 0.05 * s), blade(x, y + 0.5 * s, 1.5, 0.55 * s, 0, 0.04 * s)];
    for (let i = 0; i < 11; i++) {
      const u = i / 10 - 0.5;
      out.push(ellipse(x + u * 2.5 * s + (r() - 0.5) * 0.1 * s, y + (1.12 + Math.cos(u * Math.PI) * 0.32 + (r() - 0.5) * 0.06) * s, (0.38 + r() * 0.12) * s, (0.24 + r() * 0.08) * s));
    }
    out.push(ellipse(x, y + 1.38 * s, 1.0 * s, 0.32 * s));
    return out;
  },
  bush(x, y, s) {
    const r = seeded(x * 5.3 + s);
    const out = [poly([[x - 0.62 * s, y - 0.3], [x + 0.62 * s, y - 0.3], [x + 0.62 * s, y + 0.05 * s], [x - 0.62 * s, y + 0.05 * s]])];
    [[0, 0.28, 0.32], [-0.36, 0.16, 0.26], [0.38, 0.17, 0.27], [-0.62, 0.06, 0.16], [0.62, 0.07, 0.17], [-0.15, 0.4, 0.2], [0.18, 0.38, 0.22]]
      .forEach(([dx, dy, rr]) => out.push(circle(x + dx * s, y + dy * s, rr * s * (0.9 + r() * 0.2))));
    return out;
  },
  // coconut palm: curved trunk, arching fronds
  palm(x, y, s) {
    const r = seeded(x * 2.3 + s), lean = (r() - 0.4) * 0.5 * s, h = 2.0 * s;
    const tx = x + lean, ty = y + h;
    const out = [trunk(x, y, h, 0.09 * s, 0.055 * s, lean)];
    [[0.15, 0.95, 0.55], [0.45, 0.9, 0.35], [0.8, 0.85, 0.2], [1.25, 0.85, 0.22], [1.6, 0.9, 0.36], [2.0, 0.95, 0.55], [2.6, 0.75, 0.42], [-0.35, 0.8, 0.45], [1.05, 0.55, 0.05]]
      .forEach(([a, len, droop]) => out.push(blade(tx, ty, a + (r() - 0.5) * 0.1, len * s, droop * s, 0.075 * s)));
    out.push(circle(tx - 0.05 * s, ty - 0.06 * s, 0.07 * s), circle(tx + 0.06 * s, ty - 0.08 * s, 0.07 * s));
    return out;
  },
  bamboo(x, y, s) {
    const r = seeded(x * 4.1 + s), out = [];
    for (let i = 0; i < 6; i++) {
      const bx = x + (i - 2.5) * 0.09 * s, h = (1.5 + r() * 0.7) * s, lean = (i - 2.5) * 0.12 * s;
      out.push(trunk(bx, y, h, 0.05 * s, 0.035 * s, lean));
      for (let k = 0; k < 7; k++) {
        const t = 0.45 + k * 0.08, px = bx + lean * t * t, py = y + h * t, side = k % 2 ? 1 : -1;
        out.push(blade(px, py, side > 0 ? 0.35 + r() * 0.3 : Math.PI - 0.35 - r() * 0.3, 0.3 * s, 0.12 * s, 0.035 * s));
      }
    }
    return out;
  },
  banana(x, y, s) {
    const r = seeded(x * 6.7 + s);
    const out = [trunk(x, y, 0.7 * s, 0.14 * s, 0.1 * s)];
    [[0.5, 0.95, 0.35], [1.0, 0.85, 0.1], [1.5, 0.9, 0.1], [2.2, 0.95, 0.4], [2.75, 0.8, 0.5], [0.05, 0.75, 0.45]]
      .forEach(([a, len, droop]) => out.push(blade(x, y + 0.68 * s, a + (r() - 0.5) * 0.15, len * s, droop * s, 0.15 * s, 0.05)));
    return out;
  },
  // Thai stupa (เจดีย์): stepped base, bell, rings and a tall spire
  chedi(x, y, s) {
    return [poly([[x - 0.7 * s, y - 0.2], [x + 0.7 * s, y - 0.2], [x + 0.7 * s, y + 0.18 * s], [x + 0.55 * s, y + 0.18 * s], [x + 0.55 * s, y + 0.34 * s], [x + 0.42 * s, y + 0.34 * s], [x + 0.42 * s, y + 0.5 * s], [x - 0.42 * s, y + 0.5 * s], [x - 0.42 * s, y + 0.34 * s], [x - 0.55 * s, y + 0.34 * s], [x - 0.55 * s, y + 0.18 * s], [x - 0.7 * s, y + 0.18 * s]]),
      ellipse(x, y + 0.78 * s, 0.42 * s, 0.42 * s),
      poly([[x - 0.12 * s, y + 1.1 * s], [x + 0.12 * s, y + 1.1 * s], [x + 0.02 * s, y + 2.4 * s], [x - 0.02 * s, y + 2.4 * s]])];
  },
  // temple hall (วิหาร): stacked gables with curling chofa finials
  wat(x, y, s) {
    const out = [poly([[x - 0.9 * s, y - 0.2], [x + 0.9 * s, y - 0.2], [x + 0.9 * s, y + 0.55 * s], [x - 0.9 * s, y + 0.55 * s]])];
    [[1.25, 0.55, 0.62], [0.95, 0.95, 0.55], [0.62, 1.32, 0.5]].forEach(([w, b, h]) => {
      out.push(poly([[x - w * s, y + b * s], [x + w * s, y + b * s], [x, y + (b + h) * s]]));
      for (const sx of [-1, 1]) out.push(poly([[x + sx * w * s, y + b * s], [x + sx * (w + 0.1) * s, y + (b + 0.12) * s], [x + sx * (w + 0.13) * s, y + (b + 0.24) * s], [x + sx * (w + 0.04) * s, y + (b + 0.08) * s]]));
    });
    out.push(poly([[x - 0.04 * s, y + 1.75 * s], [x + 0.04 * s, y + 1.75 * s], [x + 0.08 * s, y + 2.05 * s], [x + 0.02 * s, y + 1.95 * s]]));
    return out;
  },
  stilt(x, y, s) {
    const out = [];
    for (const dx of [-0.45, 0, 0.45]) out.push(poly([[x + (dx - 0.03) * s, y - 0.3], [x + (dx + 0.03) * s, y - 0.3], [x + (dx + 0.03) * s, y + 0.5 * s], [x + (dx - 0.03) * s, y + 0.5 * s]]));
    out.push(poly([[x - 0.55 * s, y + 0.5 * s], [x + 0.55 * s, y + 0.5 * s], [x + 0.55 * s, y + 1.0 * s], [x - 0.55 * s, y + 1.0 * s]]));
    out.push(poly([[x - 0.75 * s, y + 0.95 * s], [x + 0.75 * s, y + 0.95 * s], [x, y + 1.55 * s]]));
    return out;
  },
  stall(x, y, s) {
    const out = [poly([[x - 0.8 * s, y - 0.2], [x + 0.8 * s, y - 0.2], [x + 0.8 * s, y + 0.55 * s], [x - 0.8 * s, y + 0.55 * s]])];
    for (const dx of [-0.75, 0.75]) out.push(poly([[x + (dx - 0.03) * s, y + 0.5 * s], [x + (dx + 0.03) * s, y + 0.5 * s], [x + (dx + 0.03) * s, y + 1.25 * s], [x + (dx - 0.03) * s, y + 1.25 * s]]));
    out.push(poly([[x - 0.95 * s, y + 1.2 * s], [x + 0.95 * s, y + 1.2 * s], [x + 0.75 * s, y + 1.5 * s], [x - 0.75 * s, y + 1.5 * s]]));
    for (let i = 0; i < 6; i++) out.push(circle(x - 0.8 * s + i * 0.32 * s, y + 1.2 * s, 0.16 * s));
    return out;
  },
  ferris(x, y, s) {
    const R = 1.25 * s, cy = y + R + 0.35 * s;
    const ring = new THREE.Shape(); ring.absarc(x, cy, R, 0, Math.PI * 2, false);
    const hole = new THREE.Path(); hole.absarc(x, cy, R - 0.06 * s, 0, Math.PI * 2, true);
    ring.holes.push(hole);
    const out = [ring, poly([[x - 0.05 * s, cy], [x + 0.05 * s, cy], [x + 0.7 * s, y - 0.2], [x + 0.6 * s, y - 0.2]]), poly([[x - 0.05 * s, cy], [x + 0.05 * s, cy], [x - 0.6 * s, y - 0.2], [x - 0.7 * s, y - 0.2]])];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI;
      const dx = Math.cos(a) * R, dy = Math.sin(a) * R, nx = -Math.sin(a) * 0.02 * s, ny = Math.cos(a) * 0.02 * s;
      out.push(poly([[x - dx + nx, cy - dy + ny], [x + dx + nx, cy + dy + ny], [x + dx - nx, cy + dy - ny], [x - dx - nx, cy - dy - ny]]));
    }
    return out;
  },
};

// short grass blades along a layer's ridge line (paper-cut meadow edge)
function fringe(Lc) {
  if (!Lc.fringe) return [];
  const r = seeded(Lc.seed * 7.7), out = [];
  for (let x = -11; x < 11; x += 0.06 + r() * 0.05) {
    const y = ridgeY(Lc, x) - 0.02, h = (0.06 + r() * 0.13) * (Lc.fringe === true ? 1 : Lc.fringe), lean = (r() - 0.5) * 0.08;
    out.push(poly([[x - 0.022, y], [x + 0.022, y], [x + lean, y + h]]));
  }
  return out;
}

// outlines of one scenery layer (ridge + silhouettes) as 2D point lists, for the hub's card art
export function layerOutlines(Lc, x0 = -8, x1 = 8) {
  const ridge = [[x0, -2]];
  for (let i = 0; i <= 80; i++) { const x = x0 + (i / 80) * (x1 - x0); ridge.push([x, ridgeY(Lc, x)]); }
  ridge.push([x1, -2]);
  const out = [ridge];
  (Lc.deco || []).forEach(([kind, x, sc = 1]) => DECO[kind](x, ridgeY(Lc, x), sc).forEach((shape) => {
    const pts = shape.getPoints(10).map((p) => [p.x, p.y]);
    out.push(pts);
    shape.holes.forEach((hole) => out.push({ hole: hole.getPoints(10).map((p) => [p.x, p.y]) }));
  }));
  return out;
}

// ---------- scene: sky, light, scenery layers, ground, atmosphere ----------
// cfg = { sky:[top,mid,horizon], ground, layers:[{z,y,amp,freq,seed,color,deco:[[kind,x,scale]]}],
//         sun:{x,y,z,r,color}, stars, motes:{color,n,glow}, light:{hemi,key,keyI,rim,rimI,dir}, fov }
export function createScene(cfg) {
  resetMaterials();
  const scene = new THREE.Scene();
  const sky = cfg.sky.map((h) => ({ value: new THREE.Color(h) }));
  const skyMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { uSky0: sky[0], uSky1: sky[1], uSky2: sky[2] },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.9999, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSky0;
      uniform vec3 uSky1;
      uniform vec3 uSky2;
      varying vec2 vUv;
      void main() {
        float y = vUv.y;
        vec3 col = mix(mix(uSky2, uSky1, smoothstep(0.0, 0.5, y)), uSky0, smoothstep(0.45, 1.0, y));
        float vig = mix(0.91, 1.0, smoothstep(0.88, 0.24, length(vUv - 0.5)));
        gl_FragColor = vec4(col * vig, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const skyMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), skyMat);
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -1000;
  scene.add(skyMesh);
  scene.environment = envTexture(cfg.sky, cfg.ground ?? cfg.sky[2]);
  scene.environmentIntensity = cfg.env ?? 0.55;

  const L = cfg.light || {};
  const hemi = new THREE.HemisphereLight(L.sky ?? cfg.sky[1], L.ground ?? cfg.ground ?? 0x888888, L.hemi ?? 1.15);
  const key = new THREE.DirectionalLight(L.key ?? 0xfff2df, L.keyI ?? 1.7);
  key.position.set(...(L.dir ?? [-4, 7, 7]));
  key.castShadow = true;
  const shadowSize = 1024;
  key.shadow.mapSize.set(shadowSize, shadowSize);
  Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -3, near: 1, far: 30 });
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  const rim = new THREE.DirectionalLight(L.rim ?? 0xfff0dc, L.rimI ?? 0.8);
  rim.position.set(3, 4, -6);
  scene.add(hemi, key, key.target, rim);

  let ground = null;
  if (cfg.ground != null) {
    // soft "stage light" on the ground: brighter under the hero, seamlessly extending past every portrait camera
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const g2 = c.getContext('2d'), base = new THREE.Color(cfg.ground);
    const css = (col) => '#' + col.getHexString();
    const grd = g2.createRadialGradient(256, 62, 0, 256, 62, 260);
    grd.addColorStop(0, css(base.clone().offsetHSL(0, 0, 0.06)));
    grd.addColorStop(0.28, css(base));
    grd.addColorStop(1, css(base.clone().offsetHSL(0, 0.02, -0.09)));
    g2.fillStyle = grd;
    g2.fillRect(0, 0, 512, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const gm = new THREE.MeshStandardMaterial({ map: tex, roughness: 1 });
    gm.envMapIntensity = 0.2;
    ground = new THREE.Mesh(new THREE.PlaneGeometry(160, 100), gm);
    ground.rotation.x = -Math.PI / 2;
    ground.position.z = 26;
    ground.receiveShadow = true;
    scene.add(ground);
  }

  const layers = (cfg.layers || []).map((Lc) => {
    const w = 140;
    const ridge = new THREE.Shape();
    ridge.moveTo(-w / 2, -36);
    for (let i = 0; i <= 240; i++) { const x = -w / 2 + (i / 240) * w; ridge.lineTo(x, ridgeY(Lc, x)); }
    ridge.lineTo(w / 2, -36);
    ridge.closePath();
    const shapes = [ridge, ...fringe(Lc)];
    (Lc.deco || []).forEach(([kind, x, s = 1]) => shapes.push(...DECO[kind](x, ridgeY(Lc, x), s)));
    // soft mist pooling at the foot of each layer gives the painted depth
    const top = { value: new THREE.Color(Lc.color) }, haze = { value: new THREE.Color(Lc.haze ?? cfg.sky[2]) };
    const lm = new THREE.ShaderMaterial({
      uniforms: {
        uTop: top,
        uHaze: haze,
        uEdge0: { value: Lc.y - (Lc.mist ?? 1.5) },
        uEdge1: { value: Lc.y - 0.05 },
        uMistAmt: { value: Lc.mistAmt ?? 0.55 },
      },
      vertexShader: /* glsl */ `
        varying float vLocalY;
        void main() {
          vLocalY = position.y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop;
        uniform vec3 uHaze;
        uniform float uEdge0;
        uniform float uEdge1;
        uniform float uMistAmt;
        varying float vLocalY;
        void main() {
          float k = (1.0 - smoothstep(uEdge0, uEdge1, vLocalY)) * uMistAmt;
          gl_FragColor = vec4(mix(uTop, uHaze, k), 1.0);
          #include <colorspace_fragment>
        }
      `,
    });
    const m = new THREE.Mesh(new THREE.ShapeGeometry(shapes, 8), lm);
    m.userData = { top, haze };
    m.position.z = Lc.z;
    scene.add(m);
    // a fairground wheel gets its ring of warm glowing lights
    (Lc.deco || []).filter(([k]) => k === 'ferris').forEach(([, x, s = 1]) => {
      const R = 1.25 * s, cy = ridgeY(Lc, x) + R + 0.35 * s;
      const bm = basic(0xffe09a, { glow: 1.4, unique: true });
      const gm = basic(0xffd27a, { map: glowTexture(), additive: true, opacity: 0.6, unique: true });
      const bGeo = new THREE.CircleGeometry(0.06 * s, 10);
      const gGeo = new THREE.PlaneGeometry(0.36 * s, 0.36 * s);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const bx = x + Math.cos(a) * R, by = cy + Math.sin(a) * R;
        const b = new THREE.Mesh(bGeo, bm);
        b.position.set(bx, by, Lc.z + 0.03);
        const gl = new THREE.Mesh(gGeo, gm);
        gl.position.set(bx, by, Lc.z + 0.02);
        scene.add(gl, b);
      }
    });
    return m;
  });

  let front = null;
  if (cfg.front) {
    // foreground grass clumps with a few flower heads, framing the bottom corners
    const F = cfg.front, shapes = [];
    for (const [x, y, sc] of F.leaves) {
      const r = seeded(x * 9.1), dir = x < 0 ? 1 : -1;
      for (let i = 0; i < 22; i++) {
        const a = Math.PI / 2 + dir * (-0.9 + (i / 21) * 1.6) + (r() - 0.5) * 0.15;
        shapes.push(blade(x + (r() - 0.5) * 0.5 * sc, y, a, (0.55 + r() * 0.6) * sc, (0.05 + r() * 0.2) * sc, 0.035 * sc));
      }
    }
    const fm = new THREE.Mesh(new THREE.ShapeGeometry(shapes, 6), basic(F.color, { unique: true }));
    fm.position.z = F.z ?? 4.2;
    scene.add(fm);
    front = fm;
  }

  // flat paper clouds drifting slowly across the sky with gentle vertical bob
  const clouds = (cfg.clouds || []).map(([x, y, z, sc]) => {
    const shapes = [poly([[-0.7, -0.25], [0.7, -0.25], [0.7, -0.05], [-0.7, -0.05]]), circle(0, 0.05, 0.3), circle(-0.45, -0.02, 0.23), circle(0.46, -0.01, 0.24), circle(-0.16, 0.25, 0.28), circle(0.2, 0.22, 0.27)];
    const c = new THREE.Mesh(new THREE.ShapeGeometry(shapes, 8), basic(cfg.cloudColor ?? 0xffffff, { opacity: 0.9, unique: true }));
    c.position.set(x, y, z);
    c.scale.setScalar(sc);
    c.userData = { y0: y };
    scene.add(c);
    return c;
  });

  // graceful distant paper birds gliding across daytime skies
  const birds = [];
  if (!cfg.stars && clouds.length > 0) {
    const birdMat = basic(new THREE.Color(cfg.sky[0]).lerp(new THREE.Color(0x1e3a4c), 0.52), { opacity: 0.55, side: true, unique: true });
    const wingGeo = new THREE.ShapeGeometry(poly([[0, 0], [0.22, 0.06], [0.36, -0.02], [0.16, -0.05]]), 2);
    for (let i = 0; i < 3; i++) {
      const b = group();
      const wingR = new THREE.Mesh(wingGeo, birdMat);
      const wingL = new THREE.Mesh(wingGeo, birdMat);
      wingL.scale.x = -1;
      b.add(wingR, wingL);
      const y0 = 3.2 + i * 1.15;
      b.position.set(-10 + i * 7.5, y0, -18 - i * 2.5);
      b.scale.setScalar(0.75 + i * 0.14);
      b.userData = { wingR, wingL, y0, speed: 0.42 + i * 0.09, phase: i * 2.1 };
      scene.add(b);
      birds.push(b);
    }
  }

  let sun = null;
  let sunBeams = null;
  if (cfg.sun) {
    const s = cfg.sun;
    sun = group();
    // soft rotating golden sunbeams behind the sun disc (1 shared texture, 0 extra pass)
    sunBeams = new THREE.Mesh(
      new THREE.PlaneGeometry(s.r * 9.5, s.r * 9.5),
      basic(s.haloColor ?? s.color, { map: sunbeamTexture(), additive: true, opacity: 0.24, unique: true }),
    );
    sunBeams.position.z = -0.18;
    // kept just under white so the disc reads as a warm sun, not a blown-out hole
    const disc = new THREE.Mesh(new THREE.CircleGeometry(s.r, 64), basic(new THREE.Color(s.color).lerp(new THREE.Color(0xffd89a), 0.25), { glow: Math.min(s.glow ?? 1, 0.97), unique: true }));
    const h = halo(s.haloColor ?? s.color, s.r * 3.8, Math.min(s.halo ?? 0.32, 0.32));
    h.position.z = -0.1;
    sun.add(sunBeams, h, disc);
    sun.position.set(s.x, s.y, s.z ?? -30);
    sun.userData = { disc, halo: h, beams: sunBeams };
    scene.add(sun);
  }

  let stars = null;
  let starMeta = null;
  if (cfg.stars) {
    const n = 160;
    stars = new THREE.InstancedMesh(new THREE.CircleGeometry(0.055, 6), basic(0xfff9e8, { opacity: 0.9 }), n);
    starMeta = [];
    const o = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      const px = rand(-34, 34), py = rand(3, 22), sc = rand(0.45, 1.5), ph = rand(0, 6.28), sp = rand(1.1, 2.8);
      starMeta.push({ px, py, sc, ph, sp });
      o.position.set(px, py, -38);
      o.scale.setScalar(sc);
      o.updateMatrix();
      stars.setMatrixAt(i, o.matrix);
    }
    scene.add(stars);
  }

  const motes = cfg.motes ? new Motes(scene, cfg.motes) : null;
  const starDummy = new THREE.Object3D();

  return {
    scene, sky, hemi, key, rim, ground, layers, sun, motes, front,
    update(dt, t) {
      motes?.update(dt, t);
      clouds.forEach((c, i) => {
        c.position.x += dt * (0.08 + i * 0.02);
        c.position.y = c.userData.y0 + Math.sin(t * 0.45 + i * 1.7) * 0.06;
        if (c.position.x > 16) c.position.x = -16;
      });
      if (front) {
        front.rotation.z = Math.sin(t * 1.05) * 0.011;
        front.position.x = Math.sin(t * 0.72) * 0.028;
      }
      if (sunBeams) {
        sunBeams.rotation.z = t * 0.055;
        sunBeams.material.opacity = 0.2 + Math.sin(t * 0.9) * 0.04;
      }
      if (birds.length) {
        for (const b of birds) {
          const d = b.userData;
          b.position.x += dt * d.speed;
          if (b.position.x > 15) b.position.x = -15;
          b.position.y = d.y0 + Math.sin(t * 1.1 + d.phase) * 0.14;
          const flap = Math.sin(t * 5.2 + d.phase) * 0.52;
          d.wingR.rotation.z = flap;
          d.wingL.rotation.z = -flap;
        }
      }
      if (stars && starMeta) {
        for (let i = 0; i < starMeta.length; i++) {
          const m = starMeta[i];
          const tw = 0.55 + 0.45 * Math.sin(t * m.sp + m.ph);
          starDummy.position.set(m.px, m.py, -38);
          starDummy.scale.setScalar(m.sc * tw);
          starDummy.updateMatrix();
          stars.setMatrixAt(i, starDummy.matrix);
        }
        stars.instanceMatrix.needsUpdate = true;
      }
    },
  };
}

// drifting pollen by day, fireflies at night
export class Motes {
  constructor(scene, { color = 0xfff6d8, n = 22, glow = 1.15, box = [-5, 5, 0.3, 3.8, -3.5, -0.8], blink = false, size = 0.014 } = {}) {
    this.items = [];
    this.box = box;
    this.blink = blink;
    const geo = new THREE.CircleGeometry(size, 10);
    const m = basic(color, { glow, additive: true, opacity: 0.7, unique: true });
    this.mesh = new THREE.InstancedMesh(geo, m, n);
    for (let i = 0; i < n; i++) this.items.push({ p: V(rand(box[0], box[1]), rand(box[2], box[3]), rand(box[4], box[5])), ph: rand(0, 6.28), sp: rand(0.05, 0.16), s: rand(0.6, 1.5) });
    this.o = new THREE.Object3D();
    scene.add(this.mesh);
  }
  update(dt, t) {
    const b = this.box;
    this.items.forEach((it, i) => {
      it.p.y += it.sp * dt;
      it.p.x += Math.sin(t * 0.6 + it.ph) * dt * 0.12;
      if (it.p.y > b[3]) it.p.y = b[2];
      this.o.position.copy(it.p);
      const k = this.blink ? Math.max(0, Math.sin(t * 1.8 + it.ph * 3)) : 1;
      this.o.scale.setScalar(it.s * (0.5 + 0.5 * k));
      this.o.updateMatrix();
      this.mesh.setMatrixAt(i, this.o.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ---------- the shared interaction grammar ----------
// A Track is the in-world meter, kept quiet on purpose: a hairline rail from HOME (u=0)
// to the end (u=1) that lights up behind the moving object like a progress bar, a soft
// marigold TARGET stroke between lo and hi, and a small home dot that only calls for
// attention when it is time to come back.
export class Track {
  constructor(scene, at, { lo = 0.6, hi = 0.85, color = C.marigold, rail = 0.012, width = 0.034, home = true, samples = 64 } = {}) {
    this.at = at;
    this.width = width;
    this.base = new THREE.Color(color);
    this.g = new THREE.Group();
    scene.add(this.g);

    const pts = Array.from({ length: samples + 1 }, (_, i) => at(i / samples));
    this.prog = { value: 0 };
    this.railK = { value: 1 };
    const rm = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uProg: this.prog, uRailK: this.railK },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uProg;
        uniform float uRailK;
        varying vec2 vUv;
        void main() {
          float lit = 1.0 - smoothstep(uProg - 0.004, uProg + 0.004, vUv.x);
          vec3 col = mix(vec3(1.0, 1.0, 1.0), vec3(1.0, 0.96, 0.86), lit);
          float alpha = mix(0.26, 0.92, lit) * uRailK;
          gl_FragColor = vec4(col, alpha);
          #include <colorspace_fragment>
        }
      `,
    });
    this.railMat = rm;
    this.rail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), samples * 2, rail, 8, false), rm);
    this.rail.renderOrder = 3;
    this.g.add(this.rail);

    if (home) {
      this.home = new THREE.Group();
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.035, 24), basic(0xffffff, { opacity: 0.9, unique: true }));
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.007, 8, 48), basic(0xffffff, { opacity: 0.7, unique: true }));
      this.home.add(dot, ring);
      this.home.userData = { dot, ring };
      this.home.position.copy(at(0));
      this.home.renderOrder = 3;
      this.g.add(this.home);
    }
    this.bandMat = basic(color, { glow: 1.45, unique: true });
    this.bandHaloMat = basic(0xffe9a6, { opacity: 0, additive: true, unique: true });
    this.setBand(lo, hi);
    this.pos = 0;
  }

  setBand(lo, hi) {
    if (this.band) { this.g.remove(this.band); this.band.traverse((m) => m.geometry?.dispose()); }
    const pts = Array.from({ length: 25 }, (_, i) => this.at(lo + ((hi - lo) * i) / 24));
    const curve = new THREE.CatmullRomCurve3(pts);
    const band = new THREE.Group();
    band.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 48, this.width, 14, false), this.bandMat));
    for (const p of [pts[0], pts[24]]) { const cap = new THREE.Mesh(new THREE.SphereGeometry(this.width, 14, 10), this.bandMat); cap.position.copy(p); band.add(cap); }
    const haloTube = new THREE.Mesh(new THREE.TubeGeometry(curve, 36, this.width * 2.1, 10, false), this.bandHaloMat);
    haloTube.renderOrder = 3;
    band.add(haloTube);
    band.renderOrder = 4;
    this.band = band;
    this.g.add(band);
    this.lo = lo; this.hi = hi;
  }

  // fade an inactive track (e.g. the drum that is not up next)
  dim(on) {
    this.dimmed = on;
    this.band.visible = !on;
    this.railK.value = on ? 0.35 : 1;
    if (this.home) this.home.visible = !on;
  }

  // pos: where the object is along the track (0..1); near: approach 0..1; hit: inside the band;
  // home: it is time to come back, so the home dot pulses
  update(dt, t, { pos = this.pos, near = 0, hit = false, home = false, visible = true } = {}) {
    this.g.visible = visible;
    this.pos = pos;
    this.prog.value = damp(this.prog.value, Math.max(0, Math.min(1, pos)), 14, dt);
    if (this.dimmed) return;
    const p = 0.5 + Math.sin(t * 3.6) * 0.5;
    this.bandMat.color.copy(this.base).multiplyScalar(hit ? 1.55 + p * 0.25 : 1.15 + near * 0.25 + p * 0.06);
    this.bandHaloMat.opacity = damp(this.bandHaloMat.opacity, hit ? 0.36 + p * 0.22 : near * 0.14, 10, dt);
    if (this.home) {
      const { dot, ring } = this.home.userData;
      dot.material.opacity = home ? 0.75 + p * 0.25 : 0.55;
      ring.material.opacity = home ? 0.5 + p * 0.5 : 0.35;
      ring.scale.setScalar(home ? 1 + p * 0.45 : 1);
    }
  }
}

// ---------- effects ----------
function starParticleGeometry() {
  const s = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const r = i % 2 === 0 ? 0.065 : 0.024;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

export class Burst {
  constructor(scene, n = 140) {
    this.items = [];
    const petalGeo = new THREE.CircleGeometry(0.044, 8);
    const starGeo = starParticleGeometry();
    const palette = [C.marigold, 0xffd86b, 0xffffff, C.pink, 0x6ee7d8, 0xc7b2f2];
    for (let i = 0; i < n; i++) {
      const isStar = i % 3 === 0;
      const m = new THREE.Mesh(
        isStar ? starGeo : petalGeo,
        basic(palette[i % palette.length], { glow: isStar ? 1.35 : 1.1, side: true }),
      );
      m.visible = false;
      scene.add(m);
      this.items.push({ m, v: V(), life: 0, max: 1, spin: V(), isStar });
    }
    this.i = 0;
  }
  emit(pos, count = 34, { speed = 2.3, up = 2.7 } = {}) {
    for (let k = 0; k < count; k++) {
      const p = this.items[this.i++ % this.items.length];
      p.m.position.copy(pos);
      const a = Math.random() * Math.PI * 2, s = speed * (0.4 + Math.random() * 0.65);
      p.v.set(Math.cos(a) * s * 0.75, up * (0.42 + Math.random() * 0.85), Math.sin(a) * s * 0.35);
      p.spin.set(rand(-8, 8), rand(-8, 8), rand(-9, 9));
      p.life = 0;
      p.max = rand(1.05, 1.95);
      p.m.visible = true;
    }
  }
  update(dt) {
    for (const p of this.items) {
      if (!p.m.visible) continue;
      p.life += dt;
      if (p.life > p.max) { p.m.visible = false; continue; }
      p.v.y -= 3.1 * dt;
      p.v.multiplyScalar(1 - 1.25 * dt);
      p.m.position.addScaledVector(p.v, dt);
      p.m.rotation.x += p.spin.x * dt; p.m.rotation.y += p.spin.y * dt; p.m.rotation.z += p.spin.z * dt;
      const k = 1 - p.life / p.max;
      if (p.isStar) p.m.scale.setScalar(1.35 * k + 0.15);
      else p.m.scale.set(1.5 * k + 0.1, 0.72 * k + 0.08, 1);
    }
  }
}

export class Ripples {
  constructor(scene, hex = 0xffe2a8, n = 6) {
    this.list = Array.from({ length: n }, () => {
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.014, 8, 64), basic(hex, { glow: 1.5, opacity: 0, additive: true, unique: true }));
      r.visible = false;
      scene.add(r);
      return { r, t: 9, dur: 1 };
    });
    this.i = 0;
  }
  emit(pos, { flat = false, size = 1, dur = 1.2 } = {}) {
    const p = this.list[this.i++ % this.list.length];
    p.r.position.copy(pos);
    p.r.rotation.set(flat ? Math.PI / 2 : 0, 0, 0);
    p.t = 0; p.dur = dur; p.size = size; p.r.visible = true;
  }
  update(dt) {
    for (const p of this.list) {
      if (!p.r.visible) continue;
      p.t += dt;
      const u = p.t / p.dur;
      if (u > 1) { p.r.visible = false; continue; }
      p.r.scale.setScalar((0.4 + u * 2.6) * p.size);
      p.r.material.opacity = 0.9 * (1 - u);
    }
  }
}

// game-time tweens live in tweens.js (no three.js, unit-tested); re-exported for the games
export { Tweens };

// ---------- shared props ----------
export function waterMaterial(hex = C.water, opacity = 0.92, { roughness = 0.12, metalness = 0.05, amp = 0.02, freqX = 2.6, freqY = 1.9, speedX = 1.2, speedY = 0.8 } = {}) {
  const m = new THREE.MeshStandardMaterial({ color: hex, roughness, metalness });
  m.transparent = opacity < 1;
  m.opacity = opacity;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = waterTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uWaterTime;`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\ntransformed.z += sin(position.x * ${freqX.toFixed(2)} + uWaterTime * ${speedX.toFixed(2)}) * sin(position.y * ${freqY.toFixed(2)} + uWaterTime * ${speedY.toFixed(2)}) * ${amp.toFixed(4)};`,
      );
  };
  m.customProgramCacheKey = () => `stepd-water-${amp}-${freqX}-${freqY}`;
  return m;
}

// glowing string of bulbs hanging between two points
export function stringLights(scene, a, b, { sag = 0.4, n = 14, color = 0xffd27a } = {}) {
  const pts = [], bulbs = [];
  for (let i = 0; i <= 30; i++) { const t = i / 30; const p = a.clone().lerp(b, t); p.y -= Math.sin(t * Math.PI) * sag; pts.push(p); }
  scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x3a3550 })));
  const m = basic(color, { glow: 1.35, unique: true });
  const glowMat = basic(color, { map: glowTexture(), additive: true, opacity: 0.55, unique: true });
  const bulbGeo = new THREE.SphereGeometry(0.036, 10, 8);
  const glowGeo = new THREE.PlaneGeometry(0.26, 0.26);
  for (let i = 1; i < n; i++) {
    const t = i / n, p = a.clone().lerp(b, t);
    p.y -= Math.sin(t * Math.PI) * sag + 0.04;
    const bulb = new THREE.Mesh(bulbGeo, m);
    bulb.position.copy(p);
    const gl = new THREE.Mesh(glowGeo, glowMat);
    gl.position.set(0, 0, -0.01);
    bulb.add(gl);
    scene.add(bulb);
    bulbs.push(bulb);
  }
  return { bulbs, mat: m };
}

// triangle bunting (ธงราว) between two points
export function bunting(scene, a, b, { sag = 0.35, n = 16, colors = [0xec6f5f, 0xf4a53c, 0xf9d26a, 0x5fc3a8, 0x7fb4d4, 0xf39ab4] } = {}) {
  const pts = [];
  for (let i = 0; i <= 30; i++) { const t = i / 30; const p = a.clone().lerp(b, t); p.y -= Math.sin(t * Math.PI) * sag; pts.push(p); }
  scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x5a4a40 })));
  const flags = [];
  for (let i = 1; i < n; i++) {
    const t = i / n, p = a.clone().lerp(b, t);
    p.y -= Math.sin(t * Math.PI) * sag;
    const f = new THREE.Mesh(new THREE.ShapeGeometry(poly([[-0.09, 0], [0.09, 0], [0, -0.2]])), mat(colors[i % colors.length], { side: true, rough: 0.8 }));
    f.position.copy(p);
    scene.add(f);
    flags.push(f);
  }
  return flags;
}

const FLOWERS = {
  marigold: { petal: 0xf4a53c, petal2: 0xf9c35a, center: 0xe0841e, n: 13, len: 0.075, wid: 0.04, layers: 2 },
  lotus: { petal: 0xf7b8ca, petal2: 0xef8fae, center: 0xf3d36b, n: 9, len: 0.12, wid: 0.05, layers: 2 },
  hibiscus: { petal: 0xe8524f, center: 0xf7d36b, n: 5, len: 0.12, wid: 0.08, layers: 1 },
  jasmine: { petal: 0xffffff, petal2: 0xf6f1e3, center: 0xf3e1a0, n: 7, len: 0.065, wid: 0.03, layers: 2 },
  sunflower: { petal: 0xf7c843, center: 0x7a4a24, n: 16, len: 0.1, wid: 0.032, layers: 1, cr: 0.055 },
  orchid: { petal: 0xb68be0, petal2: 0xd9b8f2, center: 0xf7e0fa, n: 5, len: 0.1, wid: 0.065, layers: 2 },
  frangipani: { petal: 0xfff7ea, center: 0xf7cf5a, n: 5, len: 0.09, wid: 0.055, layers: 1 },
  bougain: { petal: 0xe86bb0, petal2: 0xf29ccb, center: 0xfff1a8, n: 6, len: 0.075, wid: 0.06, layers: 2 },
};
export const FLOWER_TYPES = Object.keys(FLOWERS);

// a flower head that opens: call .userData.open(k) with k 0 (bud) → 1 (full bloom)
export function flower(type = 'marigold') {
  const d = FLOWERS[type];
  const g = group(), head = group(), petals = [];
  for (let l = 0; l < d.layers; l++) {
    for (let i = 0; i < d.n; i++) {
      const piv = new THREE.Group();
      piv.rotation.order = 'YXZ';
      piv.rotation.y = (i / d.n) * Math.PI * 2 + (l * Math.PI) / d.n;
      const p = ball(1, l ? d.petal2 ?? d.petal : d.petal, { rough: 0.5 }, 14);
      const sc = l ? 0.78 : 1;
      p.scale.set(d.wid * sc, d.wid * 0.3 * sc, d.len * sc);
      p.position.z = d.len * 0.85 * sc;
      piv.add(p);
      head.add(piv);
      petals.push({ piv, l });
    }
  }
  const center = ball(d.cr ?? 0.03, d.center, { rough: 0.7 }, 16);
  center.scale.y = 0.6;
  center.position.y = 0.01;
  head.add(center);
  g.add(head);
  const open = (k) => {
    for (const p of petals) p.piv.rotation.x = -lerp(1.45 - p.l * 0.1, 0.18 + p.l * 0.45, k);
    head.scale.setScalar(lerp(0.55, 1, k));
  };
  open(0);
  g.userData = { head, open };
  return g;
}

// Thai paper lantern (โคม): ribbed body that glows from inside
export function paperLantern(hex = 0xf26b4f, r = 0.28) {
  const g = group();
  const pts = [];
  for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push([Math.sin(t * Math.PI) * r + 0.02, (t - 0.5) * r * 1.9]); }
  const glow = mat(hex, { emissive: hex, ei: 0.6, rough: 0.8, unique: true });
  const body = lathe(pts, hex, undefined, 24);
  body.material = glow;
  const capT = cyl(r * 0.35, r * 0.4, 0.06, C.gold, { metal: 0.6, rough: 0.3 }, 20);
  capT.position.y = r * 0.95 + 0.02;
  const capB = cyl(r * 0.4, r * 0.32, 0.06, C.gold, { metal: 0.6, rough: 0.3 }, 20);
  capB.position.y = -r * 0.95 - 0.02;
  const tassel = cyl(0.012, 0.03, 0.22, C.red, undefined, 8);
  tassel.position.y = -r * 0.95 - 0.16;
  const h = halo(0xffb46b, r * 3.2, 0.0);
  g.add(h, body, capT, capB, tassel);
  g.userData = { glow, halo: h };
  return g;
}

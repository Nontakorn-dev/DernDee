import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// 3D demonstrator for the intro card: the xbot mannequin posed from the same joint angles as the
// 2D pictograms (body.js), standing on a turntable with the props the exercise needs and the
// working muscle aglow. One stage is shared; its canvas moves into whichever intro card is open.
const D = Math.PI / 180;
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), v = new THREE.Vector3();
const rot = (axis, deg, q = qa) => q.setFromAxisAngle(axis, deg * D);

// the model ships as .glb, with a base64 copy for hosts that only serve text (standalone demo)
function loadModel(base) {
  const loader = new GLTFLoader();
  return loader.loadAsync(`${base}models/xbot.glb`).catch(async (e) => {
    const r = await fetch(`${base}models/xbot.glb.b64.txt`);
    if (!r.ok) throw e;
    const bin = Uint8Array.from(atob((await r.text()).trim()), (c) => c.charCodeAt(0));
    return loader.parseAsync(bin.buffer, '');
  }).then((g) => g.scene);
}

const disposeTree = (root) => root.traverse((o) => {
  o.geometry?.dispose();
  if (o.material) {
    (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
      m.map?.dispose?.();
      m.dispose();
    });
  }
});

function contactShadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 6, 64, 64, 62);
  grd.addColorStop(0, 'rgba(10, 24, 34, 0.42)');
  grd.addColorStop(0.5, 'rgba(10, 24, 34, 0.2)');
  grd.addColorStop(1, 'rgba(10, 24, 34, 0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

// working-muscle glows: [bone, local position, local size] in the rig's centimetres
const MUSCLES = {
  'trunk+': [['Spine', [0, 3, 11], [8, 13, 3.4]]],
  'trunk-': [['Spine', [4.2, 5, -9.5], [3.4, 14, 3]], ['Spine', [-4.2, 5, -9.5], [3.4, 14, 3]]],
  glutes: [['Hips', [7, -7, -9.5], [6.5, 7.5, 4]], ['Hips', [-7, -7, -9.5], [6.5, 7.5, 4]]],
  'thighR+': [['RightUpLeg', [0, -21, 6.8], [5.8, 15, 3.6]]],
  'thighR-': [['RightUpLeg', [0, -22, -6.4], [5.4, 14, 3.6]]],
  hipflex: [['RightUpLeg', [0.5, -5, 7.4], [5, 7, 3.2]]],
  'shankR+': [['RightLeg', [1.6, -15, 5.2], [2.8, 11, 2.6]]],
  'shankR-': [['RightLeg', [0, -12, -5.6], [4.4, 10, 3.6]], ['LeftLeg', [0, -12, -5.6], [4.4, 10, 3.6]]],
  abductors: [['Hips', [13, -3, -1], [4, 7.5, 6]], ['Hips', [-13, -3, -1], [4, 7.5, 6]]],
};

class RobotStage {
  constructor(backend, base) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'robot-cv';
    this.backend = backend;
    this.base = base;
    this.lastRenderMs = 0;
    this.lost = false;
    this.backgrounded = typeof document !== 'undefined' && document.hidden;
    this._cleanups = [];
  }

  async init() {
    const isKiosk = typeof window !== 'undefined' && Boolean(window.__STEPD_BOX_KIOSK__);
    const r = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      stencil: false,
      powerPreference: 'low-power',
    });
    // Crisp studio preview on the small intro card with zero shadow-map render pass overhead
    r.setPixelRatio(Math.min(devicePixelRatio || 1, isKiosk ? 1.5 : 2.0));
    r.shadowMap.enabled = false;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.setClearColor(0x000000, 0);
    this.r = r;

    const onLost = (e) => { e.preventDefault(); this.lost = true; };
    this.canvas.addEventListener('webglcontextlost', onLost);
    this._cleanups.push(() => this.canvas.removeEventListener('webglcontextlost', onLost));
    if (typeof document !== 'undefined') {
      const onVis = () => { this.backgrounded = document.hidden; };
      document.addEventListener('visibilitychange', onVis);
      this._cleanups.push(() => document.removeEventListener('visibilitychange', onVis));
    }
    if (typeof window !== 'undefined') {
      const onApp = (e) => { if (typeof e?.detail?.isActive === 'boolean') this.backgrounded = !e.detail.isActive; };
      window.addEventListener('stepd:app-state', onApp);
      this._cleanups.push(() => window.removeEventListener('stepd:app-state', onApp));
    }

    const s = (this.scene = new THREE.Scene());
    this.cam = new THREE.PerspectiveCamera(28, 1, 0.05, 40);
    s.add(new THREE.HemisphereLight(0xf0f7ff, 0x1b3344, 1.7));
    const key = new THREE.DirectionalLight(0xfff8f0, 2.4);
    key.position.set(-2.2, 4.2, 3.2);
    const rim = new THREE.DirectionalLight(0x67e8f9, 1.8);
    rim.position.set(2.5, 2.2, -3);
    const fill = new THREE.DirectionalLight(0xdbeafe, 0.75);
    fill.position.set(2.2, 1.4, 2.6);
    s.add(key, key.target, rim, fill);

    // Sleek studio turntable with glowing teal rim + lightweight baked contact shadow disc
    const table = new THREE.Group();
    const top = new THREE.Mesh(
      new THREE.CylinderGeometry(0.86, 0.9, 0.07, 48),
      new THREE.MeshStandardMaterial({ color: 0x7b93a0, roughness: 0.45, metalness: 0.22 }),
    );
    top.position.y = -0.035;
    const inlay = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 0.62, 48),
      new THREE.MeshBasicMaterial({ color: 0xbcd0d9 }),
    );
    inlay.rotation.x = -Math.PI / 2;
    inlay.position.y = 0.001;
    const contactShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.58, 32),
      new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, depthWrite: false }),
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.002;
    const glow = new THREE.Mesh(
      new THREE.TorusGeometry(0.885, 0.012, 8, 64),
      new THREE.MeshBasicMaterial({ color: 0x2dd4bf }),
    );
    glow.rotation.x = Math.PI / 2;
    glow.position.y = -0.004;
    table.add(top, inlay, contactShadow, glow);
    s.add(table);
    this.props = new THREE.Group();
    s.add(this.props);

    const model = await loadModel(this.base);
    if (this.disposed) { r.dispose(); return null; }
    this.model = model;
    this.bones = {};
    model.traverse((o) => {
      if (o.isBone) this.bones[o.name.replace('mixamorig', '')] = o;
      if (o.isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
        o.frustumCulled = false;
        o.material = /Joints/i.test(o.material.name)
          ? new THREE.MeshStandardMaterial({ color: 0x2c4254, roughness: 0.38, metalness: 0.32 })
          : new THREE.MeshStandardMaterial({ color: 0xf5f8fa, roughness: 0.36, metalness: 0.05 });
      }
    });
    this.rest = {};
    for (const [n, b] of Object.entries(this.bones)) this.rest[n] = { q: b.quaternion.clone(), p: b.position.clone() };
    s.add(model);
    // working muscle: a soft x-ray glow, bright in the middle and fading to nothing at its rim,
    // drawn through the body so muscles on the back of the leg show too
    this.glowK = { value: 0.7 };
    this.glowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uColor: { value: new THREE.Color(0xff5a4c) },
        uGlowK: this.glowK,
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        void main() {
          vNormalView = normalize(normalMatrix * normal);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uGlowK;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        void main() {
          float facing = abs(dot(normalize(vNormalView), normalize(vViewPos)));
          float alpha = pow(facing, 2.2) * uGlowK;
          gl_FragColor = vec4(uColor, alpha);
          #include <colorspace_fragment>
        }
      `,
    });
    this.glows = [];
    return this;
  }

  attach(host) {
    host.append(this.canvas);
    this.host = host;
    this.lastRenderMs = 0;   // paint the first frame immediately on attach
  }

  detach() {
    this.canvas.remove();
    this.host = null;
  }

  dispose() {
    this.disposed = true;
    this.detach();
    this._cleanups.forEach((fn) => fn());
    this._cleanups = [];
    if (this.scene) disposeTree(this.scene);
    this.glowMat?.dispose();
    try { this.r?.dispose(); } catch { /* already released */ }
    this.r = null;
  }

  // per exercise: posture, props, glowing muscle and camera framing
  setSpec(spec) {
    this.spec = spec;
    const P = spec.picto;
    this.front = P.view === 'front';
    for (const g of this.glows) { g.removeFromParent(); g.geometry.dispose(); }   // glowMat is shared, kept
    this.glows = [];
    const [m, side] = P.muscle;
    const key = MUSCLES[m] ? m : `${m}${side < 0 ? '-' : '+'}`;
    for (const [bone, p, sz] of MUSCLES[key] || []) {
      const g = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), this.glowMat);
      g.position.set(...p);
      g.scale.set(...sz);
      g.renderOrder = 2;
      this.bones[bone].add(g);
      this.glows.push(g);
    }

    // pose at rest decides where the props go; seated exercises keep the feet planted
    // (rising from the chair moves the body forward over them)
    this.anchorZ = null;
    this.pose(0, 0);
    if (P.seat) this.anchorZ = this.bones.LeftFoot.getWorldPosition(new THREE.Vector3()).z;
    const hips = this.bones.Hips.getWorldPosition(new THREE.Vector3());
    const hand = this.bones.RightHand.getWorldPosition(new THREE.Vector3()), handL = this.bones.LeftHand.getWorldPosition(new THREE.Vector3());
    disposeTree(this.props);
    this.props.clear();
    const wood = new THREE.MeshStandardMaterial({ color: 0x6f9488, roughness: 0.6 }), metal = new THREE.MeshStandardMaterial({ color: 0x9aa7ad, roughness: 0.35, metalness: 0.6 });
    const box = (w, h, d, mat, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; this.props.add(b); return b; };
    if (P.seat) {
      // chair under the pelvis, backrest behind
      const sy = hips.y - 0.12, z0 = hips.z - 0.04;
      box(0.48, 0.04, 0.44, wood, 0, sy, z0);
      for (const x of [-0.21, 0.21]) for (const z of [-0.19, 0.19]) box(0.035, sy, 0.035, metal, x, sy / 2, z0 + z);
      box(0.48, 0.3, 0.035, wood, 0, sy + 0.32, z0 - 0.21);
      for (const x of [-0.21, 0.21]) box(0.03, 0.34, 0.03, metal, x, sy + 0.17, z0 - 0.21);
    }
    if (P.chairFront) {
      // chair in front with its backrest under the hands
      const zb = Math.max(hand.z, handL.z) + 0.02, ty = (hand.y + handL.y) / 2 - 0.03;
      box(0.46, 0.035, 0.035, wood, 0, ty, zb);
      box(0.46, 0.26, 0.03, wood, 0, ty - 0.15, zb);
      box(0.46, 0.04, 0.42, wood, 0, 0.46, zb + 0.21);
      for (const x of [-0.2, 0.2]) { box(0.03, ty, 0.03, metal, x, ty / 2, zb); box(0.03, 0.46, 0.03, metal, x, 0.23, zb + 0.4); }
    }
    if (P.walker) {
      const zf = (hand.z + handL.z) / 2 + 0.06, hy = (hand.y + handL.y) / 2 - 0.02;
      for (const x of [hand.x, handL.x]) {
        box(0.035, 0.035, 0.36, metal, x, hy, zf);
        box(0.03, hy, 0.03, metal, x, hy / 2, zf - 0.16);
        box(0.03, hy, 0.03, metal, x, hy / 2, zf + 0.16);
      }
      box(Math.abs(hand.x - handL.x), 0.03, 0.03, metal, (hand.x + handL.x) / 2, hy * 0.62, zf + 0.16);
    }
    if (this.front) {
      // two force plates that glow with each foot's load
      this.plates = [-1, 1].map((sx) => {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.03, 0.36), new THREE.MeshStandardMaterial({ color: 0x2a8f86, roughness: 0.4, emissive: 0x3fd6c4, emissiveIntensity: 0.2 }));
        p.position.set(sx * 0.11, 0.015, 0.03);
        p.receiveShadow = true;
        this.props.add(p);
        return p;
      });
    } else this.plates = null;
    this.standing = !P.seat || P.pose(1, 0, true).hipR < 45;
    this.side = P.chairFront ? -1.12 : -0.66;   // a chair in front is seen from the side so it hides nothing
  }

  // joint angles (degrees, pictogram convention) → bone rotations; the rig's rest pose is a T-pose
  // whose bones are all aligned with the model axes (x = its left, y = up, z = forward)
  pose(s, t) {
    const B = this.bones, P = this.spec.picto;
    for (const [n, r] of Object.entries(this.rest)) { B[n].quaternion.copy(r.q); B[n].position.copy(r.p); }
    let p, shift = 0;
    if (this.front) {
      // weight shift: the pelvis slides over the loaded foot, the legs lean to keep the feet planted
      const share = s;
      shift = -(share - 0.5) * 2 * 8;   // cm, towards the right foot (−x)
      p = { trunk: 0, side: shift * 0.35, neck: 0, hipL: 0, hipR: 0, kneeL: 2, kneeR: 2, ankleL: 0, ankleR: 0, abdL: 0, abdR: 0, shL: 6, shR: 6, elL: 10, elR: 10, shAbdL: 8, shAbdR: 8 };
      if (this.plates) this.plates.forEach((pl, i) => { pl.material.emissiveIntensity = 0.15 + (i ? share : 1 - share) * 1.1; });
    } else p = P.pose(s, t, true);
    for (const n of ['Spine', 'Spine1', 'Spine2']) B[n].quaternion.multiply(rot(X, (p.trunk || 0) / 3)).multiply(rot(Z, -(p.side || 0) / 3, qb));
    B.Neck.quaternion.multiply(rot(X, p.neck || 0));
    const legTilt = this.front ? Math.asin(Math.max(-0.5, Math.min(0.5, shift / 88))) / D : 0;
    for (const [S, sx] of [['Left', 1], ['Right', -1]]) {
      const k = S === 'Left' ? 'L' : 'R';
      B[S + 'UpLeg'].quaternion.multiply(rot(X, -(p['hip' + k] || 0))).multiply(rot(Z, sx * (p['abd' + k] || 0) - legTilt, qb));
      B[S + 'Leg'].quaternion.multiply(rot(X, p['knee' + k] || 0));
      B[S + 'Foot'].quaternion.multiply(rot(X, -(p['ankle' + k] || 0))).multiply(rot(Z, legTilt, qb));   // feet stay flat when the legs lean
      B[S + 'Arm'].quaternion.multiply(rot(X, -(p['sh' + k] || 0))).multiply(rot(Z, -sx * (88 - (p['shAbd' + k] ?? 6)), qb));
      B[S + 'ForeArm'].quaternion.multiply(rot(Y, -sx * (p['el' + k] || 0)));
    }
    if (shift) B.Hips.position.x += shift;
    // stand on the lowest heel or toe
    this.model.position.set(0, 0, 0);
    this.model.updateMatrixWorld(true);
    let minY = Infinity;
    for (const S of ['Left', 'Right']) {
      const f = B[S + 'Foot'];
      for (const pt of [[0, -8.6, -4.5], [0, -8.6, 11]]) minY = Math.min(minY, f.localToWorld(v.set(...pt)).y);
    }
    this.model.position.y = -minY;
    if (this.anchorZ != null) this.model.position.z = this.anchorZ - B.LeftFoot.getWorldPosition(v).z;
    this.model.updateMatrixWorld(true);
  }

  render(t, s) {
    if (!this.host || !this.spec || !this.r || this.lost || this.backgrounded || (typeof document !== 'undefined' && document.hidden)) return;
    // Cap preview animation to smooth ~30fps to cut GPU usage in half while keeping demos fluid
    const now = performance.now();
    if (this.lastRenderMs && (now - this.lastRenderMs) < 32) return;
    this.lastRenderMs = now;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    if (this._w !== w || this._h !== h) { this.r.setSize(w, h, false); this._w = w; this._h = h; }
    this.pose(s, t);
    this.glowK.value = 0.62 + Math.sin(t * 4) * 0.2;

    // frame the figure: seated scenes are shorter than standing ones
    const c = this.cam, aspect = w / h, tan = Math.tan((c.fov / 2) * D);
    const H = this.standing ? 2.15 : 1.72, Wd = this.front ? 1.3 : 1.7;
    const dist = Math.max(H / 2 / tan, Wd / 2 / (tan * aspect)) * 1.05;
    const az = (this.front ? 0 : this.side) + Math.sin(t * 0.25) * 0.06;
    const aim = v.set(0, this.standing ? 0.88 : 0.6, this.spec.picto.chairFront ? 0.18 : this.standing ? 0.2 : 0.08);
    c.aspect = aspect;
    c.position.set(aim.x + Math.sin(az) * dist, aim.y + dist * 0.2, aim.z + Math.cos(az) * dist);
    c.lookAt(aim);
    c.updateProjectionMatrix();
    this.r.render(this.scene, c);
  }
}

// The app owns one stage (created on first use, disposed with the app). get() resolves to null
// if 3D or the model is unavailable; its canvas moves into whichever intro card is open.
export function createRobotStageProvider(backend, base = '') {
  let p = null, stage = null, disposed = false;
  return {
    get() {
      if (disposed) return Promise.resolve(null);
      p ??= (stage = new RobotStage(backend, base)).init().catch((e) => { console.warn('robot demo unavailable', e); return null; });
      return p;
    },
    dispose() { disposed = true; stage?.dispose(); stage = null; },
  };
}

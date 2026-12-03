import * as THREE from 'three';
import { createScope } from '../../lib/scope.js';
import { setWaterTime } from './kit.js';

function isIOSWebKit() {
  if (typeof navigator === 'undefined') return false;
  const ua = String(navigator.userAgent || '');
  const touchMac = navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1;
  return /iPhone|iPad|iPod/i.test(ua) || touchMac;
}

function isKioskBox() {
  return typeof window !== 'undefined' && Boolean(window.__STEPD_BOX_KIOSK__);
}

// Lightweight WebGL2 renderer shared across all 9 exercise games.
// Uses standard THREE.WebGLRenderer (no heavy WebGPU/TSL/Bloom runtime) and auto-pauses
// the animation loop to 0% GPU whenever the patient is on the Hub or backgrounds the app.
export class Engine {
  constructor(host, { motion = { reduced: false }, onLost = null } = {}) {
    this.host = host;
    this.scope = createScope('engine');
    this.motion = motion;
    this.onLost = onLost;
    this.scene = null;
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
    this.frame = null;
    this.onTick = null;
    this.backend = '';
    this.time = 0;
    this.w = 1; this.h = 1;
    this._v = new THREE.Vector3();
    this._aim = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    this.lost = false;
    this.gen = 0;
    this.initialized = false;
    this.active = false;
    this.backgrounded = typeof document !== 'undefined' && document.hidden;
    this._loop = null;
    this._lastFrameMs = 0;
    this._pendingScene = null;
    this._headlessRaf = false;
  }

  _syncLoop() {
    if (this.scope.disposed || this.lost) return;
    const shouldRun = this.active && !this.backgrounded;
    if (this.renderer && this._loop) {
      if (shouldRun) {
        this._lastFrameMs = performance.now();
        this.renderer.setAnimationLoop(this._loop);
        if (this._pendingScene) {
          const pending = this._pendingScene;
          this._pendingScene = null;
          void this.show(pending);
        }
      } else {
        try { this.renderer.setAnimationLoop(null); } catch { /* ignore */ }
      }
    } else if (this.headless && shouldRun && !this._headlessRaf) {
      this._startHeadlessLoop();
    }
  }

  setActive(active) {
    const next = Boolean(active);
    if (this.active === next) return;
    this.active = next;
    this._syncLoop();
  }

  setBackgrounded(hidden) {
    const next = Boolean(hidden);
    if (this.backgrounded === next) return;
    this.backgrounded = next;
    this._syncLoop();
  }

  async init() {
    if (this.initialized) return;
    this.lowMemoryGpu = isIOSWebKit();
    this.kioskBox = isKioskBox();
    const r = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      stencil: false,
      powerPreference: this.kioskBox ? 'low-power' : 'default',
    });
    r.setPixelRatio(this.pixelRatio());
    r.shadowMap.enabled = true;
    r.shadowMap.type = this.kioskBox ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping;   // paper-cut palette is painted in final colours
    if (this.scope.disposed) { r.dispose(); throw new Error('engine disposed during init'); }
    this.renderer = r;
    this.backend = 'WebGL2';
    this.initialized = true;
    this.host.appendChild(r.domElement);

    const lost = (info) => {
      if (this.lost) return;
      this.lost = true;
      try { r.setAnimationLoop(null); } catch { /* ignore */ }
      console.warn('graphics device lost', info);
      this.onLost?.(info);
    };
    this.scope.listen(r.domElement, 'webglcontextlost', (e) => { e.preventDefault(); lost(e); });

    // follow the host element (embedded pages resize without a window resize) and the DPR
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => this.resize());
      ro.observe(this.host);
      this.scope.add(() => ro.disconnect());
    } else this.scope.listen(window, 'resize', () => this.resize());
    this.watchDpr();
    this.resize();

    // Halt WebGL/Metal rendering the instant the app resigns active or backgrounds (prevents iOS GPUProcess crash).
    if (typeof document !== 'undefined') {
      this.scope.listen(document, 'visibilitychange', () => this.setBackgrounded(document.hidden));
    }
    if (typeof window !== 'undefined') {
      this.scope.listen(window, 'pagehide', () => this.setBackgrounded(true));
      this.scope.listen(window, 'pageshow', () => this.setBackgrounded(typeof document !== 'undefined' && document.hidden));
      this.scope.listen(window, 'stepd:app-state', (e) => {
        if (typeof e?.detail?.isActive === 'boolean') {
          this.setBackgrounded(!e.detail.isActive);
        }
      });
    }

    this._lastFrameMs = performance.now();
    this._loop = (now) => {
      if (!this.active || this.backgrounded || (typeof document !== 'undefined' && document.hidden)) return;
      const dt = Math.max(0, Math.min(0.05, (now - this._lastFrameMs) / 1000));   // rAF stamps can precede `last` on the first frame
      this._lastFrameMs = now;
      this.time += dt;
      setWaterTime(this.time);
      if (this.onTick) this.onTick(dt, this.time);
      if (!this.scene || this.idle || this.lost) return;   // idle: the simple view covers the scene
      try {
        r.render(this.scene, this.camera);
      } catch (e) {
        console.error(e);
      }
    };
    this.scope.add(() => r.setAnimationLoop(null));
    this._syncLoop();
  }

  _startHeadlessLoop() {
    this._headlessRaf = true;
    let last = performance.now();
    const loop = (now) => {
      if (!this.active || this.backgrounded || this.scope.disposed) {
        this._headlessRaf = false;
        return;
      }
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
      last = now;
      this.time += dt;
      if (this.onTick) this.onTick(dt, this.time);
      this.scope.raf(loop);
    };
    this.scope.raf(loop);
  }

  // no GPU (init failed): no drawing, the simple view carries the exercise; the loop still ticks while active
  initHeadless() {
    if (this.initialized) return;
    this.headless = true;
    this.initialized = true;
    this.backend = 'none';
    this.idle = true;
    this.surface = document.createElement('div');
    this.surface.className = 'headless-surface';
    this.host.appendChild(this.surface);
    this.scope.add(() => this.surface.remove());
    this.scope.listen(window, 'resize', () => this.resize());
    this.resize();
    this._syncLoop();
  }

  // the element the patient drags on in manual mode
  get canvas() { return this.renderer?.domElement || this.surface; }

  pixelRatio() {
    const cap = this.kioskBox ? 1.5 : 2.0;
    return Math.min((typeof devicePixelRatio === 'number' ? devicePixelRatio : 1) || 1, cap);
  }

  // devicePixelRatio changes when the window moves between screens or the page is zoomed
  watchDpr() {
    if (typeof matchMedia !== 'function') return;
    const scope = this.scope.child('dpr');
    const mq = matchMedia(`(resolution: ${devicePixelRatio || 1}dppx)`);
    scope.listen(mq, 'change', () => {
      scope.dispose();
      this.renderer?.setPixelRatio(this.pixelRatio());
      this.resize();
      this.watchDpr();
    }, { once: true });
  }

  resize() {
    const rect = this.host.getBoundingClientRect?.();
    const w = Math.max(1, Math.round(rect?.width || this.host.clientWidth || 1));
    const h = Math.max(1, Math.round(rect?.height || this.host.clientHeight || 1));
    this.w = w; this.h = h;
    if (this.renderer) this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.applyFrame();
  }

  // frame = { target:[x,y,z], from:[x,y,z] (direction only), w, h, portrait?: { x, w } } — world box
  // that must stay visible. Portrait screens are width-bound, so a game names the narrower strip
  // (portrait.w wide, centred on portrait.x) holding its essentials, and the scene can be drawn larger.
  setFrame(f) {
    this.frame = {
      target: new THREE.Vector3(...f.target),
      dir: new THREE.Vector3(...f.from).sub(new THREE.Vector3(...f.target)).normalize(),
      w: f.w, h: f.h, fov: f.fov || 24, portrait: f.portrait,
    };
    this.follow = this.frame.target.clone();
    this.camera.fov = this.frame.fov;
    this.dolly = this.motion.reduced ? 1 : 1.22;
    this.pulse = 0;
    this.lift = this.liftTo = 1;   // 1 while the intro card is up: the scene sits in the band above it
    this.insets = this.insetsTo = null;   // a new game never glides from the previous game's layout
    this.applyFrame();
  }

  // screen pixels covered by the HUD at the top and bottom (and by the intro card while it is up);
  // the scene is centred in the free band between them
  setInsets(top, bottom, intro = null) {
    this.insetsTo = { top, bottom, intro: intro ?? bottom };
    if (!this.insets || this.motion.reduced) this.insets = { ...this.insetsTo };   // first layout lands at once, later ones glide
    this.applyFrame();
  }

  applyFrame(drift = 0) {
    const f = this.frame;
    if (!f) return;
    const c = this.camera;
    const t = Math.tan(THREE.MathUtils.degToRad(c.fov / 2));
    const P = c.aspect < 1 ? f.portrait ?? { x: 0, w: f.w * 0.74 } : null;
    const w = P ? P.w : f.w, aim = this._aim.copy(f.target).setX(f.target.x + (P ? P.x : 0));
    const ins = this.insets || { top: 0, bottom: 0, intro: this.h * 0.32 }, free = Math.max(0.45, (this.h - ins.top - ins.bottom) / this.h);
    const fitH = Math.min(0.78, free + 0.02);   // keep the whole frame box (e.g. the bell at the top of its tower) clear of the bars
    const pulseScale = 1 - (this.pulse || 0) * 0.028;
    const dist = Math.max((f.h / 2) / (t * fitH), (w / 2) / (t * c.aspect * 0.92)) * (this.dolly || 1) * pulseScale;
    const dir = this._dir.copy(f.dir).applyAxisAngle(this._up, drift * 0.05);
    c.position.copy(aim).addScaledVector(dir, dist);
    c.lookAt(aim);
    const bottom = ins.bottom + (ins.intro - ins.bottom) * this.lift;
    const oy = this.h / 2 - (ins.top + this.h - bottom) / 2;
    if (Math.abs(oy) > 0.5) c.setViewOffset(this.w, this.h, 0, oy, this.w, this.h);
    else c.clearViewOffset();
    c.updateProjectionMatrix();
  }

  // gentle celebratory camera micro-pulse when a rep completes
  celebrate() {
    if (!this.motion.reduced) this.pulse = 1;
  }

  // intro dolly-in, slow breathing sway (off with reduced motion), optional target following
  updateCamera(dt) {
    if (!this.frame) return;
    const still = this.motion.reduced;
    if (this.dolly > 1) this.dolly = still ? 1 : Math.max(1, this.dolly - (this.dolly - 0.995) * Math.min(1, dt * 1.8));
    if (this.pulse > 0.001) this.pulse = still ? 0 : this.pulse * Math.exp(-dt * 4.5);
    else this.pulse = 0;
    this.lift += (this.liftTo - this.lift) * (still ? 1 : Math.min(1, dt * 3));
    if (this.insetsTo && this.insets) for (const k in this.insetsTo) this.insets[k] += (this.insetsTo[k] - this.insets[k]) * (still ? 1 : Math.min(1, dt * 4));
    this.frame.target.lerp(this.follow, 1 - Math.exp(-dt * 3));
    this.applyFrame(still ? 0 : Math.sin(this.time * 0.22));
  }

  project(v3) {
    const p = this._v.copy(v3).project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * this.w, y: (-p.y * 0.5 + 0.5) * this.h, behind: p.z > 1 };
  }

  async show(scene) {
    const gen = ++this.gen;
    if (!this.renderer) { this.scene = scene; return; }
    this.scene = null;   // don't draw while shaders are compiling
    if (this.backgrounded || (typeof document !== 'undefined' && document.hidden)) {
      this._pendingScene = scene;
      return;
    }
    this._pendingScene = null;
    try {
      if (typeof this.renderer.compileAsync === 'function') {
        await this.renderer.compileAsync(scene, this.camera);
      } else {
        this.renderer.compile(scene, this.camera);
      }
    } catch { /* first frame compiles anyway */ }
    // cleared (game closed) or superseded while compiling: never resurrect that scene
    if (this.scope.disposed || gen !== this.gen) return;
    this.scene = scene;
  }

  // free everything a scene allocated: geometry, materials and their textures, environment,
  // shadow maps and instanced buffers
  clear(scene = this.scene) {
    if (this._pendingScene === scene || scene === this.scene) this._pendingScene = null;
    if (!scene) return;
    this.gen++;
    if (this.scene === scene) this.scene = null;
    const geos = new Set(), mats = new Set(), texs = new Set();
    scene.traverse((o) => {
      if (o.geometry) geos.add(o.geometry);
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => mats.add(m));
      if (o.isLight && o.shadow) { try { o.shadow.dispose(); } catch { /* no map yet */ } }
      if (o.isInstancedMesh) { try { o.dispose(); } catch { /* already released */ } }
    });
    for (const m of mats) for (const k in m) { const v = m[k]; if (v && v.isTexture) texs.add(v); }
    if (scene.environment?.isTexture) texs.add(scene.environment);
    if (scene.background?.isTexture) texs.add(scene.background);
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    texs.forEach((t) => { if (!t.userData?.shared) t.dispose(); });
    scene.environment = null;
  }

  dispose() {
    this.active = false;
    this.scope.dispose();
    this.clear();
    try { this.renderer?.dispose(); } catch { /* already released */ }
    this.renderer?.domElement.remove();
    this.renderer = null;
  }
}

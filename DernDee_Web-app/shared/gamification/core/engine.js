import * as THREE from 'three/webgpu';
import { pass, screenUV, smoothstep } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { createScope } from '../../lib/scope.js';

function isIOSWebKit() {
  if (typeof navigator === 'undefined') return false;
  const ua = String(navigator.userAgent || '');
  const touchMac = navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1;
  return /iPhone|iPad|iPod/i.test(ua) || touchMac;
}

// One WebGPU renderer for the whole app. Games hand it a scene; the engine owns the loop,
// soft bloom + vignette post-processing, framing on resize, and screen projection for the HUD.
// Coordinates from project() are relative to the host element, like the HUD's own layout.
export class Engine {
  constructor(host, { forceWebGL = false, motion = { reduced: false }, onLost = null } = {}) {
    this.host = host;
    this.scope = createScope('engine');
    this.forceWebGL = forceWebGL;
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
    this.backgrounded = typeof document !== 'undefined' && document.hidden;
    this._loop = null;
    this._lastFrameMs = 0;
    this._pendingScene = null;
  }

  setBackgrounded(hidden) {
    const next = Boolean(hidden);
    if (this.backgrounded === next) return;
    this.backgrounded = next;
    if (!this.renderer || this.scope.disposed) return;
    if (next) {
      // iOS kills WKWebView GPUProcess immediately if WebGL/Metal commands execute in background.
      try { this.renderer.setAnimationLoop(null); } catch { /* ignore */ }
    } else if (!this.lost && this._loop) {
      this._lastFrameMs = performance.now();
      this.renderer.setAnimationLoop(this._loop);
      if (this._pendingScene) {
        const pending = this._pendingScene;
        this._pendingScene = null;
        void this.show(pending);
      }
    }
  }

  async init() {
    // forceWebGL: the WebGL2 backend (required on iOS WKWebView to avoid Metal WebGPU GPUProcess crashes)
    const useWebGL = this.forceWebGL || isIOSWebKit();
    this.lowMemoryGpu = isIOSWebKit();
    const r = new THREE.WebGPURenderer({
      antialias: !this.lowMemoryGpu,
      forceWebGL: useWebGL,
      powerPreference: this.lowMemoryGpu ? 'low-power' : 'default',
    });
    r.setPixelRatio(this.pixelRatio());
    r.shadowMap.enabled = true;
    r.shadowMap.type = this.lowMemoryGpu ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.NoToneMapping;   // paper-cut palette is painted in final colours
    await r.init();
    if (this.scope.disposed) { r.dispose(); throw new Error('engine disposed during init'); }
    this.renderer = r;
    this.backend = r.backend && r.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
    this.post = this.lowMemoryGpu ? null : new THREE.PostProcessing(r);
    this.host.appendChild(r.domElement);

    // GPU device loss (WebGPU) or context loss (WebGL2): stop drawing and tell the app
    const lost = (info) => {
      if (this.lost) return;
      this.lost = true;
      try { r.setAnimationLoop(null); } catch { /* ignore */ }
      console.warn('graphics device lost', info);
      this.onLost?.(info);
    };
    r.onDeviceLost = lost;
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
      if (this.backgrounded || (typeof document !== 'undefined' && document.hidden)) return;
      const dt = Math.max(0, Math.min(0.05, (now - this._lastFrameMs) / 1000));   // rAF stamps can precede `last` on the first frame
      this._lastFrameMs = now;
      this.time += dt;
      if (this.onTick) this.onTick(dt, this.time);
      if (!this.scene || this.idle || this.lost) return;   // idle: the simple view covers the scene
      try {
        if (this.postReady) this.post.render();
        else r.render(this.scene, this.camera);
      } catch (e) {
        console.error(e);
        this.postReady = false;
      }
    };
    if (!this.backgrounded) {
      r.setAnimationLoop(this._loop);
    }
    this.scope.add(() => r.setAnimationLoop(null));
  }

  // no GPU (init failed): no drawing, the simple view carries the exercise; the loop still ticks
  initHeadless() {
    this.headless = true;
    this.backend = 'none';
    this.idle = true;
    this.surface = document.createElement('div');
    this.surface.className = 'headless-surface';
    this.host.appendChild(this.surface);
    this.scope.add(() => this.surface.remove());
    this.scope.listen(window, 'resize', () => this.resize());
    this.resize();
    let last = performance.now();
    const loop = (now) => {
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
      last = now;
      this.time += dt;
      if (this.onTick) this.onTick(dt, this.time);
      this.scope.raf(loop);
    };
    this.scope.raf(loop);
  }

  // the element the patient drags on in manual mode
  get canvas() { return this.renderer?.domElement || this.surface; }

  pixelRatio() {
    const cap = this.lowMemoryGpu ? 1.0 : 1.75;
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
    const dist = Math.max((f.h / 2) / (t * fitH), (w / 2) / (t * c.aspect * 0.92)) * (this.dolly || 1);
    const dir = this._dir.copy(f.dir).applyAxisAngle(this._up, drift * 0.05);
    c.position.copy(aim).addScaledVector(dir, dist);
    c.lookAt(aim);
    const bottom = ins.bottom + (ins.intro - ins.bottom) * this.lift;
    const oy = this.h / 2 - (ins.top + this.h - bottom) / 2;
    if (Math.abs(oy) > 0.5) c.setViewOffset(this.w, this.h, 0, oy, this.w, this.h);
    else c.clearViewOffset();
    c.updateProjectionMatrix();
  }

  // intro dolly-in, slow breathing sway (off with reduced motion), optional target following
  updateCamera(dt) {
    if (!this.frame) return;
    const still = this.motion.reduced;
    if (this.dolly > 1) this.dolly = still ? 1 : Math.max(1, this.dolly - (this.dolly - 0.995) * Math.min(1, dt * 1.8));
    this.lift += (this.liftTo - this.lift) * (still ? 1 : Math.min(1, dt * 3));
    if (this.insetsTo && this.insets) for (const k in this.insetsTo) this.insets[k] += (this.insetsTo[k] - this.insets[k]) * (still ? 1 : Math.min(1, dt * 4));
    this.frame.target.lerp(this.follow, 1 - Math.exp(-dt * 3));
    this.applyFrame(still ? 0 : Math.sin(this.time * 0.22));
  }

  project(v3) {
    const p = this._v.copy(v3).project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * this.w, y: (-p.y * 0.5 + 0.5) * this.h, behind: p.z > 1 };
  }

  disposePost() {
    try { this._pass?.dispose?.(); } catch { /* already released */ }
    try { this._bloom?.dispose?.(); } catch { /* already released */ }
    this._pass = this._bloom = null;
    this.postReady = false;
  }

  async show(scene) {
    const gen = ++this.gen;
    if (!this.renderer) { this.scene = scene; return; }
    this.scene = null;   // don't draw while pipelines are still compiling
    this.disposePost();
    if (this.backgrounded || (typeof document !== 'undefined' && document.hidden)) {
      this._pendingScene = scene;
      return;
    }
    this._pendingScene = null;
    try { await this.renderer.compileAsync(scene, this.camera); } catch (e) { /* first frame compiles anyway */ }
    // cleared (game closed) or superseded while compiling: never resurrect that scene
    if (this.scope.disposed || gen !== this.gen) return;
    if (this.post) {
      try {
        const sp = pass(scene, this.camera);
        const col = sp.getTextureNode('output');
        const glow = bloom(col, 0.32, 0.5, 0.9);
        const vignette = smoothstep(0.95, 0.3, screenUV.sub(0.5).length()).mul(0.12).add(0.88);
        this.post.outputNode = col.add(glow).mul(vignette);
        this.post.needsUpdate = true;
        this._pass = sp;
        this._bloom = glow;
        this.postReady = true;
      } catch (e) {
        console.warn('post-processing off', e);
        this.disposePost();
      }
    }
    this.scene = scene;
  }

  // free everything a scene allocated: geometry, materials and their textures, environment,
  // shadow maps and instanced buffers
  clear(scene = this.scene) {
    if (this._pendingScene === scene || scene === this.scene) this._pendingScene = null;
    if (!scene) return;
    this.gen++;
    if (this.scene === scene) { this.scene = null; this.disposePost(); }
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
    texs.forEach((t) => t.dispose());
    scene.environment = null;
  }

  dispose() {
    this.scope.dispose();
    this.clear();
    this.disposePost();
    try { this.renderer?.dispose(); } catch { /* already released */ }
    this.renderer?.domElement.remove();
    this.renderer = null;
  }
}

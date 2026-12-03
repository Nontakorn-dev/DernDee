// Public entry: mount the StepD exercise games into any element.
//
//   const app = createGamificationApp(el, { sensors, assetBase: '/gamification/', stylesheetUrl, onExit, onSessionComplete })
//   await app.ready;            // resolves once the hub is on screen (or the app was disposed)
//   app.dispose()               // safe at any time, also while ready is still pending
//
// The app lives in an open shadow root with its own stylesheet, so the host page's CSS (Tailwind
// preflight, global resets) and the game's CSS never touch each other.
import { createScope } from '../lib/scope.js';
import { setStoragePrefix } from './core/store.js';
import { voiceGuide } from './ui/voice.js';
import { sfx } from './ui/sfx.js';
import { GameApp } from './app.js';

const FONT_URL = 'https://fonts.googleapis.com/css2?family=Prompt:wght@300;400;500;600;700&display=swap';

// @font-face does not work from inside a shadow root, so the font is declared on the document
function ensureFont(url) {
  if (!url || typeof document === 'undefined' || document.querySelector(`link[data-stepd-font]`)) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = url;
  l.dataset.stepdFont = '';
  document.head.append(l);
}

function liveMotion(scope) {
  const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const motion = { system: !!mq?.matches, forced: false, get reduced() { return this.system || this.forced; } };
  if (mq) scope.listen(mq, 'change', (e) => { motion.system = e.matches; });
  return motion;
}

export function createGamificationApp(container, {
  sensors, activities = [], assetBase = '', stylesheetUrl = 'styles.css', storagePrefix = 'rehab.', patient = null, onExit = null,
  onSessionComplete = null, onSensorRequired = null, deepLink = 'hash', forceWebGL = false, fontUrl = FONT_URL, reducedMotion = false, language = 'th', developerMode = false,
} = {}) {
  if (!sensors) throw new Error('createGamificationApp needs the host sensor hub (options.sensors)');
  const scope = createScope('gamification');
  setStoragePrefix(storagePrefix);
  voiceGuide.setBase(assetBase);
  ensureFont(fontUrl);
  if (typeof document !== 'undefined') {
    const unlock = () => { sfx.unlock(); voiceGuide.unlock(); };
    scope.listen(document, 'pointerdown', unlock, { passive: true });
    scope.listen(document, 'touchstart', unlock, { passive: true });
  }

  const host = document.createElement('div');
  host.className = 'stepd-gamification-host';
  host.style.cssText = 'position:relative;display:block;width:100%;height:100%;min-height:100%;';
  container.append(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const root = document.createElement('div');
  root.className = 'app';
  root.setAttribute('lang', language === 'th' ? 'th' : 'en');
  root.innerHTML = `
    <div class="stage" aria-hidden="true"></div>
    <div class="hud" hidden></div>
    <div class="hub"></div>
    <div class="boot" role="status" aria-label="Loading"><div class="boot-dot"></div></div>`;
  const motion = liveMotion(scope);
  motion.forced = !!reducedMotion;
  const paintMotion = () => root.classList.toggle('reduced-motion', motion.reduced);
  paintMotion();
  scope.interval(paintMotion, 1000);

  let app = null;
  let patientName = patient?.name || '';
  scope.add(() => host.remove());

  const ready = (async () => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = stylesheetUrl;
    const loaded = new Promise((res) => { link.onload = res; link.onerror = res; });
    shadow.append(link, root);
    // wait for the stylesheet (layout maths need it), but never forever
    await Promise.race([loaded, scope.sleep(4000)]);
    if (scope.disposed) return null;
    app = new GameApp(root, { scope, sensors, activities, assetBase, motion, forceWebGL, onExit, onSessionComplete, onSensorRequired, deepLink, patient: { ...(patient || {}), name: patientName }, language, developerMode });
    // registered after the app's own parts, so it runs first on dispose: an open game is closed (and a
    // partial set saved with its sensor list) and the sensor stream released
    scope.add(() => app.dispose());
    await app.init();
    return scope.disposed ? null : api;
  })();

  const api = {
    ready,
    get disposed() { return scope.disposed; },
    // the greeting name can change without remounting (and restarting) an open game
    setPatientName(name) { patientName = String(name || ''); app?.hub.setPatientName(patientName); },
    setReducedMotion(on) { motion.forced = !!on; paintMotion(); },
    dispose() { scope.dispose(); },
  };
  return api;
}

export default createGamificationApp;

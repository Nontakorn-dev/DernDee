import { Engine } from './core/engine.js';
import { Runner } from './core/runner.js';
import { createInputSource } from './core/inputSource.js';
import { prefs } from './core/sensor.js';
import { progress } from './core/progress.js';
import { Hud } from './ui/hud.js';
import { Hub } from './ui/hub.js';
import { SensorSheet } from './ui/sensorSheet.js';
import { createRobotStageProvider } from './ui/robot.js';
import gamesList from './games/index.js';

// The app: hub ↔ game transitions as a small state machine (hub → opening → running → hub).
// Requests are queued and the latest one wins, so a fast "back" during loading, a double tap or
// opening another game right after closing one can never leave a half-open game behind.
// `sensors` is the host's sensor hub (shared/sensor/sensorHub.js); the app never disposes it.
export class GameApp {
  constructor(el, { scope, sensors, assetBase = '', motion, forceWebGL = false, onExit = null, onSessionComplete = null, onSensorRequired = null, deepLink = 'hash', patient = null, games = gamesList, activities = [], language = 'th', developerMode = false }) {
    Object.assign(this, { el, scope, sensors, assetBase, motion, onExit, onSessionComplete, onSensorRequired, deepLink, patient, games, language, developerMode });
    this.releaseStream = null;
    this.state = 'boot';
    this.runner = null;
    this.pending = null;
    this.busy = false;
    this.stageEl = el.querySelector('.stage');
    this.engine = new Engine(this.stageEl, { forceWebGL, motion, onLost: () => this.gpuLost() });
    scope.add(() => this.engine.dispose());
    this.input = createInputSource({ initial: developerMode ? prefs.mode : 'device' });
    scope.add(sensors.onFrame((f) => this.input.pushDevice(f)));
    this.hud = new Hud(el.querySelector('.hud'), { assetBase, motion, language });
    this.hub = new Hub(el.querySelector('.hub'), games, {
      scope, assetBase, onExit, activities, patientName: patient?.name || '', language,
      onPick: (id, level) => this.request({ type: 'open', id, level }),
      onSensors: () => this.sheet.show(),
    });
    this.sheet = new SensorSheet(el, { sensors: this.sensors, scope, needs: () => this.runner?.spec.signal.roles || [] });
    scope.add(this.sensors.onChange((s) => this.hub.setSensors(s)));
  }

  async init() {
    if (this.scope.disposed) return;
    this.engine.onTick = (dt) => { if (this.runner && (this.state === 'running' || this.state === 'opening')) this.runner.tick(dt); };
    this.hub.render();
    this.hub.setSensors(this.sensors.summary());
    this.el.querySelector('.boot')?.classList.add('gone');
    this.state = 'hub';
    const id = this.deepLink === 'hash' ? decodeURIComponent(location.hash.slice(1)) : '';
    if (id && this.games.some((g) => g.id === id)) this.request({ type: 'open', id });
  }

  async ensureEngine() {
    if (this.engine.initialized || this.scope.disposed) return;
    try {
      await this.engine.init();
    } catch (e) {
      if (this.scope.disposed) return;
      console.error(e);
      this.engine.initHeadless();
      this.notice('อุปกรณ์นี้แสดงฉากเกม 3 มิติไม่ได้ จึงใช้แบบเรียบง่ายแทน ฝึกและบันทึกผลได้ตามปกติ');
    }
    if (this.scope.disposed) return;
    if (!this.robot) {
      this.robot = createRobotStageProvider(this.engine.backend, this.assetBase);
      this.scope.add(() => this.robot.dispose());
    }
  }

  notice(text) {
    let n = this.el.querySelector('.notice');
    if (!n) { n = document.createElement('div'); n.className = 'notice'; n.setAttribute('role', 'status'); this.el.append(n); }
    n.textContent = text;
    n.hidden = false;
    this.scope.timeout(() => { n.hidden = true; }, 8000);
  }

  // GPU lost mid-session: keep the exercise going in the simple view
  gpuLost() {
    this.notice('การแสดงผล 3 มิติหยุดทำงาน สลับเป็นแบบเรียบง่ายให้แล้ว');
    if (this.runner) this.hud.setView('simple');
  }

  request(req) {
    this.pending = req;   // the latest request wins
    if (!this.busy) this.pump();
  }

  async pump() {
    this.busy = true;
    try {
      while (this.pending && !this.scope.disposed) {
        const r = this.pending;
        this.pending = null;
        try {
          if (r.type === 'open') await this.open(r.id, r.level);
          else this.close();
        } catch (e) {
          console.error(e);
          this.close();
          this.notice('เปิดเกมไม่สำเร็จ ลองใหม่อีกครั้ง');
        }
      }
    } finally {
      this.busy = false;
    }
  }

  async open(id, level) {
    const spec = this.games.find((g) => g.id === id);
    if (!spec) return;
    if (this.runner) this.close();
    this.state = 'opening';
    this.hub.hide();
    await this.ensureEngine();
    if (this.scope.disposed) return;
    this.engine.setActive(true);
    const runScope = this.scope.child('run:' + id);
    const r = new Runner(this.engine, this.hud, spec, {
      level: level ?? progress.level(id),
      input: this.input,
      scope: runScope,
      robot: this.robot,
      sensors: this.sensors,
      language: this.language,
      developerMode: this.developerMode,
      onSessionComplete: this.onSessionComplete,
      onSensorRequired: this.onSensorRequired,
      onSensors: () => this.sheet.show(),
      onExit: () => this.request({ type: 'close' }),
    });
    this.runner = r;
    // stream from every connected sensor (and any paired during the game); the next 2 s are the neutral pose
    this.stopStream();
    this.releaseStream = this.sensors.stream({ captureNeutral: true });
    await r.enter();
    if (this.runner !== r || runScope.disposed) return;
    if (this.engine.headless || this.engine.lost) this.hud.setView('simple');
    this.stageEl.classList.add('on');
    if (this.deepLink === 'hash') { try { history.replaceState(history.state, '', '#' + id); } catch { /* sandboxed frame */ } }
    this.state = 'running';
  }

  close() {
    const r = this.runner;
    this.runner = null;
    this.sheet.hide();
    if (r) {
      this.hud.unmount();
      r.exit();
    }
    this.stopStream();
    this.engine.setActive(false);
    this.stageEl.classList.remove('on');
    if (this.state !== 'hub' || r) this.hub.show();
    if (this.deepLink === 'hash' && location.hash) { try { history.replaceState(history.state, '', location.pathname + location.search); } catch { /* sandboxed frame */ } }
    this.state = 'hub';
  }

  stopStream() {
    this.releaseStream?.();
    this.releaseStream = null;
  }

  dispose() {
    this.pending = null;
    if (this.runner) { const r = this.runner; this.runner = null; this.hud.unmount(); r.exit(); }
    this.stopStream();
    this.sheet.dispose();
    this.hub.dispose();
  }
}

import * as THREE from 'three';
import { createScene, Burst, Tweens, Ripples } from './kit.js';
import { SimMotion, Manual, prefs } from './sensor.js';
import { RepSession } from './session.js';
import { progress } from './progress.js';
import { sfx } from '../ui/sfx.js';
import { voiceGuide } from '../ui/voice.js';
import { COUNT_WORDS } from '../ui/hud.js';
import { buildSessionRecord, isClinical } from '../adapters/sessionRecord.js';
import { hasRoles, flatRoles } from './signals.js';
import { getGameCopy, getUiText } from '../i18n.js';

const isArr = Array.isArray;
export const CHEERS = ['เก่งมาก', 'เยี่ยมเลย', 'ดีมากเลย', 'สุดยอด', 'ทำได้ดีมาก', 'แข็งแรงขึ้นแล้ว'];
export const LINES = { slower: 'ช้าลงอีกนิดนะ', doneGreat: 'เยี่ยมมาก ฝึกครบแล้ว', done: 'ฝึกครบแล้ว เก่งมาก' };
const COUNT_STEP = 0.95;     // seconds per countdown number
const SUMMARY_DELAY = 3;     // seconds of game time between the last rep and the summary card

// Runs one game: builds the scene, feeds the signal through the rep session, and keeps
// the HUD, voice and the world's reactions in sync. Rewards: a melody note per success,
// a collectible that flies to the counter, spoken praise, streak banners and a finale.
//
// Lifecycle: the app gives each opened game a run scope (HUD, listeners, wake lock); each round
// (start / replay) gets a child scope and fresh game-time tweens. Every delay inside a game runs
// on game time (ctx.after), so it pauses with the game and disappears with the round.
export class Runner {
  constructor(engine, hud, spec, { onExit, level = 0, input, scope, robot = null, sensors = null, onSessionComplete = null, onSensorRequired = null, onSensors = null, language = 'th', developerMode = false }) {
    Object.assign(this, { engine, hud, spec, onExit, level, input, scope, robot, sensors, onSessionComplete, onSensorRequired, onSensors, language, developerMode });
    this.state = 'intro';
    this.t = 0;
    this.demoT = 0;
    this.billboards = [];
    this.paused = false;
    this.session = null;
  }

  // force-plate games have no BLE plate client yet: in developer mode they run as a demo unless a host pushes
  // plate channels (forceL / forceR) itself. When developerMode is off, always stay in 'device' mode.
  get source() {
    if (!this.developerMode) return 'device';
    const src = this.input.source;
    if (src === 'device' && this.spec.kit === 'plate') { const f = this.input.deviceFrame(); if (!f || f.segments) return prefs.mode; }
    return src;
  }

  hasRequiredSensors() {
    if (this.deviceValue() != null) return true;
    const roles = this.spec.signal?.roles;
    const nodes = this.sensors?.summary?.()?.nodes || [];
    if (!Array.isArray(roles) || !roles.length) return false;
    return roles.every((group) => {
      const choices = Array.isArray(group) ? group : [group];
      return choices.some((role) => nodes.some((n) => n.state === 'connected' && n.role === role));
    });
  }

  // a fresh world for the intro or a replay: scene, effects, tweens and the game's own objects
  buildRound() {
    this.round?.dispose();
    this.round = this.scope.child('round');
    const { spec, engine, hud } = this;
    spec.setLevel?.(this.level);   // before build: scenes place their targets from it
    const stage = createScene(spec.backdrop);
    this.stage = stage;
    this.burst = new Burst(stage.scene);
    this.tweens = new Tweens();
    this.ripples = new Ripples(stage.scene);
    this.billboards = [];
    this.ctx = {
      THREE, scene: stage.scene, stage, burst: this.burst, tweens: this.tweens, ripples: this.ripples, engine, hud, sfx, runner: this,
      billboard: (o) => { this.billboards.push(o); return o; },
      after: (seconds, fn) => this.tweens.after(seconds, fn),
      signals: { frame: () => this.input.deviceFrame() },
      motion: this.engine.motion,
    };
    this.world = spec.build(this.ctx);
    this.session = null;
    this.demoT = 0;
    this.scene = stage.scene;
  }

  after(seconds, fn) { return this.tweens.after(seconds, fn); }

  async enter() {
    const { spec, engine, hud } = this;
    this.buildRound();
    const sig = spec.signal;
    this.dims = isArr(sig.rest) ? sig.rest.length : 1;
    this.sim = new SimMotion(sig.rest, sig.sim);
    this.manual = new Manual({ dims: this.dims, rest: sig.rest, ...sig.manual });
    this.manual.attach(engine.canvas, this.scope, () => this.source === 'manual' && !this.paused);
    this.value = this.dims === 1 ? sig.rest : [...sig.rest];
    this.demoTgt = spec.target(0);

    engine.setFrame(spec.camera);
    hud.mount(spec, {
      backend: engine.backend,
      level: this.level,
      source: this.source,
      developerMode: this.developerMode,
      robot: this.robot,
      onBack: () => this.onExit(),
      onStart: () => this.start(),
      onSource: (m) => this.setSource(m),
      onHear: () => voiceGuide.say(spec.howto, { again: true }),
      onPause: (on, kind) => this.pause(on, kind),
      onView: (v) => { engine.idle = v === 'simple'; },
      onInsets: (top, bottom, intro) => engine.setInsets(top, bottom, intro),
      onSensors: () => this.onSensors?.(),
    }, this.scope);
    this.scope.add(this.input.onChange((st) => { hud.setSource(this.source); this.syncDemo(); }));
    if (this.sensors) {
      const paint = (s) => hud.setSensorStatus({ ...s, live: this.input.live() && !s.settling });
      paint(this.sensors.summary());
      this.scope.add(this.sensors.onChange(paint));
      this.scope.interval(() => paint(this.sensors.summary()), 2000);
    }

    // leaving the tab pauses the exercise; the screen stays awake while it runs
    this.scope.listen(document, 'visibilitychange', () => {
      if (document.hidden) { if ((this.state === 'count' || this.state === 'play') && !hud.paused) hud.pauseCard('pause'); }
      else if (this.state === 'count' || this.state === 'play') this.keepAwake();
    });
    this.scope.add(() => this.releaseWake());

    this.world.update(0, this.value, this.status());
    await engine.show(this.scene);
    if (this.scope.disposed) return;
    this.after(0.7, () => { if (this.state === 'intro') voiceGuide.say(spec.howto); });
  }

  keepAwake() {
    if (this.wake || typeof navigator === 'undefined' || !navigator.wakeLock || document.hidden) return;
    navigator.wakeLock.request('screen').then((l) => {
      if (this.scope.disposed) { l.release().catch(() => {}); return; }
      this.wake = l;
      l.addEventListener?.('release', () => { if (this.wake === l) this.wake = null; });
    }).catch(() => {});
  }

  releaseWake() { const l = this.wake; this.wake = null; l?.release().catch(() => {}); }

  // the pause card freezes the session, the countdown, the simulated patient, game-time delays
  // and the world; only rendering goes on
  pause(on, kind = 'pause') {
    this.paused = on;
    this.pauseKind = on ? kind : null;
    if (on) voiceGuide.stop();
  }

  // the user picked a source in settings; device without sensors opens the sensor sheet
  setSource(m) {
    if (!this.developerMode && m !== 'device') return;
    if (m === 'device' && !this.input.live()) this.onSensors?.();
    if (m !== 'device') prefs.mode = m;
    this.input.set(m);
  }

  // keep the demo signals continuous with what is on screen when the source changes
  syncDemo() {
    const cur = this.dims === 1 ? [this.value] : [...this.value];
    if (this.source === 'manual') this.manual.v = cur.slice();
    if (this.source === 'sim') { this.sim.v = cur.slice(); this.sim.vel.fill(0); this.sim.goal = cur.slice(); this.sim.intent = null; }
    if (this.state === 'play' && this.source !== this.playSource) this.mixed = true;
  }

  start() {
    if (this.state !== 'intro' && this.state !== 'done') return false;   // one countdown at a time
    if (!this.developerMode && !this.hasRequiredSensors()) {
      this.onSensorRequired?.(this.spec);
      return false;
    }
    this.state = 'count';
    voiceGuide.stop();
    this.engine.liftTo = 0;
    this.sim.aim(this.spec.signal.rest, 0, { delay: 0.1 });
    this.countT = 0;
    this.countStep = 0;
    // the countdown is the moment the patient is still in the start pose: take it as neutral
    if (this.source === 'device') this.sensors?.captureNeutral(2);
    this.keepAwake();
    return true;
  }

  countdown(dt) {
    this.countT += dt;
    while (this.state === 'count' && this.countStep < 4 && this.countT >= this.countStep * COUNT_STEP) {
      const i = this.countStep++;
      if (i < 3) {
        this.hud.countShow(String(3 - i));
        sfx.count();
        voiceGuide.say(COUNT_WORDS[i], { again: true });
      } else {
        const t = getUiText(this.language);
        this.hud.countShow(t.countWords[3], true);
        sfx.go();
        voiceGuide.say(COUNT_WORDS[3], { again: true });
        this.after(0.9, () => this.hud.countHide());
        this.beginPlay();
      }
    }
  }

  beginPlay() {
    const lv = this.spec.levels?.[this.level];
    this.session = this.spec.createSession ? this.spec.createSession(this) : new RepSession({ rest: 1.25, ...this.spec.session(this), ...(lv?.hold ? { hold: lv.hold } : {}) });
    this.hud.setReps(0, this.session.o.reps);
    this.hud.resetScore();
    this.state = 'play';
    this.playT = 0;
    this.wins = 0;
    this.streak = 0;
    this.saved = false;
    this.playSource = this.source;
    this.mixed = false;
    this.startedAt = new Date().toISOString();
    this.cue('ready');
    this.world.onStart?.();
  }

  cue(key, extra) {
    const c = this.spec.cues[key];
    if (!c) return;
    const [icon, text, opt] = typeof c === 'function' ? c(this.session, extra) : c;
    const changed = this.hud.cue(icon, text, { tone: key === 'hold' ? 'hold' : key === 'great' ? 'good' : '', ...(opt || {}) });
    if (changed && key !== 'ready') voiceGuide.say(text, { interrupt: key !== 'return', respectProtect: true });
  }

  // the game value from a device frame: sensor segments (signal.fromSegments + roles) or, for hosts
  // that push named channels, signal.fromDevice. null while a needed sensor is missing.
  deviceValue() {
    const f = this.input.deviceFrame(), sig = this.spec.signal;
    if (!f) return null;
    let raw = null;
    if (f.segments) { if (sig.fromSegments && hasRoles(f, sig.roles)) raw = sig.fromSegments(f.segments); }
    else if (sig.fromDevice) raw = sig.fromDevice(f);
    if (raw == null) return null;
    raw = [].concat(raw);
    return raw.length === this.dims && raw.every(Number.isFinite) ? raw : null;
  }

  read(dt) {
    let raw = null;
    if (this.source === 'device') {
      raw = this.deviceValue();
      // no live reading: the intro keeps demonstrating; during play the game is paused anyway
      if (!raw) {
        if (this.state === 'intro' || this.state === 'done') raw = this.sim.update(dt);
        else return this.value;
      }
    } else if (this.source === 'manual') { raw = this.manual.update(dt); this.sim.update(dt); }
    else raw = this.sim.update(dt);
    return this.dims === 1 ? raw[0] : raw;
  }

  drive() {
    const s = this.session, spec = this.spec;
    if (spec.drive) return spec.drive(this.sim, s, this);
    const tgt = s.tgt;
    if (s.phase === 'go' || s.phase === 'hold') this.sim.aim(tgt.to, tgt.tol ?? (tgt.hi - tgt.lo) / 2);
    else this.sim.aim(spec.signal.rest, 0);
  }

  demo(dt) {
    this.demoT += dt;
    if (this.spec.demo) return this.spec.demo(this.sim, this.demoT, this);
    const cyc = this.spec.demoCycle || 5.6;
    this.demoUp = this.demoT % cyc < cyc * 0.55;
    if (this.demoUp) this.sim.aim(this.demoTgt.to, this.demoTgt.tol ?? (this.demoTgt.hi - this.demoTgt.lo) / 2);
    else this.sim.aim(this.spec.signal.rest, 0);
  }

  // 0 at rest → 1 at the edge of the target band; drives the "getting close" glow
  near(v, tgt) {
    if (this.spec.near) return this.spec.near(v, tgt);
    if (!tgt || tgt.lo == null) return 0;
    const rest = this.spec.signal.rest;
    const edge = Math.abs(tgt.lo - rest) < Math.abs(tgt.hi - rest) ? tgt.lo : tgt.hi;
    return Math.max(0, Math.min(1, (v - rest) / (edge - rest || 1)));
  }

  status() {
    const s = this.session, tgt = s ? s.tgt : this.demoTgt;
    return {
      state: this.state,
      phase: s ? s.phase : 'demo',
      tgt,
      holdK: s ? s.holdProgress : 0,
      near: this.near(this.value, tgt),
      hit: this.spec.inTarget(this.value, tgt),
      rep: s ? s.rep : 0,
      wins: this.wins || 0,
      t: this.t,
      session: s,
    };
  }

  // pose value(s) for the movement figure: live posture + marigold target ghost
  figure(v, st) {
    const P = this.spec.picto, rest = this.spec.signal.rest;
    if (P.fromSignal) return P.fromSignal(v, st);
    const to = st.tgt?.to ?? 1;
    const s = (v - rest) / ((to - rest) || 1);
    const back = st.phase === 'return' || st.phase === 'settle' || (st.phase === 'demo' && !this.demoUp);
    return [s, back ? 0 : 1];
  }

  // a sensor that stops reporting during the countdown or play pauses the game (never a silent
  // switch to the simulated patient); it resumes by itself once the reading is back
  watchSensor() {
    if (this.source !== 'device' || (this.state !== 'count' && this.state !== 'play')) {
      if (this.hud.pauseKind === 'sensor') this.hud.closePause(true);
      return;
    }
    const ok = !!this.deviceValue();
    if (!ok && !this.hud.paused) this.hud.pauseCard('sensor');
    else if (ok && this.hud.pauseKind === 'sensor') this.hud.closePause(true);
  }

  tick(dt) {
    if (!this.scene || this.loading || this.state === 'gone') return;
    this.watchSensor();
    if (this.paused) return;
    this.t += dt;
    if (this.state === 'intro') this.demo(dt);
    if (this.state === 'count') this.countdown(dt);
    if (this.state === 'play' && this.source === 'sim') this.drive();
    const v = (this.value = this.read(dt));
    const spec = this.spec;

    if (this.state === 'play') {
      const s = this.session;
      this.playT += dt;
      for (const e of s.update(dt, v)) { this.onEvent(e); if (this.state !== 'play') break; }
      if (this.state === 'play' && s.phase === 'ready' && !spec.inStartForCue?.(v) && s.phaseT > 1.4 && spec.cues.home) this.cue('home');
    }

    const st = this.status();
    this.world.update(dt, v, st);
    this.stage.update(dt, this.t);
    this.burst.update(dt);
    this.ripples.update(dt);
    this.tweens.update(dt);
    if (!this.scene) return;   // a tween may have ended the round
    this.engine.updateCamera(dt);
    for (const b of this.billboards) b.quaternion.copy(this.engine.camera.quaternion);

    const [fs, fg] = this.figure(v, st);
    this.hud.figure(this.t, fs, fg);
    this.hud.holdProgress(st.phase === 'hold' ? st.holdK : 0);

    const mv = spec.meterValue ? spec.meterValue(v) : v;
    const mt = spec.meterTarget ? spec.meterTarget(st.tgt) : st.tgt;
    this.hud.meter(mv, { hit: st.hit, tgt: mt, rest: spec.start });
    if (spec.meterSub) this.hud.meterSub(spec.meterSub(v, st, this.world));
    this.hud.trace(mv, mt);
    this.hud.status(st, this.session, this.playT || 0);
    const anchor = this.world.anchor?.();
    if (anchor && this.state === 'play') {
      const s = this.session, on = s.phase === 'hold' || (s.phase === 'return' && s.phaseT < 0.7);
      const left = Math.max(0, s.o.hold - s.holdT);
      this.hud.ring(this.engine.project(anchor), s.phase === 'hold' ? s.holdProgress : 1, { on, done: s.phase === 'return', label: s.phase === 'hold' ? String(Math.ceil(left)) : '' });
    } else this.hud.ring(null, 0, { on: false });
  }

  centre(share = 0.5) { const { w, h } = this.hud.size(); return { x: w / 2, y: h * share }; }

  // a success: melody note, collectible flies to the score, streak bookkeeping.
  // Points: 100 per success, less after a retry, plus a little for each rep in a clean streak.
  win(at, clean = true) {
    const i = this.wins++;
    sfx.note(i);
    this.engine.celebrate?.();
    this.streak = clean ? this.streak + 1 : 0;
    const pts = clean ? 100 + Math.min(this.streak - 1, 5) * 20 : 60;
    const p = at ? this.engine.project(at) : this.centre();
    this.hud.fly(p, () => { sfx.pop(); this.hud.setReps(Math.max(this.hud.done, i + 1)); this.hud.addScore(pts); });
    if (this.streak === 3 || this.streak === 5 || this.streak === 8 || this.streak === 12) {
      const n = this.streak;
      const t = getUiText(this.language);
      this.after(0.6, () => { sfx.sparkle(); this.hud.banner(t.streakBanner(n)); });
    }
  }

  onEvent(e) {
    const s = this.session, spec = this.spec, w = this.world;
    w.onEvent?.(e, s);
    switch (e) {
      case 'ready': this.cue('ready'); break;
      case 'go': this.cue(s.retry ? 'again' : 'go'); w.onGo?.(s); break;
      case 'hold': this.cue('hold'); sfx.enter(); w.onHold?.(s); break;
      case 'eased': this.toast(getUiText(this.language).eased, 'warm'); break;
      case 'return':
        w.onSuccess?.(s.cur, s);
        this.win(w.anchor?.(), !s.retry);
        this.cue('return');
        break;
      case 'settle': w.onReturned?.(s.cur, s); break;
      case 'rep': {
        const t = getUiText(this.language);
        const rec = s.records[s.records.length - 1];
        this.hud.setReps(Math.max(this.hud.done, s.rep), s.o.reps);
        const fb = spec.feedback ? spec.feedback(rec, s) : (rec.lower >= s.o.minLower * 0.75 ? [t.cheers[s.rep % t.cheers.length], 'good'] : [t.slower, 'warm']);
        if (fb) { this.toast(fb[0], fb[1]); voiceGuide.say(fb[0], { protect: true }); }
        if (fb && fb[1] === 'warm') this.streak = 0;
        break;
      }
      case 'done': this.finish(); break;
    }
  }

  toast(text, tone) {
    const a = this.world.anchor?.();
    const p = a ? this.engine.project(a) : this.centre(0.4);
    this.hud.toast(text, { x: p.x, y: p.y - 100 }, tone);
  }

  // the set as a clinical record (schema stepd.exercise.v1)
  makeRecord(completed, out, stars) {
    const s = this.session, used = flatRoles(this.spec.signal.roles || []);
    const nodes = this.sensors && this.playSource === 'device' ? this.sensors.summary().nodes.filter((n) => used.includes(n.role)) : [];
    return buildSessionRecord({
      spec: this.spec, level: this.level, completed, records: s.records, repsTarget: s.o.reps, stars,
      points: this.hud.score, score: out?.score ?? 0, activeSeconds: this.playT, summary: out,
      inputSource: this.mixed ? 'mixed' : this.playSource, sensors: nodes,
      startedAt: this.startedAt, endedAt: new Date().toISOString(),
    });
  }

  // hand the record to the host; the summary chip shows what happened to it
  save(record) {
    this.saved = true;
    const show = (state) => { if (!this.scope.disposed) this.hud.setSaveState(state); };
    if (!isClinical(record)) { show('demo'); this.onSessionComplete?.(record); return; }
    if (!this.onSessionComplete) { show('local'); return; }
    show('saving');
    Promise.resolve()
      .then(() => this.onSessionComplete(record))
      .then((r) => show(r?.status || 'synced'), (e) => { console.error('session save failed', e); show('error'); });
  }

  finish() {
    this.state = 'done';
    this.releaseWake();
    this.cue('great');
    sfx.fanfare();
    this.world.onFinish?.();
    const a = this.world.anchor?.();
    if (a) this.burst.emit(a, this.engine.motion.reduced ? 30 : 80, { speed: 3, up: 3.6 });
    const secs = Math.round(this.playT);
    const out = this.spec.summary(this.session.stats(), this.session, this.world);
    const stars = out.score > 0.85 ? 3 : out.score > 0.6 ? 2 : 1;
    progress.record(this.spec.id, stars, { level: this.level, points: this.hud.score });
    this.hud.setSaveState(null);
    this.save(this.makeRecord(true, out, stars));
    this.after(SUMMARY_DELAY, () => {
      if (this.state !== 'done') return;
      const t = getUiText(this.language);
      const copy = getGameCopy(this.spec, this.language);
      voiceGuide.say(stars === 3 ? LINES.doneGreat : LINES.done, { respectProtect: true });
      this.hud.summary({
        stars,
        title: stars === 3 ? t.summaryGreat : stars === 2 ? t.summaryGood : t.summaryDone,
        sub: t.summarySub(this.session.o.reps, copy.unitWord, Math.floor(secs / 60), String(secs % 60).padStart(2, '0')),
        tiles: out.tiles,
        chart: out.chart,
        haul: this.wins,
      }, { onReplay: () => this.replay(), onHome: () => this.onExit() });
    });
  }

  // a replay rebuilds the world from scratch: no tween, flyer or object of the last round survives
  async replay() {
    if (this.state !== 'done' || this.loading) return;
    this.loading = true;
    this.hud.setSaveState(null);
    this.hud.hideCue();
    this.hud.countHide();
    this.engine.clear(this.scene);
    this.scene = null;
    this.buildRound();
    this.hud.setReps(0, this.spec.reps);
    this.hud.resetScore();
    this.world.update(0, this.value, this.status());
    await this.engine.show(this.scene);
    this.loading = false;
    if (this.scope.disposed) return;
    this.state = 'done';
    this.start();
  }

  // stopped early with at least one finished rep: save it as an incomplete set
  savePartial() {
    if (this.state !== 'play' || this.saved || !this.session?.records?.length) return;
    const out = (() => { try { return this.spec.summary(this.session.stats(), this.session, this.world); } catch { return null; } })();
    this.save(this.makeRecord(false, out, 0));
  }

  exit() {
    if (this.state === 'gone') return;
    this.savePartial();
    this.state = 'gone';
    this.engine.idle = false;
    voiceGuide.stop();
    this.scope.dispose();
    if (this.scene) this.engine.clear(this.scene);
    this.scene = null;
  }
}

export const band = (lo, hi) => ({ lo, hi, to: (lo + hi) / 2, tol: (hi - lo) / 2 });
export const in1 = (v, t) => v >= t.lo && v <= t.hi;
export const err1 = (v, t) => Math.min(1, Math.abs(v - t.to) / Math.max(1e-6, t.hi - t.lo));

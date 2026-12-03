import { I, COLLECT } from './icons.js';
import { sfx } from './sfx.js';
import { voiceGuide } from './voice.js';
import { drawPicto } from './pictogram.js';
import { SimpleView } from './simple.js';
import { prefs } from '../core/sensor.js';
import { getGameCopy, getUiText, translateCue } from '../i18n.js';

const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const pct = (min, max, v) => Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100));
const HOME_SHARE = 0.13;   // radar home zone, as a share of full lean
export const COUNT_WORDS = ['สาม', 'สอง', 'หนึ่ง', 'เริ่ม'];

// write only when the value changed (the HUD updates every frame; layout must not thrash)
const setText = (el, s) => { if (el && el._t !== s) { el._t = s; el.textContent = s; } };
const setHtml = (el, s) => { if (el && el._h !== s) { el._h = s; el.innerHTML = s; } };
const setStyle = (el, k, v) => { if (!el) return; const c = (el._s ||= {}); if (c[k] !== v) { c[k] = v; el.style[k] = v; } };
const setHidden = (el, on) => { if (el && el.hidden !== on) el.hidden = on; };

export const SAVE_TEXT = {
  saving: 'กำลังบันทึก…', synced: 'บันทึกแล้ว', queued: 'รอส่งเมื่อมีอินเทอร์เน็ต', 'pending-online': 'รอส่งเมื่อมีอินเทอร์เน็ต',
  demo: 'โหมดสาธิต ไม่บันทึก', local: 'บันทึกในเครื่องนี้', error: 'บันทึกไม่สำเร็จ ลองอีกครั้งภายหลัง',
};
// shown on the sensor card (display only, never spoken)
export const SENSOR_NOTE = {
  settling: 'กลับท่าเริ่มต้นและอยู่นิ่ง',
  battery: 'แบตเตอรี่เซนเซอร์ใกล้หมด กรุณาชาร์จก่อนฝึกต่อ',
  imu: 'เซนเซอร์วัดการเคลื่อนไหวขัดข้อง กำลังลองเริ่มใหม่…',
};

// Game overlay in the StepD layout: an app bar (back, logo, settings, pause), two stat cards under
// it (session progress with the score, and the live sensor reading against its target band) and a
// tip card at the bottom with the live movement figure. Sound, signal source and the therapist's
// trace sit in the settings popover so the patient sees a clean screen. Everything the HUD starts
// (timers, frames, listeners, animations) belongs to the run scope given to mount().
export class Hud {
  constructor(root, { assetBase = '', motion = { reduced: false }, language = 'th' } = {}) {
    this.root = root;
    this.assetBase = assetBase;
    this.motion = motion;
    this.language = language;
    this.score = 0;
    this.done = 0;
  }

  // positions inside the HUD root (the HUD may be embedded anywhere on a page)
  rel(rect) { const R = this.root.getBoundingClientRect(); return { left: rect.left - R.left, top: rect.top - R.top, width: rect.width, height: rect.height, right: rect.right - R.left, bottom: rect.bottom - R.top }; }
  size() { const R = this.root.getBoundingClientRect(); return { w: R.width, h: R.height }; }

  mount(spec, { onBack, onStart, onSource, onHear, onPause, onInsets, onView, onSensors, source = 'sim', backend = '', level = 0, robot = null, developerMode = false }, scope) {
    this.scope = scope.child('hud');
    const r = this.root;
    r.innerHTML = '';
    r.hidden = false;
    this.spec = spec;
    this.m = spec.meter;
    this.icon = COLLECT[spec.collect] || COLLECT.flower;
    this.score = 0;
    this.done = 0;
    this.total = null;
    this._cue = null;
    this.onBack = onBack;
    this.onPause = onPause;
    this.onView = onView;
    this.onSensors = onSensors;
    this.pause = null;
    this.countEl = null;
    this.sumEl = null;

    const bar = h('div', 'appbar');
    bar.setAttribute('role', 'banner');
    const back = h('button', 'nav-back', I.back);
    back.setAttribute('aria-label', 'กลับหน้าหลัก');
    back.onclick = () => onBack();
    const logo = h('img', 'appbar-logo');
    logo.src = this.assetBase + 'assets/stepd-logo.png';
    logo.alt = 'StepD';
    this.repBadge = null;
    this.srcChip = h('button', 'src-chip', '<i></i><span></span>');
    this.srcChip.setAttribute('aria-label', 'สถานะเซนเซอร์');
    this.srcChip.onclick = () => onSensors?.();
    const gear = h('button', 'icon-btn', I.gear);
    gear.setAttribute('aria-label', 'ตั้งค่า');
    const pause = h('button', 'icon-btn', I.pause);
    pause.setAttribute('aria-label', 'หยุดพัก');
    pause.onclick = () => this.pauseCard('pause');
    bar.append(back, logo, h('div', 'spacer'), this.srcChip, gear, pause);

    const t = getUiText(this.language);
    const copy = getGameCopy(spec, this.language);
    this.copy = copy;
    const stats = h('div', 'stats');
    this.progEl = h('section', 'stat stat-progress', `
      <div class="sp-main"><div class="pips" aria-hidden="true"></div><div class="pbar"><i></i></div><div class="sp-row"><span class="sp-name">${copy.name}</span><span class="sp-count"></span></div></div>
      <div class="score"><span class="score-ic">${I.scoreStar}</span><b>0</b></div>`);
    this.pEls = { pips: this.progEl.querySelector('.pips'), bar: this.progEl.querySelector('.pbar'), fill: this.progEl.querySelector('.pbar i'), count: this.progEl.querySelector('.sp-count'), pill: this.progEl.querySelector('.score'), num: this.progEl.querySelector('.score b'), ic: this.progEl.querySelector('.score-ic') };
    this.meterEl = this.buildMeter({ ...spec.meter, label: copy.meterLabel });
    stats.append(this.progEl, this.meterEl);
    r.append(bar, stats);
    back.setAttribute('aria-label', t.backHome);
    gear.setAttribute('aria-label', t.settings);
    pause.setAttribute('aria-label', t.pauseTitle);

    this.cueEl = h('div', 'cue', '<div class="ic"><canvas></canvas><span class="glyph"></span></div><div class="cue-body"><div class="cue-h"></div><div class="tx" aria-live="polite"></div></div>');
    this.cueEl.hidden = true;
    this.cueCanvas = this.cueEl.querySelector('canvas');
    this.cEls = { ic: this.cueEl.querySelector('.ic'), head: this.cueEl.querySelector('.cue-h'), glyph: this.cueEl.querySelector('.glyph'), tx: this.cueEl.querySelector('.tx') };
    r.append(this.cueEl);

    // simple view: a plain instrument in place of the game scene (chosen in settings)
    this.simple = new SimpleView(spec, { onPause: () => this.pauseCard('pause'), onStop: () => this.pauseCard('stop') });
    r.append(this.simple.el);

    this.settings(gear, { onSource, backend, developerMode });

    this.ringEl = h('div', 'ring pass', '<svg viewBox="0 0 128 128"><circle class="trk" cx="64" cy="64" r="54"/><circle class="prg" cx="64" cy="64" r="54" stroke-dasharray="339.3" stroke-dashoffset="339.3"/><text class="num" x="64" y="66"></text></svg>');
    this.rEls = { prg: this.ringEl.querySelector('.prg'), num: this.ringEl.querySelector('.num') };
    r.append(this.ringEl);

    this.intro(spec, onStart, onHear, level, robot);
    this.setReps(0, spec.reps);
    this.setView(prefs.view);
    this.setSource(source);

    // Esc closes the pause card (continue) or the settings popover
    this.scope.listen(r, 'keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (this.pause && this.pause.kind !== 'sensor') { e.preventDefault(); this.closePause(true); } else if (!this.pop.hidden) this.closePop();
      else if (this.sumEl && this.sumHome) { e.preventDefault(); this.sumHome(); }
    });

    // tell the engine how much of the screen the bars cover, so the scene centres in the free band
    // (on phones the stat cards step aside while the intro card is up, so only the bar counts then)
    this.layout = () => {
      if (this.scope.disposed) return;
      const intro = r.querySelector('.intro:not(.out)'), cs = getComputedStyle(r), { h: H } = this.size();
      const barB = this.rel(bar.getBoundingClientRect()).bottom, statsB = this.rel(stats.getBoundingClientRect()).bottom;
      const top = getComputedStyle(stats).visibility === 'hidden' ? barB : Math.max(barB, statsB);
      onInsets?.(top + 6, parseFloat(cs.getPropertyValue('--cue-space')) || 128, intro ? H - this.rel(intro.getBoundingClientRect()).top + 10 : null);
    };
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => this.layout());
      ro.observe(r);
      this.scope.add(() => ro.disconnect());
    } else this.scope.listen(window, 'resize', this.layout);
    this.scope.raf(this.layout);
  }

  unmount() {
    this.scope?.dispose();
    this.robot?.detach();
    this.robot = this.introCanvas = null;
    this.root.classList.remove('intro-up', 'show-progress', 'simple-on');
    this.pause = null;
    this.countEl = null;
    this.sumEl = null;
    this.root.innerHTML = '';
    this.root.hidden = true;
  }

  // settings popover: view, sound + voice, and (in developer mode only) signal source switcher
  settings(btn, { onSource, backend, developerMode = false }) {
    const t = getUiText(this.language);
    const pop = (this.pop = h('div', 'pop'));
    pop.hidden = true;
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', t.settings);
    const signalBlock = developerMode
      ? `<div class="pop-sec"><span>${t.signal}</span><div class="seg sig-seg three"><button data-s="device">${t.srcDevice}</button><button data-s="sim">${t.srcSim}</button><button data-s="manual">${t.srcManual}</button></div><div class="hint"></div></div>`
      : '';
    pop.innerHTML = `
      <div class="pop-h">${t.settings}</div>
      <div class="pop-sec"><span>${t.viewMode}</span><div class="seg view-seg"><button data-v="game">${t.gameView}</button><button data-v="simple">${t.simpleView}</button></div></div>
      <div class="pop-row"><span>${t.soundVoice}</span><button class="switch" role="switch" aria-label="${t.soundVoice}"><i></i></button></div>
      ${signalBlock}
      <canvas class="spark"></canvas>
      <div class="pop-meta"><i></i><span class="src"></span> · ${backend} · ${this.spec.channels.join(' · ')}</div>`;
    this.root.append(pop);
    this.spark = pop.querySelector('.spark');
    this.history = [];
    const sw = pop.querySelector('.switch');
    const paintSw = () => sw.setAttribute('aria-checked', String(!sfx.muted));
    sw.onclick = () => { const m = sfx.toggle(); voiceGuide.on = !m; paintSw(); };
    paintSw();
    this.viewSeg = pop.querySelectorAll('.view-seg button');
    this.viewSeg.forEach((b) => { b.onclick = () => { prefs.view = b.dataset.v; this.setView(b.dataset.v); }; });
    this.sigSeg = pop.querySelectorAll('.sig-seg button');
    this.hint = pop.querySelector('.hint');
    this.srcText = pop.querySelector('.src');
    this.sigSeg.forEach((b) => { b.onclick = () => onSource?.(b.dataset.s); });
    const outside = (e) => { const path = e.composedPath ? e.composedPath() : [e.target]; if (!path.includes(pop) && !path.includes(btn)) this.closePop(); };
    let off = null;
    this.closePop = () => { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); off?.(); off = null; };
    btn.setAttribute('aria-expanded', 'false');
    btn.onclick = () => {
      if (!pop.hidden) return this.closePop();
      pop.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      off = this.scope.listen(this.root.getRootNode(), 'pointerdown', outside);
    };
  }

  // the signal source the runner uses now
  setSource(src) {
    const t = getUiText(this.language);
    const srcText = { device: t.srcDevice, sim: t.srcSim, manual: t.srcManual };
    this.sigSeg?.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.s === src)));
    setText(this.srcText, srcText[src] || '');
    if (this.hint) {
      this.hint.hidden = src === 'sim';
      this.hint.textContent = src === 'manual' ? t.manualHint : src === 'device' ? t.deviceHint : '';
    }
    this.source = src;
    this.paintSrcChip();
  }

  // sensor summary from the hub: { connected, lowestBattery, live }
  setSensorStatus(s) { this.sensorState = s; this.paintSrcChip(); this.paintSensorNote(); }

  // what the waiting card asks for: charge, wait for a fault retry, or return to the start pose
  paintSensorNote() {
    const note = this.pause?.kind === 'sensor' ? this.pause.card.querySelector('.pc-note') : null;
    if (!note) return;
    const s = this.sensorState, key = s?.fault || (s?.settling ? 'settling' : null);
    note.hidden = !key;
    note.className = 'pc-note ' + (key || '');
    setText(note, key ? SENSOR_NOTE[key] : '');
  }

  paintSrcChip() {
    const c = this.srcChip;
    if (!c) return;
    const t = getUiText(this.language);
    const s = this.sensorState, dev = this.source === 'device';
    const cls = 'src-chip ' + (dev ? (s?.live ? 'ok' : 'warn') : 'demo');
    if (c.className !== cls) c.className = cls;
    const label = dev
      ? (s?.live ? (s?.lowestBattery != null ? `${s.lowestBattery}%` : '') : t.sensorWait)
      : t.demoMode;
    setText(c.querySelector('span'), label);
  }

  setView(v) {
    const simple = v === 'simple';
    this.root.classList.toggle('simple-on', simple);
    this.viewSeg?.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
    this.onView?.(v);
  }

  // every frame from the runner: feeds the simple view
  status(st, session, playT) {
    if (this.root.classList.contains('simple-on') && this.last) this.simple.update(this.last.v, this.last.o, st, session, playT, this.score);
  }

  get paused() { return !!this.pause; }
  get pauseKind() { return this.pause?.kind || null; }

  // a calm break, a check before ending (stop), or the sensor reconnect card (sensor):
  // everything waits for the patient. role=dialog, focus moves in and back out again.
  pauseCard(kind = 'pause') {
    if (this.pause) {
      if (this.pause.kind === kind) return;
      this.closePause(false);
    }
    this.closePop?.();
    const returnFocus = this.root.getRootNode().activeElement;
    this.onPause?.(true, kind);
    const veil = h('div', 'veil'), card = h('div', 'pause-card ' + kind);
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'pc-title');
    const t = getUiText(this.language);
    if (kind === 'stop') {
      card.innerHTML = `<div class="pc-ic">${I.stopSq}</div><h2 id="pc-title">${t.stopTitle}</h2><p>${t.stopBody}</p>
        <div class="actions"><button class="ghost-btn" data-a="exit">${I.home}${t.endSession}</button><button class="cta" data-a="go">${I.play}${t.continueBtn}</button></div>`;
    } else if (kind === 'sensor') {
      card.innerHTML = `<div class="pc-ic">${I.sensor}</div><h2 id="pc-title">${t.waitSensorTitle}</h2><p>${t.waitSensorBody}</p>
        <div class="pc-note" role="status" hidden></div>
        <div class="pc-wait" aria-hidden="true"><i></i><i></i><i></i></div>
        <div class="actions"><button class="ghost-btn" data-a="exit">${I.home}${t.exitGame}</button><button class="cta" data-a="sensors">${I.sensor}${t.checkSensors}</button></div>`;
    } else {
      card.innerHTML = `<div class="pc-ic">${I.pause}</div><h2 id="pc-title">${t.pauseTitle}</h2><p>${t.pauseBody}</p>
        <div class="actions"><button class="ghost-btn" data-a="exit">${I.home}${t.exitGame}</button><button class="cta" data-a="go">${I.play}${t.resume}</button></div>`;
    }
    card.querySelector('[data-a="go"]')?.addEventListener('click', () => this.closePause(true));
    card.querySelector('[data-a="sensors"]')?.addEventListener('click', () => this.onSensors?.());
    card.querySelector('[data-a="exit"]').addEventListener('click', () => this.onBack());
    this.root.append(veil, card);
    this.pause = { kind, veil, card, returnFocus };
    this.paintSensorNote();
    this.scope.timeout(() => card.querySelector('.cta')?.focus({ preventScroll: true }), 120);
  }

  // resume: true → tell the runner to continue
  closePause(resume = true) {
    const p = this.pause;
    if (!p) return;
    this.pause = null;
    p.veil.remove();
    p.card.remove();
    if (p.returnFocus && p.returnFocus.isConnected) p.returnFocus.focus?.({ preventScroll: true });
    if (resume) this.onPause?.(false, p.kind);
  }

  // intro: the 3D demonstrator (2D figure until it loads, or if 3D is unavailable), level and
  // target, one sentence, one button that works once
  intro(spec, onStart, onHear, level, robot) {
    const t = getUiText(this.language);
    const copy = this.copy || getGameCopy(spec, this.language);
    const card = h('div', 'intro');
    card.setAttribute('role', 'region');
    card.setAttribute('aria-label', copy.action);
    const goal = spec.levels?.[level]?.label;
    card.innerHTML = `
      <div class="intro-art"><canvas class="picto"></canvas></div>
      <div class="intro-body">
        <div class="eyebrow">${copy.placement}${goal ? ` · ${t.goalPrefix} ${goal}` : ''}</div>
        <h2>${copy.action}</h2>
        <p>${copy.howto}</p>
        <div class="row"><button class="cta">${I.play}${t.startExercise}</button><button class="ghost-btn hear"${voiceGuide.available ? '' : ' hidden'}>${I.sound}${t.hearAgain}</button></div>
      </div>`;
    this.introCanvas = card.querySelector('canvas');
    const art = card.querySelector('.intro-art');
    robot?.get().then((stage) => {
      if (!stage || this.scope.disposed || !this.introCanvas || !card.isConnected) return;
      stage.setSpec(spec);
      stage.attach(art);
      art.classList.add('has-robot');
      this.robot = stage;
    });
    this.root.classList.add('intro-up');
    const cta = card.querySelector('.cta');
    cta.addEventListener('click', () => {
      if (cta.disabled) return;
      sfx.unlock();
      if (onStart() === false) return;
      cta.disabled = true;   // a double tap must not start two countdowns
      this.introCanvas = null;
      this.robot?.detach();
      this.robot = null;
      card.classList.add('out');
      this.root.classList.remove('intro-up');
      this.scope.timeout(() => { card.remove(); this.layout?.(); }, this.motion.reduced ? 0 : 350);
    });
    const hear = card.querySelector('.hear');
    hear.addEventListener('click', () => { sfx.unlock(); onHear(); });
    voiceGuide.ready.then(() => { if (!this.scope.disposed) hear.hidden = !voiceGuide.available; });
    this.root.append(card);
    this.scope.timeout(() => { if (!cta.disabled) cta.focus({ preventScroll: true }); }, 400);
  }

  // called every frame by the runner with the current pose value(s)
  figure(t, s, ghost) {
    if (this.robot) this.robot.render(t, s);
    else if (this.introCanvas) drawPicto(this.introCanvas, this.spec, t, { s, ghost });
    if (!this.cueEl.hidden && this.cueEl.classList.contains('picto')) drawPicto(this.cueCanvas, this.spec, t, { s, ghost, bare: true });
  }

  // live reading card: label and big value on the left, a horizontal bar with the target band on the right
  buildMeter(m) {
    const t = getUiText(this.language);
    const el = h('section', 'stat stat-live meter t-' + m.type);
    const bar = '<div class="hbar"><div class="band r"></div><div class="band t"></div><div class="fill"></div><div class="knob"></div></div>';
    const viz = m.type === 'dual' ? [t.left, t.right].map((s) => `<div class="lane"><small>${s}</small>${bar}</div>`).join('') : bar;
    el.innerHTML = `
      <div class="lv-val"><div class="lbl">${m.label}</div><div class="val"></div></div>
      <div class="lv-viz">${viz}<div class="lv-row"><span class="lv-hint"></span>${m.sub ? '<span class="lv-sub"></span>' : ''}<span class="lv-max"></span></div></div>
      ${m.type === 'radar' ? '<div class="radar"><div class="home"></div><div class="tgt"></div><div class="dot"></div></div>' : ''}`;
    this.subEl = el.querySelector('.lv-sub');
    this.mEls = {
      bars: [...el.querySelectorAll('.hbar')].map((b) => ({ t: b.querySelector('.band.t'), r: b.querySelector('.band.r'), fill: b.querySelector('.fill'), knob: b.querySelector('.knob') })),
      val: el.querySelector('.val'), hint: el.querySelector('.lv-hint'), max: el.querySelector('.lv-max'), dot: el.querySelector('.dot'), tgt: el.querySelector('.tgt'),
    };
    this._hit = null;
    return el;
  }

  meter(v, { hit = false, tgt = null, rest = null } = {}) {
    this.last = { v, o: { hit, tgt, rest } };
    const t = getUiText(this.language);
    const m = this.m, E = this.mEls, unit = m.unit ?? '';
    const fmt = (x) => (m.fmt ? m.fmt(x) : Math.round(x));
    const f1 = (x) => x.toFixed(1) + '%';
    const place = (b, val, lo, hi, rlo, rhi, min = m.min, max = m.max) => {
      const P = (x) => pct(min, max, x);
      setHidden(b.t, lo == null);
      if (lo != null) { setStyle(b.t, 'left', f1(P(lo))); setStyle(b.t, 'width', f1(P(hi) - P(lo))); }
      setHidden(b.r, rlo == null);
      if (rlo != null) { setStyle(b.r, 'left', f1(P(rlo))); setStyle(b.r, 'width', f1(P(rhi) - P(rlo))); }
      setStyle(b.fill, 'width', f1(P(val)));
      setStyle(b.knob, 'left', f1(P(val)));
    };
    let val = '', aim = '', max = '';
    if (m.type === 'vbar') {
      place(E.bars[0], v, tgt?.lo, tgt?.hi, rest?.[0], rest?.[1]);
      val = `${fmt(v)}<small>${unit}</small>`;
      if (tgt) aim = `${t.targetPrefix} ${fmt(tgt.lo)}–${fmt(tgt.hi)}${unit}`;
      max = `${t.maxPrefix} ${fmt(m.max)}${unit}`;
    } else if (m.type === 'dual') {
      E.bars.forEach((b, i) => place(b, v[i], tgt?.[i]?.lo, tgt?.[i]?.hi, rest?.[0], rest?.[1]));
      val = `${fmt(Math.max(...v))}<small>°</small>`;
      const targetBand = tgt?.find?.(Boolean);
      if (targetBand) aim = `${t.targetPrefix} ${fmt(targetBand.lo)}–${fmt(targetBand.hi)}°`;
      max = `${t.maxPrefix} ${fmt(m.max)}°`;
    } else if (m.type === 'radar') {
      const amt = tgt ? Math.max(0, (v[0] * tgt.x + v[1] * tgt.y) / Math.hypot(tgt.x, tgt.y)) : Math.hypot(v[0], v[1]);
      place(E.bars[0], amt, tgt ? tgt.dist - tgt.r : null, tgt ? tgt.dist + tgt.r : null, 0, HOME_SHARE, 0, 1);
      val = `${Math.round(amt * 100)}<small>%</small>`;
      if (tgt) aim = `${t.targetPrefix} ${Math.round((tgt.dist - tgt.r) * 100)}–${Math.round((tgt.dist + tgt.r) * 100)}%`;
      max = `${t.maxPrefix} 100%`;
      const k = 0.82;
      setStyle(E.dot, 'left', `${(50 + v[0] * k * 50).toFixed(1)}%`);
      setStyle(E.dot, 'top', `${(50 - v[1] * k * 50).toFixed(1)}%`);
      setHidden(E.tgt, !tgt);
      if (tgt) { setStyle(E.tgt, 'left', `${50 + tgt.x * k * 50}%`); setStyle(E.tgt, 'top', `${50 - tgt.y * k * 50}%`); }
    } else if (m.type === 'split') {
      place(E.bars[0], v, tgt?.lo, tgt?.hi, rest?.[0], rest?.[1], 0, 1);
      val = `${Math.round((1 - v) * 100)}<small> : </small>${Math.round(v * 100)}`;
      if (tgt) aim = tgt.side === 'L' ? `${t.targetPrefix} ${t.left} ${Math.round((1 - tgt.hi) * 100)}–${Math.round((1 - tgt.lo) * 100)}%` : `${t.targetPrefix} ${t.right} ${Math.round(tgt.lo * 100)}–${Math.round(tgt.hi * 100)}%`;
      max = t.leftRight;
    }
    if (this._hit !== hit) { this._hit = hit; this.meterEl.classList.toggle('hit', hit); }
    setHtml(E.val, val);
    setText(E.hint, hit ? t.holdNow : aim);
    setText(E.max, max);
  }

  // rightShare null: no force measurement → the line is hidden rather than showing a made-up value
  meterSub(rightShare) {
    const has = Number.isFinite(rightShare);
    this.simple.sub = has ? rightShare : null;
    if (!this.subEl) return;
    setHidden(this.subEl, !has);
    if (has) setText(this.subEl, `ลงน้ำหนัก ซ้าย ${Math.round((1 - rightShare) * 100)} · ขวา ${Math.round(rightShare * 100)}`);
  }

  // icon: 'picto' (live figure), 'arrow' (rot), 'hold', 'check', 'foot'
  cue(icon, text, { tone = '', rot = 0, flip = false } = {}) {
    const el = this.cueEl, E = this.cEls;
    const key = icon + text + tone + rot + flip;
    if (this._cue === key) { el.hidden = false; return false; }
    this._cue = key;
    const usePicto = icon === 'picto' || (icon === 'hold' && this.spec.cueIcon === 'picto');
    el.className = 'cue ' + tone + (usePicto ? ' picto' : '');
    E.head.textContent = tone === 'good' ? 'เยี่ยมมาก!' : tone === 'hold' ? 'ถึงเป้าแล้ว ค้างไว้' : 'ทำตามนี้';
    E.glyph.innerHTML = usePicto ? '' : I[icon] || I.arrow;
    const svg = E.glyph.querySelector('svg');
    if (svg && icon === 'arrow') svg.style.rotate = `${rot}deg`;
    if (svg && flip) svg.style.scale = '-1 1';
    const displayText = translateCue(text, this.language);
    E.tx.textContent = displayText;
    this.simple?.cue(displayText, tone);
    if (!this.motion.reduced) { E.tx.classList.remove('swap'); void E.tx.offsetWidth; E.tx.classList.add('swap'); }
    el.hidden = false;   // only once its content is in place
    return true;
  }

  hideCue() { this.cueEl.hidden = true; this._cue = null; }

  holdProgress(k) { const s = String(Math.round(k * 1000) / 1000); if (this._k !== s) { this._k = s; this.cueEl.style.setProperty('--k', s); } }

  pulse() {
    if (this.motion.reduced) return;
    const ic = this.cEls.ic;
    ic.classList.remove('beat'); void ic.offsetWidth; ic.classList.add('beat');
  }

  tempo(parts) {
    let t = this.cueEl.querySelector('.tempo');
    if (!parts) { t?.remove(); return; }
    if (!t) {
      t = h('div', 'tempo', parts.map((p) => `<i class="${p.hold ? 'h' : ''}"><b></b></i>`).join(''));
      this.cueEl.append(t);
    }
    t.querySelectorAll('b').forEach((b, i) => setStyle(b, 'width', Math.round(parts[i].k * 100) + '%'));
  }

  // progress: a row of pips for short sets (≤ 10), a bar for longer ones
  setReps(done, total = this.total) {
    const E = this.pEls;
    if (total !== this.total) {
      this.total = total;
      const pips = total > 0 && total <= 10;
      E.pips.innerHTML = pips ? Array.from({ length: total }, () => '<i></i>').join('') : '';
      E.pips.hidden = !pips;
      E.bar.hidden = pips;
      this._pipDone = -1;
    }
    this.done = done;
    if (this._pipDone !== done) {
      [...E.pips.children].forEach((p, i) => p.classList.toggle('on', i < done));
      this._pipDone = done;
    }
    setStyle(E.fill, 'width', (total ? (done / total) * 100 : 0) + '%');
    const unit = this.copy?.unitWord || (this.language === 'th' ? (this.spec.unitWord || 'ครั้ง') : 'reps');
    const repLabel = `${done}/${total} ${unit}`;
    setText(E.count, repLabel);
    setText(this.repBadge?.querySelector('span'), `${done}/${total}`);
  }

  // portrait screens show one card: the live reading, swapped for the progress card for a while
  // after each success (the reward flies into it), then back to the live reading
  flashProgress(ms = 3400) {
    this.root.classList.add('show-progress');
    this._flashOff?.();
    this._flashOff = this.scope.timeout(() => this.root.classList.remove('show-progress'), ms);
  }

  // points land on the score pill and count up
  addScore(n) {
    const E = this.pEls, from = this.score, to = (this.score += n), t0 = performance.now();
    this._countOff?.();
    if (this.motion.reduced) { E.num.textContent = to.toLocaleString('en-US'); return; }
    const step = (now) => {
      const k = Math.min(1, Math.max(0, (now - t0) / 650));
      E.num.textContent = Math.round(from + (to - from) * (1 - (1 - k) ** 3)).toLocaleString('en-US');
      if (k < 1) this._countOff = this.scope.raf(step);
    };
    this._countOff = this.scope.raf(step);
    const plus = h('span', 'plus', '+' + n);
    E.pill.append(plus);
    this.scope.timeout(() => plus.remove(), 1200);
    E.pill.classList.remove('got'); void E.pill.offsetWidth; E.pill.classList.add('got');
  }

  resetScore() {
    this._countOff?.();
    this.score = 0;
    this.pEls.num.textContent = '0';
  }

  // the collectible flies from the scene to the score pill; `done` runs exactly once
  fly(from, done) {
    let fired = false;
    const finish = () => { if (fired || this.scope.disposed) return; fired = true; done?.(); };
    if (this.root.classList.contains('simple-on') || this.motion.reduced || typeof Element.prototype.animate !== 'function') { finish(); return; }
    this.flashProgress();
    const b = h('div', 'flyer pass', this.icon);
    const to = this.rel(this.pEls.ic.getBoundingClientRect());
    b.style.left = from.x + 'px';
    b.style.top = from.y + 'px';
    this.root.append(b);
    const dx = to.left + to.width / 2 - from.x, dy = to.top + to.height / 2 - from.y;
    const anim = this.scope.track(b.animate([
      { transform: 'translate(-50%,-50%) scale(.4)', opacity: 0 },
      { transform: 'translate(-50%,-50%) scale(1.7)', opacity: 1, offset: 0.25 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.5)`, opacity: 0.9 },
    ], { duration: 1100, easing: 'cubic-bezier(.5,0,.3,1)' }));
    anim.finished.then(() => { b.remove(); finish(); }, () => b.remove());
  }

  banner(text) {
    const b = h('div', 'banner pass', `<span>${text}</span>`);
    b.setAttribute('role', 'status');
    this.root.append(b);
    this.scope.timeout(() => b.remove(), 2300);
  }

  ring(pos, k, { on = false, done = false, label = '' } = {}) {
    const el = this.ringEl;
    if (this._ringOn !== on) { this._ringOn = on; el.classList.toggle('on', on); }
    if (this._ringDone !== done) { this._ringDone = done; el.classList.toggle('done', done); }
    if (pos) {
      const { w: W, h: H } = this.size();
      const padX = Math.min(64, W * 0.25);
      const x = Math.max(padX, Math.min(W - padX, pos.x));
      const y = Math.max(110, Math.min(H - 110, pos.y));
      setStyle(el, 'translate', `${Math.round(x)}px ${Math.round(y)}px`);
    }
    const off = (339.3 * (1 - k)).toFixed(1);
    if (this._ringK !== off) { this._ringK = off; this.rEls.prg.setAttribute('stroke-dashoffset', off); }
    setText(this.rEls.num, label);
  }

  toast(text, pos, tone = 'good') {
    const { w: W, h: H } = this.size();
    if (this.root.classList.contains('simple-on')) {
      const r = this.rel(this.simple.stage.getBoundingClientRect());
      pos = { x: r.left + r.width / 2, y: r.top + r.height * 0.3 };
    }
    const t = h('div', 'toast ' + tone, text);
    t.setAttribute('role', 'status');
    t.style.left = Math.round(pos?.x ?? W / 2) + 'px';
    t.style.top = Math.round(pos?.y ?? H * 0.42) + 'px';
    this.root.append(t);
    // Clamp inside the viewport using measured pill dimensions so toasts near edges are never clipped
    const halfW = (t.offsetWidth || 160) / 2;
    const halfH = (t.offsetHeight || 44) / 2;
    const minX = Math.min(W / 2, halfW + 16);
    const maxX = Math.max(W / 2, W - halfW - 16);
    const minY = Math.min(H / 2, 128 + halfH);
    const maxY = Math.max(H / 2, H - 104 - halfH);
    const clampedX = Math.max(minX, Math.min(maxX, pos?.x ?? W / 2));
    const clampedY = Math.max(minY, Math.min(maxY, pos?.y ?? H * 0.42));
    t.style.left = Math.round(clampedX) + 'px';
    t.style.top = Math.round(clampedY) + 'px';
    this.scope.timeout(() => t.remove(), 1900);
  }

  // the countdown is driven by the runner's game clock; the HUD only draws it
  countShow(label, go = false) {
    if (!this.countEl) { this.countEl = h('div', 'countdown'); this.countEl.setAttribute('aria-live', 'assertive'); this.root.append(this.countEl); }
    this.countEl.innerHTML = go ? `<div class="go">${label}</div>` : `<div>${label}</div>`;
  }

  countHide() { this.countEl?.remove(); this.countEl = null; }

  trace(v, tgt) {
    const c = this.spark, m = this.m;
    const val = Array.isArray(v) ? (m.type === 'radar' ? Math.hypot(v[0], v[1]) : Math.max(...v)) : v;
    this.history.push(val);
    if (this.history.length > 180) this.history.shift();
    if (this.pop.hidden) return;   // draw only while the therapist has the popover open
    const w = c.clientWidth, ht = c.clientHeight;
    if (!w) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(ht * dpr); }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const lo = m.type === 'radar' ? 0 : m.min, hi = m.max;
    g.clearRect(0, 0, w, ht);
    const y = (x) => ht - 3 - ((x - lo) / (hi - lo)) * (ht - 6);
    if (tgt && tgt.lo != null) { g.fillStyle = 'rgba(244,165,60,.2)'; g.fillRect(0, y(tgt.hi), w, y(tgt.lo) - y(tgt.hi)); }
    g.beginPath();
    this.history.forEach((x, i) => { const px = (i / 179) * w; i ? g.lineTo(px, y(x)) : g.moveTo(px, y(x)); });
    g.strokeStyle = '#0b7280';
    g.lineWidth = 1.6;
    g.lineJoin = 'round';
    g.stroke();
  }

  summary({ stars, title, sub, tiles, chart, haul, save = null }, { onReplay, onHome }) {
    const t = getUiText(this.language);
    const veil = h('div', 'veil');
    const card = h('div', 'summary');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'sum-title');
    card.innerHTML = `
      <div class="sum-head"><div class="stars" aria-label="${stars} stars">${[0, 1, 2].map((i) => I.star(i < stars)).join('')}</div>
        <div class="sum-title"><h2 id="sum-title">${title}</h2><p>${sub}</p></div>
        <div class="hauls"><div class="haul">${this.icon}<b>× ${haul ?? this.done}</b></div><div class="haul pts">${I.scoreStar}<b>${this.score.toLocaleString('en-US')}</b></div></div></div>
      <div class="save-chip" role="status" hidden><i></i><span></span></div>
      <div class="tiles">${tiles.map((tile) => `<div class="tile"><div class="k">${tile.k}</div><div class="v">${tile.v}<small>${tile.u || ''}</small></div><div class="n">${tile.n || ''}</div></div>`).join('')}</div>
      ${chart ? this.chartSvg(chart) : ''}
      <div class="sum-foot">${this.language === 'th' ? `${this.spec.muscle.th} · ${this.spec.muscle.en}` : this.spec.muscle.en}</div>
      <div class="actions"><button class="ghost-btn" data-a="replay">${I.replay}${t.replay}</button><button class="cta" data-a="home">${I.home}${t.home}</button></div>`;
    const replay = card.querySelector('[data-a="replay"]');
    replay.addEventListener('click', () => { if (replay.disabled) return; replay.disabled = true; veil.remove(); card.remove(); this.sumEl = null; onReplay(); });
    card.querySelector('[data-a="home"]').addEventListener('click', () => onHome());
    this.sumHome = onHome;
    this.root.append(veil, card);
    this.sumEl = card;
    if (save || this.saveState) this.setSaveState(save || this.saveState);
    this.hideCue();
    this.scope.timeout(() => card.querySelector('.cta')?.focus({ preventScroll: true }), 500);
  }

  // saving / synced / queued / demo / local / error
  setSaveState(state) {
    this.saveState = state;
    const chip = this.sumEl?.querySelector('.save-chip');
    if (!chip) return;
    const t = getUiText(this.language);
    chip.hidden = !state;
    chip.className = 'save-chip ' + (state || '');
    chip.querySelector('span').textContent = t.save[state] || SAVE_TEXT[state] || '';
  }

  chartSvg({ values, lo, hi, min, max, unit, label }) {
    const W = 640, H = 120, padL = 8, padR = 44, padB = 22, padT = 8;
    const n = Math.max(1, values.length), bw = (W - padL - padR) / n;
    const y = (v) => padT + (1 - (v - min) / (max - min)) * (H - padT - padB);
    const bars = values.map((v, i) => {
      const x = padL + i * bw + bw * 0.22, top = y(Math.max(min, Math.min(max, Number.isFinite(v) ? v : min)));
      const inBand = v >= lo && v <= hi + (max - min) * 0.02;
      return `<rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${(bw * 0.56).toFixed(1)}" height="${(H - padB - top).toFixed(1)}" rx="5" fill="${inBand ? '#0b7280' : '#9fd6cf'}"/>
        <text x="${(x + bw * 0.28).toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="13" fill="#5a7480" font-family="Prompt, sans-serif">${i + 1}</text>`;
    }).join('');
    return `<div class="chart"><div class="chart-h"><span>${label}</span><span><i style="background:#fdebd0;box-shadow:inset 0 0 0 1.5px #f4a53c"></i>ช่วงเป้าหมาย <i style="background:#0b7280;margin-left:10px"></i>ถึงเป้า</span></div>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">
        <rect x="${padL}" y="${y(hi).toFixed(1)}" width="${W - padL - padR}" height="${(y(lo) - y(hi)).toFixed(1)}" fill="#fdebd0" stroke="#f4a53c" stroke-width="1.2" rx="4"/>
        <line x1="${padL}" x2="${W - padR}" y1="${H - padB}" y2="${H - padB}" stroke="#d3dfdc"/>
        ${bars}
        <text x="${W - padR + 6}" y="${(y(hi) + 4).toFixed(1)}" font-size="13" fill="#3d5a63" font-family="Prompt, sans-serif">${hi}${unit}</text>
        <text x="${W - padR + 6}" y="${(y(lo) + 4).toFixed(1)}" font-size="13" fill="#3d5a63" font-family="Prompt, sans-serif">${lo}${unit}</text>
      </svg></div>`;
  }
}

import { I, GAME_ART, COIN } from './icons.js';
import { progress, LEVELS, DAILY_GOAL } from '../core/progress.js';
import { prefs } from '../core/sensor.js';
import { sfx } from './sfx.js';
import { getGameCopy, getUiText } from '../i18n.js';

const HUES = {
  watering: [148, 48], marble: [212, 62], sunrise: [176, 60], lantern: [234, 48], march: [134, 44],
  bell: [196, 70], mango: [160, 52], bridge: [222, 58], scale: [188, 64],
};
const tones = ([h, s]) => `--ac:hsl(${h} ${s}% 36%);--ac-deep:hsl(${h} ${s}% 26%);--ac-line:hsl(${h} ${s}% 78%);--ac-soft:hsl(${h} ${Math.min(s + 10, 90)}% 95%)`;
const fmt = (n) => n.toLocaleString('en-US');
const RING = 2 * Math.PI * 26;

export class Hub {
  constructor(root, games, { onPick, onExit = null, onSensors = null, assetBase = '', scope, patientName = '', activities = [], language = 'en' }) {
    Object.assign(this, { root, games, onPick, onExit, onSensors, assetBase, patientName, activities, language });
    this.scope = scope.child('hub');
    this.hideOff = null;
  }

  greeting() {
    const t = getUiText(this.language);
    const h = new Date().getHours();
    return h < 12 ? t.greetingMorning : h < 17 ? t.greetingAfternoon : t.greetingEvening;
  }

  render() {
    const t = getUiText(this.language);
    const exit = this.onExit ? `<button class="nav-back hub-exit" aria-label="${t.backHome}">${I.back}</button>` : '';
    this.root.innerHTML = `
      <div class="hub-bar" role="banner">${exit}<img class="brand-logo" src="${this.assetBase}assets/stepd-logo.png" alt="StepD"><div class="spacer"></div>
        <button class="sensor-pill demo" aria-label="${t.srcDevice}"><i></i><span>${t.connectSensor}</span></button>
        <button class="icon-btn hub-gear" aria-label="${t.settings}" aria-expanded="false">${I.gear}</button></div>
      <div class="pop hub-pop" role="dialog" aria-label="${t.settings}" hidden><div class="pop-h">${t.settings}</div>
        <div class="pop-sec"><span>${t.viewMode}</span><div class="seg view-seg"><button data-v="game">${t.gameView}</button><button data-v="simple">${t.simpleView}</button></div>
        <div class="hint">${t.simpleHint}</div></div></div>
      <main class="hub-inner">
        <section class="hub-head">
          <div class="head-text"><span class="hello"></span><h1>${t.hubTitle}</h1></div>
          <div class="head-stats-card">
            <div class="stat-col goal" role="img">
              <div class="goal-ring">
                <svg viewBox="0 0 64 64" aria-hidden="true"><circle class="trk" cx="32" cy="32" r="26"/><circle class="prg" cx="32" cy="32" r="26" stroke-dasharray="${RING.toFixed(1)}" stroke-dashoffset="${RING.toFixed(1)}"/></svg>
                <b class="goal-num">0/${DAILY_GOAL}</b>
              </div>
              <span class="stat-lbl">${t.today}</span>
            </div>
            <div class="stat-col streak">
              <div class="stat-val-row"><span class="flame" aria-hidden="true">${I.up}</span><b>0</b></div>
              <span class="stat-lbl">${t.streak}</span>
            </div>
            <div class="stat-col points">
              <div class="stat-val-row"><span class="coin">${COIN}</span><b>0</b></div>
              <span class="stat-lbl">${t.points}</span>
            </div>
          </div>
        </section>
        <div class="game-list"></div>
      </main>`;
    this.root.querySelector('.hub-exit')?.addEventListener('click', () => this.onExit());
    this.root.querySelector('.sensor-pill').addEventListener('click', () => this.onSensors?.());
    this.settings();
    const list = this.root.querySelector('.game-list');
    this.activities.forEach((a, i) => list.append(this.activityCard(a, i)));
    const offset = this.activities.length;
    if (offset) {
      const heading = document.createElement('h2');
      heading.className = 'list-h';
      heading.textContent = t.muscleHeading(this.games.length);
      list.append(heading);
    }
    this.games.forEach((spec, i) => {
      const copy = getGameCopy(spec, this.language);
      const card = document.createElement('article');
      card.className = 'game';
      card.dataset.id = spec.id;
      card.style.cssText = tones(HUES[spec.id] || [176, 60]) + `;--i:${i + offset}`;
      card.innerHTML = `
        <div class="g-icon">${GAME_ART[spec.id] || ''}</div>
        <div class="g-title"><span class="g-action">${copy.action}</span><h2>${copy.name}</h2></div>
        <button class="cta g-start"></button>
        <div class="g-levels" role="radiogroup" aria-label="${t.level(1)}">
          ${Array.from({ length: LEVELS }, (_, l) => `<button role="radio" data-l="${l}"><span>${t.level(l + 1)}</span><i class="lv-stars"></i></button>`).join('')}
        </div>`;
      card.querySelectorAll('.g-levels button').forEach((b) => {
        b.onclick = () => { progress.setLevel(spec.id, +b.dataset.l); this.paintCard(card); };
      });
      card.querySelector('.g-start').onclick = () => { sfx.unlock(); this.onPick(spec.id, progress.level(spec.id)); };
      list.append(card);
    });
    this.root.classList.add('first');
    this.scope.timeout(() => this.root.classList.remove('first'), 1200);
    this.refresh();
  }

  activityCard(a, i) {
    const t = getUiText(this.language);
    const card = document.createElement('article');
    card.className = 'game activity';
    card.dataset.id = a.id;
    card.style.cssText = tones(a.hue || [148, 48]) + `;--i:${i}`;
    card.innerHTML = `
      <div class="g-icon">${GAME_ART[a.id] || ''}</div>
      <div class="g-title"><span class="g-action">${a.action || ''}</span><h2>${a.name}</h2></div>
      <button class="cta g-start">${I.play}${a.cta || t.start}</button>`;
    card.querySelector('.g-start').onclick = () => a.onOpen?.();
    return card;
  }

  settings() {
    const btn = this.root.querySelector('.hub-gear'), pop = this.root.querySelector('.hub-pop');
    const paint = () => pop.querySelectorAll('.view-seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === prefs.view)));
    pop.querySelectorAll('.view-seg button').forEach((b) => { b.onclick = () => { prefs.view = b.dataset.v; paint(); }; });
    let off = null;
    const outside = (e) => { const p = e.composedPath ? e.composedPath() : [e.target]; if (!p.includes(pop) && !p.includes(btn)) close(); };
    const close = () => { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); off?.(); off = null; };
    btn.onclick = () => {
      if (!pop.hidden) return close();
      pop.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      off = this.scope.listen(this.root.getRootNode(), 'pointerdown', outside);
    };
    this.scope.listen(pop, 'keydown', (e) => { if (e.key === 'Escape') { close(); btn.focus(); } });
    paint();
  }

  paintCard(card) {
    const t = getUiText(this.language);
    const id = card.dataset.id, level = progress.level(id);
    card.querySelector('.g-start').innerHTML = `${I.play}${t.start}`;
    card.querySelectorAll('.g-levels button').forEach((b) => {
      const l = +b.dataset.l, stars = progress.levelStars(id, l);
      b.setAttribute('aria-checked', String(l === level));
      b.querySelector('.lv-stars').innerHTML = stars ? '★'.repeat(stars) : '';
    });
    card.classList.toggle('done-today', progress.doneToday(id));
  }

  setPatientName(name) {
    this.patientName = name || '';
    const t = getUiText(this.language);
    const hello = this.root.querySelector('.hello');
    if (hello) hello.textContent = this.greeting() + (this.patientName ? `${t.namePrefix}${this.patientName}` : '');
  }

  setSensors(s) {
    const pill = this.root.querySelector('.sensor-pill');
    if (!pill) return;
    const t = getUiText(this.language);
    const n = s?.connected || 0;
    const warn = s?.fault || (s?.lowestBattery != null && s.lowestBattery < 20);
    pill.className = 'sensor-pill ' + (n ? (warn ? 'warn' : 'ok') : 'demo');
    pill.querySelector('span').textContent = s?.fault === 'battery'
      ? t.batteryLow
      : n ? t.sensorConnected(n, s.lowestBattery) : t.connectSensor;
  }

  refresh() {
    const t = getUiText(this.language);
    const pts = progress.points(), last = progress.lastGame(), today = progress.today(), streak = progress.streak();
    this.root.querySelector('.hello').textContent = this.greeting() + (this.patientName ? `${t.namePrefix}${this.patientName}` : '');
    const ptB = this.root.querySelector('.points b');
    if (ptB) ptB.textContent = fmt(pts.total);
    const k = Math.min(1, today / DAILY_GOAL);
    this.root.querySelector('.goal .prg').setAttribute('stroke-dashoffset', (RING * (1 - k)).toFixed(1));
    this.root.querySelector('.goal').classList.toggle('met', today >= DAILY_GOAL);
    const goalNum = this.root.querySelector('.goal-num');
    if (goalNum) goalNum.textContent = `${Math.min(today, 99)}/${DAILY_GOAL}`;
    const streakB = this.root.querySelector('.streak b');
    if (streakB) streakB.textContent = String(streak);
    this.root.querySelectorAll('.game:not(.activity)').forEach((card) => {
      card.classList.toggle('last', card.dataset.id === last);
      this.paintCard(card);
    });
  }

  hide() {
    this.showOff?.();
    this.showOff = null;
    this.root.classList.add('leaving');
    this.hideOff?.();
    this.hideOff = this.scope.timeout(() => { this.hideOff = null; this.root.hidden = true; }, 450);
  }

  show() {
    this.hideOff?.();
    this.hideOff = null;
    this.root.hidden = false;
    this.refresh();
    this.showOff?.();
    this.showOff = this.scope.raf(() => { this.showOff = null; this.root.classList.remove('leaving'); });
  }

  dispose() { this.scope.dispose(); this.root.innerHTML = ''; }
}

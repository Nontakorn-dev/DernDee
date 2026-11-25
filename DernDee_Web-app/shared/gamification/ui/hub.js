import { I, GAME_ART, COIN } from './icons.js';
import { progress, LEVELS, DAILY_GOAL } from '../core/progress.js';
import { prefs } from '../core/sensor.js';
import { sfx } from './sfx.js';

// Each game keeps its own tone within the blue-green theme, alternating greener and bluer so
// neighbouring cards never look alike: [hue, saturation].
const HUES = {
  watering: [148, 48], marble: [212, 62], sunrise: [176, 60], lantern: [234, 48], march: [134, 44],
  bell: [196, 70], mango: [160, 52], bridge: [222, 58], scale: [188, 64],
};
const tones = ([h, s]) => `--ac:hsl(${h} ${s}% 36%);--ac-deep:hsl(${h} ${s}% 26%);--ac-line:hsl(${h} ${s}% 78%);--ac-soft:hsl(${h} ${Math.min(s + 10, 90)}% 95%)`;
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'สวัสดีตอนเช้า' : h < 17 ? 'สวัสดีตอนบ่าย' : 'สวัสดีตอนเย็น'; };
const fmt = (n) => n.toLocaleString('en-US');
const RING = 2 * Math.PI * 26;

// Home screen: greeting, today's goal and streak, points and sensors, then the host's activities
// (e.g. Free Walk) and one card per game with its working muscle, posture, the kit it needs and its
// three levels (ด่าน 1–3).
//   activity = { id, name, action, blurb, chips: [], kit, cta, hue: [h, s], onOpen }
export class Hub {
  constructor(root, games, { onPick, onExit = null, onSensors = null, assetBase = '', scope, patientName = '', activities = [] }) {
    Object.assign(this, { root, games, onPick, onExit, onSensors, assetBase, patientName, activities });
    this.scope = scope.child('hub');
    this.hideOff = null;
  }

  render() {
    const exit = this.onExit ? `<button class="nav-back hub-exit" aria-label="กลับหน้าหลัก">${I.back}</button>` : '';
    this.root.innerHTML = `
      <div class="hub-bar" role="banner">${exit}<img class="brand-logo" src="${this.assetBase}assets/stepd-logo.png" alt="StepD"><div class="spacer"></div>
        <button class="sensor-pill demo" aria-label="เซนเซอร์"><i></i><span>ยังไม่ได้เชื่อมเซนเซอร์</span></button>
        <button class="icon-btn hub-gear" aria-label="ตั้งค่า" aria-expanded="false">${I.gear}</button></div>
      <div class="pop hub-pop" role="dialog" aria-label="ตั้งค่า" hidden><div class="pop-h">ตั้งค่า</div>
        <div class="pop-sec"><span>รูปแบบการฝึก</span><div class="seg view-seg"><button data-v="game">แบบเกม</button><button data-v="simple">แบบเรียบง่าย</button></div>
        <div class="hint">แบบเรียบง่าย: แสดงเฉพาะค่าที่วัดได้ ไม่มีฉากเกม</div></div></div>
      <main class="hub-inner">
        <section class="hub-head">
          <div class="head-text"><span class="hello"></span><h1>มาเริ่มฝึกไปด้วยกัน</h1>
            <p>เลือกการฝึกที่อยากลอง ดูท่าสาธิต แล้วเริ่มฝึกตามจังหวะของคุณ</p></div>
          <div class="head-stats">
            <div class="goal" role="img"><svg viewBox="0 0 64 64" aria-hidden="true"><circle class="trk" cx="32" cy="32" r="26"/><circle class="prg" cx="32" cy="32" r="26" stroke-dasharray="${RING.toFixed(1)}" stroke-dashoffset="${RING.toFixed(1)}"/></svg>
              <div class="goal-t"><b></b><small>วันนี้</small></div></div>
            <div class="streak"><span class="flame" aria-hidden="true">${I.up}</span><div><b></b><small>วันติดต่อกัน</small></div></div>
            <div class="points"><span class="coin">${COIN}</span>
              <div class="pt-text"><span class="pt-k">แต้มสะสม</span><span class="pt-v"><b>0</b> แต้ม</span><span class="pt-today"></span></div></div>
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
      heading.textContent = `เกมฝึกกล้ามเนื้อ ${this.games.length} ท่า`;
      list.append(heading);
    }
    this.games.forEach((spec, i) => {
      const card = document.createElement('article');
      card.className = 'game';
      card.dataset.id = spec.id;
      card.style.cssText = tones(HUES[spec.id] || [176, 60]) + `;--i:${i + offset}`;
      const kit = spec.kit === 'plate' ? 'แผ่นวัดแรง' : 'เซนเซอร์ IMU';
      card.innerHTML = `
        <div class="g-icon"><span class="g-num">${String(i + 1).padStart(2, '0')}</span>${GAME_ART[spec.id] || ''}</div>
        <div class="g-title"><span class="g-action">${spec.action}</span><h2>${spec.name}</h2></div>
        <button class="cta g-start"></button>
        <p class="g-blurb">${spec.blurb || spec.howto}</p>
        <div class="g-chips"><span class="chip muscle">${spec.muscle?.th || ''}</span><span class="chip">${spec.posture || ''}</span><span class="chip kit ${spec.kit || 'imu'}">${I.sensor}${kit}</span></div>
        <div class="g-levels" role="radiogroup" aria-label="เลือกด่าน">
          ${Array.from({ length: LEVELS }, (_, l) => `<button role="radio" data-l="${l}"><span>ด่าน ${l + 1}</span><i class="lv-stars"></i></button>`).join('')}
        </div>`;
      card.querySelectorAll('.g-levels button').forEach((b) => {
        b.onclick = () => { progress.setLevel(spec.id, +b.dataset.l); this.paintCard(card); };
      });
      // the tap also unlocks audio, so the spoken how-to can play as the game opens
      card.querySelector('.g-start').onclick = () => { sfx.unlock(); this.onPick(spec.id, progress.level(spec.id)); };
      list.append(card);
    });
    // the cards rise in once, on first paint only (not on every return to the hub)
    this.root.classList.add('first');
    this.scope.timeout(() => this.root.classList.remove('first'), 1200);
    this.refresh();
  }

  // a host activity (not a game): same card look, no levels, opens through the host
  activityCard(a, i) {
    const card = document.createElement('article');
    card.className = 'game activity';
    card.dataset.id = a.id;
    card.style.cssText = tones(a.hue || [148, 48]) + `;--i:${i}`;
    const chips = (a.chips || []).map((c) => `<span class="chip">${c}</span>`).join('');
    card.innerHTML = `
      <div class="g-icon">${GAME_ART[a.id] || ''}</div>
      <div class="g-title"><span class="g-action">${a.action || ''}</span><h2>${a.name}</h2></div>
      <button class="cta g-start">${I.play}${a.cta || 'เริ่ม'}</button>
      <p class="g-blurb">${a.blurb || ''}</p>
      <div class="g-chips">${chips}${a.kit ? `<span class="chip kit imu">${I.sensor}${a.kit}</span>` : ''}</div>`;
    card.querySelector('.g-start').onclick = () => a.onOpen?.();
    return card;
  }

  // settings: game scenes or the plain instrument view, remembered on this device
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
    const id = card.dataset.id, level = progress.level(id);
    card.querySelector('.g-start').innerHTML = `${I.play}เริ่มด่าน ${level + 1}`;
    card.querySelectorAll('.g-levels button').forEach((b) => {
      const l = +b.dataset.l, stars = progress.levelStars(id, l);
      b.setAttribute('aria-checked', String(l === level));
      b.querySelector('.lv-stars').innerHTML = stars ? '★'.repeat(stars) : '';
    });
    card.classList.toggle('done-today', progress.doneToday(id));
  }

  setPatientName(name) {
    this.patientName = name || '';
    const hello = this.root.querySelector('.hello');
    if (hello) hello.textContent = greeting() + (this.patientName ? ` คุณ${this.patientName}` : '');
  }

  // sensor pill: { connected, lowestBattery, live }
  setSensors(s) {
    const pill = this.root.querySelector('.sensor-pill');
    if (!pill) return;
    const n = s?.connected || 0;
    const warn = s?.fault || (s?.lowestBattery != null && s.lowestBattery < 20);
    pill.className = 'sensor-pill ' + (n ? (warn ? 'warn' : 'ok') : 'demo');
    pill.querySelector('span').textContent = s?.fault === 'battery' ? 'แบตเตอรี่เซนเซอร์ใกล้หมด กรุณาชาร์จ'
      : n ? `เซนเซอร์ ${n} ตัว${s.lowestBattery != null ? ` · แบต ${s.lowestBattery}%` : ''}` : 'ยังไม่ได้เชื่อมเซนเซอร์';
  }

  // greeting, goal, streak, points and each card's level — re-read whenever the hub comes back
  refresh() {
    const pts = progress.points(), last = progress.lastGame(), today = progress.today(), streak = progress.streak();
    this.root.querySelector('.hello').textContent = greeting() + (this.patientName ? ` คุณ${this.patientName}` : '');
    this.root.querySelector('.pt-v b').textContent = fmt(pts.total);
    this.root.querySelector('.pt-today').innerHTML = `${I.up}วันนี้ +${fmt(pts.today)} แต้ม`;
    const k = Math.min(1, today / DAILY_GOAL);
    this.root.querySelector('.goal .prg').setAttribute('stroke-dashoffset', (RING * (1 - k)).toFixed(1));
    this.root.querySelector('.goal').classList.toggle('met', today >= DAILY_GOAL);
    this.root.querySelector('.goal').setAttribute('aria-label', `วันนี้ฝึกแล้ว ${today} จาก ${DAILY_GOAL} เกม`);
    this.root.querySelector('.goal-t b').textContent = `${Math.min(today, 99)}/${DAILY_GOAL}`;
    this.root.querySelector('.streak b').textContent = String(streak);
    this.root.querySelectorAll('.game:not(.activity)').forEach((card) => {
      card.classList.toggle('last', card.dataset.id === last);
      this.paintCard(card);
    });
  }

  hide() {
    this.showOff?.();   // a pending "un-leave" from show() must not reveal the hub over the game
    this.showOff = null;
    this.root.classList.add('leaving');
    this.hideOff?.();
    this.hideOff = this.scope.timeout(() => { this.hideOff = null; this.root.hidden = true; }, 450);
  }

  show() {
    this.hideOff?.();   // a quick "back" must not be followed by a late hide
    this.hideOff = null;
    this.root.hidden = false;
    this.refresh();
    this.showOff?.();
    this.showOff = this.scope.raf(() => { this.showOff = null; this.root.classList.remove('leaving'); });
  }

  dispose() { this.scope.dispose(); this.root.innerHTML = ''; }
}

import { I } from './icons.js';

// Simple view: the same session shown as a plain instrument instead of a game scene, for patients
// who would rather just see their number. The gauge floats in the middle of its column (a status
// chip below it fills while holding) beside a stats column (two cards, progress, pause / stop).
// Upright phones and tablets drop the two cards: the gauge already shows the target and the reading.
//   vbar  → a tall tube that fills to the joint angle; the target range is a bracket beside it
//   radar → a round target board with the lean dot (seated trunk lean)
//   dual  → a tempo disc with a closing ring for each beat (marching)
//   split → two tubes, left and right foot, filled with each side's share of the weight
const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
// cached lookups and change-only writes: update() runs every frame
const q1 = (root, sel) => { const c = (root._q ||= {}); return c[sel] ?? (c[sel] = root.querySelector(sel)); };
const qa = (root, sel) => { const c = (root._qa ||= {}); return c[sel] ?? (c[sel] = [...root.querySelectorAll(sel)]); };
const setText = (el, v) => { v = String(v); if (el._t !== v) { el._t = v; el.textContent = v; } };
const setHtml = (el, v) => { if (el._h !== v) { el._h = v; el.innerHTML = v; } };
const setStyle = (el, k, v) => { const c = (el._s ||= {}); if (c[k] !== v) { c[k] = v; el.style[k] = v; } };
const setProp = (el, k, v) => { const c = (el._p ||= {}); if (c[k] !== v) { c[k] = v; el.style.setProperty(k, v); } };
const setClass = (el, v) => { if (el.className !== v) el.className = v; };
const setHidden = (el, v) => { if (el.hidden !== v) el.hidden = v; };
const niceStep = (span) => [1, 2, 5, 10, 15, 20, 25, 50].find((s) => span / s <= 6) || 50;

// a tube gauge; values are placed as a share (0–1) of its inner height
const tube = () => '<div class="tube"><div class="tube-zone"></div><div class="tube-fill"></div><div class="tube-lines"></div><div class="tube-mark"></div><div class="tube-mark"></div></div>';
function setTube(el, k, zone, hit) {
  setStyle(q1(el, '.tube-fill'), 'height', clamp(k) * 100 + '%');
  el.classList.toggle('hit', !!hit);
  const z = q1(el, '.tube-zone'), marks = qa(el, '.tube-mark');
  setHidden(z, !zone);
  marks.forEach((m) => { setHidden(m, !zone); });
  if (zone) {
    const [a, b] = zone.map((x) => clamp(x) * 100);
    setStyle(z, 'bottom', a + '%'); setStyle(z, 'height', b - a + '%');
    setStyle(marks[0], 'bottom', a + '%'); setStyle(marks[1], 'bottom', b + '%');
  }
}

export class SimpleView {
  constructor(spec, { onPause, onStop }) {
    this.spec = spec;
    this.m = spec.meter;
    this.type = this.m.type;
    const el = (this.el = h('section', `simple s-${this.type}`));
    setHtml(el, `
      <div class="s-frame">
        <div class="s-panel">
          <div class="s-stage"></div>
          <div class="s-chip"><i></i><span></span></div>
        </div>
        <div class="s-side">
          <div class="s-cards"><div class="s-card"><small></small><b></b><em></em></div><div class="s-card"><small></small><b></b><em></em></div></div>
          <div class="s-prog">
            <div class="sp-top"><div><small>เวลาฝึก</small><b class="s-time">0:00</b></div><div class="sp-r"><small>${spec.unitWord === 'ก้าว' ? 'ก้าวที่' : 'ครั้งที่'}</small><b><span class="s-rep">0</span><span class="s-of"> / 0</span></b></div></div>
            <div class="s-bar"><i></i></div><div class="s-pct"></div>
          </div>
          <div class="s-actions"><button class="s-pause">${I.pause}หยุดพัก</button><button class="s-stop">${I.stopSq}จบการฝึก</button></div>
        </div>
      </div>`);
    q1(el, '.s-pause').onclick = onPause;
    q1(el, '.s-stop').onclick = onStop;
    this.cards = [...qa(el, '.s-card')];
    this.stage = q1(el, '.s-stage');
    this.chip = q1(el, '.s-chip');
    this.build();
  }

  build() {
    const m = this.m, st = this.stage;
    if (this.type === 'vbar') {
      const lo = Math.max(0, m.min), step = niceStep(m.max - lo);
      this.range = [lo, m.max];
      const ticks = [];
      for (let x = lo; x <= m.max + 1e-6; x += step) ticks.push(x);
      st.innerHTML = `<div class="gauge-v">
        <div class="g-scale">${ticks.map((x) => `<span style="bottom:${this.pc(x) * 100}%">${x}</span>`).join('')}</div>
        ${tube()}
        <div class="g-rail"><div class="g-bracket"></div>
          <div class="g-bubble"><small>${m.label}</small><b><span class="v"></span><span class="u">${m.unit ?? ''}</span></b></div></div>
      </div>`;
    } else if (this.type === 'radar') {
      st.innerHTML = `<div class="board"><div class="ring r2"></div><div class="ring r1"></div><div class="cross"></div>
        <div class="zone"></div><div class="home"></div><div class="ball"></div>
        <span class="lbl l-f">หน้า</span><span class="lbl l-b">หลัง</span><span class="lbl l-l">ซ้าย</span><span class="lbl l-r">ขวา</span></div>`;
    } else if (this.type === 'dual') {
      st.innerHTML = `<div class="tempo-wrap"><div class="tempo"><div class="t-ring"></div><div class="t-disc"><small>ยกเข่า</small><b>ซ้าย</b><em></em></div></div>
        <div class="legs">${['ซ้าย', 'ขวา'].map((s) => `<div><div class="leg-h"><small>เข่า${s}</small><b>0°</b></div><div class="leg"><i></i><span></span></div></div>`).join('')}</div></div>`;
    } else {
      st.innerHTML = `<div class="gauge-bal">${['ซ้าย', 'ขวา'].map((s) => `<div class="bal-side"><small>ขา${s}</small><b>50<span>%</span></b>${tube()}</div>`).join('')}</div>`;
    }
  }

  pc(x) { const [a, b] = this.range; return clamp((x - a) / (b - a)); }

  cue(text, tone) {
    this.cueText = text;
    this.tone = tone;
  }

  // every frame: v = meter value, tgt / hit as in the HUD meter, st = runner status, score = points
  update(v, { tgt, hit }, st, s, playT, score) {
    const m = this.m, fmt = (x) => (m.fmt ? m.fmt(x) : Math.round(x)), unit = m.unit ?? '';
    const holding = st.phase === 'hold' && s?.o?.hold;
    setClass(this.chip, 's-chip' + (holding || hit ? ' on' : this.tone === 'good' ? ' good' : ''));
    setProp(this.chip, '--p', holding ? clamp(s.holdT / s.o.hold) * 100 + '%' : '0%');
    setText(q1(this.chip, 'span'), holding ? `ค้างไว้อีก ${Math.max(0, s.o.hold - s.holdT).toFixed(1)} วิ` : this.cueText || 'เตรียมพร้อม');

    const card = (i, k, val, sub = '') => {
      const c = this.cards[i];
      setText(q1(c, 'small'), k);
      setHtml(q1(c, 'b'), val);
      const em = q1(c, 'em');
      setText(em, sub);
      setHidden(em, !sub);
    };

    if (this.type === 'vbar') {
      const P = (x) => this.pc(x);
      setTube(q1(this.stage, '.tube'), P(v), tgt && [P(tgt.lo), P(tgt.hi)], hit);
      const br = q1(this.stage, '.g-bracket');
      setHidden(br, !tgt);
      if (tgt) { setStyle(br, 'bottom', P(tgt.lo) * 100 + '%'); setStyle(br, 'height', (P(tgt.hi) - P(tgt.lo)) * 100 + '%'); }
      const bub = q1(this.stage, '.g-bubble');
      setStyle(bub, 'bottom', P(v) * 100 + '%');
      setText(q1(bub, '.v'), fmt(v));
      bub.classList.toggle('hit', !!hit);
      const peak = s?.cur?.peak;
      card(0, 'เป้าหมาย', tgt ? `${fmt(tgt.lo)}–${fmt(tgt.hi)}<span>${unit}</span>` : '–', m.sub && this.sub != null ? `ลงน้ำหนัก ซ้าย ${Math.round((1 - this.sub) * 100)} · ขวา ${Math.round(this.sub * 100)}` : '');
      card(1, 'สูงสุดครั้งนี้', Number.isFinite(peak) && st.state === 'play' ? `${fmt(peak)}<span>${unit}</span>` : '–');
    } else if (this.type === 'radar') {
      const k = 41, pos = (x, y) => [50 + x * k, 50 - y * k];
      const [bx, by] = pos(v[0], v[1]);
      const ball = q1(this.stage, '.ball');
      setStyle(ball, 'left', bx + '%'); setStyle(ball, 'top', by + '%');
      ball.classList.toggle('hit', !!hit);
      const z = q1(this.stage, '.zone');
      setHidden(z, !tgt);
      if (tgt) { const [zx, zy] = pos(tgt.x, tgt.y); setStyle(z, 'left', zx + '%'); setStyle(z, 'top', zy + '%'); setStyle(z, 'width', tgt.r * k * 2 + '%'); setStyle(z, 'height', tgt.r * k * 2 + '%'); }
      z.classList.toggle('hit', !!hit);
      const side = (x, a, b) => (Math.abs(x) < 0.04 ? 'ตรงกลาง' : x > 0 ? a : b);
      card(0, 'ซ้าย / ขวา', `${Math.round(Math.abs(v[0]) * 100)}<span>%</span>`, side(v[0], 'ขวา', 'ซ้าย'));
      card(1, 'หน้า / หลัง', `${Math.round(Math.abs(v[1]) * 100)}<span>%</span>`, side(v[1], 'หน้า', 'หลัง'));
    } else if (this.type === 'dual') {
      const max = m.max;
      qa(this.stage, '.legs > div').forEach((d, i) => {
        const b = tgt?.[i], leg = q1(d, '.leg');
        setStyle(q1(leg, 'i'), 'width', clamp(v[i] / max) * 100 + '%');
        const z = q1(leg, 'span');
        setHidden(z, !b);
        if (b) { setStyle(z, 'left', (b.lo / max) * 100 + '%'); setStyle(z, 'width', ((b.hi - b.lo) / max) * 100 + '%'); }
        d.classList.toggle('next', !!b);
        d.classList.toggle('hit', !!b && v[i] >= b.lo);
        setText(q1(d, '.leg-h b'), Math.round(Math.max(0, v[i])) + '°');
      });
      const disc = q1(this.stage, '.t-disc'), ring = q1(this.stage, '.t-ring');
      const beat = s?.beat || 1.6;
      setText(q1(disc, 'em'), `${Math.round(60 / beat)} ก้าว/นาที`);
      setText(q1(disc, 'b'), (s ? s.side : 0) === 0 ? 'ซ้าย' : 'ขวา');
      if (s?.beatTime) {
        const ahead = clamp((s.beatTime(s.k) - s.t) / beat);
        setStyle(ring, 'transform', `scale(${1 + ahead * 0.5})`);
        setStyle(ring, 'opacity', String(0.3 + 0.7 * (1 - ahead)));
        disc.classList.toggle('hit', !!s.cur?.hitT);
      }
      const R = s?.records || [], ok = R.filter((r) => r.success).length;
      card(0, 'ยกถึงเป้า', R.length ? `${ok}<span>/ ${R.length}</span>` : '–');
      card(1, 'ตรงจังหวะ', R.length ? `${Math.round((ok / R.length) * 100)}<span>%</span>` : '–');
    } else {
      const sides = qa(this.stage, '.bal-side');
      [1 - v, v].forEach((share, i) => {
        const zone = tgt && (i === 1 ? [tgt.lo, tgt.hi] : [1 - tgt.hi, 1 - tgt.lo]);
        const on = !!tgt && (tgt.side === 'L' ? i === 0 : i === 1);
        sides[i].classList.toggle('target', on);
        setHtml(q1(sides[i], 'b'), `${Math.round(share * 100)}<span>%</span>`);
        setTube(q1(sides[i], '.tube'), share, on ? zone : null, on && hit);
      });
      const [lo, hi] = tgt ? (tgt.side === 'L' ? [1 - tgt.hi, 1 - tgt.lo] : [tgt.lo, tgt.hi]) : [];
      card(0, 'เป้าหมาย', tgt ? `${Math.round(lo * 100)}–${Math.round(hi * 100)}<span>%</span>` : '–', tgt ? (tgt.side === 'L' ? 'ลงขาซ้าย' : 'ลงขาขวา') : '');
      card(1, 'เวลาค้าง', s?.o?.hold ? `${(st.phase === 'hold' ? s.holdT : 0).toFixed(1)}<span>/ ${s.o.hold} วิ</span>` : '–');
    }

    const reps = s?.o?.reps ?? this.spec.reps, done = s ? Math.min(reps, s.rep) : 0;
    setText(q1(this.el, '.s-time'), fmtTime(playT || 0));
    setText(q1(this.el, '.s-rep'), done);
    setText(q1(this.el, '.s-of'), ` / ${reps}`);
    setStyle(q1(this.el, '.s-bar i'), 'width', (done / reps) * 100 + '%');
    setText(q1(this.el, '.s-pct'), `${Math.round((done / reps) * 100)}% สำเร็จ · ${score.toLocaleString('en-US')} แต้ม`);
  }
}

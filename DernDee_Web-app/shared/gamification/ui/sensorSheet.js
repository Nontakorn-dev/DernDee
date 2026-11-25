import { I } from './icons.js';
import { ROLE_LABEL_TH } from '../../sensor/roles.js';
import { SENSOR_NOTE } from './hud.js';

// Sensor sheet: pair StepD sensors, say where each one is worn, see battery and link health.
// Opened from the hub's sensor pill, the in-game chip and the "waiting for sensor" card.
const STATE_TH = { idle: 'ยังไม่เชื่อม', connecting: 'กำลังเชื่อม…', connected: 'เชื่อมแล้ว', reconnecting: 'กำลังเชื่อมใหม่…', closed: 'ปิดแล้ว' };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class SensorSheet {
  constructor(root, { sensors, scope, needs = () => [] }) {
    Object.assign(this, { root, sensors, needs });
    this.scope = scope.child('sensor-sheet');
    this.el = null;
  }

  get open() { return !!this.el; }

  show() {
    if (this.el) return;
    this.returnFocus = this.root.getRootNode().activeElement;
    const veil = document.createElement('div');
    veil.className = 'veil sheet-veil';
    const el = document.createElement('div');
    el.className = 'sheet';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'sheet-title');
    el.innerHTML = `
      <div class="sheet-h"><h2 id="sheet-title">เซนเซอร์</h2><button class="icon-btn sheet-close" aria-label="ปิด">${I.back}</button></div>
      <p class="sheet-note"></p>
      <div class="sheet-list"></div>
      <div class="sheet-err" role="alert" hidden></div>
      <div class="actions"><button class="ghost-btn sheet-calib">${I.stand}ตั้งท่าเริ่มต้น</button><button class="cta sheet-add">${I.sensor}เพิ่มเซนเซอร์</button></div>`;
    this.root.append(veil, el);
    this.el = el;
    this.veil = veil;
    const close = () => this.hide();
    el.querySelector('.sheet-close').onclick = close;
    veil.onclick = close;
    this.offKey = this.scope.listen(el, 'keydown', (e) => { if (e.key === 'Escape') close(); });
    const err = el.querySelector('.sheet-err');
    const support = this.sensors.support();
    const add = el.querySelector('.sheet-add');
    add.disabled = !support.ok;
    add.onclick = async () => {
      err.hidden = true;
      try { await this.sensors.pair(); } catch (e) {
        if (e?.name === 'NotFoundError') return;   // the chooser was cancelled
        err.textContent = e?.message || 'เชื่อมต่อไม่สำเร็จ';
        err.hidden = false;
      }
    };
    el.querySelector('.sheet-calib').onclick = async (ev) => {
      const b = ev.currentTarget;
      b.disabled = true;
      b.lastChild.textContent = 'อยู่นิ่งๆ 2 วินาที…';
      const res = await this.sensors.captureNeutral(2);
      if (!this.el) return;
      b.disabled = false;
      b.lastChild.textContent = !res.length ? 'ยังไม่มีเซนเซอร์ที่ส่งข้อมูลอยู่' : res.every(Boolean) ? 'ตั้งท่าเริ่มต้นแล้ว' : 'ตั้งไม่สำเร็จ ลองอีกครั้ง';
    };
    el.querySelector('.sheet-note').textContent = support.ok
      ? 'ติดเซนเซอร์ตามตำแหน่งที่เกมต้องการ แล้วเลือกตำแหน่งให้ตรงกับที่ติดจริง ข้อมูลระหว่างสัญญาณหลุดจะถูกส่งมาครบเมื่อเชื่อมใหม่'
      : support.reason;
    this.offChange = this.sensors.onChange(() => this.paint());
    this.offFocus = this.scope.listen(el, 'focusout', () => { if (this.dirty) this.scope.timeout(() => this.paint(), 0); });
    this.scope.add(() => this.offChange?.());
    this.paint();
    this.scope.timeout(() => add.focus({ preventScroll: true }), 60);
  }

  paint() {
    if (!this.el) return;
    // never rebuild the list under an open role dropdown; repaint once it loses focus
    const active = this.root.getRootNode().activeElement;
    if (active && active.tagName === 'SELECT' && this.el.contains(active)) { this.dirty = true; return; }
    this.dirty = false;
    const s = this.sensors.summary(), list = this.el.querySelector('.sheet-list'), need = new Set(this.needs().flat());
    if (!s.nodes.length) { list.innerHTML = '<div class="sheet-empty">ยังไม่มีเซนเซอร์ กด “เพิ่มเซนเซอร์” แล้วเลือก StepD จากรายการ</div>'; return; }
    list.innerHTML = s.nodes.map((n) => `
      <div class="sensor-row ${n.state === 'connected' ? 'ok' : 'off'}" data-id="${esc(n.id)}">
        <div class="sr-main"><b>${esc(n.name)}</b><small>${STATE_TH[n.state] || n.state}${n.battery != null ? ` · แบตเตอรี่ ${n.battery}%` : ''}${n.lost ? ` · ข้อมูลขาด ${n.lost} จุด` : ''}</small>${n.fault ? `<span class="sr-fault">${SENSOR_NOTE[n.fault]}</span>` : ''}</div>
        <label class="sr-role"><span>ติดที่</span><select>
          <option value="">— เลือก —</option>
          ${Object.entries(ROLE_LABEL_TH).map(([k, v]) => `<option value="${k}"${n.role === k ? ' selected' : ''}>${v}${need.has(k) ? ' ★' : ''}</option>`).join('')}
        </select></label>
        <button class="ghost-btn sr-id">ไฟกะพริบ</button>
        <button class="ghost-btn sr-rm" aria-label="เลิกใช้เซนเซอร์นี้">ลบ</button>
      </div>`).join('');
    list.querySelectorAll('.sensor-row').forEach((row) => {
      const id = row.dataset.id;
      row.querySelector('select').onchange = (e) => {
        this.sensors.setRole(id, e.target.value || null);
        e.target.blur();   // let the list keep updating (connection, battery) after the choice
      };
      row.querySelector('.sr-id').onclick = () => this.sensors.identify(id);
      row.querySelector('.sr-rm').onclick = () => this.sensors.remove(id);
    });
  }

  hide() {
    if (!this.el) return;
    this.offChange?.();
    this.offKey?.();
    this.offFocus?.();
    this.el.remove();
    this.veil.remove();
    this.el = this.veil = null;
    if (this.returnFocus?.isConnected) this.returnFocus.focus?.({ preventScroll: true });
  }

  dispose() { this.hide(); this.scope.dispose(); }
}

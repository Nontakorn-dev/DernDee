// Client half of the lossless delivery contract (docs/stepd-sensor-protocol.md §Delivery).
// Turns DATA / STATUS notifications from one sensor into
//   onLive(sample)    — immediately, for samples newer than anything seen (drives the game)
//   onOrdered(sample) — exactly once each, in sequence order (the raw dataset)
//   onGap(gap)        — once per run of samples the device no longer has
// and writes ACK / RESEND / RESUME commands through send(bytes). It owns no timers: the host
// calls tick(now) a few times per second. sample = { epoch, seq, tMs, s:Int16Array(6) }.
import { decodeDataPacket, decodeStatus, encodeAck, encodeResend, encodeResume, odrHz, STATE } from './protocol.js';

const NOOP = () => {};

export class Reassembler {
  constructor({
    send = NOOP, onOrdered = NOOP, onLive = NOOP, onGap = NOOP, onStatus = NOOP,
    now = () => Date.now(), retryMs = 400, maxRetries = 5, ackMs = 1000, stallMs = 600, pendingCap = 8192,
  } = {}) {
    Object.assign(this, { send, onOrdered, onLive, onGap, onStatus, now, retryMs, maxRetries, ackMs, stallMs, pendingCap });
    this.stats = { packets: 0, bad: 0, duplicates: 0, retransmitted: 0, delivered: 0, lost: 0, gaps: 0, resends: 0, resumes: 0 };
    this.connected = true;
    this.staleEpoch = null;
    this.status = null;
    this.reset();
  }

  reset() {
    this.epoch = null;
    this.next = 0;          // next sequence number owed to onOrdered
    this.highest = -1;      // highest sequence number seen (live edge)
    this.pending = new Map();
    this.head = 0;          // device headSeq from the latest STATUS
    this.hole = null;       // { from, to, retries, lastAt }
    this.lastAckAt = -Infinity;
    this.ackedNext = -1;
    this.lastDataAt = -Infinity;
    this.lastResumeAt = -Infinity;
    this.periodMs = 1000 / 104;
  }

  // call right before writing START: anything still tagged with the old epoch is ignored
  beginStream(odrCode) {
    this.closeStream('restart');
    this.staleEpoch = this.status ? this.status.epoch : null;
    this.reset();
    if (odrCode) this.periodMs = 1000 / odrHz(odrCode);
  }

  setOdr(code) { this.periodMs = 1000 / odrHz(code); }

  handleData(input, t = this.now()) {
    const p = decodeDataPacket(input);
    if (!p.ok) { this.stats.bad++; return false; }
    if (this.staleEpoch !== null && p.epoch === this.staleEpoch && this.epoch === null) return false;
    this.stats.packets++;
    if (this.epoch !== p.epoch) {
      if (this.epoch !== null) this.closeStream('epoch');
      this.reset();
      this.epoch = p.epoch;
      this.staleEpoch = null;
      // a new stream starts at 0; joining late simply reports what the device no longer has
      this.next = 0;
    }
    if (p.flags & 0x01) this.stats.retransmitted += p.n;
    this.lastDataAt = t;
    for (let i = 0; i < p.n; i++) {
      const seq = p.seq + i;
      if (seq < this.next || this.pending.has(seq)) { this.stats.duplicates++; continue; }
      const sample = { epoch: p.epoch, seq, tMs: p.tMs + Math.round(i * this.periodMs), flags: p.flags, s: p.samples.slice(i * 6, i * 6 + 6) };
      this.pending.set(seq, sample);
      if (seq > this.highest) { this.highest = seq; this.onLive(sample); }
    }
    this.flush();
    if (this.pending.size > this.pendingCap) this.giveUpHole('overflow');
    this.checkHole(t);
    return true;
  }

  handleStatus(input, t = this.now()) {
    const st = decodeStatus(input);
    if (!st.ok) { this.stats.bad++; return null; }
    const prev = this.status;
    this.status = st;
    this.setOdr(st.odr);
    this.onStatus(st);
    if (prev && prev.bootId !== st.bootId && this.epoch !== null) {
      // the sensor rebooted: whatever it held is gone
      this.closeStream('reboot');
      this.reset();
      return st;
    }
    if (this.epoch === null) {
      if (st.epoch === this.staleEpoch) return st;
      if (st.state === STATE.STREAMING || st.state === STATE.STOPPED_WITH_DATA) {
        // we know the stream exists but have seen no data yet (e.g. reconnect after a reload)
        this.epoch = st.epoch;
        this.staleEpoch = null;
        this.next = 0;
      } else return st;
    }
    if (st.epoch !== this.epoch) {
      if (st.epoch === this.staleEpoch) return st;
      this.closeStream('epoch');
      this.reset();
      return st;
    }
    this.head = Math.max(this.head, st.headSeq);
    if (st.tailSeq > this.next) this.expireBelow(st.tailSeq, 'expired');
    this.checkHole(t);
    this.checkStall(t);
    return st;
  }

  // a link came (back) up: ask the device to continue right after the last in-order sample
  onConnected(t = this.now()) {
    this.connected = true;
    if (this.epoch !== null) this.resume(t);
    if (this.hole) { this.hole.retries = 0; this.hole.lastAt = -Infinity; }
  }

  onDisconnected() { this.connected = false; }

  tick(t = this.now()) {
    if (!this.connected || this.epoch === null) return;
    this.checkHole(t);
    this.checkStall(t);
    if (this.next !== this.ackedNext && t - this.lastAckAt >= this.ackMs) {
      this.send(encodeAck(this.epoch, this.next));
      this.ackedNext = this.next;
      this.lastAckAt = t;
    }
  }

  // ---- internals ----
  resume(t) {
    this.send(encodeResume(this.epoch, this.next));
    this.stats.resumes++;
    this.lastResumeAt = t;
  }

  firstPending() {
    let m = Infinity;
    for (const k of this.pending.keys()) if (k < m) m = k;
    return m;
  }

  flush() {
    while (this.pending.has(this.next)) {
      const s = this.pending.get(this.next);
      this.pending.delete(this.next);
      this.next++;
      this.stats.delivered++;
      this.onOrdered(s);
    }
    if (this.hole && this.next >= this.hole.to) this.hole = null;
  }

  gap(from, count, reason) {
    if (count <= 0) return;
    this.stats.gaps++;
    this.stats.lost += count;
    this.onGap({ epoch: this.epoch, fromSeq: from, count, reason });
  }

  // everything below `seq` the device no longer holds: deliver what we have, report the rest
  expireBelow(seq, reason) {
    while (this.next < seq) {
      if (this.pending.has(this.next)) { this.flush(); continue; }
      let end = this.next;
      while (end < seq && !this.pending.has(end)) end++;
      this.gap(this.next, end - this.next, reason);
      this.next = end;
      this.flush();
    }
    this.hole = null;
  }

  giveUpHole(reason) {
    const to = this.firstPending();
    if (!Number.isFinite(to)) return;
    this.gap(this.next, to - this.next, reason);
    this.next = to;
    this.hole = null;
    this.flush();
  }

  checkHole(t) {
    if (!this.pending.size) { this.hole = null; return; }
    const to = this.firstPending();
    if (to <= this.next) { this.flush(); return; }
    if (this.hole && this.next > this.hole.from && this.next < this.hole.to) {
      // the outstanding RESEND is being served: progress, not a new request
      this.hole.from = this.next;
      this.hole.retries = 0;
      this.hole.lastAt = t;
    } else if (!this.hole || this.hole.from !== this.next) this.hole = { from: this.next, to, retries: 0, lastAt: -Infinity };
    this.hole.to = to;
    if (!this.connected || t - this.hole.lastAt < this.retryMs) return;
    if (this.hole.retries >= this.maxRetries) { this.giveUpHole('timeout'); return; }
    this.hole.retries++;
    this.hole.lastAt = t;
    this.stats.resends++;
    this.send(encodeResend(this.epoch, this.hole.from, this.hole.to - this.hole.from));
  }

  // the device says it has samples we have not seen, but nothing arrives: ask again from `next`
  checkStall(t) {
    if (!this.connected || this.pending.size) return;
    const seen = this.highest + 1;
    if (this.head > seen && t - this.lastDataAt > this.stallMs && t - this.lastResumeAt > this.stallMs) this.resume(t);
  }

  closeStream(reason) {
    if (this.epoch === null) return;
    const end = Math.max(this.head, this.highest + 1);
    this.expireBelow(end, reason);
  }
}

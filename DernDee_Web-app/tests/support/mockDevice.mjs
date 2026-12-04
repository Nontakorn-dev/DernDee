// JavaScript port of the firmware's delivery core (sample_ring.h + tx_scheduler.h + the command
// handling in xiao_mg24_imu.ino), used by tests and by the demo "virtual sensor". Same rules:
//  • every sample gets a sequence number within an epoch (epoch++ on each START)
//  • the ring keeps the newest `capacity` samples; overwriting an un-ACKed one counts as lost
//  • packets go out from txSeq; RESEND ranges first, then backlog/live data
//  • on disconnect txSeq falls back to the last ACK; sampling continues into the ring
import {
  encodeDataPacket, encodeStatus, decodeCommand, maxSamplesForMtu, OP, STATE, DATA_FLAG, STATUS_FLAG, PROFILE, odrHz,
} from '../../shared/sensor/protocol.js';

export const MAX_RESEND_RANGES = 8;
export const BATCH = { [PROFILE.EFFICIENT]: 19, [PROFILE.REALTIME]: 2 };

export class SampleRing {
  constructor(capacity) { this.capacity = capacity; this.buf = new Array(capacity); this.reset(); }
  reset() { this.head = 0; this.tail = 0; this.ack = 0; this.lost = 0; this.overflow = false; }
  push(sample) {
    if (this.head - this.tail === this.capacity) {
      if (this.tail >= this.ack) { this.lost++; this.overflow = true; }
      this.tail++;
    }
    this.buf[this.head % this.capacity] = sample;
    this.head++;
  }
  has(seq) { return seq >= this.tail && seq < this.head; }
  get(seq) { return this.has(seq) ? this.buf[seq % this.capacity] : null; }
  acknowledge(seq) { if (seq <= this.head && seq > this.ack) this.ack = seq; }
}

export class TxScheduler {
  constructor() { this.q = []; this.txSeq = 0; }
  reset(seq) { this.q = []; this.txSeq = seq; }
  // false → the start of the range is gone (caller answers with STATUS)
  addResend(from, count, ring) {
    if (from < ring.tail) return false;
    const to = Math.min(from + count, this.txSeq);
    if (to <= from) return true;
    this.q.push({ from, to });
    this.q.sort((a, b) => a.from - b.from);
    const merged = [];
    for (const r of this.q) {
      const last = merged[merged.length - 1];
      if (last && r.from <= last.to) last.to = Math.max(last.to, r.to);
      else merged.push({ ...r });
    }
    while (merged.length > MAX_RESEND_RANGES) { const r = merged.pop(); merged[merged.length - 1].to = Math.max(merged[merged.length - 1].to, r.to); }
    this.q = merged;
    return true;
  }
  // → { seq, n, flags } or null
  plan(ring, maxN, batch, flushAll) {
    while (this.q.length) {
      const r = this.q[0];
      if (r.from < ring.tail) r.from = ring.tail;
      if (r.from >= r.to) { this.q.shift(); continue; }
      return { seq: r.from, n: Math.min(maxN, r.to - r.from), flags: DATA_FLAG.RETX };
    }
    if (this.txSeq < ring.tail) this.txSeq = ring.tail;
    const avail = ring.head - this.txSeq;
    if (avail <= 0 || maxN <= 0) return null;
    if (avail < batch && !flushAll) return null;
    const n = Math.min(maxN, avail);
    let flags = avail > maxN ? DATA_FLAG.BACKLOG : 0;
    if (this.txSeq === 0) flags |= DATA_FLAG.EPOCH_START;
    return { seq: this.txSeq, n, flags };
  }
  commit(p) {
    if (p.flags & DATA_FLAG.RETX) { const r = this.q[0]; r.from += p.n; if (r.from >= r.to) this.q.shift(); }
    else this.txSeq = p.seq + p.n;
  }
}

export class MockDevice {
  constructor({ capacity = 4096, mtu = 247, bootId = 0x1234, role = 0, batteryMv = 3950 } = {}) {
    this.ring = new SampleRing(capacity);
    this.tx = new TxScheduler();
    Object.assign(this, { mtu, bootId, role, batteryMv });
    this.epoch = 0;
    this.state = STATE.IDLE;
    this.odr = 3;
    this.profile = PROFILE.EFFICIENT;
    this.connected = false;
    this.latched = 0;
    this.outbox = [];   // STATUS packets waiting to be notified
    this.tMs = 0;
    this.identifyCalls = [];
  }

  get odrHz() { return odrHz(this.odr); }

  connect() { this.connected = true; }
  disconnect() {
    this.connected = false;
    this.tx.reset(Math.max(this.ring.ack, this.ring.tail));
  }

  // one IMU sample (6 int16) at device time tMs
  produce(values, tMs) {
    if (this.state !== STATE.STREAMING) return false;
    this.ring.push({ v: Int16Array.from(values), tMs: tMs >>> 0 });
    if (this.ring.overflow) { this.latched |= STATUS_FLAG.RING_OVERFLOW; this.ring.overflow = false; }
    return true;
  }

  statusBytes() {
    const flags = STATUS_FLAG.IMU_OK | (this.batteryMv < 3400 ? STATUS_FLAG.LOW_BATT : 0) | this.latched;
    this.latched = 0;
    return encodeStatus({
      state: this.state, epoch: this.epoch, flags, bootId: this.bootId, odr: this.odr, profile: this.profile,
      headSeq: this.ring.head, tailSeq: this.ring.tail, lostSamples: this.ring.lost,
      batteryMv: this.batteryMv, batteryPct: 80, role: this.role, fullScale: 0x23, fw: 1,
    });
  }

  queueStatus() { this.outbox.push(this.statusBytes()); }

  command(bytes) {
    const c = decodeCommand(bytes);
    if (!c.ok) { this.latched |= STATUS_FLAG.BAD_CMD; this.queueStatus(); return; }
    switch (c.op) {
      case OP.START:
        this.epoch = (this.epoch + 1) & 0xff;
        this.odr = c.odr; this.profile = c.profile;
        this.ring.reset(); this.tx.reset(0);
        this.state = STATE.STREAMING;
        this.queueStatus();
        break;
      case OP.STOP:
        if (this.state === STATE.STREAMING) this.state = STATE.STOPPED_WITH_DATA;
        this.queueStatus();
        break;
      case OP.ACK:
        if (c.epoch === this.epoch) this.ring.acknowledge(c.seq);
        break;
      case OP.RESEND:
        if (c.epoch !== this.epoch || !this.tx.addResend(c.seq, c.count, this.ring)) this.queueStatus();
        break;
      case OP.RESUME:
        if (c.epoch !== this.epoch) { this.queueStatus(); break; }
        this.ring.acknowledge(Math.min(c.seq, this.ring.head));
        if (c.seq < this.ring.tail) { this.tx.reset(this.ring.tail); this.queueStatus(); } else this.tx.reset(Math.min(c.seq, this.ring.head));
        break;
      case OP.GET_STATUS: this.queueStatus(); break;
      case OP.SET_ROLE: this.role = c.role; this.queueStatus(); break;
      case OP.IDENTIFY: this.identifyCalls.push(c.seconds); break;
      default: break;
    }
  }

  // up to `budget` notifications the stack accepts now: [{ kind:'status'|'data', bytes }]
  poll(budget = 6) {
    const out = [];
    if (!this.connected) return out;
    while (this.outbox.length && out.length < budget) out.push({ kind: 'status', bytes: this.outbox.shift() });
    const maxN = maxSamplesForMtu(this.mtu);
    const batch = BATCH[this.profile] ?? 19;
    const flushAll = this.state !== STATE.STREAMING || this.ring.head - this.tx.txSeq > batch;
    while (out.length < budget) {
      const p = this.tx.plan(this.ring, maxN, batch, flushAll);
      if (!p) break;
      const vals = new Int16Array(p.n * 6);
      for (let i = 0; i < p.n; i++) vals.set(this.ring.get(p.seq + i).v, i * 6);
      const bytes = encodeDataPacket({ flags: p.flags, epoch: this.epoch, seq: p.seq, tMs: this.ring.get(p.seq).tMs, samples: vals });
      this.tx.commit(p);
      out.push({ kind: 'data', bytes });
    }
    return out;
  }
}

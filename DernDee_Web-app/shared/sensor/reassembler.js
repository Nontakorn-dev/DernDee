// Client half of the lossless delivery contract (docs/stepd-sensor-protocol.md §Delivery).
// Powered by the canonical Rust core (`stepd-imu::Mg24Reassembler` via WebAssembly),
// guaranteeing byte-for-byte parity with StepD Box on Raspberry Pi / macOS.
import { decodeDataPacket, decodeStatus, encodeAck, encodeResend, encodeResume, odrHz, STATE } from './protocol.js';
import { getWasmExports, readResultJson, rustRxCallWithBytes } from './rustCore.js';

const NOOP = () => {};
const toBytes = (view) =>
  view instanceof Uint8Array
    ? view
    : view instanceof DataView
      ? new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
      : new Uint8Array(view);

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
    this._wasmHandle = 0;
    this.reset();
    this._initWasm();
  }

  _initWasm() {
    const wasm = getWasmExports();
    if (!wasm) return false;
    this._wasmHandle = wasm.stepd_rx_create(
      BigInt(Math.round(this.retryMs)),
      this.maxRetries >>> 0,
      BigInt(Math.round(this.ackMs)),
      BigInt(Math.round(this.stallMs)),
      this.pendingCap >>> 0,
    );
    return true;
  }

  _dispatchBatch(batch) {
    if (!batch) return null;
    this.epoch = batch.epoch;
    this.next = batch.next;
    Object.assign(this.stats, batch.stats);
    if (batch.status) {
      this.status = {
        ok: true,
        state: batch.status.state,
        epoch: batch.status.epoch,
        flags: batch.status.flags,
        bootId: batch.status.bootId,
        odr: batch.status.odr,
        profile: batch.status.profile,
        headSeq: batch.status.headSeq,
        tailSeq: batch.status.tailSeq,
        lostSamples: batch.status.lostSamples,
        batteryMv: batch.status.batteryMv,
        batteryPct: batch.status.batteryPct,
        role: batch.status.role,
        fullScale: batch.status.fs,
        fw: batch.status.fw,
      };
      this.onStatus(this.status);
    }
    for (const s of batch.live) {
      this.onLive({ epoch: s.epoch, seq: s.seq, tMs: s.tMs, flags: s.flags, s: Int16Array.from(s.s) });
    }
    for (const s of batch.ordered) {
      this.onOrdered({ epoch: s.epoch, seq: s.seq, tMs: s.tMs, flags: s.flags, s: Int16Array.from(s.s) });
    }
    for (const g of batch.gaps) {
      this.onGap(g);
    }
    for (const cmd of batch.ctrl) {
      this.send(Uint8Array.from(cmd));
    }
    return batch;
  }

  reset() {
    this.epoch = null;
    this.next = 0;
    this.highest = -1;
    this.pending = new Map();
    this.head = 0;
    this.hole = null;
    this.lastAckAt = -Infinity;
    this.ackedNext = -1;
    this.lastDataAt = -Infinity;
    this.lastResumeAt = -Infinity;
    this.periodMs = 1000 / 104;
    const wasm = getWasmExports();
    if (wasm && this._wasmHandle) wasm.stepd_rx_reset(this._wasmHandle);
  }

  beginStream(odrCode) {
    const wasm = getWasmExports();
    if (wasm && this._wasmHandle) {
      const len = wasm.stepd_rx_begin_stream(this._wasmHandle, (odrCode || 3) >>> 0);
      this._dispatchBatch(readResultJson(len));
      return;
    }
    this.closeStream('restart');
    this.staleEpoch = this.status ? this.status.epoch : null;
    this.reset();
    if (odrCode) this.periodMs = 1000 / odrHz(odrCode);
  }

  setOdr(code) {
    this.periodMs = 1000 / odrHz(code);
    const wasm = getWasmExports();
    if (wasm && this._wasmHandle) wasm.stepd_rx_set_odr(this._wasmHandle, code >>> 0);
  }

  handleData(input, t = this.now()) {
    const wasm = getWasmExports();
    if (wasm && this._wasmHandle) {
      const batch = rustRxCallWithBytes('stepd_rx_handle_data', this._wasmHandle, toBytes(input), t);
      this._dispatchBatch(batch);
      return Boolean(batch?.ok);
    }
    const p = decodeDataPacket(input);
    if (!p.ok) { this.stats.bad++; return false; }
    if (this.staleEpoch !== null && p.epoch === this.staleEpoch && this.epoch === null) return false;
    this.stats.packets++;
    if (this.epoch !== p.epoch) {
      if (this.epoch !== null) this.closeStream('epoch');
      this.reset();
      this.epoch = p.epoch;
      this.staleEpoch = null;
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
    const wasm = getWasmExports();
    if (wasm && this._wasmHandle) {
      const batch = rustRxCallWithBytes('stepd_rx_handle_status', this._wasmHandle, toBytes(input), t);
      this._dispatchBatch(batch);
      return batch?.ok ? this.status : null;
    }
    const st = decodeStatus(input);
    if (!st.ok) { this.stats.bad++; return null; }
    const prev = this.status;
    this.status = st;
    this.setOdr(st.odr);
    this.onStatus(st);
    if (prev && prev.bootId !== st.bootId && this.epoch !== null) {
      this.closeStream('reboot');
      this.reset();
      return st;
    }
    if (this.epoch === null) {
      if (st.epoch === this.staleEpoch) return st;
      if (st.state === STATE.STREAMING || st.state === STATE.STOPPED_WITH_DATA) {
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

  onConnected(t = this.now()) {
    this.connected = true;
    const wasm = getWasmExports();
    if (wasm && this._wasmHandle) {
      const len = wasm.stepd_rx_on_connected(this._wasmHandle, t);
      this._dispatchBatch(readResultJson(len));
      return;
    }
    if (this.epoch !== null) this.resume(t);
    if (this.hole) { this.hole.retries = 0; this.hole.lastAt = -Infinity; }
  }

  onDisconnected() {
    this.connected = false;
    const wasm = getWasmExports();
    if (wasm && this._wasmHandle) wasm.stepd_rx_on_disconnected(this._wasmHandle);
  }

  tick(t = this.now()) {
    const wasm = getWasmExports();
    if (wasm && this._wasmHandle) {
      const len = wasm.stepd_rx_tick(this._wasmHandle, t);
      this._dispatchBatch(readResultJson(len));
      return;
    }
    if (!this.connected || this.epoch === null) return;
    this.checkHole(t);
    this.checkStall(t);
    if (this.next !== this.ackedNext && t - this.lastAckAt >= this.ackMs) {
      this.send(encodeAck(this.epoch, this.next));
      this.ackedNext = this.next;
      this.lastAckAt = t;
    }
  }

  dispose() {
    const wasm = getWasmExports();
    if (wasm && this._wasmHandle) {
      wasm.stepd_rx_destroy(this._wasmHandle);
      this._wasmHandle = 0;
    }
  }

  // ---- JS fallback internals (only used if WASM is unavailable) ----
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

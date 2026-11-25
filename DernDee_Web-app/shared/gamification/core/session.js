// Rep state machine shared by every "move – hold – come back" exercise.
//
//   ready  → waiting at the start position (must settle there briefly)
//   go     → moving toward the target band
//   hold   → inside the band, hold timer runs (brief exits are forgiven)
//   return → coming back; duration = lowering / return control
//   settle → back at start; measures how precisely they returned
//   done
//
// Everything is measured, nothing is punished: a missed hold just keeps the rep open,
// and after a long struggle the target eases so older patients still finish the set.
export class RepSession {
  constructor(o) {
    this.o = { reps: 8, hold: 2, settle: 0.45, rest: 0.9, minLower: 1.6, leaveGrace: 0.35, easeAfter: 8, ...o };
    this.rep = 0;
    this.t = 0;
    this.phase = 'ready';
    this.phaseT = 0;
    this.holdT = 0;
    this.records = [];
    this.tgt = this.o.target(0);
    this.retry = false;
    this.events = [];
    this.newRec();
  }

  newRec() {
    this.cur = { peak: -Infinity, holdErr: 0, holdN: 0, holdTime: 0, rise: 0, lower: 0, restErr: 0, restN: 0, success: false, eased: false, tStart: 0, tgt: this.tgt };
    this.readyT = 0;
    this.outT = 0;
  }

  set(p) { this.phase = p; this.phaseT = 0; this.events.push(p); }

  update(dt, v) {
    this.events = [];
    this.t += dt;
    this.phaseT += dt;
    const o = this.o, c = this.cur, amt = o.amount ? o.amount(v, this.tgt) : v;
    switch (this.phase) {
      case 'ready':
        this.readyT = o.inStart(v) ? this.readyT + dt : 0;
        if (this.readyT > o.settle) { c.tStart = this.t; this.retry = false; this.set('go'); }
        break;
      case 'go':
        c.peak = Math.max(c.peak, amt);
        if (o.inTarget(v, this.tgt)) {
          if (!c.rise) c.rise = this.t - c.tStart;
          this.outT = 0;
          this.set('hold');
        } else if (o.easier && !c.eased && this.phaseT > o.easeAfter) {
          this.tgt = o.easier(this.tgt);
          c.eased = true;
          c.tgt = this.tgt;
          this.events.push('eased');
        }
        break;
      case 'hold':
        c.peak = Math.max(c.peak, amt);
        if (o.inTarget(v, this.tgt)) {
          this.outT = 0;
          this.holdT += dt;
          c.holdErr += o.err(v, this.tgt) * dt;
          c.holdN += dt;
          if (this.holdT >= o.hold) {
            c.holdTime = this.holdT;
            c.success = true;
            this.lowerStart = this.t;
            this.set('return');
          }
        } else {
          this.outT += dt;
          if (this.outT > o.leaveGrace) {
            this.holdT = Math.max(0, this.holdT - 0.4);
            this.retry = true;
            this.set('go');
          }
        }
        break;
      case 'return':
        if (o.inStart(v)) { c.lower = this.t - this.lowerStart; this.set('settle'); }
        break;
      case 'settle':
        c.restErr += o.restErr(v) * dt;
        c.restN += dt;
        if (this.phaseT >= o.rest) this.finish();
        break;
    }
    return this.events;
  }

  finish() {
    this.records.push(this.cur);
    this.rep++;
    this.holdT = 0;
    this.events.push('rep');
    if (this.rep >= this.o.reps) { this.set('done'); return; }
    this.tgt = this.o.target(this.rep);
    this.newRec();
    this.set('ready');
  }

  get holdProgress() { return Math.min(1, this.holdT / this.o.hold); }

  // --- summary helpers ---
  stats() {
    const R = this.records, n = R.length || 1, avg = (f) => R.reduce((s, r) => s + f(r), 0) / n;
    const lowerScore = (r) => Math.min(1, r.lower / this.o.minLower);
    return {
      n: R.length,
      complete: R.filter((r) => r.success && lowerScore(r) >= 0.75).length,
      success: R.filter((r) => r.success).length,
      accuracy: avg((r) => 1 - (r.holdN ? r.holdErr / r.holdN : 1)),
      hold: avg((r) => r.holdTime),
      returnAcc: avg((r) => 1 - (r.restN ? r.restErr / r.restN : 1)),
      lower: avg(lowerScore),
      lowerSec: avg((r) => r.lower),
      peak: avg((r) => r.peak),
      peaks: R.map((r) => r.peak),
      rise: avg((r) => r.rise),
    };
  }
}

export const lowerScore = (rec, minLower) => Math.min(1, rec.lower / minLower);

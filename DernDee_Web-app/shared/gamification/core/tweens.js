// Game-time tweens: advanced by the runner's tick, so they pause with the game and vanish when
// the round is rebuilt. A tween that throws is dropped on its own; the frame and the others go on.
const clamp01 = (x) => Math.min(1, Math.max(0, x));

export class Tweens {
  constructor({ onError = (e) => console.error(e) } = {}) {
    this.list = [];
    this.onError = onError;
  }

  // fn(k) for k 0→1 over dur seconds after delay; done() once at the end. Returns cancel().
  add(dur, fn, { delay = 0, done } = {}) {
    const tw = { t: -Math.max(0, delay), dur: Math.max(0, Number(dur) || 0), fn, done, dead: false };
    this.list.push(tw);
    return () => { tw.dead = true; };
  }

  // run fn once, `seconds` of game time from now
  after(seconds, fn) { return this.add(0, null, { delay: seconds, done: fn }); }

  update(dt) {
    const snap = this.list.slice();
    for (const tw of snap) {
      if (tw.dead) continue;
      tw.t += dt;
      if (tw.t < 0) continue;
      const k = tw.dur > 0 ? clamp01(tw.t / tw.dur) : 1;
      try { tw.fn?.(k); } catch (e) { tw.dead = true; this.onError(e); continue; }
      if (k >= 1) {
        tw.dead = true;
        try { tw.done?.(); } catch (e) { this.onError(e); }
      }
    }
    this.list = this.list.filter((tw) => !tw.dead);
  }

  clear() {
    for (const tw of this.list) tw.dead = true;
    this.list = [];
  }

  get size() { return this.list.length; }
}

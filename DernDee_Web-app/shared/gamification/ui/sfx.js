import { store } from '../core/store.js';

// Soft synthesized cues (no audio files). Unlocks cleanly on iOS WKWebView & desktop browsers.
let ctx = null, master = null, unlocked = false;
// Tiny valid 1-sample silent WAV data URI — primes iOS .playback audio route even with Silent Switch ON.
const SILENT_WAV = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
let primeAudio = null;

// C-major pentatonic kept in a comfortable middle register; MELODY walks up and down it
const PENTA = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
const MELODY = [0, 1, 2, 3, 4, 3, 2, 4, 5, 4, 3, 2, 3, 4, 2, 5];
const isMuted = () => store.get('muted', '0') === '1';

function ac() {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const A = window.AudioContext || window.webkitAudioContext;
    if (!A) return null;
    ctx = new A();
    master = ctx.createGain();
    master.gain.value = 0.52;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function primeIosAudio() {
  if (typeof Audio === 'undefined') return;
  try {
    if (!primeAudio) {
      primeAudio = new Audio(SILENT_WAV);
      primeAudio.playsInline = true;
      primeAudio.setAttribute?.('playsinline', '');
      primeAudio.volume = 0.01;
    }
    primeAudio.play?.().catch(() => {});
  } catch { /* ignore */ }
}

function unlockNow() {
  const c = ac();
  if (c) {
    if (c.state === 'suspended') c.resume().catch(() => {});
    if (!unlocked) {
      try {
        const buf = c.createBuffer(1, 1, 22050);
        const src = c.createBufferSource();
        src.buffer = buf;
        src.connect(c.destination);
        src.start(0);
        unlocked = true;
      } catch { /* ignore */ }
    }
  }
  primeIosAudio();
}

function scheduleTone(c, freq, { at = 0, dur = 0.35, type = 'sine', vol = 0.6, glide = 0 } = {}) {
  const t = c.currentTime + at;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (glide) o.frequency.exponentialRampToValueAtTime(freq * glide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function tone(freq, opts = {}) {
  if (isMuted()) return;
  const c = ac();
  if (!c) return;
  if (c.state === 'suspended') {
    c.resume().then(() => {
      if (!isMuted()) scheduleTone(c, freq, opts);
    }).catch(() => {});
    return;
  }
  scheduleTone(c, freq, opts);
}

// the shared, unlocked audio context (recorded voice clips can fall back to it)
export const audioContext = ac;

export const sfx = {
  unlock() { unlockNow(); },
  get muted() { return isMuted(); },
  toggle() {
    const m = !isMuted();
    store.set('muted', m ? '1' : '0');
    if (!m) unlockNow();
    return m;
  },
  tick(accent = false) { tone(accent ? 880 : 660, { dur: 0.12, vol: 0.35, type: 'triangle' }); },
  enter() { tone(523.25, { dur: 0.25, vol: 0.3 }); },
  chime() { tone(659.25, { dur: 0.5 }); tone(987.77, { at: 0.12, dur: 0.7, vol: 0.45 }); },
  rep() { tone(783.99, { dur: 0.25, vol: 0.3, type: 'triangle' }); },
  bell() { tone(1046.5, { dur: 1.6, vol: 0.5 }); tone(1568, { dur: 1.1, vol: 0.18 }); tone(2093, { at: 0.01, dur: 0.6, vol: 0.08 }); },
  count() { tone(587.33, { dur: 0.18, vol: 0.35, type: 'triangle' }); },
  go() { tone(880, { dur: 0.3, vol: 0.4, type: 'triangle' }); },
  done() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, { at: i * 0.11, dur: 0.6, vol: 0.4 })); },
  // each success climbs a pentatonic melody, so a full set sounds like a little tune
  note(i) {
    const f = PENTA[MELODY[i % MELODY.length]];
    tone(f, { dur: 0.9, vol: 0.5 });
    tone(f * 2, { dur: 0.5, vol: 0.12, type: 'triangle' });
    tone(f * 1.5, { at: 0.08, dur: 0.6, vol: 0.14 });
  },
  drum(low = false) { tone(low ? 110 : 140, { dur: 0.45, vol: 0.9, glide: 0.55 }); tone(low ? 220 : 280, { dur: 0.12, vol: 0.25, type: 'triangle', glide: 0.5 }); },
  ding() { tone(1318.5, { dur: 1.8, vol: 0.5 }); tone(1975.5, { dur: 1.2, vol: 0.2 }); tone(2637, { at: 0.02, dur: 0.7, vol: 0.1 }); },
  sparkle() { [1568, 2093, 2637].forEach((f, i) => tone(f, { at: i * 0.05, dur: 0.25, vol: 0.12 })); },
  pop() { tone(880, { dur: 0.12, vol: 0.25, type: 'triangle', glide: 1.6 }); },
  water() { tone(420, { dur: 0.35, vol: 0.12, type: 'sine', glide: 1.8 }); },
  fanfare() { [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => { tone(f, { at: i * 0.12, dur: 0.9, vol: 0.4 }); tone(f / 2, { at: i * 0.12, dur: 0.9, vol: 0.15, type: 'triangle' }); }); },
};

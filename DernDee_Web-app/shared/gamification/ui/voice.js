import { audioContext, sfx } from './sfx.js';
import { store } from '../core/store.js';
import { createScope } from '../../lib/scope.js';

// Spoken Thai guidance. Prefers recorded ElevenLabs MP3 clips (assets/voice).
// Plays via HTML5 <audio> first so iOS WKWebView routes cleanly through AVAudioSession .playback
// (audible even when the hardware silent switch is ON!), with WebAudio fallback.
const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
const timers = createScope('voice');
let base = '';
let thVoice = null;
let enVoice = null;

function pick() {
  const list = synth ? synth.getVoices() : [];
  thVoice = list.find((v) => /^th/i.test(v.lang) && /premium|enhanced/i.test(v.name)) || list.find((v) => /^th/i.test(v.lang)) || null;
  enVoice = list.find((v) => /^en/i.test(v.lang) && /premium|enhanced|samantha|daniel/i.test(v.name)) || list.find((v) => /^en/i.test(v.lang)) || null;
}
if (synth) { pick(); synth.addEventListener?.('voiceschanged', pick); }

// clip names are a hash of the exact line, so the generator and the player agree without a lookup table
export function lineId(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

let clips = null;   // set of line ids that have a recording
let readyP = null;
const buffers = new Map();
const clipsUrl = () => `${base}assets/voice/`;
function load() {
  readyP ??= fetch(clipsUrl() + 'manifest.json')
    .then((r) => (r.ok ? r.json() : null))
    .then((m) => { if (m?.lines) clips = new Set(Object.keys(m.lines)); })
    .catch(() => {});
  return readyP;
}

async function decodeClip(id) {
  if (!buffers.has(id)) {
    const ctx = audioContext();
    if (!ctx) return null;
    buffers.set(
      id,
      fetch(`${clipsUrl()}${id}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
        .then((b) => ctx.decodeAudioData(b))
        .catch(() => { buffers.delete(id); return null; }),
    );
  }
  return buffers.get(id);
}

let htmlAudio = null;
let htmlAudioPrimed = false;
let playing = null, queue = Promise.resolve(), gen = 0;
let protectedActive = false;
let pendingAfterProtect = null;
const SILENT_WAV = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

function getHtmlAudio() {
  if (typeof Audio === 'undefined') return null;
  if (!htmlAudio) {
    htmlAudio = new Audio();
    htmlAudio.playsInline = true;
    htmlAudio.setAttribute?.('playsinline', '');
    htmlAudio.preload = 'auto';
  }
  return htmlAudio;
}

function primeVoiceElement() {
  if (htmlAudioPrimed) return;
  const el = getHtmlAudio();
  if (!el) return;
  try {
    // Only prime while idle so we never interrupt an active voice line
    if (!el.src || el.paused) {
      el.src = SILENT_WAV;
      el.volume = 0.01;
      const p = el.play?.();
      if (p && typeof p.then === 'function') {
        p.then(() => { htmlAudioPrimed = true; }).catch(() => {});
      } else {
        htmlAudioPrimed = true;
      }
    }
  } catch { /* ignore */ }
}

function stopClip() {
  try { playing?.stop(); } catch { /* already ended */ }
  playing = null;
  if (htmlAudio) {
    try {
      htmlAudio.onended = null;
      htmlAudio.onerror = null;
      htmlAudio.pause();
      htmlAudio.currentTime = 0;
    } catch { /* ignore */ }
  }
}

async function playViaHtmlAudio(url, mine) {
  const el = getHtmlAudio();
  if (!el) return false;
  return new Promise((resolve) => {
    let settled = false;
    let cancelTimer = () => {};
    const done = (ok) => {
      if (settled) return;
      settled = true;
      cancelTimer();
      el.onended = null;
      el.onerror = null;
      resolve(ok);
    };
    el.onended = () => done(true);
    el.onerror = () => done(false);
    el.src = url;
    el.volume = 1;
    cancelTimer = timers.timeout(() => done(true), 12000);
    const p = el.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        if (mine !== gen || !voiceGuide.on) {
          try { el.pause(); } catch { /* ignore */ }
          done(true);
        }
      }).catch(() => done(false));
    }
  });
}

async function playViaWebAudio(id, mine) {
  const buf = await decodeClip(id), ctx = audioContext();
  if (mine !== gen || !buf || !ctx || !voiceGuide.on) return;
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => {});
  }
  if (mine !== gen || !voiceGuide.on) return;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  playing = src;
  src.start();
  await new Promise((res) => {
    const cancel = timers.timeout(res, (buf.duration + 0.5) * 1000);
    src.onended = () => { cancel(); res(); };
  });
  if (playing === src) playing = null;
}

function speakSynth(text, interrupt) {
  if (!synth) return Promise.resolve();
  const isThai = /[\u0E00-\u0E7F]/.test(text);
  const chosen = isThai ? thVoice : (enVoice || thVoice);
  if (!chosen) return Promise.resolve();
  if (interrupt) { synth.cancel(); stopClip(); }
  return new Promise((resolve) => {
    let settled = false;
    let cancelTimer = () => {};
    const done = () => {
      if (settled) return;
      settled = true;
      cancelTimer();
      resolve();
    };
    const u = new SpeechSynthesisUtterance(text);
    u.voice = chosen;
    u.lang = chosen.lang;
    u.rate = 0.88;
    u.pitch = 1.02;
    u.onend = done;
    u.onerror = done;
    cancelTimer = timers.timeout(done, 8000);
    synth.speak(u);
  });
}

function enqueueSpeak(text, { interrupt = true, protect = false } = {}) {
  const mine = interrupt ? ++gen : gen;
  if (protect) {
    protectedActive = true;
    pendingAfterProtect = null;
  } else if (interrupt) {
    protectedActive = false;
    pendingAfterProtect = null;
  }
  const run = async () => {
    await load();
    if (mine !== gen || !voiceGuide.on) return;
    try {
      const id = lineId(text);
      if (clips?.has(id)) {
        synth?.cancel();
        if (interrupt) stopClip();
        const url = `${clipsUrl()}${id}.mp3`;
        const ok = await playViaHtmlAudio(url, mine);
        if (!ok && mine === gen && voiceGuide.on) {
          await playViaWebAudio(id, mine);
        }
      } else {
        await speakSynth(text, interrupt);
      }
    } finally {
      if (protect && mine === gen) {
        protectedActive = false;
        const next = pendingAfterProtect;
        pendingAfterProtect = null;
        if (next && voiceGuide.on) {
          timers.timeout(() => {
            if (mine === gen && voiceGuide.on && !protectedActive) {
              enqueueSpeak(next.text, { interrupt: false, protect: false });
            }
          }, 180);
        }
      }
    }
  };
  queue = interrupt ? run().catch(() => {}) : queue.then(run).catch(() => {});
}

let last = '', lastAt = 0;

export const voiceGuide = {
  unlock() { primeVoiceElement(); },
  // where assets/voice lives (the web app serves it under /gamification/)
  setBase(b) {
    if (b !== base) {
      base = b || '';
      clips = null;
      readyP = null;
      buffers.clear();
      if (typeof fetch === 'function') load();
    }
  },
  get available() { return !!(clips?.size || (synth && (thVoice || enVoice))); },
  get ready() { return load(); },   // resolves once the list of recorded lines is known
  get on() { return store.get('voice', '1') !== '0' && !sfx.muted; },
  set on(v) {
    store.set('voice', v ? '1' : '0');
    if (!v) this.stop();
  },
  // slow, warm delivery; skips an identical line repeated within a few seconds.
  // `protect: true` (praise/feedback) finishes naturally before routine cues (`respectProtect: true`) play.
  say(text, { interrupt = true, again = false, protect = false, respectProtect = false } = {}) {
    if (!this.on || !text) return;
    const now = performance.now();
    if (!again && text === last && now - lastAt < 4000) return;
    last = text; lastAt = now;
    if (respectProtect && protectedActive) {
      // Keep only the latest cue while praise finishes so cues never stack up stale lines
      pendingAfterProtect = { text };
      return;
    }
    enqueueSpeak(text, { interrupt, protect });
  },
  stop() {
    gen++;
    protectedActive = false;
    pendingAfterProtect = null;
    queue = Promise.resolve();
    synth?.cancel();
    stopClip();
    last = '';
  },
};

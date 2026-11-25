import { audioContext } from './sfx.js';
import { store } from '../core/store.js';
import { createScope } from '../../lib/scope.js';

// Spoken Thai guidance. Prefers recorded clips (assets/voice, generated with ElevenLabs by
// tools/elevenlabs-voice.mjs from a cloned voice); a line without a clip falls back to the
// browser's Thai speech engine, which speaks only when a Thai voice exists (macOS "Kanya",
// Windows "Pattara"…) rather than reading Thai with a foreign voice.
//
// stop() really stops: it bumps a generation counter, so lines already queued behind the current
// one are dropped instead of playing later, and a clip that never reports "ended" (suspended
// audio context) releases the queue after its duration + 0.5 s.
const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
const timers = createScope('voice');
let base = '';
let voice = null;

function pick() {
  const list = synth ? synth.getVoices() : [];
  voice = list.find((v) => /^th/i.test(v.lang) && /premium|enhanced/i.test(v.name)) || list.find((v) => /^th/i.test(v.lang)) || null;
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

async function clip(id) {
  if (!buffers.has(id)) {
    const ctx = audioContext();
    if (!ctx) return null;
    buffers.set(id, fetch(`${clipsUrl()}${id}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status)))).then((b) => ctx.decodeAudioData(b)).catch(() => { buffers.delete(id); return null; }));
  }
  return buffers.get(id);
}

let playing = null, queue = Promise.resolve(), gen = 0;
function stopClip() { try { playing?.stop(); } catch { /* already ended */ } playing = null; }
function playClip(id, interrupt) {
  const mine = interrupt ? ++gen : gen;
  const run = async () => {
    const buf = await clip(id), ctx = audioContext();
    if (mine !== gen || !buf || !ctx || !voiceGuide.on) return;
    if (interrupt) stopClip();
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
  };
  // an interrupting line cuts in now; others wait for the current one to finish
  queue = interrupt ? run().catch(() => {}) : queue.then(run).catch(() => {});
}

let last = '', lastAt = 0;

export const voiceGuide = {
  // where assets/voice lives (the web app serves it under /gamification/)
  setBase(b) { if (b !== base) { base = b || ''; clips = null; readyP = null; buffers.clear(); } },
  get available() { return !!(clips?.size || (synth && voice)); },
  get ready() { return load(); },   // resolves once the list of recorded lines is known
  get on() { return store.get('voice', '1') !== '0'; },
  set on(v) {
    store.set('voice', v ? '1' : '0');
    if (!v) this.stop();
  },
  // slow, warm delivery; skips an identical line repeated within a few seconds
  say(text, { interrupt = true, again = false } = {}) {
    if (!this.on || !text) return;
    load();
    const now = performance.now();
    if (!again && text === last && now - lastAt < 4000) return;
    last = text; lastAt = now;
    const id = lineId(text);
    if (clips?.has(id)) {
      synth?.cancel();
      playClip(id, interrupt);
      return;
    }
    if (!synth || !voice) return;
    if (interrupt) { synth.cancel(); stopClip(); gen++; }
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 0.86;
    u.pitch = 1.05;
    synth.speak(u);
  },
  stop() {
    gen++;
    queue = Promise.resolve();
    synth?.cancel();
    stopClip();
    last = '';
  },
};

import { CHEERS, LINES } from '../core/runner.js';
import { COUNT_WORDS } from './hud.js';

// Every line the app can speak, for recording the guide's voice (tools/elevenlabs-voice.mjs):
// shared lines, then per game its how-to, every cue for every target, and its feedback lines.
const THAI = /'([^'\n]*[฀-๿][^'\n]*)'/g;
const literals = (fn) => [...fn.toString().matchAll(THAI)].map((m) => m[1]);

export function spokenLines(games) {
  const out = new Set([...COUNT_WORDS, ...CHEERS, ...Object.values(LINES)]);
  for (const spec of games) {
    out.add(spec.howto);
    const reps = spec.reps || 8;
    for (const [key, cue] of Object.entries(spec.cues)) {
      if (key === 'ready') continue;   // shown, never spoken
      if (typeof cue !== 'function') { out.add(cue[1]); continue; }
      for (let i = 0; i < reps; i++) {
        const stub = { tgt: spec.target(i), side: i % 2, k: i, rep: i, retry: false };
        try { out.add(cue(stub)[1]); } catch { /* cue needs live state; its literals are below */ }
      }
    }
    if (spec.feedback) literals(spec.feedback).forEach((t) => out.add(t));
  }
  return [...out].filter(Boolean);
}

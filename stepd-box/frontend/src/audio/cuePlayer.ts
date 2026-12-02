import { AudioCue, VoiceCueEvent } from '../types';

let sharedCtx: AudioContext | null = null;
let currentVoiceAudio: HTMLAudioElement | null = null;
let voiceManifest: Record<string, string> | null = null;
let manifestLoaded = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctor();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => undefined);
  }
  return sharedCtx;
}

export async function preloadVoiceManifest(): Promise<void> {
  if (manifestLoaded) return;
  manifestLoaded = true;
  try {
    const res = await fetch('/assets/voice/manifest.json');
    if (res.ok) {
      const parsed = (await res.json()) as { lines?: Record<string, string> } & Record<string, unknown>;
      voiceManifest =
        parsed && typeof parsed.lines === 'object' && parsed.lines !== null
          ? parsed.lines
          : (parsed as unknown as Record<string, string>);
    }
  } catch {
    voiceManifest = null;
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  volume: number,
  type: OscillatorType = 'sine'
): void {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.001, volume * 0.25), now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/**
 * 100% offline WebAudio SFX matching `refactor/stepd-clean` Muscle Games & Free Walk.
 */
export function playAudioCue(cue: AudioCue, enabled: boolean, volume: number): void {
  if (!enabled || volume <= 0.01) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  switch (cue) {
    case 'countdown_tick':
      playTone(ctx, 440, 0, 0.12, volume * 0.7, 'sine');
      break;
    case 'countdown_go':
      playTone(ctx, 587, 0, 0.14, volume * 0.85, 'triangle');
      playTone(ctx, 880, 0.09, 0.22, volume * 0.9, 'triangle');
      break;
    case 'hold_start':
      playTone(ctx, 523.25, 0, 0.12, volume * 0.65, 'sine');
      break;
    case 'rep_success':
      playTone(ctx, 523.25, 0, 0.11, volume * 0.8, 'triangle');
      playTone(ctx, 659.25, 0.08, 0.12, volume * 0.85, 'triangle');
      playTone(ctx, 783.99, 0.16, 0.2, volume * 0.9, 'triangle');
      break;
    case 'beat_tick':
      playTone(ctx, 330, 0, 0.07, volume * 0.5, 'triangle');
      break;
    case 'drum_boom':
      playTone(ctx, 130, 0, 0.18, volume * 1.0, 'sine');
      playTone(ctx, 260, 0.02, 0.1, volume * 0.6, 'triangle');
      break;
    case 'bell_ring':
      playTone(ctx, 784, 0, 0.45, volume * 0.9, 'sine');
      playTone(ctx, 1174.66, 0.02, 0.38, volume * 0.65, 'sine');
      break;
    case 'set_complete':
      playTone(ctx, 523.25, 0, 0.14, volume * 0.8, 'triangle');
      playTone(ctx, 659.25, 0.1, 0.14, volume * 0.85, 'triangle');
      playTone(ctx, 783.99, 0.2, 0.16, volume * 0.9, 'triangle');
      playTone(ctx, 1046.5, 0.32, 0.35, volume * 0.95, 'triangle');
      break;
    case 'calibration_done':
      playTone(ctx, 587.33, 0, 0.14, volume * 0.8, 'sine');
      playTone(ctx, 880, 0.12, 0.28, volume * 0.85, 'sine');
      break;
    case 'warning':
      playTone(ctx, 240, 0, 0.18, volume * 0.75, 'sawtooth');
      break;
  }
}

/**
 * Plays authentic pre-recorded offline Thai voice MP3s from `/assets/voice/<voice_id>.mp3`.
 * Never uses any cloud TTS API.
 */
export function playVoiceCue(event: VoiceCueEvent, enabled: boolean, volume: number): void {
  if (!enabled || volume <= 0.01) return;

  if (currentVoiceAudio) {
    if (!event.interrupt && !currentVoiceAudio.paused && !currentVoiceAudio.ended) {
      return;
    }
    currentVoiceAudio.pause();
    currentVoiceAudio.currentTime = 0;
  }

  const hasAsset = !voiceManifest || Boolean(voiceManifest[event.voice_id]);
  if (hasAsset && event.voice_id) {
    const audio = new Audio(`/assets/voice/${event.voice_id}.mp3`);
    audio.volume = Math.max(0, Math.min(1, volume));
    currentVoiceAudio = audio;
    audio.play().catch(() => {
      // Autoplay or missing file fallback — silent in headless/non-interacted browser
    });
  }
}

export function stopVoicePlayback(): void {
  if (currentVoiceAudio) {
    currentVoiceAudio.pause();
    currentVoiceAudio.currentTime = 0;
    currentVoiceAudio = null;
  }
}

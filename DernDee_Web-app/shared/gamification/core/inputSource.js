// Where the game's movement signal comes from. The source is always explicit:
//   device — real sensors (the only source whose sessions are saved as clinical data)
//   sim    — a simulated patient (demo)
//   manual — drag / arrow keys (demo)
// A device that goes quiet is reported as stale; it is never silently replaced by the
// simulated patient. The runner pauses the game and shows the reconnect card instead.
export const SOURCES = ['device', 'sim', 'manual'];

export function createInputSource({ initial = 'sim', staleMs = 1000, now = () => performance.now(), autoDevice = true } = {}) {
  let source = SOURCES.includes(initial) ? initial : 'sim';
  let frame = null;
  let lastAt = -Infinity;
  let everLive = false;
  const listeners = new Set();
  const emit = () => { for (const fn of listeners) fn(api.status()); };

  const api = {
    get source() { return source; },

    // the user picked a source in settings
    set(kind) {
      if (!SOURCES.includes(kind) || kind === source) return false;
      source = kind;
      emit();
      return true;
    },

    // a frame from real hardware; the first one switches to device when allowed
    pushDevice(f, t = now()) {
      if (!f) return;
      frame = f;
      lastAt = t;
      const wasLive = everLive;
      everLive = true;
      if (autoDevice && source !== 'device' && !wasLive) { source = 'device'; emit(); }
    },

    // forget the device (sensors removed): stays on 'device' but stale until frames return
    clearDevice() { frame = null; lastAt = -Infinity; },

    live(t = now()) { return t - lastAt < staleMs; },

    status(t = now()) {
      const live = t - lastAt < staleMs;
      return { source, live, stale: source === 'device' && !live, frame: live ? frame : null, everLive };
    },

    // the device frame when the device is the source and fresh, else null
    deviceFrame(t = now()) { return source === 'device' && t - lastAt < staleMs ? frame : null; },

    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
  return api;
}

// Namespaced local storage. The standalone demo keeps the historical "rehab." keys; the web app
// passes "stepd.g.<userId>." so two patients on one tablet never share progress or settings.
let prefix = 'rehab.';
let backend = null;

const storage = () => {
  if (backend) return backend;
  try { return globalThis.localStorage || null; } catch { return null; }
};

export function setStoragePrefix(p) { prefix = String(p || 'rehab.'); }
export function getStoragePrefix() { return prefix; }
export function setStorageBackend(b) { backend = b; }

export const store = {
  get(key, fallback = null) {
    try { const v = storage()?.getItem(prefix + key); return v == null ? fallback : v; } catch { return fallback; }
  },
  set(key, value) {
    try { storage()?.setItem(prefix + key, String(value)); return true; } catch { return false; }
  },
  remove(key) {
    try { storage()?.removeItem(prefix + key); } catch { /* storage blocked */ }
  },
  getJSON(key, fallback = null) {
    const raw = this.get(key, null);
    if (raw == null) return fallback;
    try { return JSON.parse(raw) ?? fallback; } catch { return fallback; }
  },
  setJSON(key, value) {
    try { return this.set(key, JSON.stringify(value)); } catch { return false; }
  },
};

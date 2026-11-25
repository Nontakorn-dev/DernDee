// The one sensor hub of the app. Created on first use and kept for the life of the page, so the
// sensors paired on the device page stay connected while the patient moves between screens.
import { createScope } from '../lib/scope.js';
import { createSensorHub } from './sensorHub.js';

const STORAGE_PREFIX = 'stepd.';

const localStore = {
  getJSON(key, fallback) {
    try {
      const raw = globalThis.localStorage?.getItem(STORAGE_PREFIX + key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  },
  setJSON(key, value) {
    try { globalThis.localStorage?.setItem(STORAGE_PREFIX + key, JSON.stringify(value)); } catch { /* private mode */ }
  },
};

let hub = null;

export function getSensorHub() {
  if (!hub) {
    hub = createSensorHub({ scope: createScope('app'), store: localStore });
    hub.restore().catch(() => {});
  }
  return hub;
}

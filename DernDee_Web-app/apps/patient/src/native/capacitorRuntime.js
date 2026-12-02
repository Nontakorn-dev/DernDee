// Native Capacitor iOS / iPadOS / Android runtime bridge.
// Kept outside `shared/sensor` so the core sensor library stays 100% framework-free.
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { BluetoothLe } from '@capacitor-community/bluetooth-le';
import { KeepAwake } from '@capacitor-community/keep-awake';

let initialized = false;

export function isNativeCapacitor() {
  return Capacitor.isNativePlatform();
}

export function initCapacitorRuntime() {
  if (initialized || !Capacitor.isNativePlatform()) return false;
  initialized = true;

  // Expose typed native plugins for shared/sensor without violating module boundaries.
  globalThis.__STEPD_NATIVE__ = {
    platform: Capacitor.getPlatform(),
    BluetoothLe,
    KeepAwake,
    App,
  };

  // Forward native iOS/iPadOS foreground/background transitions to SensorHub.
  App.addListener('appStateChange', ({ isActive }) => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('stepd:app-state', { detail: { isActive } }));
    }
  }).catch(() => {});

  return true;
}

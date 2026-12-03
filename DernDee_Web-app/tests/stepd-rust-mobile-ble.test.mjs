import test from 'node:test';
import assert from 'node:assert/strict';
import { isRustCoreReady, rustCoreStatus } from '../shared/sensor/rustCore.js';
import { bleSupport, BleLink } from '../shared/sensor/bleLink.js';
import {
  CapacitorBleLink,
  isCapacitorBleAvailable,
  knownCapacitorSensors,
  startCapacitorScan,
  stopCapacitorScan,
} from '../shared/sensor/capacitorBleLink.js';
import { normalizeBoxWsUrl, StepdBoxBridge } from '../shared/sensor/boxBridge.js';
import { encodeAck, encodeGetStatus, encodeStart, PROFILE } from '../shared/sensor/protocol.js';
import { createScope } from '../shared/lib/scope.js';

test('Rust WASM core initializes synchronously in Node and reports rust-wasm engine', () => {
  assert.equal(isRustCoreReady(), true);
  const st = rustCoreStatus();
  assert.equal(st.engine, 'rust-wasm');
  assert.equal(st.ready, true);
  assert.equal(st.error, null);
});

test('normalizeBoxWsUrl accepts hostnames, IPs, http(s) and ws(s) URLs cleanly', () => {
  assert.equal(normalizeBoxWsUrl(''), 'ws://stepd-box.local:8080/ws');
  assert.equal(normalizeBoxWsUrl('192.168.1.42'), 'ws://192.168.1.42:8080/ws');
  assert.equal(normalizeBoxWsUrl('stepd-box.local:9090'), 'ws://stepd-box.local:9090/ws');
  assert.equal(normalizeBoxWsUrl('http://192.168.1.10:8080'), 'ws://192.168.1.10:8080/ws');
  assert.equal(normalizeBoxWsUrl('wss://box.clinic.local/ws'), 'wss://box.clinic.local/ws');
});

test('StepdBoxBridge translates StepD Box WebSocket events into SensorHub nodes and tilt frames', () => {
  const scope = createScope('test-box');
  let frames = [];
  let updates = 0;
  const bridge = new StepdBoxBridge({
    scope,
    now: () => 1000,
    onUpdate: () => { updates++; },
    onFrame: (f) => frames.push(f),
  });

  bridge._handleEvent({
    type: 'sensors_updated',
    sensors: [
      {
        position: 'trunk',
        device_id: 'AA:BB:CC',
        device_name: 'StepD-Trunk',
        state: 'streaming',
        battery_pct: 88,
        firmware_version: 1,
        lost_samples: 0,
        retransmitted_samples: 4,
        reconnect_attempts: 1,
      },
      {
        position: 'force_plate',
        device_id: 'FP:1',
        device_name: 'StepDee_Force',
        state: 'streaming',
      },
    ],
  });

  assert.equal(bridge.nodes.length, 1);
  assert.equal(bridge.nodes[0].role, 'trunk');
  assert.equal(bridge.nodes[0].battery, 88);
  assert.equal(bridge.nodes[0].retransmitted, 4);
  assert.equal(bridge.nodes[0].transport, 'stepd-box');
  assert.ok(updates >= 1);

  bridge._handleEvent({
    type: 'telemetry_tick',
    telemetry: {
      trunk_tilt_deg: 28.5,
      trunk_lean_deg: [4.2, 28.1],
      right_shank_tilt_deg: 19.0,
    },
  });

  assert.equal(frames.length, 1);
  assert.equal(frames[0].segments.trunk.tilt, 28.5);
  assert.deepEqual(frames[0].segments.trunk.lean, [4.2, 28.1]);
  assert.equal(frames[0].segments.shankR.tilt, 19.0);
  scope.dispose();
});

test('BleLink coalesces rapid ACK writes and falls back to writeValueWithoutResponse for iPad WebBLE', async () => {
  const scope = createScope('test-ble-coalesce');
  const writes = [];
  let releaseFirst;
  const firstWriteGate = new Promise((r) => { releaseFirst = r; });

  const mockCtrl = {
    async writeValueWithResponse() {
      throw new Error('Write with response unsupported');
    },
    async writeValueWithoutResponse(bytes) {
      writes.push(Array.from(bytes));
      if (writes.length === 1) await firstWriteGate;
    },
  };

  const mockDevice = {
    id: 'dev-1',
    name: 'StepD-1',
    addEventListener() {},
    removeEventListener() {},
    gatt: { connected: true, disconnect() {} },
  };

  const link = new BleLink(mockDevice, { scope });
  link.state = 'connected';
  link.chars = { ctrl: mockCtrl };

  // Queue START, then 3 rapid ACKs while START is in-flight
  const p1 = link.write(encodeStart(3, PROFILE.REALTIME));
  const p2 = link.write(encodeAck(1, 10));
  const p3 = link.write(encodeAck(1, 20));
  const p4 = link.write(encodeAck(1, 30));
  const p5 = link.write(encodeGetStatus());

  releaseFirst();
  await Promise.all([p1, p2, p3, p4, p5]);

  // START (0x01) + coalesced latest ACK (seq=30) + GET_STATUS (0x06) = 3 writes instead of 5
  assert.equal(writes.length, 3);
  assert.equal(writes[0][0], 0x01);
  assert.equal(writes[1][0], 0x03);
  assert.equal(writes[1][2], 30);
  assert.equal(writes[2][0], 0x06);
  scope.dispose();
});

test('bleSupport detects Capacitor native CoreBluetooth when Capacitor BluetoothLe plugin is present', () => {
  const prev = globalThis.Capacitor;
  try {
    globalThis.Capacitor = {
      isNativePlatform: () => true,
      Plugins: { BluetoothLe: { initialize: async () => {} } },
    };
    assert.equal(isCapacitorBleAvailable(), true);
    const sup = bleSupport();
    assert.equal(sup.ok, true);
    assert.equal(sup.transport, 'capacitor-ble');
    assert.equal(typeof CapacitorBleLink, 'function');
  } finally {
    if (prev === undefined) delete globalThis.Capacitor;
    else globalThis.Capacitor = prev;
  }
});

test('knownCapacitorSensors deduplicates remembered and connected CoreBluetooth peripherals', async () => {
  const prev = globalThis.__STEPD_NATIVE__;
  try {
    globalThis.__STEPD_NATIVE__ = {
      platform: 'ios',
      BluetoothLe: {
        initialize: async () => {},
        setDisplayStrings: async () => {},
        getDevices: async ({ deviceIds }) => ({
          devices: deviceIds.map((id) => ({ deviceId: id, name: 'StepD-Trunk' })),
        }),
        getConnectedDevices: async () => ({
          devices: [
            { deviceId: 'uuid-1', name: 'StepD-Trunk' },
            { deviceId: 'uuid-2', name: 'StepD-R-Shank' },
          ],
        }),
      },
    };
    const list = await knownCapacitorSensors(['uuid-1']);
    assert.equal(list.length, 2);
    assert.equal(list[0].isCapacitor, true);
    assert.equal(list[1].id, 'uuid-2');
  } finally {
    if (prev === undefined) delete globalThis.__STEPD_NATIVE__;
    else globalThis.__STEPD_NATIVE__ = prev;
  }
});

test('startCapacitorScan works with Capacitor Proxy objects without triggering .then hang', async () => {
  const prev = globalThis.__STEPD_NATIVE__;
  const calls = [];
  const discovered = [];
  let scanCb = null;
  try {
    // Mimics @capacitor/core registerPlugin Proxy: ANY property access returns a function!
    const bleProxy = new Proxy({}, {
      get(_, prop) {
        if (prop === 'then') {
          return () => { throw new Error('Must never access .then on Capacitor Plugin Proxy!'); };
        }
        return async (...args) => {
          calls.push(String(prop));
          if (prop === 'isEnabled') return { value: true };
          if (prop === 'addListener') {
            scanCb = args[1];
            return { remove: async () => {} };
          }
          return undefined;
        };
      },
    });
    globalThis.__STEPD_NATIVE__ = { platform: 'ios', BluetoothLe: bleProxy };

    await startCapacitorScan({
      allDevices: true,
      onDevice: (d) => discovered.push(d),
    });
    scanCb?.({ device: { deviceId: 'mg24-1', name: 'StepD-A1B2' }, rssi: -55, uuids: [] });
    await stopCapacitorScan();

    assert.ok(calls.includes('requestLEScan'));
    assert.equal(discovered.length, 1);
    assert.equal(discovered[0].name, 'StepD-A1B2');
    assert.equal(discovered[0].isStepD, true);
  } finally {
    if (prev === undefined) delete globalThis.__STEPD_NATIVE__;
    else globalThis.__STEPD_NATIVE__ = prev;
  }
});

test('CapacitorBleLink.write sends contiguous even-length hex (no spaces) for iOS v7 Conversion.swift', async () => {
  const prev = globalThis.__STEPD_NATIVE__;
  const writes = [];
  const scope = createScope('cap-ble-write-test');
  try {
    const fakeBle = {
      initialize: async () => {},
      setDisplayStrings: async () => {},
      addListener: async () => ({ remove: async () => {} }),
      connect: async () => {},
      getServices: async () => ({ services: [] }),
      startNotifications: async () => {},
      stopNotifications: async () => {},
      disconnect: async () => {},
      read: async () => ({ value: '64' }),
      write: async (params) => { writes.push(params.value); },
    };
    globalThis.__STEPD_NATIVE__ = { platform: 'ios', BluetoothLe: fakeBle };

    const link = new CapacitorBleLink({ id: 'mg24-ios-1', name: 'StepD-1' }, { scope });
    await link.connect();
    const ok = await link.write(new Uint8Array([0x05, 0x0a, 0xff, 0x00]));
    assert.equal(ok, true);
    assert.equal(writes.length, 1);
    assert.equal(writes[0], '050aff00');
    assert.match(writes[0], /^[0-9a-f]+$/);
    assert.equal(writes[0].length % 2, 0);
    link.close();
  } finally {
    scope.dispose();
    if (prev === undefined) delete globalThis.__STEPD_NATIVE__;
    else globalThis.__STEPD_NATIVE__ = prev;
  }
});

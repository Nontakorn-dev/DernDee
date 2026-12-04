import test from 'node:test'
import assert from 'node:assert/strict'
import { createSensorHub } from '../shared/sensor/sensorHub.js'
import { MockDevice } from './support/mockDevice.mjs'
import { createScope } from '../shared/lib/scope.js'
import { STATE } from '../shared/sensor/protocol.js'
import { ODR_CODE } from '../shared/sensor/sensorHub.js'

// A fake Web Bluetooth device backed by the firmware port (MockDevice), driven in real time.
function fakeSensor(id = 'dev1') {
  const env = { dev: new MockDevice({ bootId: 0x1111 }), pose: 0, reachable: true, hang: false, muted: false, connects: 0, produced: 0, t0: Date.now(), chars: null }
  class Char extends EventTarget {
    async startNotifications() { return this }
    async writeValueWithResponse(b) { if (!gatt.connected) throw new Error('gone'); env.dev.command(new Uint8Array(b)) }
  }
  const server = { async getPrimaryService(u) { if (u === 'battery_service') throw new Error('none'); return { getCharacteristic: async (c) => (c.startsWith('5d3a0002') ? env.chars.data : c.startsWith('5d3a0003') ? env.chars.ctrl : env.chars.status) } } }
  const gatt = {
    connected: false,
    async connect() { if (env.hang) return new Promise(() => {}); if (!env.reachable) throw new Error('out of range'); env.connects++; gatt.connected = true; env.dev.connect(); env.chars = { data: new Char(), ctrl: new Char(), status: new Char() }; return server },
    disconnect() { gatt.connected = false; env.dev.disconnect() },
  }
  env.device = Object.assign(new EventTarget(), { id, name: `StepD-${id}`, gatt })
  env.drop = () => { env.reachable = false; gatt.disconnect(); env.device.dispatchEvent(new Event('gattserverdisconnected')) }
  env.timer = setInterval(() => {
    const want = Math.floor(((Date.now() - env.t0) * 52) / 1000)
    while (env.produced < want) {
      const r = (env.pose * Math.PI) / 180   // limb tilted about the sensor X axis
      env.dev.produce([0, Math.round(Math.sin(r) * 4096), Math.round(Math.cos(r) * 4096), 0, 0, 0], Date.now() - env.t0)
      env.produced++
    }
    if (!gatt.connected || env.muted) return
    for (const p of env.dev.poll(6)) {
      const ev = new Event('characteristicvaluechanged')
      Object.defineProperty(ev, 'target', { value: { value: new DataView(p.bytes.buffer) } })
      ;(p.kind === 'data' ? env.chars.data : env.chars.status).dispatchEvent(ev)
    }
  }, 20)
  return env
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (fn, ms) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) return false; await sleep(20) } return true }

test('the hub restarts the stream after a sensor reboot and after the firmware gave up retaining', { timeout: 30000 }, async () => {
  const env = fakeSensor()
  const warn = console.warn; console.warn = () => {}
  Object.defineProperty(globalThis, 'navigator', { value: { bluetooth: { requestDevice: async () => env.device, getDevices: async () => [] } }, configurable: true })
  globalThis.window = { isSecureContext: true }
  const scope = createScope('t')
  const mem = {}
  const store = { getJSON: (k, f) => (k in mem ? JSON.parse(mem[k]) : f), setJSON: (k, v) => { mem[k] = JSON.stringify(v) } }
  let frames = 0
  const hub = createSensorHub({ scope, store })
  hub.onFrame(() => { frames++ })
  try {
    await hub.pair()
    hub.setRole('dev1', 'trunk')
    hub.stream({ captureNeutral: true })
    assert.ok(await until(() => hub.summary().nodes[0].live, 3000), 'streams after START')

    // power-cycle: new boot id, idle, epoch 0 — must stream again without user action
    env.drop()
    env.dev = new MockDevice({ bootId: 0x2222 })
    await sleep(600)
    env.reachable = true
    let f0 = frames
    assert.ok(await until(() => env.dev.state === STATE.STREAMING && frames - f0 > 50, 8000), 'restarted after reboot')
    assert.ok(hub.summary().nodes[0].live)

    // long drop: firmware stopped sampling after its grace period (stopped-with-data)
    await sleep(2200)   // past the restart rate limit
    env.drop()
    env.dev.state = STATE.STOPPED_WITH_DATA
    await sleep(600)
    env.reachable = true
    f0 = frames
    assert.ok(await until(() => env.dev.state === STATE.STREAMING && frames - f0 > 50, 8000), 'restarted after the backlog')
  } finally {
    scope.dispose()
    clearInterval(env.timer)
    console.warn = warn
  }
})

function setup() {
  const env = fakeSensor()
  Object.defineProperty(globalThis, 'navigator', { value: { bluetooth: { requestDevice: async () => env.device, getDevices: async () => [] } }, configurable: true })
  globalThis.window = { isSecureContext: true }
  const scope = createScope('t')
  const mem = {}
  const store = { getJSON: (k, f) => (k in mem ? JSON.parse(mem[k]) : f), setJSON: (k, v) => { mem[k] = JSON.stringify(v) } }
  let last = null
  const hub = createSensorHub({ scope, store })
  hub.onFrame((f) => { last = f })
  const tilt = () => last?.segments?.trunk?.tilt
  return { env, scope, hub, tilt, frameAt: () => last?.t ?? -1 }
}

// review-2 M3: an automatic restart must keep the neutral pose (not re-capture it from a stale sample)
for (const [kind, held] of [['reboot', false], ['drop', false], ['reboot', true]]) {
  test(`after an automatic restart (${kind}${held ? ', limb still raised' : ''}) the readings keep the original zero`, { timeout: 40000 }, async () => {
    const warn = console.warn; console.warn = () => {}
    const { env, scope, hub, tilt } = setup()
    try {
      await hub.pair()
      hub.setRole('dev1', 'trunk')
      hub.stream({ captureNeutral: true })
      await sleep(3000)   // 2 s neutral at rest
      assert.ok(Math.abs(tilt()) < 1.5, `rest ${tilt()}`)
      env.pose = 40
      await sleep(2500)
      assert.ok(Math.abs(tilt() - 40) < 1.5, `raised ${tilt()}`)
      env.drop()   // the link dies with the limb at 40°
      if (kind === 'reboot') env.dev = new MockDevice({ bootId: 0x2222 })
      else env.dev.state = STATE.STOPPED_WITH_DATA
      env.pose = held ? 40 : 0   // the patient lowers the limb while waiting (or keeps holding it)
      await sleep(600)
      env.reachable = true
      assert.ok(await until(() => env.dev.state === STATE.STREAMING, 8000), 'restarted')
      await sleep(2000)
      if (held) {
        assert.ok(Math.abs(tilt() - 40) < 2, `still raised after restart reads ${tilt()}°`)
        env.pose = 0
        await sleep(2500)
      }
      assert.ok(Math.abs(tilt()) < 2, `rest after restart reads ${tilt()}°`)
      env.pose = 40
      await sleep(2500)
      assert.ok(Math.abs(tilt() - 40) < 2, `raised after restart reads ${tilt()}°`)
    } finally {
      scope.dispose()
      clearInterval(env.timer)
      console.warn = warn
    }
  })
}

test('neutral capture reports when no sensor is live, instead of waiting forever', async () => {
  const { env, scope, hub } = setup()
  try {
    assert.deepEqual(await hub.captureNeutral(2), [])
  } finally {
    scope.dispose()
    clearInterval(env.timer)
  }
})

test('stream leases: the highest requested rate wins, and the last release stops the sensor', { timeout: 20000 }, async () => {
  const { env, scope, hub } = setup()
  try {
    await hub.pair()
    assert.ok(await until(() => hub.summary().connected === 1, 3000), 'connected')
    const releaseGame = hub.stream({ odr: ODR_CODE.HZ_52 })
    assert.ok(await until(() => env.dev.state === STATE.STREAMING && env.dev.odr === ODR_CODE.HZ_52, 3000), '52 Hz for a game')
    const releaseWalk = hub.stream({ odr: ODR_CODE.HZ_104 })
    assert.ok(await until(() => env.dev.odr === ODR_CODE.HZ_104, 3000), '104 Hz once the walk lease opens')
    releaseWalk()
    assert.ok(await until(() => env.dev.odr === ODR_CODE.HZ_52, 3000), 'back to 52 Hz')
    releaseGame()
    releaseGame()   // a second release is harmless
    assert.ok(await until(() => env.dev.state !== STATE.STREAMING, 3000), 'stopped after the last release')
    assert.equal(hub.streaming, false)
  } finally {
    scope.dispose()
    clearInterval(env.timer)
  }
})

test('ordered samples arrive once each, in sequence, in g and deg/s, tagged with the role', { timeout: 20000 }, async () => {
  const { env, scope, hub } = setup()
  const samples = []
  hub.onSamples((s) => samples.push(s))
  try {
    await hub.pair()
    hub.setRole('dev1', 'shankL')
    hub.stream({ odr: ODR_CODE.HZ_104 })
    assert.ok(await until(() => samples.length > 100, 5000), 'samples flow')
    for (let i = 1; i < samples.length; i++) assert.equal(samples[i].seq, samples[i - 1].seq + 1)
    const s = samples.at(-1)
    assert.equal(s.role, 'shankL')
    assert.ok(Math.abs(s.az - 1) < 0.01, `az in g: ${s.az}`)
    assert.ok(Number.isFinite(s.gx) && Number.isFinite(s.tMs))
  } finally {
    scope.dispose()
    clearInterval(env.timer)
  }
})

test('a link that stays "connected" but goes silent is torn down and reconnected', { timeout: 30000 }, async () => {
  const warn = console.warn; console.warn = () => {}
  const { env, scope, hub } = setup()
  try {
    await hub.pair()
    hub.setRole('dev1', 'trunk')
    hub.stream()
    assert.ok(await until(() => hub.summary().nodes[0].live, 3000), 'live')
    const connects = env.connects
    env.muted = true   // GATT still reports connected, nothing arrives
    assert.ok(await until(() => env.connects > connects, 12000), 'reconnected by the watchdog')
    env.muted = false
    assert.ok(await until(() => hub.summary().nodes[0].live, 5000), 'live again')
  } finally {
    scope.dispose()
    clearInterval(env.timer)
    console.warn = warn
  }
})

test('a sensor whose connect hangs does not hold up another sensor for long', { timeout: 20000 }, async () => {
  const warn = console.warn; console.warn = () => {}
  const off = fakeSensor('off'), on = fakeSensor('on')
  off.hang = true
  const queue = [off.device, on.device]
  Object.defineProperty(globalThis, 'navigator', { value: { bluetooth: { requestDevice: async () => queue.shift(), getDevices: async () => [] } }, configurable: true })
  globalThis.window = { isSecureContext: true }
  const scope = createScope('t')
  const hub = createSensorHub({ scope, store: null })
  try {
    await hub.pair()   // hangs in gatt.connect()
    await hub.pair()
    const t0 = Date.now()
    assert.ok(await until(() => hub.summary().nodes.find((n) => n.id === 'on')?.state === 'connected', 8000), 'second sensor connected')
    assert.ok(Date.now() - t0 < 6000, `waited ${Date.now() - t0} ms behind the hung sensor`)
  } finally {
    scope.dispose()
    clearInterval(off.timer)
    clearInterval(on.timer)
    console.warn = warn
  }
})

test('EEPROM role auto-syncs, persists to store, emits immediately, and fresh pair auto-identifies (2s) without stealing roles', { timeout: 20000 }, async () => {
  const s1 = fakeSensor('s1')
  const s2 = fakeSensor('s2')
  s1.dev = new MockDevice({ bootId: 0x3333, role: 2 })   // thighL stored in board EEPROM
  s2.dev = new MockDevice({ bootId: 0x4444, role: 2 })   // duplicate thighL in EEPROM should not steal s1's role
  const queue = [s1.device, s2.device]
  Object.defineProperty(globalThis, 'navigator', {
    value: { bluetooth: { requestDevice: async () => queue.shift(), getDevices: async () => [s1.device] } },
    configurable: true,
  })
  globalThis.window = { isSecureContext: true }
  const scope = createScope('t-eeprom')
  const mem = {}
  const store = { getJSON: (k, f) => (k in mem ? JSON.parse(mem[k]) : f), setJSON: (k, v) => { mem[k] = JSON.stringify(v) } }
  const summaries = []
  const hub = createSensorHub({ scope, store })
  hub.onChange((sum) => summaries.push(sum))
  try {
    await hub.pair()
    assert.ok(await until(() => hub.summary().nodes[0]?.role === 'thighL', 4000), 'adopted thighL from EEPROM')
    assert.equal(store.getJSON('sensor.roles', {}).s1, 'thighL', 'persisted EEPROM role to local store')
    assert.ok(summaries.some((sum) => sum.nodes.some((n) => n.id === 's1' && n.role === 'thighL')), 'emitted onChange on EEPROM role sync')
    assert.ok(await until(() => s1.dev.identifyCalls.includes(3), 3000), 'fresh pair auto-blinks LED for 3s')
    assert.equal(await hub.identify('s1', 5), true, 'manual identify returns true when delivered')
    assert.ok(await until(() => s1.dev.identifyCalls.includes(5), 3000), 'manual identify sends 5s blink')

    // Second sensor with duplicate EEPROM role must NOT steal s1's thighL
    await hub.pair()
    assert.ok(await until(() => hub.summary().nodes.find((n) => n.id === 's2')?.state === 'connected' && s2.dev.identifyCalls.includes(3), 4000), 'second sensor connected and auto-identified')
    await sleep(200)
    assert.equal(hub.summary().nodes.find((n) => n.id === 's1')?.role, 'thighL')
    assert.equal(hub.summary().nodes.find((n) => n.id === 's2')?.role, null)
  } finally {
    scope.dispose()
    clearInterval(s1.timer)
    clearInterval(s2.timer)
  }
})

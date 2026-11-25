import test from 'node:test'
import assert from 'node:assert/strict'
import { createSensorHub } from '../shared/gamification/sensor/sensorHub.js'
import { MockDevice } from '../shared/gamification/sensor/mockDevice.js'
import { createScope } from '../shared/gamification/core/scope.js'
import { STATE } from '../shared/gamification/sensor/protocol.js'

// A fake Web Bluetooth device backed by the firmware port (MockDevice), driven in real time.
function fakeSensor() {
  const env = { dev: new MockDevice({ bootId: 0x1111 }), pose: 0, reachable: true, produced: 0, t0: Date.now(), chars: null }
  class Char extends EventTarget {
    async startNotifications() { return this }
    async writeValueWithResponse(b) { if (!gatt.connected) throw new Error('gone'); env.dev.command(new Uint8Array(b)) }
  }
  const server = { async getPrimaryService(u) { if (u === 'battery_service') throw new Error('none'); return { getCharacteristic: async (c) => (c.startsWith('5d3a0002') ? env.chars.data : c.startsWith('5d3a0003') ? env.chars.ctrl : env.chars.status) } } }
  const gatt = {
    connected: false,
    async connect() { if (!env.reachable) throw new Error('out of range'); gatt.connected = true; env.dev.connect(); env.chars = { data: new Char(), ctrl: new Char(), status: new Char() }; return server },
    disconnect() { gatt.connected = false; env.dev.disconnect() },
  }
  env.device = Object.assign(new EventTarget(), { id: 'dev1', name: 'StepD-TEST', gatt })
  env.drop = () => { env.reachable = false; gatt.disconnect(); env.device.dispatchEvent(new Event('gattserverdisconnected')) }
  env.timer = setInterval(() => {
    const want = Math.floor(((Date.now() - env.t0) * 52) / 1000)
    while (env.produced < want) {
      const r = (env.pose * Math.PI) / 180   // limb tilted about the sensor X axis
      env.dev.produce([0, Math.round(Math.sin(r) * 4096), Math.round(Math.cos(r) * 4096), 0, 0, 0], Date.now() - env.t0)
      env.produced++
    }
    if (!gatt.connected) return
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
  const hub = createSensorHub({ scope, store, onFrame: () => { frames++ } })
  try {
    await hub.pair()
    hub.setRole('dev1', 'trunk')
    hub.start()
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
  const hub = createSensorHub({ scope, store, onFrame: (f) => { last = f } })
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
      hub.start()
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

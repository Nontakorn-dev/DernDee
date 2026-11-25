import test from 'node:test'
import assert from 'node:assert/strict'
import { TiltTracker } from '../shared/gamification/sensor/orientation.js'

const D = Math.PI / 180
// sensor rotated by angle θ about its X axis: gravity ("up" reaction) seen in the sensor frame
const upInSensor = (th) => [0, Math.sin(th), Math.cos(th)]

function run(profile, { hz = 52, noise = 0, seed = 3 } = {}) {
  let s = seed
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 - 0.5 }
  const tr = new TiltTracker()
  const dt = 1 / hz
  let worst = 0, t = 0
  // 2 s still for the neutral pose
  tr.captureNeutral(2)
  for (; t < 2.5; t += dt) tr.update({ ax: 0, ay: 0, az: 1, gx: 0, gy: 0, gz: 0 }, dt)
  assert.ok(tr.calibrated)
  let prev = profile(0)
  for (let u = dt; u < 12; u += dt) {
    const th = profile(u), w = (th - prev) / dt
    prev = th
    const g = upInSensor(th * D)
    // a world-fixed vector seen from a sensor turning at ω (about +X) changes as dg/dt = −ω × g
    const out = tr.update({ ax: g[0] + rnd() * noise, ay: g[1] + rnd() * noise, az: g[2] + rnd() * noise, gx: w, gy: 0, gz: 0 }, dt)
    if (u > 0.5) worst = Math.max(worst, Math.abs(out - th))
  }
  return worst
}

test('slow raise to 30° and back is tracked within ±1.5°', () => {
  const prof = (u) => 30 * Math.sin(Math.min(1, u / 6) * Math.PI)
  assert.ok(run(prof) <= 1.5, String(run(prof)))
})

test('repeated knee-extension style reps with accel noise stay within ±1.5°', () => {
  const prof = (u) => 45 * Math.max(0, Math.sin(u * 1.2))
  const err = run(prof, { noise: 0.01 })
  assert.ok(err <= 1.5, String(err))
})

test('the first excursion defines the positive direction', () => {
  const tr = new TiltTracker()
  tr.setNeutral([0, 0, 1])
  for (let i = 0; i < 60; i++) { const th = -i * 0.4 * D; const g = upInSensor(th); tr.update({ ax: g[0], ay: g[1], az: g[2], gx: -0.4 * 52, gy: 0, gz: 0 }, 1 / 52) }
  assert.ok(tr.tilt > 0, 'learned as positive')
  const tr2 = new TiltTracker()
  tr2.setNeutral([0, 0, 1])
  tr2.setAxis([-1, 0, 0])   // axis is in g0 × g terms; the opposite of what that motion learns
  for (let i = 0; i < 60; i++) { const th = -i * 0.4 * D; const g = upInSensor(th); tr2.update({ ax: g[0], ay: g[1], az: g[2], gx: -0.4 * 52, gy: 0, gz: 0 }, 1 / 52) }
  assert.ok(tr2.tilt < 0, 'explicit axis keeps its sign')
})

test('lean splits forward and sideways components', () => {
  const tr = new TiltTracker()
  tr.setNeutral([0, 0, 1])
  // forward lean: sensor +X dips, so "up" gains a −X component
  const f = 10 * D
  for (let i = 0; i < 200; i++) tr.update({ ax: -Math.sin(f), ay: 0, az: Math.cos(f), gx: 0, gy: 0, gz: 0 }, 1 / 52)
  const [side, fwd] = tr.lean()
  assert.ok(Math.abs(fwd - 10) < 0.5, String(fwd))
  assert.ok(Math.abs(side) < 0.5, String(side))
})

test('orientation capture only accumulates accepted samples (a gap cannot complete it)', async () => {
  const tr = new TiltTracker()
  tr.update({ ax: 0, ay: 0, az: 1, gx: 0, gy: 0, gz: 0 }, 0.02)
  tr.setNeutral([0, 0, 1])
  // the stream restarts with the limb elsewhere; one sample after a 4-million-second gap
  tr.resync()
  let done = null
  tr.captureNeutral(2, (ok) => { done = ok })
  const s = Math.sin(0.7), c = Math.cos(0.7)
  tr.update({ ax: 0, ay: s, az: c, gx: 0, gy: 0, gz: 0 }, 4e6)
  assert.equal(done, null, 'capture not completed by the gap sample')
})

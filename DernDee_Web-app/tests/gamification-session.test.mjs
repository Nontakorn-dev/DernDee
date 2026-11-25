import test from 'node:test'
import assert from 'node:assert/strict'
import { RepSession } from '../shared/gamification/core/session.js'

const band = (lo, hi) => ({ lo, hi, to: (lo + hi) / 2, tol: (hi - lo) / 2 })
const make = (o = {}) => new RepSession({
  reps: 2, hold: 1, minLower: 1, target: () => band(20, 30), inStart: (v) => v < 5, inTarget: (v, t) => v >= t.lo && v <= t.hi,
  err: () => 0, restErr: () => 0, ...o,
})

function drive(s, plan) {
  const events = []
  for (const [v, secs] of plan) for (let t = 0; t < secs; t += 0.05) events.push(...s.update(0.05, v))
  return events
}

test('a full move–hold–return set produces reps and done', () => {
  const s = make()
  const ev = drive(s, [[0, 1], [25, 1.5], [0, 2], [25, 1.5], [0, 2]])
  assert.equal(ev.filter((e) => e === 'rep').length, 2)
  assert.ok(ev.includes('done'))
  assert.equal(s.stats().success, 2)
})

test('brief exits from the band are forgiven, long ones restart the hold', () => {
  const s = make({ leaveGrace: 0.35 })
  drive(s, [[0, 1], [25, 0.5], [35, 0.2], [25, 0.7]])
  assert.equal(s.phase, 'return')
  const s2 = make({ leaveGrace: 0.35 })
  const ev = drive(s2, [[0, 1], [25, 0.5], [35, 0.6]])
  assert.ok(ev.includes('go'))
  assert.equal(s2.retry, true)
})

test('the target eases after a long struggle', () => {
  const s = make({ easeAfter: 2, easier: (t) => band(t.lo - 5, t.hi - 5) })
  const ev = drive(s, [[0, 1], [12, 3]])
  assert.ok(ev.includes('eased'))
  assert.equal(s.tgt.lo, 15)
})

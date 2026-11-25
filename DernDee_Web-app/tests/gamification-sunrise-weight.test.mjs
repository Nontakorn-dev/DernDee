import test from 'node:test'
import assert from 'node:assert/strict'
import sunrise from '../shared/gamification/games/g3-sunrise.js'
import { buildSessionRecord } from '../shared/gamification/adapters/sessionRecord.js'

// A thigh IMU measures no weight: in device mode without force channels the sunrise game must not
// show, score or save a left/right loading value (review M2).
const stats = { complete: 5, lower: 0.9, lowerSec: 2.1, peaks: [80, 82, 84, 81, 83, 85] }
const session = { o: { reps: 6 }, records: Array.from({ length: 6 }, () => ({ success: true, peak: 82, tgt: { lo: 76, hi: 92 } })) }
const WEIGHT = 'ลงน้ำหนัก'

test('device run without force sensors: no weight tile, no weight in the score, nothing saved', () => {
  const world = { share: () => null, loads: [] }
  assert.equal(sunrise.meterSub(0, {}, world), null, 'sub-meter hidden')
  const out = sunrise.summary(stats, session, world)
  assert.ok(!out.tiles.some((t) => String(t.k).includes(WEIGHT)))
  assert.ok(Math.abs(out.score - (5 / 6 + 0.9) / 2) < 1e-9, 'scored on reps and lowering only')
  const rec = buildSessionRecord({ spec: sunrise, records: session.records, repsTarget: 6, inputSource: 'device', summary: out })
  assert.ok(!JSON.stringify(rec.metrics).includes(WEIGHT))
})

test('measured (or demo-simulated) loads keep the weight tile', () => {
  const world = { share: () => 0.52, loads: [0.5, 0.52, 0.54] }
  assert.equal(sunrise.meterSub(0, {}, world), 0.52)
  const out = sunrise.summary(stats, session, world)
  assert.ok(out.tiles.some((t) => String(t.k).includes(WEIGHT)))
})

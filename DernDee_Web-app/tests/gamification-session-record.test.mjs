import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSessionRecord, isClinical, toSessionPayload, SCHEMA } from '../shared/gamification/adapters/sessionRecord.js'

const spec = { id: 'watering', name: 'รดน้ำต้นไม้', action: 'โน้มตัวไปข้างหน้า', muscle: { th: 'กล้ามเนื้อหน้าท้อง', en: 'Rectus Abdominis' } }
const records = [
  { peak: 32.456, holdTime: 2.01, rise: 1.2, lower: 1.8, success: true, eased: false, tgt: { lo: 25, hi: 40 } },
  { peak: 20, holdTime: 0, rise: 0, lower: 0, success: false, eased: true, tgt: { lo: 20, hi: 35 } },
]

test('record follows schema stepd.exercise.v1', () => {
  const r = buildSessionRecord({ spec, level: 1, completed: true, records, repsTarget: 8, stars: 2, points: 260, score: 0.7123, activeSeconds: 95.4, inputSource: 'device',
    summary: { score: 0.71, tiles: [{ k: 'ความแม่นยำ', v: 80, u: '%', n: 'x' }], chart: { label: 'c', values: [32.4, 20], lo: 25, hi: 40, unit: '°' } },
    sensors: [{ role: 'trunk', name: 'StepD-1A2B', firmware: 1, battery: 80, lost: 0, retransmitted: 12 }] })
  assert.equal(r.schema, SCHEMA)
  assert.equal(r.level, 2)
  assert.equal(r.reps_done, 2)
  assert.equal(r.reps_success, 1)
  assert.equal(r.active_seconds, 95)
  assert.equal(r.per_rep[0].peak, 32.46)
  assert.deepEqual(r.per_rep[1].band, { lo: 20, hi: 35 })
  assert.equal(r.per_rep[1].eased, true)
  assert.deepEqual(r.metrics[0], { label: 'ความแม่นยำ', value: 80, unit: '%', note: 'x' })
  assert.equal(r.sensors[0].retransmitted, 12)
  assert.doesNotThrow(() => JSON.stringify(r))
})

test('only device-driven sessions with reps are clinical', () => {
  const base = { spec, records, repsTarget: 8 }
  assert.equal(isClinical(buildSessionRecord({ ...base, inputSource: 'device' })), true)
  assert.equal(isClinical(buildSessionRecord({ ...base, inputSource: 'sim' })), false)
  assert.equal(isClinical(buildSessionRecord({ ...base, inputSource: 'mixed' })), false)
  assert.equal(isClinical(buildSessionRecord({ ...base, records: [], inputSource: 'device' })), false)
})

test('Supabase payload uses session_type muscle_game', () => {
  const r = buildSessionRecord({ spec, records, repsTarget: 8, inputSource: 'device', activeSeconds: 60 })
  const p = toSessionPayload(r, { patientId: 'u1', startedAt: 'a', endedAt: 'b' })
  assert.equal(p.sessionType, 'muscle_game')
  assert.deepEqual(p.summary, { duration_seconds: 60, total_steps: 1 })
  assert.equal(p.details.schema, SCHEMA)
  assert.equal(p.metadata.game_label, spec.name)
})

test('march-style records keep side and timing', () => {
  const r = buildSessionRecord({ spec, records: [{ side: 1, peak: 50, hitT: 1, success: true, err: 0.123, tgt: [null, { lo: 40, hi: 75 }] }], repsTarget: 16, inputSource: 'device' })
  assert.equal(r.per_rep[0].side, 'R')
  assert.equal(r.per_rep[0].timing_ms, 123)
  assert.deepEqual(r.per_rep[0].band, { lo: 40, hi: 75 })
})

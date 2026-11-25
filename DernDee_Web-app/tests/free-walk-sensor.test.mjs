import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toWalkSample } from '../shared/gait/walkSample.js'
import { GaitProcessor } from '../shared/gait/gaitProcessor.js'
import { computeCalibrationProfile } from '../shared/gait/gaitCalibration.js'
import { generateWalkingData } from './support/walkingData.mjs'

// what the sensor hub's onSamples hands out (shared/sensor/sensorHub.js)
const hubSample = (role, s, i) => ({
  sensorId: 'dev1', role, seq: i, tMs: 50_000 + i * 10, backlog: false,
  ax: s.ax, ay: s.ay, az: s.az, gx: s.gx, gy: s.gy, gz: s.gz,
})

test('only shank sensors feed Free Walk, tagged with their side', () => {
  const s = { ax: 0, ay: -1, az: 0, gx: 1, gy: 2, gz: 3 }
  assert.equal(toWalkSample(hubSample('trunk', s, 0)), null)
  assert.equal(toWalkSample(hubSample('thighL', s, 0)), null)
  assert.equal(toWalkSample(hubSample(null, s, 0)), null)
  const left = toWalkSample(hubSample('shankL', s, 0))
  assert.equal(left.side, 'L')
  assert.equal(left.sensorKey, 'shankL')
  assert.equal(left.sensorMount, 'shank')
  assert.equal(left.timestampMs, 50_000)
  assert.equal(toWalkSample(hubSample('shankR', s, 0)).side, 'R')
})

test('the axis map can swap and flip sensor axes into the gait frame', () => {
  const s = { ax: 0.1, ay: 0.2, az: 0.3, gx: 10, gy: 20, gz: 30 }
  const swapped = toWalkSample(hubSample('shankL', s, 0), {
    x: { from: 'y', sign: -1 }, y: { from: 'x', sign: 1 }, z: { from: 'z', sign: 1 },
  })
  assert.deepEqual([swapped.ax, swapped.ay, swapped.az], [-0.2, 0.1, 0.3])
  assert.deepEqual([swapped.gx, swapped.gy, swapped.gz], [-20, 10, 30])
})

test('MG24 samples in g and deg/s go through calibration and gait analysis', () => {
  const random = Math.random
  Math.random = () => 0.5
  let walking
  try { walking = generateWalkingData({ numStrides: 8, strideTime: 1.2 }).samples }
  finally { Math.random = random }

  // 3 s standing still: gravity down the shank, no rotation
  const still = Array.from({ length: 312 }, (_, i) => toWalkSample(hubSample('shankL', { ax: 0, ay: -1, az: 0, gx: 0.5, gy: 0, gz: 0 }, i)))
  const profile = computeCalibrationProfile(still, { shankLengthM: 0.42 })
  assert.ok(profile.ok, profile.reason)
  assert.ok(Math.abs(profile.gyroBiasDps.gx - 0.5) < 1e-9)

  const processor = new GaitProcessor()
  processor.applyCalibration(profile)
  let params = null
  processor.onParams(({ params: p }) => { params = p })
  walking.forEach((s, i) => {
    processor.addSample(toWalkSample(hubSample('shankL', s, i)))
    if (i % 40 === 39) processor.analyze()
  })
  assert.ok(params, 'gait parameters were produced')
  assert.ok(params.stepCount >= 6, `steps: ${params.stepCount}`)
  assert.ok(params.strideTime > 1.0 && params.strideTime < 1.4, `stride time: ${params.strideTime}`)
})

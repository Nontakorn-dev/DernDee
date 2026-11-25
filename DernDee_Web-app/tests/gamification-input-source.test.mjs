import test from 'node:test'
import assert from 'node:assert/strict'
import { createInputSource } from '../shared/gamification/core/inputSource.js'

test('the first device frame switches to device; a quiet device is stale, never sim', () => {
  let t = 0
  const src = createInputSource({ initial: 'sim', now: () => t })
  assert.equal(src.source, 'sim')
  src.pushDevice({ segments: { trunk: { tilt: 5 } } })
  assert.equal(src.source, 'device')
  assert.ok(src.deviceFrame())
  t = 1500
  const st = src.status()
  assert.equal(st.source, 'device')
  assert.equal(st.stale, true)
  assert.equal(st.live, false)
  assert.equal(src.deviceFrame(), null)
  t = 60000
  assert.equal(src.source, 'device', 'still device after a minute of silence')
  src.pushDevice({ segments: {} })
  assert.equal(src.status().live, true)
})

test('an explicit choice of sim or manual sticks even while frames keep arriving', () => {
  let t = 0
  const src = createInputSource({ now: () => t })
  src.pushDevice({})
  src.set('manual')
  t = 10
  src.pushDevice({})
  assert.equal(src.source, 'manual')
  assert.equal(src.deviceFrame(), null, 'device frames are not used unless device is the source')
  assert.equal(src.set('bogus'), false)
})

test('listeners hear source changes', () => {
  const src = createInputSource()
  const seen = []
  const off = src.onChange((s) => seen.push(s.source))
  src.set('manual'); src.set('manual'); src.set('device')
  off()
  src.set('sim')
  assert.deepEqual(seen, ['manual', 'device'])
})

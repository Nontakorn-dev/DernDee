import test from 'node:test'
import assert from 'node:assert/strict'
import { Tweens } from '../shared/gamification/core/tweens.js'

test('tweens run 0→1 then call done once', () => {
  const tw = new Tweens()
  const ks = []
  let done = 0
  tw.add(1, (k) => ks.push(k), { done: () => done++ })
  for (let i = 0; i < 12; i++) tw.update(0.1)
  assert.equal(ks.at(-1), 1)
  assert.equal(done, 1)
  assert.equal(tw.size, 0)
})

test('a throwing tween is dropped alone; frames and the others continue', () => {
  const errors = []
  const tw = new Tweens({ onError: (e) => errors.push(e) })
  let good = 0
  tw.add(1, () => { throw new Error('boom') })
  tw.add(1, () => { good++ })
  tw.update(0.1); tw.update(0.1)
  assert.equal(errors.length, 1)
  assert.equal(good, 2)
  assert.equal(tw.size, 1)
})

test('zero or negative duration finishes at once with k = 1 (no NaN)', () => {
  const tw = new Tweens()
  const ks = []
  tw.add(0, (k) => ks.push(k))
  tw.add(-2, (k) => ks.push(k))
  tw.update(0.016)
  assert.deepEqual(ks, [1, 1])
})

test('after() waits game time and pauses when not updated', () => {
  const tw = new Tweens()
  let fired = 0
  tw.after(0.5, () => fired++)
  tw.update(0.3)
  assert.equal(fired, 0)
  // paused: no updates, nothing happens
  tw.update(0.3)
  assert.equal(fired, 1)
})

test('tweens added or cleared while updating behave', () => {
  const tw = new Tweens()
  let child = 0
  tw.add(0.1, null, { done: () => tw.add(0.1, () => child++) })
  tw.update(0.2)
  assert.equal(tw.size, 1, 'added during done survives')
  tw.update(0.2)
  assert.equal(child, 1)
  tw.add(1, () => tw.clear())
  let other = 0
  tw.add(1, () => other++)
  tw.update(0.1)
  assert.equal(tw.size, 0)
  assert.equal(other, 0, 'cleared tweens do not run in the same frame')
})

test('cancel handle stops a tween', () => {
  const tw = new Tweens()
  let n = 0
  const cancel = tw.add(1, () => n++)
  tw.update(0.1)
  cancel()
  tw.update(0.1)
  assert.equal(n, 1)
})

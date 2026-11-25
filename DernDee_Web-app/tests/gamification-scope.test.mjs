import test from 'node:test'
import assert from 'node:assert/strict'
import { createScope } from '../shared/gamification/core/scope.js'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

test('dispose cancels pending timeouts, intervals and frames', async () => {
  const s = createScope()
  let fired = 0
  s.timeout(() => fired++, 10)
  s.interval(() => fired++, 5)
  s.raf(() => fired++)
  s.dispose()
  await wait(40)
  assert.equal(fired, 0)
  assert.equal(s.disposed, true)
})

test('finished timers are forgotten (no growth) and early cancel works', async () => {
  const s = createScope()
  let n = 0
  for (let i = 0; i < 50; i++) s.timeout(() => n++, 1)
  const cancel = s.timeout(() => n += 100, 5)
  cancel()
  await wait(30)
  assert.equal(n, 50)
  assert.equal(s.size, 0)
})

test('listeners are removed on dispose', () => {
  const s = createScope()
  const t = new EventTarget()
  let n = 0
  s.listen(t, 'ping', () => n++)
  t.dispatchEvent(new Event('ping'))
  s.dispose()
  t.dispatchEvent(new Event('ping'))
  assert.equal(n, 1)
})

test('sleep resolves false when disposed first, true otherwise', async () => {
  const a = createScope()
  const p = a.sleep(50)
  a.dispose()
  assert.equal(await p, false)
  const b = createScope()
  assert.equal(await b.sleep(1), true)
  assert.equal(await b.child().sleep(1), true)
})

test('children die with the parent and detach when disposed alone', () => {
  const parent = createScope()
  const c1 = parent.child(), c2 = parent.child()
  c1.dispose()
  assert.equal(parent.size, 1)
  parent.dispose()
  assert.equal(c2.disposed, true)
  // work registered on a disposed scope runs its cleanup at once and never schedules
  let ran = false
  c2.add(() => { ran = true })
  assert.equal(ran, true)
  let fired = false
  c2.timeout(() => { fired = true }, 0)
  return wait(10).then(() => assert.equal(fired, false))
})

test('tracked animations are cancelled on dispose, forgotten when finished', async () => {
  const s = createScope()
  let resolveA
  const a = { cancelled: false, cancel() { this.cancelled = true }, finished: new Promise((r) => { resolveA = r }) }
  const b = { cancelled: false, cancel() { this.cancelled = true }, finished: Promise.resolve() }
  s.track(a); s.track(b)
  await wait(1)
  assert.equal(s.size, 1)
  s.dispose()
  assert.equal(a.cancelled, true)
  assert.equal(b.cancelled, false)
  resolveA()
})

test('a throwing cleanup does not stop the others', () => {
  const s = createScope()
  let ran = 0
  const err = console.error; console.error = () => {}
  s.add(() => ran++); s.add(() => { throw new Error('x') }); s.add(() => ran++)
  s.dispose()
  console.error = err
  assert.equal(ran, 2)
})

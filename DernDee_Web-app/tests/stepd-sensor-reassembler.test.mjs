import test from 'node:test'
import assert from 'node:assert/strict'
import { Reassembler } from '../shared/gamification/sensor/reassembler.js'
import { MockDevice, SampleRing, TxScheduler } from '../shared/gamification/sensor/mockDevice.js'
import { encodeStart, encodeStop, encodeGetStatus, PROFILE } from '../shared/gamification/sensor/protocol.js'

// deterministic PRNG so failures reproduce
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }

// Simulated link: the device produces at its ODR; notifications can be dropped, duplicated
// or briefly reordered; the link goes down for whole outages. Commands are reliable while up.
function simulate({ seconds = 40, outages = [], drop = 0, dup = 0, reorder = 0, capacity = 4096, profile = PROFILE.EFFICIENT, seed = 1 }) {
  const r = rng(seed)
  const dev = new MockDevice({ capacity })
  let t = 0
  const delivered = []
  const gaps = []
  const live = []
  const rx = new Reassembler({
    now: () => t,
    send: (b) => { if (dev.connected) dev.command(b) },
    onOrdered: (s) => delivered.push(s.seq),
    onLive: (s) => live.push(s.seq),
    onGap: (g) => gaps.push(g),
  })
  dev.connect()
  rx.beginStream(3)
  dev.command(encodeStart(3, profile))
  let produced = 0, sampleAcc = 0, statusAcc = 0
  const held = []   // reordered packets waiting one step
  const up = (time) => !outages.some(([a, b]) => time >= a && time < b)
  const dt = 10
  const end = seconds * 1000
  for (; t < end + 15000; t += dt) {
    const isUp = up(t)
    if (isUp && !dev.connected) { dev.connect(); rx.onConnected(t) }
    if (!isUp && dev.connected) { dev.disconnect(); rx.onDisconnected() }
    if (t < end) {
      sampleAcc += dt
      while (sampleAcc >= 1000 / 104) { sampleAcc -= 1000 / 104; dev.produce([produced & 0x7fff, 0, 4096, 0, 0, 0], t); produced++ }
    } else if (t === end) dev.command(encodeStop())
    statusAcc += dt
    if (statusAcc >= 1000) { statusAcc = 0; if (dev.connected) dev.command(encodeGetStatus()) }
    const out = dev.poll(6)
    const deliver = (p) => (p.kind === 'data' ? rx.handleData(p.bytes, t) : rx.handleStatus(p.bytes, t))
    while (held.length) deliver(held.shift())
    for (const p of out) {
      if (p.kind === 'data' && r() < drop) continue
      if (p.kind === 'data' && r() < reorder) { held.push(p); continue }
      deliver(p)
      if (p.kind === 'data' && r() < dup) deliver(p)
    }
    rx.tick(t)
  }
  return { produced, delivered, gaps, live, rx, dev }
}

const sum = (gaps) => gaps.reduce((a, g) => a + g.count, 0)
const assertExactlyOnceInOrder = (seqs) => { for (let i = 0; i < seqs.length; i++) assert.equal(seqs[i], i, `position ${i}`) }

test('clean link: every sample arrives once, in order', () => {
  const { produced, delivered, gaps } = simulate({ seconds: 10 })
  assert.ok(produced > 1000)
  assert.equal(gaps.length, 0)
  assert.equal(delivered.length, produced)
  assertExactlyOnceInOrder(delivered)
})

test('drops, duplicates and reordering are repaired without loss', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const { produced, delivered, gaps, rx } = simulate({ seconds: 20, drop: 0.08, dup: 0.05, reorder: 0.05, seed })
    assert.equal(gaps.length, 0, `seed ${seed}: ${JSON.stringify(gaps)}`)
    assert.equal(delivered.length, produced, `seed ${seed}`)
    assertExactlyOnceInOrder(delivered)
    assert.ok(rx.stats.duplicates > 0)
  }
})

test('outages inside the retention window lose nothing', () => {
  // capacity 4096 at 104 Hz ≈ 39 s; outages of 3 s, 12 s and 25 s
  const { produced, delivered, gaps } = simulate({ seconds: 70, outages: [[5000, 8000], [20000, 32000], [40000, 65000]], drop: 0.02, seed: 7 })
  assert.equal(gaps.length, 0, JSON.stringify(gaps))
  assert.equal(delivered.length, produced)
  assertExactlyOnceInOrder(delivered)
})

test('an outage longer than the ring reports an exact gap', () => {
  const capacity = 512   // ≈ 4.9 s at 104 Hz
  const { produced, delivered, gaps } = simulate({ seconds: 30, outages: [[6000, 16000]], capacity, drop: 0.03, seed: 11 })
  assert.ok(gaps.length >= 1)
  assert.equal(delivered.length + sum(gaps), produced)
  const seen = new Set(delivered)
  assert.equal(seen.size, delivered.length, 'no duplicates')
  for (const g of gaps) for (let s = g.fromSeq; s < g.fromSeq + g.count; s++) assert.ok(!seen.has(s), `gap seq ${s} also delivered`)
  for (let i = 1; i < delivered.length; i++) assert.ok(delivered[i] > delivered[i - 1])
})

test('realtime profile: live callback stays close behind production', () => {
  const { produced, live, delivered } = simulate({ seconds: 5, profile: PROFILE.REALTIME })
  assert.equal(delivered.length, produced)
  assert.ok(live.length === produced)
})

test('ring and scheduler basics', () => {
  const ring = new SampleRing(4)
  for (let i = 0; i < 6; i++) ring.push({ v: new Int16Array(6), tMs: i })
  assert.equal(ring.tail, 2)
  assert.equal(ring.lost, 2)
  ring.acknowledge(6)
  ring.push({ v: new Int16Array(6), tMs: 6 })
  assert.equal(ring.lost, 2, 'overwriting acknowledged data is not a loss')
  const tx = new TxScheduler()
  tx.reset(6)
  assert.equal(tx.addResend(1, 2, ring), false, 'below tail')
  assert.equal(tx.addResend(4, 1, ring), true)
  const p = tx.plan(ring, 19, 1, false)
  assert.equal(p.flags & 1, 1)
  assert.deepEqual([p.seq, p.n], [4, 1])
  tx.commit(p)
  assert.equal(tx.plan(ring, 19, 1, false).seq, 6, 'then live data from txSeq')
})

test('one RESEND per hole while it is being served (no request storm)', () => {
  const dev = new MockDevice({})
  let t = 0, resends = 0
  const delivered = []
  const flagsSeen = []
  const rx = new Reassembler({
    now: () => t,
    send: (b) => { if (b[0] === 0x04) resends++; dev.command(b) },
    onOrdered: (s) => delivered.push(s.seq),
    onLive: (s) => flagsSeen.push(s.flags),
  })
  dev.connect(); rx.beginStream(3); dev.command(encodeStart(3, PROFILE.EFFICIENT))
  let produced = 0, acc = 0
  for (; t < 30000; t += 10) {
    if (t < 20000) { acc += 10; while (acc >= 1000 / 104) { acc -= 1000 / 104; dev.produce([produced & 0x7fff, 0, 0, 0, 0, 0], t); produced++ } }
    else if (t === 20000) dev.command(encodeStop())
    for (const p of dev.poll(6)) {
      if (p.kind === 'data' && t >= 2000 && t < 7000 && !(p.bytes[1] & 1)) continue   // 5 s of live packets lost
      p.kind === 'data' ? rx.handleData(p.bytes, t) : rx.handleStatus(p.bytes, t)
    }
    rx.tick(t)
  }
  assert.equal(delivered.length, produced)
  assertExactlyOnceInOrder(delivered)
  assert.ok(resends <= 2, `RESEND commands: ${resends}`)
  assert.ok(flagsSeen.every((f) => Number.isInteger(f)), 'live samples carry the packet flags (BACKLOG filtering)')
})

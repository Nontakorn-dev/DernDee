import test from 'node:test'
import assert from 'node:assert/strict'
import { crc16 } from '../shared/gamification/sensor/crc16.js'
import * as P from '../shared/gamification/sensor/protocol.js'

// Golden vectors — identical copies live in Hardware/xiao_mg24_imu/host_tests/test_protocol.cpp
const GOLDEN = {
  data: 'd1020302e803000040e201000100feff0300fcff0500faffff7f0080000064009cff00104b39',
  status: '51010301efbe0301d0070000e803000005000000480f4e0123019642',
  start: '010301',
  ack: '0303dc050000',
  resend: '0403e80300002600',
  resume: '0503d2040000',
}

test('CRC-16/CCITT-FALSE check value', () => {
  assert.equal(crc16(new TextEncoder().encode('123456789')), 0x29b1)
})

test('DATA packet encodes to the golden bytes and decodes back', () => {
  const samples = [1, -2, 3, -4, 5, -6, 32767, -32768, 0, 100, -100, 4096]
  const bytes = P.encodeDataPacket({ flags: P.DATA_FLAG.EPOCH_START, epoch: 3, seq: 1000, tMs: 123456, samples })
  assert.equal(P.toHex(bytes), GOLDEN.data)
  assert.equal(bytes.length, P.packetBytes(2))
  const d = P.decodeDataPacket(P.fromHex(GOLDEN.data))
  assert.equal(d.ok, true)
  assert.deepEqual({ flags: d.flags, epoch: d.epoch, n: d.n, seq: d.seq, tMs: d.tMs }, { flags: 2, epoch: 3, n: 2, seq: 1000, tMs: 123456 })
  assert.deepEqual(Array.from(d.samples), samples)
})

test('DATA decoder rejects corrupt, short and mis-sized packets', () => {
  const b = P.fromHex(GOLDEN.data)
  const bad = b.slice(); bad[14] ^= 0x40
  assert.equal(P.decodeDataPacket(bad).error, 'crc')
  assert.equal(P.decodeDataPacket(b.slice(0, 20)).ok, false)
  const wrongN = b.slice(); wrongN[3] = 3
  assert.equal(P.decodeDataPacket(wrongN).error, 'length')
  const wrongType = b.slice(); wrongType[0] = 0x51
  assert.equal(P.decodeDataPacket(wrongType).error, 'type')
})

test('STATUS golden vector round-trips', () => {
  const st = { state: 1, epoch: 3, flags: 1, bootId: 0xbeef, odr: 3, profile: 1, headSeq: 2000, tailSeq: 1000, lostSamples: 5, batteryMv: 3912, batteryPct: 78, role: 1, fullScale: 0x23, fw: 1 }
  assert.equal(P.toHex(P.encodeStatus(st)), GOLDEN.status)
  const d = P.decodeStatus(P.fromHex(GOLDEN.status))
  assert.equal(d.ok, true)
  for (const k of Object.keys(st)) assert.equal(d[k], st[k], k)
})

test('CTRL commands match the golden bytes and parse back', () => {
  assert.equal(P.toHex(P.encodeStart(3, 1)), GOLDEN.start)
  assert.equal(P.toHex(P.encodeAck(3, 1500)), GOLDEN.ack)
  assert.equal(P.toHex(P.encodeResend(3, 1000, 38)), GOLDEN.resend)
  assert.equal(P.toHex(P.encodeResume(3, 1234)), GOLDEN.resume)
  assert.deepEqual(P.decodeCommand(P.fromHex(GOLDEN.resend)), { ok: true, op: P.OP.RESEND, epoch: 3, seq: 1000, count: 38 })
  assert.equal(P.decodeCommand(Uint8Array.from([0x01, 9, 0])).ok, false)
  assert.equal(P.decodeCommand(Uint8Array.from([0x03, 1])).ok, false)
  assert.equal(P.decodeCommand(Uint8Array.from([0x7f])).ok, false)
})

test('samples per packet follow the MTU', () => {
  assert.equal(P.maxSamplesForMtu(247), 19)
  assert.equal(P.packetBytes(19), 242)
  assert.ok(P.packetBytes(P.maxSamplesForMtu(185)) <= 185 - 3)
  assert.equal(P.maxSamplesForMtu(23), 0)
  for (let mtu = 29; mtu <= 517; mtu++) assert.ok(P.packetBytes(P.maxSamplesForMtu(mtu)) <= mtu - 3)
})

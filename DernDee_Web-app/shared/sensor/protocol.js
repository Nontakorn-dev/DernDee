// StepD sensor protocol v1 — byte layout shared with the XIAO MG24 firmware
// (Hardware/xiao_mg24_imu/src/stepd_protocol.h) and StepD Box Rust core (`stepd-imu`).
// Canonical description: docs/stepd-sensor-protocol.md.
// Everything is little-endian. Pure functions only: no Web Bluetooth, no timers.
import { crc16 } from './crc16.js';
import { rustDecodeData, rustDecodeStatus } from './rustCore.js';

export const SERVICE_UUID = '5d3a0001-7b1e-4c2f-9a53-8e6f2b9c41d0';
export const DATA_UUID = '5d3a0002-7b1e-4c2f-9a53-8e6f2b9c41d0';
export const CTRL_UUID = '5d3a0003-7b1e-4c2f-9a53-8e6f2b9c41d0';
export const STATUS_UUID = '5d3a0004-7b1e-4c2f-9a53-8e6f2b9c41d0';

export const PROTOCOL_VERSION = 1;
export const TYPE_DATA = 0xd1;
export const TYPE_STATUS = 0x51;
export const HEADER_BYTES = 12;
export const SAMPLE_BYTES = 12;
export const CRC_BYTES = 2;
export const MAX_SAMPLES = 19;
export const STATUS_BYTES = 28;

export const DATA_FLAG = { RETX: 0x01, EPOCH_START: 0x02, SENSOR_OVERRUN: 0x04, BACKLOG: 0x08 };
export const STATUS_FLAG = { IMU_OK: 0x01, LOW_BATT: 0x02, SENSOR_OVERRUN: 0x04, RING_OVERFLOW: 0x08, BAD_CMD: 0x10, MTU_TOO_SMALL: 0x20 };
export const STATE = { IDLE: 0, STREAMING: 1, STOPPED_WITH_DATA: 2, IMU_ERROR: 3 };
export const OP = { START: 0x01, STOP: 0x02, ACK: 0x03, RESEND: 0x04, RESUME: 0x05, GET_STATUS: 0x06, SET_ROLE: 0x07, IDENTIFY: 0x08, PARK: 0x09 };
export const ODR = { 1: 26, 2: 52, 3: 104, 4: 208 };
export const PROFILE = { EFFICIENT: 0, REALTIME: 1 };
export const ROLE = { NONE: 0, TRUNK: 1, THIGH_L: 2, THIGH_R: 3, SHANK_L: 4, SHANK_R: 5, FOOT_L: 6, FOOT_R: 7 };
export const ROLE_NAMES = ['none', 'trunk', 'thighL', 'thighR', 'shankL', 'shankR', 'footL', 'footR'];

// ±8 g → 0.244 mg/LSB, ±2000 dps → 70 mdps/LSB (LSM6DS3TR-C datasheet table 3)
export const ACCEL_G_PER_LSB = 0.000244;
export const GYRO_DPS_PER_LSB = 0.07;

export const odrHz = (code) => ODR[code] || 104;
export const packetBytes = (n) => HEADER_BYTES + SAMPLE_BYTES * n + CRC_BYTES;
// samples per notification for an ATT MTU (payload = MTU − 3)
export const maxSamplesForMtu = (mtu) => Math.max(0, Math.min(MAX_SAMPLES, Math.floor((mtu - 17) / SAMPLE_BYTES)));

const u8 = (view) => (view instanceof Uint8Array ? view : view instanceof DataView ? new Uint8Array(view.buffer, view.byteOffset, view.byteLength) : new Uint8Array(view));

function mapRustError(reason = '') {
  const s = String(reason).toLowerCase();
  if (s.includes('crc')) return 'crc';
  if (s.includes('short')) return 'short';
  if (s.includes('type')) return 'type';
  return 'length';
}

// samples: Int16Array (or array) of n × 6 values ax ay az gx gy gz
export function encodeDataPacket({ flags = 0, epoch = 0, seq = 0, tMs = 0, samples }) {
  const n = Math.floor(samples.length / 6);
  if (n < 1 || n > MAX_SAMPLES) throw new RangeError('n must be 1..19');
  const out = new Uint8Array(packetBytes(n));
  const dv = new DataView(out.buffer);
  out[0] = TYPE_DATA; out[1] = flags & 0xff; out[2] = epoch & 0xff; out[3] = n;
  dv.setUint32(4, seq >>> 0, true);
  dv.setUint32(8, tMs >>> 0, true);
  for (let i = 0; i < n * 6; i++) dv.setInt16(HEADER_BYTES + i * 2, samples[i], true);
  const end = HEADER_BYTES + n * SAMPLE_BYTES;
  dv.setUint16(end, crc16(out, 0, end), true);
  return out;
}

// → { ok:true, flags, epoch, n, seq, tMs, samples:Int16Array } or { ok:false, error }
export function decodeDataPacket(input) {
  const b = u8(input);
  const r = rustDecodeData(b);
  if (r) {
    if (!r.ok) return { ok: false, error: mapRustError(r.reason) };
    return {
      ok: true,
      flags: r.flags,
      epoch: r.epoch,
      n: r.n,
      seq: r.seq,
      tMs: r.tMs,
      samples: Int16Array.from(r.samples),
    };
  }
  if (b.length < packetBytes(1)) return { ok: false, error: 'short' };
  if (b[0] !== TYPE_DATA) return { ok: false, error: 'type' };
  const n = b[3];
  if (n < 1 || n > MAX_SAMPLES || b.length !== packetBytes(n)) return { ok: false, error: 'length' };
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const end = HEADER_BYTES + n * SAMPLE_BYTES;
  if (dv.getUint16(end, true) !== crc16(b, 0, end)) return { ok: false, error: 'crc' };
  const samples = new Int16Array(n * 6);
  for (let i = 0; i < n * 6; i++) samples[i] = dv.getInt16(HEADER_BYTES + i * 2, true);
  return { ok: true, flags: b[1], epoch: b[2], n, seq: dv.getUint32(4, true), tMs: dv.getUint32(8, true), samples };
}

export function encodeStatus(s) {
  const out = new Uint8Array(STATUS_BYTES);
  const dv = new DataView(out.buffer);
  out[0] = TYPE_STATUS; out[1] = s.state & 0xff; out[2] = s.epoch & 0xff; out[3] = s.flags & 0xff;
  dv.setUint16(4, s.bootId & 0xffff, true);
  out[6] = s.odr & 0xff; out[7] = s.profile & 0xff;
  dv.setUint32(8, s.headSeq >>> 0, true);
  dv.setUint32(12, s.tailSeq >>> 0, true);
  dv.setUint32(16, s.lostSamples >>> 0, true);
  dv.setUint16(20, s.batteryMv & 0xffff, true);
  out[22] = s.batteryPct & 0xff; out[23] = s.role & 0xff; out[24] = s.fullScale & 0xff; out[25] = s.fw & 0xff;
  dv.setUint16(26, crc16(out, 0, 26), true);
  return out;
}

export function decodeStatus(input) {
  const b = u8(input);
  const r = rustDecodeStatus(b);
  if (r) {
    if (!r.ok) return { ok: false, error: mapRustError(r.reason) };
    return {
      ok: true,
      state: r.state,
      epoch: r.epoch,
      flags: r.flags,
      bootId: r.bootId,
      odr: r.odr,
      profile: r.profile,
      headSeq: r.headSeq,
      tailSeq: r.tailSeq,
      lostSamples: r.lostSamples,
      batteryMv: r.batteryMv,
      batteryPct: r.batteryPct,
      role: r.role,
      fullScale: r.fs,
      fw: r.fw,
    };
  }
  if (b.length !== STATUS_BYTES) return { ok: false, error: 'length' };
  if (b[0] !== TYPE_STATUS) return { ok: false, error: 'type' };
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (dv.getUint16(26, true) !== crc16(b, 0, 26)) return { ok: false, error: 'crc' };
  return {
    ok: true, state: b[1], epoch: b[2], flags: b[3], bootId: dv.getUint16(4, true), odr: b[6], profile: b[7],
    headSeq: dv.getUint32(8, true), tailSeq: dv.getUint32(12, true), lostSamples: dv.getUint32(16, true),
    batteryMv: dv.getUint16(20, true), batteryPct: b[22], role: b[23], fullScale: b[24], fw: b[25],
  };
}

const cmd = (op, bytes = []) => Uint8Array.from([op, ...bytes]);
const le32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
const le16 = (v) => [v & 0xff, (v >>> 8) & 0xff];
export const encodeStart = (odr = 3, profile = PROFILE.EFFICIENT) => cmd(OP.START, [odr, profile]);
export const encodeStop = () => cmd(OP.STOP);
export const encodeAck = (epoch, ackSeq) => cmd(OP.ACK, [epoch & 0xff, ...le32(ackSeq >>> 0)]);
export const encodeResend = (epoch, from, count) => cmd(OP.RESEND, [epoch & 0xff, ...le32(from >>> 0), ...le16(Math.min(0xffff, count))]);
export const encodeResume = (epoch, nextSeq) => cmd(OP.RESUME, [epoch & 0xff, ...le32(nextSeq >>> 0)]);
export const encodeGetStatus = () => cmd(OP.GET_STATUS);
export const encodeSetRole = (role) => cmd(OP.SET_ROLE, [role & 0xff]);
export const encodeIdentify = (seconds = 3) => cmd(OP.IDENTIFY, [seconds & 0xff]);
export const encodePark = () => cmd(OP.PARK);

const CMD_LEN = { [OP.START]: 3, [OP.STOP]: 1, [OP.ACK]: 6, [OP.RESEND]: 8, [OP.RESUME]: 6, [OP.GET_STATUS]: 1, [OP.SET_ROLE]: 2, [OP.IDENTIFY]: 2, [OP.PARK]: 1 };
// → { ok, op, ... } — mirrors parseCommand() in the firmware
export function decodeCommand(input) {
  const b = u8(input);
  if (!b.length || CMD_LEN[b[0]] == null || b.length !== CMD_LEN[b[0]]) return { ok: false, op: b[0] ?? 0 };
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  switch (b[0]) {
    case OP.START: return { ok: b[1] >= 1 && b[1] <= 4 && b[2] <= 1, op: OP.START, odr: b[1], profile: b[2] };
    case OP.ACK: return { ok: true, op: OP.ACK, epoch: b[1], seq: dv.getUint32(2, true) };
    case OP.RESEND: return { ok: true, op: OP.RESEND, epoch: b[1], seq: dv.getUint32(2, true), count: dv.getUint16(6, true) };
    case OP.RESUME: return { ok: true, op: OP.RESUME, epoch: b[1], seq: dv.getUint32(2, true) };
    case OP.SET_ROLE: return { ok: b[1] <= 7, op: OP.SET_ROLE, role: b[1] };
    case OP.IDENTIFY: return { ok: true, op: OP.IDENTIFY, seconds: b[1] };
    default: return { ok: true, op: b[0] };
  }
}

// raw int16 sample (6 values starting at off) → physical units
export function toPhysical(s, off = 0) {
  return {
    ax: s[off] * ACCEL_G_PER_LSB, ay: s[off + 1] * ACCEL_G_PER_LSB, az: s[off + 2] * ACCEL_G_PER_LSB,
    gx: s[off + 3] * GYRO_DPS_PER_LSB, gy: s[off + 4] * GYRO_DPS_PER_LSB, gz: s[off + 5] * GYRO_DPS_PER_LSB,
  };
}

export const toHex = (bytes) => Array.from(u8(bytes), (x) => x.toString(16).padStart(2, '0')).join('');
export const fromHex = (hex) => Uint8Array.from(hex.match(/../g) || [], (x) => parseInt(x, 16));

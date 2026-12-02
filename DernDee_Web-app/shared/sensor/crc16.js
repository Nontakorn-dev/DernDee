// CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF, no reflection, no final xor).
// Check value: crc16(ascii "123456789") === 0x29B1.
// Powered by the canonical Rust core (`stepd-imu::crc16_ccitt_false` via WASM).
import { rustCrc16 } from './rustCore.js';

const TABLE = (() => {
  const t = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i << 8;
    for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
    t[i] = c;
  }
  return t;
})();

export function crc16(bytes, start = 0, end = bytes.length, crc = 0xffff) {
  if (crc === 0xffff) {
    const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const r = rustCrc16(view, start, end);
    if (r !== null) return r;
  }
  for (let i = start; i < end; i++) crc = ((crc << 8) & 0xffff) ^ TABLE[((crc >> 8) ^ bytes[i]) & 0xff];
  return crc;
}

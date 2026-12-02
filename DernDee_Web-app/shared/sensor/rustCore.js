// Shared Rust WASM Core Bridge for DernDee_Web-app (Browser, iPad/iOS, Android, Node.js).
// Runs the exact same Rust crates (`stepd-core` + `stepd-imu`) as StepD Box.
import { STEPD_WASM_BASE64 } from './wasm/stepdWasmBytes.js';

const textDecoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;

function decodeBase64(b64) {
  if (typeof globalThis.Buffer !== 'undefined') {
    const buf = globalThis.Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const bin = globalThis.atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function decodeUtf8(bytes) {
  if (textDecoder) return textDecoder.decode(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

let wasmExports = null;
let initPromise = null;
let initError = null;

function initSyncIfAllowed() {
  // Node.js allows synchronous WebAssembly.Module compilation of any size.
  const isNode = typeof globalThis.process !== 'undefined' && Boolean(globalThis.process.versions?.node);
  if (!isNode) return false;
  try {
    const bytes = decodeBase64(STEPD_WASM_BASE64);
    const mod = new WebAssembly.Module(bytes);
    const inst = new WebAssembly.Instance(mod, {});
    wasmExports = inst.exports;
    return true;
  } catch (err) {
    initError = err;
    return false;
  }
}

export function ensureRustCore() {
  if (wasmExports) return Promise.resolve(wasmExports);
  if (!initPromise) {
    initPromise = (async () => {
      try {
        const bytes = decodeBase64(STEPD_WASM_BASE64);
        const { instance } = await WebAssembly.instantiate(bytes, {});
        wasmExports = instance.exports;
        return wasmExports;
      } catch (err) {
        initError = err;
        return null;
      }
    })();
  }
  return initPromise;
}

// Eagerly instantiate: synchronous in Node.js (zero latency), ~2 ms async in browsers.
if (!initSyncIfAllowed() && typeof WebAssembly !== 'undefined') {
  ensureRustCore();
}

export function isRustCoreReady() {
  return wasmExports !== null;
}

export function rustCoreStatus() {
  return {
    engine: wasmExports ? 'rust-wasm' : 'js-fallback',
    ready: wasmExports !== null,
    error: initError ? String(initError) : null,
  };
}

export function getWasmExports() {
  return wasmExports;
}

function writeInput(bytes, start = 0, end = bytes.length) {
  const len = Math.max(0, end - start);
  const ptr = wasmExports.stepd_input_ptr(len);
  const view = new Uint8Array(wasmExports.memory.buffer, ptr, len);
  if (start === 0 && end === bytes.length) {
    view.set(bytes);
  } else {
    view.set(bytes.subarray(start, end));
  }
  return len;
}

export function readResultJson(len) {
  if (!wasmExports || !len) return null;
  const ptr = wasmExports.stepd_result_ptr();
  const slice = new Uint8Array(wasmExports.memory.buffer, ptr, len);
  return JSON.parse(decodeUtf8(slice));
}

export function rustCrc16(bytes, start = 0, end = bytes.length) {
  if (!wasmExports) return null;
  const len = writeInput(bytes, start, end);
  return wasmExports.stepd_crc16(len) & 0xffff;
}

export function rustDecodeData(bytes) {
  if (!wasmExports) return null;
  const len = writeInput(bytes, 0, bytes.length);
  const outLen = wasmExports.stepd_decode_data(len);
  return readResultJson(outLen);
}

export function rustDecodeStatus(bytes) {
  if (!wasmExports) return null;
  const len = writeInput(bytes, 0, bytes.length);
  const outLen = wasmExports.stepd_decode_status(len);
  return readResultJson(outLen);
}

export function rustRxCallWithBytes(fnName, handle, bytes, nowMs) {
  const len = writeInput(bytes, 0, bytes.length);
  const outLen = wasmExports[fnName](handle, len, nowMs);
  return readResultJson(outLen);
}

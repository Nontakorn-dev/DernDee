#!/usr/bin/env bash
set -euo pipefail

# Builds the canonical Rust core (stepd-core + stepd-imu + stepd-wasm) to WebAssembly
# and emits a self-contained ES module consumed by DernDee_Web-app (Browser, iPad, Android, Node).

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"
RUST_DIR="${ROOT_DIR}/stepd-rust-core"
OUT_DIR="${ROOT_DIR}/DernDee_Web-app/shared/sensor/wasm"

CARGO_BIN="${CARGO:-cargo}"
if ! command -v "${CARGO_BIN}" >/dev/null 2>&1 && [ -x "${HOME}/.cargo/bin/cargo" ]; then
  CARGO_BIN="${HOME}/.cargo/bin/cargo"
fi

echo "==> Building stepd-wasm (wasm32-unknown-unknown --release)..."
"${CARGO_BIN}" build --release --target wasm32-unknown-unknown --manifest-path "${RUST_DIR}/Cargo.toml" -p stepd-wasm "$@"

WASM_PATH="${RUST_DIR}/target/wasm32-unknown-unknown/release/stepd_wasm.wasm"
mkdir -p "${OUT_DIR}"

node -e '
const fs = require("fs");
const bytes = fs.readFileSync(process.argv[1]);
const b64 = bytes.toString("base64");
const out = [
  "// Auto-generated from stepd-rust-core/crates/stepd-wasm (do not edit by hand).",
  "// Rebuild via: bash stepd-rust-core/scripts/build-wasm.sh",
  `export const STEPD_WASM_BYTE_LENGTH = ${bytes.length};`,
  `export const STEPD_WASM_BASE64 = "${b64}";`,
  "",
].join("\n");
fs.writeFileSync(process.argv[2], out);
console.log(`==> Emitted ${process.argv[2]} (${bytes.length} bytes WASM)`);
' "${WASM_PATH}" "${OUT_DIR}/stepdWasmBytes.js"

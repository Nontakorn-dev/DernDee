#!/usr/bin/env bash
set -euo pipefail

# Runs StepD Box locally on macOS (Hybrid mode: real CoreBluetooth BLE + built-in IMU simulator).

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STEPD_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"

if [ ! -d "${STEPD_DIR}/assets/avatar" ]; then
  bash "${SCRIPT_DIR}/bundle-assets.sh"
fi

if [ ! -f "${STEPD_DIR}/frontend/dist/index.html" ]; then
  npm run build --prefix "${STEPD_DIR}/frontend"
fi

BIN="${STEPD_DIR}/target/release/stepd-box"
if [ ! -x "${BIN}" ]; then
  BIN="${STEPD_DIR}/target/debug/stepd-box"
fi

exec "${BIN}" \
  --host 127.0.0.1 \
  --port "${STEPD_PORT:-8080}" \
  --data-dir "${STEPD_DIR}/data" \
  --assets-dir "${STEPD_DIR}/assets" \
  --frontend-dir "${STEPD_DIR}/frontend/dist" \
  --models-dir "${STEPD_DIR}/models" \
  --transport "${STEPD_TRANSPORT:-hybrid}"

#!/usr/bin/env bash
set -euo pipefail

# Deploys a verified ARM64 release tarball to a Raspberry Pi 5 / Orange Pi over SSH.
# Usage: bash deploy/scripts/deploy-pi.sh --target pi@stepd-box.local [--dry-run]

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STEPD_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"
VERSION="${STEPD_VERSION:-1.0.0}"
TARBALL="${STEPD_DIR}/dist/stepd-box-v${VERSION}-linux-aarch64.tar.gz"
TARGET=""
DRY_RUN=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --target) TARGET="$2"; shift 2 ;;
    --tarball) TARBALL="$2"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    *) echo "Unknown arg: $1" >&2; exit 1 ;;
  esac
done

if [ -z "${TARGET}" ]; then
  echo "Usage: $0 --target user@hostname [--tarball path.tar.gz] [--dry-run]" >&2
  exit 1
fi

if [ ! -f "${TARBALL}" ] || [ ! -f "${TARBALL}.sha256" ]; then
  echo "ERROR: Missing tarball or checksum (${TARBALL}). Run build-arm64.sh first." >&2
  exit 1
fi

BASENAME="$(basename "${TARBALL}")"
DIRNAME="${BASENAME%.tar.gz}"

echo "==> Target:  ${TARGET}"
echo "==> Archive: ${TARBALL}"

if [ "${DRY_RUN}" -eq 1 ]; then
  echo "[DRY RUN] Would copy ${BASENAME} + .sha256 to ${TARGET}:/tmp/ and run sudo install-pi.sh"
  exit 0
fi

scp "${TARBALL}" "${TARBALL}.sha256" "${TARGET}:/tmp/"
ssh -t "${TARGET}" "set -euo pipefail
  cd /tmp
  sha256sum -c '${BASENAME}.sha256'
  rm -rf '/tmp/${DIRNAME}'
  tar -xzf '${BASENAME}'
  sudo bash '/tmp/${DIRNAME}/scripts/install-pi.sh'
"

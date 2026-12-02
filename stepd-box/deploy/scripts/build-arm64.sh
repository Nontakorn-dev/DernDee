#!/usr/bin/env bash
set -euo pipefail

# Reproducible ARM64 build & release tarball exporter for Raspberry Pi 5 / Orange Pi.
# Requires Docker with buildx (available on macOS Apple Silicon & Linux hosts).

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STEPD_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"
VERSION="${STEPD_VERSION:-1.0.0}"
OUT_DIR="${STEPD_DIR}/dist"
STAGE_DIR="${OUT_DIR}/stepd-box-v${VERSION}-linux-aarch64"
TARBALL="${OUT_DIR}/stepd-box-v${VERSION}-linux-aarch64.tar.gz"

echo "==> [1/4] Bundling optimized local offline media assets..."
bash "${SCRIPT_DIR}/bundle-assets.sh"

echo "==> [2/4] Cross-building ARM64 Rust daemon + TypeScript frontend in Docker..."
rm -rf "${STAGE_DIR}"
mkdir -p "${STAGE_DIR}"

docker buildx build \
  --platform linux/arm64 \
  --file "${STEPD_DIR}/deploy/Dockerfile.arm64" \
  --output "type=local,dest=${STAGE_DIR}" \
  "${STEPD_DIR}"

echo "==> [3/4] Assembling standalone release bundle..."
mkdir -p "${STAGE_DIR}/assets" "${STAGE_DIR}/systemd" "${STAGE_DIR}/scripts" "${STAGE_DIR}/docs"
cp -R "${STEPD_DIR}/assets/." "${STAGE_DIR}/assets/"
cp -R "${STEPD_DIR}/deploy/systemd/." "${STAGE_DIR}/systemd/"
cp -f "${SCRIPT_DIR}/start-kiosk.sh" "${STAGE_DIR}/scripts/"
cp -f "${SCRIPT_DIR}/install-pi.sh" "${STAGE_DIR}/scripts/"
cp -R "${STEPD_DIR}/docs/." "${STAGE_DIR}/docs/" 2>/dev/null || true
chmod +x "${STAGE_DIR}/bin/stepd-box" "${STAGE_DIR}/scripts/"*.sh

echo "==> [4/4] Verifying ARM64 ELF binary & generating checksummed archive..."
file "${STAGE_DIR}/bin/stepd-box"
if ! file "${STAGE_DIR}/bin/stepd-box" | grep -qi "ARM aarch64"; then
  echo "ERROR: Built binary is not ARM aarch64!" >&2
  exit 1
fi

tar -C "${OUT_DIR}" -czf "${TARBALL}" "stepd-box-v${VERSION}-linux-aarch64"
if command -v shasum >/dev/null 2>&1; then
  shasum -a 256 "${TARBALL}" > "${TARBALL}.sha256"
else
  sha256sum "${TARBALL}" > "${TARBALL}.sha256"
fi

echo "==> Release archive ready:"
ls -lh "${TARBALL}" "${TARBALL}.sha256"
cat "${TARBALL}.sha256"

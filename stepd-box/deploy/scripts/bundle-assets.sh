#!/usr/bin/env bash
set -euo pipefail

# Bundles only the required, optimized offline media assets from refactor/stepd-clean
# into stepd-box/assets/ (82 pre-recorded Thai voice MP3s + 23 .webm Avatar clips +
# Free Walk scene + brand logo — ~39MB total, zero cloud CDN dependencies).

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STEPD_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"
REPO_ROOT="$(cd "${STEPD_DIR}/.." && pwd)"
SRC_PUBLIC="${REPO_ROOT}/DernDee_Web-app/public"
DEST="${STEPD_DIR}/assets"

echo "==> Bundling local offline assets from ${SRC_PUBLIC} -> ${DEST}"
rm -rf "${DEST}"
mkdir -p "${DEST}/avatar" "${DEST}/voice" "${DEST}/walk" "${DEST}/brand"

# 1. Free Walk Avatar coaching clips (.webm only — ~28MB vs ~90MB with redundant mp4/ios.mp4/v2)
if [ -d "${SRC_PUBLIC}/Avatar/video" ]; then
  find "${SRC_PUBLIC}/Avatar/video" -maxdepth 1 -name '*.webm' -exec cp -f {} "${DEST}/avatar/" \;
fi

# 2. StepD Muscle Games pre-recorded Thai voice clips (82 MP3s + manifest.json, ~4.2MB)
if [ -d "${SRC_PUBLIC}/gamification/assets/voice" ]; then
  cp -f "${SRC_PUBLIC}/gamification/assets/voice/"*.mp3 "${DEST}/voice/"
  if [ -f "${SRC_PUBLIC}/gamification/assets/voice/manifest.json" ]; then
    cp -f "${SRC_PUBLIC}/gamification/assets/voice/manifest.json" "${DEST}/voice/"
  fi
fi

# 3. Free Walk garden background & sprites
for f in BG1.jpg BG2.jpg walker-up.png walker-down.png; do
  if [ -f "${SRC_PUBLIC}/images/walk/${f}" ]; then
    cp -f "${SRC_PUBLIC}/images/walk/${f}" "${DEST}/walk/"
  fi
done

# 4. Brand logos & sensor placement guide
if [ -f "${SRC_PUBLIC}/gamification/assets/stepd-logo.png" ]; then
  cp -f "${SRC_PUBLIC}/gamification/assets/stepd-logo.png" "${DEST}/brand/stepd-logo.png"
fi
if [ -f "${SRC_PUBLIC}/StepDee_logo.png" ]; then
  cp -f "${SRC_PUBLIC}/StepDee_logo.png" "${DEST}/brand/StepDee_logo.png"
fi
if [ -f "${SRC_PUBLIC}/Position_Sensor/Free_Walk.png" ]; then
  cp -f "${SRC_PUBLIC}/Position_Sensor/Free_Walk.png" "${DEST}/brand/Free_Walk.png"
fi

du -sh "${DEST}"
echo "==> Offline asset bundle complete."

#!/usr/bin/env bash
set -euo pipefail

URL="${STEPD_URL:-http://127.0.0.1:8080}"
HEALTH_URL="${URL}/api/health"

# 1. Wait up to 30s for local Rust daemon to come up healthy
for i in $(seq 1 60); do
  if curl -fsS "${HEALTH_URL}" >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done

# 2. Pick installed Chromium binary (Raspberry Pi OS vs Armbian/Ubuntu)
CHROMIUM_BIN=""
for candidate in chromium chromium-browser google-chrome; do
  if command -v "${candidate}" >/dev/null 2>&1; then
    CHROMIUM_BIN="$(command -v "${candidate}")"
    break
  fi
done

if [ -z "${CHROMIUM_BIN}" ]; then
  echo "ERROR: Chromium binary not found." >&2
  exit 1
fi

CHROMIUM_FLAGS=(
  --kiosk
  --noerrdialogs
  --disable-infobars
  --disable-session-crashed-bubble
  --disable-restore-session-state
  --no-first-run
  --autoplay-policy=no-user-gesture-required
  --check-for-update-interval=31536000
  --overscroll-history-navigation=0
  --disable-pinch
  --disable-features=TranslateUI,MediaRouter
  --enable-gpu-rasterization
  --ignore-gpu-blocklist
  --user-data-dir=/var/lib/stepd-box/chromium-profile
  "${URL}"
)

# 3. Prefer Wayland single-window kiosk compositor (`cage`) on Raspberry Pi 5 / modern ARM64,
#    falling back gracefully to minimal X11 (`xinit`) on legacy Orange Pi images.
if command -v cage >/dev/null 2>&1; then
  exec cage -s -- "${CHROMIUM_BIN}" --ozone-platform=wayland "${CHROMIUM_FLAGS[@]}"
elif command -v xinit >/dev/null 2>&1; then
  exec xinit "${CHROMIUM_BIN}" "${CHROMIUM_FLAGS[@]}" -- :0 -nocursor -s 0 -dpms
else
  echo "ERROR: Neither cage (Wayland) nor xinit (X11) is installed." >&2
  exit 1
fi

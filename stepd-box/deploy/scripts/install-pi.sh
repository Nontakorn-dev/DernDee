#!/usr/bin/env bash
set -euo pipefail

# Idempotent on-device installer for Raspberry Pi 5 (Raspberry Pi OS Lite 64-bit)
# and Orange Pi (Armbian / Debian 12 ARM64).
# Run as root (sudo bash scripts/install-pi.sh) inside the unpacked release bundle.

if [ "$(id -u)" -ne 0 ]; then
  echo "Please run as root: sudo bash $0" >&2
  exit 1
fi

BUNDLE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
INSTALL_DIR="/opt/stepd-box"
DATA_DIR="/var/lib/stepd-box"

echo "==> [1/6] Installing minimal OS packages (BlueZ, Chromium, Wayland cage, Thai fonts, Audio)..."
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y --no-install-recommends \
  bluez \
  libdbus-1-3 \
  curl \
  ca-certificates \
  libcap2-bin \
  alsa-utils \
  fonts-noto-core \
  fonts-noto-ui-core \
  fonts-thai-tlwg \
  cage \
  chromium || apt-get install -y --no-install-recommends chromium-browser

echo "==> [2/6] Creating dedicated 'stepd' service user & hardware groups..."
if ! id -u stepd >/dev/null 2>&1; then
  useradd --system --create-home --home-dir "${DATA_DIR}" --shell /usr/sbin/nologin stepd
fi
for grp in bluetooth audio video input render tty dialout; do
  if getent group "${grp}" >/dev/null 2>&1; then
    usermod -aG "${grp}" stepd
  fi
done

echo "==> [3/6] Installing StepD Box files to ${INSTALL_DIR}..."
mkdir -p "${INSTALL_DIR}" "${DATA_DIR}"
rm -rf "${INSTALL_DIR}/bin" "${INSTALL_DIR}/frontend" "${INSTALL_DIR}/assets" "${INSTALL_DIR}/models" "${INSTALL_DIR}/scripts"
cp -R "${BUNDLE_DIR}/bin" "${INSTALL_DIR}/bin"
cp -R "${BUNDLE_DIR}/frontend" "${INSTALL_DIR}/frontend"
cp -R "${BUNDLE_DIR}/assets" "${INSTALL_DIR}/assets"
cp -R "${BUNDLE_DIR}/models" "${INSTALL_DIR}/models"
cp -R "${BUNDLE_DIR}/scripts" "${INSTALL_DIR}/scripts"
if [ -d "${BUNDLE_DIR}/docs" ]; then
  cp -R "${BUNDLE_DIR}/docs" "${INSTALL_DIR}/docs"
fi
chmod +x "${INSTALL_DIR}/bin/stepd-box" "${INSTALL_DIR}/scripts/"*.sh
chown -R stepd:stepd "${INSTALL_DIR}" "${DATA_DIR}"

echo "==> [4/6] Granting non-root BLE capabilities to stepd-box binary..."
setcap 'cap_net_raw,cap_net_admin+eip' "${INSTALL_DIR}/bin/stepd-box"

echo "==> [5/6] Configuring BlueZ & systemd services with auto-start + watchdog..."
systemctl enable --now bluetooth.service
if command -v bluetoothctl >/dev/null 2>&1; then
  bluetoothctl power on || true
fi

cp -f "${BUNDLE_DIR}/systemd/stepd-box.service" /etc/systemd/system/stepd-box.service
cp -f "${BUNDLE_DIR}/systemd/stepd-kiosk.service" /etc/systemd/system/stepd-kiosk.service
systemctl daemon-reload
systemctl enable stepd-box.service stepd-kiosk.service

echo "==> [6/6] Starting StepD Box daemon & kiosk..."
systemctl restart stepd-box.service
sleep 2
curl -fsS http://127.0.0.1:8080/api/health && echo ""
systemctl restart stepd-kiosk.service || true

echo "==> StepD Box installation complete!"
echo "    Check logs: journalctl -u stepd-box -u stepd-kiosk -f"

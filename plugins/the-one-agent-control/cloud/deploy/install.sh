#!/usr/bin/env bash
# Agent Control V1.4 cloud installer (Ubuntu 24.04).
# Review before running. Does NOT change security groups, firewall, or Tailscale.
set -euo pipefail

if [[ ${EUID} -ne 0 ]]; then
  echo "run as root (sudo) on the CVM" >&2
  exit 1
fi

SOURCE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
APP_DIR=/opt/the-one-agent-control-cloud
DATA_DIR=/var/lib/the-one-agent-control
CONFIG_DIR=/etc/the-one-agent-control
LOG_DIR=/var/log/the-one-agent-control
SERVICE_USER=agent-control
NODE_BIN=/usr/bin/node

[[ -f "${SOURCE_DIR}/cloud/control-service.mjs" ]] || { echo "missing cloud/control-service.mjs; run from an extracted release" >&2; exit 1; }
[[ -x "${NODE_BIN}" ]] || { echo "missing /usr/bin/node; install Node 24 from an approved source" >&2; exit 1; }
"${NODE_BIN}" -e "require('node:sqlite'); const [a,b]=process.versions.node.split('.').map(Number); if(a<24) process.exit(2)" || { echo "Node 24+ with node:sqlite required" >&2; exit 1; }

if ! id "${SERVICE_USER}" >/dev/null 2>&1; then
  useradd --system --home "${DATA_DIR}" --shell /usr/sbin/nologin "${SERVICE_USER}"
fi

install -d -m 0750 -o root -g "${SERVICE_USER}" "${APP_DIR}" "${CONFIG_DIR}"
install -d -m 0700 -o "${SERVICE_USER}" -g "${SERVICE_USER}" "${DATA_DIR}" "${LOG_DIR}"
rm -rf "${APP_DIR}/cloud"
install -d -m 0755 "${APP_DIR}/cloud"
cp -a "${SOURCE_DIR}/cloud/control-service.mjs" "${APP_DIR}/cloud/control-service.mjs"
cp -a "${SOURCE_DIR}/cloud/deploy" "${APP_DIR}/cloud/deploy"
chown -R root:root "${APP_DIR}/cloud"
chmod -R go-w "${APP_DIR}/cloud"

if [[ ! -f "${CONFIG_DIR}/admin.token" ]]; then
  openssl rand -hex 32 > "${CONFIG_DIR}/admin.token"
  chmod 0600 "${CONFIG_DIR}/admin.token"
fi
chown root:"${SERVICE_USER}" "${CONFIG_DIR}/admin.token"
chmod 0640 "${CONFIG_DIR}/admin.token"

if [[ ! -f "${CONFIG_DIR}/cloud.env" ]]; then
  cp "${SOURCE_DIR}/cloud/deploy/cloud.env.example" "${CONFIG_DIR}/cloud.env"
  chmod 0640 "${CONFIG_DIR}/cloud.env"
  chown root:"${SERVICE_USER}" "${CONFIG_DIR}/cloud.env"
  echo "EDIT ${CONFIG_DIR}/cloud.env and set AC_HOST to the Tailscale IPv4 address before starting."
fi

install -m 0644 "${SOURCE_DIR}/cloud/deploy/agent-control-cloud.service" /etc/systemd/system/agent-control-cloud.service
systemctl daemon-reload
systemctl enable agent-control-cloud.service
echo "Installed. Review /etc/the-one-agent-control/cloud.env, then:"
echo "  sudo systemctl start agent-control-cloud.service"
echo "  sudo systemctl status agent-control-cloud.service"
echo "  curl http://<TAILSCALE_IP>:8788/health"
echo "No security-group, firewall, or Tailscale change was made."

#!/usr/bin/env bash
# Roll back only the DSH V0.1 sidecar units. Leaves data for inspection.
# Does NOT touch agent-control-cloud, Tailscale, Windows, or QQ login.
set -euo pipefail
[[ ${EUID:-1} -eq 0 ]] || { echo "run as root" >&2; exit 1; }
for unit in qq-gateway.service dsh-executor.service dsh-sidecar.service model-proxy.service; do
  systemctl stop "$unit" 2>/dev/null || true
  systemctl disable "$unit" 2>/dev/null || true
  rm -f "/etc/systemd/system/$unit"
done
systemctl daemon-reload
echo "SIDECAR_ROLLED_BACK"
echo "Preserved: /var/lib/dsh-sidecar /var/lib/dsh-exec /var/lib/qq-gateway /etc/dsh-sidecar /etc/dsh-exec /etc/qq-gateway /srv/dsh-smoke"
echo "Existing agent-control-cloud.service was not touched."

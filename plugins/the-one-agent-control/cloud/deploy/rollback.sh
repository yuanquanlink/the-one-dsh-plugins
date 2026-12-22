#!/usr/bin/env bash
# Roll back the cloud service to a previously installed release directory.
set -euo pipefail
[[ ${EUID} -eq 0 ]] || { echo "run as root" >&2; exit 1; }
RELEASE=${1:-}
[[ -n "${RELEASE}" && -f "${RELEASE}/cloud/control-service.mjs" ]] || { echo "usage: $0 <previous-release-dir>" >&2; exit 1; }
systemctl stop agent-control-cloud.service
cp -a "${RELEASE}/cloud/control-service.mjs" /opt/the-one-agent-control-cloud/cloud/control-service.mjs
systemctl daemon-reload
systemctl start agent-control-cloud.service
systemctl --no-pager --full status agent-control-cloud.service

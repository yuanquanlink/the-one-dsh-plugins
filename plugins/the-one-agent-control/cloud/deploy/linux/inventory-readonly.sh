#!/usr/bin/env bash
# Read-only cloud inventory for manual approval. Does not read tokens or change anything.
set -euo pipefail
echo "== system =="
uname -a
cat /etc/os-release | sed -n '1,6p'
echo "== cpu/memory =="
nproc
free -m
echo "== disk =="
df -hT / /var /srv 2>/dev/null || df -hT
echo "== load =="
uptime
echo "== node =="
command -v node || true
node --version 2>/dev/null || true
command -v npm || true
npm --version 2>/dev/null || true
echo "== containers =="
command -v docker || true
command -v podman || true
docker --version 2>/dev/null || true
echo "== services (read-only) =="
systemctl is-active agent-control-cloud.service 2>/dev/null || true
systemctl show agent-control-cloud.service -p MemoryCurrent -p TasksCurrent -p ActiveState -p SubState 2>/dev/null || true
echo "== sqlite size =="
ls -lh /var/lib/the-one-agent-control/state.sqlite* 2>/dev/null || true
echo "== tailscale =="
tailscale status 2>/dev/null | sed -n '1,12p' || true
tailscale ip -4 2>/dev/null || true
echo "== listening (local only) =="
ss -ltnp 2>/dev/null | sed -n '1,30p' || true
echo "== dsh =="
command -v dsh || true
dsh --version 2>/dev/null || true

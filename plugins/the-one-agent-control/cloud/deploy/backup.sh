#!/usr/bin/env bash
# Consistent-ish SQLite backup for Agent Control V1.4.
set -euo pipefail

DATA_DIR=${AC_DATA_DIR:-/var/lib/the-one-agent-control}
BACKUP_DIR=${AC_BACKUP_DIR:-/var/backups/the-one-agent-control}
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
DB="${DATA_DIR}/state.sqlite"
OUT="${BACKUP_DIR}/state-${STAMP}.sqlite"

[[ -f "${DB}" ]] || { echo "missing ${DB}" >&2; exit 1; }
install -d -m 0700 "${BACKUP_DIR}"
# Prefer the sqlite3 CLI online backup if available; otherwise stop the service,
# copy the database plus WAL/SHM, and restart. Never copy only a live main file.
if command -v sqlite3 >/dev/null 2>&1; then
  sqlite3 "${DB}" ".backup '${OUT}'"
else
  echo "sqlite3 CLI not found; stopping service for a filesystem-consistent copy." >&2
  systemctl stop agent-control-cloud.service
  cp -a "${DB}" "${OUT}"
  [[ -f "${DB}-wal" ]] && cp -a "${DB}-wal" "${OUT}-wal"
  [[ -f "${DB}-shm" ]] && cp -a "${DB}-shm" "${OUT}-shm"
  systemctl start agent-control-cloud.service
fi
chmod 0600 "${OUT}"
echo "backup=${OUT}"

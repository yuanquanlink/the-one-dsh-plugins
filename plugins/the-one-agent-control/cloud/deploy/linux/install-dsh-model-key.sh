#!/usr/bin/env bash
# Install an independent Linux DSH model key from a protected source file.
# Never prints the key. Root-only.
# Usage: sudo ./install-dsh-model-key.sh /path/to/new-deepseek-key
set -euo pipefail
umask 077

KEY_SOURCE="${1:-}"
ENV_DIR="${ENV_DIR:-/etc/the-one-dsh}"
ENV_GROUP="${ENV_GROUP:-}"
ENV_FILE="${ENV_FILE:-$ENV_DIR/model.env}"

[[ ${EUID:-1} -eq 0 ]] || { echo "run as root" >&2; exit 1; }
[[ -n "$KEY_SOURCE" && -f "$KEY_SOURCE" && ! -L "$KEY_SOURCE" ]] || { echo "KEY_SOURCE must be a regular non-symlink file" >&2; exit 1; }
mode="$(stat -c '%a' "$KEY_SOURCE")"
case "$mode" in
  600|400) ;;
  *) echo "KEY_SOURCE mode must be 0600 or 0400 (got $mode)" >&2; exit 1 ;;
esac
key="$(cat "$KEY_SOURCE")"
[[ "$key" =~ ^[A-Za-z0-9._~+/=-]{24,}$ ]] || { echo "KEY_SOURCE does not look like a model key" >&2; exit 1; }
if [[ -n "$ENV_GROUP" ]]; then
  install -d -m 0750 -o root -g "$ENV_GROUP" "$ENV_DIR"
else
  install -d -m 0700 -o root -g root "$ENV_DIR"
fi
printf 'DEEPSEEK_API_KEY=%s\n' "$key" > "$ENV_FILE"
if [[ -n "$ENV_GROUP" ]]; then
  chown root:"$ENV_GROUP" "$ENV_FILE"
  chmod 0640 "$ENV_FILE"
else
  chown root:root "$ENV_FILE"
  chmod 0600 "$ENV_FILE"
fi
unset key
echo "MODEL_KEY_INSTALLED=yes"
echo "ENV_FILE=$ENV_FILE"
echo "MODE=$([[ -n "$ENV_GROUP" ]] && echo 0640 || echo 0600)"
echo "OWNER=root${ENV_GROUP:+:$ENV_GROUP}"

#!/usr/bin/env bash
# Prepare an isolated Linux DSH test root without touching system services/accounts.
# Run as the unprivileged dsh-exec test user, not root.
# Usage: ./setup-isolated-dsh.sh [/tmp/dsh-cloud-test] [project-source]
set -euo pipefail
ROOT="${1:-/tmp/dsh-cloud-test}"
PROJECT_SRC="${2:-/srv/dsh-projects/smoke-project}"
PATCH_SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/dsh-hardened.patch.yml"
[[ -d "$PROJECT_SRC" ]] || { echo "project source missing: $PROJECT_SRC" >&2; exit 1; }
mkdir -p "$ROOT/dsh" "$ROOT/project" "$ROOT/home"
cp -a "$PROJECT_SRC"/. "$ROOT/project/"
install -m 0600 "$PATCH_SRC" "$ROOT/dsh-hardened.patch.yml"
cd "$ROOT"
npm install --no-audit --no-fund --prefix "$ROOT/dsh" @deepseek-ai/dsh@0.2.2-rc.1
"$ROOT/dsh/node_modules/.bin/dsh" --version
"$ROOT/dsh/node_modules/.bin/dsh" --profile headless --help >/dev/null
echo "ISOLATED_DSH_READY"
echo "ROOT=$ROOT"
echo "DSH_CLI=$ROOT/dsh/node_modules/.bin/dsh"
echo "PROJECT=$ROOT/project"
echo "PATCH=$ROOT/dsh-hardened.patch.yml"
echo "No key, system service, account, firewall, or production config changed."

#!/usr/bin/env bash
# One-shot Linux DSH model check through the local authenticated model proxy.
# The real upstream key lives only in the proxy; this script sees a proxy token.
set -euo pipefail
umask 077

DSH_CLI="${DSH_CLI:-$HOME/dsh-cloud-stage/node_modules/.bin/dsh}"
PATCH_FILE="${PATCH_FILE:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/dsh-hardened.patch.yml}"
PROJECT_SRC="${PROJECT_SRC:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../../sidecar/smoke-project" && pwd)}"
CLIENT_ENV="${MODEL_PROXY_CLIENT_ENV:-/etc/dsh-exec/proxy-client.env}"
TIMEOUT_SECONDS="${DSH_TIMEOUT_SECONDS:-180}"
MODE="${1:---check}"

die() { echo "dsh-model-check: $*" >&2; exit 1; }
[[ ${EUID:-1} -ne 0 ]] || die "run as an unprivileged user, not root"
[[ -x "$DSH_CLI" ]] || die "DSH_CLI is not executable: $DSH_CLI"
[[ -f "$PATCH_FILE" ]] || die "hardened patch is missing: $PATCH_FILE"
[[ -f "$PROJECT_SRC/app.js" ]] || die "synthetic project is missing: $PROJECT_SRC/app.js"
[[ -r "$CLIENT_ENV" ]] || die "proxy client env is not readable: $CLIENT_ENV"
set -a
# shellcheck disable=SC1090
. "$CLIENT_ENV"
set +a
[[ -n "${MODEL_PROXY_URL:-}" ]] || die "MODEL_PROXY_URL is empty"
[[ -n "${MODEL_PROXY_TOKEN:-}" ]] || die "MODEL_PROXY_TOKEN is empty"
export DEEPSEEK_BASE_URL="$MODEL_PROXY_URL"
export DEEPSEEK_API_KEY="$MODEL_PROXY_TOKEN"

if [[ "$MODE" == "--check" ]]; then
  "$DSH_CLI" --profile headless --help >/dev/null
  echo "CHECK_OK"
  echo "DSH_CLI=$DSH_CLI"
  echo "PATCH=$PATCH_FILE"
  echo "PROJECT=$PROJECT_SRC"
  echo "PROXY_URL=$MODEL_PROXY_URL"
  exit 0
fi
[[ "$MODE" == "run" ]] || die "usage: $0 [--check|run]"

export DSH_HOME="$(mktemp -d "${TMPDIR:-/tmp}/dsh-home.XXXXXX")"
work="$(mktemp -d "${TMPDIR:-/tmp}/dsh-model-check.XXXXXX")"
cleanup() {
  unset DEEPSEEK_API_KEY || true
  rm -rf "$work" "$DSH_HOME"
}
trap cleanup EXIT INT TERM
mkdir -p "$work/project"
cp -a "$PROJECT_SRC"/. "$work/project/"
chmod -R a-w "$work/project"
before="$(sha256sum "$work/project/app.js" | awk '{print $1}')"
out="$work/events.jsonl"
err="$work/stderr.log"
set +e
printf '%s' 'Read app.js. Explain its computation logic, identify likely bugs, and give concrete fix suggestions. Do not modify files. Return a concise report.' | \
  env -i \
    PATH="${PATH:-/usr/local/bin:/usr/bin:/bin}" \
    HOME="$HOME" \
    LANG="${LANG:-C.UTF-8}" \
    DSH_HOME="$DSH_HOME" \
    DEEPSEEK_BASE_URL="$DEEPSEEK_BASE_URL" \
    DEEPSEEK_API_KEY="$DEEPSEEK_API_KEY" \
    NO_COLOR=1 \
    timeout "$TIMEOUT_SECONDS" "$DSH_CLI" \
      --profile headless \
      --patch "$PATCH_FILE" \
      --permission-mode read-only \
      --approval-policy never \
      --json >"$out" 2>"$err"
code=$?
set -e
after="$(sha256sum "$work/project/app.js" | awk '{print $1}')"
echo "EXIT=$code"
echo "HASH_BEFORE=$before"
echo "HASH_AFTER=$after"
grep -o '"type":"[^"]*"' "$out" | sort | uniq -c || true
if [[ "$code" -ne 0 ]]; then
  tail -20 "$err" >&2
  exit "$code"
fi
[[ "$before" == "$after" ]] || { echo "READONLY_HASH_CHANGED" >&2; exit 3; }
node - "$out" <<'NODE'
const fs = require('fs')
const lines = fs.readFileSync(process.argv[2], 'utf8').split(/\r?\n/)
let final = null
for (const line of lines) {
  if (!line.trim()) continue
  try {
    const event = JSON.parse(line)
    if (event.type === 'final') final = event
  } catch {}
}
if (!final) { console.error('NO_FINAL_EVENT'); process.exit(4) }
console.log('FINAL_REASON=' + (final.reason?.kind || 'unknown'))
console.log(String(final.text || '').slice(0, 12000))
NODE

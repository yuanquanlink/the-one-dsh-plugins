#!/usr/bin/env bash
# Linux DSH read-only smoke runner. Does not print the model key.
# Usage:
#   --check : validate CLI/profile/project/key presence only, no model call
#   run     : copy project to an isolated temp workspace and run one real task
set -euo pipefail
umask 077

DSH_CLI="${DSH_CLI:-}"
PROJECT_SRC="${PROJECT_SRC:-}"
PATCH_FILE="${PATCH_FILE:-/etc/the-one-dsh/dsh-hardened.patch.yml}"
TIMEOUT_SECONDS="${DSH_TIMEOUT_SECONDS:-180}"
TASK_PROMPT="${TASK_PROMPT:-Read app.js. Explain its computation logic, identify likely bugs, and give concrete fix suggestions. Do not modify files. Return a concise report.}"

die() { echo "dsh-readonly: $*" >&2; exit 1; }
[[ -x "$DSH_CLI" ]] || die "DSH_CLI is not executable"
[[ -f "$PATCH_FILE" ]] || die "hardened patch is missing"
[[ -d "$PROJECT_SRC" ]] || die "PROJECT_SRC is not a directory"
[[ -n "${DEEPSEEK_API_KEY:-}" ]] || die "MODEL_KEY_MISSING: inject DEEPSEEK_API_KEY through a protected EnvironmentFile"

mode="${1:---check}"
if [[ "$mode" == "--check" ]]; then
  "$DSH_CLI" --profile headless --help >/dev/null
  "$DSH_CLI" --profile headless --patch "$PATCH_FILE" --dump-config >/dev/null
  echo "CHECK_OK"
  echo "DSH_CLI=$DSH_CLI"
  echo "PATCH_FILE=$PATCH_FILE"
  echo "PROJECT_SRC=$PROJECT_SRC"
  echo "MODEL_KEY=present"
  exit 0
fi
[[ "$mode" == "run" ]] || die "usage: $0 [--check|run]"

work="$(mktemp -d "${TMPDIR:-/tmp}/dsh-readonly.XXXXXX")"
cleanup() { rm -rf "$work"; }
trap cleanup EXIT INT TERM
mkdir -p "$work/project"
cp -a "$PROJECT_SRC"/. "$work/project/"
chmod -R a-w "$work/project"
before="$(sha256sum "$work/project/app.js" 2>/dev/null | awk '{print $1}')"
out="$work/events.jsonl"
err="$work/stderr.log"
set +e
printf '%s' "$TASK_PROMPT" | timeout "$TIMEOUT_SECONDS" "$DSH_CLI" \
  --profile headless \
  --patch "$PATCH_FILE" \
  --permission-mode read-only \
  --approval-policy never \
  --json >"$out" 2>"$err"
code=$?
set -e
after="$(sha256sum "$work/project/app.js" 2>/dev/null | awk '{print $1}')"
[[ "$before" == "$after" ]] || { echo "READONLY_HASH_CHANGED"; exit 3; }
echo "EXIT=$code"
echo "HASH=$after"
grep -o '"type":"[^"]*"' "$out" | sort | uniq -c || true
if [[ "$code" -ne 0 ]]; then
  tail -20 "$err" >&2
  exit "$code"
fi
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

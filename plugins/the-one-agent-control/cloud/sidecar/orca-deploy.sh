#!/usr/bin/env bash
# Minimal V0.1 DSH sidecar deployment for Ubuntu 24.04 OrcaTerm.
# REVIEW BEFORE RUNNING. This changes the server; run only after approval.
# It does NOT touch the existing agent-control-cloud service, Tailscale, or Windows Worker.
# It does NOT start QQ login or expose any public port.
set -euo pipefail
umask 077

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
APP=/opt/dsh-sidecar
DATA=/var/lib/dsh-sidecar
WORKER_DATA=/var/lib/dsh-exec
CONFIG=/etc/dsh-sidecar
WORKER_CONF=/etc/dsh-exec
QQ_CONF=/etc/qq-gateway
PROXY_CONF=/etc/dsh-model-proxy
PROJECT=/srv/dsh-smoke
SIDECAR_USER=dsh-sidecar
WORKER_USER=dsh-exec
GATEWAY_USER=qq-gateway
PROXY_USER=model-proxy
NODE=/usr/bin/node
DSH_VERSION=0.2.2-rc.1
CONTROL_PORT=8789
PROXY_PORT=8790
CONTROL_URL="http://127.0.0.1:${CONTROL_PORT}"
PROXY_URL="http://127.0.0.1:${PROXY_PORT}"
MODEL_KEY_FILE="${MODEL_KEY_FILE:-}"
ONEBOT_WS_URL="${ONEBOT_WS_URL:-}"
QQ_OWNER_IDS="${QQ_OWNER_IDS:-}"
ONEBOT_ACCESS_TOKEN="${ONEBOT_ACCESS_TOKEN:-}"

[[ ${EUID:-1} -eq 0 ]] || { echo "run as root in OrcaTerm" >&2; exit 1; }
exec 9>/run/lock/dsh-sidecar-deploy.lock
flock -n 9 || { echo "deployment already running" >&2; exit 1; }
for path in "$APP" "$DATA" "$WORKER_DATA" "$CONFIG" "$WORKER_CONF" "$QQ_CONF" "$PROXY_CONF" "$PROJECT"; do
  [[ ! -e "$path" && ! -L "$path" ]] || { echo "refusing existing deployment path: $path" >&2; exit 1; }
done
for unit in model-proxy dsh-sidecar dsh-executor qq-gateway; do
  [[ ! -e "/etc/systemd/system/$unit.service" && ! -L "/etc/systemd/system/$unit.service" ]] || { echo "refusing existing unit: $unit" >&2; exit 1; }
done
[[ -x "$NODE" ]] || { echo "missing /usr/bin/node" >&2; exit 1; }
"$NODE" -e "require('node:sqlite'); if(Number(process.versions.node.split('.')[0])<24) process.exit(2)" || { echo "Node 24+ with node:sqlite required" >&2; exit 1; }

# Model key: exclusive independent Linux key; never printed/copied from Windows.
if [[ -z "$MODEL_KEY_FILE" ]]; then
  if [[ ! -t 0 ]]; then echo "MODEL_KEY_FILE is required in non-interactive mode" >&2; exit 1; fi
  read -rsp "Paste independent Linux DeepSeek API key (not echoed): " _model_key
  echo
  [[ -n "$_model_key" ]] || { echo "empty model key" >&2; exit 1; }
  key_tmp="$(mktemp /root/dsh-model-key.XXXXXX)"
  printf '%s' "$_model_key" > "$key_tmp"
  unset _model_key
  chmod 600 "$key_tmp"
  MODEL_KEY_FILE="$key_tmp"
  trap 'rm -f "$key_tmp"' EXIT
fi
[[ -f "$MODEL_KEY_FILE" ]] || { echo "MODEL_KEY_FILE not found" >&2; exit 1; }

# Validate all QQ parameters before creating system users or service files.
# Never enable a partially authenticated OneBot gateway.
if [[ -n "$ONEBOT_WS_URL" || -n "$QQ_OWNER_IDS" || -n "$ONEBOT_ACCESS_TOKEN" ]]; then
  [[ "$ONEBOT_WS_URL" =~ ^ws://127[.]0[.]0[.]1:[0-9]+/?$ ]] || { echo "OneBot must use ws://127.0.0.1:PORT" >&2; exit 1; }
  [[ "$QQ_OWNER_IDS" =~ ^[0-9]+(,[0-9]+)*$ ]] || { echo "QQ_OWNER_IDS must be numeric" >&2; exit 1; }
  [[ -n "$ONEBOT_ACCESS_TOKEN" ]] || { echo "ONEBOT_ACCESS_TOKEN is required when enabling gateway" >&2; exit 1; }
else
  echo "Gateway will be installed but not started (no QQ login yet)." >&2
fi

# Users and directories.
for u in "$SIDECAR_USER" "$WORKER_USER" "$GATEWAY_USER" "$PROXY_USER"; do
  id "$u" >/dev/null 2>&1 || useradd --system --home "/var/lib/$u" --shell /usr/sbin/nologin "$u"
done
install -d -m 0755 -o root -g root "$APP" "$APP/cloud" "$APP/cloud/sidecar" "$APP/lib" "$APP/worker"
install -d -m 0700 -o "$SIDECAR_USER" -g "$SIDECAR_USER" "$DATA"
install -d -m 0700 -o "$WORKER_USER" -g "$WORKER_USER" "$WORKER_DATA" "$WORKER_DATA/home" "$WORKER_DATA/worker"
install -d -m 0700 -o "$GATEWAY_USER" -g "$GATEWAY_USER" /var/lib/qq-gateway
install -d -m 0700 -o "$PROXY_USER" -g "$PROXY_USER" /var/lib/dsh-model-proxy
install -d -m 0755 -o root -g root "$CONFIG"
install -d -m 0750 -o root -g "$WORKER_USER" "$WORKER_CONF"
install -d -m 0750 -o root -g "$GATEWAY_USER" "$QQ_CONF"
install -d -m 0750 -o root -g "$PROXY_USER" "$PROXY_CONF"
install -d -m 0755 -o root -g root "$PROJECT"
install -m 0644 "$ROOT/cloud/sidecar/smoke-project/app.js" "$PROJECT/app.js"
chown -R root:root /srv/dsh-smoke
chmod -R a-w /srv/dsh-smoke

# Application files.
install -m 0644 "$ROOT/cloud/control-service.mjs" "$APP/cloud/control-service.mjs"
install -m 0644 "$ROOT/cloud/sidecar/qq-gateway.mjs" "$APP/cloud/sidecar/qq-gateway.mjs"
install -m 0644 "$ROOT/cloud/sidecar/model-proxy.mjs" "$APP/cloud/sidecar/model-proxy.mjs"
install -m 0644 "$ROOT/lib/cloud-bridge.mjs" "$APP/lib/cloud-bridge.mjs"
install -m 0644 "$ROOT/lib/qq-cloud-auth.mjs" "$APP/lib/qq-cloud-auth.mjs"
install -m 0644 "$ROOT/lib/qq-cloud-adapter.mjs" "$APP/lib/qq-cloud-adapter.mjs"
install -m 0644 "$ROOT/worker/worker.mjs" "$APP/worker/worker.mjs"
install -m 0644 "$ROOT/worker/dsh-executor.mjs" "$APP/worker/dsh-executor.mjs"
install -m 0644 "$ROOT/worker/result-outbox.mjs" "$APP/worker/result-outbox.mjs"
install -m 0644 "$ROOT/cloud/deploy/linux/dsh-hardened.patch.yml" "$WORKER_CONF/dsh-hardened.patch.yml"
install -m 0644 "$ROOT/cloud/deploy/linux/dsh-hardened.patch.yml" "$APP/dsh-hardened.patch.yml"
chown -R root:root "$APP"

# Linux DSH: reuse the already-installed cloud prefix when provided; otherwise
# install once under the sidecar path. Do not reinstall when a valid prefix exists.
DSH_PREFIX="${DSH_PREFIX:-}"
if [[ -n "$DSH_PREFIX" ]]; then
  [[ -x "$DSH_PREFIX/node_modules/.bin/dsh" ]] || { echo "DSH_PREFIX has no dsh binary" >&2; exit 1; }
  [[ ! -e "$APP/dsh" && ! -L "$APP/dsh" ]] || { echo "refusing existing DSH directory" >&2; exit 1; }
  cp -a "$DSH_PREFIX" "$APP/dsh"
elif [[ ! -x "$APP/dsh/node_modules/.bin/dsh" ]]; then
  ( cd "$APP" && npm install --no-audit --no-fund --prefix "$APP/dsh" "@deepseek-ai/dsh@${DSH_VERSION}" )
fi
"$APP/dsh/node_modules/.bin/dsh" --version
chown -R root:root "$APP/dsh"

# Admin token (never printed).
if [[ ! -f "$CONFIG/admin.token" ]]; then
  openssl rand -hex 32 > "$CONFIG/admin.token"
fi
chown root:"$SIDECAR_USER" "$CONFIG/admin.token"
chmod 0640 "$CONFIG/admin.token"

# Sidecar env.
cat > "$CONFIG/sidecar.env" <<EOF
AC_HOST=127.0.0.1
AC_PORT=${CONTROL_PORT}
AC_DATA_DIR=${DATA}
AC_ADMIN_TOKEN_FILE=${CONFIG}/admin.token
EOF
chown root:"$SIDECAR_USER" "$CONFIG/sidecar.env"
chmod 0640 "$CONFIG/sidecar.env"

# Real upstream key goes only to the model-proxy EnvironmentFile.
# Worker/DSH receive a separate proxy token, never the real key.
ENV_DIR="$PROXY_CONF" ENV_GROUP="$PROXY_USER" ENV_FILE="$PROXY_CONF/proxy.env" \
  bash "$ROOT/cloud/deploy/linux/install-dsh-model-key.sh" "$MODEL_KEY_FILE"
proxy_token="$(openssl rand -hex 32)"
{
  printf 'DEEPSEEK_UPSTREAM_BASE=https://api.deepseek.com/anthropic\n'
  printf 'MODEL_PROXY_HOST=127.0.0.1\n'
  printf 'MODEL_PROXY_PORT=%s\n' "$PROXY_PORT"
  printf 'MODEL_PROXY_MAX_CONCURRENCY=2\n'
  printf 'MODEL_PROXY_TIMEOUT_MS=300000\n'
  printf 'MODEL_PROXY_MAX_REQUESTS=100\n'
  printf 'MODEL_PROXY_MAX_OUTPUT_TOKENS=4096\n'
  printf 'MODEL_PROXY_MAX_RESERVED_OUTPUT_TOKENS=409600\n'
  printf 'MODEL_PROXY_BUDGET_FILE=/var/lib/dsh-model-proxy/budget.jsonl\n'
  printf 'MODEL_PROXY_TOKEN=%s\n' "$proxy_token"
} >> "$PROXY_CONF/proxy.env"
chown root:"$PROXY_USER" "$PROXY_CONF/proxy.env"
chmod 0600 "$PROXY_CONF/proxy.env"
cat > "$WORKER_CONF/proxy-client.env" <<EOF
MODEL_PROXY_URL=${PROXY_URL}
MODEL_PROXY_TOKEN=${proxy_token}
EOF
chown root:"$WORKER_USER" "$WORKER_CONF/proxy-client.env"
chmod 0640 "$WORKER_CONF/proxy-client.env"
unset proxy_token
if [[ -n "${key_tmp:-}" && -f "$key_tmp" ]]; then rm -f "$key_tmp"; fi
unset key_tmp

# Units.
install -m 0644 "$ROOT/cloud/sidecar/model-proxy.service" /etc/systemd/system/model-proxy.service
install -m 0644 "$ROOT/cloud/sidecar/dsh-sidecar.service" /etc/systemd/system/dsh-sidecar.service
install -m 0644 "$ROOT/cloud/sidecar/dsh-executor.service" /etc/systemd/system/dsh-executor.service
install -m 0644 "$ROOT/cloud/sidecar/qq-gateway.service" /etc/systemd/system/qq-gateway.service
systemctl daemon-reload
systemctl enable model-proxy.service >/dev/null
systemctl restart model-proxy.service
for i in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${PROXY_PORT}/health" >/dev/null 2>&1; then break; fi
  sleep 1
done
curl -fsS "http://127.0.0.1:${PROXY_PORT}/health" >/dev/null || { echo "model proxy health failed" >&2; exit 1; }
systemctl enable dsh-sidecar.service >/dev/null
systemctl restart dsh-sidecar.service
for i in $(seq 1 30); do
  if curl -fsS "${CONTROL_URL}/health" >/dev/null 2>&1; then break; fi
  sleep 1
done
curl -fsS "${CONTROL_URL}/health" >/dev/null || { echo "sidecar health failed" >&2; exit 1; }

# One-time Worker registration; bootstrap token is never printed.
bootstrap="$(curl -fsS -X POST -H "Authorization: Bearer $(cat "$CONFIG/admin.token")" \
  -H 'content-type: application/json' -d '{"name":"dsh-cloud-worker"}' \
  "${CONTROL_URL}/admin/v1/bootstrap" | "$NODE" -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).bootstrapToken))")"
timeout 15s sudo -u "$WORKER_USER" env DSH_HOME="$WORKER_DATA/home" \
  "$NODE" "$APP/worker/worker.mjs" \
  --control "$CONTROL_URL" --data "$WORKER_DATA/worker" --name dsh-cloud-worker \
  --project "$PROJECT" --bootstrap-token "$bootstrap" \
  --dsh-executor true --dsh-path "$APP/dsh/node_modules/.bin/dsh" \
  --dsh-permission-mode read-only --poll-ms 500 --heartbeat-ms 1000 --timeout-ms 300000 >/dev/null 2>&1 || true
unset bootstrap
[[ -s "$WORKER_DATA/worker/credentials.json" ]] || { echo "worker registration failed" >&2; exit 1; }
worker_id="$("$NODE" -e "const fs=require('fs');console.log(JSON.parse(fs.readFileSync(process.argv[1],'utf8')).workerId)" "$WORKER_DATA/worker/credentials.json")"
[[ -n "$worker_id" ]] || { echo "worker id missing" >&2; exit 1; }

# Scoped Bridge client, written without printing the token.
bridge_response="$(curl -fsS -X POST -H "Authorization: Bearer $(cat "$CONFIG/admin.token")" \
  -H 'content-type: application/json' \
  -d "{\"name\":\"cloud-qq-gateway\",\"targetWorkerIds\":[\"$worker_id\"],\"projectPaths\":[\"$PROJECT\"],\"taskTypes\":[\"dsh-review\"],\"agentIds\":[\"dsh\"],\"sourcePrefixes\":[\"qq\"],\"maxRequestsPerMinute\":30}" \
  "${CONTROL_URL}/admin/v1/bridge-clients")"
printf '%s' "$bridge_response" | "$NODE" -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);if(!j.bridgeToken)process.exit(2);process.stdout.write(j.bridgeToken)})" > "$CONFIG/bridge.token"
chown root:"$GATEWAY_USER" "$CONFIG/bridge.token"
chmod 0640 "$CONFIG/bridge.token"
unset bridge_response

# Gateway env; only starts if OneBot endpoint is configured.
cat > "$QQ_CONF/gateway.env" <<EOF
CONTROL_URL=${CONTROL_URL}
BRIDGE_TOKEN_FILE=${CONFIG}/bridge.token
TARGET_WORKER_ID=${worker_id}
SMOKE_PROJECT=${PROJECT}
ONEBOT_WS_URL=${ONEBOT_WS_URL}
ONEBOT_ACCESS_TOKEN=${ONEBOT_ACCESS_TOKEN}
QQ_OWNER_IDS=${QQ_OWNER_IDS}
QQ_GATEWAY_STATE=/var/lib/qq-gateway
QQ_AGENT_ID=dsh
QQ_TASK_TYPE=dsh-review
EOF
chown root:"$GATEWAY_USER" "$QQ_CONF/gateway.env"
chmod 0640 "$QQ_CONF/gateway.env"

systemctl enable dsh-executor.service >/dev/null
systemctl restart dsh-executor.service
if [[ -n "$ONEBOT_WS_URL" && -n "$QQ_OWNER_IDS" ]]; then
  avail_kb="$(awk '/^MemAvailable:/{print $2}' /proc/meminfo 2>/dev/null || echo 0)"
  if [[ "${avail_kb:-0}" -lt 1572864 ]]; then
    echo "GATEWAY_NOT_STARTED: MemAvailable below 1.5 GiB; refusing QQ Gateway on this host." >&2
  else
    systemctl enable qq-gateway.service >/dev/null
    systemctl restart qq-gateway.service
  fi
fi

echo "DSH_SIDECAR_INSTALLED"
echo "Model proxy: http://127.0.0.1:${PROXY_PORT} (authenticated; real key only in proxy env)"
echo "Control: ${CONTROL_URL} (loopback)"
echo "Project: ${PROJECT}"
echo "DSH: ${APP}/dsh/node_modules/.bin/dsh"
echo "Worker: ${worker_id} (target in Bridge scope)"
echo "Gateway: $(systemctl is-active qq-gateway.service 2>/dev/null || echo configured-not-started)"
echo "No existing agent-control-cloud, Tailscale, Windows Worker, firewall, or QQ login was changed."

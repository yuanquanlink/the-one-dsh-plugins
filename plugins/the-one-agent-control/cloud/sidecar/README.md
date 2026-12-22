# DSH Cloud V0.1 minimal sidecar

Test-only, isolated from the existing `agent-control-cloud.service`.

Components:

```text
model-proxy.service   authenticated local proxy; holds real upstream key
dsh-sidecar.service   Cloud Control sidecar on 127.0.0.1:8789
dsh-executor.service  Linux Worker + DSH Headless (read-only; proxy token only)
qq-gateway.service    OneBot WebSocket <-> scoped Bridge API
srv/dsh-smoke         synthetic isolated project (read-only)
```

## What is NOT included

- No change to existing Cloud Control/Tailscale/Windows Worker.
- No public port.
- No automatic QQ login.
- No production Admin Token.
- No Codex CLI.

## Preconditions (manual approval)

1. Ubuntu 24.04.5, Node 24.22.3 at `/usr/bin/node`, npm available.
2. Read the script and approval checklist.
3. Independent Linux DeepSeek key available.
4. OneBot/NapCat endpoint chosen and QQ login will be completed by the user.
5. At least 2 GB free RAM is **not** enough for QQ Gateway + DSH + Control; 4 GB is the minimum, 8 GB recommended.
6. Root/OrcaTerm access.

## Run (after approval)

Upload the repository to the CVM (or at least `cloud/`, `lib/`, `worker/`).

```bash
sudo DSH_PREFIX=/home/ubuntu/dsh-cloud-stage \
     MODEL_KEY_FILE=/root/new-linux-dsh-key \
     ONEBOT_WS_URL=ws://127.0.0.1:3001 \
     QQ_OWNER_IDS='<your QQ number>' \
     bash cloud/sidecar/orca-deploy.sh
```

`DSH_PREFIX` reuses the already-installed `0.2.2-rc.1` tree (no second npm install). If omitted, the script installs once under `/opt/dsh-sidecar/dsh`. If `MODEL_KEY_FILE` is omitted and a TTY is available, the script prompts for the key without echo. The real key is written only to `/etc/dsh-model-proxy/proxy.env` (0600 root). Worker/DSH get only the proxy token in `/etc/dsh-exec/proxy-client.env`; the real key is never placed in the Worker/DSH environment.

The script:

1. creates `model-proxy`, `dsh-sidecar`, `dsh-exec`, `qq-gateway` system users;
2. installs DSH `0.2.2-rc.1` under `/opt/dsh-sidecar/dsh`;
3. copies the isolated synthetic project to `/srv/dsh-smoke`;
4. starts the authenticated model proxy on `127.0.0.1:8790`;
5. starts the loopback sidecar Control on 8789;
6. registers one Worker and creates a scoped Bridge Client for `dsh-review`/`dsh`;
7. writes the Bridge token to `/etc/dsh-sidecar/bridge.token` (0640 root:qq-gateway);
8. starts the DSH Worker and, when OneBot/owner env is provided, the QQ Gateway.

It does **not** start NapCat, log in QQ, or send a message.

## QQ Gateway login (manual)

The gateway expects an existing OneBot v11 WebSocket endpoint. NapCat must be installed/approved separately.

1. Install an approved NapCat image/package; bind WebUI/OneBot only to `127.0.0.1`.
2. User personally scans the QQ login QR; never paste QR/credentials into chat.
3. Configure OneBot WebSocket to `ws://127.0.0.1:3001` (or set `ONEBOT_WS_URL`).
4. Start/restart `qq-gateway.service`.
5. From the owner QQ account send:
   - `/cloud-review` → creates read-only DSH task;
   - `/cloud-cancel <taskId>` → requests cancellation;
   - `/cloud-stop` → emergency stop (persists STOP file);
   - `/cloud-resume` → remove the STOP file (owner only).

No group execution. Non-owner messages are ignored. No inbound public port.

## Verify

```bash
systemctl status model-proxy dsh-sidecar dsh-executor qq-gateway --no-pager
curl -sS http://127.0.0.1:8790/health
curl -sS http://127.0.0.1:8789/health
journalctl -u model-proxy -n 50 --no-pager
journalctl -u dsh-executor -n 50 --no-pager
journalctl -u qq-gateway -n 50 --no-pager
sha256sum /srv/dsh-smoke/app.js
```

Expected smoke hash:

```text
931ca159e37170efa97ccb6c93c67172aa30db8c4f00c4fe2c557bca3e4d3ef2
```

## Resource limits

| Unit | MemoryMax | CPUQuota | Tasks |
|---|---:|---:|---:|
| model-proxy | 256M | 50% | 64 |
| dsh-sidecar | 256M | 50% | 64 |
| dsh-executor | 1G | 100% | 128 |
| qq-gateway | 128M | 25% | 64 |

NapCat/OneBot is external and may consume 500MB–1.5GB. On a 2GB CVM total is likely too tight; use 4GB minimum.

Stop conditions:

- Do not start QQ Gateway when `MemAvailable < 512 MiB`.
- Stop the sidecar if `dsh-executor` is OOM-killed or exceeds `MemoryMax`.
- Do not rely on swap for steady-state model execution.
- Do not lower limits or enable a second concurrent DSH task to force a demo.

## Rollback

```bash
sudo bash cloud/sidecar/rollback-sidecar.sh
```

Stops/removes only sidecar units; preserves data and the existing production service.

## Security review of this sidecar

- Does **not** overwrite `agent-control-cloud.service`; uses `dsh-sidecar`, `dsh-executor`, `qq-gateway` unit names and `/opt/dsh-sidecar`.
- Control binds `127.0.0.1:8789`; no public port. QQ Gateway opens no listener; it only connects outbound to a local OneBot WS.
- Admin token stays in `/etc/dsh-sidecar/admin.token` (root:dsh-sidecar 0640); not given to gateway or DSH.
- Bridge token stays in `/etc/dsh-sidecar/bridge.token` (root:qq-gateway 0640); DSH user is not in that group.
- Real model key stays only in `model-proxy`'s `EnvironmentFile`; Worker/DSH receive only a scoped proxy token and `DEEPSEEK_BASE_URL`.
- The proxy requires `x-api-key` on every scoped request, allows only `/models` and `POST /v1/messages`, allowlists models, limits body/time/concurrency, and logs no headers/body/key.
- DSH synthetic project `/srv/dsh-smoke` only; no `/var/lib/the-one-agent-control`, Docker socket, host root, or Windows mount.
- Gateway enforces owner IDs and private messages only; group messages never submit tasks; no task from non-owner.
- **Residual blocker:** DSH read-only does not confine reads. DSH receives a proxy token, which grants the limited proxy access configured for it; the real upstream key belongs only to the proxy. Verify OS-level file, process and network isolation before deployment. A compromised DSH process can use its proxy token within the configured budget.
- Model key is not copied from Windows and is never printed by the installer.

## Blockers to real acceptance

- No independent Linux model key supplied yet: real model call remains unvalidated.
- No cloud QQ login: gateway cannot receive real messages yet.
- No cloud SSH/TAT read-only channel: actual CPU/RAM/disk verification pending.
- Windows-off end-to-end not yet run.

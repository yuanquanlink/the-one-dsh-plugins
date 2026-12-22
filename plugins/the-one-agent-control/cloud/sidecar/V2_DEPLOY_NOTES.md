# The One DSH Cloud V0.1 — v2 deploy notes

This package is the minimal deploy artifact, not the DSH installation.

## Runtime dependencies

- Ubuntu 24.04.5, Node.js 24.22.3 at `/usr/bin/node`
- DSH CLI `0.2.2-rc.1` already installed at `/home/ubuntu/dsh-cloud-stage`
- Python 3 only for manifest verification; systemd and sudo for deployment
- No npm dependencies are required by this package:
  - `node:sqlite` is built into Node 24
  - the QQ gateway uses the built-in Node 24 `WebSocket` client
  - `ws`, `better-sqlite3`, and native npm modules are **not** required by the package
- NapCat/OneBot is **not included**; it is a separate QQ client and login step.

## Model credential isolation

`model-proxy.service` holds the real DeepSeek key and binds only
`127.0.0.1:8790`. Worker/DSH receive `DEEPSEEK_BASE_URL` plus a separate
proxy token, never the real key. The proxy requires `x-api-key`, allows only
`GET /models` and `POST /v1/messages`, allowlists DeepSeek models, and enforces
timeout, body, concurrency, and log-redaction limits.

## v2 corrections over v1

- Worker/Executor Linux process-group termination on timeout/cancel.
- Real key stays only in `model-proxy`; Worker/DSH receive a separate proxy token and never `DEEPSEEK_API_KEY` containing the real key.
- DSH child environment is an explicit allowlist; the Worker's full environment is not forwarded.
- Added OneBot/NapCat compose template, resource limits, inventory script.
- Added gateway unknown-command reply and stop/resume handling.
- v2 ZIP has forward-slash paths; v1 also lacked the QQ compose/resource/inventory templates and Linux process-group fixes.

## Approval-required operations

The following are **not** executed by this package:

- `sudo bash cloud/sidecar/orca-deploy.sh` — creates users, directories, systemd units, sidecar Control, Worker, and key file.
- Installing/starting NapCat, logging into QQ, and configuring OneBot.
- Any firewall, public port, upgrade, or production V1.4 change.
- Reading or copying production keys/cookies/databases.

## Safest first command

Run as the unprivileged `ubuntu` user from the extracted package root:

```bash
bash cloud/deploy/linux/dsh-model-check.sh run
```

This performs a one-shot real model test with a temporary key environment, temporary project copy, and no server changes.

## Rollback

```bash
sudo bash cloud/sidecar/rollback-sidecar.sh
```

It stops/removes only `dsh-*`/`qq-gateway` units and preserves data. It does not touch `agent-control-cloud`, Tailscale, or Windows.

## Remaining blockers

- Real Linux model: needs the user's independent key.
- Real QQ: needs NapCat installation, QR login, and OneBot config.
- OS-level read isolation for DSH is **not implemented**; do not expose public QQ until addressed.
- 2GB RAM is not enough for full QQ+DSH+Control without measurement; 4GB minimum recommended.

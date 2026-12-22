# V1.4 CVM Deployment Runbook (manual approval required)

> Not executed. Do not open public ingress. Do not paste tokens/passwords into chat.

## 0. Preconditions

- Tencent Cloud CVM: Guangzhou, 2 vCPU / 2 GB, Ubuntu 24.04.5 LTS.
- Node.js v24.22.3 / npm 11.19.1 already installed.
- All IPv4 public ingress closed; outbound allowed.
- TAT passwordless terminal works.
- Local DSH/Agent Control V1.3.1 remains running.

## 1. Verify Node/SQLite

```bash
node --version
node -e "require('node:sqlite'); console.log('sqlite ok')"
```

Expected Node 24.x and `sqlite ok`. Do not use a curl-pipe installer.

## 2. Tailscale (manual, official package)

Install Tailscale on the CVM using the official Tailscale package/repository for Ubuntu, or a verified `.deb` with checksum. Do not use an unverified remote script.

```bash
# after installing the official package
sudo tailscale up
tailscale status
tailscale ip -4
```

Log in via the URL printed by Tailscale in your own browser. Do not send the auth key or any token to chat.

Do **not** change the Tencent security group. Tailscale is outbound/NAT-traversed; no inbound public port is required.

## 3. Install service

Copy this repository (or at least the `cloud/` directory and `package.json` sibling paths used by the service) to the CVM using TAT/SFTP. Then:

```bash
cd /path/to/release
sudo bash cloud/deploy/install.sh
```

The installer:

- creates `agent-control` system user;
- creates `/opt/the-one-agent-control-cloud`, `/var/lib/the-one-agent-control`, `/etc/the-one-agent-control`;
- generates an admin token file (mode 0600) if absent;
- installs systemd unit;
- does not change firewall/security groups/Tailscale.

Edit:

```bash
sudo nano /etc/the-one-agent-control/cloud.env
```

Set `AC_HOST` to the Tailscale IPv4 (e.g. `100.x.y.z`). Leave `AC_TRUSTED_PRIVATE_HTTP=tailscale`. Do not set `0.0.0.0`.

## 4. Start and verify

```bash
sudo systemctl start agent-control-cloud.service
sudo systemctl status agent-control-cloud.service --no-pager
curl http://<TAILSCALE_IP>:8788/health
```

From a machine **on the same tailnet**, use the admin token file:

```bash
TOKEN=$(cat /etc/the-one-agent-control/admin.token)
curl -H "Authorization: Bearer ${TOKEN}" http://<TAILSCALE_IP>:8788/admin/v1/state
```

Never print the token to chat/logs.

## 5. Register a Worker

Worker machine must also join the same tailnet.

On the cloud (admin token file local to CVM):

```bash
curl -sS -X POST \
  -H "Authorization: Bearer ${TOKEN}" \
  -H 'content-type: application/json' \
  -d '{"name":"linux-worker-1"}' \
  http://<TAILSCALE_IP>:8788/admin/v1/bootstrap
```

Use the returned one-time bootstrap token on the Worker:

```bash
node /opt/the-one-worker/worker.mjs \
  --control http://<TAILSCALE_IP>:8788 \
  --bootstrap-token <ONE_TIME_TOKEN> \
  --name linux-worker-1 \
  --project /srv/project \
  --data /var/lib/the-one-worker
```

The Worker saves its device token locally. Do not copy Agent credentials to the cloud.

## 6. Submit a strict-target task

```bash
curl -sS -X POST \
  -H "Authorization: Bearer ${TOKEN}" \
  -H 'content-type: application/json' \
  -d '{
    "requestedWorkerId":"worker-...",
    "agentId":"codex",
    "taskType":"codex-review",
    "projectPath":"/srv/project",
    "prompt":"Read-only review; do not modify files.",
    "source":"manual"
  }' \
  http://<TAILSCALE_IP>:8788/admin/v1/tasks
```

Poll:

```bash
curl -H "Authorization: Bearer ${TOKEN}" \
  http://<TAILSCALE_IP>:8788/admin/v1/tasks
```

The cloud never falls back to another Worker.

## 6a. Scoped Bridge clients (V1.5.1)

Admin-only endpoint:

```text
POST /admin/v1/bridge-clients
{
  "name": "windows-qq-bridge",
  "targetWorkerIds": ["<WINDOWS_WORKER_ID>"],
  "projectPaths": ["D:\\dsh\\cloud-worker-v1.4-test\\smoke-project"],
  "taskTypes": ["codex-review"],
  "agentIds": ["codex"],
  "sourcePrefixes": ["qq"],
  "maxRequestsPerMinute": 30
}
```

The response contains `bridgeToken` once. Store it in a local protected file; do not paste it into chat, logs, git, or QQ.

Bridge API (uses `Authorization: Bearer <bridgeToken>`, never the Admin Token):

```text
POST /bridge/v1/tasks
GET  /bridge/v1/tasks?sourceMessageId=...
GET  /bridge/v1/tasks/:id
POST /bridge/v1/tasks/:id/cancel
```

Bridge can only create/read/cancel its own tasks and is scope-limited to the configured Worker/project/task type/agent/source. It cannot call Admin or Worker APIs.

Revoke/rotate (Admin only):

```text
POST /admin/v1/bridge-clients/action
{"bridgeClientId":"bridge-...","action":"revoke"}
{"bridgeClientId":"bridge-...","action":"rotate"}
```

See `PRE_DEPLOY_CHECKLIST.md` before any production change.

## 7. Windows Worker

Join Tailscale, then run the same Worker release:

```powershell
node D:\dsh\plugins\the-one-agent-control\worker\worker.mjs `
  --control http://<TAILSCALE_IP>:8788 `
  --bootstrap-token <ONE_TIME_TOKEN> `
  --name windows-worker `
  --project D:\dsh `
  --data "$env:USERPROFILE\.dsh\the-one-cloud-worker"
```

The Windows Worker must be able to read the authorized project. Do not expose DSH's local 50066/8787 gateway to the cloud.

## 7a. Windows Scoped Bridge token

Create the Bridge Client with Admin (see section 6a), then on Windows create a file outside the Git repo:

```text
C:\Users\<user>\.dsh\bridge-client.token
```

- Contents: only the Bridge Token, no `Bearer ` prefix.
- Absolute path; not inside the plugin/repo.
- Restrict ACL to the current user; do not share.
- Local config (keep `enabled:false` until reviewed):

```json
"qqCloud": {
  "enabled": false,
  "mode": "remote",
  "bridgeBaseUrl": "http://100.94.118.96:8788",
  "bridgeTokenFile": "C:\\Users\\<user>\\.dsh\\bridge-client.token",
  "caFile": "",
  "bridgeInsecureHttpOrigin": "http://100.94.118.96:8788",
  "smokeProject": "D:\\dsh\\cloud-worker-v1.4-test\\smoke-project",
  "targetWorkerId": "<WINDOWS_WORKER_ID>",
  "commandPrefix": "/cloud-review",
  "pollMs": 5000,
  "maxReplyChars": 800,
  "storeFile": "C:\\Users\\<user>\\.dsh\\the-one-agent-control\\qq-cloud-associations.json"
}
```

The code reads the token per request, never logs it, refuses a token file inside the plugin source, and refuses redirects. Missing/unreadable/revoked credentials fail closed; there is no Admin API fallback.

Prefer a verified `https://` origin and leave `bridgeInsecureHttpOrigin` empty. The example above is a disabled configuration for the approved Tailscale test endpoint. HTTP requires the full origin to match the explicit opt-in. A different host or port is rejected. The old `bridgeAllowInsecureTailscale` and `bridgeAllowInsecureLoopback` settings grant no access. Loopback HTTP can be opted in to by exact origin for isolated tests.

Keep the association store intact and keep its endpoint and scoped Bridge identity available until unresolved submissions are reconciled. Emergency stop blocks new creates and records cancellation for outstanding requests. If a create response is lost, recovery queries the scoped endpoint by the saved source message ID and never automatically submits it again. After a cancellation conflict, check the returned terminal state. A Worker can claim or finish a cloud task before the cancellation arrives.

## 7b. DSH Executor (optional, default off)

The Windows Worker can execute `dsh-review` tasks through the official DSH headless CLI:

```powershell
node worker\worker.mjs `
  --control https://<cloud> `
  --project D:\dsh\cloud-worker-v1.4-test\smoke-project `
  --dsh-executor true `
  --dsh-path "C:\Users\<user>\AppData\Local\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd"
```

- Default off; no effect on existing Codex/Claude Worker.
- Requires `DSH_HOME` with the user's DSH managed credentials.
- Uses `--permission-mode read-only --approval-policy never`.
- Prompt arrives on stdin; DSH process is per task.
- No real DSH model call is performed by the local test suite.

## 8. Backup

```bash
sudo AC_DATA_DIR=/var/lib/the-one-agent-control \
  AC_BACKUP_DIR=/var/backups/the-one-agent-control \
  bash cloud/deploy/backup.sh
```

Restore procedure:

1. Stop service.
2. Preserve current DB.
3. Restore the selected SQLite backup (and WAL/SHM if using filesystem copy).
4. Start service; check `/admin/v1/state` and audit.

## 9. Rollback

```bash
sudo systemctl stop agent-control-cloud.service
sudo bash cloud/deploy/rollback.sh /opt/the-one-agent-control-cloud-previous
```

Keep `/var/lib/the-one-agent-control`; do not delete task/audit data.

## 10. Resource/monitoring

- `systemctl status`, `journalctl -u agent-control-cloud -f`.
- SQLite DB size and backup size.
- Worker heartbeat age via `/admin/v1/state`.
- Queue length/status counts.
- Memory: systemd cap 512M; Node control plane only.
- No public ingress should be opened.

## 11. TLS alternative

If you later want TLS instead of Tailscale-private HTTP:

- Keep the service bound to loopback/private only.
- Put Caddy/Nginx on the private interface with a trusted certificate.
- Set `AC_TLS_CERT`/`AC_TLS_KEY` or reverse-proxy to loopback.
- Do not disable certificate verification.
- Do not open public 443 until explicitly approved.

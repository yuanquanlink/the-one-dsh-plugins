# The One · Agent Control V1.5.1 — Cloud Control Service

Status: **V1.5.1 scoped Bridge auth implemented locally + tested. Not deployed to Tencent Cloud; real QQ is still disabled.**

This directory contains a headless cloud control service that reuses the V1.3.1 Portable Worker protocol. It now also provides a scoped Bridge API for QQ adapters; the full Admin API remains separate.

```text
Admin (local DSH bridge / operator)
→ HTTPS or Tailscale private HTTP
→ Cloud control service (2C2GB CVM)
→ SQLite durable queue
→ Worker (Windows/WSL2/Linux)
→ local Agent (Codex/Claude)
→ result
```

The cloud service never stores QQ, Codex, Claude, model, or DSH credentials. Workers keep their own Agent credentials locally.

## Components

| Component | Purpose |
| --- | --- |
| `control-service.mjs` | Headless Node service, SQLite, admin/Worker APIs |
| `deploy/` | Ubuntu systemd/env/install/backup/rollback templates |
| `test/` | In-process integration tests |

Reused from V1.3.1:

- Worker protocol paths `/the-one-agent-control/workers/*`
- bootstrap token → device token
- heartbeat / lease / claim / start / log / result / rotate
- strict requested Worker ID
- project path authorization
- result idempotence and lease version
- audit

## Security model

- Admin API requires `Authorization: Bearer <admin token>`; token comes from a file (`AC_ADMIN_TOKEN_FILE`), not chat or git.
- Worker registration requires a one-time 15-minute bootstrap token.
- Worker tokens are stored as SHA-256 hashes, never plaintext.
- Non-loopback HTTP is refused unless either:
  - TLS cert/key is configured, or
  - the operator explicitly sets `AC_TRUSTED_PRIVATE_HTTP=tailscale` and binds the Tailscale private IP.
- No public port. Do not open security-group ingress.
- Cloud stores tasks/reports/audit only. No QQ/Agent credentials.
- Tasks are read-only review tasks; no shell execution by the cloud service.
- Strict target Worker: task creation requires `requestedWorkerId`; no fallback scheduling.
- Lease expiry increments `lease_version`; a stale Worker result is rejected.
- Cancel wins over delayed result.
- Audit log capped at 5,000 entries.

## Network choice comparison

| Option | Inbound public port | China mainland practicality | Verdict |
| --- | --- | --- | --- |
| **Tailscale WireGuard** | none; outbound NAT/DERP | works with CVM outbound; DERP relay latency varies | **Recommended** |
| Public TLS API on 443 | required | needs public IP + certificate + security group | Not now; security group closed |
| Cloudflare Tunnel/Access | none (outbound tunnel) | public hostname, latency/policy considerations | Possible fallback |
| Tencent Cloud VPN / 云联网 | private network route | good for VPC/enterprise; complex for home | Future |
| SSH reverse tunnel | none | brittle, no durable queue semantics | Not recommended |
| Plain public HTTP | required | unacceptable | Rejected |

The current Tencent CVM has all IPv4 public ingress closed. **Tailscale is the primary path**: cloud and Workers make outbound connections; traffic is end-to-end WireGuard-encrypted. If TLS is added, terminate it on the private IP/loopback and keep public ingress closed.

## API

### Worker (compatible with V1.3.1 Worker)

All under `/the-one-agent-control/workers/`:

- `POST register` (bootstrap token, no Bearer)
- `POST heartbeat` (Bearer worker token)
- `POST claim`
- `POST start`
- `POST log`
- `POST result`
- `POST rotate`

### Admin

All under `/admin/v1/`, Bearer admin token:

- `GET state`
- `POST bootstrap` `{name}`
- `GET tasks` / `POST tasks`
- `POST tasks/action` `{taskId, action: cancel|retry}`
- `GET workers`
- `POST workers/action` `{workerId, action: revoke|rotate}`
- `GET /health` is public and returns no secrets.

Create task:

```json
{
  "requestedWorkerId": "worker-...",
  "agentId": "codex",
  "taskType": "codex-review",
  "projectPath": "/srv/project",
  "prompt": "Read-only review. Do not modify any file.",
  "source": "local-dsh",
  "sourceMessageId": "optional-idempotency-key"
}
```

`requestedWorkerId` is mandatory. A task created for an offline Worker becomes `waiting-for-worker`; it never falls back to another Worker.

### Scoped Bridge (V1.5.1, no Admin Token)

Bridge Client token is created by the Admin and scoped to:

- target Worker IDs
- project paths
- task types
- agent IDs
- source prefixes
- per-minute request limit

Endpoints (Bearer bridge token):

```text
POST /bridge/v1/tasks
GET  /bridge/v1/tasks?sourceMessageId=...
GET  /bridge/v1/tasks/:id
POST /bridge/v1/tasks/:id/cancel
```

Bridge cannot access `/admin/v1/*` or Worker APIs. It can only read/cancel its own tasks. Admin creation/revocation/rotation:

```text
POST /admin/v1/bridge-clients
GET  /admin/v1/bridge-clients
POST /admin/v1/bridge-clients/action
```

V1.5.2 adds optional `dsh-review`/`dsh` task scope for the DSH Executor. It remains explicit in the Bridge Client scope; existing `codex-review`/`claude-review` scopes are unchanged.

See `deploy/PRE_DEPLOY_CHECKLIST.md` and `../docs/V1.5.1_SCOPED_BRIDGE_REPORT.md`.

## Local tests

```text
node --test --test-force-exit cloud/test/control-service.test.mjs
```

Covered:

- admin auth required
- bootstrap one-time use / protocol mismatch
- Worker registration, heartbeat
- strict Worker target
- unauthorized Worker rejection
- start/log/result with lease version
- stale lease result rejection
- duplicate result idempotence
- cancel wins over delayed result
- revoke invalidates token
- non-loopback HTTP refusal without TLS/private opt-in
- SQLite persistence

A separate local integration used the real V1.3.1 Worker protocol with a **fake Codex fixture**; it is not a real Agent execution.

## Cloud deployment (manual steps; not executed)

Read `deploy/README.md`. No security-group, firewall, Tailscale, or production change is performed by this repository.

High level:

1. Verify Node 24.22 and `node:sqlite` on the CVM.
2. Install Tailscale from an approved official package and join the private tailnet; obtain the private IPv4.
3. Copy this release (or at least `cloud/`) to `/opt/the-one-agent-control-cloud`.
4. Run `sudo deploy/install.sh` (review first); edit `/etc/the-one-agent-control/cloud.env` with `AC_HOST=<tailscale-ip>`.
5. Start systemd; verify `curl http://<tailscale-ip>:8788/health` only over Tailscale.
6. Generate a Worker bootstrap over Tailscale with the admin token file.
7. On a Worker install the same Worker release and register with the cloud control URL.
8. Submit a strict-target task from the admin API; verify result/audit.
9. Keep security-group ingress closed.

## Resource profile

- Node idle ~40–80 MB; SQLite file grows with task/history/audit.
- 2 vCPU / 2 GB is sufficient for control-plane-only tasks; Agents run on Workers.
- No Agent process on the CVM.
- 512 MB systemd MemoryMax is a guard; benchmark and raise only with evidence.
- Logs capped by audit pruning; reports in SQLite; rotate/backup data dir.

## Not implemented / boundaries

- No QQ/NapCat connection in the cloud service. QQ remains on the local Windows side; a local bridge can submit tasks through the scoped Bridge API, but the production Windows adapter is not yet wired to it.
- No automatic Agent provisioning on Workers in the cloud service; Workers/Agents remain local.
- No real Tencent Cloud deployment yet (no service, Tailscale, or security-group change performed).
- No multi-instance/PostgreSQL; SQLite single instance.
- No public TLS certificate provisioned; Tailscale private HTTP is currently the intended path.
- Real network-failure injection not run.
- Scoped Bridge is implemented locally; its tests use local service/temporary SQLite, not production.

## Rollback

```text
sudo systemctl stop agent-control-cloud.service
sudo ./deploy/rollback.sh /opt/the-one-agent-control-cloud-previous
```

Data is retained in `/var/lib/the-one-agent-control`; never delete it during rollback.

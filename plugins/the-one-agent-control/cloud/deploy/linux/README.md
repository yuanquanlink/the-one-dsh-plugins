# Linux DSH Runtime — isolated deployment templates

> All files are templates. Nothing here has been deployed. Do not run on the production CVM without the approval checklist.

## Files

| File | Purpose |
|---|---|
| `dsh-hardened.patch.yml` | Disable shell/web/subagent/write; keep read/glob/grep |
| `setup-isolated-dsh.sh` | Install DSH in a private prefix + copy synthetic project; no system changes |
| `dsh-readonly-smoke.sh` | One real read-only task in a temp project copy; `--check` validates only |
| `install-dsh-model-key.sh` | Root-only secure key install from a 0600 source file; never prints key |
| `dsh-executor.service` | Non-root Worker/DSH executor with resource and filesystem limits |
| `cloud-control-limits.conf` | systemd drop-in resource/network limits for existing Control |
| `qq-gateway.compose.yml` | QQ Gateway container template (loopback only) |
| `inventory-readonly.sh` | Read-only cloud inventory |

## Model key flow (proxy isolation)

1. The user creates a **new independent DeepSeek API key** for Linux. Do not copy Windows DSH credentials.
2. Put it in a temporary file with mode `0600` on the CVM, e.g. `/root/new-dsh-key`.
3. Deploy with `cloud/sidecar/orca-deploy.sh`; it writes the real key only to `/etc/dsh-model-proxy/proxy.env` (0600 root). `MODEL_KEY_FILE` is optional; otherwise the script prompts with hidden input.
4. Worker/DSH receive only `/etc/dsh-exec/proxy-client.env`: `MODEL_PROXY_URL` and `MODEL_PROXY_TOKEN`. They never receive the real key.
5. `model-proxy.service` authenticates every model request and forwards to DeepSeek with the real key. Its scoped routes are `GET /models` and `POST /v1/messages`.
6. Rotate by replacing the proxy env and restarting only `model-proxy.service`, then `dsh-executor.service`.
7. Never run `env`, `set`, `printenv`, or `cat` on a key file in captured logs.

## Isolated smoke

As an unprivileged test user, after the sidecar deploy:

```bash
sudo -u dsh-exec \
  MODEL_PROXY_CLIENT_ENV=/etc/dsh-exec/proxy-client.env \
  bash cloud/deploy/linux/dsh-model-check.sh --check
sudo -u dsh-exec \
  MODEL_PROXY_CLIENT_ENV=/etc/dsh-exec/proxy-client.env \
  bash cloud/deploy/linux/dsh-model-check.sh run
```

`setup-isolated-dsh.sh` is a local install helper; it does not provide OS read isolation.

## DSH executor service

Use `cloud/sidecar/dsh-executor.service`:

- `dsh-exec` system user (no login);
- `/opt/dsh-sidecar` read-only release;
- `/srv/dsh-smoke` read-only;
- `/var/lib/dsh-exec` owned by `dsh-exec`;
- `/etc/dsh-exec/proxy-client.env` 0640 root:dsh-exec;
- Worker already registered with a one-time bootstrap token and saved credentials.
- `Requires=model-proxy.service`; the real key exists only in the proxy.

The unit disables shell/web/write at the DSH profile level and runs with `ProtectSystem=strict`, `ProtectHome=true`, `MemoryMax=1G`, `CPUQuota=100%`, `TasksMax=128`.

## QQ Gateway

The compose template is intentionally image-placeholder-only. Before use:

1. Approve and pin an official/verified NapCat or OneBot-compatible image and checksum.
2. Create an unprivileged `qq-gateway` user; make `./data/napcat` mode 0700.
3. Complete QQ login/QR **manually as the user**; do not paste credentials or QR contents.
4. Verify OneBot/WebUI bind only to `127.0.0.1`; no public ingress.
5. Verify Cloud Control/DSH cannot read the QQ data volume and QQ Gateway cannot read model key/Bridge Token.
6. Back up only via an encrypted host snapshot; do not copy QQ session files to git/chat.

## Resource limits

| Service | Memory | CPU | Tasks |
|---|---|---|---|
| Control | 512M | 1 core | 64 |
| model proxy | 256M | 1 core | 64 |
| DSH executor | 1G | 1 core | 128 |
| QQ Gateway | 128M | 0.25 core | 64 |

On a 2C2GB CVM these cannot run safely together. Minimum 2C4GB for one DSH task, recommended 4C8GB.

## Blockers

- Linux DSH real model test requires an independent Linux model key (current run returned `MISSING_CREDENTIAL`).
- Real cloud resource inventory requires a read-only TAT/SSH channel.
- QQ Linux login requires user QR approval.
- Same QQ account Windows/Linux multi-login risk must be decided by user.
- No production deployment has been performed.

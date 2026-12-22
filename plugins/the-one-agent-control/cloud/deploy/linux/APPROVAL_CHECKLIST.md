# Cloud V2.0 — per-item approval checklist

> Nothing below has been executed. Stop at the first item requiring production/system/paid change.

## 0. Read-only facts needed

- [ ] Provide a read-only TAT command output or authorized read-only SSH account.
- [ ] Run `cloud/deploy/linux/inventory-readonly.sh` on the CVM (read-only).
- [ ] Confirm CPU/RAM/disk/systemd/Node/Docker/Tailscale status.
- [ ] Confirm current 2C2GB cannot be safely co-located (expected; no decision yet).

## 1. Linux model credential

- [ ] User creates a **new independent DeepSeek key** for Linux.
- [ ] Key is transferred through an approved secure channel; not chat, not copied from Windows DSH.
- [ ] Run `install-dsh-model-key.sh` as root on the CVM.
- [ ] Confirm `/etc/the-one-dsh/model.env` root:root 0600, no value printed.
- [ ] Rotate/revoke procedure agreed.

## 2. Isolated Linux DSH acceptance

- [ ] Install Node 24 + `@deepseek-ai/dsh@0.2.2-rc.1` under a root-owned prefix.
- [ ] Create `dsh-exec` non-root user and `/var/lib/the-one-dsh`.
- [ ] Copy a synthetic smoke project to `/srv/dsh-projects/smoke-project` (no D:\dsh).
- [ ] Run `setup-isolated-dsh.sh` as test user.
- [ ] Run `dsh-readonly-smoke.sh --check`.
- [ ] Run `dsh-readonly-smoke.sh run` with the independent key.
- [ ] Verify real model result, timeout, cancel, exit code, token use.
- [ ] Verify smoke project hash unchanged.
- [ ] Verify no DSH process/subprocess survives exit.

## 3. Resource / CVM decision

- [ ] Choose new 2C4GB minimum or recommended 4C8GB (no purchase yet).
- [ ] Approve cost and region.
- [ ] If reusing 2C2GB: document that QQ Gateway + DSH sharing is unsupported/risky.
- [ ] Configure systemd/container limits from templates.

## 4. Cloud Control

- [ ] Back up SQLite/WAL; `PRAGMA integrity_check`.
- [ ] Snapshot current release.
- [ ] Approve upgrade window/stop.
- [ ] Install only after explicit approval.
- [ ] Verify `/health`, Worker heartbeat, Admin bridge-clients.
- [ ] Rollback rehearsal before enabling QQ.

## 5. QQ Gateway

- [ ] Approve Linux QQ account plan and multi-device risk.
- [ ] Approve/pin an official/verified NapCat/OneBot image and checksum.
- [ ] Create unprivileged `qq-gateway` user and protected data volume.
- [ ] **User personally logs in/QR**; no automation/credential import.
- [ ] Confirm OneBot/WebUI bind only `127.0.0.1`/Tailscale.
- [ ] Confirm no public ingress.
- [ ] Test disconnect/reconnect and message dedupe.
- [ ] Back up/rollback encrypted QQ data volume.

## 6. DSH executor registration

- [ ] Create one-time bootstrap token manually (not chat/log).
- [ ] Register isolated DSH Worker; save credentials under `/var/lib/the-one-dsh`.
- [ ] Remove bootstrap token.
- [ ] Enable `dsh-executor.service` only after key/ACL/model test.
- [ ] Confirm Worker reports `dsh` installed.
- [ ] Confirm bridge scope only target Worker/project/`dsh-review`/`dsh`/`qq`.

## 7. End-to-end with Windows off

- [ ] Stop Windows NapCat/Worker only with explicit user approval (not this step).
- [ ] Phone owner private `/cloud-review`.
- [ ] Cloud Gateway receives; task queued; DSH worker executes.
- [ ] Result returns to phone.
- [ ] Hash unchanged; no Codex; no Windows dependency.
- [ ] Cancel/timeout/restart/reconnect tests.

## 8. Explicit approval boundary

No network/firewall change, system user creation, package install on CVM, CVM purchase, Cloud Control upgrade/restart, QQ login, or real QQ message may happen before the corresponding item above is approved.

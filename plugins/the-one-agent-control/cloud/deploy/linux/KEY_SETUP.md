# Linux DSH model credentials — proxy isolation

The real DeepSeek key is held only by `model-proxy`. Worker and DSH receive a
separate proxy token, `DEEPSEEK_BASE_URL=http://127.0.0.1:8790`, and
`DEEPSEEK_API_KEY=<proxy token>`.

Do **not** put the real key in `/etc/dsh-exec`, DSH settings, command arguments,
git, shell history, or chat. Do not copy the Windows credential store.

## Files

```text
/etc/dsh-model-proxy/proxy.env      0600 root:model-proxy  real key + token
/etc/dsh-exec/proxy-client.env      0640 root:dsh-exec     URL + proxy token
```

The proxy service is `model-proxy.service`, user `model-proxy`, and binds
`127.0.0.1:8790`. Its `/health` endpoint is read-only; `/models` and
`POST /v1/messages` require `x-api-key: <proxy token>`.

## Key installation

Use the deployment script (it prompts with hidden input, never prints):

```bash
sudo DSH_PREFIX=/home/ubuntu/dsh-cloud-stage \
  bash cloud/sidecar/orca-deploy.sh
```

The script writes the real key only to `/etc/dsh-model-proxy/proxy.env` and
writes the proxy token only to `/etc/dsh-exec/proxy-client.env`.

Do not use a direct-key `DEEPSEEK_API_KEY` export for DSH. The Worker and DSH
child process receive only the proxy token.

## One-shot acceptance

Run as the unprivileged `dsh-exec` user after the services exist:

```bash
sudo -u dsh-exec env \
  DSH_CLI=/opt/dsh-sidecar/dsh/node_modules/.bin/dsh \
  PATCH_FILE=/opt/dsh-sidecar/dsh-hardened.patch.yml \
  PROJECT_SRC=/srv/dsh-smoke \
  MODEL_PROXY_CLIENT_ENV=/etc/dsh-exec/proxy-client.env \
  bash cloud/deploy/linux/dsh-model-check.sh run
```

This reads the proxy token, creates a temporary project, runs the real DSH CLI
read-only, verifies the project hash, and never reads the real upstream key.

## Evidence without a real key

The local tests use a synthetic upstream key and a mock Messages SSE server:

```bash
node --test tests/model-proxy.test.mjs
node --test tests/model-proxy-dsh.test.mjs
```

`model-proxy.test.mjs` verifies auth, scope, streaming, concurrency, timeout,
cancel, and log redaction. `model-proxy-dsh.test.mjs` runs the real DSH CLI
through the proxy and asserts the upstream receives only the synthetic upstream
key while DSH receives only the proxy token.

## Residual boundary

The proxy removes the real key from Worker/DSH environments. It does not make
DSH's read tool OS-confined; `/proc`, other readable files, and the proxy token
remain reachable by the DSH user. Do not expose a public QQ interface until the
separate read-isolation work is complete.

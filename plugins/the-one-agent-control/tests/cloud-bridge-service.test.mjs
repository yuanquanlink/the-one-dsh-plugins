import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startCloudControl } from '../cloud/control-service.mjs'
import { createCloudBridge } from '../lib/cloud-bridge.mjs'
import { createBridgeHttpClient } from '../lib/qq-cloud-auth.mjs'

const ADMIN = 'test-admin-token-0123456789abcdef'
let service
let dataDir
let workerId
let origin
let localHttp

async function api(path, { method = 'GET', token = '', body } = {}) {
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  const response = await localHttp({ method, url: `${origin}${path}`, headers, body })
  return { status: response.status, json: response.body }
}

test.before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'cloud-bridge-service-'))
  writeFileSync(join(dataDir, 'admin.token'), ADMIN)
  service = await startCloudControl({ dataDir, adminToken: ADMIN, host: '127.0.0.1', port: 0, leaseMs: 60_000 })
  origin = `http://127.0.0.1:${service.port}`
  localHttp = await createBridgeHttpClient({ baseUrl: origin, insecureHttpOrigin: origin })
  const bootstrap = await api('/admin/v1/bootstrap', { method: 'POST', token: ADMIN, body: { name: 'bridge-test-worker' } })
  const registered = await api('/the-one-agent-control/workers/register', {
    method: 'POST',
    body: {
      bootstrapToken: bootstrap.json.bootstrapToken,
      protocolVersion: 1,
      name: 'bridge-test-worker',
      platform: 'linux',
      projectPaths: ['/srv/bridge-smoke'],
      capabilities: ['codex', 'read-only-code-analysis'],
      agents: { codex: { installed: true, authenticated: true, version: '0.167.0' } },
    },
  })
  workerId = registered.json.workerId
})

test.after(async () => {
  if (service) await service.close()
  if (dataDir) {
    try { rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* Windows may briefly retain SQLite WAL handles */ }
  }
})

test('bridge speaks the actual local V1.4 admin task protocol', async () => {
  const bridge = createCloudBridge({
    baseUrl: origin,
    httpClient: localHttp,
    authProvider: async () => ({ authorization: `Bearer ${ADMIN}` }),
    retry: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0 },
    sleep: async () => {},
  })
  const submitted = await bridge.submitTask({
    sourceMessageId: 'qq:10001:actual-protocol-1',
    requestedWorkerId: workerId,
    agentId: 'codex',
    taskType: 'codex-review',
    projectPath: '/srv/bridge-smoke',
    prompt: 'Read-only smoke review. Do not modify files.',
  })
  assert.equal(submitted.duplicate, false)
  assert.equal(submitted.task.state, 'pending')
  assert.equal(submitted.task.requestedWorkerId, workerId)

  const fetched = await bridge.getTask(submitted.task.cloudTaskId)
  assert.equal(fetched.cloudTaskId, submitted.task.cloudTaskId)
  assert.equal(fetched.state, 'pending')

  const duplicate = await bridge.submitTask({
    sourceMessageId: 'qq:10001:actual-protocol-1',
    requestedWorkerId: workerId,
    agentId: 'codex',
    taskType: 'codex-review',
    projectPath: '/srv/bridge-smoke',
    prompt: 'Different prompt must not create a second task.',
  })
  assert.equal(duplicate.duplicate, true)
  assert.equal(duplicate.task.cloudTaskId, submitted.task.cloudTaskId)

  const cancelled = await bridge.cancelTask(submitted.task.cloudTaskId)
  assert.equal(cancelled.state, 'cancelled')
  const afterCancel = await bridge.getTask(submitted.task.cloudTaskId)
  assert.equal(afterCancel.state, 'cancelled')
})

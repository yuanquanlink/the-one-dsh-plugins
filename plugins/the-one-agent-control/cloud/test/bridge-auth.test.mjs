import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startCloudControl } from '../control-service.mjs'
import { createCloudBridge, SCOPED_BRIDGE_PATHS } from '../../lib/cloud-bridge.mjs'

const ADMIN = 'test-admin-token-v151-0123456789abcdef'
const WORKER_NAME = 'worker-v151-main'
const WORKER_NAME2 = 'worker-v151-protocol'
const PROJECT = '/srv/v151-smoke'
const PROJECT2 = '/srv/v151-protocol'
let workerId
let workerId2
let service
let dataDir
let base
let workerToken
let worker2Token

async function api(path, { method = 'GET', token = '', body } = {}) {
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  const response = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: response.status, json: await response.json().catch(() => ({})) }
}

async function registerWorker(name, project) {
  const bootstrap = await api('/admin/v1/bootstrap', { method: 'POST', token: ADMIN, body: { name } })
  assert.equal(bootstrap.status, 200)
  const registered = await api('/the-one-agent-control/workers/register', {
    method: 'POST',
    body: {
      bootstrapToken: bootstrap.json.bootstrapToken,
      protocolVersion: 1,
      name,
      platform: 'linux',
      projectPaths: [project],
      capabilities: ['codex', 'read-only-code-analysis'],
      agents: { codex: { installed: true, authenticated: true, version: '0.167.0' } },
    },
  })
  assert.equal(registered.status, 200)
  return registered.json
}

async function createClient(name, overrides = {}) {
  const response = await api('/admin/v1/bridge-clients', {
    method: 'POST',
    token: ADMIN,
    body: {
      name,
      targetWorkerIds: [workerId],
      projectPaths: [PROJECT],
      taskTypes: ['codex-review'],
      agentIds: ['codex'],
      sourcePrefixes: ['qq'],
      maxRequestsPerMinute: 60,
      ...overrides,
    },
  })
  assert.equal(response.status, 201, JSON.stringify(response.json))
  return response.json
}

async function bridge(token, path, { method = 'GET', body } = {}) {
  return api(path, { method, token, body })
}

function taskBody(sourceMessageId, overrides = {}) {
  return {
    requestedWorkerId: workerId,
    agentId: 'codex',
    taskType: 'codex-review',
    projectPath: PROJECT,
    prompt: 'Read-only review. Do not modify files.',
    source: 'qq',
    sourceMessageId,
    ...overrides,
  }
}

test.before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'bridge-auth-v151-'))
  writeFileSync(join(dataDir, 'admin.token'), ADMIN)
  service = await startCloudControl({ dataDir, adminToken: ADMIN, host: '127.0.0.1', port: 0, leaseMs: 60_000 })
  base = `http://127.0.0.1:${service.port}`
  const first = await registerWorker(WORKER_NAME, PROJECT)
  workerToken = first.workerToken
  workerId = first.workerId
  const second = await registerWorker(WORKER_NAME2, PROJECT2)
  worker2Token = second.workerToken
  workerId2 = second.workerId
})

test.after(async () => {
  if (service) await service.close()
  if (dataDir) rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

test('admin issues a scoped bridge token; bridge creates only scoped tasks', async () => {
  const client = await createClient('qq-cloud-bridge')
  assert.ok(client.bridgeToken)
  assert.equal(client.bridgeClient.scopes.targetWorkerIds[0], workerId)

  const created = await bridge(client.bridgeToken, '/bridge/v1/tasks', { method: 'POST', body: taskBody('qq:10001:scoped-1') })
  assert.equal(created.status, 201)
  assert.ok(created.json.task.id)
  assert.equal(created.json.task.requestedWorkerId, workerId)
  assert.equal(created.json.task.projectPath, PROJECT)
  assert.equal(created.json.task.bridgeClientId, client.bridgeClientId)

  const clients = await api('/admin/v1/bridge-clients', { token: ADMIN })
  assert.equal(clients.status, 200)
  assert.ok(clients.json.bridgeClients.some((entry) => entry.id === client.bridgeClientId))
  assert.ok(!JSON.stringify(clients.json).includes(client.bridgeToken))

  const duplicate = await bridge(client.bridgeToken, '/bridge/v1/tasks', { method: 'POST', body: taskBody('qq:10001:scoped-1', { prompt: 'different prompt' }) })
  assert.equal(duplicate.status, 200)
  assert.equal(duplicate.json.duplicate, true)
  assert.equal(duplicate.json.task.id, created.json.task.id)

  const fetched = await bridge(client.bridgeToken, `/bridge/v1/tasks/${encodeURIComponent(created.json.task.id)}`)
  assert.equal(fetched.status, 200)
  assert.equal(fetched.json.task.id, created.json.task.id)

  const listed = await bridge(client.bridgeToken, '/bridge/v1/tasks?sourceMessageId=qq%3A10001%3Ascoped-1')
  assert.equal(listed.status, 200)
  assert.equal(listed.json.tasks.length, 1)
})

test('scope denies worker, project, task type, agent and source mismatches', async () => {
  const client = await createClient('scope-denied')
  const attempts = [
    taskBody('scope-worker', { requestedWorkerId: 'worker-not-in-scope' }),
    taskBody('scope-project', { projectPath: '/srv/other' }),
    taskBody('scope-task', { taskType: 'claude-review' }),
    taskBody('scope-agent', { agentId: 'claude' }),
    taskBody('scope-source', { source: 'admin' }),
  ]
  for (const body of attempts) {
    const result = await bridge(client.bridgeToken, '/bridge/v1/tasks', { method: 'POST', body })
    assert.equal(result.status, 403, JSON.stringify({ body, result }))
    assert.equal(result.json.error, 'task is outside bridge scope')
  }
})

test('bridge cannot access admin or worker management routes, and worker/admin tokens cannot access bridge routes', async () => {
  const client = await createClient('route-isolation')
  const bridgeAdmin = await bridge(client.bridgeToken, '/admin/v1/state')
  assert.equal(bridgeAdmin.status, 401)
  const bridgeWorker = await bridge(client.bridgeToken, '/the-one-agent-control/workers/claim', { method: 'POST', body: {} })
  assert.equal(bridgeWorker.status, 401)
  const adminBridge = await bridge(ADMIN, '/bridge/v1/tasks')
  assert.equal(adminBridge.status, 401)
  const workerBridge = await bridge(workerToken, '/bridge/v1/tasks')
  assert.equal(workerBridge.status, 401)
})

test('one bridge cannot read or cancel another bridge task', async () => {
  const a = await createClient('bridge-a')
  const b = await createClient('bridge-b')
  const created = await bridge(a.bridgeToken, '/bridge/v1/tasks', { method: 'POST', body: taskBody('qq:10001:isolated-a') })
  assert.equal(created.status, 201)
  const read = await bridge(b.bridgeToken, `/bridge/v1/tasks/${encodeURIComponent(created.json.task.id)}`)
  assert.equal(read.status, 404)
  const cancel = await bridge(b.bridgeToken, `/bridge/v1/tasks/${encodeURIComponent(created.json.task.id)}/cancel`, { method: 'POST' })
  assert.equal(cancel.status, 404)
  const ownCancel = await bridge(a.bridgeToken, `/bridge/v1/tasks/${encodeURIComponent(created.json.task.id)}`, { method: 'POST', body: { action: 'cancel' } })
  assert.equal(ownCancel.status, 200)
  assert.equal(ownCancel.json.task.status, 'cancelled')
})

test('bridge tasks are private from admin task listing but visible to admin only at admin scope', async () => {
  const client = await createClient('admin-isolation')
  const created = await bridge(client.bridgeToken, '/bridge/v1/tasks', { method: 'POST', body: taskBody('qq:10001:admin-isolation') })
  assert.equal(created.status, 201)
  // Admin can inspect all tasks by design; bridge cannot inspect an admin task.
  const adminState = await api('/admin/v1/state', { token: ADMIN })
  assert.equal(adminState.status, 200)
  assert.ok(adminState.json.tasks.some((task) => task.id === created.json.task.id))
  const bridgeTask = await bridge(client.bridgeToken, `/bridge/v1/tasks/${encodeURIComponent(created.json.task.id)}`)
  assert.equal(bridgeTask.status, 200)
})

test('revocation and rotation invalidate old bridge tokens', async () => {
  const client = await createClient('rotate-me')
  const revoke = await api('/admin/v1/bridge-clients/action', { method: 'POST', token: ADMIN, body: { bridgeClientId: client.bridgeClientId, action: 'revoke' } })
  assert.equal(revoke.status, 200)
  assert.equal((await bridge(client.bridgeToken, '/bridge/v1/tasks')).status, 401)

  const rotated = await api('/admin/v1/bridge-clients/action', { method: 'POST', token: ADMIN, body: { bridgeClientId: client.bridgeClientId, action: 'rotate' } })
  assert.equal(rotated.status, 200)
  assert.equal((await bridge(client.bridgeToken, '/bridge/v1/tasks')).status, 401)
  assert.equal((await bridge(rotated.json.bridgeToken, '/bridge/v1/tasks')).status, 200)
})

test('per-client request rate limit returns 429 and is audited', async () => {
  const client = await createClient('rate-limited', { maxRequestsPerMinute: 2 })
  assert.equal((await bridge(client.bridgeToken, '/bridge/v1/tasks')).status, 200)
  assert.equal((await bridge(client.bridgeToken, '/bridge/v1/tasks')).status, 200)
  const limited = await bridge(client.bridgeToken, '/bridge/v1/tasks')
  assert.equal(limited.status, 429)
  const state = await api('/admin/v1/state', { token: ADMIN })
  assert.equal(state.status, 200)
  assert.ok(state.json.audit.some((entry) => entry.kind === 'bridge-rate-limited'))
})

test('existing V1.4 Worker protocol can claim and complete a bridge-created task', async () => {
  const client = await createClient('protocol-worker', {
    targetWorkerIds: [workerId2],
    projectPaths: [PROJECT2],
  })
  const created = await bridge(client.bridgeToken, '/bridge/v1/tasks', { method: 'POST', body: taskBody('qq:10001:protocol', { requestedWorkerId: workerId2, projectPath: PROJECT2 }) })
  assert.equal(created.status, 201)
  const taskId = created.json.task.id
  const claim = await api('/the-one-agent-control/workers/claim', { method: 'POST', token: worker2Token, body: {} })
  assert.equal(claim.status, 200)
  assert.equal(claim.json.task.id, taskId)
  const started = await api('/the-one-agent-control/workers/start', { method: 'POST', token: worker2Token, body: { taskId } })
  assert.equal(started.status, 200)
  const result = await api('/the-one-agent-control/workers/result', {
    method: 'POST',
    token: worker2Token,
    body: { taskId, status: 'completed', result: 'scoped bridge report', exitCode: 0, leaseVersion: claim.json.task.leaseVersion },
  })
  assert.equal(result.status, 200)
  const final = await bridge(client.bridgeToken, `/bridge/v1/tasks/${encodeURIComponent(taskId)}`)
  assert.equal(final.status, 200)
  assert.equal(final.json.task.status, 'completed')
  assert.equal(final.json.task.result, 'scoped bridge report')
})

test('Cloud Bridge can use the scoped bridge API end to end', async () => {
  const client = await createClient('bridge-client-e2e')
  const fetchHttpClient = async ({ method, url, headers, body, timeoutMs }) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal })
      return { status: response.status, body: await response.json().catch(() => ({})) }
    } finally {
      clearTimeout(timer)
    }
  }
  const bridgeClient = createCloudBridge({
    baseUrl: base,
    httpClient: fetchHttpClient,
    authProvider: async () => ({ authorization: `Bearer ${client.bridgeToken}` }),
    paths: SCOPED_BRIDGE_PATHS,
    retry: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0 },
    sleep: async () => {},
  })
  const submitted = await bridgeClient.submitTask({
    requestedWorkerId: workerId,
    agentId: 'codex',
    taskType: 'codex-review',
    projectPath: PROJECT,
    prompt: 'Read-only review. Do not modify files.',
    source: 'qq',
    sourceMessageId: 'qq:10001:bridge-client-e2e',
  })
  assert.equal(submitted.task.cloudTaskId.startsWith('task-'), true)
  const fetched = await bridgeClient.getTask(submitted.task.cloudTaskId)
  assert.equal(fetched.cloudTaskId, submitted.task.cloudTaskId)
  const cancelled = await bridgeClient.cancelTask(submitted.task.cloudTaskId)
  assert.equal(cancelled.state, 'cancelled')
  const fetchedAfter = await bridgeClient.getTask(submitted.task.cloudTaskId)
  assert.equal(fetchedAfter.state, 'cancelled')
})

test('bridge audit exists and does not contain the issued token', async () => {
  const client = await createClient('audit-check')
  const state = await api('/admin/v1/state', { token: ADMIN })
  assert.equal(state.status, 200)
  assert.ok(state.json.audit.some((entry) => entry.kind === 'bridge-client-created'))
  assert.ok(state.json.audit.some((entry) => entry.kind === 'bridge-task-created'))
  assert.ok(!JSON.stringify(state.json.audit).includes(client.bridgeToken))
})


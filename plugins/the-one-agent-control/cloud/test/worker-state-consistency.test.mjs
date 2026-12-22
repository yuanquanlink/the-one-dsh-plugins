import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startCloudControl } from '../control-service.mjs'

const ADMIN = 'test-admin-token-state-consistency-0123456789'
const PROJECT = '/srv/state-consistency'
let service
let dataDir
let base
let workerId
let workerToken
let bridgeToken

async function api(path, { method = 'GET', token = '', body } = {}) {
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  const response = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: response.status, json: await response.json().catch(() => ({})) }
}

async function state() {
  return api('/admin/v1/state', { token: ADMIN })
}

test.before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'worker-state-v152-'))
  writeFileSync(join(dataDir, 'admin.token'), ADMIN)
  service = await startCloudControl({ dataDir, adminToken: ADMIN, host: '127.0.0.1', port: 0, leaseMs: 60_000 })
  base = `http://127.0.0.1:${service.port}`
  const bootstrap = await api('/admin/v1/bootstrap', { method: 'POST', token: ADMIN, body: { name: 'state-worker' } })
  const registered = await api('/the-one-agent-control/workers/register', {
    method: 'POST',
    body: {
      bootstrapToken: bootstrap.json.bootstrapToken,
      protocolVersion: 1,
      name: 'state-worker',
      platform: 'linux',
      projectPaths: [PROJECT],
      capabilities: ['codex', 'read-only-code-analysis'],
      agents: { codex: { installed: true, authenticated: true, version: '0.167.0' } },
    },
  })
  workerId = registered.json.workerId
  workerToken = registered.json.workerToken
  const client = await api('/admin/v1/bridge-clients', {
    method: 'POST', token: ADMIN,
    body: { name: 'state-bridge', targetWorkerIds: [workerId], projectPaths: [PROJECT], taskTypes: ['codex-review'], agentIds: ['codex'], sourcePrefixes: ['qq'], maxRequestsPerMinute: 60 },
  })
  bridgeToken = client.json.bridgeToken
})

test.after(async () => {
  if (service) await service.close()
  try { rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* Windows SQLite handles */ }
})

test('cancelling a queued Bridge task never releases a Worker running another task', async () => {
  const taskA = await api('/admin/v1/tasks', {
    method: 'POST', token: ADMIN,
    body: { requestedWorkerId: workerId, agentId: 'codex', taskType: 'codex-review', projectPath: PROJECT, prompt: 'A' },
  })
  assert.equal(taskA.status, 200)
  const claimA = await api('/the-one-agent-control/workers/claim', { method: 'POST', token: workerToken, body: {} })
  assert.equal(claimA.json.task.id, taskA.json.task.id)
  const startA = await api('/the-one-agent-control/workers/start', { method: 'POST', token: workerToken, body: { taskId: taskA.json.task.id } })
  assert.equal(startA.status, 200)

  const taskB = await api('/bridge/v1/tasks', {
    method: 'POST', token: bridgeToken,
    body: { requestedWorkerId: workerId, agentId: 'codex', taskType: 'codex-review', projectPath: PROJECT, source: 'qq', sourceMessageId: 'qq:10001:state-b', prompt: 'B' },
  })
  assert.equal(taskB.status, 201)
  const before = await state()
  const workerBefore = before.json.workers.find((worker) => worker.id === workerId)
  assert.equal(workerBefore.status, 'busy')
  assert.equal(workerBefore.currentTaskId, taskA.json.task.id)
  assert.equal(before.json.tasks.find((task) => task.id === taskA.json.task.id).status, 'running')
  assert.equal(before.json.tasks.find((task) => task.id === taskB.json.task.id).status, 'pending')

  const cancelB = await api(`/bridge/v1/tasks/${encodeURIComponent(taskB.json.task.id)}/cancel`, { method: 'POST', token: bridgeToken, body: {} })
  assert.equal(cancelB.status, 200)
  const afterB = await state()
  const workerAfterB = afterB.json.workers.find((worker) => worker.id === workerId)
  assert.equal(workerAfterB.status, 'busy')
  assert.equal(workerAfterB.currentTaskId, taskA.json.task.id)
  assert.equal(afterB.json.tasks.find((task) => task.id === taskA.json.task.id).status, 'running')
  assert.equal(afterB.json.tasks.find((task) => task.id === taskB.json.task.id).status, 'cancelled')
})

test('cancelling a running task keeps the Worker slot until heartbeat/result release', async () => {
  const running = await state()
  const taskA = running.json.tasks.find((task) => task.status === 'running')
  assert.ok(taskA)
  const cancelA = await api('/admin/v1/tasks/action', { method: 'POST', token: ADMIN, body: { taskId: taskA.id, action: 'cancel' } })
  assert.equal(cancelA.status, 200)
  const afterCancel = await state()
  const workerAfterCancel = afterCancel.json.workers.find((worker) => worker.id === workerId)
  assert.equal(workerAfterCancel.status, 'busy')
  assert.equal(workerAfterCancel.currentTaskId, taskA.id)
  assert.equal(afterCancel.json.tasks.find((task) => task.id === taskA.id).status, 'cancelled')

  const heartbeat = await api('/the-one-agent-control/workers/heartbeat', {
    method: 'POST', token: workerToken,
    body: { status: 'busy', currentTaskId: taskA.id },
  })
  assert.equal(heartbeat.status, 200)
  assert.equal(heartbeat.json.cancelTaskId, taskA.id)
  const stillBusy = await state()
  const stillBusyWorker = stillBusy.json.workers.find((worker) => worker.id === workerId)
  assert.equal(stillBusyWorker.status, 'busy')
  assert.equal(stillBusyWorker.currentTaskId, taskA.id)

  const lateResult = await api('/the-one-agent-control/workers/result', {
    method: 'POST', token: workerToken,
    body: { taskId: taskA.id, status: 'completed', result: 'late', exitCode: 0, leaseVersion: 1 },
  })
  assert.equal(lateResult.status, 409)
  const afterLate = await state()
  const afterLateWorker = afterLate.json.workers.find((worker) => worker.id === workerId)
  assert.equal(afterLateWorker.status, 'busy')
  assert.equal(afterLateWorker.currentTaskId, taskA.id)

  const release = await api('/the-one-agent-control/workers/heartbeat', {
    method: 'POST', token: workerToken,
    body: { status: 'ready', currentTaskId: '' },
  })
  assert.equal(release.status, 200)
  const released = await state()
  const releasedWorker = released.json.workers.find((worker) => worker.id === workerId)
  assert.equal(releasedWorker.currentTaskId, '')
  assert.equal(releasedWorker.status, 'ready')
})

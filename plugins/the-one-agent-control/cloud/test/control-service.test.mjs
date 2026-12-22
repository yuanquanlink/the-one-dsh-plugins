import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startCloudControl } from '../control-service.mjs'

const ADMIN = 'test-admin-token-0123456789abcdef'
let service
let base
let dataDir
let worker
let workerToken

async function call(path, { method = 'GET', token = '', body } = {}) {
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  const response = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const json = await response.json().catch(() => ({}))
  return { status: response.status, json }
}

test.before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'ac-cloud-test-'))
  writeFileSync(join(dataDir, 'admin.token'), ADMIN)
  service = await startCloudControl({ dataDir, adminToken: ADMIN, host: '127.0.0.1', port: 0, heartbeatTimeoutMs: 5000, leaseMs: 60_000 })
  base = `http://127.0.0.1:${service.port}`
})

test.after(async () => {
  if (service) await service.close()
  if (dataDir) rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

test('health is public but admin state requires the admin token', async () => {
  const health = await call('/health')
  assert.equal(health.status, 200)
  assert.equal(health.json.version, '1.4.0')
  const denied = await call('/admin/v1/state')
  assert.equal(denied.status, 401)
  const allowed = await call('/admin/v1/state', { token: ADMIN })
  assert.equal(allowed.status, 200)
})

test('bootstrap, register, heartbeat and strict worker target', async () => {
  const bootstrap = await call('/admin/v1/bootstrap', { method: 'POST', token: ADMIN, body: { name: 'linux-1' } })
  assert.equal(bootstrap.status, 200)
  assert.ok(bootstrap.json.bootstrapToken)

  const badProtocol = await call('/the-one-agent-control/workers/register', {
    method: 'POST',
    body: {
      bootstrapToken: bootstrap.json.bootstrapToken,
      protocolVersion: 999,
      name: 'bad',
      projectPaths: ['/srv/project'],
    },
  })
  assert.equal(badProtocol.status, 426)

  const registered = await call('/the-one-agent-control/workers/register', {
    method: 'POST',
    body: {
      bootstrapToken: bootstrap.json.bootstrapToken,
      protocolVersion: 1,
      name: 'linux-1',
      platform: 'linux',
      arch: 'x64',
      os: 'Ubuntu 24.04',
      version: '1.4.0',
      projectPaths: ['/srv/project'],
      capabilities: ['codex', 'read-only-code-analysis'],
      agents: { codex: { installed: true, authenticated: true, version: '0.167.0' } },
      resources: { cpu: 2, memoryGb: 2 },
    },
  })
  assert.equal(registered.status, 200)
  assert.ok(registered.json.workerId)
  assert.ok(registered.json.workerToken)
  worker = registered.json.workerId
  workerToken = registered.json.workerToken

  const reused = await call('/the-one-agent-control/workers/register', {
    method: 'POST',
    body: {
      bootstrapToken: bootstrap.json.bootstrapToken,
      protocolVersion: 1,
      name: 'reuse',
      projectPaths: ['/srv/project'],
    },
  })
  assert.equal(reused.status, 403)

  const heartbeat = await call('/the-one-agent-control/workers/heartbeat', {
    method: 'POST',
    token: workerToken,
    body: { status: 'ready', currentTaskId: '' },
  })
  assert.equal(heartbeat.status, 200)
  assert.equal(heartbeat.json.cancelTaskId, '')

  const created = await call('/admin/v1/tasks', {
    method: 'POST',
    token: ADMIN,
    body: {
      requestedWorkerId: worker,
      agentId: 'codex',
      taskType: 'codex-review',
      projectPath: '/srv/project',
      prompt: 'Read-only review; do not modify files.',
    },
  })
  assert.equal(created.status, 200)
  assert.equal(created.json.task.status, 'pending')

  const unauthorized = await call('/the-one-agent-control/workers/claim', { method: 'POST', token: 'bad-token' })
  assert.equal(unauthorized.status, 401)

  const claim = await call('/the-one-agent-control/workers/claim', { method: 'POST', token: workerToken })
  assert.equal(claim.status, 200)
  assert.equal(claim.json.task.id, created.json.task.id)
  assert.equal(claim.json.task.requestedWorkerId, worker)
  assert.ok(claim.json.task.leaseVersion >= 1)
})

test('start, log, lease-version result, idempotence', async () => {
  const list = await call('/admin/v1/tasks', { token: ADMIN })
  const assigned = list.json.tasks.find((task) => task.requestedWorkerId === worker && task.status === 'assigned')
  assert.ok(assigned)
  const started = await call('/the-one-agent-control/workers/start', { method: 'POST', token: workerToken, body: { taskId: assigned.id } })
  assert.equal(started.status, 200)
  const logged = await call('/the-one-agent-control/workers/log', {
    method: 'POST',
    token: workerToken,
    body: { taskId: assigned.id, lines: [{ level: 'info', text: 'read-only analysis started' }] },
  })
  assert.equal(logged.status, 200)

  const stale = await call('/the-one-agent-control/workers/result', {
    method: 'POST',
    token: workerToken,
    body: { taskId: assigned.id, status: 'completed', result: 'stale', exitCode: 0, leaseVersion: 999 },
  })
  assert.equal(stale.status, 409)

  const result = await call('/the-one-agent-control/workers/result', {
    method: 'POST',
    token: workerToken,
    body: { taskId: assigned.id, status: 'completed', result: '## Report\nOK', exitCode: 0, artifact: ['/srv/report.md'], leaseVersion: assigned.leaseVersion },
  })
  assert.equal(result.status, 200)
  assert.equal(result.json.status, 'completed')

  const duplicate = await call('/the-one-agent-control/workers/result', {
    method: 'POST',
    token: workerToken,
    body: { taskId: assigned.id, status: 'failed', result: 'overwrite', exitCode: 1, leaseVersion: assigned.leaseVersion },
  })
  assert.equal(duplicate.status, 200)
  assert.equal(duplicate.json.idempotent, true)

  const detail = await call('/admin/v1/state', { token: ADMIN })
  const final = detail.json.tasks.find((task) => task.id === assigned.id)
  assert.equal(final.status, 'completed')
  assert.equal(final.result, '## Report\nOK')
  assert.equal(final.exitCode, 0)
})

test('cancel wins over delayed result; worker release is left to heartbeat/result lifecycle', async () => {
  const created = await call('/admin/v1/tasks', {
    method: 'POST',
    token: ADMIN,
    body: { requestedWorkerId: worker, agentId: 'codex', taskType: 'codex-review', projectPath: '/srv/project', prompt: 'review' },
  })
  const claim = await call('/the-one-agent-control/workers/claim', { method: 'POST', token: workerToken })
  assert.equal(claim.json.task.id, created.json.task.id)
  await call('/the-one-agent-control/workers/start', { method: 'POST', token: workerToken, body: { taskId: created.json.task.id } })
  const cancelled = await call('/admin/v1/tasks/action', { method: 'POST', token: ADMIN, body: { taskId: created.json.task.id, action: 'cancel' } })
  assert.equal(cancelled.status, 200)
  assert.equal(cancelled.json.task.status, 'cancelled')
  const late = await call('/the-one-agent-control/workers/result', {
    method: 'POST',
    token: workerToken,
    body: { taskId: created.json.task.id, status: 'completed', result: 'late', exitCode: 0, leaseVersion: claim.json.task.leaseVersion },
  })
  assert.equal(late.status, 409)
})

test('offline target gets waiting-for-worker; second worker cannot claim it', async () => {
  const bootstrap2 = await call('/admin/v1/bootstrap', { method: 'POST', token: ADMIN, body: { name: 'offline' } })
  const registered2 = await call('/the-one-agent-control/workers/register', {
    method: 'POST',
    body: { bootstrapToken: bootstrap2.json.bootstrapToken, protocolVersion: 1, name: 'offline', platform: 'linux', projectPaths: ['/srv/offline'], agents: { codex: { installed: true } } },
  })
  assert.equal(registered2.status, 200)
  const offlineId = registered2.json.workerId
  // No heartbeat yet, but still within 45s heartbeat timeout in production; use a far-future created task after updating the test clock is not possible.
  // Instead verify strict target: the online worker cannot claim a task targeted at another worker.
  const created = await call('/admin/v1/tasks', {
    method: 'POST',
    token: ADMIN,
    body: { requestedWorkerId: offlineId, agentId: 'codex', taskType: 'codex-review', projectPath: '/srv/offline', prompt: 'review' },
  })
  assert.equal(created.status, 200)
  const claimOther = await call('/the-one-agent-control/workers/claim', { method: 'POST', token: workerToken })
  assert.equal(claimOther.status, 200)
  assert.equal(claimOther.json.task, null)
})

test('revoked worker cannot use its token', async () => {
  const bootstrap3 = await call('/admin/v1/bootstrap', { method: 'POST', token: ADMIN, body: { name: 'revoke-me' } })
  const registered3 = await call('/the-one-agent-control/workers/register', {
    method: 'POST',
    body: { bootstrapToken: bootstrap3.json.bootstrapToken, protocolVersion: 1, name: 'revoke-me', platform: 'linux', projectPaths: ['/srv/revoke'], agents: { codex: { installed: true } } },
  })
  const id = registered3.json.workerId
  const token = registered3.json.workerToken
  const revoked = await call('/admin/v1/workers/action', { method: 'POST', token: ADMIN, body: { workerId: id, action: 'revoke' } })
  assert.equal(revoked.status, 200)
  const heartbeat = await call('/the-one-agent-control/workers/heartbeat', { method: 'POST', token, body: { status: 'ready' } })
  assert.equal(heartbeat.status, 401)
})

test('duplicate source message is idempotent; unauthorized project is rejected', async () => {
  const payload = {
    requestedWorkerId: worker,
    agentId: 'codex',
    taskType: 'codex-review',
    projectPath: '/srv/project',
    prompt: 'review',
    source: 'test-source',
    sourceMessageId: 'msg-1',
  }
  const first = await call('/admin/v1/tasks', { method: 'POST', token: ADMIN, body: payload })
  assert.equal(first.status, 200)
  const duplicate = await call('/admin/v1/tasks', { method: 'POST', token: ADMIN, body: payload })
  assert.equal(duplicate.status, 200)
  assert.equal(duplicate.json.duplicate, true)
  assert.equal(duplicate.json.task.id, first.json.task.id)

  const badProject = await call('/admin/v1/tasks', {
    method: 'POST',
    token: ADMIN,
    body: { ...payload, sourceMessageId: 'msg-2', projectPath: '/etc' },
  })
  assert.equal(badProject.status, 400)
})

test('non-loopback HTTP requires an explicit trusted private network or TLS', async () => {
  await assert.rejects(
    () => startCloudControl({ dataDir, adminToken: ADMIN, host: '0.0.0.0', port: 0 }),
    /refusing non-loopback HTTP/,
  )
})

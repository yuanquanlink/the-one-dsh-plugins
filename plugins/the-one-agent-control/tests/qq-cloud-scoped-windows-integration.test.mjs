import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import http from 'node:http'
import { startCloudControl } from '../cloud/control-service.mjs'

const HOME = mkdtempSync(join(tmpdir(), 'qq-cloud-v152-'))
const WORKSPACE = join(HOME, 'workspace')
mkdirSync(WORKSPACE, { recursive: true })
process.env.USERPROFILE = HOME
process.env.HOME = HOME

const { apply } = await import('../lib/index.js')
const { defaultConfig } = await import('../lib/core.mjs')

const ADMIN = 'test-admin-token-v152-0123456789abcdef'
const WORKER_PROJECT = '/srv/v152-smoke'
const WORKER = 'worker-v152-windows'
const BASE = '/the-one-agent-control'

let service
let base
let workerId
let workerToken
let bridgeToken
let tokenFile
let firstContext
let secondContext

async function cloudApi(path, { method = 'GET', token = '', body } = {}) {
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  const response = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: response.status, json: await response.json().catch(() => ({})) }
}

function request(method, body, url = '/') {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))])
  req.method = method
  req.url = url
  req.headers = {}
  req.socket = { remoteAddress: '127.0.0.1' }
  return req
}
function response() {
  let resolve
  const done = new Promise((res) => { resolve = res })
  return {
    statusCode: 0, body: '',
    writeHead(status) { this.statusCode = status },
    end(chunk) { this.body = chunk === undefined ? '' : String(chunk); resolve(this) },
    get done() { return done },
  }
}
function createPluginContext() {
  const routes = new Map()
  const cleanups = []
  const ctx = {
    logger: { info() {}, warn() {} },
    webServer: {
      getOrigin: () => 'http://127.0.0.1:65100',
      register(route) {
        if (routes.has(route.path)) throw new Error(`duplicate route ${route.path}`)
        routes.set(route.path, route)
        return () => routes.delete(route.path)
      },
    },
    effect(fn) {
      const cleanup = fn()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
      return cleanup
    },
  }
  return { ctx, routes, cleanups }
}
async function call(routes, path, method = 'GET', body) {
  const route = routes.get(path)
  assert.ok(route, `route ${path} exists`)
  const res = response()
  route.handler(request(method, body, path), res)
  await res.done
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null }
}
async function postEvent(routes, event) {
  return call(routes, `${BASE}/mock/qq/event`, 'POST', event)
}
async function outbox(routes) {
  return (await call(routes, `${BASE}/mock/outbox`)).json.outbox
}

test.before(async () => {
  writeFileSync(join(HOME, 'admin.token'), ADMIN)
  service = await startCloudControl({ dataDir: join(HOME, 'cloud'), adminToken: ADMIN, host: '127.0.0.1', port: 0, leaseMs: 60_000 })
  base = `http://127.0.0.1:${service.port}`
  const bootstrap = await cloudApi('/admin/v1/bootstrap', { method: 'POST', token: ADMIN, body: { name: WORKER } })
  const registered = await cloudApi('/the-one-agent-control/workers/register', {
    method: 'POST',
    body: {
      bootstrapToken: bootstrap.json.bootstrapToken,
      protocolVersion: 1,
      name: WORKER,
      platform: 'win32',
      projectPaths: [WORKER_PROJECT],
      capabilities: ['codex', 'read-only-code-analysis'],
      agents: { codex: { installed: true, authenticated: true, version: '0.167.0' } },
    },
  })
  assert.equal(registered.status, 200)
  workerId = registered.json.workerId
  workerToken = registered.json.workerToken
  const client = await cloudApi('/admin/v1/bridge-clients', {
    method: 'POST',
    token: ADMIN,
    body: {
      name: 'windows-v152-bridge',
      targetWorkerIds: [workerId],
      projectPaths: [WORKER_PROJECT],
      taskTypes: ['codex-review'],
      agentIds: ['codex'],
      sourcePrefixes: ['qq'],
      maxRequestsPerMinute: 60,
    },
  })
  assert.equal(client.status, 201)
  bridgeToken = client.json.bridgeToken
  tokenFile = join(HOME, 'bridge.token')
  writeFileSync(tokenFile, bridgeToken, { encoding: 'utf8', mode: 0o600 })
})

test.after(async () => {
  for (const context of [firstContext, secondContext]) {
    if (!context) continue
    for (const cleanup of context.cleanups.reverse()) {
      try { cleanup() } catch { /* ignore */ }
    }
  }
  if (service) await service.close()
  try { rmSync(HOME, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* Windows SQLite temp handle */ }
})

test('V1.5.2 defaults qqCloud disabled and needs no network at import', () => {
  assert.equal(defaultConfig().qqCloud.enabled, false)
})

test('Windows plugin uses a real scoped Bridge token file and local scoped cloud API', async () => {
  firstContext = createPluginContext()
  apply(firstContext.ctx, {
    qq: { transport: 'mock', enabled: true },
    security: { allowedRoots: [WORKSPACE], allowedProjects: [WORKSPACE] },
    qqCloud: {
      enabled: true,
      mode: 'remote',
      smokeProject: WORKER_PROJECT,
      targetWorkerId: workerId,
      bridgeBaseUrl: base,
      bridgeTokenFile: tokenFile,
      bridgeInsecureHttpOrigin: base,
      commandPrefix: '/cloud-review',
      pollMs: 1000,
      maxReplyChars: 800,
    },
  })
  const pairing = await call(firstContext.routes, `${BASE}/pairing`, 'POST', {})
  assert.equal(pairing.status, 200)
  const paired = await postEvent(firstContext.routes, {
    post_type: 'message', message_type: 'private', message_id: 'v152-pair', user_id: '10001', self_id: '20002',
    raw_message: `/pair ${pairing.json.code}`,
  })
  assert.equal(paired.status, 200)

  const accepted = await postEvent(firstContext.routes, {
    post_type: 'message', message_type: 'private', message_id: 'v152-cloud-1', user_id: '10001', self_id: '20002',
    raw_message: '/cloud-review verify Windows scoped bridge',
  })
  assert.equal(accepted.status, 200)
  assert.equal(accepted.json.cloud, 'accepted')

  const state = await cloudApi('/admin/v1/state', { token: ADMIN })
  assert.equal(state.status, 200)
  const cloudTask = state.json.tasks.find((task) => task.sourceMessageId === 'qq:10001:v152-cloud-1')
  assert.ok(cloudTask)
  assert.equal(cloudTask.requestedWorkerId, workerId)
  assert.equal(cloudTask.projectPath, WORKER_PROJECT)
  assert.equal(cloudTask.taskType, 'codex-review')

  const claim = await cloudApi('/the-one-agent-control/workers/claim', { method: 'POST', token: workerToken, body: {} })
  assert.equal(claim.status, 200)
  assert.equal(claim.json.task.id, cloudTask.id)
  const started = await cloudApi('/the-one-agent-control/workers/start', { method: 'POST', token: workerToken, body: { taskId: cloudTask.id } })
  assert.equal(started.status, 200)
  const completed = await cloudApi('/the-one-agent-control/workers/result', {
    method: 'POST', token: workerToken,
    body: { taskId: cloudTask.id, status: 'completed', result: 'Windows scoped bridge report', exitCode: 0, leaseVersion: claim.json.task.leaseVersion },
  })
  assert.equal(completed.status, 200)

  const beforePoll = (await outbox(firstContext.routes)).length
  const poll = await call(firstContext.routes, `${BASE}/qq-cloud/poll`, 'POST', {})
  assert.equal(poll.status, 200)
  const messages = (await outbox(firstContext.routes)).slice(beforePoll)
  assert.ok(messages.some((message) => /Windows scoped bridge report/.test(message.text)))

  const finalState = await cloudApi('/admin/v1/state', { token: ADMIN })
  const finalTask = finalState.json.tasks.find((task) => task.id === cloudTask.id)
  assert.equal(finalTask.status, 'completed')
})

test('Windows plugin restores its association and completes after a restart', async () => {
  const created = await postEvent(firstContext.routes, {
    post_type: 'message', message_type: 'private', message_id: 'v152-restart', user_id: '10001', self_id: '20002',
    raw_message: '/cloud-review survive a plugin restart',
  })
  assert.equal(created.status, 200)
  assert.equal(created.json.cloud, 'accepted')
  const stateBefore = await cloudApi('/admin/v1/state', { token: ADMIN })
  const pendingTask = stateBefore.json.tasks.find((task) => task.sourceMessageId === 'qq:10001:v152-restart')
  assert.ok(pendingTask)
  for (const cleanup of firstContext.cleanups.reverse()) {
    try { cleanup() } catch { /* ignore */ }
  }
  firstContext = null

  const restart = createPluginContext()
  apply(restart.ctx, {
    qq: { transport: 'mock', enabled: true },
    security: { allowedRoots: [WORKSPACE], allowedProjects: [WORKSPACE] },
    qqCloud: {
      enabled: true,
      mode: 'remote',
      smokeProject: WORKER_PROJECT,
      targetWorkerId: workerId,
      bridgeBaseUrl: base,
      bridgeTokenFile: tokenFile,
      bridgeInsecureHttpOrigin: base,
      commandPrefix: '/cloud-review',
      pollMs: 1000,
      maxReplyChars: 800,
    },
  })
  const restoredState = await call(restart.routes, `${BASE}/state`)
  assert.equal(restoredState.json.qqCloud.detail, 'ready')
  const claim = await cloudApi('/the-one-agent-control/workers/claim', { method: 'POST', token: workerToken, body: {} })
  assert.equal(claim.status, 200)
  assert.equal(claim.json.task.id, pendingTask.id)
  await cloudApi('/the-one-agent-control/workers/start', { method: 'POST', token: workerToken, body: { taskId: pendingTask.id } })
  await cloudApi('/the-one-agent-control/workers/result', {
    method: 'POST', token: workerToken,
    body: { taskId: pendingTask.id, status: 'completed', result: 'restart recovery report', exitCode: 0, leaseVersion: claim.json.task.leaseVersion },
  })
  const before = (await outbox(restart.routes)).length
  await call(restart.routes, `${BASE}/qq-cloud/poll`, 'POST', {})
  const after = (await outbox(restart.routes)).slice(before)
  assert.ok(after.some((message) => /restart recovery report/.test(message.text)))
  firstContext = restart
})

test('emergency stop blocks owner /cloud-review before the scoped bridge creates any task', async () => {
  const stop = await postEvent(firstContext.routes, {
    post_type: 'message', message_type: 'private', message_id: 'v152-stop', user_id: '10001', self_id: '20002',
    raw_message: '/stop',
  })
  assert.equal(stop.status, 200)
  assert.equal(stop.json.emergencyStop, true)
  const before = await cloudApi('/admin/v1/state', { token: ADMIN })
  const createsBefore = before.json.audit.filter((entry) => entry.kind === 'bridge-task-created').length
  let bridgeCreateRequests = 0
  const originalRequest = http.request
  http.request = function countingRequest(options, ...args) {
    if (options?.method === 'POST' && options?.path === '/bridge/v1/tasks') bridgeCreateRequests += 1
    return originalRequest.call(this, options, ...args)
  }
  let blocked
  try {
    blocked = await postEvent(firstContext.routes, {
      post_type: 'message', message_type: 'private', message_id: 'v152-emergency-cloud', user_id: '10001', self_id: '20002',
      raw_message: '/cloud-review must not reach the cloud during emergency stop',
    })
  } finally {
    http.request = originalRequest
  }
  assert.equal(blocked.status, 200)
  assert.equal(blocked.json.blocked, 'emergency-stop')
  assert.equal(Object.prototype.hasOwnProperty.call(blocked.json, 'cloud'), false)
  assert.equal(bridgeCreateRequests, 0)
  const after = await cloudApi('/admin/v1/state', { token: ADMIN })
  const createsAfter = after.json.audit.filter((entry) => entry.kind === 'bridge-task-created').length
  assert.equal(createsAfter, createsBefore)
})

test('emergency stop cancels a committed task whose create response has not returned', { timeout: 5000 }, async () => {
  const routes = firstContext.routes
  assert.equal((await call(routes, `${BASE}/emergency`, 'POST', { confirm: true, enabled: false })).json.emergencyStop, false)
  let committed
  let release
  const observed = new Promise((resolve) => { committed = resolve })
  const responseGate = new Promise((resolve) => { release = resolve })
  let createRequests = 0
  const originalRequest = http.request
  http.request = function holdCreateResponse(options, onResponse) {
    if (options?.method !== 'POST' || options?.path !== '/bridge/v1/tasks') return originalRequest.apply(this, arguments)
    createRequests += 1
    return originalRequest.call(this, options, (res) => {
      committed(res.statusCode)
      void responseGate.then(() => onResponse(res))
    })
  }
  const event = (messageId) => ({ post_type: 'message', message_type: 'private', message_id: messageId, user_id: '10001', self_id: '20002', raw_message: '/cloud-review isolated in-flight submission' })
  const submitting = postEvent(routes, event('v152-in-flight'))
  try {
    assert.equal(await observed, 201)
    const stop = await call(routes, `${BASE}/emergency`, 'POST', { confirm: true, enabled: true })
    assert.equal(stop.json.emergencyStop, true)
    const staleConfig = await call(routes, `${BASE}/config`, 'POST', { config: { emergencyStop: false } })
    assert.equal(staleConfig.json.config.emergencyStop, true)
    const blocked = await postEvent(routes, event('v152-in-flight-blocked'))
    assert.equal(blocked.json.blocked, 'emergency-stop')
    // Resuming cannot clear a cancellation already requested for this create.
    assert.equal((await call(routes, `${BASE}/emergency`, 'POST', { confirm: true, enabled: false })).json.emergencyStop, false)
    release()
    const returned = await submitting
    assert.equal(returned.json.cloud, 'cancelled')
    const task = await cloudApi(`/bridge/v1/tasks/${returned.json.cloudTaskId}`, { token: bridgeToken })
    assert.equal(task.json.task.status, 'cancelled')
    assert.equal(createRequests, 1)
    assert.ok(!(await outbox(routes)).some((message) => message.taskId === returned.json.cloudTaskId && /已接收/.test(message.text)))
    await call(routes, `${BASE}/emergency`, 'POST', { confirm: true, enabled: true })
  } finally {
    release()
    http.request = originalRequest
    await submitting
  }
})

test('disabled qqCloud creates no cloud requests even when credentials are configured', async () => {
  secondContext = createPluginContext()
  apply(secondContext.ctx, {
    qq: { transport: 'mock', enabled: true },
    security: { allowedRoots: [WORKSPACE], allowedProjects: [WORKSPACE] },
    qqCloud: {
      enabled: false,
      mode: 'remote',
      smokeProject: WORKER_PROJECT,
      targetWorkerId: workerId,
      bridgeBaseUrl: base,
      bridgeTokenFile: tokenFile,
      bridgeInsecureHttpOrigin: base,
      commandPrefix: '/cloud-review',
    },
  })
  const stateBefore = await cloudApi('/admin/v1/state', { token: ADMIN })
  const countBefore = stateBefore.json.tasks.length
  const result = await postEvent(secondContext.routes, {
    post_type: 'message', message_type: 'private', message_id: 'v152-disabled', user_id: '10001', self_id: '20002',
    raw_message: '/cloud-review disabled must stay local',
  })
  assert.equal(result.status, 200)
  assert.equal(Object.prototype.hasOwnProperty.call(result.json, 'cloud'), false)
  const stateAfter = await cloudApi('/admin/v1/state', { token: ADMIN })
  assert.equal(stateAfter.json.tasks.length, countBefore)
})

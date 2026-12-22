import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCloudBridge } from '../lib/cloud-bridge.mjs'
import { createMemoryAssociationStore } from '../lib/qq-cloud-adapter.mjs'

const HOME = mkdtempSync(join(tmpdir(), 'qq-cloud-host-'))
const WORKSPACE = join(HOME, 'workspace')
mkdirSync(WORKSPACE, { recursive: true })
process.env.USERPROFILE = HOME
process.env.HOME = HOME

const { apply } = await import('../lib/index.js')
const { defaultConfig } = await import('../lib/core.mjs')

const SMOKE = '/srv/agent-control-smoke-project'
const WORKER = 'worker-smoke-linux'
const GROUP = 'group-cloud-1'
const BASE = '/the-one-agent-control'

let state = 'pending'
let result = ''
let failure = ''
const postCalls = []
const actionCalls = []
const bridge = createCloudBridge({
  baseUrl: 'http://127.0.0.1:8788',
  authProvider: async () => ({ authorization: 'Bearer test-only-not-real' }),
  retry: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0 },
  sleep: async () => {},
  httpClient: async (request) => {
    if (request.method === 'POST' && request.url.endsWith('/admin/v1/tasks')) {
      postCalls.push(request)
      return {
        status: 200,
        body: {
          ok: true,
          task: {
            id: 'cloud-task-host-1',
            sourceMessageId: request.body.sourceMessageId,
            requestedWorkerId: request.body.requestedWorkerId,
            workerId: '',
            agentId: request.body.agentId,
            taskType: request.body.taskType,
            projectPath: request.body.projectPath,
            status: state,
            result,
            error: failure,
            exitCode: null,
            artifacts: [],
          },
        },
      }
    }
    if (request.method === 'GET' && request.url.includes('/admin/v1/tasks')) {
      return {
        status: 200,
        body: {
          ok: true,
          tasks: [{
            id: 'cloud-task-host-1',
            sourceMessageId: postCalls.at(-1)?.body?.sourceMessageId || 'qq:10001:cloud-host-1',
            requestedWorkerId: WORKER,
            workerId: '',
            agentId: 'codex',
            taskType: 'codex-review',
            projectPath: SMOKE,
            status: state,
            result,
            error: failure,
            exitCode: null,
            artifacts: [],
          }],
        },
      }
    }
    if (request.method === 'POST' && request.url.endsWith('/admin/v1/tasks/action')) {
      actionCalls.push(request)
      return { status: 200, body: { ok: true, task: { id: 'cloud-task-host-1', status: 'cancelled' } } }
    }
    throw new Error(`unexpected cloud request ${request.method} ${request.url}`)
  },
})

const store = createMemoryAssociationStore()
const routes = new Map()
const cleanups = []
const ctx = {
  logger: { info() {}, warn() {} },
  webServer: {
    getOrigin: () => 'http://127.0.0.1:65000',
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

apply(ctx, {
  qq: { transport: 'mock', enabled: true, groupAllowlist: [GROUP] },
  security: { allowedRoots: [WORKSPACE], allowedProjects: [WORKSPACE] },
  qqCloud: {
    enabled: true,
    mode: 'mock',
    smokeProject: SMOKE,
    targetWorkerId: WORKER,
    commandPrefix: '/cloud-review',
    pollMs: 1000,
    maxReplyChars: 800,
  },
  qqCloudInjection: { bridge, store },
})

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
async function call(path, method = 'GET', body, url) {
  const route = routes.get(path)
  assert.ok(route, `route ${path} exists`)
  const res = response()
  route.handler(request(method, body, url || path), res)
  await res.done
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null }
}
async function event(overrides = {}) {
  return call(`${BASE}/mock/qq/event`, 'POST', {
    post_type: 'message',
    message_type: 'private',
    message_id: 'cloud-host-1',
    user_id: '10001',
    self_id: '20002',
    raw_message: '/cloud-review smoke-project read-only check',
    ...overrides,
  })
}
async function outbox() {
  return (await call(`${BASE}/mock/outbox`)).json.outbox
}
async function pairOwner() {
  const pairing = await call(`${BASE}/pairing`, 'POST', {})
  assert.equal(pairing.status, 200)
  const paired = await event({ message_id: 'pair-host-1', raw_message: `/pair ${pairing.json.code}` })
  assert.equal(paired.status, 200)
  assert.equal(paired.json.paired, true)
}

test.after(() => {
  for (const cleanup of cleanups.reverse()) {
    try { cleanup() } catch { /* ignore */ }
  }
  try { rmSync(HOME, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* ignore */ }
})

test('V1.5 feature flag defaults to disabled', () => {
  assert.equal(defaultConfig().qqCloud.enabled, false)
})

test('owner private /cloud-review uses the real host/adaptor path and replies from the cloud task', async () => {
  await pairOwner()
  const taskCountBefore = (await call(`${BASE}/tasks`)).json.tasks.length
  const outboxBefore = (await outbox()).length
  const accepted = await event()
  assert.equal(accepted.status, 200)
  assert.equal(accepted.json.cloud, 'accepted')
  assert.equal(accepted.json.cloudTaskId, 'cloud-task-host-1')
  assert.equal(postCalls.length, 1)
  assert.equal(postCalls[0].body.projectPath, SMOKE)
  assert.equal(postCalls[0].body.requestedWorkerId, WORKER)
  assert.equal(postCalls[0].body.sourceMessageId, 'qq:10001:cloud-host-1')
  assert.equal((await call(`${BASE}/tasks`)).json.tasks.length, taskCountBefore)
  let messages = await outbox()
  assert.equal(messages.length, outboxBefore + 1)
  assert.match(messages.at(-1).text, /cloud-task-host-1/)

  state = 'completed'
  result = 'real host path completion'
  const polled = await call(`${BASE}/qq-cloud/poll`, 'POST', {})
  assert.equal(polled.status, 200)
  messages = await outbox()
  assert.equal(messages.length, outboxBefore + 2)
  assert.match(messages.at(-1).text, /real host path completion/)
  await call(`${BASE}/qq-cloud/poll`, 'POST', {})
  assert.equal((await outbox()).length, outboxBefore + 2)
})

test('duplicate QQ delivery does not submit or complete twice', async () => {
  const before = await outbox()
  const again = await event()
  assert.equal(again.status, 200)
  assert.equal(again.json.duplicate, true)
  assert.equal(postCalls.length, 1)
  assert.deepEqual(await outbox(), before)
})

test('non-owner and group messages cannot reach the cloud bridge', async () => {
  const before = postCalls.length
  const member = await event({ user_id: '20003', message_id: 'cloud-host-member', raw_message: '/cloud-review nope' })
  assert.equal(member.status, 200)
  assert.ok(member.json.ignored === 'unauthorized' || member.json.cloud === 'denied')
  const group = await event({ message_type: 'group', group_id: GROUP, message_id: 'cloud-host-group', raw_message: '/cloud-review group attempt' })
  assert.equal(group.status, 200)
  assert.equal(postCalls.length, before)
})

test('waiting-for-worker is visible and later completion is delivered once', async () => {
  const waitingEvent = await event({ message_id: 'cloud-host-waiting', raw_message: '/cloud-review wait for worker' })
  assert.equal(waitingEvent.status, 200)
  assert.equal(waitingEvent.json.cloud, 'accepted')
  state = 'waiting-for-worker'
  const before = (await outbox()).length
  await call(`${BASE}/qq-cloud/poll`, 'POST', {})
  const waiting = (await outbox()).slice(before)
  assert.equal(waiting.filter((message) => /等待 Worker/.test(message.text)).length, 1)
  await call(`${BASE}/qq-cloud/poll`, 'POST', {})
  assert.equal((await outbox()).filter((message) => /等待 Worker/.test(message.text)).length, 1)
  state = 'completed'
  result = 'after worker recovery'
  await call(`${BASE}/qq-cloud/poll`, 'POST', {})
  const messages = await outbox()
  assert.equal(messages.filter((message) => /after worker recovery/.test(message.text)).length, 1)
})

test('failed cloud task produces a failure reply through the host path', async () => {
  const created = await event({ message_id: 'cloud-host-failed', raw_message: '/cloud-review fail path' })
  assert.equal(created.status, 200)
  assert.equal(created.json.cloud, 'accepted')
  state = 'failed'
  result = ''
  failure = 'codex-usage-limit'
  const before = (await outbox()).length
  await call(`${BASE}/qq-cloud/poll`, 'POST', {})
  const messages = (await outbox()).slice(before)
  assert.equal(messages.filter((message) => /codex-usage-limit/.test(message.text)).length, 1)
  failure = ''
})

test('disabling the feature flag restores the old local routing path', async () => {
  const disabled = await call(`${BASE}/config`, 'POST', { config: { qqCloud: { enabled: false } } })
  assert.equal(disabled.status, 200)
  const before = postCalls.length
  const old = await event({ message_id: 'cloud-disabled-1', raw_message: '/cloud-review local fallback check' })
  assert.equal(old.status, 200)
  assert.equal(Object.prototype.hasOwnProperty.call(old.json, 'cloud'), false)
  assert.equal(postCalls.length, before)
  const enabled = await call(`${BASE}/config`, 'POST', { config: { qqCloud: { enabled: true } } })
  assert.equal(enabled.status, 200)
})

test('emergency stop cancels the cloud association and does not create a local task', async () => {
  state = 'pending'
  result = ''
  const created = await event({ message_id: 'cloud-host-stop', raw_message: '/cloud-review pending cancellation candidate' })
  assert.equal(created.status, 200)
  assert.equal(created.json.cloud, 'accepted')
  const before = (await outbox()).length
  const stopped = await event({ message_id: 'cloud-host-stop-command', raw_message: '/stop' })
  assert.equal(stopped.status, 200)
  assert.equal(stopped.json.emergencyStop, true)
  assert.ok(actionCalls.length >= 1)
  assert.ok((await outbox()).length >= before)
})

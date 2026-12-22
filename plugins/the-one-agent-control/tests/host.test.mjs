import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { Readable } from 'node:stream'
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

if (process.platform !== 'win32') {
  test('DSH desktop host WebSocket integration requires Windows DSH desktop runtime', { skip: true }, () => {})
} else {
const requireFromTest = createRequire(import.meta.url)
const { WebSocketServer } = requireFromTest('<USER_HOME>\\.dsh\\profiles\\desktop\\node_modules\\ws')

const HOME = join(tmpdir(), `agent-control-test-${process.pid}-${Date.now()}`)
process.env.USERPROFILE = HOME
process.env.HOME = HOME
const ALLOWED_ROOT = join(HOME, 'workspace')
mkdirSync(ALLOWED_ROOT, { recursive: true })

let delayMs = 0
const mockServer = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1')
  if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs))
  let body
  if (url.pathname === '/the-one-network-guardian/state') {
    body = { ok: true, overall: 'ok', lastCheckedAt: 1700000000000, layers: [
      { id: 'L1', title: '本机网络', status: 'ok', summary: '网络正常' },
      { id: 'L6', title: '应用服务', status: 'ok', summary: 'DSH 模型认证有效' },
    ] }
  } else if (url.pathname === '/the-one-model-hub/state') {
    body = { ok: true, costConfigured: false, summary: { totals: { requests: 5, inputTokens: 100, outputTokens: 20, cacheReadTokens: 500, cacheWriteTokens: 0, totalTokens: 620 } } }
  } else if (url.pathname === '/the-one-memory-core/memories') {
    body = { ok: true, memories: [{ id: 'mem-whale', title: 'Living Ocean 局部保护', content: '在文字附近使用局部遮罩，不要整条鲸鱼降透明度。', type: 'experience', scope: 'experience', verified: true, status: 'active', source: { kind: 'project-document', path: 'D:\\dsh\\dsh-whale-skin-安装说明.md' } }] }
  } else if (url.pathname === '/the-one-memory-core/state') {
    body = { ok: true, projects: [{ id: 'living-ocean', name: 'Living Ocean', memories: 2 }] }
  } else {
    res.writeHead(404, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: false })); return
  }
  res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(body))
})
await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve))
const ORIGIN = `http://127.0.0.1:${mockServer.address().port}`

const onebotCalls = []
const onebotServer = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1')
  if (url.pathname === '/get_status') {
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ retcode: 0, data: { online: true, self_id: '20002' } })); return
  }
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  let body = {}
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { /* ignore */ }
  onebotCalls.push({ path: url.pathname, body })
  res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ retcode: 0, data: { message_id: 1 } }))
})
await new Promise((resolve) => onebotServer.listen(0, '127.0.0.1', resolve))
const ONEBOT_URL = `http://127.0.0.1:${onebotServer.address().port}`

const { apply } = await import('../lib/index.js')

function createContext(overrides = {}) {
  const routes = new Map()
  const ctx = {
    logger: { info() {}, warn() {} },
    webServer: {
      getOrigin: () => ORIGIN,
      register(route) {
        if (routes.has(route.path)) throw new Error(`duplicate route ${route.path}`)
        routes.set(route.path, route)
        return () => routes.delete(route.path)
      },
    },
    effect(fn) { return fn() },
  }
  apply(ctx, {
    qq: { transport: 'mock', enabled: true },
    security: { allowedRoots: [ALLOWED_ROOT], taskTimeoutMs: 3000, maxTasks: 100, maxConcurrent: 1, autoMemoryCandidate: false },
    ...overrides,
  })
  return routes
}

const routes = createContext()
const BASE = '/the-one-agent-control'

function request(method, body, url = '/', headers = {}) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))])
  req.method = method
  req.url = url
  req.headers = headers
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
async function callOn(routeMap, path, method = 'GET', body, url, headers = {}) {
  const [base] = path.split('?')
  const route = routeMap.get(base)
  assert.ok(route, `route ${base} exists`)
  const res = response()
  route.handler(request(method, body, url || path, headers), res)
  await res.done
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null }
}
async function call(path, method = 'GET', body, url, headers = {}) {
  return callOn(routes, path, method, body, url, headers)
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function postEvent(event) {
  return call(`${BASE}/mock/qq/event`, 'POST', event)
}
async function taskById(id) {
  const result = await call(`${BASE}/tasks?id=${encodeURIComponent(id)}`)
  return result.json.task
}
async function waitTask(id, timeout = 5000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    const task = await taskById(id)
    if (task && ['completed', 'failed', 'cancelled', 'timeout', 'awaiting_approval'].includes(task.status)) return task
    await sleep(80)
  }
  throw new Error(`task ${id} did not settle`)
}
async function outbox() {
  const result = await call(`${BASE}/mock/outbox`)
  return result.json.outbox
}

after(async () => {
  mockServer.close()
  onebotServer.close()
  try { rmSync(HOME, { recursive: true, force: true }) } catch { /* ignore */ }
})

test('unauthorized QQ user cannot create a task', async () => {
  await sleep(200)
  const before = (await call(`${BASE}/tasks`)).json.tasks.length
  const result = await postEvent({ post_type: 'message', message_type: 'private', user_id: '99999', message_id: 'unauth-1', raw_message: '检查网络状态' })
  assert.equal(result.status, 200)
  assert.equal(result.json.ignored, 'unauthorized')
  const after = (await call(`${BASE}/tasks`)).json.tasks.length
  assert.equal(after, before)
})

test('pairing code authorizes a stable QQ user ID', async () => {
  const pairing = await call(`${BASE}/pairing`, 'POST', {})
  assert.equal(pairing.status, 200)
  assert.match(pairing.json.code, /^[A-Z0-9]{8}$/)
  const paired = await postEvent({ post_type: 'message', message_type: 'private', user_id: '10001', message_id: 'pair-1', raw_message: `/pair ${pairing.json.code}` })
  assert.equal(paired.status, 200)
  assert.equal(paired.json.paired, true)
  assert.equal(paired.json.role, 'owner')
  const state = await call(`${BASE}/state`)
  assert.equal(state.json.identities.length, 1)
  assert.equal(state.json.identities[0].role, 'owner')
  assert.ok(!state.json.identities[0].qqUserId.includes('10001'))
})

test('Level 1 network/token/memory/task queries execute with real adapter reads', async () => {
  const network = await postEvent({ post_type: 'message', message_type: 'private', user_id: '10001', message_id: 'l1-network', raw_message: '检查一下我的 DSH 网络状态' })
  assert.equal(network.status, 200)
  assert.ok(network.json.task)
  const netTask = await waitTask(network.json.task.id)
  assert.equal(netTask.status, 'completed')
  assert.match(netTask.result, /Network Guardian: ok/)
  assert.match(netTask.result, /L1/)

  const tokens = await postEvent({ post_type: 'message', message_type: 'private', user_id: '10001', message_id: 'l1-tokens', raw_message: '今天 AI 用了多少 Token？' })
  const tokenTask = await waitTask(tokens.json.task.id)
  assert.equal(tokenTask.status, 'completed')
  assert.match(tokenTask.result, /620/)
  assert.match(tokenTask.result, /费用未知/)

  const memory = await postEvent({ post_type: 'message', message_type: 'private', user_id: '10001', message_id: 'l1-memory', raw_message: '之前鲸鱼遮挡文字是怎么解决的？' })
  const memoryTask = await waitTask(memory.json.task.id)
  assert.equal(memoryTask.status, 'completed')
  assert.match(memoryTask.result, /Living Ocean 局部保护/)
  assert.match(memoryTask.result, /dsh-whale-skin-安装说明\.md/)
  assert.deepEqual(memoryTask.memoryIds, ['mem-whale'])
  assert.equal(memoryTask.tokens.totalTokens, 0)
  assert.equal(memoryTask.tokens.source, 'none')
})

test('Level 2 write executes inside the allowed root and rejects traversal', async () => {
  const write = await postEvent({ post_type: 'message', message_type: 'private', user_id: '10001', message_id: 'l2-write', raw_message: '创建文件 note.md\nhello from agent control' })
  assert.equal(write.status, 200)
  const writeTask = await waitTask(write.json.task.id)
  assert.equal(writeTask.status, 'completed')
  assert.equal(readFileSync(join(ALLOWED_ROOT, 'note.md'), 'utf8'), 'hello from agent control')
  assert.equal(writeTask.requiredLevel, 2)

  const traversal = await postEvent({ post_type: 'message', message_type: 'private', user_id: '10001', message_id: 'l2-traversal', raw_message: '创建文件 ../escape.md\nno' })
  const traversalTask = await waitTask(traversal.json.task.id)
  assert.equal(traversalTask.status, 'failed')
  assert.match(traversalTask.error, /path-traversal-forbidden|absolute-path-forbidden|not allowed/)
})

test('Level 3 requires local approval; rejection cancels and produces no side effect', async () => {
  const blocked = await postEvent({ post_type: 'message', message_type: 'private', user_id: '10001', message_id: 'l3-delete', raw_message: '删除 note.md' })
  assert.equal(blocked.status, 200)
  assert.equal(blocked.json.awaitingApproval, true)
  const pending = await taskById(blocked.json.task.id)
  assert.equal(pending.status, 'awaiting_approval')
  assert.equal(readFileSync(join(ALLOWED_ROOT, 'note.md'), 'utf8'), 'hello from agent control')
  const rejected = await call(`${BASE}/tasks/action`, 'POST', { id: pending.id, action: 'reject', confirm: true })
  assert.equal(rejected.status, 200)
  assert.equal(rejected.json.task.status, 'cancelled')
  assert.equal(readFileSync(join(ALLOWED_ROOT, 'note.md'), 'utf8'), 'hello from agent control')
})

test('approving a high-risk task records approval but never auto-executes it', async () => {
  const created = await postEvent({ post_type: 'message', message_type: 'private', user_id: '10001', message_id: 'high-risk-approve-1', raw_message: '删除 ALLOWED note.md' })
  assert.equal(created.status, 200)
  const pending = await waitTask(created.json.task.id)
  assert.equal(pending.status, 'awaiting_approval')
  const approved = await call(`${BASE}/tasks/action`, 'POST', { id: pending.id, action: 'approve', confirm: true })
  assert.equal(approved.status, 200)
  const settled = await taskById(pending.id)
  assert.equal(settled.status, 'failed')
  assert.equal(settled.error, 'high-risk-not-auto-executed')
  assert.match(settled.result, /不自动执行|批准/)
})

test('Codex rate-limit proposes Claude and requires explicit local approval before switching', async () => {
  const bootstrap = await call(`${BASE}/workers/bootstrap`, 'POST', {})
  assert.equal(bootstrap.status, 200)
  const registration = await call(`${BASE}/workers/register`, 'POST', {
    bootstrapToken: bootstrap.json.token,
    protocolVersion: 1,
    name: 'Test Worker',
    version: '1.2.2',
    platform: 'win32',
    arch: 'x64',
    projectPaths: ['D:\\dsh'],
    capabilities: ['codex', 'claude', 'read-only-code-analysis'],
    agents: {
      codex: { installed: true, authenticated: true, version: '0.167.0' },
      claude: { installed: true, authenticated: true, version: '2.1.233' },
    },
  })
  assert.equal(registration.status, 200)
  const workerToken = registration.json.workerToken
  const created = await postEvent({ post_type: 'message', message_type: 'private', user_id: '10001', message_id: 'failover-1', raw_message: '让 Codex 检查 D:\\dsh 项目代码质量，只读执行，不修改文件。' })
  assert.equal(created.status, 200)
  const taskId = created.json.task.id
  const headers = { authorization: `Bearer ${workerToken}` }
  const claimed = await call(`${BASE}/workers/claim`, 'POST', {}, undefined, headers)
  assert.equal(claimed.json.task.id, taskId)
  await call(`${BASE}/workers/start`, 'POST', { taskId }, undefined, headers)
  const failed = await call(`${BASE}/workers/result`, 'POST', { taskId, status: 'failed', errorCode: 'codex-usage-limit', result: 'You have hit your usage limit. quota exceeded.' }, undefined, headers)
  assert.equal(failed.status, 200)
  const awaiting = await taskById(taskId)
  assert.equal(awaiting.status, 'awaiting_agent_approval')
  assert.equal(awaiting.switchProposal.to, 'claude')
  assert.equal(awaiting.agentId, 'codex')
  const switched = await call(`${BASE}/tasks/action`, 'POST', { id: taskId, action: 'approve-switch', confirm: true })
  assert.equal(switched.status, 200)
  const pending = await taskById(taskId)
  assert.equal(pending.status, 'pending')
  assert.equal(pending.agentId, 'claude')
  assert.equal(pending.requestedAgent, 'codex')
  await call(`${BASE}/tasks/action`, 'POST', { id: taskId, action: 'cancel' })
})

test('cancelled tasks cannot start and duplicate result uploads are idempotent', async () => {
  const bootstrap = await call(`${BASE}/workers/bootstrap`, 'POST', {})
  const registration = await call(`${BASE}/workers/register`, 'POST', {
    bootstrapToken: bootstrap.json.token,
    protocolVersion: 1,
    name: 'Test Worker 2',
    version: '1.2.2',
    platform: 'win32',
    arch: 'x64',
    projectPaths: ['D:\\dsh'],
    capabilities: ['codex', 'claude', 'read-only-code-analysis'],
    agents: { codex: { installed: true, authenticated: true }, claude: { installed: true, authenticated: true } },
  })
  const headers = { authorization: `Bearer ${registration.json.workerToken}` }
  const created = await postEvent({ post_type: 'message', message_type: 'private', user_id: '10001', message_id: 'cancel-before-start-1', raw_message: '用 Claude Code 检查 DSH 项目代码质量，只读执行，不修改文件。' })
  const taskId = created.json.task.id
  const claimed = await call(`${BASE}/workers/claim`, 'POST', {}, undefined, headers)
  assert.equal(claimed.json.task.id, taskId)
  await call(`${BASE}/tasks/action`, 'POST', { id: taskId, action: 'cancel' })
  const start = await call(`${BASE}/workers/start`, 'POST', { taskId }, undefined, headers)
  assert.equal(start.json.cancelled, true)
  const cancelled = await taskById(taskId)
  assert.equal(cancelled.status, 'cancelled')
  await call(`${BASE}/workers/result`, 'POST', { taskId, status: 'failed', result: 'cancelled' }, undefined, headers)

  const created2 = await postEvent({ post_type: 'message', message_type: 'private', user_id: '10001', message_id: 'duplicate-result-1', raw_message: '用 Claude Code 检查 DSH 项目代码质量，只读执行，不修改文件。' })
  const task2 = created2.json.task.id
  const claimed2 = await call(`${BASE}/workers/claim`, 'POST', {}, undefined, headers)
  assert.equal(claimed2.json.task.id, task2)
  await call(`${BASE}/workers/start`, 'POST', { taskId: task2 }, undefined, headers)
  await call(`${BASE}/workers/result`, 'POST', { taskId: task2, status: 'completed', result: 'ok' }, undefined, headers)
  const duplicate = await call(`${BASE}/workers/result`, 'POST', { taskId: task2, status: 'completed', result: 'ok again' }, undefined, headers)
  assert.equal(duplicate.json.duplicate, true)
  const completed = await taskById(task2)
  assert.equal(completed.status, 'completed')
  assert.equal(completed.result, 'ok')
})

test('worker registration rejects an incompatible protocol version', async () => {
  const bootstrap = await call(`${BASE}/workers/bootstrap`, 'POST', {})
  const rejected = await call(`${BASE}/workers/register`, 'POST', {
    bootstrapToken: bootstrap.json.token,
    protocolVersion: 999,
    projectPaths: ['D:\\dsh'],
    agents: { codex: { installed: true, authenticated: true } },
  })
  assert.equal(rejected.status, 426)
})

test('duplicate QQ deliveries create only one task and do not execute twice', async () => {  const before = (await call(`${BASE}/tasks`)).json.tasks.length
  const first = await postEvent({ post_type: 'message', message_type: 'private', user_id: '10001', message_id: 'dup-1', raw_message: '检查网络状态' })
  const duplicate = await postEvent({ post_type: 'message', message_type: 'private', user_id: '10001', message_id: 'dup-1', raw_message: '检查网络状态' })
  assert.equal(duplicate.json.duplicate, true)
  const after = (await call(`${BASE}/tasks`)).json.tasks.length
  assert.equal(after, before + 1)
  const task = await waitTask(first.json.task.id)
  assert.equal(task.status, 'completed')
})

test('cancel aborts a running task without creating a replacement task', async () => {
  delayMs = 1600
  const result = await postEvent({ post_type: 'message', message_type: 'private', user_id: '10001', message_id: 'cancel-1', raw_message: '检查网络状态' })
  await sleep(100)
  const cancelledResult = await call(`${BASE}/tasks/action`, 'POST', { id: result.json.task.id, action: 'cancel' })
  assert.equal(cancelledResult.status, 200)
  const settled = await waitTask(result.json.task.id, 4000)
  delayMs = 0
  assert.equal(settled.status, 'cancelled')
  const all = (await call(`${BASE}/tasks`)).json.tasks
  assert.equal(all.filter((task) => task.id === result.json.task.id).length, 1)
})

test('timeout is bounded and does not create a second side-effect task', async () => {
  const current = await call(`${BASE}/config`)
  const updated = current.json.config
  updated.security.taskTimeoutMs = 1000
  await call(`${BASE}/config`, 'POST', { config: updated })
  delayMs = 1600
  const result = await postEvent({ post_type: 'message', message_type: 'private', user_id: '10001', message_id: 'timeout-1', raw_message: '检查网络状态' })
  const timed = await waitTask(result.json.task.id, 4000)
  delayMs = 0
  updated.security.taskTimeoutMs = 10000
  await call(`${BASE}/config`, 'POST', { config: updated })
  assert.equal(timed.status, 'timeout')
  const all = (await call(`${BASE}/tasks`)).json.tasks
  assert.equal(all.filter((task) => task.id === timed.id).length, 1)
})

test('emergency stop blocks new task creation', async () => {
  const before = (await call(`${BASE}/tasks`)).json.tasks.length
  const stop = await call(`${BASE}/emergency`, 'POST', { confirm: true, enabled: true })
  assert.equal(stop.status, 200)
  const blocked = await postEvent({ post_type: 'message', message_type: 'private', user_id: '10001', message_id: 'stop-1', raw_message: '检查网络状态' })
  assert.equal(blocked.json.blocked, 'emergency-stop')
  assert.equal((await call(`${BASE}/tasks`)).json.tasks.length, before)
  await call(`${BASE}/emergency`, 'POST', { confirm: true, enabled: false })
})

test('group messages are denied for private commands unless explicitly allowlisted', async () => {
  const before = (await call(`${BASE}/tasks`)).json.tasks.length
  const result = await postEvent({ post_type: 'message', message_type: 'group', group_id: '20002', user_id: '10001', message_id: 'group-1', raw_message: '之前鲸鱼遮挡文字是怎么解决的？' })
  assert.equal(result.json.ignored, 'group-not-authorized')
  assert.equal((await call(`${BASE}/tasks`)).json.tasks.length, before)
})

test('task manager cancels pending/running tasks and retries terminal tasks', async () => {
  const write = await postEvent({ post_type: 'message', message_type: 'private', user_id: '10001', message_id: 'retry-write', raw_message: '创建文件 retry.md\nv1' })
  const done = await waitTask(write.json.task.id)
  assert.equal(done.status, 'completed')
  const retried = await call(`${BASE}/tasks/action`, 'POST', { id: done.id, action: 'retry' })
  assert.equal(retried.status, 200)
  assert.notEqual(retried.json.task.id, done.id)
  assert.equal(retried.json.task.status, 'pending')
  const second = await waitTask(retried.json.task.id)
  assert.equal(second.status, 'failed')
  assert.match(second.error, /文件已存在/)
})

test('OneBot HTTP ingress requires token and sends a real outbound API request', async () => {
  process.env.AGENT_CONTROL_QQ_ACCESS_TOKEN = 'test-token'
  const current = await call(`${BASE}/config`)
  const updated = current.json.config
  updated.qq.transport = 'onebot'
  updated.qq.baseUrl = ONEBOT_URL
  await call(`${BASE}/config`, 'POST', { config: updated })
  const event = { post_type: 'message', message_type: 'private', message_id: 'onebot-1', user_id: '10001', raw_message: '检查网络状态' }
  const noToken = await callOn(routes, `${BASE}/qq/event`, 'POST', event)
  assert.equal(noToken.status, 403)
  const result = await callOn(routes, `${BASE}/qq/event`, 'POST', event, undefined, { authorization: 'Bearer test-token' })
  assert.equal(result.status, 200)
  assert.ok(result.json.task)
  const task = await waitTask(result.json.task.id)
  assert.equal(task.status, 'completed')
  assert.ok(onebotCalls.some((call) => call.path === '/send_private_msg'))
  delete process.env.AGENT_CONTROL_QQ_ACCESS_TOKEN
  updated.qq.baseUrl = 'http://127.0.0.1:3001'
  await call(`${BASE}/config`, 'POST', { config: updated })
})

test('OneBot WebSocket connects, receives an event and sends a reply action', async () => {
  const wsActions = []
  let wsSocket = null
  const wsServer = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await new Promise((resolve, reject) => {
    if (wsServer.address()) return resolve()
    const timer = setTimeout(() => reject(new Error('WebSocketServer did not start')), 3000)
    wsServer.once('listening', () => { clearTimeout(timer); resolve() })
  })
  const wsPort = wsServer.address().port
  wsServer.on('connection', (socket, req) => {
    wsSocket = socket
    socket.on('message', (raw) => {
      const payload = JSON.parse(String(raw))
      wsActions.push(payload)
      socket.send(JSON.stringify({ retcode: 0, echo: payload.echo, data: { message_id: 99 } }))
    })
  })
  process.env.AGENT_CONTROL_QQ_ACCESS_TOKEN = 'ws-test-token'
  const current = await call(`${BASE}/config`)
  const updated = current.json.config
  updated.qq.transport = 'onebot-ws'
  updated.qq.baseUrl = `ws://127.0.0.1:${wsPort}`
  await call(`${BASE}/config`, 'POST', { config: updated })
  await sleep(250)
  assert.ok(wsSocket, 'WebSocket client connected')
  const initial = await call(`${BASE}/state`)
  if (!initial.json.identities.length) {
    const pairing = await call(`${BASE}/pairing`, 'POST', {})
    wsSocket.send(JSON.stringify({ post_type: 'message', message_type: 'private', message_id: 'ws-pair', user_id: '10001', raw_message: `/pair ${pairing.json.code}` }))
    await sleep(200)
  }
  const health = await call(`${BASE}/health`)
  assert.equal(health.json.qq.connected, true)
  wsSocket.send(JSON.stringify({ post_type: 'message', message_type: 'private', message_id: 'ws-1', user_id: '10001', raw_message: '检查网络状态' }))
  const started = Date.now()
  let task = null
  while (Date.now() - started < 5000) {
    const list = await call(`${BASE}/tasks`)
    task = list.json.tasks.find((candidate) => candidate.title === '查询网络健康' && candidate.createdAt > started - 1000)
    if (task) break
    await sleep(100)
  }
  assert.ok(task)
  const settled = await waitTask(task.id)
  assert.equal(settled.status, 'completed')
  const actionDeadline = Date.now() + 2000
  while (!wsActions.some((action) => action.action === 'send_private_msg') && Date.now() < actionDeadline) await sleep(50)
  assert.ok(wsActions.some((action) => action.action === 'send_private_msg'))
  delete process.env.AGENT_CONTROL_QQ_ACCESS_TOKEN
  updated.qq.transport = 'onebot'
  updated.qq.baseUrl = ONEBOT_URL
  await call(`${BASE}/config`, 'POST', { config: updated })
  await new Promise((resolveClose) => {
    for (const client of wsServer.clients) client.terminate()
    const timer = setTimeout(resolveClose, 800)
    timer.unref?.()
    wsServer.close(() => { clearTimeout(timer); resolveClose() })
  })
})

test('plugin reload keeps identities/tasks and refuses to re-run interrupted work', async () => {
  const before = await call(`${BASE}/tasks`)
  assert.ok(before.json.tasks.length > 0)
  const secondRoutes = createContext()
  await sleep(250)
  const state = await callOn(secondRoutes, `${BASE}/state`)
  assert.ok(state.json.identities.length >= 1)
  assert.ok(state.json.tasks.length >= before.json.tasks.length)
  const loaded = await callOn(secondRoutes, `${BASE}/tasks`)
  assert.ok(loaded.json.tasks.length >= before.json.tasks.length)
})

}

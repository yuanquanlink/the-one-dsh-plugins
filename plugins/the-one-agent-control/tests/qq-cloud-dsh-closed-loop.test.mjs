import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Readable } from 'node:stream'
import { spawn } from 'node:child_process'
import { startCloudControl } from '../cloud/control-service.mjs'

const ROOT = dirname(fileURLToPath(import.meta.url))
const FAKE_DSH = join(ROOT, 'fixtures', 'fake-dsh.mjs')
const HOME = mkdtempSync(join(tmpdir(), 'qq-dsh-loop-v152-'))
const WORKSPACE = join(HOME, 'workspace')
mkdirSync(WORKSPACE, { recursive: true })
process.env.USERPROFILE = HOME
process.env.HOME = HOME

const { apply } = await import('../lib/index.js')
const { defaultConfig } = await import('../lib/core.mjs')
const BASE = '/the-one-agent-control'
const ADMIN = 'test-admin-token-qq-dsh-0123456789'
let service
let base
let worker
let workerId
let tokenFile
let pluginContext

async function cloudApi(path, { method = 'GET', token = '', body } = {}) {
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  const response = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: response.status, json: await response.json().catch(() => ({})) }
}

function request(method, body, url = '/') {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))])
  req.method = method; req.url = url; req.headers = {}; req.socket = { remoteAddress: '127.0.0.1' }
  return req
}
function response() {
  let resolve
  const done = new Promise((res) => { resolve = res })
  return { statusCode: 0, body: '', writeHead(status) { this.statusCode = status }, end(chunk) { this.body = chunk === undefined ? '' : String(chunk); resolve(this) }, get done() { return done } }
}
function createContext() {
  const routes = new Map(); const cleanups = []
  const ctx = {
    logger: { info() {}, warn(...args) { console.error('PLUGIN WARN', ...args) } },
    webServer: { getOrigin: () => 'http://127.0.0.1:65100', register(route) { if (routes.has(route.path)) throw new Error(`duplicate ${route.path}`); routes.set(route.path, route); return () => routes.delete(route.path) } },
    effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup); return cleanup },
  }
  return { ctx, routes, cleanups }
}
async function call(routes, path, method = 'GET', body) {
  const route = routes.get(path); assert.ok(route, `route ${path}`)
  const res = response(); route.handler(request(method, body, path), res); await res.done
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null }
}
async function waitFor(fn, timeoutMs = 20000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const value = await fn()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('condition timed out')
}

test.before(async () => {
  writeFileSync(join(HOME, 'admin.token'), ADMIN)
  service = await startCloudControl({ dataDir: join(HOME, 'cloud'), adminToken: ADMIN, host: '127.0.0.1', port: 0 })
  base = `http://127.0.0.1:${service.port}`
  const project = join(WORKSPACE, 'smoke-project')
  mkdirSync(project, { recursive: true })
  writeFileSync(join(project, 'README.md'), '# smoke\n', 'utf8')
  const bootstrap = await cloudApi('/admin/v1/bootstrap', { method: 'POST', token: ADMIN, body: { name: 'dsh-worker' } })
  const fakeCmd = join(HOME, process.platform === 'win32' ? 'fake-dsh.cmd' : 'fake-dsh')
  if (process.platform === 'win32') {
    writeFileSync(fakeCmd, `@echo off\r\n"${process.execPath}" "${FAKE_DSH}" %*\r\n`, 'utf8')
  } else {
    writeFileSync(fakeCmd, `#!/bin/sh\nexec "${process.execPath}" "${FAKE_DSH}" "$@"\n`, { encoding: 'utf8', mode: 0o700 })
    chmodSync(fakeCmd, 0o700)
  }
  worker = spawn(process.execPath, [
    join(ROOT, '..', 'worker', 'worker.mjs'),
    '--control', base, '--data', join(HOME, 'worker'), '--name', 'dsh-worker',
    '--project', project, '--bootstrap-token', bootstrap.json.bootstrapToken,
    '--dsh-executor', 'true', '--dsh-path', fakeCmd,
    '--poll-ms', '50', '--heartbeat-ms', '100', '--timeout-ms', '5000',
  ], { cwd: ROOT, env: { ...process.env, DSH_HOME: join(HOME, 'dsh-home'), NO_COLOR: '1' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  worker.stdout.on('data', (chunk) => { output += String(chunk) })
  worker.stderr.on('data', (chunk) => { output += String(chunk) })
  const registered = await waitFor(async () => {
    const state = await cloudApi('/admin/v1/state', { token: ADMIN })
    return state.json.workers?.find((entry) => entry.name === 'dsh-worker') || null
  }).catch((error) => { console.error(output); throw error })
  workerId = registered.id
  const client = await cloudApi('/admin/v1/bridge-clients', {
    method: 'POST', token: ADMIN,
    body: { name: 'qq-dsh-bridge', targetWorkerIds: [workerId], projectPaths: [project], taskTypes: ['dsh-review'], agentIds: ['dsh'], sourcePrefixes: ['qq'], maxRequestsPerMinute: 60 },
  })
  assert.equal(client.status, 201)
  tokenFile = join(HOME, 'bridge.token')
  writeFileSync(tokenFile, client.json.bridgeToken, { encoding: 'utf8', mode: 0o600 })
  pluginContext = createContext()
  apply(pluginContext.ctx, {
    qq: { transport: 'mock', enabled: true },
    security: { allowedRoots: [WORKSPACE], allowedProjects: [WORKSPACE] },
    qqCloud: {
      enabled: true, mode: 'remote', smokeProject: project, targetWorkerId: workerId,
      agentId: 'dsh', taskType: 'dsh-review',
      bridgeBaseUrl: base, bridgeTokenFile: tokenFile, bridgeInsecureHttpOrigin: base,
      commandPrefix: '/cloud-review', pollMs: 1000, maxReplyChars: 800,
    },
  })
})

test.after(async () => {
  if (pluginContext) for (const cleanup of pluginContext.cleanups.reverse()) { try { cleanup() } catch { /* ignore */ } }
  if (worker && worker.exitCode === null) {
    worker.kill('SIGTERM')
    await Promise.race([new Promise((resolve) => worker.once('exit', resolve)), new Promise((resolve) => setTimeout(resolve, 3000))])
    if (worker.exitCode === null) worker.kill('SIGKILL')
  }
  if (service) await service.close()
  try { rmSync(HOME, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* Windows handles */ }
})

test('QQ mock -> Cloud Bridge -> DSH Worker -> QQ mock closed loop without Codex CLI', async () => {
  assert.equal(defaultConfig().qqCloud.enabled, false)
  const pairing = await call(pluginContext.routes, `${BASE}/pairing`, 'POST', {})
  await call(pluginContext.routes, `${BASE}/mock/qq/event`, 'POST', {
    post_type: 'message', message_type: 'private', message_id: 'dsh-loop-pair', user_id: '10001', self_id: '20002',
    raw_message: `/pair ${pairing.json.code}`,
  })
  const accepted = await call(pluginContext.routes, `${BASE}/mock/qq/event`, 'POST', {
    post_type: 'message', message_type: 'private', message_id: 'dsh-loop-task', user_id: '10001', self_id: '20002',
    raw_message: '/cloud-review review the smoke project read-only',
  })
  assert.equal(accepted.status, 200)
  assert.equal(accepted.json.cloud, 'accepted', JSON.stringify(accepted.json))
  const task = await waitFor(async () => {
    const state = await cloudApi('/admin/v1/state', { token: ADMIN })
    return state.json.tasks.find((entry) => entry.sourceMessageId === 'qq:10001:dsh-loop-task') || null
  })
  assert.equal(task.agentId, 'dsh')
  assert.equal(task.taskType, 'dsh-review')
  const completed = await waitFor(async () => {
    const state = await cloudApi('/admin/v1/state', { token: ADMIN })
    const entry = state.json.tasks.find((item) => item.id === task.id)
    return entry && entry.status === 'completed' ? entry : null
  })
  assert.match(completed.result, /FAKE DSH REPORT: read-only review complete/)
  const outbox = await waitFor(async () => {
    const result = await call(pluginContext.routes, `${BASE}/mock/outbox`)
    return result.json.outbox.some((message) => /FAKE DSH REPORT/.test(message.text)) ? result.json.outbox : null
  })
  assert.ok(outbox.some((message) => /FAKE DSH REPORT/.test(message.text)))
  const released = await waitFor(async () => {
    const state = await cloudApi('/admin/v1/state', { token: ADMIN })
    const entry = state.json.workers.find((worker) => worker.id === workerId)
    return entry && entry.currentTaskId === '' ? entry : null
  })
  assert.equal(released.currentTaskId, '')
})

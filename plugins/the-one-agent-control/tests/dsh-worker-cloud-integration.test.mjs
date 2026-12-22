import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { startCloudControl } from '../cloud/control-service.mjs'

const ROOT = dirname(fileURLToPath(import.meta.url))
const FAKE_DSH = join(ROOT, 'fixtures', 'fake-dsh.mjs')
const ADMIN = 'test-admin-token-dsh-worker-0123456789'
let service
let base
let dataDir
let projectDir
let worker
let workerId
let bridgeToken
let realDshMode = false

async function api(path, { method = 'GET', token = '', body } = {}) {
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  const response = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: response.status, json: await response.json().catch(() => ({})) }
}

function wait(event, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), timeoutMs)
    const check = () => {
      clearTimeout(timer)
      resolve()
    }
    timer.unref?.()
  })
}

async function waitFor(fn, timeoutMs = 15000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const value = await fn()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('condition timed out')
}

test.before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'dsh-worker-v152-'))
  projectDir = join(dataDir, 'smoke-project')
  mkdirSync(projectDir, { recursive: true })
  writeFileSync(join(projectDir, 'README.md'), '# smoke\n', 'utf8')
  writeFileSync(join(dataDir, 'admin.token'), ADMIN)
  service = await startCloudControl({ dataDir: join(dataDir, 'cloud'), adminToken: ADMIN, host: '127.0.0.1', port: 0 })
  base = `http://127.0.0.1:${service.port}`
  const bootstrap = await api('/admin/v1/bootstrap', { method: 'POST', token: ADMIN, body: { name: 'dsh-worker' } })
  assert.equal(bootstrap.status, 200)
  const fakeCmd = join(dataDir, process.platform === 'win32' ? 'fake-dsh.cmd' : 'fake-dsh')
  if (process.platform === 'win32') {
    writeFileSync(fakeCmd, `@echo off\r\n"${process.execPath}" "${FAKE_DSH}" %*\r\n`, 'utf8')
  } else {
    writeFileSync(fakeCmd, `#!/bin/sh\nexec "${process.execPath}" "${FAKE_DSH}" "$@"\n`, { encoding: 'utf8', mode: 0o700 })
    chmodSync(fakeCmd, 0o700)
  }
  const realDsh = process.env.DSH_REAL_CLI || ''
  realDshMode = Boolean(realDsh)
  const dshPath = realDsh || fakeCmd
  worker = spawn(process.execPath, [
    join(ROOT, '..', 'worker', 'worker.mjs'),
    '--control', base,
    '--data', join(dataDir, 'worker'),
    '--name', 'dsh-worker',
    '--project', projectDir,
    '--bootstrap-token', bootstrap.json.bootstrapToken,
    '--dsh-executor', 'true',
    '--dsh-path', dshPath,
    '--poll-ms', '50',
    '--heartbeat-ms', '100',
    '--timeout-ms', realDsh ? '180000' : '5000',
  ], {
    cwd: ROOT,
    env: { ...process.env, ...(realDsh ? {} : { DSH_HOME: join(dataDir, 'dsh-home') }), NO_COLOR: '1' },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  worker.stdout.on('data', (chunk) => { output += String(chunk) })
  worker.stderr.on('data', (chunk) => { output += String(chunk) })
  worker.once('error', (error) => { output += String(error) })
  const registered = await waitFor(async () => {
    const state = await api('/admin/v1/state', { token: ADMIN })
    return state.json.workers?.find((entry) => entry.name === 'dsh-worker') || null
  }).catch((error) => {
    console.error('WORKER OUTPUT\n' + output)
    throw error
  })
  workerId = registered.id
  assert.equal(registered.agents.dsh.installed, true)
  const generatedPatch = readFileSync(join(dataDir, 'worker', 'dsh-executor', 'headless.patch.yml'), 'utf8')
  assert.match(generatedPatch, /- id: tool-bash\n  disabled: true/)
  assert.match(generatedPatch, /- id: tool-pwsh\n  disabled: true/)
  assert.match(generatedPatch, /- id: tool-fs\n  config:\n    write: false\n    edit: false\n    applyPatch: false/)
  assert.equal(generatedPatch.includes('id: credentials'), false)
  const client = await api('/admin/v1/bridge-clients', {
    method: 'POST', token: ADMIN,
    body: { name: 'dsh-worker-bridge', targetWorkerIds: [workerId], projectPaths: [projectDir], taskTypes: ['dsh-review'], agentIds: ['dsh'], sourcePrefixes: ['qq'], maxRequestsPerMinute: 60 },
  })
  assert.equal(client.status, 201)
  bridgeToken = client.json.bridgeToken
})

test.after(async () => {
  if (worker && worker.exitCode === null) {
    worker.kill('SIGTERM')
    await Promise.race([
      new Promise((resolve) => worker.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ])
    if (worker.exitCode === null) worker.kill('SIGKILL')
  }
  if (service) await service.close()
  try { rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* Windows SQLite handles */ }
})

test('Cloud Bridge task is claimed by the Worker and executed by DSH without Codex CLI', async () => {
  const created = await api('/bridge/v1/tasks', {
    method: 'POST', token: bridgeToken,
    body: {
      requestedWorkerId: workerId,
      agentId: 'dsh',
      taskType: 'dsh-review',
      projectPath: projectDir,
      prompt: 'Review the smoke project read-only.',
      source: 'qq',
      sourceMessageId: 'qq:10001:dsh-worker-1',
    },
  })
  assert.equal(created.status, 201, JSON.stringify(created.json))
  const taskId = created.json.task.id
  const completed = await waitFor(async () => {
    const state = await api('/admin/v1/state', { token: ADMIN })
    const task = state.json.tasks.find((entry) => entry.id === taskId)
    return task && ['completed', 'failed', 'timeout', 'cancelled'].includes(task.status) ? task : null
  }, 20000)
  assert.equal(completed.status, 'completed', JSON.stringify(completed))
  assert.match(completed.result, realDshMode ? /app\.js|add|DSH Agent/i : /FAKE DSH REPORT: read-only review complete/)
  assert.equal(completed.agentId, 'dsh')
  assert.equal(completed.taskType, 'dsh-review')
  const released = await waitFor(async () => {
    const state = await api('/admin/v1/state', { token: ADMIN })
    const entry = state.json.workers.find((worker) => worker.id === workerId)
    return entry && entry.currentTaskId === '' && entry.status === 'ready' ? entry : null
  })
  assert.equal(released.currentTaskId, '')
  assert.equal(released.status, 'ready')
})

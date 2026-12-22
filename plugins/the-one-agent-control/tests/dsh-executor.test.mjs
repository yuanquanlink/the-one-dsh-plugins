import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDshExecutor } from '../worker/dsh-executor.mjs'
import { spawn } from 'node:child_process'

const ROOT = dirname(fileURLToPath(import.meta.url))
const FAKE = join(ROOT, 'fixtures', 'fake-dsh.mjs')
let dir
let patch

function executor(overrides = {}) {
  const { env: fixtureEnv, ...otherOverrides } = overrides
  return createDshExecutor({
    command: process.execPath,
    argsPrefix: [FAKE],
    patchFile: patch,
    timeoutMs: 3000,
    ...(fixtureEnv ? { spawnImpl: (command, args, options) => spawn(command, args, { ...options, detached: process.platform !== 'win32', env: { ...options.env, ...fixtureEnv } }) } : {}),
    ...otherOverrides,
  })
}

test.before(() => {
  dir = mkdtempSync(join(tmpdir(), 'dsh-executor-'))
  patch = join(dir, 'dsh-headless.patch.yml')
  writeFileSync(patch, '- id: credentials\n  disabled: false\n', 'utf8')
})
test.after(() => { try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* Windows temp handle */ } })

test('runs a DSH agent task via headless JSON and enforces read-only arguments', async () => {
  const events = []
  const result = await executor().run({
    prompt: 'Review the workspace read-only.',
    cwd: dir,
    sessionId: 'dsh-test-complete',
    onEvent: (event) => events.push(event),
  })
  assert.equal(result.status, 'completed')
  assert.match(result.text, /FAKE DSH REPORT/)
  const status = events.find((event) => event.type === 'status')
  assert.ok(status)
  assert.equal(status.sessionArg, '')
  assert.equal(status.args.includes('--session-id'), false)
  assert.ok(status.args.includes('headless'))
  assert.ok(status.args.includes('--patch'))
  assert.equal(status.args[status.args.indexOf('--permission-mode') + 1], 'read-only')
  assert.equal(status.args[status.args.indexOf('--approval-policy') + 1], 'never')
  assert.ok(status.args.includes('--json'))
  assert.ok(status.promptChars > 0)
})

test('parses split NDJSON events and split UTF-8 characters', async () => {
  const result = await executor({ env: { FAKE_DSH_MODE: 'split' } }).run({ prompt: 'split', cwd: dir })
  assert.equal(result.status, 'completed')
  assert.match(result.text, /FAKE SPLIT 中文 REPORT/)
})

test('returns a failed status for a failed DSH turn', async () => {
  const result = await executor({ env: { FAKE_DSH_MODE: 'fail' } }).run({ prompt: 'fail', cwd: dir, sessionId: 'dsh-test-fail' })
  assert.equal(result.status, 'failed')
  assert.match(result.error, /fake dsh failure/)
})

test('times out and kills a stalled DSH process', async () => {
  const result = await executor({ timeoutMs: 1000, env: { FAKE_DSH_MODE: 'slow' } }).run({ prompt: 'slow', cwd: dir, sessionId: 'dsh-test-timeout' })
  assert.equal(result.status, 'timeout')
})

test('supports cancellation through the Worker heartbeat hook', async () => {
  let cancelled = false
  const result = await executor({ timeoutMs: 5000, env: { FAKE_DSH_MODE: 'slow' } }).run({
    prompt: 'cancel me',
    cwd: dir,
    sessionId: 'dsh-test-cancel',
    onSpawn: (child) => {
      setTimeout(() => { cancelled = true; child.kill() }, 100)
    },
    isCancelled: () => cancelled,
  })
  assert.equal(result.status, 'cancelled')
})

test('passes only the proxy token/base URL, never the real model key', async () => {
  process.env.REAL_MODEL_KEY = 'real-key-must-not-reach-dsh'
  process.env.MODEL_PROXY_URL = 'http://127.0.0.1:8790'
  process.env.MODEL_PROXY_TOKEN = 'proxy-token-only'
  try {
    const result = await executor({ env: { FAKE_DSH_MODE: 'env' } }).run({ prompt: 'env', cwd: dir, sessionId: 'dsh-test-env' })
    assert.equal(result.status, 'completed')
    const seen = JSON.parse(result.text)
    assert.equal(seen.proxy, 'proxy-token-only')
    assert.equal(seen.base, 'http://127.0.0.1:8790')
    assert.equal(seen.real, '')
  } finally {
    delete process.env.REAL_MODEL_KEY
    delete process.env.MODEL_PROXY_URL
    delete process.env.MODEL_PROXY_TOKEN
  }
})

test('rejects an empty prompt and a missing patch file', async () => {
  await assert.rejects(() => executor().run({ prompt: '   ', cwd: dir }), /empty/)
  assert.throws(() => createDshExecutor({ command: process.execPath, patchFile: join(dir, 'missing.yml') }), /missing/)
})

test('rejects secret overrides in child environment', async () => {
  const instance = createDshExecutor({ command: process.execPath, argsPrefix: [FAKE], patchFile: patch, env: { DEEPSEEK_API_KEY: 'synthetic-secret' } })
  const result = await instance.run({ prompt: 'test', cwd: dir })
  assert.equal(result.status, 'failed')
  assert.match(result.error, /environment override is not allowed/)
  assert.doesNotMatch(result.error, /synthetic-secret/)
})

test('supports a Windows .cmd launcher path containing spaces', { skip: process.platform !== 'win32' }, async () => {
  const spaced = join(dir, 'launcher with space')
  mkdirSync(spaced, { recursive: true })
  const cmd = join(spaced, 'dsh fake.cmd')
  writeFileSync(cmd, `@echo off\r\n"${process.execPath}" "${FAKE}" %*\r\n`, 'utf8')
  const result = await createDshExecutor({ command: cmd, patchFile: patch, timeoutMs: 3000 }).run({
    prompt: 'space path test',
    cwd: dir,
    sessionId: 'dsh-test-space',
  })
  assert.equal(result.status, 'completed')
  assert.match(result.text, /FAKE DSH REPORT/)
})

test('package fixture is present and not a production credential', () => {
  assert.match(readFileSync(FAKE, 'utf8'), /FAKE DSH REPORT/)
  assert.match(readFileSync(patch, 'utf8'), /disabled: false/)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createModelProxy } from '../cloud/sidecar/model-proxy.mjs'

const ROOT = dirname(fileURLToPath(import.meta.url))
const DSH = join(process.env.LOCALAPPDATA || '', 'Programs', 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd')
const DSH_EXE = join(process.env.LOCALAPPDATA || '', 'Programs', 'DeepSeek Harness', 'DeepSeek Harness.exe')
const DSH_CLI = join(process.env.LOCALAPPDATA || '', 'Programs', 'DeepSeek Harness', 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js')
const PATCH = join(ROOT, '..', 'cloud', 'deploy', 'linux', 'dsh-hardened.patch.yml')
const PROXY_TOKEN = 'dsh-proxy-token-synthetic-0123456789'
const UPSTREAM_KEY = 'dsh-proxy-upstream-key-synthetic-0123456789'
const MODEL = 'deepseek-chat'

function sse(events) {
  return events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('')
}

function validStream(text = 'PROXY DSH REPORT') {
  return sse([
    { type: 'message_start', message: { id: 'msg_dsh', type: 'message', role: 'assistant', model: MODEL, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 3, output_tokens: 0 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 4 } },
    { type: 'message_stop' },
  ])
}

test('real DSH CLI reaches a local proxy with only proxy token, never upstream key', { skip: !existsSync(DSH_EXE) }, async () => {
  const realKeys = []
  const upstream = http.createServer(async (req, res) => {
    realKeys.push(req.headers['x-api-key'])
    if (req.url === '/models') {
      res.writeHead(500, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: 'listing-disabled-in-test' }))
      return
    }
    if (req.url.endsWith('/v1/messages') && req.method === 'POST') {
      for await (const _chunk of req) { /* drain request */ }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(validStream())
      return
    }
    res.writeHead(404); res.end()
  })
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve))
  const upstreamPort = upstream.address().port
  const proxy = createModelProxy({
    listenHost: '127.0.0.1',
    listenPort: 0,
    authToken: PROXY_TOKEN,
    upstreamApiKey: UPSTREAM_KEY,
    upstreamBase: `http://127.0.0.1:${upstreamPort}/anthropic`,
    allowedModels: ['deepseek-flash', 'deepseek-v4-pro', 'deepseek-chat', 'deepseek-reasoner'],
    maxConcurrency: 2,
    timeoutMs: 30000,
    logger: (event) => { if (event.event === 'validation_rejected') console.log('sanitized:', JSON.stringify(event)) },
  })
  await proxy.start()
  const port = proxy.server.address().port
  const dir = mkdtempSync(join(tmpdir(), 'dsh-proxy-'))
  const project = join(dir, 'project')
  const home = join(dir, 'home')
  mkdirSync(project, { recursive: true })
  mkdirSync(home, { recursive: true })
  writeFileSync(join(project, 'app.js'), 'function add(a,b){return a-b}\nmodule.exports={add}\n')
  try {
    const env = {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      ComSpec: process.env.ComSpec,
      PATHEXT: process.env.PATHEXT,
      USERPROFILE: process.env.USERPROFILE,
      APPDATA: process.env.APPDATA,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      DSH_HOME: home,
      NO_COLOR: '1',
      ELECTRON_RUN_AS_NODE: '1',
      DEEPSEEK_BASE_URL: `http://127.0.0.1:${port}`,
      DEEPSEEK_API_KEY: PROXY_TOKEN,
    }
    assert.equal(env.DEEPSEEK_API_KEY, PROXY_TOKEN)
    assert.notEqual(env.DEEPSEEK_API_KEY, UPSTREAM_KEY)
    const child = spawn(DSH_EXE, ['--expose-internals', DSH_CLI, '--profile', 'headless', '--patch', PATCH, '--permission-mode', 'read-only', '--approval-policy', 'never', '--json'], {
      cwd: project,
      env,
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => { stdout += String(chunk) })
    child.stderr.on('data', (chunk) => { stderr += String(chunk) })
    child.stdin.end('Read app.js and return a short report. Do not modify files.')
    const code = await new Promise((resolve) => child.once('close', resolve))
    assert.equal(code, 0, `stderr=${stderr.slice(-1000)} stdout=${stdout.slice(-1000)}`)
    assert.match(stdout, /PROXY DSH REPORT/)
    assert.equal(realKeys.length > 0, true)
    assert.equal(realKeys.includes(UPSTREAM_KEY), true)
    assert.equal(realKeys.includes(PROXY_TOKEN), false)
    assert.equal(stdout.includes(UPSTREAM_KEY), false)
    assert.equal(stderr.includes(UPSTREAM_KEY), false)
  } finally {
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch {}
    await proxy.stop()
    await new Promise((resolve) => upstream.close(resolve))
  }
})

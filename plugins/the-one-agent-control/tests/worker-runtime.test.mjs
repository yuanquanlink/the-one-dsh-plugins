import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import vm from 'node:vm'
import { EventEmitter } from 'node:events'
import { spawn } from 'node:child_process'
import http from 'node:http'
import { createResultOutbox, permanentResultRejection } from '../worker/result-outbox.mjs'

const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r }); return { promise, resolve } }
const rejection = (statusCode, controlError) => Object.assign(new Error('rejected'), { code: 'E_CONTROL', statusCode, controlError })
const root = await fs.mkdtemp(join(tmpdir(), 'worker-regression-'))
let sequence = 0
async function queue(send) {
  const directory = join(root, String(sequence++))
  return { directory, box: createResultOutbox({ directory, send }) }
}
const pending = async (directory) => (await fs.readdir(directory)).filter((n) => n.endsWith('.json'))
const payload = { taskId: 'task-test', status: 'failed', result: 'evidence', leaseVersion: 2 }

test('exact permanent rejections only; auth, unknown 4xx, proxy and temporary failures retry', () => {
  for (const [code, message] of [[409, 'task cancelled'], [409, 'stale lease version'], [409, 'task not assigned to this worker'], [404, 'task not found'], [400, 'invalid result status']]) {
    assert.equal(permanentResultRejection(rejection(code, message)), message)
  }
  for (const error of [new Error('timeout'), rejection(503, 'task cancelled'), rejection(401, 'task cancelled'), rejection(403, 'forbidden'), rejection(429, 'rate limited'), rejection(404, ''), rejection(409, 'unknown')]) {
    assert.equal(permanentResultRejection(error), '')
  }
})

test('cancel rejection quarantines legacy failed payload once, including across restart', async () => {
  let calls = 0
  const { directory, box } = await queue(async () => { calls++; throw rejection(409, 'task cancelled') })
  await fs.mkdir(directory, { recursive: true })
  await fs.writeFile(join(directory, 'legacy.json'), JSON.stringify(payload))
  await box.flush(); await box.flush()
  await createResultOutbox({ directory, send: async () => { calls++ } }).flush()
  assert.equal(calls, 1)
  assert.deepEqual(await pending(directory), [])
  const files = await fs.readdir(join(directory, 'quarantine'))
  assert.equal(files.length, 2)
  const original = files.find((n) => !n.endsWith('.meta.json'))
  assert.deepEqual(JSON.parse(await fs.readFile(join(directory, 'quarantine', original))), payload)
})

test('all recoverable failures retain exact payload and restart can deliver', async () => {
  for (const error of [new Error('timeout'), Object.assign(new Error('reset'), { code: 'ECONNRESET' }), rejection(500, 'server error'), rejection(503, 'unavailable'), rejection(429, 'busy'), rejection(401, 'auth')]) {
    const { directory, box } = await queue(async () => { throw error })
    await box.submit(payload)
    assert.equal((await pending(directory)).length, 1)
    let received
    await createResultOutbox({ directory, send: async (p) => { received = p } }).flush()
    assert.deepEqual(received, payload)
    assert.deepEqual(await pending(directory), [])
    assert.equal((await fs.readdir(join(directory, 'delivered'))).length, 2)
  }
})

test('submit and overlapping flush serialize delivery; cancellation and malformed JSON preserve evidence', async () => {
  const gate = deferred(); let calls = 0
  const { directory, box } = await queue(async () => { calls++; await gate.promise })
  const submitting = box.submit(payload)
  const flushing = Promise.all([box.flush(), box.flush()])
  gate.resolve(); await submitting; await flushing
  assert.equal(calls, 1)
  await box.submit({ ...payload, status: 'cancelled' })
  await fs.writeFile(join(directory, 'broken.json'), '{')
  await box.flush()
  assert.equal(calls, 1)
  assert.deepEqual(await pending(directory), [])
  assert.equal((await fs.readdir(join(directory, 'quarantine'))).length, 4)
})

// Execute the actual standalone script in an isolated VM, suppressing only its
// automatic entry point and SIGINT handler. All task/heartbeat/HTTP code is real.
async function runtime(overrides = {}) {
  let source = await fs.readFile(new URL('../worker/worker.mjs', import.meta.url), 'utf8')
  source = source.replace(/\r\n/g, '\n').replace(/^#!.*\n/, '').replace(/^import .*\n/gm, '')
  const entry = source.indexOf('main().catch(')
  source = source.slice(0, entry) + source.slice(source.indexOf('async function main()', entry))
  source = source.slice(0, source.indexOf("process.on('SIGINT'"))
  const results = []
  const environment = { agents: { codex: { installed: true, authenticated: true, path: 'fixture' }, claude: { installed: true, authenticated: true } }, capabilities: [], resources: {} }
  const sandbox = {
    process: { argv: [], env: {}, execPath: process.execPath }, console: { log() {}, error() {} },
    fs, existsSync: () => true, join, resolve, dirname, randomUUID,
    homedir: () => root, hostname: () => 'fixture', platform: () => 'win32',
    setTimeout, clearTimeout, setInterval, clearInterval, URL, Buffer, http,
    createResultOutbox: () => ({ submit: async (p) => results.push(p), flush: async () => {} }),
    ...overrides,
  }
  const api = vm.runInNewContext(source + `\n;({ executeTask, finish, heartbeat, attachTaskChild, post, queueLog,
    get running() { return running },
    setRunning(value) { running = value },
    setup(env, postFn, gitFn) {
      inspectEnvironment = async () => env;
      post = postFn;
      gitStatus = gitFn || (async () => ({ ok: false, output: '' }));
      resolveAuthorizedProject = async (p) => p;
      listCodeFiles = async () => [];
    }, setControl(url) { controlBase = url },
  })`, sandbox)
  return { api, results, environment }
}
function childFixture(onLaunch, exitCode = 1) {
  return () => {
    const child = new EventEmitter()
    child.stdout = new EventEmitter(); child.stderr = new EventEmitter()
    child.kill = () => { queueMicrotask(() => child.emit('close', null, 'SIGTERM')); return true }
    queueMicrotask(() => { onLaunch(child); if (exitCode !== undefined) child.emit('close', exitCode, null) })
    return child
  }
}
const task = { id: 'fixture-task', agentId: 'codex', projectPath: root, leaseVersion: 1 }

for (const agentId of ['codex', 'claude']) {
  for (const code of [0, 1]) {
    test(`${agentId}: cancellation on child close overrides exit ${code} and survives post-processing`, async () => {
      let instance
      instance = await runtime({ spawn: childFixture(() => { instance.api.running.cancelled = true }, code) })
      instance.api.setup(instance.environment, async () => ({}))
      await instance.api.executeTask({ ...task, agentId }, instance.environment)
      assert.equal(instance.results[0].status, 'cancelled')
      assert.equal(instance.results[0].errorCode, 'cancelled')
      assert.equal(instance.api.running, null)
    })
  }
}

test('cancel during start or project inspection prevents launch; start terminal response prevents launch', async () => {
  for (const phase of ['start', 'project', 'terminal']) {
    let launches = 0
    const r = await runtime({ spawn: () => { launches++; throw new Error('must not launch') } })
    r.api.setup(r.environment, async () => {
      if (phase === 'start') r.api.running.cancelled = true
      return phase === 'terminal' ? { cancelled: true } : {}
    }, async () => { if (phase === 'project') r.api.running.cancelled = true; return { ok: false } })
    await r.api.executeTask(task, r.environment)
    assert.equal(launches, 0)
    if (phase !== 'terminal') assert.equal(r.results[0].status, 'cancelled')
  }
})

test('cancellation during report generation wins over completed result', async () => {
  const r = await runtime({ spawn: childFixture(() => {}, 0) })
  let checks = 0
  r.api.setup(r.environment, async () => ({}), async () => {
    if (++checks === 2) r.api.running.cancelled = true
    return { ok: false }
  })
  await r.api.executeTask(task, r.environment)
  assert.equal(r.results[0].status, 'cancelled')
})

test('cancellation while finish flushes logs is retained in the final payload', async () => {
  const r = await runtime()
  r.api.setRunning({ taskId: task.id, cancelled: false })
  r.api.setup(r.environment, async () => { r.api.running.cancelled = true; return {} })
  r.api.queueLog(task.id, 'info', 'fixture log')
  await r.api.finish(task, 'completed', 'fixture result')
  assert.equal(r.results[0].status, 'cancelled')
})

for (const cancelled of [false, true]) {
  test(`timeout and cancellation race: cancelled=${cancelled}`, async () => {
    let r
    r = await runtime({
      spawn: () => {
        const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter()
        child.kill = () => {
          r.api.running.cancelled = cancelled
          queueMicrotask(() => child.emit('close', null, 'SIGTERM'))
        }
        return child
      },
      setTimeout: (fn, ms) => {
        if (ms === 600000) { queueMicrotask(fn); return { unref() {} } }
        return setTimeout(fn, ms)
      },
    })
    r.api.setup(r.environment, async () => ({}))
    await r.api.executeTask(task, r.environment)
    assert.equal(r.results[0].status, cancelled ? 'cancelled' : 'timeout')
  })
}

test('Linux install cancellation is preserved without executing a real installer', async () => {
  let r
  r = await runtime({ platform: () => 'linux', existsSync: () => false,
    spawn: childFixture(() => { r.api.running.cancelled = true }, 1) })
  r.api.setup(r.environment, async () => ({}))
  await r.api.executeTask({ ...task, taskType: 'agent-install' }, r.environment)
  assert.equal(r.results[0].status, 'cancelled')
})

test('failed persistence never sends; failed quarantine keeps pending evidence and credentials untouched', async () => {
  const { directory, box } = await queue(async () => { throw rejection(409, 'task cancelled') })
  await fs.mkdir(directory, { recursive: true })
  const credentialFixture = join(directory, 'credentials.fixture')
  await fs.writeFile(credentialFixture, 'synthetic identity; no real credentials')
  await fs.writeFile(join(directory, 'quarantine'), 'block directory creation')
  await assert.rejects(box.submit(payload))
  assert.equal((await pending(directory)).length, 1)
  assert.equal(await fs.readFile(credentialFixture, 'utf8'), 'synthetic identity; no real credentials')
  const blocked = join(directory, 'not-a-directory')
  await fs.writeFile(blocked, 'fixture')
  let sends = 0
  await assert.rejects(createResultOutbox({ directory: blocked, send: async () => { sends++ } }).submit(payload))
  assert.equal(sends, 0)
})

test('heartbeat cancellation kills attached child; late attachment is also killed', async () => {
  const r = await runtime(); let killed = 0
  r.api.setup(r.environment, async () => ({ cancelTaskId: task.id }))
  r.api.setRunning({ taskId: task.id, cancelled: false, child: { kill() { killed++ } } })
  await r.api.heartbeat()
  assert.equal(r.api.running.cancelled, true)
  r.api.attachTaskChild({ kill() { killed++ } })
  assert.equal(killed, 2)
})

test('overlapping heartbeats coalesce; delayed response cannot cancel replacement execution', async () => {
  const r = await runtime(); const gate = deferred(); const entered = deferred(); let calls = 0
  r.api.setup(r.environment, async () => { calls++; entered.resolve(); await gate.promise; return { cancelTaskId: task.id } })
  r.api.setRunning({ taskId: task.id, cancelled: false })
  const first = r.api.heartbeat(); await entered.promise
  const second = r.api.heartbeat()
  const replacement = { taskId: task.id, cancelled: false }
  r.api.setRunning(replacement); gate.resolve(); await Promise.all([first, second])
  assert.equal(calls, 1); assert.equal(replacement.cancelled, false)
})

test('spawn error becomes durable failed result and releases execution', async () => {
  const r = await runtime({ spawn: () => {
    const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter()
    queueMicrotask(() => child.emit('error', Object.assign(new Error('fixture missing'), { code: 'ENOENT' })))
    return child
  } })
  r.api.setup(r.environment, async () => ({}))
  await r.api.executeTask(task, r.environment)
  assert.equal(r.results[0].status, 'failed'); assert.equal(r.api.running, null)
})

test('actual HTTP disconnect retains spool; recovery rejects cancellation once then quarantines', async () => {
  let mode = 'disconnect'; let calls = 0
  const server = http.createServer((req, res) => {
    calls++
    if (mode === 'disconnect') { req.socket.destroy(); return }
    res.writeHead(409, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'task cancelled' }))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  try {
    const r = await runtime(); r.api.setControl(`http://127.0.0.1:${server.address().port}`)
    const { directory, box } = await queue((p) => r.api.post('/workers/result', p))
    await box.submit(payload)
    assert.equal((await pending(directory)).length, 1)
    mode = 'cancelled'; await box.flush(); await box.flush()
    assert.equal(calls, 2); assert.deepEqual(await pending(directory), [])
  } finally { await new Promise((r) => server.close(r)) }
})

test('Windows child.kill stops direct child but leaves detached descendant alive', { skip: process.platform !== 'win32', timeout: 15000 }, async () => {
  const direct = spawn(process.execPath, ['-e', `
    const {spawn}=require('node:child_process');
    const descendant=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{detached:true,stdio:'ignore',windowsHide:true});
    console.log(descendant.pid); descendant.unref(); setInterval(()=>{},1000);
  `], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let descendantPid
  try {
    descendantPid = await new Promise((r, reject) => { direct.stdout.once('data', (b) => r(Number(String(b).trim()))); direct.once('error', reject) })
    const closed = new Promise((r) => direct.once('close', r))
    assert.equal(direct.kill(), true); await closed
    assert.throws(() => process.kill(direct.pid, 0))
    assert.doesNotThrow(() => process.kill(descendantPid, 0))
  } finally {
    if (direct.exitCode === null && direct.signalCode === null) direct.kill()
    if (descendantPid) { try { process.kill(descendantPid) } catch {} }
  }
})

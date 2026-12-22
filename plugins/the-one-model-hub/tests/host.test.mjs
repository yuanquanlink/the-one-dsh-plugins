import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

// Isolate every file the plugin writes from the real profile.
const HOME = join(tmpdir(), `model-hub-test-${process.pid}-${Date.now()}`)
process.env.USERPROFILE = HOME
process.env.HOME = HOME
mkdirSync(join(HOME, '.dsh', 'profiles', 'desktop'), { recursive: true })

const { apply } = await import('../lib/index.js')

const BASE = '/the-one-model-hub'

function context() {
  const routes = new Map()
  const listeners = new Map()
  const cleanups = []
  const services = {
    sessions: {
      get(id) {
        if (id !== 'session-test') return undefined
        return { id, header: { cwd: 'D:\\dsh' } }
      },
    },
    sessionTitle: { get: () => ({ title: 'Model Hub 开发' }) },
    agentDefaultModel: { current: () => ({ provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high' }) },
    llm: {
      listProviders: () => [{ id: 'deepseek-official', name: 'DeepSeek' }],
      listModels: async () => [{ id: 'deepseek-flash', name: 'DeepSeek Flash', contextWindow: 128000, inputModalities: ['text'] }],
    },
  }
  const ctx = {
    logger: { info() {}, warn() {} },
    webServer: {
      getOrigin: () => 'http://127.0.0.1:51244',
      register(route) {
        if (routes.has(route.path)) throw new Error('duplicate route')
        routes.set(route.path, route)
        return () => routes.delete(route.path)
      },
    },
    get(name) { return services[name] },
    on(event, handler) {
      listeners.set(event, handler)
      return () => listeners.delete(event)
    },
    effect(fn) {
      const dispose = fn()
      cleanups.push(dispose)
      return dispose
    },
  }
  apply(ctx, {})
  return { routes, listeners, cleanups, services }
}

function request(method, body, address = '127.0.0.1', url = '/') {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
  const req = Readable.from(chunks)
  req.method = method
  req.url = url
  req.socket = { remoteAddress: address }
  return req
}

function response() {
  let resolve
  const done = new Promise((r) => { resolve = r })
  return {
    statusCode: 0,
    headers: {},
    body: '',
    writeHead(status, headers) { this.statusCode = status; this.headers = headers || {} },
    end(chunk) { this.body = chunk === undefined ? '' : String(chunk); resolve(this) },
    get done() { return done },
  }
}

async function call(routes, pathWithQuery, method, body, address) {
  const [path] = pathWithQuery.split('?')
  const route = routes.get(path)
  assert.ok(route, `route ${path} registered`)
  const res = response()
  route.handler(request(method, body, address, pathWithQuery), res)
  await res.done
  return res
}

async function wait(ms) { return new Promise((resolve) => setTimeout(resolve, ms)) }

async function consume(stream) {
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return chunks
}

after(() => {
  try { rmSync(HOME, { recursive: true, force: true }) } catch { /* ignore */ }
})

test('registers routes and rejects non-loopback', async () => {
  const { routes } = context()
  await wait(40)
  assert.ok(routes.has(`${BASE}/state`))
  assert.ok(routes.has(`${BASE}/health`))
  const res = await call(routes, `${BASE}/state`, 'GET', undefined, '10.0.0.2')
  assert.equal(res.statusCode, 403)
})

test('captures provider usage from llm/stream exactly once', async () => {
  const { routes, listeners } = context()
  await wait(60)
  const handler = listeners.get('llm/stream')
  assert.equal(typeof handler, 'function')
  const stream = handler({ provider: 'deepseek-official', model: 'deepseek-flash', sessionId: 'session-test' }, () => (async function* () {
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'hi' }
    yield { type: 'usage', usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 30, cacheWriteTokens: 5, totalTokens: 155 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  })())
  const chunks = await consume(stream)
  assert.equal(chunks.length, 4)
  await wait(1700)
  const res = await call(routes, `${BASE}/state`, 'GET')
  const data = JSON.parse(res.body)
  assert.equal(data.records, 1)
  assert.equal(data.summary.totals.inputTokens, 100)
  assert.equal(data.summary.totals.outputTokens, 20)
  assert.equal(data.summary.totals.cacheReadTokens, 30)
  assert.equal(data.summary.totals.totalTokens, 155)
  assert.equal(data.summary.totals.requests, 1)
  assert.equal(data.current.model, 'deepseek-flash')
  const recent = data.summary.recent[0]
  assert.equal(recent.usageSource, 'provider')
  assert.equal(recent.sessionId, 'session-test')
  assert.equal(recent.projectId, 'model-hub')
  assert.ok(!('messages' in recent))
  assert.ok(!('content' in recent))
})

test('records failed stream with error code and no invented usage', async () => {
  const { routes, listeners } = context()
  await wait(60)
  const handler = listeners.get('llm/stream')
  const stream = handler({ provider: 'deepseek-official', model: 'deepseek-flash', sessionId: 'session-test' }, () => (async function* () {
    yield { type: 'finish', reason: { kind: 'error', failure: { code: 'RATE_LIMIT', message: 'limited' } } }
  })())
  await consume(stream)
  await wait(1700)
  const data = JSON.parse((await call(routes, `${BASE}/state`, 'GET')).body)
  const record = data.summary.recent[0]
  assert.equal(record.status, 'failed')
  assert.equal(record.errorCode, 'RATE_LIMIT')
  assert.equal(record.usageSource, 'unavailable')
  assert.equal(record.totalTokens, 0)
})

test('config, mapping, export, budget alert and clear confirmation work', async () => {
  const { routes } = context()
  await wait(60)
  const configRes = await call(routes, `${BASE}/config`, 'POST', {
    config: {
      prices: [{ provider: 'deepseek-official', model: 'deepseek-flash', currency: 'CNY', inputPerM: 1, outputPerM: 2, cacheReadPerM: 0.1, cacheWritePerM: 1, effectiveFrom: '2026-01-01' }],
      budgets: { dailyCNY: 0.0001, monthlyCNY: 100, projects: {} },
      projects: [{ id: 'model-hub', name: 'Model Hub', keywords: ['model hub'], paths: ['D:\\dsh'] }],
      sessionMaps: {},
      fx: { usdToCny: 7.2, source: 'manual', updatedAt: '2026-11-08' },
    },
  })
  assert.equal(configRes.statusCode, 200)
  const mapping = await call(routes, `${BASE}/mapping`, 'POST', { sessionId: 'session-test', projectId: 'model-hub' })
  assert.equal(mapping.statusCode, 200)
  const state = JSON.parse((await call(routes, `${BASE}/state`, 'GET')).body)
  assert.ok(state.summary.totals.costCNY !== null)
  assert.ok(state.alerts.some((alert) => alert.level === 'over'))
  const csv = await call(routes, `${BASE}/export?format=csv`, 'GET')
  assert.equal(csv.statusCode, 200)
  assert.match(csv.body, /inputTokens/)
  assert.ok(!csv.body.includes('secret'))
  const denied = await call(routes, `${BASE}/clear`, 'POST', {})
  assert.equal(denied.statusCode, 400)
  const cleared = await call(routes, `${BASE}/clear`, 'POST', { confirm: true })
  assert.equal(cleared.statusCode, 200)
  const afterClear = JSON.parse((await call(routes, `${BASE}/state`, 'GET')).body)
  assert.equal(afterClear.records, 0)
})

test('model catalog exposes providers and never returns credentials', async () => {
  const { routes } = context()
  await wait(60)
  const res = await call(routes, `${BASE}/models?refresh=1`, 'GET')
  assert.equal(res.statusCode, 200)
  const data = JSON.parse(res.body)
  assert.ok(data.models.length >= 1)
  const text = JSON.stringify(data)
  assert.ok(!/apiKey|authorization|secret/i.test(text))
})

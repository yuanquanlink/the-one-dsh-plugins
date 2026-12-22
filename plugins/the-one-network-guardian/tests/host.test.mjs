import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../lib/index.js'

const CONFIG_FILE = join(homedir(), '.dsh', 'the-one-network-guardian', 'config.json')
const HISTORY_FILE = join(homedir(), '.dsh', 'the-one-network-guardian', 'history.json')
const LATEST_FILE = join(homedir(), '.dsh', 'the-one-network-guardian', 'latest.json')

function mockContext() {
  const routes = new Map()
  const cleanups = []
  const ctx = {
    logger: { info() {}, warn() {} },
    webServer: {
      getOrigin: () => 'http://127.0.0.1:56733',
      register(route) {
        if (!route || !route.path || typeof route.handler !== 'function') throw new Error('bad route')
        if (routes.has(route.path)) throw new Error('duplicate route')
        routes.set(route.path, route)
        return () => routes.delete(route.path)
      },
    },
    effect(fn) {
      const dispose = fn()
      cleanups.push(dispose)
      return dispose
    },
  }
  apply(ctx, {})
  return { ctx, routes, cleanups }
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
    headersSent: false,
    body: '',
    writeHead(status, headers) {
      this.statusCode = status
      this.headers = headers || {}
      this.headersSent = true
    },
    end(chunk) {
      this.body = chunk === undefined ? '' : String(chunk)
      resolve(this)
    },
    get done() { return done },
  }
}

async function call(routes, pathWithQuery, method, body, address) {
  const [path, query] = pathWithQuery.split('?')
  const route = routes.get(path)
  assert.ok(route, `route ${path} should be registered`)
  const url = pathWithQuery || path
  const res = response()
  route.handler(request(method, body, address, url + (query ? '' : '')), res)
  await res.done
  return res
}

const BASE = '/the-one-network-guardian'

test('registers the six API routes and rejects non-loopback callers', async () => {
  const { routes } = mockContext()
  assert.deepEqual([...routes.keys()].sort(), [
    `${BASE}/config`, `${BASE}/report`, `${BASE}/run`, `${BASE}/state`,
    `${BASE}/history/item`, `${BASE}/history/clear`,
  ].sort())
  const res = await call(routes, `${BASE}/state`, 'GET', undefined, '10.0.0.2')
  assert.equal(res.statusCode, 403)
})

test('state route returns config, history and latest fields', async () => {
  const { routes } = mockContext()
  const res = await call(routes, `${BASE}/state`, 'GET')
  assert.equal(res.statusCode, 200)
  const json = JSON.parse(res.body)
  assert.equal(json.ok, true)
  assert.equal(json.version, '1.0.0')
  assert.ok(json.config)
  assert.ok(Array.isArray(json.history))
  assert.ok('latest' in json)
  if (json.history.length) {
    assert.equal(typeof json.history[0].id, 'string')
    assert.ok(Array.isArray(json.history[0].layers))
  }
})

test('config route validates and persists a normalized config', async () => {
  let backup = null
  if (existsSync(CONFIG_FILE)) backup = readFileSync(CONFIG_FILE, 'utf8')
  try {
    const { routes } = mockContext()
    const res = await call(routes, `${BASE}/config`, 'POST', {
      intervalMinutes: 1,
      autoCheck: false,
      apiTargets: [{ label: 'Example', url: 'https://example.com/', tokenEnv: 'EXAMPLE_API_TOKEN' }],
      dnsDomains: ['example.com'],
      meshPeer: 'peer-a',
      sshEnabled: false,
    })
    assert.equal(res.statusCode, 200)
    const json = JSON.parse(res.body)
    assert.equal(json.ok, true)
    assert.equal(json.config.intervalMinutes, 1)
    assert.equal(json.config.autoCheck, false)
    assert.equal(json.config.dnsDomains[0], 'example.com')
    assert.equal(json.config.sshEnabled, false)
    assert.equal(json.config.apiTargets[0].tokenEnv, 'EXAMPLE_API_TOKEN')
    assert.ok(existsSync(CONFIG_FILE))
    const saved = JSON.parse(readFileSync(CONFIG_FILE, 'utf8'))
    assert.equal(saved.intervalMinutes, 1)
  } finally {
    if (backup === null) {
      if (existsSync(CONFIG_FILE)) writeFileSync(CONFIG_FILE, JSON.stringify({}), 'utf8')
    } else {
      mkdirSync(join(homedir(), '.dsh', 'the-one-network-guardian'), { recursive: true })
      writeFileSync(CONFIG_FILE, backup, 'utf8')
    }
  }
})

test('wrong method is rejected with 405', async () => {
  const { routes } = mockContext()
  const res = await call(routes, `${BASE}/state`, 'POST')
  assert.equal(res.statusCode, 405)
})

test('report route is text/plain and includes the disclaimer', async () => {
  const { routes } = mockContext()
  const res = await call(routes, `${BASE}/report`, 'GET')
  assert.equal(res.statusCode, 200)
  assert.match(res.headers['content-type'], /text\/plain/)
  assert.match(res.body, /Network Guardian/)
})

test('run stores a full report, history detail and confirmed clear work', async () => {
  const backup = {}
  for (const file of [HISTORY_FILE, LATEST_FILE]) {
    backup[file] = existsSync(file) ? readFileSync(file, 'utf8') : null
  }
  try {
    const { routes } = mockContext()
    const runRes = await call(routes, `${BASE}/run`, 'POST')
    assert.equal(runRes.statusCode, 200)
    const runJson = JSON.parse(runRes.body)
    assert.equal(runJson.ok, true)
    const report = runJson.report
    assert.equal(typeof report.id, 'string')
    assert.equal(report.layers.length, 6)
    assert.ok(report.layers.every((layer) => Array.isArray(layer.details)))

    const stateRes = await call(routes, `${BASE}/state`, 'GET')
    const state = JSON.parse(stateRes.body)
    assert.equal(state.history[0].id, report.id)

    const itemRes = await call(routes, `${BASE}/history/item?id=${encodeURIComponent(report.id)}`, 'GET')
    assert.equal(itemRes.statusCode, 200)
    const item = JSON.parse(itemRes.body)
    assert.equal(item.report.id, report.id)
    assert.equal(item.report.layers.length, 6)

    const reportRes = await call(routes, `${BASE}/report?id=${encodeURIComponent(report.id)}`, 'GET')
    assert.equal(reportRes.statusCode, 200)
    assert.match(reportRes.body, /脱敏诊断报告/)

    const denied = await call(routes, `${BASE}/history/clear`, 'POST', {})
    assert.equal(denied.statusCode, 400)

    const cleared = await call(routes, `${BASE}/history/clear`, 'POST', { confirm: true })
    assert.equal(cleared.statusCode, 200)
    const after = JSON.parse((await call(routes, `${BASE}/state`, 'GET')).body)
    assert.equal(after.history.length, 0)
  } finally {
    for (const [file, content] of Object.entries(backup)) {
      mkdirSync(join(homedir(), '.dsh', 'the-one-network-guardian'), { recursive: true })
      if (content === null) writeFileSync(file, '[]', 'utf8')
      else writeFileSync(file, content, 'utf8')
    }
  }
})

test('a concurrent manual run is rejected with 409', async () => {
  const { routes } = mockContext()
  const first = call(routes, `${BASE}/run`, 'POST')
  const secondRes = await call(routes, `${BASE}/run`, 'POST')
  assert.equal(secondRes.statusCode, 409)
  const firstRes = await first
  assert.ok([200, 500].includes(firstRes.statusCode))
})

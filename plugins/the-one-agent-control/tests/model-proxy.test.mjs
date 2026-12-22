import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { createModelProxy } from '../cloud/sidecar/model-proxy.mjs'

const PROXY_TOKEN = 'proxy-token-0123456789abcdef'
const UPSTREAM_KEY = 'upstream-key-synthetic-0123456789'
const MODEL = 'deepseek-chat'

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return server.address().port
}

function sse(events) {
  return events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('')
}

function validStream() {
  return sse([
    { type: 'message_start', message: { id: 'msg_test', type: 'message', role: 'assistant', model: MODEL, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 3, output_tokens: 0 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'FAKE PROXY REPORT' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 4 } },
    { type: 'message_stop' },
  ])
}

async function startFixture({ holdMessages = null, messageStatus = 200 } = {}) {
  const calls = []
  const realKeys = []
  const authTokens = []
  const upstream = http.createServer(async (req, res) => {
    calls.push({ method: req.method, path: req.url })
    realKeys.push(req.headers['x-api-key'])
    authTokens.push(req.headers['authorization'])
    if (req.url === '/models') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ data: [] }))
      return
    }
    if (req.url.endsWith('/v1/messages') && req.method === 'POST') {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      calls.push({ method: 'BODY', model: body.model, stream: body.stream, max_tokens: body.max_tokens })
      if (holdMessages) { await holdMessages(req, res); return }
      res.writeHead(messageStatus, { 'content-type': 'text/event-stream' })
      res.end(validStream())
      return
    }
    res.writeHead(404); res.end()
  })
  const upstreamPort = await listen(upstream)
  const logs = []
  const proxy = createModelProxy({
    listenHost: '127.0.0.1',
    listenPort: 0,
    authToken: PROXY_TOKEN,
    upstreamApiKey: UPSTREAM_KEY,
    upstreamBase: `http://127.0.0.1:${upstreamPort}/anthropic`,
    allowedModels: [MODEL],
    maxConcurrency: 1,
    timeoutMs: 1500,
    logger: (event) => logs.push(event),
  })
  await proxy.start()
  const port = proxy.server.address().port
  return { proxy, upstream, upstreamPort, port, calls, realKeys, authTokens, logs }
}

async function closeFixture(fixture) {
  await fixture.proxy.stop()
  await new Promise((resolve) => fixture.upstream.close(resolve))
}

test('defaults and caps output tokens, rejects invalid values', async () => {
  const f = await startFixture()
  try {
    for (const value of [undefined, 999999, 128, 0]) {
      const body = { model: MODEL, messages: [], ...(value === undefined ? {} : { max_tokens: value }) }
      const res = await fetch(`http://127.0.0.1:${f.port}/v1/messages`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': PROXY_TOKEN }, body: JSON.stringify(body) })
      assert.equal(res.status, value === 0 ? 400 : 200)
      await res.text()
    }
    assert.deepEqual(f.calls.filter((c) => c.method === 'BODY').map((c) => c.max_tokens), [4096, 4096, 128])
  } finally { await closeFixture(f) }
})

test('forwards a scoped Messages stream with the upstream key, not the proxy token', async () => {
  const f = await startFixture()
  try {
    const res = await fetch(`http://127.0.0.1:${f.port}/v1/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': PROXY_TOKEN },
      body: JSON.stringify({ model: MODEL, max_tokens: 128, stream: true, messages: [{ role: 'user', content: 'review' }] }),
    })
    assert.equal(res.status, 200)
    const text = await res.text()
    assert.match(text, /FAKE PROXY REPORT/)
    assert.equal(f.realKeys.at(-1), UPSTREAM_KEY)
    assert.notEqual(f.realKeys.at(-1), PROXY_TOKEN)
    assert.equal(f.realKeys.includes(PROXY_TOKEN), false)
    assert.equal(f.authTokens.includes(`Bearer ${UPSTREAM_KEY}`), false)
    assert.equal(JSON.stringify(f.logs).includes(UPSTREAM_KEY), false)
    assert.equal(JSON.stringify(f.logs).includes(PROXY_TOKEN), false)
  } finally { await closeFixture(f) }
})

test('rejects missing/wrong proxy auth before contacting upstream', async () => {
  const f = await startFixture()
  try {
    for (const headers of [{}, { 'x-api-key': 'wrong-token' }, { 'x-api-key': PROXY_TOKEN + 'x' }]) {
      const res = await fetch(`http://127.0.0.1:${f.port}/v1/messages`, {
        method: 'POST', headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ model: MODEL, messages: [] }),
      })
      assert.equal(res.status, 401)
    }
    assert.equal(f.calls.length, 0)
  } finally { await closeFixture(f) }
})

test('enforces path and model scope', async () => {
  const f = await startFixture()
  try {
    const badPath = await fetch(`http://127.0.0.1:${f.port}/v1/files`, { headers: { 'x-api-key': PROXY_TOKEN } })
    assert.equal(badPath.status, 404)
    const badModel = await fetch(`http://127.0.0.1:${f.port}/v1/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': PROXY_TOKEN },
      body: JSON.stringify({ model: 'other-model', messages: [] }),
    })
    assert.equal(badModel.status, 403)
    const wrongMethod = await fetch(`http://127.0.0.1:${f.port}/v1/messages`, {
      method: 'GET', headers: { 'x-api-key': PROXY_TOKEN },
    })
    assert.equal(wrongMethod.status, 405)
  } finally { await closeFixture(f) }
})

test('limits concurrent requests and releases the slot', async () => {
  let releaseHold
  const hold = new Promise((resolve) => { releaseHold = resolve })
  const f = await startFixture({
    holdMessages: async (req, res) => {
      await hold
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(validStream())
    },
  })
  try {
    const first = fetch(`http://127.0.0.1:${f.port}/v1/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': PROXY_TOKEN },
      body: JSON.stringify({ model: MODEL, max_tokens: 128, stream: true, messages: [] }),
    })
    await new Promise((resolve) => setTimeout(resolve, 100))
    const second = await fetch(`http://127.0.0.1:${f.port}/v1/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': PROXY_TOKEN },
      body: JSON.stringify({ model: MODEL, max_tokens: 128, stream: true, messages: [] }),
    })
    assert.equal(second.status, 429)
    releaseHold()
    assert.equal((await first).status, 200)
    await new Promise((resolve) => setTimeout(resolve, 50))
    const third = await fetch(`http://127.0.0.1:${f.port}/v1/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': PROXY_TOKEN },
      body: JSON.stringify({ model: MODEL, max_tokens: 128, stream: true, messages: [] }),
    })
    assert.equal(third.status, 200)
  } finally { releaseHold?.(); await closeFixture(f) }
})

test('returns a timeout instead of hanging', async () => {
  const f = await startFixture({
    holdMessages: async () => { /* hold forever until proxy aborts */ },
  })
  try {
    const res = await fetch(`http://127.0.0.1:${f.port}/v1/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': PROXY_TOKEN },
      body: JSON.stringify({ model: MODEL, max_tokens: 128, stream: true, messages: [] }),
    })
    assert.equal(res.status, 504)
    const body = await res.text()
    assert.match(body, /upstream_timeout/)
  } finally { await closeFixture(f) }
})

test('client abort cancels upstream and releases the slot', async () => {
  let upstreamAborted = false
  const f = await startFixture({
    holdMessages: async (req, res) => {
      req.on('aborted', () => { upstreamAborted = true })
      res.on('close', () => { upstreamAborted = true })
      // Never respond; proxy must abort this request when the client leaves.
    },
  })
  try {
    const controller = new AbortController()
    const request = fetch(`http://127.0.0.1:${f.port}/v1/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': PROXY_TOKEN },
      body: JSON.stringify({ model: MODEL, max_tokens: 128, stream: true, messages: [] }),
      signal: controller.signal,
    }).catch(() => null)
    await new Promise((resolve) => setTimeout(resolve, 100))
    controller.abort()
    await request
    await new Promise((resolve) => setTimeout(resolve, 150))
    assert.equal(upstreamAborted, true)
    const after = await fetch(`http://127.0.0.1:${f.port}/health`)
    assert.equal(after.status, 200)
  } finally { await closeFixture(f) }
})

test('health is exposed but no model data is returned', async () => {
  const f = await startFixture()
  try {
    const res = await fetch(`http://127.0.0.1:${f.port}/health`)
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { ok: true })
  } finally { await closeFixture(f) }
})

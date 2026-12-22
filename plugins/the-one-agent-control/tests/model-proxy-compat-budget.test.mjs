import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, writeFileSync, chmodSync, statSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createModelProxy } from '../cloud/sidecar/model-proxy.mjs'

const auth = 'only-for-synthetic-proxy-test-0123456789'
const upstreamKey = 'only-for-synthetic-upstream-test-0123456789'

async function fixture(opts = {}) {
  const seen = []
  const upstream = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/anthropic/v1/messages') {
      res.writeHead(404); res.end(); return
    }
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    seen.push({ json: JSON.parse(Buffer.concat(chunks).toString('utf8')), key: req.headers['x-api-key'] })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'text', text: 'FAKE' }], usage: { input_tokens: 10, output_tokens: 1 } }))
  })
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve))
  const proxy = createModelProxy({
    listenHost: '127.0.0.1', listenPort: 0, upstreamBase: `http://127.0.0.1:${upstream.address().port}/anthropic`,
    authToken: auth, upstreamApiKey: upstreamKey, allowedModels: ['deepseek-chat'],
    maxOutputTokens: 40, maxRequests: 2, maxReservedOutputTokens: 70,
    ...opts,
  })
  await proxy.start()
  return {
    proxy, seen, upstream,
    url: `http://127.0.0.1:${proxy.server.address().port}/v1/messages`,
    async close() { await proxy.stop(); await new Promise((resolve) => upstream.close(resolve)) },
  }
}
function send(url, body, token = auth) {
  return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': token }, body: JSON.stringify({ model: 'deepseek-chat', stream: false, messages: [{ role: 'user', content: 'test' }], ...body }) })
}

test('DSH-compatible max_tokens: missing defaults, excess clamps, without HTTP 400', async () => {
  const f = await fixture()
  try {
    assert.equal((await send(f.url, {})).status, 200)
    assert.equal((await send(f.url, { max_tokens: 99999 })).status, 429, 'reserved-token quota applies after first request')
    assert.equal(f.seen[0].json.max_tokens, 40)
    assert.equal(f.seen[0].key, upstreamKey)
    assert.notEqual(f.seen[0].key, auth)
  } finally { await f.close() }
  const g = await fixture({ maxReservedOutputTokens: 120 })
  try {
    assert.equal((await send(g.url, { max_tokens: 500 })).status, 200)
    assert.equal(g.seen[0].json.max_tokens, 40)
  } finally { await g.close() }
})

test('invalid explicit max_tokens rejected but no upstream call', async () => {
  const f = await fixture()
  try {
    for (const bad of [-1, 0, '200', null, 1.5]) {
      const res = await send(f.url, { max_tokens: bad })
      assert.equal(res.status, 400)
      assert.equal((await res.json()).error, 'invalid_max_tokens')
    }
    assert.equal(f.seen.length, 0)
  } finally { await f.close() }
})

test('persistent request/output quota survives proxy restart without resetting', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-model-budget-'))
  const budgetFile = join(dir, 'journal.jsonl')
  let f
  try {
    f = await fixture({ budgetFile })
    assert.equal((await send(f.url, { max_tokens: 30 })).status, 200)
    await f.close(); f = null
    assert.equal(statSync(budgetFile).mode & 0o077, 0, 'journal must not be group/world readable')
    const g = await fixture({ budgetFile })
    f = g
    assert.equal(g.proxy.usedRequests, 1)
    assert.equal(g.proxy.reservedOutputTokens, 30)
    assert.equal((await send(g.url, { max_tokens: 40 })).status, 200)
    assert.equal((await send(g.url, { max_tokens: 1 })).status, 429)
    assert.equal(g.proxy.usedRequests, 2)
    assert.equal(g.proxy.reservedOutputTokens, 70)
    assert.equal(readFileSync(budgetFile, 'utf8').trim().split('\n').length, 2)
  } finally {
    await f?.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('corrupted or non-private budget journal fails closed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-model-budget-corrupt-'))
  const budgetFile = join(dir, 'journal.jsonl')
  try {
    writeFileSync(budgetFile, '{invalid\n', { mode: 0o600 })
    assert.throws(() => createModelProxy({ budgetFile }), SyntaxError)
    writeFileSync(budgetFile, '{"version":1,"tokens":10}\n')
    chmodSync(budgetFile, 0o644)
    assert.throws(() => createModelProxy({ budgetFile }), /private regular file/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

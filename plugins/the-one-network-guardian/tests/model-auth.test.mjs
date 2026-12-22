import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {
  classifyModelAuth,
  collectModelAuth,
  parsePiAiProviders,
  probeModelProvider,
} from '../lib/model-auth.mjs'

async function mockServer(status, body = '{}') {
  const seen = []
  const server = http.createServer((req, res) => {
    seen.push({ url: req.url, authorization: req.headers.authorization, apiKey: req.headers['x-api-key'] })
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(body)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const baseURL = `http://127.0.0.1:${server.address().port}`
  return { baseURL, server, seen, close: () => new Promise((resolve) => server.close(resolve)) }
}

const provider = (baseURL) => ({ id: 'test-provider', name: 'Test', baseURL, apiKeyEnv: 'TEST_API_KEY' })

test('parsePiAiProviders reads provider baseURL and apiKeyEnv', () => {
  const patch = [
    '- id: llm-pi-ai',
    '  name: "@deepseek-ai/dsh-llm-pi-ai"',
    '  config:',
    '    providers:',
    '      kimi:',
    '        displayName: Kimi',
    '        api: openai-completions',
    '        baseURL: https://api.moonshot.cn/v1',
    '        apiKeyEnv: KIMI_API_KEY',
    '      code77:',
    '        displayName: 77code',
    '        baseURL: https://77code.fun/v1',
    '        apiKeyEnv: CODE77_API_KEY',
    '- id: ui-theme',
  ].join('\n')
  const providers = parsePiAiProviders(patch)
  assert.equal(providers.length, 2)
  assert.deepEqual(providers[0], {
    id: 'kimi', name: 'Kimi', baseURL: 'https://api.moonshot.cn/v1', apiKeyEnv: 'KIMI_API_KEY',
  })
  assert.equal(providers[1].baseURL, 'https://77code.fun/v1')
})

test('200 listing means auth valid (no billable call)', async () => {
  const mock = await mockServer(200, JSON.stringify({ data: [{ id: 'a' }, { id: 'b' }] }))
  try {
    const result = await probeModelProvider(provider(mock.baseURL), 'sk-test-key', 2000)
    assert.equal(result.status, 'ok')
    assert.equal(result.httpStatus, 200)
    assert.equal(result.modelCount, 2)
    assert.equal(result.network, 'reachable')
    assert.equal(result.hasKey, true)
    assert.ok(mock.seen[0].authorization.includes('Bearer sk-test-key'))
  } finally {
    await mock.close()
  }
})

test('401/403 are auth failures, never business normal', async () => {
  for (const status of [401, 403]) {
    const mock = await mockServer(status)
    try {
      const result = await probeModelProvider(provider(mock.baseURL), 'sk-test-key', 2000)
      assert.equal(result.status, 'fail')
      assert.equal(result.httpStatus, status)
      assert.equal(result.errorCode, `HTTP ${status}`)
      assert.match(result.detail, /网络可达/)
      assert.notEqual(result.status, 'ok')
    } finally {
      await mock.close()
    }
  }
})

test('429 is a warning, 500 is a failure', async () => {
  const limited = await mockServer(429)
  try {
    const result = await probeModelProvider(provider(limited.baseURL), 'sk-test-key', 2000)
    assert.equal(result.status, 'warn')
    assert.equal(result.errorCode, 'HTTP 429')
  } finally {
    await limited.close()
  }
  const broken = await mockServer(500)
  try {
    const result = await probeModelProvider(provider(broken.baseURL), 'sk-test-key', 2000)
    assert.equal(result.status, 'fail')
    assert.equal(result.errorCode, 'HTTP 500')
  } finally {
    await broken.close()
  }
})

test('missing key is N/A, not a failure; unreachable network is a failure', async () => {
  const missing = classifyModelAuth({ hasKey: false })
  assert.equal(missing.status, 'na')
  const unreachable = await probeModelProvider(provider('http://127.0.0.1:1'), 'sk-test-key', 800)
  assert.equal(unreachable.status, 'fail')
  assert.equal(unreachable.network, 'unreachable')
  assert.ok(unreachable.errorCode)
})

test('collectModelAuth resolves DSH credentials but never leaks the key', async () => {
  const mock = await mockServer(200, JSON.stringify({ data: [] }))
  try {
    const secret = 'sk-super-secret-value-123'
    const results = await collectModelAuth([provider(mock.baseURL)], async () => ({ value: secret }), 2000)
    assert.equal(results.length, 1)
    assert.equal(results[0].status, 'ok')
    assert.equal(results[0].hasKey, true)
    const serialized = JSON.stringify(results)
    assert.ok(!serialized.includes(secret))
    assert.ok(!serialized.includes('super-secret'))
    assert.ok(mock.seen[0].authorization.includes(secret))
  } finally {
    await mock.close()
  }
})

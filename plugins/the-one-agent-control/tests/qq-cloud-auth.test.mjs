import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import http from 'node:http'
import https from 'node:https'
import { createBridgeTokenFileAuthProvider, createBridgeHttpClient, validateBridgeTarget, BridgeAuthError } from '../lib/qq-cloud-auth.mjs'

const TOKEN = 'test-bridge-token-0123456789abcdef0123456789abcdef'
const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')
const TEST_CERT = join(FIXTURES, 'test-cert.pem')
const TEST_KEY = join(FIXTURES, 'test-key.pem')
let root

test.before(() => { root = mkdtempSync(join(tmpdir(), 'qq-cloud-auth-')) })
test.after(() => { try { rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* Windows temp handle */ } })

test('reads a valid Bridge Token without exposing it in errors', async () => {
  const file = join(root, 'bridge.token')
  writeFileSync(file, `${TOKEN}\n`, { encoding: 'utf8', mode: 0o600 })
  const provider = createBridgeTokenFileAuthProvider({ tokenFile: file, forbiddenRoots: [join(root, 'repo')] })
  const headers = await provider.authProvider({ method: 'GET', url: 'http://local' })
  assert.deepEqual(headers, { authorization: `Bearer ${TOKEN}` })
  assert.equal(await provider.validate(), true)
})

test('allows group-readable 0640 for a dedicated gateway group, rejects world-readable 0644', { skip: process.platform === 'win32' }, async () => {
  const file = join(root, 'scoped.token')
  writeFileSync(file, TOKEN, { encoding: 'utf8', mode: 0o640 })
  const provider = createBridgeTokenFileAuthProvider({ tokenFile: file })
  assert.equal(await provider.validate(), true)
  chmodSync(file, 0o644)
  await assert.rejects(() => provider.validate(), (e) => e.code === 'TOKEN_FILE_PERMISSIONS')
})

test('rejects a token file inside the plugin/source tree', async () => {
  const repo = join(root, 'repo')
  const file = join(repo, 'bridge.token')
  mkdirSync(repo, { recursive: true })
  writeFileSync(file, TOKEN, 'utf8')
  const provider = createBridgeTokenFileAuthProvider({ tokenFile: file, forbiddenRoots: [repo] })
  await assert.rejects(() => provider.validate(), (error) => error instanceof BridgeAuthError && error.code === 'TOKEN_FILE_INSIDE_REPO')
})

test('fails closed for missing, short and whitespace tokens', async () => {
  const missing = createBridgeTokenFileAuthProvider({ tokenFile: join(root, 'missing.token') })
  await assert.rejects(() => missing.validate(), (error) => error instanceof BridgeAuthError && error.code === 'TOKEN_FILE_UNAVAILABLE')
  const shortFile = join(root, 'short.token')
  writeFileSync(shortFile, 'too-short', { encoding: 'utf8', mode: 0o600 })
  const short = createBridgeTokenFileAuthProvider({ tokenFile: shortFile })
  await assert.rejects(() => short.validate(), (error) => error instanceof BridgeAuthError && error.code === 'TOKEN_INVALID')
  const whitespaceFile = join(root, 'space.token')
  writeFileSync(whitespaceFile, `${TOKEN}\n${TOKEN}`, { encoding: 'utf8', mode: 0o600 })
  const whitespace = createBridgeTokenFileAuthProvider({ tokenFile: whitespaceFile })
  await assert.rejects(() => whitespace.validate(), (error) => error instanceof BridgeAuthError && error.code === 'TOKEN_INVALID')
})

test('reads a rotated token on the next request', async () => {
  const file = join(root, 'rotate.token')
  writeFileSync(file, TOKEN, { encoding: 'utf8', mode: 0o600 })
  const provider = createBridgeTokenFileAuthProvider({ tokenFile: file })
  assert.equal((await provider.authProvider()).authorization, `Bearer ${TOKEN}`)
  writeFileSync(file, 'rotated-bridge-token-abcdefghijklmnopqrstuvwxyz', 'utf8')
  assert.equal((await provider.authProvider()).authorization, 'Bearer rotated-bridge-token-abcdefghijklmnopqrstuvwxyz')
})

test('HTTP client speaks local JSON and preserves headers without admin credentials', async () => {
  const received = []
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    received.push({ method: req.method, url: req.url, authorization: req.headers.authorization, body: Buffer.concat(chunks).toString('utf8') })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: true, method: req.method }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const origin = `http://127.0.0.1:${server.address().port}`
    const client = await createBridgeHttpClient({ baseUrl: origin, insecureHttpOrigin: origin })
    const result = await client({
      method: 'POST',
      url: `http://127.0.0.1:${server.address().port}/bridge/v1/tasks`,
      headers: { authorization: `Bearer ${TOKEN}` },
      body: { hello: 'world' },
    })
    assert.equal(result.status, 200)
    assert.deepEqual(result.body, { ok: true, method: 'POST' })
    assert.equal(received[0].authorization, `Bearer ${TOKEN}`)
    assert.equal(received[0].body, JSON.stringify({ hello: 'world' }))
  } finally {
    server.close()
  }
})

test('refuses redirects rather than following a credential-bearing request', async () => {
  let unexpectedRequests = 0
  const other = http.createServer((req, res) => { unexpectedRequests++; res.end() })
  await new Promise((resolve) => other.listen(0, '127.0.0.1', resolve))
  const otherOrigin = `http://127.0.0.1:${other.address().port}`
  const server = http.createServer((req, res) => {
    res.writeHead(302, { location: `${otherOrigin}/elsewhere` })
    res.end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const origin = `http://127.0.0.1:${server.address().port}`
    const client = await createBridgeHttpClient({ baseUrl: origin, insecureHttpOrigin: origin })
    const headers = { authorization: `Bearer ${TOKEN}` }
    await assert.rejects(() => client({ method: 'GET', url: otherOrigin, headers }), { code: 'INSECURE_HTTP_REFUSED' })
    await assert.rejects(
      () => client({ method: 'GET', url: `${origin}/bridge/v1/tasks`, headers }),
      (error) => error instanceof BridgeAuthError && error.code === 'BRIDGE_REDIRECT_REFUSED',
    )
    assert.equal(unexpectedRequests, 0)
  } finally {
    server.close()
    other.close()
  }
})

test('rejects credential-bearing URLs and invalid CA files', async () => {
  const client = await createBridgeHttpClient()
  await assert.rejects(() => client({ method: 'GET', url: 'http://user:pass@127.0.0.1:1/', headers: { authorization: `Bearer ${TOKEN}` } }), { code: 'INVALID_BRIDGE_URL' })
  await assert.rejects(
    () => createBridgeHttpClient({ caFile: join(root, 'no-such-ca.pem') }),
    (error) => error instanceof BridgeAuthError && error.code === 'CA_FILE_UNAVAILABLE',
  )
})

test('plain HTTP requires an exact authorized origin; legacy booleans grant nothing', async () => {
  assert.throws(
    () => validateBridgeTarget('http://8.8.8.8:8788'),
    (error) => error instanceof BridgeAuthError && error.code === 'INSECURE_HTTP_REFUSED',
  )
  assert.throws(
    () => validateBridgeTarget('http://100.94.118.96:8788'),
    (error) => error instanceof BridgeAuthError && error.code === 'INSECURE_HTTP_REFUSED',
  )
  const authorized = 'http://100.94.118.96:8788'
  const options = { baseUrl: authorized, insecureHttpOrigin: authorized }
  assert.equal(validateBridgeTarget(`${authorized}/bridge/v1/tasks`, options).origin, authorized)
  assert.throws(() => validateBridgeTarget(authorized, { allowInsecureTailscale: true }), { code: 'INSECURE_HTTP_REFUSED' })
  const client = await createBridgeHttpClient(options)
  for (const url of ['http://100.94.118.97:8788', 'http://100.94.118.96:8789', 'http://192.0.2.5:8788']) {
    await assert.rejects(() => client({ method: 'GET', url, headers: { authorization: `Bearer ${TOKEN}` } }), { code: 'INSECURE_HTTP_REFUSED' })
  }
  await assert.rejects(() => client({ method: 'GET', url: 'https://192.0.2.5:8788' }), { code: 'BRIDGE_ORIGIN_MISMATCH' })
  assert.throws(() => validateBridgeTarget('http://192.0.2.5:8788', { insecureHttpOrigin: 'http://192.0.2.5:8788' }), { code: 'INSECURE_HTTP_REFUSED' })
  assert.throws(
    () => validateBridgeTarget('http://127.0.0.1:8788'),
    (error) => error instanceof BridgeAuthError && error.code === 'INSECURE_HTTP_REFUSED',
  )
  assert.doesNotThrow(() => validateBridgeTarget('https://example.com:443'))
})

test('HTTP client refuses a public HTTP target before opening a socket', async () => {
  const client = await createBridgeHttpClient()
  await assert.rejects(
    () => client({ method: 'GET', url: 'http://8.8.8.8:8788/bridge/v1/tasks', headers: { authorization: `Bearer ${TOKEN}` } }),
    (error) => error instanceof BridgeAuthError && error.code === 'INSECURE_HTTP_REFUSED',
  )
})

test('HTTPS verifies the certificate by default and accepts an explicitly trusted CA', async () => {
  const server = https.createServer({ cert: readFileSync(TEST_CERT), key: readFileSync(TEST_KEY) }, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: true }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const url = `https://127.0.0.1:${server.address().port}/bridge/v1/tasks`
    const untrusted = await createBridgeHttpClient()
    await assert.rejects(
      () => untrusted({ method: 'GET', url, headers: {} }),
      (error) => error instanceof BridgeAuthError && error.code === 'BRIDGE_NETWORK_ERROR' && /certificate|self.signed|DEPTH_ZERO|UNABLE_TO_VERIFY/i.test(error.message),
    )
    const trusted = await createBridgeHttpClient({ caFile: TEST_CERT })
    const result = await trusted({ method: 'GET', url, headers: {} })
    assert.equal(result.status, 200)
    assert.deepEqual(result.body, { ok: true })
  } finally {
    server.close()
  }
})

test('an unresponsive local HTTP server produces a bounded Bridge timeout', { timeout: 5000 }, async () => {
  const server = http.createServer((req) => { req.resume() })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  try {
    const client = await createBridgeHttpClient({ baseUrl: origin, insecureHttpOrigin: origin, timeoutMs: 1000 })
    await assert.rejects(() => client({ method: 'POST', url: `${origin}/bridge/v1/tasks`, body: {} }), { code: 'BRIDGE_TIMEOUT' })
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})


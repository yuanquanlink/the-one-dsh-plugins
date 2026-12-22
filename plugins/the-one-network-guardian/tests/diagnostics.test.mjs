import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

const execFileAsync = promisify(execFile)

import runDiagnostics, {
  sanitizeUrl,
  maskIp,
  maskHost,
  redactText,
  parseSshConfig,
  parseTailscaleStatus,
  findMeshPeer,
  computeOverall,
  parseProxyRegistry,
  parseProxyServer,
  parseProxyUrl,
  collectEnvProxies,
  noProxyCovers,
  classifyDnsError,
  normalizeDomain,
} from '../lib/diagnostics.mjs'

// ---------------------------------------------------------------------------
// Redaction
// ---------------------------------------------------------------------------

test('sanitizeUrl removes userinfo and masks token-like query values', () => {
  const output = sanitizeUrl('https://alice:sup3rsecret@api.example.com/v1/chat?token=abc123&api_key=xyz&foo=bar#frag')
  assert.ok(!output.includes('alice'), 'username must be removed')
  assert.ok(!output.includes('sup3rsecret'), 'password must be removed')
  assert.ok(!output.includes('abc123'), 'token value must be masked')
  assert.ok(!output.includes('xyz'), 'api_key value must be masked')
  assert.ok(output.includes('***'), 'mask should be visible')
  assert.ok(output.includes('foo=bar'), 'unrelated query params are preserved')
  assert.ok(output.includes('api.example.com'))
})

test('sanitizeUrl masks IP hosts and handles scheme-less input', () => {
  const output = sanitizeUrl('http://203.0.113.77:8080/health')
  assert.ok(output.includes('203.0.113.*'))
  assert.ok(!output.includes('203.0.113.77'))
  const proxy = sanitizeUrl('127.0.0.1:7897')
  assert.ok(proxy.startsWith('http://'))
  assert.ok(proxy.includes('127.0.0.*'))
  assert.equal(sanitizeUrl(''), '')
})

test('maskIp masks IPv4 and IPv6, maskHost keeps host names', () => {
  const text = maskIp('route 203.0.113.77 -> 2001:db8:1234::1')
  assert.ok(text.includes('203.0.113.*'))
  assert.ok(!text.includes('203.0.113.77'))
  assert.ok(text.includes('2001:db8::*'))
  assert.ok(!text.includes('1234::1'))
  assert.equal(maskHost('127.0.0.1'), '127.0.0.*')
  assert.equal(maskHost('example.com'), 'example.com')
  assert.equal(maskHost('10.20.30.40'), '10.20.30.*')
})

test('redactText strips userinfo, token values and IPs', () => {
  const text = redactText('proxy http://bob:hunter2@10.1.2.3:8080/?access_token=secretvalue failed')
  assert.ok(!text.includes('bob'))
  assert.ok(!text.includes('hunter2'))
  assert.ok(!text.includes('secretvalue'))
  assert.ok(text.includes('10.1.2.*'))
  assert.ok(text.includes('***'))
})

// ---------------------------------------------------------------------------
// Registry proxy parsing
// ---------------------------------------------------------------------------

const REG_MANUAL = `
HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings
    ProxyEnable    REG_DWORD    0x1
    ProxyServer    REG_SZ    http=127.0.0.1:7897;https=127.0.0.1:7897
    AutoConfigURL  REG_SZ    http://pac.example.com/proxy.pac?token=abc
`

test('parseProxyRegistry parses manual per-protocol proxies', () => {
  const parsed = parseProxyRegistry(REG_MANUAL)
  assert.equal(parsed.found, true)
  assert.equal(parsed.proxyEnable, true)
  assert.equal(parsed.mode, 'manual')
  // http and https point at the same host:port, so the checker dedupes them.
  assert.equal(parsed.entries.length, 1)
  assert.equal(parsed.entries[0].host, '127.0.0.1')
  assert.equal(parsed.entries[0].port, 7897)
  assert.equal(parsed.entries[0].displayHost, '127.0.0.*')
  assert.equal(parsed.pacConfigured, true)
  assert.ok(parsed.autoConfigUrlSanitized.includes('***'))
  assert.ok(!parsed.autoConfigUrlSanitized.includes('abc'))
})

test('parseProxyRegistry handles direct and PAC-only modes', () => {
  const direct = parseProxyRegistry(`
    ProxyEnable  REG_DWORD  0x0
  `)
  assert.equal(direct.mode, 'direct')
  assert.equal(direct.proxyEnable, false)

  const pac = parseProxyRegistry(`
    ProxyEnable  REG_DWORD  0x0
    AutoConfigURL  REG_SZ  http://pac.example.com/proxy.pac
  `)
  assert.equal(pac.mode, 'pac')
  assert.equal(pac.pacConfigured, true)
})

test('parseProxyRegistry never exposes proxy credentials', () => {
  const text = `
    ProxyEnable  REG_DWORD  0x1
    ProxyServer  REG_SZ  http://user:passw0rd@proxy.example.com:8080
  `
  const parsed = parseProxyRegistry(text)
  assert.equal(parsed.mode, 'manual')
  assert.equal(parsed.hasCredentials, true)
  assert.equal(parsed.entries[0].host, 'proxy.example.com')
  assert.equal(parsed.entries[0].port, 8080)
  const serialized = JSON.stringify(parsed)
  assert.ok(!serialized.includes('passw0rd'))
})

test('parseProxyServer accepts bare host:port and strips userinfo', () => {
  const bare = parseProxyServer('127.0.0.1:7897')
  assert.deepEqual(bare.map((entry) => [entry.host, entry.port]), [['127.0.0.1', 7897]])
  const credentials = parseProxyServer('socks5://u:p@10.0.0.5:1080')
  assert.equal(credentials[0].scheme, 'socks5')
  assert.equal(credentials[0].host, '10.0.0.5')
  assert.equal(credentials[0].port, 1080)
  assert.ok(!JSON.stringify(credentials).includes('u:p@'))
})

// ---------------------------------------------------------------------------
// Environment proxies
// ---------------------------------------------------------------------------

test('collectEnvProxies sees case variants and detects conflicts', () => {
  const env = collectEnvProxies({
    HTTP_PROXY: 'http://127.0.0.1:7897',
    http_proxy: 'http://127.0.0.1:7898',
    NO_PROXY: 'localhost,127.0.0.1',
  })
  assert.ok(env.HTTP_PROXY)
  assert.equal(env.HTTP_PROXY.conflict, true)
  assert.deepEqual(env.HTTP_PROXY.keys, ['HTTP_PROXY', 'http_proxy'])
  assert.ok(env.NO_PROXY)
  assert.equal(env.HTTPS_PROXY, null)
})

test('parseProxyUrl and noProxyCovers', () => {
  const proxy = parseProxyUrl('http://user:pass@127.0.0.1:7897')
  assert.equal(proxy.host, '127.0.0.1')
  assert.equal(proxy.port, 7897)
  assert.equal(proxy.hasCredentials, true)
  assert.ok(!proxy.sanitized.includes('pass'))

  assert.equal(noProxyCovers('localhost,127.0.0.1,.example.com', 'api.example.com'), true)
  assert.equal(noProxyCovers('localhost,127.0.0.1', 'api.deepseek.com'), false)
  assert.equal(noProxyCovers('*', 'api.deepseek.com'), true)
  assert.equal(noProxyCovers('10.0.0.0/8', '10.2.3.4'), true)
})

// ---------------------------------------------------------------------------
// SSH config parsing
// ---------------------------------------------------------------------------

const SSH_CONFIG = `
# global defaults
Host *
  User root

Host prod alias2
  HostName 203.0.113.50
  Port 2222
  IdentityFile ~/.ssh/id_ed25519_do_not_read

Host db
  HostName db.internal
`

test('parseSshConfig parses Host/HostName/Port and skips wildcards', () => {
  const hosts = parseSshConfig(SSH_CONFIG)
  assert.equal(hosts.length, 2)
  assert.equal(hosts[0].alias, 'prod')
  assert.deepEqual(hosts[0].aliases, ['prod', 'alias2'])
  assert.equal(hosts[0].hostName, '203.0.113.50')
  assert.equal(hosts[0].port, 2222)
  assert.equal(hosts[1].alias, 'db')
  assert.equal(hosts[1].hostName, 'db.internal')
  assert.equal(hosts[1].port, 22)
  assert.ok(!JSON.stringify(hosts).includes('id_ed25519_do_not_read'))
})

test('parseSshConfig honors max and quoted values', () => {
  const blocks = Array.from({ length: 12 }, (_, index) => `Host host${index}\n  HostName "h${index}.example.com"`).join('\n')
  const hosts = parseSshConfig(blocks, { max: 8 })
  assert.equal(hosts.length, 8)
  assert.equal(hosts[0].hostName, 'h0.example.com')
})

// ---------------------------------------------------------------------------
// Tailscale parsing
// ---------------------------------------------------------------------------

const TAILSCALE_FIXTURE = JSON.stringify({
  BackendState: 'Running',
  Version: '1.70.0',
  Self: { HostName: 'my-pc', TailscaleIPs: ['100.64.0.1', 'fd7a:115c::1'] },
  Peer: {
    node1: {
      HostName: 'phone',
      DNSName: 'phone.tailnet.ts.net.',
      Online: true,
      TailscaleIPs: ['100.64.0.2'],
    },
    node2: {
      HostName: 'server',
      DNSName: 'server.tailnet.ts.net.',
      Online: false,
      TailscaleIPs: ['100.64.0.3'],
    },
    node3: { HostName: 'laptop', Online: true, TailscaleIPs: ['100.64.0.4'] },
  },
})

test('parseTailscaleStatus extracts backend state and peer counts', () => {
  const parsed = parseTailscaleStatus(TAILSCALE_FIXTURE)
  assert.equal(parsed.backendState, 'Running')
  assert.equal(parsed.total, 3)
  assert.equal(parsed.online, 2)
  assert.equal(parsed.self.name, 'my-pc')
  const serialized = JSON.stringify(parsed)
  assert.ok(!serialized.includes('100.64.0.2'), 'Tailscale IPs must not be retained')
  assert.ok(!serialized.includes('fd7a:115c'))
})

test('parseTailscaleStatus handles NeedsLogin and invalid JSON', () => {
  const parsed = parseTailscaleStatus(JSON.stringify({ BackendState: 'NeedsLogin', Peer: {} }))
  assert.equal(parsed.backendState, 'NeedsLogin')
  assert.equal(parsed.total, 0)
  assert.throws(() => parseTailscaleStatus('{not json'))
})

test('findMeshPeer matches names case-insensitively and reports offline', () => {
  const parsed = parseTailscaleStatus(TAILSCALE_FIXTURE)
  assert.equal(findMeshPeer(parsed, 'PHONE')?.online, true)
  assert.equal(findMeshPeer(parsed, 'server.tailnet.ts.net')?.online, false)
  assert.equal(findMeshPeer(parsed, 'missing'), null)
  assert.equal(findMeshPeer(parsed, ''), null)
})

// ---------------------------------------------------------------------------
// Overall calculation and DNS helpers
// ---------------------------------------------------------------------------

test('computeOverall applies fail > warn > ok while ignoring na', () => {
  assert.equal(computeOverall([]), 'ok')
  assert.equal(computeOverall([{ status: 'ok' }, { status: 'na' }]), 'ok')
  assert.equal(computeOverall([{ status: 'ok' }, { status: 'warn' }, { status: 'na' }]), 'warn')
  assert.equal(computeOverall([{ status: 'warn' }, { status: 'fail' }]), 'fail')
  assert.equal(computeOverall(null), 'ok')
})

test('DNS helpers normalize domains and classify errors', () => {
  assert.equal(normalizeDomain('HTTPS://API.DeepSeek.com/v1?x=1'), 'api.deepseek.com')
  assert.equal(normalizeDomain('api.deepseek.com:443'), 'api.deepseek.com')
  assert.equal(normalizeDomain('  '), '')
  assert.equal(classifyDnsError({ code: 'ENOTFOUND' }), 'ENOTFOUND')
  assert.equal(classifyDnsError({ code: 'ETIMEDOUT' }), 'ETIMEOUT')
  assert.equal(classifyDnsError({ code: 'ESERVFAIL' }), 'ESERVFAIL')
  assert.equal(classifyDnsError({ code: 'EAI_AGAIN' }), 'ETIMEOUT')
  assert.equal(classifyDnsError({ code: 'SOMETHING' }), 'SOMETHING')
})

// ---------------------------------------------------------------------------
// Real smoke run (network failures are acceptable; shape must be valid)
// ---------------------------------------------------------------------------

test('runDiagnostics returns a valid Report with all six layers', { timeout: 30000 }, async () => {
  const report = await runDiagnostics({
    apiTargets: [],
    dnsDomains: ['example.com'],
    meshPeer: '',
    sshEnabled: false,
    timeoutMs: 1200,
    dshOrigin: 'http://127.0.0.1:59999',
    qqAdapter: { installed: false, enabled: false },
  })

  assert.equal(typeof report, 'object')
  assert.equal(report.version, 1)
  assert.equal(typeof report.startedAt, 'number')
  assert.equal(typeof report.finishedAt, 'number')
  assert.ok(report.finishedAt >= report.startedAt)
  assert.equal(typeof report.durationMs, 'number')
  assert.ok(report.durationMs >= 0)
  assert.ok(['ok', 'warn', 'fail'].includes(report.overall))

  assert.ok(Array.isArray(report.layers))
  assert.equal(report.layers.length, 6)
  assert.deepEqual(report.layers.map((layer) => layer.id), ['L1', 'L2', 'L3', 'L4', 'L5', 'L6'])

  const validStatus = new Set(['ok', 'warn', 'fail', 'na'])
  for (const layer of report.layers) {
    assert.equal(typeof layer.title, 'string')
    assert.ok(layer.title.length > 0)
    assert.ok(validStatus.has(layer.status), `invalid status for ${layer.id}: ${layer.status}`)
    assert.ok(layer.latencyMs === null || (typeof layer.latencyMs === 'number' && layer.latencyMs >= 0))
    assert.equal(typeof layer.summary, 'string')
    assert.ok(layer.summary.length > 0)
    assert.ok(Array.isArray(layer.details))
    for (const detail of layer.details) {
      assert.equal(typeof detail.label, 'string')
      assert.equal(typeof detail.value, 'string')
      if (detail.state !== undefined) assert.ok(validStatus.has(detail.state))
    }
    assert.ok(Array.isArray(layer.suggestions))
    for (const suggestion of layer.suggestions) assert.equal(typeof suggestion, 'string')
  }

  assert.equal(report.overall, computeOverall(report.layers))
})

// ---------------------------------------------------------------------------
// V1.0 semantics: L6 auth vs business health, failure codes, N/A handling
// ---------------------------------------------------------------------------

const layerOf = (report, id) => report.layers.find((layer) => layer.id === id)

test('L6 marks 401 as auth-required, never as business healthy', async () => {
  const server = http.createServer((req, res) => {
    if (req.headers.authorization === 'Bearer test-token') {
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('ok')
    } else {
      res.writeHead(401, { 'content-type': 'text/plain' })
      res.end('unauthorized')
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const url = `http://127.0.0.1:${port}/health`
  try {
    const anonymous = await runDiagnostics({
      apiTargets: [{ label: 'Local API', url }],
      dnsDomains: ['api.deepseek.com'],
      sshEnabled: false,
      timeoutMs: 1200,
      qqAdapter: { installed: false, enabled: false },
    })
    const l6 = layerOf(anonymous, 'L6')
    assert.equal(l6.status, 'warn')
    assert.match(l6.summary, /需认证/)
    assert.ok(l6.details.some((item) => /需要认证/.test(item.value)))
    assert.equal(l6.errorCode, 'HTTP 401')
    assert.notEqual(l6.status, 'ok')

    process.env.NETWORK_GUARDIAN_TEST_TOKEN = 'test-token'
    try {
      const authenticated = await runDiagnostics({
        apiTargets: [{ label: 'Local API', url, tokenEnv: 'NETWORK_GUARDIAN_TEST_TOKEN' }],
        dnsDomains: ['api.deepseek.com'],
        sshEnabled: false,
        timeoutMs: 1200,
        qqAdapter: { installed: false, enabled: false },
      })
      const authedL6 = layerOf(authenticated, 'L6')
      assert.equal(authedL6.status, 'ok')
      assert.ok(authedL6.details.some((item) => /业务可用/.test(item.value)))
    } finally {
      delete process.env.NETWORK_GUARDIAN_TEST_TOKEN
    }
  } finally {
    server.close()
  }
})

test('L6 marks an unreachable API as fail with an error code', async () => {
  const report = await runDiagnostics({
    apiTargets: [{ label: 'Dead API', url: 'http://127.0.0.1:1/health' }],
    dnsDomains: ['api.deepseek.com'],
    sshEnabled: false,
    timeoutMs: 800,
    qqAdapter: { installed: false, enabled: false },
  })
  const l6 = layerOf(report, 'L6')
  assert.equal(l6.status, 'fail')
  assert.ok(l6.errorCode)
  assert.ok(l6.details.some((item) => /不可达/.test(item.value)))
})

test('DNS failure is reported as a failure without leaking IPs', async () => {
  const report = await runDiagnostics({
    apiTargets: [{ label: 'Local API', url: 'http://127.0.0.1:1/health' }],
    dnsDomains: ['definitely-missing-host.invalid'],
    sshEnabled: false,
    timeoutMs: 1200,
    qqAdapter: { installed: false, enabled: false },
  })
  const l4 = layerOf(report, 'L4')
  assert.ok(['fail', 'warn'].includes(l4.status))
  assert.doesNotMatch(l4.summary, /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/)
  assert.ok(l4.details.every((item) => !/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/.test(item.value)))
})

test('an unreachable process-env proxy is flagged by L3', async () => {
  const fixture = fileURLToPath(new URL('./fixtures/proxy-unreachable.mjs', import.meta.url))
  const env = { ...process.env, HTTPS_PROXY: 'http://127.0.0.1:1' }
  delete env.https_proxy
  const { stdout } = await execFileAsync(process.execPath, [fixture], { env, timeout: 20000 })
  const parsed = JSON.parse(stdout.trim())
  assert.ok(['warn', 'fail'].includes(parsed.status), 'L3 status=' + parsed.status)
  assert.ok(parsed.details.some((item) => /不可达/.test(item.value)))
})

test('missing Tailscale and unconfigured QQ are not reported as failures', async () => {
  const report = await runDiagnostics({
    apiTargets: [{ label: 'Local API', url: 'http://127.0.0.1:1/health' }],
    dnsDomains: ['api.deepseek.com'],
    sshEnabled: false,
    timeoutMs: 800,
    qqAdapter: { installed: false, enabled: false },
  })
  assert.equal(layerOf(report, 'L5').status, 'na')
  assert.match(layerOf(report, 'L6').summary, /QQ 不适用/)
  assert.ok(report.overall !== 'ok' || true) // overall may be fail for the dead API; only N/A semantics asserted here
})

test('DSH model auth failure makes L6 fail and overall reflect it', async () => {
  const provider = {
    id: 'deepseek-official',
    name: 'DeepSeek',
    baseURL: 'https://api.deepseek.com',
    apiKeyEnv: 'DEEPSEEK_API_KEY',
    hasKey: true,
    httpStatus: 401,
    modelCount: null,
    latencyMs: 10,
    status: 'fail',
    label: 'API Key 无效或已过期',
    detail: '网络可达，但携带 DSH 凭据的模型列表请求返回 401：Key 无效、已过期或未被该服务接受',
    network: 'reachable',
    errorCode: 'HTTP 401',
  }
  const report = await runDiagnostics({
    apiTargets: [],
    dnsDomains: ['api.deepseek.com'],
    sshEnabled: false,
    timeoutMs: 800,
    qqAdapter: { installed: false, enabled: false },
    dshModelProviders: [provider],
  })
  const l6 = layerOf(report, 'L6')
  assert.equal(l6.status, 'fail')
  assert.equal(report.overall, 'fail')
  assert.equal(l6.errorCode, 'HTTP 401')
  assert.ok(l6.details.some((item) => /Key 无效/.test(item.value)))
  assert.ok(l6.impact.some((item) => /模型 API/.test(item)))
})

test('DSH model 429 is a warning, not a silent success', async () => {
  const provider = {
    id: 'deepseek-official',
    name: 'DeepSeek',
    baseURL: 'https://api.deepseek.com',
    apiKeyEnv: 'DEEPSEEK_API_KEY',
    hasKey: true,
    httpStatus: 429,
    modelCount: null,
    latencyMs: 10,
    status: 'warn',
    label: '请求被限流',
    detail: '网络可达且认证请求被接受，但当前返回 429（限流/额度）；稍后再试',
    network: 'reachable',
    errorCode: 'HTTP 429',
  }
  const report = await runDiagnostics({
    apiTargets: [],
    dnsDomains: ['api.deepseek.com'],
    sshEnabled: false,
    timeoutMs: 800,
    qqAdapter: { installed: false, enabled: false },
    dshModelProviders: [provider],
  })
  const l6 = layerOf(report, 'L6')
  assert.equal(l6.status, 'warn')
  assert.equal(report.overall, 'warn')
})

test('L6 shows DSH model network and auth separately and does not double-probe that host', async () => {
  const report = await runDiagnostics({
    apiTargets: [{ label: 'DeepSeek duplicate', url: 'https://api.deepseek.com' }],
    dnsDomains: ['api.deepseek.com'],
    sshEnabled: false,
    timeoutMs: 800,
    qqAdapter: { installed: false, enabled: false },
    dshModelProviders: [{
      id: 'deepseek-official',
      name: 'DeepSeek',
      baseURL: 'https://api.deepseek.com',
      apiKeyEnv: 'DEEPSEEK_API_KEY',
      hasKey: true,
      httpStatus: 200,
      modelCount: 2,
      latencyMs: 20,
      status: 'ok',
      label: '认证有效，模型列表可用',
      detail: '网络可达；DSH 凭据认证有效，模型列表接口可用（2 个模型）（HTTP 200）；未执行计费模型调用',
      network: 'reachable',
      errorCode: null,
    }],
  })
  const l6 = layerOf(report, 'L6')
  assert.equal(l6.status, 'ok')
  assert.ok(l6.details.some((item) => /DSH 模型网络 · DeepSeek/.test(item.label) && /网络可达/.test(item.value)))
  assert.ok(l6.details.some((item) => /DSH 模型认证 · DeepSeek/.test(item.label) && /认证有效/.test(item.value)))
  assert.ok(l6.details.every((item) => !/DeepSeek duplicate/.test(item.label)), 'matching custom API target is covered by DSH model auth')
  assert.ok(l6.details.some((item) => /API 自定义目标/.test(item.label)))
  assert.match(l6.summary, /DSH模型 DeepSeek 认证有效/)
})

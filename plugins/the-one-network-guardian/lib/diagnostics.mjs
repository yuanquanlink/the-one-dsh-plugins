/**
 * The One · Network Guardian — six-layer diagnostics engine (pure Node.js).
 * Public contract: default export `runDiagnostics(options) => Report` (SPEC §3).
 * Redaction: IPv4 keeps three octets, IPv6 two groups; URL userinfo is removed and
 * token-like query values become `***`; proxy credentials / Tailscale IPs / SSH
 * keys are never read or printed. All external commands have a hard timeout.
 */
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import http from 'node:http'
import https from 'node:https'
import dns from 'node:dns'
import { execFile } from 'node:child_process'
const REPORT_VERSION = 1
const DEFAULT_MAIN_TARGET = 'https://api.deepseek.com'
const DEFAULT_CONTROL_TARGET = 'https://www.baidu.com'
const DEFAULT_DNS_DOMAINS = ['api.deepseek.com', 'github.com']
const REG_PROXY_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
const MAX_DETAILS = 24
const TOKEN_RE = /(token|secret|password|passwd|credential|cookie|session|signature|auth|key|sig)/i
const TOKEN_QUERY_RE = /([?&][^=&\s]*(?:token|secret|password|passwd|credential|cookie|session|signature|auth|key|sig)[^=&\s]*=)[^&#\s]*/gi
const USERINFO_RE = /\/\/[^/\s@]+@/g
const IPV4_RE = /\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b/g
// `(?!\*)` keeps masking idempotent when a value is redacted twice.
const IPV6_RE = /(?<![0-9a-f:])(?:[0-9a-f]{1,4}(?::[0-9a-f]{0,4}){2,7}|::(?:[0-9a-f]{1,4}(?::[0-9a-f]{0,4}){0,6}))(?![0-9a-f:*])/gi
const STATUS = new Set(['ok', 'warn', 'fail', 'na'])
// === Generic helpers ===
const truncate = (value, max) => {
  const text = String(value ?? '')
  return text.length <= max ? text : `${text.slice(0, max)}…`
}
const clamp = (value, min, max) => Math.min(Math.max(value, min), max)
const detail = (label, value, state) => (state ? { label, value, state } : { label, value })
const settle = (promise) => Promise.resolve(promise).then((value) => ({ ok: true, value }), (error) => ({ ok: false, error }))
function shortError(error) {
  if (!error) return '未知错误'
  const code = typeof error.code === 'string' || typeof error.code === 'number' ? String(error.code) : ''
  const message = truncate(String(error.message || error), 160)
  return code && !message.includes(code) ? `${code}: ${message}` : message
}
function normalizeTimeout(value) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.round(clamp(number, 500, 15000)) : 5000
}
function withTimeout(promise, ms, message = '操作超时') {
  let timer = null
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms) })
  return Promise.race([Promise.resolve(promise).finally(() => clearTimeout(timer)), timeout])
}
// === Redaction ===
function maskIpv6(host) {
  const clean = String(host).replace(/\*+$/, '')
  if (clean.startsWith('::')) return '::*'
  const parts = clean.split(':').filter(Boolean)
  if (parts.length === 0) return '::*'
  return parts.length === 1 ? `${parts[0]}::*` : `${parts[0]}:${parts[1]}::*`
}
/** Mask every IPv4/IPv6 address inside a string. */
export function maskIp(value) {
  let text = String(value ?? '')
  text = text.replace(IPV4_RE, (match, a, b, c, d) => ([a, b, c, d].some((octet) => Number(octet) > 255) ? match : `${a}.${b}.${c}.*`))
  return text.replace(IPV6_RE, (match) => (match.includes(':') ? maskIpv6(match) : match))
}
/** Mask a single host; host names are unchanged. */
export function maskHost(host) {
  const text = String(host ?? '').trim().replace(/^\[|\]$/g, '')
  if (!text) return ''
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(text)) return maskIp(text)
  return text.includes(':') ? maskIpv6(text) : text
}
/** Remove userinfo, mask token-like query values and IPs in arbitrary text. */
export function redactText(value) {
  return maskIp(String(value ?? '').replace(USERINFO_RE, '//***@').replace(TOKEN_QUERY_RE, '$1***'))
}
/** Sanitize a URL for display (userinfo removed, token params masked, IPs masked). */
export function sanitizeUrl(input, options = {}) {
  if (input == null) return ''
  const raw = String(input).trim()
  if (!raw) return ''
  const maxLength = Number(options.maxLength) > 0 ? Number(options.maxLength) : 240
  const hadScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw)
  let output
  try {
    const url = new URL(hadScheme ? raw : `http://${raw}`)
    url.username = ''
    url.password = ''
    for (const key of Array.from(url.searchParams.keys())) if (TOKEN_RE.test(key)) url.searchParams.set(key, '***')
    output = url.toString()
  } catch {
    output = hadScheme ? raw : `http://${raw}`
  }
  return truncate(redactText(output), maxLength)
}
// === Network probes and external commands ===
/** HTTP(S) GET; ok means an HTTP response was received (statusCode may be 4xx). */
function httpProbe(target, timeoutMs, headers = {}) {
  const started = Date.now()
  return new Promise((resolve) => {
    let settled = false
    let request = null
    const finish = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ ok: Boolean(result.ok), statusCode: Number.isInteger(result.statusCode) ? result.statusCode : null, latencyMs: Date.now() - started, errorCode: result.errorCode || '' })
    }
    const timer = setTimeout(() => {
      try { request?.destroy() } catch { /* ignore */ }
      finish({ ok: false, errorCode: 'ETIMEOUT' })
    }, timeoutMs + 250)
    try {
      const url = new URL(target)
      const transport = url.protocol === 'https:' ? https : http
      request = transport.request({
        protocol: url.protocol, hostname: url.hostname, port: url.port || undefined,
        path: `${url.pathname || '/'}${url.search || ''}`, method: 'GET',
        headers: { accept: '*/*', 'user-agent': 'the-one-network-guardian/0.1', connection: 'close', ...headers },
        timeout: timeoutMs,
      }, (response) => {
        finish({ ok: true, statusCode: response.statusCode })
        try { response.resume(); response.destroy() } catch { /* ignore */ }
      })
      request.on('timeout', () => {
        try { request.destroy() } catch { /* ignore */ }
        finish({ ok: false, errorCode: 'ETIMEOUT' })
      })
      request.on('error', (error) => finish({ ok: false, errorCode: error?.code || 'EUNKNOWN' }))
      request.end()
    } catch (error) {
      finish({ ok: false, errorCode: error?.code || 'EINVALID' })
    }
  })
}
/** TCP connect probe. */
function tcpProbe(host, port, timeoutMs) {
  const started = Date.now()
  return new Promise((resolve) => {
    let settled = false
    let socket = null
    const finish = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try { socket?.destroy() } catch { /* ignore */ }
      resolve({ ok: Boolean(result.ok), latencyMs: Date.now() - started, errorCode: result.errorCode || '' })
    }
    const timer = setTimeout(() => {
      try { socket?.destroy() } catch { /* ignore */ }
      finish({ ok: false, errorCode: 'ETIMEOUT' })
    }, timeoutMs + 250)
    try {
      socket = net.connect({ host, port })
      socket.setTimeout(timeoutMs)
      socket.once('connect', () => finish({ ok: true }))
      socket.once('timeout', () => finish({ ok: false, errorCode: 'ETIMEOUT' }))
      socket.once('error', (error) => finish({ ok: false, errorCode: error?.code || 'EUNKNOWN' }))
    } catch (error) {
      finish({ ok: false, errorCode: error?.code || 'EINVALID' })
    }
  })
}
/** Run an external command with a hard timeout; output is truncated; never rejects. */
function runCommand(command, args, timeoutMs) {
  const started = Date.now()
  return new Promise((resolve) => {
    let settled = false
    let guard = null
    let child = null
    const finish = (result) => {
      if (settled) return
      settled = true
      if (guard) clearTimeout(guard)
      resolve({ ...result, durationMs: Date.now() - started })
    }
    try {
      child = execFile(command, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024, encoding: 'utf8' }, (error, stdout, stderr) => {
        finish({
          ok: !error,
          timedOut: Boolean(error && (error.killed || error.signal)),
          errorCode: typeof error?.code === 'string' ? error.code : '',
          errorMessage: error ? shortError(error) : '',
          stdout: truncate(stdout || '', 64 * 1024),
          stderr: truncate(stderr || '', 8 * 1024),
        })
      })
    } catch (error) {
      finish({ ok: false, timedOut: false, errorCode: error?.code || 'EINVALID', errorMessage: shortError(error), stdout: '', stderr: '' })
      return
    }
    guard = setTimeout(() => {
      try { child?.kill('SIGKILL') } catch { /* ignore */ }
      finish({ ok: false, timedOut: true, errorCode: 'ETIMEOUT', errorMessage: '外部命令超时', stdout: '', stderr: '' })
    }, timeoutMs + 750)
  })
}
const formatProbe = (probe) => (probe.ok ? `可达，${probe.latencyMs}ms` : `不可达（${probe.errorCode || 'EUNKNOWN'}）`)
const httpStatusDetail = (probe) => `HTTP ${probe.statusCode ?? '?'}，${probe.latencyMs}ms`
// === Windows system proxy (registry) ===
function defaultProxyPort(scheme) {
  if (scheme === 'https') return 443
  return ['socks', 'socks4', 'socks5'].includes(scheme) ? 1080 : 80
}
/** Parse `ProxyServer` (`host:port` or `http=h:p;https=h:p`); credentials are dropped. */
export function parseProxyServer(raw) {
  if (raw == null || String(raw).trim() === '') return []
  const entries = []
  const seen = new Set()
  for (const part of String(raw).split(';').map((item) => item.trim()).filter(Boolean)) {
    let scheme = 'all'
    let rest = part
    const urlForm = part.match(/^([a-z][a-z0-9+.-]*):\/\/(.+)$/i)
    const equals = part.indexOf('=')
    if (urlForm) {
      scheme = urlForm[1].toLowerCase()
      rest = urlForm[2].trim()
    } else if (equals > 0 && /^[a-z][a-z0-9+.-]*$/i.test(part.slice(0, equals).trim())) {
      scheme = part.slice(0, equals).trim().toLowerCase()
      rest = part.slice(equals + 1).trim()
    }
    const at = rest.lastIndexOf('@')
    if (at >= 0) rest = rest.slice(at + 1)
    let host = ''
    let port = null
    if (rest.startsWith('[')) {
      const close = rest.indexOf(']')
      if (close < 0) continue
      host = rest.slice(1, close)
      const tail = rest.slice(close + 1).replace(/^:/, '')
      port = tail ? Number(tail) : null
    } else {
      const colon = rest.lastIndexOf(':')
      if (colon > 0 && !rest.slice(colon + 1).includes(':')) {
        const candidate = Number(rest.slice(colon + 1))
        if (Number.isInteger(candidate) && candidate > 0 && candidate < 65536) {
          host = rest.slice(0, colon)
          port = candidate
        }
      }
      if (!host) host = rest
    }
    if (!host) continue
    if (!Number.isInteger(port) || port <= 0 || port >= 65536) port = defaultProxyPort(scheme)
    const key = `${host}:${port}`
    if (seen.has(key)) continue
    seen.add(key)
    entries.push({ scheme, host, port, displayHost: maskHost(host), display: `${maskHost(host)}:${port}` })
  }
  return entries
}
/** Parse `reg query ...Internet Settings` output into a sanitized proxy description. */
export function parseProxyRegistry(text) {
  const source = String(text || '')
  const values = {}
  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/^\s*(.+?)\s+REG_(?:SZ|DWORD|QWORD|EXPAND_SZ|BINARY)\s+(.*)$/i)
    if (match) values[match[1].trim()] = match[2].trim()
  }
  const proxyEnable = /^(?:0x)?1$/i.test(String(values.ProxyEnable || ''))
  const entries = parseProxyServer(values.ProxyServer || '')
  const autoConfigUrl = values.AutoConfigURL || ''
  const mode = proxyEnable && entries.length > 0 ? 'manual' : (autoConfigUrl ? 'pac' : 'direct')
  return {
    found: Object.keys(values).length > 0 || /Internet Settings/i.test(source),
    proxyEnable, proxyServerPresent: Boolean(values.ProxyServer), autoConfigUrl,
    autoConfigUrlSanitized: autoConfigUrl ? sanitizeUrl(autoConfigUrl) : '',
    mode, pacConfigured: Boolean(autoConfigUrl), entries,
    hasCredentials: /\/\/[^/\s@]+@|[^/\s@]+:[^/\s@]+@/.test(values.ProxyServer || ''),
  }
}
/** Parse a proxy URL / host:port into `{scheme,host,port,hasCredentials,sanitized}`. */
export function parseProxyUrl(raw) {
  if (raw == null || String(raw).trim() === '') return null
  let value = String(raw).trim()
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = `http://${value}`
  try {
    const url = new URL(value)
    const scheme = url.protocol.replace(':', '').toLowerCase()
    if (!url.hostname) return null
    return { scheme, host: url.hostname, port: url.port ? Number(url.port) : defaultProxyPort(scheme), hasCredentials: Boolean(url.username || url.password), sanitized: sanitizeUrl(raw) }
  } catch {
    return null
  }
}
// === Process environment proxies ===
/** Group HTTP_PROXY/HTTPS_PROXY/ALL_PROXY/NO_PROXY and lowercase variants. */
export function collectEnvProxies(env = process.env) {
  const result = { HTTP_PROXY: null, HTTPS_PROXY: null, ALL_PROXY: null, NO_PROXY: null }
  for (const key of Object.keys(env || {})) {
    const canonical = key.toUpperCase()
    if (!(canonical in result)) continue
    const value = String(env[key] ?? '').trim()
    if (!value) continue
    if (!result[canonical]) result[canonical] = { keys: [], values: [], value: '', conflict: false }
    result[canonical].keys.push(key)
    result[canonical].values.push({ key, value })
    result[canonical].value = value
  }
  for (const entry of Object.values(result)) if (entry) entry.conflict = new Set(entry.values.map((item) => item.value)).size > 1
  return result
}
/** Does a NO_PROXY value cover the given target host? */
export function noProxyCovers(noProxy, targetHost) {
  const host = String(targetHost || '').trim().toLowerCase().replace(/\.$/, '')
  if (!host || !noProxy) return false
  for (let entry of String(noProxy).split(',')) {
    entry = entry.trim().toLowerCase()
    if (!entry) continue
    if (entry === '*') return true
    entry = entry.replace(/^\./, '')
    if (entry.includes('/')) {
      if (cidrContainsIpv4(entry, host)) return true
      continue
    }
    const withPort = entry.match(/^(.+):(\d+)$/)
    if (withPort && !withPort[1].includes(':')) entry = withPort[1]
    if (entry === host || host.endsWith(`.${entry}`)) return true
  }
  return false
}
function ipv4ToInt(address) {
  const parts = String(address).split('.').map(Number)
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]
}
function cidrContainsIpv4(cidr, host) {
  const [network, bitsRaw] = String(cidr).split('/')
  const bits = Number(bitsRaw)
  const networkInt = ipv4ToInt(network)
  const hostInt = ipv4ToInt(host)
  if (networkInt == null || hostInt == null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false
  if (bits === 0) return true
  const mask = (0xffffffff << (32 - bits)) >>> 0
  return (networkInt & mask) === (hostInt & mask)
}
// === DNS ===
/** Normalize a configured domain (or URL). Returns '' when invalid. */
export function normalizeDomain(input) {
  if (input == null) return ''
  let value = String(input).trim().toLowerCase()
  if (!value) return ''
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    try { value = new URL(value).hostname } catch { return '' }
  }
  value = value.replace(/^\[|\]$/g, '')
  if (value.split(':').length === 2) value = value.replace(/:\d+$/, '')
  value = value.replace(/\.$/, '')
  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(value)) return ''
  return !value.includes('.') && value !== 'localhost' ? '' : value
}
/** Map a Node DNS error to a short category. */
export function classifyDnsError(error) {
  const code = String(error?.code || '').toUpperCase()
  if (['ENOTFOUND', 'ENODATA', 'NODATA'].includes(code)) return 'ENOTFOUND'
  if (['ETIMEOUT', 'ETIMEDOUT', 'EAI_AGAIN'].includes(code)) return 'ETIMEOUT'
  if (['ESERVFAIL', 'SERVFAIL'].includes(code)) return 'ESERVFAIL'
  return code || 'EUNKNOWN'
}
function resolveWithTimeout(resolveFn, timeoutMs) {
  return new Promise((resolve, reject) => {
    let done = false
    const timer = setTimeout(() => {
      if (done) return
      done = true
      const error = new Error('DNS 查询超时')
      error.code = 'ETIMEOUT'
      reject(error)
    }, timeoutMs)
    const finish = (fn, value) => {
      if (done) return
      done = true
      clearTimeout(timer)
      fn(value)
    }
    try {
      Promise.resolve(resolveFn()).then((records) => finish(resolve, Array.isArray(records) ? records : []), (error) => finish(reject, error))
    } catch (error) {
      finish(reject, error)
    }
  })
}
async function systemResolve(domain, perCallMs) {
  const started = Date.now()
  const [four, six] = await Promise.all([
    settle(resolveWithTimeout(() => dns.promises.resolve4(domain), perCallMs)),
    settle(resolveWithTimeout(() => dns.promises.resolve6(domain), perCallMs)),
  ])
  const count = (four.ok ? four.value.length : 0) + (six.ok ? six.value.length : 0)
  return { ok: count > 0, count, codes: [four, six].filter((item) => !item.ok).map((item) => classifyDnsError(item.error)), latencyMs: Date.now() - started }
}
async function publicResolve(domain, servers, perCallMs) {
  const started = Date.now()
  const query = (method) => new Promise((resolve, reject) => {
    const resolver = new dns.Resolver({ timeout: perCallMs, tries: 1 })
    try { resolver.setServers(servers) } catch { /* use system servers */ }
    try {
      resolver[method](domain, (error, records) => {
        try { resolver.cancel() } catch { /* ignore */ }
        if (error) reject(error)
        else resolve(Array.isArray(records) ? records : [])
      })
    } catch (error) {
      try { resolver.cancel() } catch { /* ignore */ }
      reject(error)
    }
  })
  const [four, six] = await Promise.all([
    settle(resolveWithTimeout(() => query('resolve4'), perCallMs)),
    settle(resolveWithTimeout(() => query('resolve6'), perCallMs)),
  ])
  const count = (four.ok ? four.value.length : 0) + (six.ok ? six.value.length : 0)
  return { ok: count > 0, count, latencyMs: Date.now() - started, codes: [four, six].filter((item) => !item.ok).map((item) => classifyDnsError(item.error)) }
}
// === SSH / Tailscale parsers ===
/** Parse ~/.ssh/config Host blocks; wildcard-only blocks are skipped. */
export function parseSshConfig(text, options = {}) {
  const max = Number.isInteger(options.max) && options.max > 0 ? options.max : 8
  const entries = []
  let current = null
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim()
    if (!line) continue
    const match = line.match(/^(\S+)\s*(.*)$/)
    if (!match) continue
    const keyword = match[1].toLowerCase()
    const value = match[2].trim().replace(/^"(.*)"$/, '$1')
    if (keyword === 'host') {
      const aliases = value.split(/\s+/).filter((pattern) => pattern && !/[*?!]/.test(pattern))
      if (aliases.length === 0) { current = null; continue }
      current = { alias: aliases[0], aliases, hostName: aliases[0], port: 22 }
      entries.push(current)
      if (entries.length >= max) break
    } else if (current && keyword === 'hostname' && value) {
      current.hostName = value
    } else if (current && keyword === 'port' && value) {
      const port = Number(value)
      if (Number.isInteger(port) && port > 0 && port < 65536) current.port = port
    }
  }
  return entries.slice(0, max)
}
/** Parse `tailscale status --json`; Tailscale IPs are intentionally discarded. */
export function parseTailscaleStatus(input) {
  const data = typeof input === 'string' ? JSON.parse(input) : input
  const peerMap = data?.Peer && typeof data.Peer === 'object' ? data.Peer : {}
  const peers = Object.entries(peerMap).map(([id, peer]) => ({
    id,
    name: String(peer?.HostName || peer?.DNSName || '').replace(/\.$/, ''),
    hostName: String(peer?.HostName || ''),
    dnsName: String(peer?.DNSName || ''),
    online: peer?.Online === true,
  }))
  return {
    backendState: String(data?.BackendState || 'Unknown'),
    self: data?.Self && typeof data.Self === 'object' ? { name: String(data.Self.HostName || '') } : null,
    peers,
    online: peers.filter((peer) => peer.online).length,
    total: peers.length,
    version: data?.Version ? String(data.Version) : '',
  }
}
/** Find a peer by configured mesh name (case-insensitive, trailing dot ignored). */
export function findMeshPeer(parsed, meshPeer) {
  const wanted = String(meshPeer || '').trim().toLowerCase().replace(/\.$/, '')
  if (!wanted || !Array.isArray(parsed?.peers)) return null
  for (const peer of parsed.peers) {
    const names = [peer.name, peer.hostName, peer.dnsName, String(peer.dnsName || '').replace(/\.$/, '').split('.')[0]]
      .map((name) => String(name || '').toLowerCase().replace(/\.$/, ''))
    if (names.includes(wanted)) return peer
  }
  return null
}
function findTailscaleBinary() {
  const candidates = []
  if (process.platform === 'win32') {
    for (const dir of String(process.env.PATH || process.env.Path || '').split(';')) {
      const clean = dir.trim().replace(/^"|"$/g, '')
      if (clean) candidates.push(path.join(clean, 'tailscale.exe'))
    }
    candidates.push('C:\\Program Files\\Tailscale\\tailscale.exe', 'C:\\Program Files (x86)\\Tailscale\\tailscale.exe')
  } else {
    for (const dir of String(process.env.PATH || '').split(':')) if (dir.trim()) candidates.push(path.join(dir.trim(), 'tailscale'))
    candidates.push('/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale')
  }
  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate
    } catch { /* ignore */ }
  }
  return null
}
// === Integration endpoints used by L6 ===
function collectUrlStrings(value, output, depth = 0) {
  if (depth > 6 || output.length >= 6) return
  if (typeof value === 'string') {
    if (/^(?:https?|wss?):\/\//i.test(value.trim()) && !output.includes(value.trim())) output.push(value.trim())
  } else if (Array.isArray(value)) {
    for (const item of value) collectUrlStrings(item, output, depth + 1)
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) if (!TOKEN_RE.test(key)) collectUrlStrings(child, output, depth + 1)
  }
}
function listQqAdapterEndpoints() {
  const base = path.join(os.homedir(), '.dsh', 'integrations')
  const endpoints = []
  let adapterDirs = 0
  try {
    for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/(?:^|[-_])(im|qq|bot)(?:[-_]|$)/i.test(entry.name)) continue
      adapterDirs += 1
      try {
        const configPath = path.join(base, entry.name, 'config.json')
        const stat = fs.statSync(configPath)
        if (stat.isFile() && stat.size <= 512 * 1024) collectUrlStrings(JSON.parse(fs.readFileSync(configPath, 'utf8')), endpoints)
      } catch { /* missing or unreadable config is not fatal */ }
    }
  } catch { /* integrations directory absent */ }
  return { endpoints: endpoints.slice(0, 4), adapterDirs }
}
// === L1 — local network ===
function listLocalAddresses() {
  const addresses = []
  for (const [name, list] of Object.entries(os.networkInterfaces() || {})) {
    for (const address of list || []) {
      if (!address.internal && (address.family === 'IPv4' || address.family === 'IPv6')) addresses.push({ name, family: address.family })
    }
  }
  return addresses
}
const hostOf = (target) => { try { return new URL(target).hostname } catch { return String(target || '') } }
async function runL1(_options, timeoutMs) {
  const localUp = listLocalAddresses().length > 0
  const probeTimeout = Math.min(timeoutMs, 4000)
  const [main, control] = await Promise.all([httpProbe(DEFAULT_MAIN_TARGET, probeTimeout), httpProbe(DEFAULT_CONTROL_TARGET, probeTimeout)])
  const details = [
    detail('本机网卡', localUp ? `${listLocalAddresses().length} 个可用地址` : '未发现可用的非回环地址', localUp ? 'ok' : 'fail'),
    detail(`主目标 ${hostOf(DEFAULT_MAIN_TARGET)}`, main.ok ? httpStatusDetail(main) : `不可达（${main.errorCode || 'EUNKNOWN'}）`, main.ok ? 'ok' : 'fail'),
    detail(`对照目标 ${hostOf(DEFAULT_CONTROL_TARGET)}`, control.ok ? httpStatusDetail(control) : `不可达（${control.errorCode || 'EUNKNOWN'}）`, control.ok ? 'ok' : 'fail'),
  ]
  let status = 'ok'
  let summary
  let classification
  const suggestions = []
  if (!localUp) {
    status = 'fail'; classification = '本机网络故障'; summary = '本机网络故障：未发现可用的网卡地址'
    suggestions.push('检查网络连接或网卡是否已启用。')
  } else if (main.ok && control.ok) {
    classification = '外网连通'; summary = `网络正常（主目标 ${main.latencyMs}ms，对照 ${control.latencyMs}ms）`
  } else if (!main.ok && control.ok) {
    status = 'fail'; classification = '目标服务故障'; summary = `外网可用，但主目标 ${hostOf(DEFAULT_MAIN_TARGET)} 不可达`
    suggestions.push('检查主目标服务状态、域名解析及代理设置。')
  } else if (main.ok) {
    status = 'warn'; classification = '对照目标异常'; summary = '主目标可达，但对照目标不可达，外网连通性可能不稳定'
    suggestions.push('稍后复查对照目标；若主目标业务正常可暂不处理。')
  } else {
    status = 'fail'; classification = '外网/网络故障'; summary = '外网不可达：本机网络或上游链路可能故障'
    suggestions.push('检查网卡、路由器、系统代理与 DNS 设置。')
  }
  details.push(detail('分类', classification, status === 'ok' ? 'ok' : status))
  return {
    status,
    latencyMs: main.ok ? main.latencyMs : (control.ok ? control.latencyMs : null),
    summary,
    details,
    suggestions,
    errorCode: status === 'fail' ? (main.errorCode || control.errorCode || 'ENETWORK') : '',
    impact: status === 'fail' ? ['聊天、模型调用、插件安装/更新等依赖外网的功能可能不可用'] : (status === 'warn' ? ['部分外网目标不可用，可能影响对应服务'] : []),
  }
}
// === L2 — Windows system proxy ===
async function runL2(_options, timeoutMs) {
  const started = Date.now()
  if (process.platform !== 'win32') {
    return { status: 'na', latencyMs: null, summary: '当前系统非 Windows，系统代理检测不适用', details: [detail('系统代理', `平台 ${process.platform}`, 'na')], suggestions: [] }
  }
  const registry = await runCommand('reg', ['query', REG_PROXY_KEY], 2500)
  if (!registry.ok && !registry.stdout.trim()) {
    return {
      status: 'fail', latencyMs: Date.now() - started,
      summary: registry.timedOut ? '读取系统代理注册表超时' : '无法读取系统代理注册表',
      details: [detail('reg query', registry.timedOut ? '超时' : (registry.errorCode || registry.errorMessage || '失败'), 'fail')],
      suggestions: ['可手动检查 Internet 选项中的代理设置；本工具不会修改系统配置。'],
    }
  }
  const parsed = parseProxyRegistry(registry.stdout)
  if (!parsed.found) return { status: 'fail', latencyMs: Date.now() - started, summary: '系统代理注册表内容无法解析', details: [detail('reg query', '未找到 Internet Settings 值', 'fail')], suggestions: ['可手动检查 Internet 选项中的代理设置。'] }
  const details = [
    detail('代理模式', parsed.mode === 'manual' ? '手动代理（manual）' : (parsed.mode === 'pac' ? '自动配置（PAC）' : '直连（direct）'), parsed.mode === 'pac' ? 'na' : 'ok'),
    detail('ProxyEnable', parsed.proxyEnable ? '已启用' : '未启用', 'ok'),
  ]
  const suggestions = []
  let status = 'ok'
  let latencyMs = Date.now() - started
  let summary
  if (parsed.mode === 'manual') {
    const probes = await Promise.all(parsed.entries.map((entry) => tcpProbe(entry.host, entry.port, clamp(timeoutMs, 800, 2500))))
    let reachable = 0
    parsed.entries.forEach((entry, index) => {
      const probe = probes[index]
      if (probe.ok) reachable += 1
      latencyMs = Math.max(latencyMs, probe.latencyMs)
      details.push(detail(`代理 ${entry.scheme === 'all' ? '' : `${entry.scheme} `}${entry.display}`, probe.ok ? `端口可达，${probe.latencyMs}ms` : `端口不可达（${probe.errorCode || 'EUNKNOWN'}）`, probe.ok ? 'ok' : 'fail'))
    })
    if (reachable === 0) {
      status = 'fail'; summary = `系统代理已启用，但 ${parsed.entries[0].display} 端口不可达`
      suggestions.push('检查代理客户端是否正在运行；若不需要代理，可在系统设置中关闭。')
    } else if (reachable < parsed.entries.length) {
      status = 'warn'; summary = `系统代理部分可达（${reachable}/${parsed.entries.length}）`
      suggestions.push('部分代理协议端口不可达，建议检查代理配置。')
    } else {
      summary = `系统代理已启用（${parsed.entries[0].display}），端口可达 ${Math.min(...probes.map((probe) => probe.latencyMs))}ms`
    }
  } else if (parsed.mode === 'pac') {
    details.push(detail('AutoConfigURL', parsed.autoConfigUrlSanitized || '已配置', 'na'))
    let pacProbe = null
    if (/^https?:\/\//i.test(parsed.autoConfigUrl)) {
      pacProbe = await httpProbe(parsed.autoConfigUrl, clamp(timeoutMs, 800, 2500))
      latencyMs = Math.max(latencyMs, pacProbe.latencyMs)
      details.push(detail('PAC 可获取性', pacProbe.ok ? httpStatusDetail(pacProbe) : `不可达（${pacProbe.errorCode || 'EUNKNOWN'}）`, pacProbe.ok ? 'ok' : 'fail'))
    }
    if (pacProbe && !pacProbe.ok) {
      status = 'warn'; summary = 'PAC 自动代理已配置，但 PAC 地址不可达'
      suggestions.push('检查 PAC 地址是否有效，或暂时关闭自动代理。')
    } else {
      status = 'na'; summary = 'PAC 自动代理已配置，规则无法静态判断，不参与总体状态'
      details.push(detail('判断', 'PAC 规则不解析', 'na'))
    }
  } else {
    summary = '未启用系统代理（直连）'
    details.push(detail('ProxyServer', '未配置', 'ok'))
  }
  if (parsed.autoConfigUrl && parsed.mode !== 'pac') details.push(detail('AutoConfigURL', parsed.autoConfigUrlSanitized, 'na'))
  if (parsed.hasCredentials) suggestions.push('代理配置包含凭据，已隐藏；无需在报告中保留。')
  return {
    status, latencyMs, summary, details, suggestions, mode: parsed.mode,
    errorCode: status === 'fail' ? 'EPROXY_UNREACHABLE' : '',
    impact: status === 'fail' ? ['使用系统代理的应用可能无法联网，模型请求可能失败'] : (status === 'warn' ? ['代理配置存在异常，部分应用可能无法联网'] : []),
  }
}
// === L3 — process environment proxy ===
async function runL3(_options, timeoutMs, l2) {
  const env = collectEnvProxies(process.env)
  const mainHost = hostOf(DEFAULT_MAIN_TARGET)
  const details = []
  const suggestions = []
  const conflicts = []
  const proxyNames = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY'].filter((name) => env[name])
  const noProxy = env.NO_PROXY?.value || ''
  for (const name of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY']) {
    const entry = env[name]
    details.push(entry ? detail(name, sanitizeUrl(entry.value), entry.conflict ? 'warn' : 'ok') : detail(name, '未设置', 'na'))
    if (entry?.conflict) conflicts.push(`${name} 的大小写变量值不一致`)
  }
  details.push(detail('NO_PROXY', noProxy ? truncate(noProxy, 160) : '未设置', noProxy ? 'ok' : 'na'))
  if (proxyNames.length === 0) return { status: 'ok', latencyMs: null, summary: '进程环境未设置代理（直连）', details, suggestions }
  const parsedProxies = []
  for (const name of proxyNames) {
    const parsed = parseProxyUrl(env[name].value)
    if (parsed) parsedProxies.push({ name, ...parsed })
    else conflicts.push(`${name} 的代理地址无法解析`)
  }
  const probes = await Promise.all(parsedProxies.map((proxy) => tcpProbe(proxy.host, proxy.port, clamp(timeoutMs, 800, 2500))))
  let latencyMs = null
  let unreachable = 0
  parsedProxies.forEach((proxy, index) => {
    const probe = probes[index]
    latencyMs = Math.max(latencyMs ?? 0, probe.latencyMs)
    if (!probe.ok) {
      unreachable += 1
      conflicts.push(`${proxy.name} 指向的端口不可达（${proxy.host}:${proxy.port}）`)
    }
    details.push(detail(`${proxy.name} 连通性`, formatProbe(probe), probe.ok ? 'ok' : 'warn'))
  })
  const httpProxy = parseProxyUrl(env.HTTP_PROXY?.value || '')
  const httpsProxy = parseProxyUrl(env.HTTPS_PROXY?.value || '')
  if (httpProxy && httpsProxy && (httpProxy.host.toLowerCase() !== httpsProxy.host.toLowerCase() || httpProxy.port !== httpsProxy.port)) conflicts.push('HTTP_PROXY 与 HTTPS_PROXY 指向不同的主机或端口')
  if (noProxy && noProxyCovers(noProxy, mainHost)) conflicts.push(`NO_PROXY 覆盖主目标 ${mainHost}，但环境代理仍然设置`)
  if (l2 && l2.status !== 'na' && l2.mode === 'direct') conflicts.push('进程环境设置了代理，但系统代理处于直连模式')
  let status = 'ok'
  let summary = `进程环境代理已设置（${parsedProxies.length} 个）`
  if (unreachable > 0) {
    status = 'warn'; summary = `进程环境代理有 ${unreachable} 个端口不可达`
    suggestions.push('检查环境变量中的代理地址，或清理不需要的 HTTP_PROXY/HTTPS_PROXY。')
  }
  if (conflicts.length > 0) {
    status = 'warn'; summary = `进程环境代理存在 ${conflicts.length} 项不一致`
    suggestions.push('核对 HTTP_PROXY、HTTPS_PROXY、ALL_PROXY 与 NO_PROXY 是否与当前网络一致。')
  }
  for (const conflict of conflicts) details.push(detail('冲突', conflict, 'warn'))
  return {
    status, latencyMs, summary, details, suggestions: Array.from(new Set(suggestions)),
    errorCode: status === 'fail' ? 'EPROXY_ENV_UNREACHABLE' : '',
    impact: status === 'fail' ? ['进程环境代理不可达，依赖 env 代理的程序会联网失败'] : (status === 'warn' ? ['代理环境变量冲突或不可达，部分程序可能走错代理'] : []),
  }
}
// === L4 — DNS ===
async function runL4(options, timeoutMs) {
  const domains = []
  for (const candidate of [...DEFAULT_DNS_DOMAINS, ...(Array.isArray(options.dnsDomains) ? options.dnsDomains : [])]) {
    const domain = normalizeDomain(candidate)
    if (domain && !domains.includes(domain)) domains.push(domain)
    if (domains.length >= 8) break
  }
  if (domains.length === 0) return { status: 'na', latencyMs: null, summary: '没有可用的 DNS 检测域名', details: [], suggestions: [] }
  const perCall = clamp(timeoutMs, 800, 2200)
  const publicPerCall = clamp(timeoutMs, 800, 2000)
  const results = await Promise.all(domains.map(async (domain) => {
    const system = await systemResolve(domain, perCall)
    return { domain, system, public: system.ok ? null : await publicResolve(domain, ['223.5.5.5', '1.1.1.1'], publicPerCall) }
  }))
  const details = []
  const suggestions = []
  let latencyMs = 0
  let systemFailed = 0
  let bothFailed = 0
  for (const result of results) {
    latencyMs = Math.max(latencyMs, result.system.latencyMs, result.public?.latencyMs || 0)
    if (result.system.ok) {
      details.push(detail(result.domain, `成功：${result.system.count} 条记录，${result.system.latencyMs}ms`, 'ok'))
      continue
    }
    systemFailed += 1
    const codes = result.system.codes.filter(Boolean).join('/') || 'EUNKNOWN'
    if (result.public?.ok) {
      details.push(detail(result.domain, `系统 DNS 失败（${codes}），公共 DNS 可解析 ${result.public.count} 条`, 'warn'))
    } else {
      bothFailed += 1
      details.push(detail(result.domain, `解析失败（${codes}），公共 DNS 亦失败`, 'fail'))
    }
  }
  let status = 'ok'
  let summary = `DNS 解析正常（${results.length}/${results.length}）`
  if (bothFailed > 0) {
    status = 'fail'; summary = `DNS 解析失败：${bothFailed} 个域名在系统与公共 DNS 均失败`
    suggestions.push('检查网络连接与 DNS 设置；可尝试切换公共 DNS。')
  } else if (systemFailed === results.length) {
    status = 'fail'; summary = '系统 DNS 全部失败，公共 DNS 可解析，疑似 DNS 配置问题'
    suggestions.push('检查系统 DNS 配置（如改为路由器或公共 DNS），必要时刷新 DNS 缓存。')
  } else if (systemFailed > 0) {
    status = 'warn'; summary = `系统 DNS 部分失败（${systemFailed}/${results.length}），公共 DNS 可解析`
    suggestions.push('检查系统 DNS 配置与网络稳定性。')
  }
  return {
    status, latencyMs, summary, details, suggestions,
    errorCode: status === 'fail' ? 'EDNS_FAILURE' : '',
    impact: status === 'fail' ? ['域名无法解析：模型 API、插件市场、远程资源下载等可能不可用'] : (status === 'warn' ? ['部分域名解析异常，可能影响对应服务'] : []),
  }
}
// === L5 — Tailscale / mesh ===
async function runL5(options) {
  const binary = findTailscaleBinary()
  if (!binary) return { status: 'na', latencyMs: null, summary: '未安装，不适用', details: [detail('Tailscale', '未检测到安装', 'na')], suggestions: [] }
  const command = await runCommand(binary, ['status', '--json'], 3000)
  if (command.timedOut) return { status: 'warn', latencyMs: command.durationMs, summary: 'Tailscale 已安装，但 status 命令超时', details: [detail('Tailscale', 'status --json 超时（3s）', 'warn')], suggestions: ['打开 Tailscale 界面检查是否卡住，或稍后重试。'] }
  let parsed
  try {
    parsed = parseTailscaleStatus(command.stdout)
  } catch {
    return {
      status: 'warn', latencyMs: command.durationMs, summary: 'Tailscale 已安装，但状态输出无法解析',
      details: [detail('Tailscale', command.ok ? 'JSON 解析失败' : `status 命令失败（${command.errorCode || 'EUNKNOWN'}）`, 'warn')],
      suggestions: ['确认 tailscale 可正常执行 `tailscale status --json`。'],
    }
  }
  const details = [detail('Tailscale', parsed.backendState, parsed.backendState === 'Running' ? 'ok' : 'warn')]
  const suggestions = []
  let status = 'ok'
  let summary
  if (parsed.backendState === 'Running') {
    details.push(detail('在线设备', `${parsed.online} / ${parsed.total} 台`, parsed.total > 0 ? 'ok' : 'na'))
    const meshPeer = String(options.meshPeer || '').trim()
    if (!meshPeer) {
      summary = `Tailscale 运行中，在线 ${parsed.online}/${parsed.total} 台设备`
    } else {
      const peer = findMeshPeer(parsed, meshPeer)
      if (!peer) {
        status = 'warn'; summary = `Tailscale 运行中，但在线设备中未找到 ${meshPeer}`
        details.push(detail('Mesh 设备', `${meshPeer}：未找到`, 'warn'))
        suggestions.push('确认设备名是否正确，以及该设备是否已加入同一 Tailscale 网络。')
      } else if (!peer.online) {
        status = 'warn'; summary = `Tailscale 运行中，但 ${meshPeer} 当前离线`
        details.push(detail('Mesh 设备', `${meshPeer}：离线`, 'warn'))
        suggestions.push('检查该设备是否开机并连接网络。')
      } else {
        summary = `Tailscale 运行中，在线 ${parsed.online}/${parsed.total} 台，${meshPeer} 在线`
        details.push(detail('Mesh 设备', `${meshPeer}：在线`, 'ok'))
      }
    }
  } else if (parsed.backendState === 'NeedsLogin') {
    status = 'warn'; summary = 'Tailscale 已安装但需要登录'
    details.push(detail('登录状态', '需要登录', 'warn'))
    suggestions.push('打开 Tailscale 并完成登录。')
  } else if (parsed.backendState === 'Stopped') {
    status = 'warn'; summary = 'Tailscale 已安装但未运行'
    details.push(detail('运行状态', '已停止', 'warn'))
    suggestions.push('启动 Tailscale 或检查其服务状态。')
  } else {
    status = 'warn'; summary = `Tailscale 状态异常（${truncate(parsed.backendState, 40)}）`
    suggestions.push('打开 Tailscale 检查后端状态。')
  }
  return { status, latencyMs: command.durationMs, summary, details, suggestions }
}
// === L6 — application services ===
async function runL6(options, timeoutMs) {
  const details = []
  const suggestions = []
  const statuses = []
  let latencyMs = 0
  // DSH backend
  let dshStatus = 'na'
  const dshOrigin = typeof options.dshOrigin === 'string' ? options.dshOrigin.trim() : ''
  if (!dshOrigin) {
    details.push(detail('DSH 后端', '未提供地址', 'na'))
  } else {
    const probe = await httpProbe(dshOrigin, clamp(timeoutMs, 800, 3000))
    latencyMs = Math.max(latencyMs, probe.latencyMs)
    if (!probe.ok) {
      dshStatus = 'fail'; details.push(detail('DSH 后端', `不可达（${probe.errorCode || 'EUNKNOWN'}）`, 'fail'))
    } else if (probe.statusCode >= 200 && probe.statusCode < 400) {
      dshStatus = 'ok'; details.push(detail('DSH 后端', `在线（${httpStatusDetail(probe)}）`, 'ok'))
    } else if (probe.statusCode === 401 || probe.statusCode === 403) {
      dshStatus = 'na'; details.push(detail('DSH 后端', `网络可达（HTTP ${probe.statusCode}，应用认证保护）；业务验证由 DSH 自身负责，不判定为业务正常`, 'na'))
    } else {
      dshStatus = 'warn'; details.push(detail('DSH 后端', `有响应但状态码异常（HTTP ${probe.statusCode}）`, 'warn'))
    }
    statuses.push(dshStatus)
  }
  // QQ adapter (never fake online)
  const qq = options.qqAdapter && typeof options.qqAdapter === 'object' ? options.qqAdapter : {}
  let qqStatus = 'na'
  if (!qq.installed) {
    details.push(detail('QQ 适配器', '未安装，不适用', 'na'))
  } else if (!qq.enabled) {
    details.push(detail('QQ 适配器', '已安装但未启用，不适用', 'na'))
  } else {
    const discovered = listQqAdapterEndpoints()
    if (discovered.endpoints.length === 0) {
      details.push(detail('QQ 适配器', '已启用（未提供可观测端点，无法确认在线）', 'na'))
    } else {
      const probes = await Promise.all(discovered.endpoints.map(async (endpoint) => {
        try {
          const url = new URL(endpoint)
          const port = url.port ? Number(url.port) : (['https:', 'wss:'].includes(url.protocol) ? 443 : 80)
          return { endpoint, probe: await tcpProbe(url.hostname, port, clamp(timeoutMs, 800, 2500)) }
        } catch {
          return { endpoint, probe: { ok: false, latencyMs: 0, errorCode: 'EINVALID' } }
        }
      }))
      let reachable = 0
      for (const { endpoint, probe } of probes) {
        if (probe.ok) reachable += 1
        latencyMs = Math.max(latencyMs, probe.latencyMs)
        details.push(detail('QQ 端点', `${sanitizeUrl(endpoint)}：${formatProbe(probe)}`, probe.ok ? 'ok' : 'fail'))
      }
      if (reachable === 0) {
        qqStatus = 'fail'; details.push(detail('QQ 适配器', `已启用，${probes.length} 个端点均不可达`, 'fail'))
        suggestions.push('检查 QQ 适配器配置的端点是否可达，或适配器进程是否运行。')
      } else if (reachable < probes.length) {
        qqStatus = 'warn'; details.push(detail('QQ 适配器', `部分端点可达（${reachable}/${probes.length}）`, 'warn'))
      } else {
        qqStatus = 'ok'; details.push(detail('QQ 适配器', `端点可达（${reachable}/${probes.length}）`, 'ok'))
      }
    }
    statuses.push(qqStatus)
  }
  // SSH targets (alias-only display)
  let sshStatus = 'na'
  if (options.sshEnabled === false) {
    details.push(detail('SSH 目标', '已关闭检测', 'na'))
  } else {
    let sshHosts = []
    try {
      const configPath = path.join(os.homedir(), '.ssh', 'config')
      const stat = fs.statSync(configPath)
      if (stat.isFile() && stat.size <= 512 * 1024) sshHosts = parseSshConfig(fs.readFileSync(configPath, 'utf8'), { max: 8 })
    } catch { /* no config → na */ }
    if (sshHosts.length === 0) {
      details.push(detail('SSH 目标', '未找到 ~/.ssh/config 中的 Host 段', 'na'))
    } else {
      const probes = await Promise.all(sshHosts.map((host) => tcpProbe(host.hostName, host.port, 2500)))
      let reachable = 0
      sshHosts.forEach((host, index) => {
        const probe = probes[index]
        if (probe.ok) reachable += 1
        latencyMs = Math.max(latencyMs, probe.latencyMs)
        details.push(detail(`SSH ${host.alias}`, formatProbe(probe), probe.ok ? 'ok' : 'fail'))
      })
      if (reachable === 0) {
        sshStatus = 'fail'; details.push(detail('SSH 目标', `全部不可达（0/${sshHosts.length}）`, 'fail'))
        suggestions.push('检查 SSH 目标主机、端口与网络连通性。')
      } else if (reachable < sshHosts.length) {
        sshStatus = 'warn'; details.push(detail('SSH 目标', `部分可达（${reachable}/${sshHosts.length}）`, 'warn'))
        suggestions.push('部分 SSH 目标不可达，检查对应主机或端口。')
      } else {
        sshStatus = 'ok'; details.push(detail('SSH 目标', `全部可达（${reachable}/${sshHosts.length}）`, 'ok'))
      }
      statuses.push(sshStatus)
    }
  }
  // DSH model provider auth (resolved by the host through DSH credentials; keys never enter reports)
  const modelProviders = Array.isArray(options.dshModelProviders) ? options.dshModelProviders.filter((item) => item && item.baseURL && item.id) : []
  const modelHosts = new Set()
  const modelParts = []
  for (const provider of modelProviders) {
    const name = truncate(provider.name || provider.id, 40)
    try { modelHosts.add(new URL(provider.baseURL).hostname) } catch { /* ignore bad baseURL */ }
    if (provider.httpStatus === null || provider.httpStatus === undefined) {
      if (provider.hasKey) {
        details.push(detail(`DSH 模型网络 · ${name}`, `未取得响应（${provider.errorCode || 'EUNKNOWN'}）`, 'fail'))
      } else {
        details.push(detail(`DSH 模型网络 · ${name}`, '未发起认证请求（DSH 未配置该提供商凭据）', 'na'))
      }
    } else {
      details.push(detail(`DSH 模型网络 · ${name}`, `网络可达（HTTP ${provider.httpStatus}）`, 'ok'))
    }
    details.push(detail(`DSH 模型认证 · ${name}`, `${provider.label}：${provider.detail}`, provider.status))
    latencyMs = Math.max(latencyMs, Number(provider.latencyMs) || 0)
    statuses.push(provider.status)
    modelParts.push(`DSH模型 ${name} ${provider.label}`)
    if (provider.status === 'fail') {
      suggestions.push(`${name} 模型 API：${provider.detail}。请在 DSH 模型设置中检查 API Key、权限与 baseURL；本插件不会修改配置，也不会自动发起计费模型调用。`)
    } else if (provider.status === 'warn') {
      suggestions.push(`${name} 模型 API：${provider.detail}。稍后重试或检查额度/限流。`)
    }
  }
  if (modelProviders.some((provider) => provider.hasKey)) {
    suggestions.push('模型 API 已通过 /models 认证与列表检查；为避免 Token 费用，本插件不会自动发起对话/补全调用。完整业务验证请在 DSH 中正常使用模型（该操作会计费）。')
  }
  // API targets: 2xx/3xx = business healthy; 401/403 = reachable but auth required/failed (never "healthy")
  const configured = Array.isArray(options.apiTargets) ? options.apiTargets.filter((target) => {
    if (!target || typeof target.url !== 'string' || !target.url.trim()) return false
    try {
      const raw = target.url.trim()
      const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`)
      return !modelHosts.has(url.hostname)
    } catch {
      return true
    }
  }) : []
  const targets = configured.length > 0 ? configured : (modelProviders.length > 0 ? [] : [{ label: 'DeepSeek API', url: DEFAULT_MAIN_TARGET }])
  let apiStatus = 'ok'
  let apiHealthy = 0
  let apiAuth = 0
  let apiFail = 0
  let apiErrorCode = ''
  const results = await Promise.all(targets.map(async (target) => {
    let url = target.url.trim()
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `https://${url}`
    const tokenEnv = typeof target.tokenEnv === 'string' ? target.tokenEnv.trim() : ''
    const token = tokenEnv ? String(process.env[tokenEnv] || '').trim() : ''
    const headers = token ? { authorization: `Bearer ${token}` } : {}
    try {
      if (!['http:', 'https:'].includes(new URL(url).protocol)) return { label: target.label, display: sanitizeUrl(url), reason: '仅支持 HTTP(S)', tokenEnv, hasToken: Boolean(token) }
      return { label: target.label, display: sanitizeUrl(url), probe: await httpProbe(url, clamp(timeoutMs, 800, 5000), headers), tokenEnv, hasToken: Boolean(token) }
    } catch {
      return { label: target.label, display: sanitizeUrl(url), reason: 'URL 无效', tokenEnv, hasToken: Boolean(token) }
    }
  }))
  for (const result of results) {
    const label = truncate(result.label || 'API', 60)
    if (!result.probe) {
      apiFail += 1
      if (!apiErrorCode) apiErrorCode = 'EINVALID_URL'
      details.push(detail(`API ${label}`, `${result.display}：${result.reason}`, 'fail'))
      continue
    }
    const probe = result.probe
    latencyMs = Math.max(latencyMs, probe.latencyMs)
    if (!probe.ok) {
      apiFail += 1
      if (!apiErrorCode) apiErrorCode = probe.errorCode || 'EUNKNOWN'
      details.push(detail(`API ${label}`, `${result.display}：不可达（${probe.errorCode || 'EUNKNOWN'}）`, 'fail'))
    } else if (probe.statusCode >= 200 && probe.statusCode < 400) {
      apiHealthy += 1
      details.push(detail(`API ${label}`, `${result.display}：业务可用（HTTP ${probe.statusCode}）`, 'ok'))
    } else if (probe.statusCode === 401 || probe.statusCode === 403) {
      apiAuth += 1
      if (!apiErrorCode) apiErrorCode = `HTTP ${probe.statusCode}`
      if (result.hasToken) {
        details.push(detail(`API ${label}`, `${result.display}：认证失败（HTTP ${probe.statusCode}）— 凭据无效或权限不足`, 'warn'))
        suggestions.push(`${label} 使用了环境变量 ${result.tokenEnv} 的凭据但返回 ${probe.statusCode}：检查凭据是否过期、权限是否足够。`)
      } else {
        details.push(detail(`API ${label}`, `${result.display}：需要认证（HTTP ${probe.statusCode}）— 业务未验证`, 'warn'))
        suggestions.push(`${label} 返回 401/403：网络可达但未验证业务；可在目标后追加 tokenEnv（环境变量名）以发送有效凭据。本插件不存储 Token。`)
      }
    } else {
      apiFail += 1
      if (!apiErrorCode) apiErrorCode = `HTTP ${probe.statusCode ?? '?'}`
      details.push(detail(`API ${label}`, `${result.display}：业务接口异常（HTTP ${probe.statusCode ?? '?'}）`, 'fail'))
    }
  }
  if (apiFail > 0) apiStatus = 'fail'
  else if (apiAuth > 0) apiStatus = 'warn'
  else if (apiHealthy === targets.length && targets.length > 0) apiStatus = 'ok'
  if (targets.length === 0) apiStatus = 'na'
  if (targets.length > 0) {
    details.push(detail('API 汇总', `${apiHealthy}/${targets.length} 业务可用${apiAuth ? `，${apiAuth} 需认证` : ''}${apiFail ? `，${apiFail} 不可用` : ''}`, apiStatus))
    statuses.push(apiStatus)
  } else if (modelProviders.length > 0) {
    details.push(detail('API 自定义目标', '未配置（DSH 模型 API 已覆盖）', 'na'))
  }
  const nonNa = statuses.filter((status) => status !== 'na')
  const status = nonNa.length === 0 ? 'na' : (nonNa.includes('fail') ? 'fail' : (nonNa.includes('warn') ? 'warn' : 'ok'))
  const label = (value, okText, naText, failText, warnText) => (value === 'ok' ? okText : (value === 'na' ? naText : (value === 'fail' ? failText : warnText)))
  const impact = []
  const failedModel = modelProviders.find((provider) => provider.status === 'fail')
  const warnedModel = modelProviders.find((provider) => provider.status === 'warn')
  if (failedModel) impact.push(`DSH 模型 API（${failedModel.name}）认证/接口失败：对话、模型调用、会话等核心功能可能不可用`)
  if (warnedModel) impact.push(`DSH 模型 API（${warnedModel.name}）状态需确认：模型调用可能不稳定或受限`)
  if (apiFail > 0) impact.push('对应 API 的 DSH 功能不可用（模型调用/联网检索/插件市场等）')
  if (apiAuth > 0) impact.push('对应 API 的网络可达，但认证/权限未验证，业务可能仍不可用')
  if (dshStatus === 'fail') impact.push('DSH Web UI / 会话服务不可用')
  if (qqStatus === 'fail') impact.push('QQ 机器人消息收发可能中断')
  if (sshStatus === 'fail' || sshStatus === 'warn') impact.push('依赖 SSH 的远程操作/终端可能不可用')
  const summaryParts = []
  if (modelParts.length) summaryParts.push(...modelParts)
  summaryParts.push(`DSH ${label(dshStatus, '在线', '认证保护', '不可达', '需认证')}`)
  summaryParts.push(`QQ ${label(qqStatus, '端点可达', '不适用', '不可达', '需注意')}`)
  summaryParts.push(`SSH ${label(sshStatus, '可达', '不适用', '不可达', '需注意')}`)
  if (targets.length > 0) summaryParts.push(`API ${apiHealthy}/${targets.length} 业务可用${apiAuth ? `，${apiAuth} 需认证` : ''}${apiFail ? `，${apiFail} 不可用` : ''}`)
  else summaryParts.push('API 自定义目标未配置')
  return {
    status,
    latencyMs,
    summary: summaryParts.join('；'),
    details,
    suggestions: Array.from(new Set(suggestions)),
    errorCode: failedModel?.errorCode || apiErrorCode || (dshStatus === 'fail' ? 'DSH_UNREACHABLE' : ''),
    impact,
  }
}
// === Report assembly ===
/** overall rule: any fail → fail; else any warn → warn; else ok (na ignored). */
export function computeOverall(layers) {
  const list = Array.isArray(layers) ? layers : []
  if (list.some((layer) => layer?.status === 'fail')) return 'fail'
  return list.some((layer) => layer?.status === 'warn') ? 'warn' : 'ok'
}
const LAYER_TITLES = { L1: '本机网络', L2: '系统代理', L3: '进程环境', L4: 'DNS', L5: '设备互联', L6: '应用服务' }
function finalizeLayer(id, partial, elapsedMs) {
  const status = STATUS.has(partial?.status) ? partial.status : 'ok'
  const details = Array.isArray(partial?.details)
    ? partial.details.map((item) => {
      if (!item || typeof item !== 'object') return null
      const normalized = { label: truncate(redactText(item.label ?? ''), 120), value: truncate(redactText(item.value ?? ''), 300) }
      if (STATUS.has(item.state)) normalized.state = item.state
      return normalized
    }).filter(Boolean).slice(0, MAX_DETAILS)
    : []
  const latency = typeof partial?.latencyMs === 'number' && Number.isFinite(partial.latencyMs) ? partial.latencyMs : elapsedMs
  const suggestions = Array.isArray(partial?.suggestions)
    ? Array.from(new Set(partial.suggestions.map((item) => truncate(redactText(item), 220)).filter(Boolean))).slice(0, 5)
    : []
  return {
    id, title: LAYER_TITLES[id], status,
    latencyMs: Math.max(0, Math.round(latency)),
    summary: truncate(redactText(partial?.summary ?? ''), 200) || '检测完成',
    details, suggestions,
    errorCode: typeof partial?.errorCode === 'string' && partial.errorCode ? truncate(redactText(partial.errorCode), 80) : null,
    impact: Array.isArray(partial?.impact)
      ? partial.impact.map((item) => truncate(redactText(item), 200)).filter(Boolean).slice(0, 5)
      : [],
  }
}
async function guardedLayer(id, budgetMs, run) {
  const started = Date.now()
  try {
    return finalizeLayer(id, await withTimeout(run(), budgetMs, `层 ${id} 检测超时`), Date.now() - started)
  } catch (error) {
    const message = truncate(redactText(shortError(error)), 160)
    return {
      id, title: LAYER_TITLES[id], status: 'fail', latencyMs: Math.max(0, Date.now() - started),
      summary: `检测异常：${truncate(message, 80)}`,
      details: [detail('错误', message, 'fail')],
      suggestions: ['可重新运行诊断；若持续失败请查看 DSH 日志。'],
    }
  }
}
// === Public entry point ===
/** Run the six-layer diagnostics. See SPEC.md §3 for the option/report shape. */
export default async function runDiagnostics(options = {}) {
  const opts = options && typeof options === 'object' ? options : {}
  const timeoutMs = normalizeTimeout(opts.timeoutMs)
  const startedAt = Date.now()
  // L3 compares against the Windows system proxy mode, so it waits for L2.
  // Every layer still has its own hard budget, keeping the total under 12s.
  const l2Promise = guardedLayer('L2', clamp(timeoutMs + 1500, 2500, 4500), () => runL2(opts, timeoutMs))
  const l3Promise = (async () => guardedLayer('L3', clamp(timeoutMs + 2000, 2500, 4500), async () => runL3(opts, timeoutMs, await l2Promise)))()
  const layers = await Promise.all([
    guardedLayer('L1', clamp(timeoutMs + 1500, 2500, 7000), () => runL1(opts, timeoutMs)),
    l2Promise,
    l3Promise,
    guardedLayer('L4', clamp(timeoutMs + 2500, 3000, 7000), () => runL4(opts, timeoutMs)),
    guardedLayer('L5', 4500, () => runL5(opts, timeoutMs)),
    guardedLayer('L6', clamp(timeoutMs + 3000, 4500, 8000), () => runL6(opts, timeoutMs)),
  ])
  layers.sort((left, right) => left.id.localeCompare(right.id))
  const finishedAt = Date.now()
  return { version: REPORT_VERSION, startedAt, finishedAt, durationMs: Math.max(0, finishedAt - startedAt), overall: computeOverall(layers), layers }
}

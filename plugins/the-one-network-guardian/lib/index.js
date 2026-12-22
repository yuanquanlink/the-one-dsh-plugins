/**
 * The One · Network Guardian — Cordis host plugin.
 *
 * Owns: config/history persistence, the loopback-only HTTP API used by the
 * browser half, and the periodic health check. All diagnostics live in
 * ./diagnostics.mjs so this file stays a thin transport/scheduler layer.
 */
import { promises as fs } from 'node:fs'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DEEPSEEK_DEFAULT, collectModelAuth, parsePiAiProviders } from './model-auth.mjs'

export const name = 'network-guardian'
export const inject = ['webServer']

const VERSION = '1.0.0'
const API_BASE = '/the-one-network-guardian'
const MAX_BODY = 128 * 1024
const HISTORY_LIMIT = 20
const MAX_LOG_BYTES = 1024 * 1024
const STATE_DIR = join(homedir(), '.dsh', 'the-one-network-guardian')
const CONFIG_FILE = join(STATE_DIR, 'config.json')
const HISTORY_FILE = join(STATE_DIR, 'history.json')
const LATEST_FILE = join(STATE_DIR, 'latest.json')
const LOG_FILE = join(STATE_DIR, 'health.log')

const DEFAULT_CONFIG = Object.freeze({
  intervalMinutes: 30,
  autoCheck: true,
  apiTargets: [{ label: 'DeepSeek API', url: 'https://api.deepseek.com' }],
  dnsDomains: ['api.deepseek.com', 'github.com'],
  meshPeer: '',
  sshEnabled: true,
})

const clampInt = (value, min, max, fallback) => {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

const isHttpUrl = (value) => {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

const cleanText = (value, max) => String(value ?? '')
  .replace(/[\u0000-\u001f\u007f]/g, ' ')
  .trim()
  .slice(0, max)

function normalizeConfig(input) {
  const source = input && typeof input === 'object' ? input : {}
  const apiTargets = Array.isArray(source.apiTargets)
    ? source.apiTargets
      .filter((item) => item && typeof item === 'object' && isHttpUrl(String(item.url ?? '')))
      .slice(0, 10)
      .map((item) => ({
        label: cleanText(item.label, 40) || 'API',
        url: cleanText(item.url, 500),
        ...(cleanText(item.tokenEnv, 80) ? { tokenEnv: cleanText(item.tokenEnv, 80).replace(/[^A-Za-z0-9_]/g, '') } : {}),
      }))
    : DEFAULT_CONFIG.apiTargets.map((item) => ({ ...item }))
  const dnsDomains = Array.isArray(source.dnsDomains)
    ? [...new Set(source.dnsDomains
      .map((item) => cleanText(item, 253).toLowerCase())
      .filter((item) => /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(item)))]
      .slice(0, 10)
    : [...DEFAULT_CONFIG.dnsDomains]
  if (!apiTargets.length) apiTargets.push({ label: 'DeepSeek API', url: 'https://api.deepseek.com' })
  if (!dnsDomains.length) dnsDomains.push('api.deepseek.com')
  return {
    intervalMinutes: clampInt(source.intervalMinutes, 1, 24 * 60, DEFAULT_CONFIG.intervalMinutes),
    autoCheck: typeof source.autoCheck === 'boolean' ? source.autoCheck : DEFAULT_CONFIG.autoCheck,
    apiTargets,
    dnsDomains,
    meshPeer: cleanText(source.meshPeer, 100),
    sshEnabled: typeof source.sshEnabled === 'boolean' ? source.sshEnabled : DEFAULT_CONFIG.sshEnabled,
  }
}

async function readJson(file, fallback) {
  try {
    const text = await fs.readFile(file, 'utf8')
    return JSON.parse(text)
  } catch {
    return fallback
  }
}

async function writeJson(file, value) {
  await fs.mkdir(STATE_DIR, { recursive: true })
  const tmp = `${file}.tmp`
  await fs.writeFile(tmp, JSON.stringify(value, null, 2), 'utf8')
  await fs.rename(tmp, file)
}

function isLoopback(req) {
  const address = req?.socket?.remoteAddress ?? ''
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

function sendText(res, status, text, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'content-type': type,
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  })
  res.end(text)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('body too large'), { statusCode: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!chunks.length) return resolve({})
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(Object.assign(new Error('invalid json'), { statusCode: 400 }))
      }
    })
    req.on('error', reject)
  })
}

/** Detect the QQ adapter from the active profile manifest (best effort). */
function detectQqAdapter() {
  const profiles = [
    join(homedir(), '.dsh', 'profiles', 'desktop', 'package.json'),
    join(homedir(), '.dsh', 'profiles', 'web', 'package.json'),
  ]
  const names = ['ds-bot', '@xmanrui/dsh-im']
  for (const file of profiles) {
    if (!existsSync(file)) continue
    try {
      const manifest = JSON.parse(readFileSync(file, 'utf8'))
      const deps = { ...(manifest.dependencies ?? {}), ...(manifest.devDependencies ?? {}) }
      const bundles = manifest?.dsh?.profile?.bundles ?? []
      const installed = names.filter((item) => item in deps)
      const enabled = installed.filter((item) => bundles.includes(item))
      if (installed.length) {
        return { installed: true, enabled: enabled.length > 0, names: installed }
      }
    } catch {
      /* ignore malformed profile */
    }
  }
  return { installed: false, enabled: false, names: [] }
}

function buildReportText(report, config) {
  if (!report) return 'Network Guardian: no check has run yet.\n'
  const lines = []
  const stamp = new Date(report.finishedAt || Date.now())
  lines.push('The One · Network Guardian — 脱敏诊断报告')
  lines.push(`时间: ${stamp.toLocaleString('zh-CN', { hour12: false })}`)
  lines.push(`总体: ${report.overall}  耗时: ${report.durationMs}ms`)
  lines.push(`自动检查: ${config.autoCheck ? `每 ${config.intervalMinutes} 分钟` : '关闭'}`)
  lines.push('')
  for (const layer of report.layers ?? []) {
    lines.push(`[${layer.id}] ${layer.title} — ${layer.status}${layer.latencyMs == null ? '' : ` (${layer.latencyMs}ms)`}`)
    lines.push(`  摘要: ${layer.summary}`)
    if (layer.errorCode) lines.push(`  错误代码: ${layer.errorCode}`)
    for (const impact of layer.impact ?? []) lines.push(`  影响: ${impact}`)
    for (const detail of layer.details ?? []) {
      lines.push(`  - ${detail.label}: ${detail.value}${detail.state ? ` [${detail.state}]` : ''}`)
    }
    for (const tip of layer.suggestions ?? []) lines.push(`  建议: ${tip}`)
    lines.push('')
  }
  lines.push('说明: 本报告已移除 IP、代理凭据、Token 等敏感信息；仅建议，不会自动修改系统配置。')
  return lines.join('\n')
}

function slimResult(report) {
  return {
    id: report.id,
    at: report.finishedAt,
    durationMs: report.durationMs,
    overall: report.overall,
    layers: (report.layers ?? []).map((layer) => ({
      id: layer.id,
      title: layer.title,
      status: layer.status,
      latencyMs: layer.latencyMs ?? null,
      summary: layer.summary,
      errorCode: layer.errorCode ?? null,
    })),
  }
}

function newReportId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

/** Accept both full reports (new) and legacy slim history rows. */
function normalizeHistoryEntry(entry) {
  if (!entry || typeof entry !== 'object') return null
  if (Array.isArray(entry.layers) && entry.finishedAt) {
    return { ...entry, id: entry.id || String(entry.finishedAt) }
  }
  if (Array.isArray(entry.layers) && entry.at) {
    return {
      id: entry.id || String(entry.at),
      version: 1,
      startedAt: entry.at,
      finishedAt: entry.at,
      durationMs: Number(entry.durationMs) || 0,
      overall: entry.overall || 'warn',
      layers: entry.layers,
      legacy: true,
    }
  }
  return null
}

/** Read `llm-pi-ai` provider settings from the active profile patch. */
function readProfileModelProviders() {
  try {
    const patch = join(homedir(), '.dsh', 'profiles', 'desktop', 'cordis.patch.yml')
    if (!existsSync(patch)) return []
    return parsePiAiProviders(readFileSync(patch, 'utf8'))
  } catch {
    return []
  }
}

/**
 * Reuse DSH's own model providers and credential store. Only registered
 * providers are probed; keys are resolved per check and never returned.
 */
async function collectDshModelAuth(ctx) {
  const llm = typeof ctx.get === 'function' ? ctx.get('llm') : undefined
  if (!llm || typeof llm.listProviders !== 'function') return []
  let registered = []
  try {
    registered = llm.listProviders() || []
  } catch {
    return []
  }
  const configured = readProfileModelProviders()
  const providers = []
  const seen = new Set()
  for (const info of registered) {
    const id = typeof info?.id === 'string' ? info.id : ''
    if (!id || seen.has(id)) continue
    seen.add(id)
    const match = configured.find((item) => item.id === id)
    if (match) {
      providers.push({ ...match, name: match.name || info.name || id })
    } else if (id === 'deepseek-official' || id === 'deepseek') {
      providers.push({ ...DEEPSEEK_DEFAULT, id, name: info.name || DEEPSEEK_DEFAULT.name })
    }
  }
  if (!providers.length) return []
  const credentials = typeof ctx.get === 'function' ? ctx.get('credentials') : undefined
  const resolveCredential = credentials && typeof credentials.resolve === 'function'
    ? (ref) => credentials.resolve(ref)
    : undefined
  return collectModelAuth(providers, resolveCredential, 3500)
}

export function apply(ctx, pluginConfig) {
  void pluginConfig
  ctx.logger?.info?.('network-guardian: starting')

  /** @type {ReturnType<typeof normalizeConfig>} */
  let config = normalizeConfig(DEFAULT_CONFIG)
  /** @type {any} */
  let latest = null
  /** @type {any[]} */
  let history = []
  let running = false
  let lastCheckedAt = 0
  let nextCheckAt = 0
  let started = false

  const stateFileLoad = (async () => {
    await fs.mkdir(STATE_DIR, { recursive: true }).catch(() => {})
    config = normalizeConfig(await readJson(CONFIG_FILE, DEFAULT_CONFIG))
    const loaded = await readJson(HISTORY_FILE, [])
    history = Array.isArray(loaded) ? loaded.map(normalizeHistoryEntry).filter(Boolean) : []
    latest = await readJson(LATEST_FILE, null)
    if (latest && !latest.id) latest = { ...latest, id: String(latest.finishedAt ?? Date.now()) }
    lastCheckedAt = Number(latest?.finishedAt ?? 0) || 0
    started = true
  })()

  const scheduleNext = () => {
    const interval = Math.max(1, Number(config.intervalMinutes) || 30) * 60_000
    nextCheckAt = lastCheckedAt ? lastCheckedAt + interval : Date.now() + 3_000
  }
  scheduleNext()

  async function appendFailureLog(report) {
    try {
      await fs.mkdir(STATE_DIR, { recursive: true })
      const failed = (report.layers ?? []).filter((layer) => layer.status === 'fail' || layer.status === 'warn')
      if (!failed.length) return
      const stamp = new Date(report.finishedAt).toISOString()
      const rows = failed.map((layer) => `${layer.id}:${layer.status}:${cleanText(layer.summary, 200)}`)
      await fs.appendFile(LOG_FILE, `${stamp} overall=${report.overall} ${rows.join(' | ')}\n`, 'utf8')
      const stat = await fs.stat(LOG_FILE).catch(() => null)
      if (stat && stat.size > MAX_LOG_BYTES) {
        const text = await fs.readFile(LOG_FILE, 'utf8').catch(() => '')
        await fs.writeFile(LOG_FILE, text.slice(-Math.floor(MAX_LOG_BYTES / 2)), 'utf8')
      }
    } catch {
      /* logging must never fail the check */
    }
  }

  async function runNow(reason = 'manual') {
    if (running) return null
    running = true
    try {
      let origin = ''
      try {
        origin = ctx.webServer.getOrigin()
      } catch {
        origin = ''
      }
      const qqAdapter = detectQqAdapter()
      // Reuse DSH's configured model providers/credentials without exposing keys.
      const dshModelProviders = await collectDshModelAuth(ctx).catch(() => [])
      // Load the diagnostics engine with a cache-busted file URL: the engine is
      // pure Node and can be patched on disk without restarting the host.
      const engineUrl = pathToFileURL(join(import.meta.dirname, 'diagnostics.mjs'))
      engineUrl.searchParams.set('rev', String(Date.now()))
      const engine = await import(engineUrl.href)
      const report = await engine.default({
        apiTargets: config.apiTargets,
        dnsDomains: config.dnsDomains,
        meshPeer: config.meshPeer,
        sshEnabled: config.sshEnabled,
        dshOrigin: origin,
        qqAdapter,
        dshModelProviders,
        timeoutMs: 5000,
      })
      report.id = newReportId()
      latest = report
      lastCheckedAt = report.finishedAt || Date.now()
      history = [report, ...history].slice(0, HISTORY_LIMIT)
      await writeJson(LATEST_FILE, report).catch(() => {})
      await writeJson(HISTORY_FILE, history).catch(() => {})
      if (report.overall !== 'ok') await appendFailureLog(report)
      scheduleNext()
      ctx.logger?.info?.(`network-guardian: ${reason} check ${report.overall} in ${report.durationMs}ms`)
      return report
    } catch (error) {
      const message = cleanText(error instanceof Error ? error.message : error, 300)
      ctx.logger?.warn?.(`network-guardian: ${reason} check crashed: ${message}`)
      latest = {
        version: 1,
        id: newReportId(),
        startedAt: Date.now(),
        finishedAt: Date.now(),
        durationMs: 0,
        overall: 'fail',
        layers: [],
        error: message,
      }
      return null
    } finally {
      running = false
    }
  }

  async function routeState(req, res) {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    await stateFileLoad
    sendJson(res, 200, {
      ok: true,
      version: VERSION,
      config,
      latest,
      history: history.map(slimResult),
      running,
      lastCheckedAt,
      nextCheckAt,
      serverTime: Date.now(),
    })
  }

  function findReport(id) {
    if (!id) return latest
    if (latest && latest.id === id) return latest
    return history.find((item) => item && item.id === id) || null
  }

  async function routeRun(req, res) {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    await stateFileLoad
    if (running) return sendJson(res, 409, { ok: false, error: 'a check is already running' })
    const report = await runNow('manual')
    if (!report) return sendJson(res, 500, { ok: false, error: 'check failed to run' })
    sendJson(res, 200, { ok: true, report })
  }

  async function routeReport(req, res) {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    await stateFileLoad
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const report = findReport(url.searchParams.get('id') || '')
    if (!report) return sendJson(res, 404, { ok: false, error: 'report not found' })
    sendText(res, 200, buildReportText(report, config))
  }

  async function routeHistoryItem(req, res) {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    await stateFileLoad
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const report = findReport(url.searchParams.get('id') || '')
    if (!report) return sendJson(res, 404, { ok: false, error: 'report not found' })
    sendJson(res, 200, { ok: true, report })
  }

  async function routeHistoryClear(req, res) {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    await stateFileLoad
    let body
    try {
      body = await readBody(req)
    } catch (error) {
      return sendJson(res, error.statusCode ?? 400, { ok: false, error: error.message })
    }
    if (!body || body.confirm !== true) {
      return sendJson(res, 400, { ok: false, error: 'confirmation required: send {"confirm":true}' })
    }
    history = []
    await writeJson(HISTORY_FILE, history).catch(() => {})
    sendJson(res, 200, { ok: true, cleared: true })
  }

  async function routeConfig(req, res) {
    await stateFileLoad
    if (req.method === 'GET') return sendJson(res, 200, { ok: true, config })
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    let body
    try {
      body = await readBody(req)
    } catch (error) {
      return sendJson(res, error.statusCode ?? 400, { ok: false, error: error.message })
    }
    const before = JSON.stringify(config)
    config = normalizeConfig({ ...config, ...(body && typeof body === 'object' ? body : {}) })
    if (JSON.stringify(config) !== before) {
      await writeJson(CONFIG_FILE, config).catch(() => {})
      lastCheckedAt = lastCheckedAt || 0
      scheduleNext()
    }
    sendJson(res, 200, { ok: true, config })
  }

  const guard = (handler) => async (req, res) => {
    try {
      if (!isLoopback(req)) return sendJson(res, 403, { ok: false, error: 'forbidden' })
      await handler(req, res)
    } catch (error) {
      ctx.logger?.warn?.(`network-guardian: route error ${error instanceof Error ? error.message : error}`)
      try {
        if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'internal error' })
        else res.end()
      } catch {
        /* socket already gone */
      }
    }
  }

  ctx.effect(() => {
    const disposers = [
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/state`, handler: guard(routeState) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/run`, handler: guard(routeRun) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/report`, handler: guard(routeReport) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/config`, handler: guard(routeConfig) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/history/item`, handler: guard(routeHistoryItem) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/history/clear`, handler: guard(routeHistoryClear) }),
    ]
    return () => {
      for (const dispose of disposers) dispose()
    }
  }, 'network-guardian: routes')

  ctx.effect(() => {
    const timer = setInterval(() => {
      if (!started || running || !config.autoCheck) return
      if (Date.now() >= nextCheckAt) void runNow('scheduled')
    }, 30_000)
    timer.unref?.()
    return () => clearInterval(timer)
  }, 'network-guardian: scheduler')

  ctx.effect(() => {
    const kick = setTimeout(() => {
      if (config.autoCheck) void runNow('startup')
    }, 3_000)
    kick.unref?.()
    return () => clearTimeout(kick)
  }, 'network-guardian: startup check')

  ctx.logger?.info?.('network-guardian: routes registered')
}

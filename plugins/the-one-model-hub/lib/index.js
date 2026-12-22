/**
 * The One · Model Hub — DSH host plugin.
 *
 * Captures real provider usage from the `llm/stream` waterfall, persists
 * request metadata locally, and serves the loopback-only API used by the
 * browser panel. Message content is never recorded here.
 */

import { promises as fs } from 'node:fs'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  budgetAlerts,
  defaultConfig,
  enrichRecord,
  modelRecommendations,
  normalizeUsage,
  optimizationSuggestions,
  summarize,
  toCsv,
  unavailableUsage,
} from './core.mjs'

export const name = 'model-hub'
export const inject = ['webServer']

const VERSION = '1.0.0'
const API_BASE = '/the-one-model-hub'
const MAX_BODY = 256 * 1024
const STATE_DIR = join(homedir(), '.dsh', 'the-one-model-hub')
const CONFIG_FILE = join(STATE_DIR, 'config.json')
const USAGE_FILE = join(STATE_DIR, 'usage.jsonl')
const MAPS_FILE = join(STATE_DIR, 'session-maps.json')
const MODELS_CACHE_FILE = join(STATE_DIR, 'models-cache.json')
const BACKUP_DIR = join(STATE_DIR, 'backups')
const WORKSPACE_FILE = join(homedir(), '.dsh', 'storages', 'workspace.json')
const PROFILE_PATCH = join(homedir(), '.dsh', 'profiles', 'desktop', 'cordis.patch.yml')
const MAX_RECORDS_HARD = 50000
const SUMMARY_DAYS = 30

const cleanText = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max)
const clampInt = (value, min, max, fallback) => {
  const number = Number(value)
  return Number.isFinite(number) ? Math.min(max, Math.max(min, Math.round(number))) : fallback
}
const isHttpUrl = (value) => {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}
const nonNegativeOrNull = (value) => {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? number : null
}

function normalizeConfig(input) {
  const source = input && typeof input === 'object' ? input : {}
  const base = defaultConfig()
  const projects = Array.isArray(source.projects) ? source.projects.slice(0, 50).map((item) => {
    const id = cleanText(item?.id, 60).replace(/[^A-Za-z0-9_-]/g, '')
    return id ? {
      id,
      name: cleanText(item.name, 80) || id,
      keywords: Array.isArray(item.keywords) ? item.keywords.map((keyword) => cleanText(keyword, 40)).filter(Boolean).slice(0, 20) : [],
      paths: Array.isArray(item.paths) ? item.paths.map((path) => cleanText(path, 300)).filter(Boolean).slice(0, 20) : [],
    } : null
  }).filter(Boolean) : base.projects
  if (!projects.some((project) => project.id === 'unassigned')) projects.push({ id: 'unassigned', name: '未归类', keywords: [], paths: [] })
  const prices = Array.isArray(source.prices) ? source.prices.slice(0, 200).map((item) => {
    if (!item || typeof item !== 'object') return null
    const provider = cleanText(item.provider, 80) || '*'
    const model = cleanText(item.model, 160) || '*'
    const currency = item.currency === 'USD' ? 'USD' : 'CNY'
    const billing = item.billing === 'subscription' ? 'subscription' : 'token'
    const rule = {
      provider, model, currency, billing,
      effectiveFrom: /^\d{4}-\d{2}-\d{2}$/.test(String(item.effectiveFrom ?? '')) ? item.effectiveFrom : '',
      note: cleanText(item.note, 160),
    }
    if (billing === 'subscription') rule.monthlyFee = nonNegativeOrNull(item.monthlyFee)
    else {
      rule.inputPerM = nonNegativeOrNull(item.inputPerM)
      rule.outputPerM = nonNegativeOrNull(item.outputPerM)
      rule.cacheReadPerM = nonNegativeOrNull(item.cacheReadPerM)
      rule.cacheWritePerM = nonNegativeOrNull(item.cacheWritePerM)
    }
    return rule
  }).filter(Boolean) : []
  const sessionMaps = {}
  if (source.sessionMaps && typeof source.sessionMaps === 'object') {
    for (const [sessionId, projectId] of Object.entries(source.sessionMaps).slice(0, 5000)) {
      const key = cleanText(sessionId, 200)
      const value = cleanText(projectId, 60)
      if (key && projects.some((project) => project.id === value)) sessionMaps[key] = value
    }
  }
  const budgets = source.budgets && typeof source.budgets === 'object' ? source.budgets : {}
  const projectBudgets = {}
  if (budgets.projects && typeof budgets.projects === 'object') {
    for (const [projectId, amount] of Object.entries(budgets.projects).slice(0, 100)) {
      const value = nonNegativeOrNull(amount)
      if (value !== null) projectBudgets[cleanText(projectId, 60)] = value
    }
  }
  return {
    version: 1,
    currency: 'CNY',
    fx: {
      usdToCny: nonNegativeOrNull(source.fx?.usdToCny),
      source: cleanText(source.fx?.source, 80) || 'manual',
      updatedAt: cleanText(source.fx?.updatedAt, 40),
    },
    prices,
    budgets: {
      dailyCNY: nonNegativeOrNull(budgets.dailyCNY),
      monthlyCNY: nonNegativeOrNull(budgets.monthlyCNY),
      projects: projectBudgets,
    },
    projects,
    sessionMaps,
    retentionDays: clampInt(source.retentionDays, 1, 3650, base.retentionDays),
    maxRecords: clampInt(source.maxRecords, 100, MAX_RECORDS_HARD, base.maxRecords),
    privacy: {
      storeSessionTitle: source.privacy?.storeSessionTitle !== false,
      storeCwd: source.privacy?.storeCwd !== false,
    },
    subscriptions: Array.isArray(source.subscriptions) ? source.subscriptions.slice(0, 50).map((item) => ({
      name: cleanText(item?.name, 80),
      monthlyFeeCNY: nonNegativeOrNull(item?.monthlyFeeCNY),
      note: cleanText(item?.note, 160),
    })).filter((item) => item.name) : [],
    recordingEnabled: source.recordingEnabled !== false,
  }
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'))
  } catch {
    return fallback
  }
}

async function writeJson(file, value) {
  await fs.mkdir(STATE_DIR, { recursive: true })
  const temp = `${file}.tmp`
  await fs.writeFile(temp, JSON.stringify(value, null, 2), 'utf8')
  await fs.rename(temp, file)
}

function isLoopback(req) {
  const address = req?.socket?.remoteAddress ?? ''
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body) })
  res.end(body)
}

function sendText(res, status, text, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'content-length': Buffer.byteLength(text) })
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

function safeId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** Read provider API types/base URLs from the active profile patch (best effort). */
function readProviderConfigs() {
  try {
    const text = readFileSync(PROFILE_PATCH, 'utf8')
    const lines = text.split(/\r?\n/)
    const providers = {}
    let inSection = false
    let current = null
    for (const line of lines) {
      if (/^\s*-\s*id:\s*llm-pi-ai\s*$/.test(line)) { inSection = true; continue }
      if (inSection && /^-\s*id:\s*/.test(line)) break
      if (!inSection) continue
      const providerMatch = line.match(/^\s{6}([A-Za-z0-9_-]+):\s*$/)
      if (providerMatch) {
        current = providerMatch[1]
        providers[current] = { id: current, api: '未知', baseURL: '' }
        continue
      }
      if (!current) continue
      const field = line.match(/^\s{8}(api|baseURL):\s*(.+?)\s*$/)
      if (field) providers[current][field[1]] = field[2].replace(/^["']|["']$/g, '')
    }
    return providers
  } catch {
    return {}
  }
}

function loadWorkspaceMap() {
  const map = new Map()
  try {
    const parsed = JSON.parse(readFileSync(WORKSPACE_FILE, 'utf8'))
    for (const workspace of Object.values(parsed?.tables?.workspaces || {})) {
      if (!workspace || typeof workspace.path !== 'string') continue
      map.set(workspace.path.replace(/[\\/]+$/, '').toLowerCase(), {
        id: workspace.id,
        title: workspace.title || workspace.path,
        path: workspace.path,
      })
    }
  } catch { /* workspace storage absent */ }
  return map
}

export function apply(ctx, pluginConfig) {
  void pluginConfig
  ctx.logger?.info?.('model-hub: starting')

  let config = normalizeConfig(defaultConfig())
  let records = []
  let sessionMaps = {}
  let workspaceMap = new Map()
  let loaded = false
  let writing = Promise.resolve()
  let pending = []
  let flushTimer = null
  let modelsCache = null
  let modelsCacheAt = 0
  let captureDisposer = null

  const stateFileLoad = (async () => {
    await fs.mkdir(STATE_DIR, { recursive: true }).catch(() => {})
    config = normalizeConfig(await readJson(CONFIG_FILE, defaultConfig()))
    sessionMaps = await readJson(MAPS_FILE, {})
    if (!sessionMaps || typeof sessionMaps !== 'object') sessionMaps = {}
    const rawRecords = await readUsageFile()
    const cutoff = Date.now() - config.retentionDays * 24 * 60 * 60 * 1000
    records = rawRecords.filter((record) => record && typeof record.at === 'number' && record.at >= cutoff).slice(-config.maxRecords)
    workspaceMap = loadWorkspaceMap()
    modelsCache = await readJson(MODELS_CACHE_FILE, null)
    loaded = true
    if (rawRecords.length !== records.length) await rewriteUsage().catch(() => {})
  })()

  async function readUsageFile() {
    try {
      const text = await fs.readFile(USAGE_FILE, 'utf8')
      const rows = []
      for (const line of text.split(/\n+/)) {
        if (!line.trim()) continue
        try {
          const record = JSON.parse(line)
          if (record && typeof record.at === 'number' && typeof record.model === 'string') rows.push(record)
        } catch { /* skip corrupt line */ }
      }
      return rows
    } catch {
      return []
    }
  }

  async function rewriteIfNeeded(previous) {
    if (previous.length <= config.maxRecords) return
    await rewriteUsage()
  }

  async function rewriteUsage() {
    await fs.mkdir(STATE_DIR, { recursive: true })
    const temp = `${USAGE_FILE}.tmp`
    await fs.writeFile(temp, records.map((record) => JSON.stringify(record)).join('\n') + (records.length ? '\n' : ''), 'utf8')
    await fs.rename(temp, USAGE_FILE)
  }

  function scheduleFlush() {
    if (flushTimer) return
    flushTimer = setTimeout(() => {
      flushTimer = null
      void flushPending()
    }, 1500)
    flushTimer.unref?.()
  }

  async function flushPending() {
    if (!pending.length) return
    const batch = pending
    pending = []
    const text = batch.map((record) => JSON.stringify(record)).join('\n') + '\n'
    writing = writing.then(async () => {
      await fs.mkdir(STATE_DIR, { recursive: true })
      await fs.appendFile(USAGE_FILE, text, 'utf8')
    }).catch((error) => {
      ctx.logger?.warn?.('model-hub: failed to persist usage', error)
    })
    await writing
  }

  async function flushNow() {
    if (flushTimer) { clearTimeout(flushTimer); flushTimer = null }
    await flushPending()
  }

  function sessionInfo(sessionId) {
    if (!sessionId) return { cwd: '', sessionTitle: '', workspaceTitle: '' }
    try {
      const sessions = ctx.get?.('sessions')
      const session = sessions?.get?.(sessionId)
      const cwd = typeof session?.header?.cwd === 'string' ? session.header.cwd : ''
      let title = ''
      try {
        const titleService = ctx.get?.('sessionTitle')
        const snapshot = titleService?.get?.(session)
        title = typeof snapshot === 'string' ? snapshot : (snapshot?.title || '')
      } catch { /* title unavailable */ }
      const workspace = cwd ? workspaceMap.get(cwd.replace(/[\\/]+$/, '').toLowerCase()) : null
      return { cwd, sessionTitle: title, workspaceTitle: workspace?.title || '' }
    } catch {
      return { cwd: '', sessionTitle: '', workspaceTitle: '' }
    }
  }

  function recordRequest(details) {
    if (!config.recordingEnabled) return
    const { options, usage, finish, error, startedAt, ttftMs } = details
    const sessionId = options?.sessionId ? String(options.sessionId) : ''
    const info = sessionInfo(sessionId)
    const normalized = usage ? normalizeUsage(usage) : unavailableUsage()
    const reasonKind = finish?.kind || ''
    let status = 'ok'
    let errorCode = ''
    if (error) { status = 'failed'; errorCode = error.code || error.name || 'ESTREAM' }
    else if (reasonKind === 'error') { status = 'failed'; errorCode = finish?.failure?.code || 'EUNKNOWN' }
    else if (reasonKind === 'aborted') { status = 'aborted'; errorCode = finish?.failure?.code || 'EABORTED' }
    else if (!finish) { status = 'incomplete'; errorCode = 'ENO_FINISH' }
    const latencyMs = Math.max(0, Date.now() - startedAt)
    const record = {
      schema: 1,
      id: safeId(),
      at: startedAt,
      provider: cleanText(options?.provider, 80),
      model: cleanText(options?.model, 160),
      purpose: cleanText(options?.purpose, 80),
      sessionId: cleanText(sessionId, 200),
      sessionTitle: config.privacy.storeSessionTitle ? cleanText(info.sessionTitle, 200) : '',
      cwd: config.privacy.storeCwd ? cleanText(info.cwd, 500) : '',
      workspaceTitle: cleanText(info.workspaceTitle, 100),
      ...normalized,
      latencyMs,
      ttftMs: typeof ttftMs === 'number' ? Math.max(0, ttftMs) : null,
      status,
      errorCode,
      finishKind: cleanText(reasonKind, 40),
      recordingSource: 'llm/stream',
    }
    records.push(record)
    if (records.length > config.maxRecords) records = records.slice(-config.maxRecords)
    pending.push(record)
    scheduleFlush()
  }

  function captureStream(options, next) {
    let source
    try {
      source = next()
    } catch (error) {
      try { recordRequest({ options, usage: null, finish: null, error, startedAt: Date.now(), ttftMs: null }) } catch { /* never break model calls */ }
      throw error
    }
    return (async function* wrapped() {
      const startedAt = Date.now()
      let ttftMs = null
      let usage = null
      let finish = null
      let error = null
      try {
        for await (const chunk of source) {
          if (ttftMs === null && chunk?.type !== 'usage' && chunk?.type !== 'finish') ttftMs = Date.now() - startedAt
          if (chunk?.type === 'usage') usage = chunk.usage
          else if (chunk?.type === 'finish') finish = chunk.reason
          yield chunk
        }
      } catch (streamError) {
        error = streamError
        throw streamError
      } finally {
        try { recordRequest({ options, usage, finish, error, startedAt, ttftMs }) } catch (recordError) {
          try { ctx.logger?.warn?.('model-hub: record failed', recordError) } catch { /* ignore */ }
        }
      }
    })()
  }

  async function modelsCatalog(refresh = false) {
    const now = Date.now()
    if (!refresh && modelsCache && now - modelsCacheAt < 5 * 60 * 1000) return modelsCache
    const llm = ctx.get?.('llm')
    if (!llm || typeof llm.listProviders !== 'function') return { at: now, providers: [], models: [] }
    let providers = []
    try { providers = llm.listProviders() || [] } catch { providers = [] }
    const configured = readProviderConfigs()
    const catalog = []
    const enriched = records.map((record) => enrichRecord(record, {
      projects: config.projects,
      sessionMaps,
      priceRules: config.prices,
      fx: config.fx,
    }))
    for (const provider of providers) {
      const id = provider?.id || ''
      if (!id) continue
      const configuredInfo = configured[id] || {}
      let models = []
      try {
        models = await Promise.race([
          llm.listModels(id),
          new Promise((resolve) => setTimeout(() => resolve([]), 5000)),
        ])
      } catch {
        models = []
      }
      if (!Array.isArray(models)) models = []
      for (const model of models) {
        const modelId = model?.id || ''
        if (!modelId) continue
        const history = enriched.filter((record) => record.provider === id && record.model === modelId)
        const successes = history.filter((record) => record.status === 'ok').length
        const latencies = history.filter((record) => typeof record.latencyMs === 'number').map((record) => record.latencyMs)
        const last = history.slice().sort((left, right) => right.at - left.at)[0]
        const price = findPriceForDisplay(config.prices, id, modelId, now)
        catalog.push({
          provider: id,
          providerName: provider.name || id,
          model: modelId,
          name: model.name || modelId,
          apiType: configuredInfo.api || (id === 'deepseek-official' ? 'DeepSeek Chat' : '未知'),
          baseURL: configuredInfo.baseURL || '',
          enabled: true,
          contextWindow: model.contextWindow ?? null,
          maxTokens: model.maxTokens ?? null,
          inputModalities: Array.isArray(model.inputModalities) ? [...model.inputModalities] : null,
          supportsVision: Array.isArray(model.inputModalities) ? model.inputModalities.includes('image') : null,
          supportsTools: null,
          price: price ? {
            inputPerM: price.inputPerM ?? null,
            outputPerM: price.outputPerM ?? null,
            cacheReadPerM: price.cacheReadPerM ?? null,
            cacheWritePerM: price.cacheWritePerM ?? null,
            currency: price.currency || 'CNY',
            effectiveFrom: price.effectiveFrom || '',
            note: price.note || '',
          } : null,
          requests: history.length,
          successRate: history.length ? successes / history.length : null,
          avgLatencyMs: latencies.length ? latencies.reduce((sum, value) => sum + value, 0) / latencies.length : null,
          lastStatus: last?.status || null,
          lastAt: last?.at || null,
        })
      }
    }
    modelsCache = { at: now, providers, models: catalog }
    modelsCacheAt = now
    await writeJson(MODELS_CACHE_FILE, modelsCache).catch(() => {})
    return modelsCache
  }

  function findPriceForDisplay(priceRules, provider, model, atMs) {
    // Keep this helper local so the catalog never imports the client bundle.
    const matches = priceRules.filter((rule) => {
      if (rule.provider && rule.provider !== '*' && rule.provider.toLowerCase() !== String(provider).toLowerCase()) return false
      if (rule.model && rule.model !== '*' && rule.model.toLowerCase() !== String(model).toLowerCase()) return false
      if (rule.effectiveFrom) return atMs >= Date.parse(`${rule.effectiveFrom}T00:00:00`)
      return true
    })
    matches.sort((left, right) => {
      const score = (rule) => (rule.provider !== '*' ? 2 : 0) + (rule.model !== '*' ? 1 : 0)
      return score(right) - score(left) || String(right.effectiveFrom || '').localeCompare(String(left.effectiveFrom || ''))
    })
    return matches[0] || null
  }

  function summaryFor(query = {}) {
    const filter = {
      from: query.from || '',
      to: query.to || '',
      project: query.project || '',
      model: query.model || '',
      provider: query.provider || '',
    }
    workspaceMap = loadWorkspaceMap()
    const summary = summarize(records, {
      projects: config.projects,
      sessionMaps,
      priceRules: config.prices,
      fx: config.fx,
      filter,
      fromMs: filter.from ? Date.parse(filter.from) : undefined,
      toMs: filter.to ? Date.parse(`${filter.to}T23:59:59.999`) : undefined,
      recentLimit: 100,
    })
    const current = currentModel()
    const alerts = budgetAlerts(summary, config.budgets, config.projects)
    const recommendation = modelRecommendations(records, {
      projects: config.projects, sessionMaps, priceRules: config.prices, fx: config.fx,
    })
    const optimization = optimizationSuggestions(records)
    return {
      summary,
      alerts,
      current,
      recommendation,
      optimization,
      subscriptionMonthlyCNY: config.subscriptions.reduce((sum, item) => sum + (item.monthlyFeeCNY || 0), 0),
      costConfigured: config.prices.length > 0,
      recordingEnabled: config.recordingEnabled,
      records: records.length,
    }
  }

  function currentModel() {
    try {
      const service = ctx.get?.('agentDefaultModel')
      const current = service?.current?.()
      if (current && typeof current === 'object') {
        return { provider: current.provider || '', model: current.model || '', reasoningEffort: current.reasoningEffort || '' }
      }
    } catch { /* service unavailable */ }
    const last = records.slice().sort((left, right) => right.at - left.at)[0]
    return last ? { provider: last.provider, model: last.model, reasoningEffort: '' } : { provider: '', model: '', reasoningEffort: '' }
  }

  function recentSessions(limit = 30) {
    const map = new Map()
    for (const record of records.slice().reverse()) {
      if (!record.sessionId || map.has(record.sessionId)) continue
      const project = enrichRecord(record, {
        projects: config.projects, sessionMaps, priceRules: config.prices, fx: config.fx,
      })
      map.set(record.sessionId, {
        sessionId: record.sessionId,
        sessionTitle: record.sessionTitle,
        cwd: record.cwd,
        lastAt: record.at,
        requests: records.filter((item) => item.sessionId === record.sessionId).length,
        projectId: project.projectId,
        projectName: project.projectName,
        projectSource: project.projectSource,
      })
      if (map.size >= limit) break
    }
    return [...map.values()]
  }

  async function backupNow() {
    await flushNow()
    await fs.mkdir(BACKUP_DIR, { recursive: true })
    const name = `backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
    const payload = { version: VERSION, at: Date.now(), config, sessionMaps, records }
    await fs.writeFile(join(BACKUP_DIR, name), JSON.stringify(payload), 'utf8')
    return name
  }

  async function listBackups() {
    try {
      const entries = await fs.readdir(BACKUP_DIR)
      return entries.filter((name) => name.endsWith('.json')).sort().reverse().slice(0, 20)
    } catch {
      return []
    }
  }

  async function restoreBackup(name) {
    const safe = String(name ?? '').replace(/[^A-Za-z0-9._-]/g, '')
    const file = join(BACKUP_DIR, safe)
    if (!safe.endsWith('.json')) throw Object.assign(new Error('invalid backup name'), { statusCode: 400 })
    const payload = JSON.parse(await fs.readFile(file, 'utf8'))
    if (!payload || !Array.isArray(payload.records)) throw Object.assign(new Error('invalid backup content'), { statusCode: 400 })
    records = payload.records.filter((record) => record && typeof record.at === 'number').slice(-config.maxRecords)
    if (payload.config) config = normalizeConfig(payload.config)
    if (payload.sessionMaps && typeof payload.sessionMaps === 'object') sessionMaps = payload.sessionMaps
    await writeJson(CONFIG_FILE, config)
    await writeJson(MAPS_FILE, sessionMaps)
    await rewriteUsage()
  }

  // ---------------------------------------------------------------------
  // API
  // ---------------------------------------------------------------------
  const guard = (handler) => async (req, res) => {
    if (!isLoopback(req)) return sendJson(res, 403, { ok: false, error: 'loopback only' })
    await stateFileLoad
    try {
      await handler(req, res)
    } catch (error) {
      sendJson(res, error.statusCode || 500, { ok: false, error: cleanText(error.message, 200) })
    }
  }

  async function routeState(req, res) {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const query = Object.fromEntries(url.searchParams.entries())
    const data = summaryFor(query)
    sendJson(res, 200, {
      ok: true,
      version: VERSION,
      config: {
        ...config,
        sessionMaps,
      },
      ...data,
      recentSessions: recentSessions(),
      backups: await listBackups(),
      storage: { stateDir: STATE_DIR, records: records.length },
    })
  }

  async function routeConfig(req, res) {
    if (req.method === 'GET') return sendJson(res, 200, { ok: true, config: { ...config, sessionMaps } })
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readBody(req)
    config = normalizeConfig(body?.config || body)
    sessionMaps = config.sessionMaps
    await writeJson(CONFIG_FILE, config)
    await writeJson(MAPS_FILE, sessionMaps)
    sendJson(res, 200, { ok: true, config: { ...config, sessionMaps } })
  }

  async function routeMapping(req, res) {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readBody(req)
    const sessionId = cleanText(body.sessionId, 200)
    const projectId = cleanText(body.projectId, 60)
    if (!sessionId) return sendJson(res, 400, { ok: false, error: 'sessionId required' })
    if (projectId && !config.projects.some((project) => project.id === projectId)) return sendJson(res, 400, { ok: false, error: 'unknown project' })
    if (projectId) sessionMaps[sessionId] = projectId
    else delete sessionMaps[sessionId]
    await writeJson(MAPS_FILE, sessionMaps)
    config.sessionMaps = sessionMaps
    await writeJson(CONFIG_FILE, config)
    sendJson(res, 200, { ok: true, sessionId, projectId: projectId || null })
  }

  async function routeRequests(req, res) {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const query = Object.fromEntries(url.searchParams.entries())
    const data = summaryFor(query)
    sendJson(res, 200, { ok: true, recent: data.summary.recent, total: data.summary.totals })
  }

  async function routeModels(req, res) {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const refresh = url.searchParams.get('refresh') === '1'
    const catalog = await modelsCatalog(refresh)
    sendJson(res, 200, { ok: true, ...catalog, priceConfigured: config.prices.length > 0 })
  }

  function filteredRecords(query, context) {
    const from = query.from ? Date.parse(query.from) : null
    const to = query.to ? Date.parse(`${query.to}T23:59:59.999`) : null
    return records
      .filter((record) => {
        if (from !== null && Number.isFinite(from) && record.at < from) return false
        if (to !== null && Number.isFinite(to) && record.at > to) return false
        if (query.model && record.model !== query.model) return false
        if (query.provider && record.provider !== query.provider) return false
        return true
      })
      .map((record) => enrichRecord(record, context))
      .filter((record) => !query.project || record.projectId === query.project)
  }

  async function routeExport(req, res) {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const format = url.searchParams.get('format') || 'json'
    const query = Object.fromEntries(url.searchParams.entries())
    const context = {
      projects: config.projects, sessionMaps, priceRules: config.prices, fx: config.fx,
    }
    const selected = filteredRecords(query, context)
    if (format === 'csv') {
      return sendText(res, 200, toCsv(selected, context), 'text/csv; charset=utf-8')
    }
    sendJson(res, 200, {
      ok: true,
      version: VERSION,
      exportedAt: Date.now(),
      config,
      sessionMaps,
      summary: summaryFor(query).summary,
      records: selected,
    })
  }

  async function routeBackup(req, res) {
    if (req.method === 'GET') return sendJson(res, 200, { ok: true, backups: await listBackups() })
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readBody(req)
    if (body?.action === 'restore') {
      if (body.confirm !== true) return sendJson(res, 400, { ok: false, error: 'confirmation required' })
      await restoreBackup(body.name)
      return sendJson(res, 200, { ok: true, restored: body.name })
    }
    const name = await backupNow()
    sendJson(res, 200, { ok: true, backup: name })
  }

  async function routeClear(req, res) {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readBody(req)
    if (body?.confirm !== true) return sendJson(res, 400, { ok: false, error: 'confirmation required' })
    records = []
    pending = []
    await flushNow()
    await rewriteUsage()
    sendJson(res, 200, { ok: true, cleared: true })
  }

  async function routeHealth(req, res) {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    sendJson(res, 200, {
      ok: true,
      version: VERSION,
      recordingEnabled: config.recordingEnabled,
      records: records.length,
      pending: pending.length,
      loaded,
      captureAttached: Boolean(captureDisposer),
      modelsCacheAt,
    })
  }

  ctx.effect(() => {
    const disposers = [
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/state`, handler: guard(routeState) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/config`, handler: guard(routeConfig) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/mapping`, handler: guard(routeMapping) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/requests`, handler: guard(routeRequests) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/models`, handler: guard(routeModels) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/export`, handler: guard(routeExport) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/backup`, handler: guard(routeBackup) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/clear`, handler: guard(routeClear) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/health`, handler: guard(routeHealth) }),
    ]
    return () => { for (const dispose of disposers) dispose() }
  }, 'model-hub: routes')

  ctx.effect(() => {
    let disposed = false
    let disposeListener = null
    void stateFileLoad.then(() => {
      if (disposed) return
      const listener = (options, next) => captureStream(options, next)
      disposeListener = ctx.on('llm/stream', listener, { global: true })
      captureDisposer = disposeListener
    })
    return () => {
      disposed = true
      if (typeof disposeListener === 'function') disposeListener()
      captureDisposer = null
    }
  }, 'model-hub: usage capture')

  ctx.effect(() => () => flushNow(), 'model-hub: flush on dispose')

  ctx.logger?.info?.('model-hub: ready')
}

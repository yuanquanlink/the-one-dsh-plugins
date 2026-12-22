/**
 * The One · Model Hub — pure core helpers.
 *
 * No Node I/O here: pricing, usage normalization, project inference,
 * aggregation, budgets, recommendations and optimization operate on plain
 * records so they can be tested deterministically. Message content is never a
 * field of a record; only token counts and request metadata are handled.
 */

export const DEFAULT_PROJECTS = Object.freeze([
  { id: 'living-ocean', name: 'Living Ocean', keywords: ['living ocean', '鲸鱼', 'whale', 'ascii'], paths: [] },
  { id: 'network-guardian', name: 'Network Guardian', keywords: ['network guardian', '网络与设备', '网络健康'], paths: [] },
  { id: 'model-hub', name: 'Model Hub', keywords: ['model hub', '模型与成本', '模型管理', '模型中心'], paths: [] },
  { id: 'ds-bot', name: 'DS Bot / QQ', keywords: ['qq', 'ds bot', '机器人'], paths: ['<USER_HOME>\\.dsh\\bot\\workspace'] },
  { id: 'ai-brain', name: 'The One AI Brain', keywords: ['ai brain'], paths: ['D:\\AI_Knowledge\\The One AI Brain\\DSH'] },
  { id: 'dsh', name: 'The One DSH', keywords: [], paths: ['D:\\dsh'] },
])

export const EMPTY_USAGE = Object.freeze({
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  reasoningTokens: 0,
  totalTokens: 0,
})

const num = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0)
const numOrNull = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null)

/** Normalize a provider TokenUsage into our durable buckets. */
export function normalizeUsage(usage) {
  if (!usage || typeof usage !== 'object') return { ...EMPTY_USAGE, usageSource: 'unavailable' }
  const inputTokens = num(usage.inputTokens)
  const outputTokens = num(usage.outputTokens)
  const cacheReadTokens = num(usage.cacheReadTokens)
  const cacheWriteTokens = num(usage.cacheWriteTokens)
  const reasoningTokens = num(usage.reasoningTokens)
  // DSH's inputTokens is the uncached prompt bucket; cache buckets are disjoint.
  const totalTokens = inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    reasoningTokens,
    totalTokens,
    usageSource: 'provider',
    providerTotalTokens: numOrNull(usage.totalTokens),
  }
}

/** TokenUsage without a provider sample is explicitly unavailable, never char-estimated as real. */
export function unavailableUsage() {
  return { ...EMPTY_USAGE, usageSource: 'unavailable' }
}

export function localDateKey(ms) {
  const date = new Date(ms)
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function startOfLocalDay(ms, offsetDays = 0) {
  const date = new Date(ms)
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() + offsetDays)
  return date.getTime()
}

export function startOfLocalWeek(ms) {
  const start = startOfLocalDay(ms)
  const date = new Date(start)
  const day = date.getDay()
  const delta = day === 0 ? -6 : 1 - day
  date.setDate(date.getDate() + delta)
  return date.getTime()
}

export function startOfLocalMonth(ms) {
  const date = new Date(ms)
  date.setDate(1)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

const normalizePath = (value) => String(value ?? '').replace(/[\\/]+$/, '').toLowerCase()

function ruleSpecificity(rule) {
  const providerExact = rule.provider && rule.provider !== '*'
  const modelExact = rule.model && rule.model !== '*'
  if (providerExact && modelExact) return 3
  if (providerExact) return 2
  if (modelExact) return 1
  return 0
}

function ruleApplies(rule, provider, model, atMs) {
  if (rule.provider && rule.provider !== '*' && String(rule.provider).toLowerCase() !== String(provider ?? '').toLowerCase()) return false
  if (rule.model && rule.model !== '*' && String(rule.model).toLowerCase() !== String(model ?? '').toLowerCase()) return false
  if (rule.effectiveFrom) {
    const start = Date.parse(`${rule.effectiveFrom}T00:00:00`)
    if (Number.isFinite(start) && atMs < start) return false
  }
  return true
}

/** Pick the most specific price rule in effect for one request. */
export function findPriceRule(priceRules, provider, model, atMs) {
  const candidates = (Array.isArray(priceRules) ? priceRules : []).filter((rule) => rule && ruleApplies(rule, provider, model, atMs))
  if (candidates.length === 0) return null
  candidates.sort((left, right) => {
    const bySpecificity = ruleSpecificity(right) - ruleSpecificity(left)
    if (bySpecificity !== 0) return bySpecificity
    return String(right.effectiveFrom || '').localeCompare(String(left.effectiveFrom || ''))
  })
  return candidates[0]
}

/**
 * Compute an estimated CNY cost from provider usage and a configured rule.
 * Returns `costCNY: null` and a reason when rates/FX are not configured; never
 * invents a zero price.
 */
export function computeCost(usage, priceRule, fx) {
  if (!priceRule) return { costCNY: null, source: 'unconfigured', reason: '未配置该模型费率' }
  if (priceRule.billing === 'subscription') {
    return { costCNY: null, source: 'subscription', reason: '订阅制模型，不按 Token 虚构扣费', subscription: true }
  }
  const inputRate = numOrNull(priceRule.inputPerM)
  const outputRate = numOrNull(priceRule.outputPerM)
  const cacheReadRate = numOrNull(priceRule.cacheReadPerM)
  const cacheWriteRate = numOrNull(priceRule.cacheWritePerM)
  if (inputRate === null || outputRate === null) return { costCNY: null, source: 'unconfigured', reason: '输入/输出费率不完整' }
  const cacheReadTokens = num(usage?.cacheReadTokens)
  const cacheWriteTokens = num(usage?.cacheWriteTokens)
  if (cacheReadTokens > 0 && cacheReadRate === null) return { costCNY: null, source: 'unconfigured', reason: '有缓存读取 Token，但未配置缓存读取费率' }
  if (cacheWriteTokens > 0 && cacheWriteRate === null) return { costCNY: null, source: 'unconfigured', reason: '有缓存写入 Token，但未配置缓存写入费率' }
  const inputTokens = num(usage?.inputTokens)
  const outputTokens = num(usage?.outputTokens)
  const amount = (inputTokens * inputRate
    + outputTokens * outputRate
    + cacheReadTokens * (cacheReadRate ?? 0)
    + cacheWriteTokens * (cacheWriteRate ?? 0)) / 1_000_000
  const currency = priceRule.currency === 'USD' ? 'USD' : 'CNY'
  if (currency === 'CNY') {
    return { costCNY: amount, source: 'estimated-configured', currency: 'CNY', rule: priceRule }
  }
  const rate = numOrNull(fx?.usdToCny)
  if (rate === null || rate <= 0) return { costCNY: null, source: 'unconfigured', reason: 'USD 费率需要配置美元兑人民币汇率' }
  return {
    costCNY: amount * rate,
    source: 'estimated-configured',
    currency: 'USD',
    amountUSD: amount,
    fxRate: rate,
    fxSource: fx?.source || 'manual',
    fxUpdatedAt: fx?.updatedAt || '',
    rule: priceRule,
  }
}

function findProjectByPath(projects, cwd) {
  const target = normalizePath(cwd)
  if (!target) return null
  let best = null
  let bestLength = -1
  for (const project of projects) {
    for (const path of project.paths || []) {
      const prefix = normalizePath(path)
      if (!prefix) continue
      if (target === prefix || target.startsWith(`${prefix}\\`) || target.startsWith(`${prefix}/`)) {
        if (prefix.length > bestLength) {
          best = project
          bestLength = prefix.length
        }
      }
    }
  }
  return best
}

/**
 * Resolve a project without guessing silently. Manual map wins; keyword and
 * path matches are labeled as inferred so the UI can ask for confirmation.
 */
export function resolveProject(record, projects, sessionMaps, workspaceTitle) {
  const manualId = sessionMaps?.[record?.sessionId]
  if (manualId) {
    const manual = projects.find((project) => project.id === manualId)
    if (manual) return { projectId: manual.id, projectName: manual.name, projectSource: 'manual' }
  }
  const title = String(record?.sessionTitle || '').toLowerCase()
  if (title) {
    for (const project of projects) {
      for (const keyword of project.keywords || []) {
        if (keyword && title.includes(String(keyword).toLowerCase())) {
          return { projectId: project.id, projectName: project.name, projectSource: 'inferred-keyword' }
        }
      }
    }
  }
  const byPath = findProjectByPath(projects, record?.cwd)
  if (byPath) return { projectId: byPath.id, projectName: byPath.name, projectSource: 'inferred-path' }
  if (workspaceTitle) {
    const byWorkspace = projects.find((project) => String(project.name).toLowerCase() === String(workspaceTitle).toLowerCase())
    if (byWorkspace) return { projectId: byWorkspace.id, projectName: byWorkspace.name, projectSource: 'inferred-workspace' }
  }
  return { projectId: 'unassigned', projectName: '未归类', projectSource: 'unknown' }
}

function filterRecords(records, filter = {}) {
  const from = filter.from ? Date.parse(filter.from) : null
  const to = filter.to ? Date.parse(`${filter.to}T23:59:59.999`) : null
  return records.filter((record) => {
    if (from !== null && Number.isFinite(from) && record.at < from) return false
    if (to !== null && Number.isFinite(to) && record.at > to) return false
    if (filter.model && record.model !== filter.model) return false
    if (filter.provider && record.provider !== filter.provider) return false
    return true
  })
}

export function enrichRecord(record, context) {
  const project = resolveProject(record, context.projects, context.sessionMaps, context.workspaceTitle)
  const priceRule = findPriceRule(context.priceRules, record.provider, record.model, record.at)
  const cost = computeCost(record, priceRule, context.fx)
  return {
    ...record,
    ...project,
    costCNY: cost.costCNY,
    costSource: cost.source,
    costReason: cost.reason || '',
    costCurrency: cost.currency || 'CNY',
    costUSD: cost.amountUSD ?? null,
    fxRate: cost.fxRate ?? null,
    priceRule: cost.rule ? {
      inputPerM: cost.rule.inputPerM,
      outputPerM: cost.rule.outputPerM,
      cacheReadPerM: cost.rule.cacheReadPerM,
      cacheWritePerM: cost.rule.cacheWritePerM,
      currency: cost.rule.currency || 'CNY',
      effectiveFrom: cost.rule.effectiveFrom || '',
      note: cost.rule.note || '',
    } : null,
  }
}

function emptyTotals() {
  return {
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    costCNY: null,
    costUnknownRequests: 0,
    success: 0,
    failed: 0,
    aborted: 0,
    unknownUsage: 0,
    latencyTotal: 0,
    latencySamples: 0,
  }
}

function addToTotals(totals, record) {
  totals.requests += 1
  totals.inputTokens += num(record.inputTokens)
  totals.outputTokens += num(record.outputTokens)
  totals.cacheReadTokens += num(record.cacheReadTokens)
  totals.cacheWriteTokens += num(record.cacheWriteTokens)
  totals.reasoningTokens += num(record.reasoningTokens)
  totals.totalTokens += num(record.totalTokens)
  if (record.usageSource !== 'provider') totals.unknownUsage += 1
  if (record.status === 'ok') totals.success += 1
  else if (record.status === 'aborted') totals.aborted += 1
  else totals.failed += 1
  if (typeof record.latencyMs === 'number') {
    totals.latencyTotal += record.latencyMs
    totals.latencySamples += 1
  }
  if (record.costCNY !== null) totals.costCNY = (totals.costCNY ?? 0) + record.costCNY
  else totals.costUnknownRequests += 1
}

function finalizeTotals(totals) {
  return {
    ...totals,
    avgLatencyMs: totals.latencySamples ? totals.latencyTotal / totals.latencySamples : null,
    successRate: totals.requests ? totals.success / totals.requests : null,
    costCNY: totals.costCNY === null ? null : Math.round(totals.costCNY * 10000) / 10000,
    costPartial: totals.costCNY !== null && totals.costUnknownRequests > 0,
  }
}

function groupBy(enriched, keyFn, emptyExtra = {}) {
  const groups = new Map()
  for (const record of enriched) {
    const key = keyFn(record)
    if (!groups.has(key)) groups.set(key, { key, totals: emptyTotals(), ...emptyExtra })
    addToTotals(groups.get(key).totals, record)
  }
  return [...groups.values()]
}

function dailySeries(enriched, fromMs, toMs) {
  const byDate = new Map()
  const start = startOfLocalDay(fromMs)
  const end = startOfLocalDay(toMs)
  for (let cursor = start; cursor <= end; cursor = startOfLocalDay(cursor, 1)) {
    byDate.set(localDateKey(cursor), { date: localDateKey(cursor), requests: 0, totalTokens: 0, costCNY: 0, costUnknown: 0 })
  }
  for (const record of enriched) {
    const key = localDateKey(record.at)
    if (!byDate.has(key)) byDate.set(key, { date: key, requests: 0, totalTokens: 0, costCNY: 0, costUnknown: 0 })
    const row = byDate.get(key)
    row.requests += 1
    row.totalTokens += num(record.totalTokens)
    if (record.costCNY !== null) row.costCNY += record.costCNY
    else row.costUnknown += 1
  }
  return [...byDate.values()].sort((left, right) => left.date.localeCompare(right.date)).map((row) => ({
    ...row,
    costCNY: row.costUnknown > 0 && row.costCNY === 0 ? null : Math.round(row.costCNY * 10000) / 10000,
  }))
}

export function summarize(records, options) {
  const context = {
    projects: options.projects,
    sessionMaps: options.sessionMaps,
    priceRules: options.priceRules,
    fx: options.fx,
    workspaceTitle: options.workspaceTitle,
  }
  const enriched = records.map((record) => enrichRecord(record, context))
  const filtered = filterRecords(enriched, options.filter)
    .filter((record) => !options.filter?.project || record.projectId === options.filter.project)
  const now = options.now ?? Date.now()
  const totals = emptyTotals()
  filtered.forEach((record) => addToTotals(totals, record))
  const todayStart = startOfLocalDay(now)
  const weekStart = startOfLocalWeek(now)
  const monthStart = startOfLocalMonth(now)
  const today = emptyTotals()
  const week = emptyTotals()
  const month = emptyTotals()
  for (const record of enriched) {
    if (record.at >= todayStart) addToTotals(today, record)
    if (record.at >= weekStart) addToTotals(week, record)
    if (record.at >= monthStart) addToTotals(month, record)
  }
  const fromMs = options.fromMs ?? (filtered.length ? Math.min(...filtered.map((record) => record.at)) : todayStart)
  const toMs = options.toMs ?? now
  const byModel = groupBy(filtered, (record) => `${record.provider}/${record.model}`).map((group) => {
    const first = filtered.find((record) => `${record.provider}/${record.model}` === group.key)
    return {
      key: group.key,
      provider: first?.provider || '',
      model: first?.model || '',
      ...finalizeTotals(group.totals),
    }
  }).sort((left, right) => right.totalTokens - left.totalTokens)
  const byProvider = groupBy(filtered, (record) => record.provider).map((group) => ({
    key: group.key, provider: group.key, ...finalizeTotals(group.totals),
  })).sort((left, right) => right.totalTokens - left.totalTokens)
  const byProject = groupBy(filtered, (record) => record.projectId).map((group) => {
    const first = filtered.find((record) => record.projectId === group.key)
    return {
      key: group.key,
      projectId: group.key,
      projectName: first?.projectName || '未归类',
      projectSource: first?.projectSource || 'unknown',
      ...finalizeTotals(group.totals),
    }
  }).sort((left, right) => right.totalTokens - left.totalTokens)
  const recent = filtered
    .slice()
    .sort((left, right) => right.at - left.at)
    .slice(0, options.recentLimit ?? 100)
    .map((record) => ({ ...record }))
  return {
    generatedAt: now,
    filter: options.filter || {},
    totals: finalizeTotals(totals),
    today: finalizeTotals(today),
    week: finalizeTotals(week),
    month: finalizeTotals(month),
    byModel,
    byProvider,
    byProject,
    daily: dailySeries(filtered, fromMs, toMs),
    recent,
    costConfigured: (options.priceRules || []).length > 0,
    usageUnknownRequests: filtered.filter((record) => record.usageSource !== 'provider').length,
  }
}

export function budgetAlerts(summary, budgets, projects, now = Date.now()) {
  const alerts = []
  const daily = numOrNull(budgets?.dailyCNY)
  const monthly = numOrNull(budgets?.monthlyCNY)
  const check = (label, used, budget, scope) => {
    if (budget === null || budget <= 0) return
    const ratio = used / budget
    if (ratio >= 1) alerts.push({ level: 'over', scope, label, used, budget, percent: ratio * 100, message: `${label} 已超出预算（${(ratio * 100).toFixed(1)}%）` })
    else if (ratio >= 0.8) alerts.push({ level: 'near', scope, label, used, budget, percent: ratio * 100, message: `${label} 已使用 ${(ratio * 100).toFixed(1)}% 预算` })
  }
  if (summary.today.costCNY !== null) check('今日费用', summary.today.costCNY, daily, 'daily')
  if (summary.month.costCNY !== null) check('本月费用', summary.month.costCNY, monthly, 'monthly')
  for (const project of projects) {
    const budget = numOrNull(budgets?.projects?.[project.id])
    if (budget === null || budget <= 0) continue
    const row = summary.byProject.find((item) => item.projectId === project.id)
    if (row && row.costCNY !== null) check(`项目「${project.name}」`, row.costCNY, budget, `project:${project.id}`)
  }
  return alerts
}

export function modelRecommendations(records, context, options = {}) {
  const minSamples = options.minSamples ?? 5
  const enriched = records.map((record) => enrichRecord(record, context))
  const groups = new Map()
  for (const record of enriched) {
    const key = `${record.provider}/${record.model}`
    if (!groups.has(key)) groups.set(key, { key, provider: record.provider, model: record.model, records: [] })
    groups.get(key).records.push(record)
  }
  const stats = [...groups.values()].map((group) => {
    const success = group.records.filter((record) => record.status === 'ok').length
    const knownCosts = group.records.filter((record) => record.costCNY !== null)
    const costPerRequest = knownCosts.length ? knownCosts.reduce((sum, record) => sum + record.costCNY, 0) / knownCosts.length : null
    const latencies = group.records.filter((record) => typeof record.latencyMs === 'number').map((record) => record.latencyMs)
    return {
      provider: group.provider,
      model: group.model,
      requests: group.records.length,
      successRate: group.records.length ? success / group.records.length : null,
      avgLatencyMs: latencies.length ? latencies.reduce((sum, value) => sum + value, 0) / latencies.length : null,
      avgCostCNY: costPerRequest,
      totalTokens: group.records.reduce((sum, record) => sum + num(record.totalTokens), 0),
      enoughSamples: group.records.length >= minSamples,
    }
  })
  const candidates = stats.filter((item) => item.enoughSamples && item.avgCostCNY !== null && item.successRate !== null)
  const recommendations = []
  if (candidates.length) {
    const cheapest = candidates.slice().sort((a, b) => a.avgCostCNY - b.avgCostCNY)[0]
    recommendations.push({
      kind: 'cost',
      title: '低成本候选',
      model: `${cheapest.provider}/${cheapest.model}`,
      evidence: `样本 ${cheapest.requests} 次，成功率 ${(cheapest.successRate * 100).toFixed(1)}%，平均单次估算 ¥${cheapest.avgCostCNY.toFixed(4)}`,
      note: '仅基于成本、成功率与延迟；未评估任务完成质量，V1.0 不会自动切换模型。',
    })
    const worst = candidates.slice().sort((a, b) => b.avgCostCNY - a.avgCostCNY)[0]
    if (worst && worst.avgCostCNY > cheapest.avgCostCNY * 2) {
      recommendations.push({
        kind: 'review',
        title: '可复核的高成本模型',
        model: `${worst.provider}/${worst.model}`,
        evidence: `平均单次估算 ¥${worst.avgCostCNY.toFixed(4)}，是低成本候选的 ${(worst.avgCostCNY / cheapest.avgCostCNY).toFixed(1)} 倍`,
        note: '高成本模型可能适用于复杂任务；不要仅凭价格判断质量。',
      })
    }
  }
  return {
    stats: stats.sort((left, right) => right.requests - left.requests),
    recommendations,
    insufficientData: candidates.length === 0,
    note: '推荐依据不足时不生成建议；模型质量需要用户反馈或对照测试，不能用价格代替。',
  }
}

export function optimizationSuggestions(records) {
  const suggestions = []
  const recent = records.filter((record) => record.usageSource === 'provider')
  const total = recent.length
  if (total === 0) return { suggestions, note: '暂无可分析的请求数据。' }
  const failed = recent.filter((record) => record.status !== 'ok').length
  if (failed / total >= 0.1) {
    suggestions.push({
      kind: 'retry-failures',
      title: '失败/重试请求偏高',
      evidence: `${failed}/${total} 次请求未成功（${(failed / total * 100).toFixed(1)}%）。`,
      action: '检查失败原因（限流、认证、上下文超限）；失败重试本身会消耗 Token。',
    })
  }
  const cacheRecords = recent.filter((record) => (record.cacheReadTokens || 0) > 0 || (record.cacheWriteTokens || 0) > 0)
  const cacheRead = recent.reduce((sum, record) => sum + num(record.cacheReadTokens), 0)
  const prompt = recent.reduce((sum, record) => sum + num(record.inputTokens) + num(record.cacheReadTokens) + num(record.cacheWriteTokens), 0)
  if (prompt > 0 && cacheRead / prompt < 0.2 && total >= 5) {
    suggestions.push({
      kind: 'cache-miss',
      title: '缓存读取占比偏低',
      evidence: `缓存读取 ${cacheRead.toLocaleString()} / 提示 Token ${prompt.toLocaleString()}（${(cacheRead / prompt * 100).toFixed(1)}%）。`,
      action: '同一会话中复用稳定前缀、减少无谓改写，可能提高供应商缓存命中；效果需对照测试。',
    })
  }
  const avgInput = recent.reduce((sum, record) => sum + num(record.inputTokens) + num(record.cacheReadTokens), 0) / total
  if (avgInput > 12000) {
    suggestions.push({
      kind: 'long-context',
      title: '平均提示上下文较长',
      evidence: `平均每次约 ${Math.round(avgInput).toLocaleString()} 个提示 Token。`,
      action: '对长会话按需压缩/归档；不要未经确认自动删除上下文。',
    })
  }
  const bySession = new Map()
  for (const record of recent) {
    if (!record.sessionId) continue
    if (!bySession.has(record.sessionId)) bySession.set(record.sessionId, [])
    bySession.get(record.sessionId).push(record)
  }
  for (const [sessionId, list] of bySession) {
    if (list.length < 4) continue
    const first = list[0]
    const last = list[list.length - 1]
    const firstPrompt = num(first.inputTokens) + num(first.cacheReadTokens)
    const lastPrompt = num(last.inputTokens) + num(last.cacheReadTokens)
    if (firstPrompt > 0 && lastPrompt > firstPrompt * 2 && lastPrompt > 8000) {
      suggestions.push({
        kind: 'context-growth',
        title: '会话上下文增长明显',
        evidence: `会话 ${sessionId.slice(0, 18)}… 提示从 ${firstPrompt.toLocaleString()} 增至 ${lastPrompt.toLocaleString()} Token。`,
        action: '考虑新开任务会话或使用上下文压缩；本插件不会自动修改对话。',
      })
      break
    }
  }
  return {
    suggestions,
    note: '仅基于请求元数据与 Token 计数，未读取聊天正文；未做对照测试，不宣称具体节省比例。',
  }
}

export function toCsv(records, context) {
  const header = [
    'time', 'provider', 'model', 'purpose', 'sessionId', 'sessionTitle', 'cwd', 'project', 'projectSource',
    'inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens', 'totalTokens',
    'usageSource', 'latencyMs', 'ttftMs', 'status', 'errorCode', 'costCNY', 'costSource',
  ]
  const escape = (value) => {
    const text = value === null || value === undefined ? '' : String(value)
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  const lines = [header.join(',')]
  for (const record of records) {
    const enriched = enrichRecord(record, context)
    lines.push([
      new Date(record.at).toISOString(), record.provider, record.model, record.purpose, record.sessionId,
      record.sessionTitle, record.cwd, enriched.projectName, enriched.projectSource,
      record.inputTokens, record.outputTokens, record.cacheReadTokens, record.cacheWriteTokens,
      record.reasoningTokens, record.totalTokens, record.usageSource, record.latencyMs, record.ttftMs,
      record.status, record.errorCode, enriched.costCNY ?? '', enriched.costSource,
    ].map(escape).join(','))
  }
  return `${lines.join('\n')}\n`
}

export function defaultConfig() {
  return {
    version: 1,
    currency: 'CNY',
    fx: { usdToCny: null, source: 'manual', updatedAt: '' },
    prices: [],
    budgets: { dailyCNY: null, monthlyCNY: null, projects: {} },
    projects: DEFAULT_PROJECTS.map((project) => ({ ...project, paths: [...project.paths], keywords: [...project.keywords] })),
    sessionMaps: {},
    retentionDays: 180,
    maxRecords: 20000,
    privacy: { storeSessionTitle: true, storeCwd: true },
    subscriptions: [],
  }
}

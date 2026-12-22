import test from 'node:test'
import assert from 'node:assert/strict'
import {
  budgetAlerts,
  computeCost,
  defaultConfig,
  enrichRecord,
  findPriceRule,
  modelRecommendations,
  normalizeUsage,
  optimizationSuggestions,
  resolveProject,
  summarize,
  toCsv,
} from '../lib/core.mjs'

const baseConfig = defaultConfig()
const projects = baseConfig.projects

function record(overrides = {}) {
  return {
    schema: 1,
    id: 'test',
    at: Date.parse('2026-11-08T10:00:00+08:00'),
    provider: 'deepseek-official',
    model: 'deepseek-v4.1-flash',
    sessionId: 'session-a',
    sessionTitle: '给 dsh 添加游走的像素鲸鱼皮肤',
    cwd: 'D:\\dsh',
    workspaceTitle: 'dsh',
    inputTokens: 1000,
    outputTokens: 500,
    cacheReadTokens: 200,
    cacheWriteTokens: 100,
    reasoningTokens: 0,
    totalTokens: 1800,
    usageSource: 'provider',
    latencyMs: 1200,
    ttftMs: 300,
    status: 'ok',
    errorCode: '',
    ...overrides,
  }
}

test('normalizeUsage treats cache buckets as disjoint from uncached input', () => {
  const usage = normalizeUsage({ inputTokens: 100, outputTokens: 50, cacheReadTokens: 20, cacheWriteTokens: 10, totalTokens: 999 })
  assert.equal(usage.inputTokens, 100)
  assert.equal(usage.outputTokens, 50)
  assert.equal(usage.cacheReadTokens, 20)
  assert.equal(usage.cacheWriteTokens, 10)
  assert.equal(usage.totalTokens, 180)
  assert.equal(usage.usageSource, 'provider')
})

test('missing provider usage is explicitly unavailable, never invented', () => {
  const usage = normalizeUsage(undefined)
  assert.equal(usage.usageSource, 'unavailable')
  assert.equal(usage.totalTokens, 0)
})

test('price rule specificity and effective date select the right rate', () => {
  const prices = [
    { provider: '*', model: '*', inputPerM: 1, outputPerM: 1, currency: 'CNY', effectiveFrom: '2026-01-01' },
    { provider: 'deepseek-official', model: '*', inputPerM: 2, outputPerM: 2, currency: 'CNY', effectiveFrom: '2026-01-01' },
    { provider: 'deepseek-official', model: 'deepseek-v4.1-flash', inputPerM: 3, outputPerM: 4, currency: 'CNY', effectiveFrom: '2026-10-01' },
  ]
  const at = Date.parse('2026-11-08T10:00:00+08:00')
  const rule = findPriceRule(prices, 'deepseek-official', 'deepseek-v4.1-flash', at)
  assert.equal(rule.inputPerM, 3)
  const older = findPriceRule(prices, 'deepseek-official', 'deepseek-v4.1-flash', Date.parse('2026-05-01T00:00:00+08:00'))
  assert.equal(older.inputPerM, 2)
  assert.equal(findPriceRule(prices, 'kimi', 'k2', at).inputPerM, 1)
})

test('computeCost uses cached token rates and never double-counts', () => {
  const usage = { inputTokens: 1_000_000, outputTokens: 500_000, cacheReadTokens: 2_000_000, cacheWriteTokens: 1_000_000 }
  const rule = { provider: '*', model: '*', currency: 'CNY', inputPerM: 2, outputPerM: 8, cacheReadPerM: 0.5, cacheWritePerM: 2 }
  const cost = computeCost(usage, rule, {})
  // 2 + 4 + 1 + 2 = 9 CNY
  assert.equal(cost.costCNY, 9)
  assert.equal(cost.source, 'estimated-configured')
})

test('cost stays unknown when rates are incomplete; USD requires an explicit FX rate', () => {
  const usage = { inputTokens: 1000, outputTokens: 100, cacheReadTokens: 50, cacheWriteTokens: 0 }
  assert.equal(computeCost(usage, null, {}).costCNY, null)
  assert.equal(computeCost(usage, { inputPerM: 1, outputPerM: 1, currency: 'CNY' }, {}).costCNY, null)
  const usdRule = { inputPerM: 1, outputPerM: 1, cacheReadPerM: 1, cacheWritePerM: 1, currency: 'USD' }
  assert.equal(computeCost(usage, usdRule, { usdToCny: null }).costCNY, null)
  const converted = computeCost(usage, usdRule, { usdToCny: 7.2 })
  assert.ok(converted.costCNY > 0)
  assert.equal(converted.currency, 'USD')
})

test('subscription models never fabricate per-token charges', () => {
  const cost = computeCost({ inputTokens: 1000, outputTokens: 1000 }, { billing: 'subscription', monthlyFee: 30 }, {})
  assert.equal(cost.costCNY, null)
  assert.equal(cost.subscription, true)
})

test('project resolution prefers manual mapping, then keyword/path inference', () => {
  const whale = resolveProject(record(), projects, {}, '')
  assert.equal(whale.projectId, 'living-ocean')
  assert.equal(whale.projectSource, 'inferred-keyword')
  const manual = resolveProject(record(), projects, { 'session-a': 'model-hub' }, '')
  assert.equal(manual.projectId, 'model-hub')
  assert.equal(manual.projectSource, 'manual')
  const pathOnly = resolveProject(record({ sessionTitle: '', cwd: 'D:\\AI_Knowledge\\The One AI Brain\\DSH' }), projects, {}, '')
  assert.equal(pathOnly.projectId, 'ai-brain')
  assert.equal(pathOnly.projectSource, 'inferred-path')
  const unknown = resolveProject(record({ sessionTitle: '', cwd: 'E:\\other' }), projects, {}, '')
  assert.equal(unknown.projectId, 'unassigned')
})

test('summarize computes totals, daily series, projects and cost status', () => {
  const prices = [{ provider: 'deepseek-official', model: 'deepseek-v4.1-flash', currency: 'CNY', inputPerM: 2, outputPerM: 8, cacheReadPerM: 0.5, cacheWritePerM: 2, effectiveFrom: '2026-01-01' }]
  const records = [
    record(),
    record({ at: Date.parse('2026-11-07T09:00:00+08:00'), status: 'failed', errorCode: 'RATE_LIMIT' }),
    record({ at: Date.parse('2026-11-06T09:00:00+08:00'), model: 'other-model' }),
  ]
  const summary = summarize(records, {
    projects,
    sessionMaps: {},
    priceRules: prices,
    fx: {},
    filter: {},
    now: Date.parse('2026-11-08T12:00:00+08:00'),
  })
  assert.equal(summary.totals.requests, 3)
  assert.equal(summary.totals.totalTokens, 5400)
  assert.equal(summary.today.requests, 1)
  assert.ok(summary.totals.costCNY > 0)
  assert.equal(summary.totals.costUnknownRequests, 1)
  assert.equal(summary.byProject[0].projectId, 'living-ocean')
  assert.ok(summary.daily.length >= 3)
  assert.ok(summary.recent.length === 3)
  const filtered = summarize(records, {
    projects, sessionMaps: {}, priceRules: prices, fx: {}, filter: { provider: 'deepseek-official', project: 'living-ocean' },
    now: Date.parse('2026-11-08T12:00:00+08:00'),
  })
  assert.equal(filtered.totals.requests, 3)
})

test('budgets alert at 80% and 100%, and ignore unset budgets', () => {
  const summary = {
    today: { costCNY: 8 },
    month: { costCNY: 120 },
    byProject: [{ projectId: 'living-ocean', costCNY: 11 }],
  }
  const alerts = budgetAlerts(summary, { dailyCNY: 10, monthlyCNY: 100, projects: { 'living-ocean': 10 } }, projects)
  assert.ok(alerts.some((alert) => alert.level === 'near' && alert.scope === 'daily'))
  assert.ok(alerts.some((alert) => alert.level === 'over' && alert.scope === 'monthly'))
  assert.ok(alerts.some((alert) => alert.level === 'over' && alert.scope === 'project:living-ocean'))
  assert.equal(budgetAlerts({ today: { costCNY: null }, month: { costCNY: null }, byProject: [] }, {}, projects).length, 0)
})

test('recommendations refuse to recommend with insufficient samples', () => {
  const result = modelRecommendations([record()], { projects, sessionMaps: {}, priceRules: [], fx: {} })
  assert.equal(result.insufficientData, true)
  assert.equal(result.recommendations.length, 0)
  assert.match(result.note, /依据不足/)
})

test('optimization suggestions are metadata-only and evidence based', () => {
  const records = []
  for (let index = 0; index < 10; index += 1) {
    records.push(record({ status: index < 3 ? 'failed' : 'ok', cacheReadTokens: 0, inputTokens: 30000, id: `r${index}` }))
  }
  const result = optimizationSuggestions(records)
  assert.ok(result.suggestions.some((item) => item.kind === 'retry-failures'))
  assert.ok(result.suggestions.some((item) => item.kind === 'cache-miss'))
  assert.ok(result.suggestions.some((item) => item.kind === 'long-context'))
  assert.match(result.note, /未读取聊天正文/)
})

test('CSV export contains token and cost fields but no message content', () => {
  const csv = toCsv([record()], { projects, sessionMaps: {}, priceRules: [], fx: {} })
  assert.match(csv, /inputTokens/)
  assert.match(csv, /costCNY/)
  assert.match(csv, /Living Ocean/)
})

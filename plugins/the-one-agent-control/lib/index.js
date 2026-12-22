/**
 * The One · Agent Control V1.0.0 — DSH host plugin.
 *
 * A safe, local-first control plane: QQ/OneBot ingress, identity pairing,
 * permission levels, persistent task manager, read-only integrations with the
 * existing Network Guardian / Model Hub / Memory Core APIs, and a constrained
 * local executor. It does not run shell commands and does not modify other
 * plugins.
 */

import { promises as fs } from 'node:fs'
import https from 'node:https'
import http from 'node:http'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { hostname, platform, release, arch } from 'node:os'
import { join, dirname, resolve, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  VERSION,
  canRunLevel,
  classifyIntent,
  defaultConfig,
  emptyState,
  formatTaskLine,
  identityKey,
  makeId,
  maskUserId,
  normalizeConfig,
  normalizeDevice,
  normalizeIdentity,
  normalizeState,
  normalizeTask,
  cleanText,
  resolveAllowedRoot,
  safeRelativePath,
  summarizeTask,
} from './core.mjs'
import {
  AGENT_REGISTRY,
  PROTOCOL_VERSION,
  classifyAgentFailure,
  getAgent,
  normalizeWorker,
  planProvisioning,
  selectWorker,
  samePath,
  workerIsOnline,
  workerCanRun,
  workerTaskPrompt,
} from './worker-core.mjs'
import { createQqCloudAdapter, createFileAssociationStore } from './qq-cloud-adapter.mjs'
import { createCloudBridge, SCOPED_BRIDGE_PATHS } from './cloud-bridge.mjs'
import { createBridgeTokenFileAuthProvider, createBridgeHttpClient } from './qq-cloud-auth.mjs'

export const name = 'agent-control'
export const inject = ['webServer']

const API_BASE = '/the-one-agent-control'
const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const STATE_DIR = join(process.env.USERPROFILE || process.env.HOME || '.', '.dsh', 'the-one-agent-control')
const STATE_FILE = join(STATE_DIR, 'state.json')
const CONFIG_FILE = join(STATE_DIR, 'config.json')
const BACKUP_DIR = join(STATE_DIR, 'backups')
const MAX_BODY = 512 * 1024

const clean = (value, max = 300) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max)
const now = () => Date.now()
const hashText = (value) => createHash('sha256').update(String(value)).digest('hex')
const isLoopback = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req?.socket?.remoteAddress || '')

function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body) })
  res.end(body)
}
function readBody(req) {
  return new Promise((resolveBody, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) { reject(Object.assign(new Error('body too large'), { statusCode: 413 })); req.destroy(); return }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!chunks.length) return resolveBody({})
      try { resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8'))) } catch { reject(Object.assign(new Error('invalid json'), { statusCode: 400 })) }
    })
    req.on('error', reject)
  })
}
async function readJson(file, fallback = null) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')) } catch { return fallback }
}
async function writeJsonAtomic(file, value) {
  await fs.mkdir(dirname(file), { recursive: true })
  const temporary = `${file}.tmp`
  await fs.writeFile(temporary, JSON.stringify(value, null, 2), { encoding: 'utf8', flush: true })
  await fs.rename(temporary, file)
}
function timeoutSignal(signal, ms) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })), ms)
  timer.unref?.()
  if (signal) signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true })
  return { signal: controller.signal, done: () => clearTimeout(timer), controller }
}
function taskError(message) {
  return Object.assign(new Error(message), { code: 'TASK_FAILED' })
}

export function apply(ctx, pluginConfig = {}) {
  const qqCloudInjection = pluginConfig.qqCloudInjection && typeof pluginConfig.qqCloudInjection === 'object'
    ? pluginConfig.qqCloudInjection
    : null
  let config = normalizeConfig({ ...defaultConfig(), ...pluginConfig })
  let state = emptyState()
  let loaded = false
  let localDevice = null
  let origin = ''
  let running = false
  let pumpQueued = false
  let saveChain = Promise.resolve()
  const controllers = new Map()
  const cancelled = new Set()
  let qqStatusCache = { at: 0, value: null }
  let workerGatewayServer = null
  let qqSocket = null
  let qqReconnectTimer = null
  let qqReconnectAttempt = 0
  let qqConnected = false
  let qqSocketDetail = '尚未连接'
  let wsEcho = 0
  const wsPending = new Map()
  let heartbeatTimer = null
  let qqCloudAdapter = null
  let qqCloudPollTimer = null
  let qqCloudPollInFlight = false
  let qqCloudDetail = 'disabled'
  let qqCloudSetups = Promise.resolve()
  let qqCloudRetiring = null
  let qqCloudDisposed = false
  let configWrites = Promise.resolve()
  let emergencyTransition = Promise.resolve()
  let emergencyGeneration = 0

  function persistConfig() {
    const snapshot = { ...config }
    const write = configWrites.then(() => writeJsonAtomic(CONFIG_FILE, snapshot))
    configWrites = write.catch(() => {})
    return write
  }

  const init = (async () => {
    await fs.mkdir(STATE_DIR, { recursive: true })
    await fs.mkdir(BACKUP_DIR, { recursive: true }).catch(() => {})
    const savedConfig = await readJson(CONFIG_FILE, null)
    if (savedConfig) config = normalizeConfig({ ...defaultConfig(), ...pluginConfig, ...savedConfig })
    let raw = await readJson(STATE_FILE, null)
    if (!raw) {
      const files = await listBackups()
      for (const file of files) {
        const backup = await readJson(file, null)
        if (backup && Array.isArray(backup.tasks)) { raw = backup; break }
      }
    }
    state = normalizeState(raw || emptyState())
    state.workers = Array.isArray(state.workers) ? state.workers.map(normalizeWorker).filter(Boolean) : []
    state.installPlans = Array.isArray(state.installPlans) ? state.installPlans.slice(-100) : []
    if (!state.agentHealth || typeof state.agentHealth !== 'object') state.agentHealth = {}
    updateAgentHealthFromWorkers()
    seedAgentHealthFromTasks()
    // Never re-run side effects after a process/plugin restart.
    let interrupted = 0
    for (const task of state.tasks) {
      const isCodexReadOnly = (task.agentId === 'codex' || task.agentId === 'claude') && (task.taskType === 'codex-review' || task.taskType === 'claude-review')
      if (task.status === 'running' || task.status === 'assigned') {
        if (isCodexReadOnly) {
          if (task.leaseUntil > now()) {
            task.logs.push({ at: now(), level: 'warn', text: '控制中心重启；保留 Worker 租约，等待 Worker 重连续约，不立即重派。' })
          } else {
            task.status = 'pending'
            task.workerId = ''
            task.leaseUntil = 0
            task.logs.push({ at: now(), level: 'warn', text: 'Worker/进程重启且租约已过期，只读任务重新排队等待 Worker。' })
          }
        } else {
          task.status = 'failed'
          task.error = 'interrupted-by-restart'
          task.finishedAt = now()
          task.logs.push({ at: now(), level: 'warn', text: '任务在进程/插件重启时中断，未自动重跑。' })
        }
        interrupted += 1
      } else if (task.status === 'pending' && !isCodexReadOnly) {
        task.status = 'failed'
        task.error = 'interrupted-by-restart'
        task.finishedAt = now()
        task.logs.push({ at: now(), level: 'warn', text: '任务在进程/插件重启时中断，未自动重跑。' })
        interrupted += 1
      }
    }
    const deviceId = `local-${hashText(`${hostname()}|${platform()}|${arch()}`).slice(0, 12)}`
    localDevice = normalizeDevice({
      id: deviceId,
      name: config.device.name || hostname(),
      type: 'windows-host',
      os: `${platform()} ${release()} ${arch()}`,
      connection: 'online',
      lastHeartbeatAt: now(),
      authorization: 'owner',
      capabilities: config.device.capabilities,
      recentTasks: state.tasks.filter((task) => task.deviceId === deviceId).slice(-10).map((task) => task.id),
    })
    const existing = state.devices.find((device) => device.id === deviceId)
    if (existing) Object.assign(existing, localDevice)
    else state.devices.push(localDevice)
    origin = ctx.webServer?.getOrigin?.() || 'http://127.0.0.1:64991'
    await ensureAllowedRoots()
    loaded = true
    await persist()
    await setupQqCloud()
    if (interrupted) audit('tasks-interrupted', { count: interrupted })
    heartbeatTimer = setInterval(() => {
      if (!localDevice) return
      localDevice.lastHeartbeatAt = now()
      localDevice.connection = 'online'
      if (reclaimExpiredLeases()) void persist()
      persist()
    }, 30000)
    heartbeatTimer.unref?.()
    void connectQQSocket()
  })()

  function audit(kind, data = {}) {
    state.audit.push({ id: makeId('audit'), at: now(), kind, ...data })
    if (state.audit.length > 1000) state.audit = state.audit.slice(-1000)
  }

  async function persist() {
    if (!loaded) return
    const snapshot = JSON.stringify(state, null, 2)
    saveChain = saveChain.then(async () => {
      const temporary = `${STATE_FILE}.tmp`
      await fs.writeFile(temporary, snapshot, 'utf8')
      await fs.rename(temporary, STATE_FILE)
    }).catch((error) => { ctx.logger?.warn?.('agent-control: persist failed', error) })
    await saveChain
  }

  async function listBackups() {
    try {
      const names = await fs.readdir(BACKUP_DIR)
      return names.filter((name) => name.endsWith('.json')).sort().reverse().map((name) => join(BACKUP_DIR, name))
    } catch { return [] }
  }
  async function backup(reason = 'manual') {
    await persist()
    const name = `state-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
    await fs.writeFile(join(BACKUP_DIR, name), JSON.stringify({ ...state, backupReason: reason, backupAt: now() }, null, 2), 'utf8')
    for (const old of (await listBackups()).slice(5)) await fs.unlink(old).catch(() => {})
    return name
  }

  async function ensureAllowedRoots() {
    for (const root of config.security.allowedRoots) await fs.mkdir(root, { recursive: true }).catch(() => {})
  }

  function ownedIdentity(qqUserId) {
    return state.identities.find((identity) => identity.qqUserId === String(qqUserId) && identity.enabled !== false) || null
  }
  function hasOwner() { return state.identities.some((identity) => identity.role === 'owner' && identity.enabled !== false) }

  function taskTitle(task) { return task.title || task.taskType }

  function taskPublic(task, { detail = false } = {}) {
    const base = summarizeTask(task)
    return {
      ...base,
      title: taskTitle(task),
      userId: base.userId,
      sourceMessageId: task.sourceMessageId,
      source: task.source,
      deviceId: task.deviceId,
      agentId: task.agentId,
      requestedAgent: task.requestedAgent,
      workerId: task.workerId,
      requestedWorkerId: task.requestedWorkerId,
      projectPath: task.projectPath,
      switchReason: task.switchReason,
      switchApprovedAt: task.switchApprovedAt,
      switchProposal: task.switchProposal,
      attempts: task.attempts,
      progress: task.progress,
      artifacts: task.artifacts,
      externalUsage: task.externalUsage,
      requiredCapabilities: task.requiredCapabilities,
      reply: task.reply ? { transport: task.reply.transport, messageType: task.reply.messageType } : null,
      outbound: task.outbound || { status: 'pending', at: 0, error: '' },
      logs: detail ? task.logs : task.logs.slice(-5),
      status: task.status,
      approvalRequestedAt: task.approvalRequestedAt,
      approvedAt: task.approvedAt,
    }
  }

  function pathWithin(root, target) {
    const normalizedRoot = String(root || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
    const normalizedTarget = String(target || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
    return normalizedTarget === normalizedRoot || normalizedTarget.startsWith(normalizedRoot + '\\')
  }

  async function resolveAuthorizedProject(projectPath) {
    if (!projectPath) return ''
    if (projectPath.startsWith('/')) {
      return config.security.allowedProjects.some((allowed) => samePath(allowed, projectPath) || pathWithin(allowed, projectPath)) ? projectPath : ''
    }
    let realProject = ''
    try { realProject = await fs.realpath(projectPath) } catch { return '' }
    for (const allowed of config.security.allowedProjects) {
      try {
        const realRoot = await fs.realpath(allowed)
        if (pathWithin(realRoot, realProject)) return realProject
      } catch { /* skip unavailable root */ }
    }
    return ''
  }

  function safeEqualText(left, right) {
    const a = Buffer.from(String(left || ''))
    const b = Buffer.from(String(right || ''))
    if (a.length !== b.length) return false
    try { return timingSafeEqual(a, b) } catch { return false }
  }

  function setAgentHealth(agentId, status, evidence = '', source = 'runtime') {
    if (!getAgent(agentId)) return
    const previous = state.agentHealth[agentId] || {}
    state.agentHealth[agentId] = {
      status,
      installed: previous.installed === true,
      authenticated: previous.authenticated === true,
      lastCheckedAt: status === 'unknown' ? 0 : now(),
      lastFailureAt: ['rate-limited', 'unavailable', 'unsupported', 'degraded', 'awaiting-auth'].includes(status) ? now() : (previous.lastFailureAt || 0),
      lastSuccessAt: status === 'ready' ? now() : (previous.lastSuccessAt || 0),
      evidence: clean(evidence, 500),
      source,
    }
    audit('agent-health', { agentId, status, evidence: clean(evidence, 160) })
  }

  function seedAgentHealthFromTasks() {
    for (const agent of AGENT_REGISTRY) {
      const attempts = []
      for (const task of state.tasks) {
        for (const attempt of task.attempts || []) {
          if (attempt.agentId === agent.id) attempts.push({ ...attempt, task })
        }
      }
      attempts.sort((left, right) => (right.finishedAt || 0) - (left.finishedAt || 0))
      const latest = attempts[0]
      if (!latest) continue
      const evidence = `${latest.errorCode || latest.task.error || latest.task.status}`.slice(0, 400)
      const rateLimited = latest.task.status !== 'completed' && /usage limit|rate.?limit|quota|insufficient|balance|billing/i.test(`${latest.errorCode} ${latest.task.result}`)
      const current = state.agentHealth[agent.id] || {}
      state.agentHealth[agent.id] = {
        ...current,
        status: latest.task.status === 'completed' ? 'ready' : rateLimited ? 'rate-limited' : latest.errorCode ? 'degraded' : 'ready',
        lastFailureAt: latest.task.status !== 'completed' && latest.errorCode ? (latest.finishedAt || now()) : (current.lastFailureAt || 0),
        lastSuccessAt: latest.task.status === 'completed' ? (latest.finishedAt || now()) : (current.lastSuccessAt || 0),
        evidence,
        source: 'task-history',
      }
    }
  }

  function updateAgentHealthFromWorkers() {
    for (const agent of AGENT_REGISTRY) {
      const records = state.workers.map((worker) => (worker.agents || {})[agent.id]).filter(Boolean)
      const installed = records.some((record) => record.installed)
      const authenticated = records.some((record) => record.installed && record.authenticated)
      const current = state.agentHealth[agent.id] || { status: 'unknown' }
      const failed = ['rate-limited', 'awaiting-auth', 'unavailable', 'unsupported', 'degraded'].includes(current.status)
      let status = current.status
      if (!failed) {
        if (current.lastSuccessAt) status = 'ready'
        else if (installed && authenticated) status = 'degraded'
        else if (installed) status = 'awaiting-auth'
        else if (records.length) status = 'not-installed'
        else status = 'unknown'
      }
      state.agentHealth[agent.id] = { ...current, status, installed, authenticated, lastCheckedAt: now(), evidence: current.evidence || '', source: 'worker-inspector' }
    }
  }

  function alternateAgentFor(agentId) {
    return agentId === 'codex' ? 'claude' : agentId === 'claude' ? 'codex' : ''
  }

  function agentHealthPublic() {
    return AGENT_REGISTRY.map((agent) => {
      const health = state.agentHealth[agent.id] || { status: 'unknown', installed: false, authenticated: false, lastCheckedAt: 0, lastFailureAt: 0, evidence: '', source: '' }
      return { agentId: agent.id, name: agent.name, ...health }
    })
  }

  function publicWorker(worker) {
    const online = workerIsOnline(worker)
    return {
      ...worker,
      status: online ? worker.status : 'offline',
      online,
      heartbeatAgeMs: worker.lastHeartbeatAt ? now() - worker.lastHeartbeatAt : null,
      tokenHash: undefined,
    }
  }

  function publicAgents() {
    return AGENT_REGISTRY.map((agent) => {
      const plans = state.installPlans.filter((plan) => plan.agentId === agent.id).slice(-1)
      const workerStatuses = state.workers.map((worker) => ({
        workerId: worker.id,
        workerName: worker.name,
        online: workerIsOnline(worker),
        ...(worker.agents || {})[agent.id],
      })).filter((item) => item.installed || item.online)
      let status = 'worker-not-connected'
      if (workerStatuses.some((item) => item.online && item.installed && item.authenticated)) status = 'ready'
      else if (workerStatuses.some((item) => item.online && item.installed && !item.authenticated)) status = 'awaiting-auth'
      else if (workerStatuses.some((item) => item.online && !item.installed)) status = plans[0]?.status === 'awaiting_approval' ? 'awaiting_approval' : 'not-installed'
      const health = state.agentHealth[agent.id] || null
      const effectiveStatus = health?.status && health.status !== 'unknown' ? health.status : status
      return { ...agent, status: effectiveStatus, health, workers: workerStatuses, installPlan: plans[0] || null }
    })
  }

  function publicState() {
    const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0)
    const today = state.tasks.filter((task) => task.createdAt >= todayStart.getTime())
    const runningTasks = state.tasks.filter((task) => task.status === 'running')
    const approvals = state.tasks.filter((task) => task.status === 'awaiting_approval')
    const agentApprovals = state.tasks.filter((task) => task.status === 'awaiting_agent_approval')
    return {
      ok: true,
      version: VERSION,
      config: {
        ...config,
        qq: { ...config.qq, accessTokenEnv: config.qq.accessTokenEnv, accessTokenConfigured: Boolean(qqStatusCache.value?.accessTokenConfigured) },
      },
      stats: {
        total: state.tasks.length,
        running: runningTasks.length,
        pending: state.tasks.filter((task) => task.status === 'pending').length,
        awaitingApproval: approvals.length,
        awaitingAgentApproval: agentApprovals.length,
        todayTotal: today.length,
        todayCompleted: today.filter((task) => task.status === 'completed').length,
        todayFailed: today.filter((task) => ['failed', 'timeout', 'cancelled'].includes(task.status)).length,
        emergencyStop: config.emergencyStop,
      },
      tasks: state.tasks.slice().reverse().slice(0, 50).map((task) => taskPublic(task)),
      approvals: approvals.map((task) => taskPublic(task, { detail: true })),
      agentApprovals: agentApprovals.map((task) => taskPublic(task, { detail: true })),
      devices: state.devices.map((device) => ({
        ...device,
        online: device.id === localDevice?.id ? true : device.connection === 'online',
        recentTasks: state.tasks.filter((task) => task.deviceId === device.id).slice(-5).map((task) => taskPublic(task)),
      })),
      workers: state.workers.map(publicWorker),
      agents: publicAgents(),
      agentHealth: agentHealthPublic(),
      installPlans: state.installPlans.slice(-20).reverse(),
      workerBootstrap: state.workerBootstrap ? { active: state.workerBootstrap.expiresAt > now(), expiresAt: state.workerBootstrap.expiresAt } : null,
      protocolVersion: PROTOCOL_VERSION,
      identities: state.identities.map((identity) => ({
        ...identity,
        qqUserId: maskUserId(identity.qqUserId),
      })),
      pairings: state.pairing ? { expiresAt: state.pairing.expiresAt, active: state.pairing.expiresAt > now() } : null,
      audit: state.audit.slice(-80).reverse(),
      qq: qqStatusCache.value || { connected: false, transport: config.qq.transport, detail: '正在检查 QQ 连接' },
      qqCloud: { enabled: config.qqCloud.enabled === true, detail: qqCloudDetail },
      services: { origin, integrations: config.services },
      skills: state.skillsCache || [],
      outbox: state.outbox.slice(-20),
    }
  }

  async function resolveQQToken() {
    const env = process.env[config.qq.accessTokenEnv] || ''
    if (env) return { token: env, source: 'env' }
    if (config.qq.accessTokenFile) {
      try {
        const raw = JSON.parse(await fs.readFile(config.qq.accessTokenFile, 'utf8'))
        const candidate = raw?.token
          || raw?.network?.websocketServers?.find?.((server) => server?.token)?.token
          || raw?.network?.websocketClients?.find?.((client) => client?.token)?.token
        if (typeof candidate === 'string' && candidate.length > 0) return { token: candidate, source: 'file' }
      } catch { /* missing/unreadable token file is reported without exposing content */ }
    }
    return { token: '', source: 'none' }
  }

  function wsUrlWithToken(token) {
    try {
      const url = new URL(config.qq.baseUrl)
      if (token) url.searchParams.set('access_token', token)
      return url.toString()
    } catch { return '' }
  }

  function scheduleQQReconnect() {
    if (config.qq.transport !== 'onebot-ws' || !config.qq.enabled || qqReconnectTimer) return
    const delay = Math.min(30000, 1000 * 2 ** Math.min(5, qqReconnectAttempt))
    qqReconnectAttempt += 1
    qqReconnectTimer = setTimeout(() => {
      qqReconnectTimer = null
      void connectQQSocket()
    }, delay)
    qqReconnectTimer.unref?.()
  }

  async function connectQQSocket(force = false) {
    if (!config.qq.enabled || config.qq.transport !== 'onebot-ws') return
    if (qqSocket && !force) return
    if (qqReconnectTimer) { clearTimeout(qqReconnectTimer); qqReconnectTimer = null }
    if (force && qqSocket) {
      try { qqSocket.close() } catch { /* ignore */ }
      qqSocket = null
    }
    const { token, source } = await resolveQQToken()
    if (!token) {
      qqConnected = false
      qqSocketDetail = 'OneBot WS 未连接：缺少 access token（env 或 accessTokenFile）'
      qqStatusCache = { at: now(), value: { connected: false, transport: 'onebot-ws', detail: qqSocketDetail, accessTokenConfigured: false, tokenSource: source } }
      return
    }
    const url = wsUrlWithToken(token)
    if (!url) {
      qqSocketDetail = 'OneBot WS 地址无效'
      return
    }
    try {
      const socket = new WebSocket(url)
      qqSocket = socket
      qqSocketDetail = '正在连接 OneBot WS'
      socket.addEventListener('open', () => {
        if (qqSocket !== socket) return
        qqConnected = true
        qqReconnectAttempt = 0
        qqSocketDetail = 'OneBot WebSocket 已连接'
        qqStatusCache = { at: now(), value: { connected: true, transport: 'onebot-ws', detail: qqSocketDetail, accessTokenConfigured: true, tokenSource: source } }
        audit('qq-ws-connected', { transport: 'onebot-ws' })
        void persist()
      })
      socket.addEventListener('message', (event) => {
        let payload
        try { payload = JSON.parse(typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString('utf8')) } catch { return }
        if (payload?.echo && wsPending.has(String(payload.echo))) {
          const pending = wsPending.get(String(payload.echo))
          wsPending.delete(String(payload.echo))
          clearTimeout(pending.timer)
          if (payload.retcode === 0) pending.resolve(payload)
          else pending.reject(new Error(`OneBot action failed: ${payload.retcode ?? 'unknown'}`))
          return
        }
        if (payload?.post_type === 'message') {
          void handleQQEvent(payload, { mock: false }).catch((error) => {
            ctx.logger?.warn?.('agent-control: QQ WS event failed', clean(error?.message, 160))
          })
        }
      })
      socket.addEventListener('close', () => {
        if (qqSocket !== socket) return
        qqConnected = false
        qqSocket = null
        qqSocketDetail = 'OneBot WebSocket 已断开，等待重连'
        qqStatusCache = { at: now(), value: { connected: false, transport: 'onebot-ws', detail: qqSocketDetail, accessTokenConfigured: true, tokenSource: source } }
        audit('qq-ws-disconnected')
        void persist()
        scheduleQQReconnect()
      })
      socket.addEventListener('error', () => {
        if (qqSocket !== socket) return
        qqConnected = false
        qqSocketDetail = 'OneBot WebSocket 连接错误'
        qqStatusCache = { at: now(), value: { connected: false, transport: 'onebot-ws', detail: qqSocketDetail, accessTokenConfigured: true, tokenSource: source } }
        audit('qq-ws-error')
      })
    } catch (error) {
      qqConnected = false
      qqSocketDetail = 'OneBot WebSocket 连接异常'
      qqStatusCache = { at: now(), value: { connected: false, transport: 'onebot-ws', detail: qqSocketDetail, accessTokenConfigured: true, tokenSource: source } }
      scheduleQQReconnect()
    }
  }

  function wsSendAction(action, params) {
    return new Promise((resolveAction, rejectAction) => {
      if (!qqSocket || !qqConnected) return rejectAction(new Error('OneBot WS 未连接'))
      const echo = `ac-${Date.now()}-${++wsEcho}`
      const timer = setTimeout(() => {
        wsPending.delete(echo)
        rejectAction(new Error('OneBot WS action timeout'))
      }, 15000)
      timer.unref?.()
      wsPending.set(echo, { resolve: resolveAction, reject: rejectAction, timer })
      try {
        qqSocket.send(JSON.stringify({ action, params, echo }))
      } catch (error) {
        clearTimeout(timer)
        wsPending.delete(echo)
        rejectAction(error)
      }
    })
  }

  async function sendOneBotAction(action, params) {
    if (config.qq.transport === 'onebot-ws') return wsSendAction(action, params)
    const { token } = await resolveQQToken()
    let lastError
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await fetch(`${config.qq.baseUrl.replace(/\/$/, '')}/${action}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify(params),
          signal: AbortSignal.timeout(8000),
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const data = await response.json().catch(() => ({}))
        if (data?.retcode !== undefined && data.retcode !== 0) throw new Error(`OneBot retcode ${data.retcode}`)
        return data
      } catch (error) {
        lastError = error
        if (attempt === 0) await new Promise((resolveDelay) => setTimeout(resolveDelay, 300))
      }
    }
    throw lastError || new Error('OneBot action failed')
  }

  async function qqStatus(force = false) {
    if (!force && qqStatusCache.value && now() - qqStatusCache.at < 10000) return qqStatusCache.value
    let value
    if (config.qq.transport === 'mock') {
      value = { connected: true, transport: 'mock', detail: 'Mock QQ 适配器（仅测试，不是真实 QQ）' }
    } else if (!config.qq.enabled) {
      value = { connected: false, transport: config.qq.transport, detail: 'QQ 适配器已禁用' }
    } else if (config.qq.transport === 'onebot-ws') {
      const { token, source } = await resolveQQToken()
      value = {
        connected: Boolean(qqConnected),
        transport: 'onebot-ws',
        detail: token ? (qqConnected ? qqSocketDetail : qqSocketDetail || 'OneBot WebSocket 未连接') : 'OneBot WS 缺少 access token',
        accessTokenConfigured: Boolean(token),
        tokenSource: source,
      }
    } else {
      const { token } = await resolveQQToken()
      try {
        const response = await fetch(`${config.qq.baseUrl.replace(/\/$/, '')}/get_status`, {
          headers: token ? { authorization: `Bearer ${token}` } : {},
          signal: AbortSignal.timeout(2500),
        })
        const data = await response.json().catch(() => ({}))
        value = {
          connected: response.ok && data?.retcode === 0,
          transport: 'onebot',
          detail: response.ok ? 'OneBot 端点可达' : `OneBot 返回 HTTP ${response.status}`,
          selfId: data?.data?.self_id ? String(data.data.self_id) : '',
          accessTokenConfigured: Boolean(token),
        }
      } catch (error) {
        value = { connected: false, transport: 'onebot', detail: `OneBot 未连接：${clean(error?.code || error?.message, 80)}`, accessTokenConfigured: Boolean(token) }
      }
    }
    qqStatusCache = { at: now(), value }
    return value
  }

  async function fetchJson(url, { signal, retries = 2 } = {}) {
    let lastError
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        const response = await fetch(url, { signal: signal || AbortSignal.timeout(8000), headers: { accept: 'application/json' } })
        if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status })
        return await response.json()
      } catch (error) {
        lastError = error
        if (signal?.aborted) throw error
        if (attempt < retries) await new Promise((resolveDelay) => setTimeout(resolveDelay, 250 * (attempt + 1)))
      }
    }
    throw lastError || new Error('request failed')
  }

  function serviceUrl(path) { return `${origin.replace(/\/$/, '')}${path}` }

  async function queryNetwork(signal) {
    const data = await fetchJson(serviceUrl(config.services.networkGuardian), { signal })
    const layers = Array.isArray(data.layers) ? data.layers : (data.latest?.layers || [])
    const lines = layers.map((layer) => `${layer.id || '?'} ${layer.title || ''}: ${layer.status || '?'} — ${layer.summary || ''}`)
    return {
      text: [`Network Guardian: ${data.overall || data.latest?.overall || 'unknown'}`, ...lines.slice(0, 8)].join('\n'),
      memoryIds: [],
      meta: { overall: data.overall || data.latest?.overall || 'unknown', checkedAt: data.lastCheckedAt || data.latest?.finishedAt || null },
    }
  }

  async function queryTokens(signal) {
    const data = await fetchJson(serviceUrl(config.services.modelHub), { signal })
    const totals = data.summary?.totals || data.totals || {}
    const cost = data.costConfigured === true && totals.costCNY != null ? `≈ ¥${totals.costCNY}` : '费用未知（费率未配置）'
    return {
      text: [
        `Model Hub: ${totals.requests ?? '—'} 请求`,
        `未缓存输入 ${totals.inputTokens ?? 0} / 输出 ${totals.outputTokens ?? 0} / 缓存读 ${totals.cacheReadTokens ?? 0}`,
        `累计 totalTokens ${totals.totalTokens ?? 0}`,
        cost,
      ].join('\n'),
      memoryIds: [],
      meta: { costConfigured: data.costConfigured === true, totals },
    }
  }

  async function queryMemory(intent, signal) {
    const query = encodeURIComponent(intent.args?.query || '')
    const data = await fetchJson(serviceUrl(`${config.services.memoryCore}/memories?q=${query}&all=1&status=active&limit=5`), { signal })
    const memories = Array.isArray(data.memories) ? data.memories : []
    if (!memories.length) return { text: 'Memory Core: 没有匹配的 active 记忆。', memoryIds: [], meta: { count: 0 } }
    const lines = memories.map((memory) => {
      const source = memory.source?.path || memory.source?.kind || 'unknown'
      return `- ${memory.title || memory.content?.slice(0, 40)} (${memory.verified ? 'verified' : 'unverified'}; ${source})\n  ${clean(memory.content, 220)}`
    })
    return {
      text: [`Memory Core 命中 ${memories.length} 条：`, ...lines].join('\n'),
      memoryIds: memories.map((memory) => memory.id),
      meta: { count: memories.length },
    }
  }

  async function queryTasks() {
    const recent = state.tasks.slice(-10).reverse()
    return {
      text: recent.length ? recent.map((task) => `${task.status.toUpperCase()} ${task.id} · ${taskTitle(task)}`).join('\n') : '没有任务记录。',
      memoryIds: [],
      meta: { count: recent.length },
    }
  }

  async function queryProject(signal) {
    const workspace = process.cwd()
    let projects = []
    try {
      const data = await fetchJson(serviceUrl(`${config.services.memoryCore}/state`), { signal })
      projects = (data.projects || []).slice(0, 6).map((project) => `${project.name} (${project.memories})`)
    } catch { /* memory optional */ }
    return {
      text: [`当前工作目录: ${workspace}`, `本机设备: ${localDevice?.name || hostname()}`, projects.length ? `Memory 项目: ${projects.join('、')}` : 'Memory 项目未读取'].join('\n'),
      memoryIds: [],
      meta: { workspace },
    }
  }

  async function queryStatus(signal) {
    const services = []
    for (const [nameKey, path] of [['Network Guardian', config.services.networkGuardian], ['Model Hub', config.services.modelHub], ['Memory Core', config.services.memoryCore + '/state']]) {
      try {
        const data = await fetchJson(serviceUrl(path), { signal, retries: 0 })
        services.push(`${nameKey}: online${data.ok === false ? ' (not ok)' : ''}`)
      } catch (error) {
        services.push(`${nameKey}: offline (${clean(error?.status || error?.code || error?.message, 40)})`)
      }
    }
    return {
      text: [
        `本机: ${localDevice?.name || hostname()} · ${localDevice?.os || ''} · online`,
        `任务: ${state.tasks.filter((task) => task.status === 'running').length} running / ${state.tasks.length} total`,
        `服务: ${services.join('; ')}`,
      ].join('\n'),
      memoryIds: [],
      meta: { services },
    }
  }

  async function querySummary(signal) {
    let network = 'unknown'
    let tokens = 'unknown'
    try { network = (await queryNetwork(signal)).meta.overall } catch { /* keep unknown */ }
    try { tokens = String((await queryTokens(signal)).meta.totals?.totalTokens ?? 'unknown') } catch { /* keep unknown */ }
    const today = state.tasks.filter((task) => task.createdAt >= new Date().setHours(0, 0, 0, 0))
    return {
      text: `本地数据汇总（未调用模型）\n网络: ${network}\n累计 Token: ${tokens}\n今日任务: ${today.length}，完成 ${today.filter((task) => task.status === 'completed').length}，失败 ${today.filter((task) => task.status === 'failed').length}`,
      memoryIds: [],
      meta: { network, tokens },
    }
  }

  async function listFiles() {
    const root = config.security.allowedRoots[0]
    if (!root) throw taskError('未配置允许的工作区')
    const entries = await fs.readdir(root, { withFileTypes: true })
    const files = entries.filter((entry) => entry.isFile()).slice(0, 50).map((entry) => entry.name)
    return { text: files.length ? `受限工作区 ${root} 文件：\n${files.join('\n')}` : `受限工作区为空：${root}`, memoryIds: [], meta: { root, count: files.length } }
  }

  async function writeFile(intent, signal) {
    const { filename, content } = intent.args || {}
    if (!filename || !content) throw taskError(intent.error || '文件名或内容缺失')
    const safe = safeRelativePath(filename)
    if (!safe.ok) throw taskError(safe.error)
    const bytes = Buffer.byteLength(content, 'utf8')
    if (bytes > config.security.maxWriteBytes) throw taskError('内容超过允许大小')
    const target = resolveAllowedRoot(config.security.allowedRoots, safe.relative)
    if (!target) throw taskError('目标不在允许目录内')
    const root = config.security.allowedRoots.find((candidate) => target.toLowerCase().startsWith(resolve(candidate).toLowerCase() + '\\'))
    if (!root) throw taskError('目标不在允许目录内')
    await assertNoSymlinkPath(root, target)
    await fs.mkdir(dirname(target), { recursive: true })
    await assertNoSymlinkPath(root, target)
    const exists = await fs.access(target).then(() => true).catch(() => false)
    if (exists) throw taskError('文件已存在，V1.2 不覆盖')
    const temporary = join(dirname(target), `.${basename(target)}.${randomBytes(8).toString('hex')}.tmp`)
    await assertNoSymlinkPath(root, temporary)
    try {
      await fs.writeFile(temporary, content, { encoding: 'utf8', flag: 'wx', mode: 0o600 })
    } catch (error) {
      if (error?.code === 'EEXIST') throw taskError('临时文件冲突，拒绝覆盖')
      throw error
    }
    if (signal?.aborted) { await fs.unlink(temporary).catch(() => {}); throw Object.assign(new Error('cancelled'), { code: 'ABORT_ERR' }) }
    await fs.rename(temporary, target)
    return { text: `已写入受限工作区文件：${safe.relative}（${bytes} bytes）`, memoryIds: [], meta: { path: target, bytes } }
  }

  async function assertNoSymlinkPath(root, target) {
    const rootReal = await fs.realpath(root)
    const relative = target.slice(resolve(root).length).replace(/^[\\/]+/, '')
    const parts = relative.split(/[\\/]+/).filter(Boolean)
    let current = resolve(root)
    for (let index = 0; index < parts.length; index += 1) {
      current = join(current, parts[index])
      try {
        const stat = await fs.lstat(current)
        if (stat.isSymbolicLink()) throw taskError('目标路径包含符号链接/Junction，拒绝写入')
        if (index < parts.length - 1 && !stat.isDirectory()) throw taskError('目标路径的父级不是目录')
      } catch (error) {
        if (error?.statusCode) throw error
        if (error?.code === 'ENOENT') break
        throw error
      }
    }
    const parentReal = await fs.realpath(dirname(target)).catch(() => '')
    if (!parentReal || (parentReal.toLowerCase() !== rootReal.toLowerCase() && !parentReal.toLowerCase().startsWith(rootReal.toLowerCase() + '\\'))) {
      throw taskError('目标父目录经真实路径校验后不在允许目录内')
    }
  }

  async function runIntent(task, signal) {
    switch (task.taskType) {
      case 'network': return queryNetwork(signal)
      case 'tokens': return queryTokens(signal)
      case 'memory': return queryMemory(task.intent || {}, signal)
      case 'tasks': return queryTasks()
      case 'project': return queryProject(signal)
      case 'status': return queryStatus(signal)
      case 'summary': return querySummary(signal)
      case 'list-files': return listFiles()
      case 'write-file': return writeFile(task.intent || {}, signal)
      case 'high-risk': throw taskError('高风险操作在 V1.0 中只做审批记录，不自动执行')
      case 'diagnose': throw taskError('自动错误分析在 V1.0 中未实现；可在 DSH 中继续分析')
      default: throw taskError('未识别任务，未执行')
    }
  }

  function appendLog(task, level, text) {
    task.logs.push({ at: now(), level, text: clean(text, 500) })
    if (task.logs.length > 100) task.logs = task.logs.slice(-100)
  }

  async function executeTask(task) {
    if (!task || task.status !== 'pending') return
    if (config.emergencyStop) {
      task.status = 'failed'; task.error = 'emergency-stop-active'; task.finishedAt = now(); appendLog(task, 'error', '紧急停止已开启，拒绝执行'); await persist(); return
    }
    const identity = ownedIdentity(task.userId)
    if (!identity) {
      task.status = 'failed'; task.error = 'identity-revoked'; task.finishedAt = now(); appendLog(task, 'error', '身份已撤销'); await persist(); return
    }
    if (task.requiredLevel === 3 || task.taskType === 'high-risk') {
      task.status = 'failed'
      task.error = 'high-risk-not-auto-executed'
      task.result = '高风险操作不会自动执行；审批记录保留。'
      task.finishedAt = now()
      appendLog(task, 'warn', '高风险操作按设计不自动执行')
      await persist()
      return
    }
    if (!canRunLevel(identity.role, task.requiredLevel, config.emergencyStop)) {
      task.status = 'failed'; task.error = 'permission-denied'; task.finishedAt = now(); appendLog(task, 'error', '权限不足'); await persist(); return
    }
    task.status = 'running'; task.startedAt = now(); appendLog(task, 'info', '开始执行'); await persist()
    const { signal, done, controller } = timeoutSignal(null, config.security.taskTimeoutMs)
    controllers.set(task.id, controller)
    try {
      const result = await runIntent(task, signal)
      if (cancelled.has(task.id) || signal.aborted) throw Object.assign(new Error('任务已取消'), { code: 'ABORT_ERR' })
      task.result = clean(result.text, 8000)
      task.memoryIds = result.memoryIds || []
      task.status = 'completed'
      task.tokens = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 0, source: 'none' }
      appendLog(task, 'info', `完成：${clean(result.text, 180)}`)
      audit('task-completed', { taskId: task.id, taskType: task.taskType })
    } catch (error) {
      if (cancelled.has(task.id) || error?.name === 'AbortError' || error?.code === 'ABORT_ERR') {
        task.status = 'cancelled'; task.error = 'cancelled'; appendLog(task, 'warn', '任务已取消')
      } else if (error?.name === 'TimeoutError' || error?.code === 'ETIMEDOUT' || signal.aborted) {
        task.status = 'timeout'; task.error = 'timeout'; appendLog(task, 'error', '任务超时')
      } else {
        task.status = 'failed'; task.error = clean(error?.code ? `${error.code}: ${error.message}` : error?.message, 500); appendLog(task, 'error', task.error)
      }
      audit('task-failed', { taskId: task.id, taskType: task.taskType, error: task.error })
    } finally {
      done()
      controllers.delete(task.id)
      cancelled.delete(task.id)
      task.finishedAt = now()
      await persist()
      await sendReply(task)
    }
  }

  async function pump() {
    if (running || config.emergencyStop) return
    const task = state.tasks.find((candidate) => candidate.status === 'pending' && candidate.agentId !== 'codex' && candidate.agentId !== 'claude')
    if (!task) return
    running = true
    try { await executeTask(task) } finally {
      running = false
      if (state.tasks.some((candidate) => candidate.status === 'pending') && !config.emergencyStop) setImmediate(() => { void pump() })
    }
  }

  function schedulePump() {
    if (pumpQueued) return
    pumpQueued = true
    setImmediate(() => { pumpQueued = false; void pump() })
  }

  async function sendReply(task) {
    if (!task.reply || !config.qq.enabled) return
    let text
    if (task.status === 'completed') text = task.result
    else if (task.status === 'awaiting_approval') text = '任务需要本地 DSH 控制台审批；QQ 消息不能批准高风险操作。'
    else if (task.status === 'awaiting_agent_approval') {
      const proposal = task.switchProposal || {}
      text = `Agent ${proposal.from || task.agentId} 当前不可用：${task.error || 'rate-limited'}\n${(task.result || '').slice(0, 600)}\n候选 Agent：${proposal.to || '—'}\n切换说明：${proposal.reason || ''}\n费用/能力：${proposal.costNote || '外部 Agent 用量未知'}\n请在 DSH 本地「智能体控制」批准切换；QQ 消息不能批准。`
    }
    else if (task.status === 'awaiting_auth') text = `任务等待人工登录/授权：${task.error || 'agent-auth-required'}\n${(task.result || '').slice(0, 1200)}`
    else if (task.status === 'cancelled') text = '任务已取消。'
    else if (task.status === 'timeout') text = '任务执行超时。'
    else text = `任务未完成：${task.error || 'unknown'}${task.result ? `\n${task.result.slice(0, 1500)}` : ''}`
    text = `[Agent Control] ${task.id}\n${text}`.slice(0, config.security.maxReplyChars)
    const reply = task.reply
    if (reply.transport === 'mock') {
      state.outbox.push({ at: now(), taskId: task.id, messageType: reply.messageType, userId: reply.userId, groupId: reply.groupId, text })
      if (state.outbox.length > 100) state.outbox = state.outbox.slice(-100)
      task.outbound = { status: 'mock', at: now(), error: '' }
      await persist()
      return
    }
    try {
      const action = reply.messageType === 'group' ? 'send_group_msg' : 'send_private_msg'
      const payload = reply.messageType === 'group'
        ? { group_id: reply.groupId, message: text }
        : { user_id: reply.userId, message: text }
      await sendOneBotAction(action, payload)
      task.outbound = { status: 'sent', at: now(), error: '' }
      appendLog(task, 'info', 'QQ 回复已发送')
      await persist()
    } catch (error) {
      const unknown = /timeout/i.test(String(error?.message || ''))
      task.outbound = { status: unknown ? 'unknown' : 'failed', at: now(), error: clean(error?.message, 200) }
      audit('qq-send-failed', { taskId: task.id, status: task.outbound.status, error: clean(error?.message, 120) })
      await persist()
    }
  }

  async function sendCloudReply(message) {
    const userId = clean(message?.target?.userId, 40)
    if (!userId) throw new Error('cloud reply target missing')
    const text = cleanText(message?.text, config.security.maxReplyChars)
    if (message?.kind !== 'accepted') {
      // Do not persist cloud result bodies in the local task state; cloud is
      // the source of truth. The outbox below is only for mock/dev visibility.
    }
    if (config.qq.transport === 'mock') {
      state.outbox.push({ at: now(), taskId: clean(message.cloudTaskId, 100), messageType: 'private', userId, groupId: '', text })
      if (state.outbox.length > 100) state.outbox = state.outbox.slice(-100)
      await persist()
      return
    }
    if (!config.qq.enabled) throw new Error('QQ disabled')
    await sendOneBotAction('send_private_msg', { user_id: userId, message: text })
    audit('qq-cloud-reply-sent', { kind: clean(message?.kind, 20), cloudTaskId: clean(message?.cloudTaskId, 100) })
  }

  function stopQqCloud() {
    if (qqCloudPollTimer) clearInterval(qqCloudPollTimer)
    qqCloudPollTimer = null
    const previous = qqCloudAdapter
    previous?.stopAccepting()
    qqCloudAdapter = null
    qqCloudPollInFlight = false
    if (!config.qqCloud?.enabled) qqCloudDetail = 'disabled'
    return previous
  }

  async function pollQqCloud() {
    if (!qqCloudAdapter || qqCloudPollInFlight) return { busy: true }
    const adapter = qqCloudAdapter
    qqCloudPollInFlight = true
    try {
      const result = await adapter.pollOnce()
      if (adapter === qqCloudAdapter) qqCloudDetail = 'ready'
      return result
    } catch (error) {
      if (adapter === qqCloudAdapter) qqCloudDetail = 'poll-error'
      ctx.logger?.warn?.('agent-control: qq cloud poll failed', clean(error?.message, 160))
      return { error: clean(error?.message, 200) }
    } finally {
      if (adapter === qqCloudAdapter) qqCloudPollInFlight = false
    }
  }

  function setupQqCloud() {
    const setup = qqCloudSetups.then(configureQqCloud).finally(() => { qqCloudRetiring = null })
    qqCloudSetups = setup.catch(() => {})
    return setup
  }

  async function configureQqCloud() {
    qqCloudRetiring = stopQqCloud()
    await qqCloudRetiring?.drain()
    const cloud = config.qqCloud
    if (qqCloudDisposed || !cloud?.enabled) { qqCloudDetail = 'disabled'; return }
    if (!cloud.smokeProject || !cloud.targetWorkerId) {
      qqCloudDetail = 'blocked-config'
      ctx.logger?.warn?.('agent-control: qqCloud enabled but smokeProject/targetWorkerId is missing; cloud path disabled')
      return
    }
    let bridge = qqCloudInjection?.bridge || null
    if (!bridge) {
      if (cloud.mode !== 'remote' || !cloud.bridgeBaseUrl || !cloud.bridgeTokenFile) {
        qqCloudDetail = 'blocked-config'
        ctx.logger?.warn?.('agent-control: qqCloud remote mode needs bridgeBaseUrl and bridgeTokenFile; cloud path disabled')
        return
      }
      try {
        const httpClient = await createBridgeHttpClient({
          baseUrl: cloud.bridgeBaseUrl,
          caFile: cloud.caFile,
          insecureHttpOrigin: cloud.bridgeInsecureHttpOrigin,
        })
        const auth = createBridgeTokenFileAuthProvider({
          tokenFile: cloud.bridgeTokenFile,
          forbiddenRoots: [PLUGIN_ROOT],
        })
        // Fail closed before starting any poll/network activity.
        await auth.validate()
        bridge = createCloudBridge({
          baseUrl: cloud.bridgeBaseUrl,
          httpClient,
          authProvider: auth.authProvider,
          paths: SCOPED_BRIDGE_PATHS,
          logger: { warn: (message) => ctx.logger?.warn?.('agent-control: cloud bridge', clean(message, 200)), debug() {} },
        })
      } catch (error) {
        qqCloudAdapter = null
        qqCloudDetail = 'blocked-credentials'
        ctx.logger?.warn?.('agent-control: qqCloud credential/TLS setup failed', clean(error?.code || error?.message, 160))
        return
      }
    }
    if (qqCloudDisposed || JSON.stringify(config.qqCloud) !== JSON.stringify(cloud)) return
    const store = qqCloudInjection?.store
      || createFileAssociationStore(cloud.storeFile || join(STATE_DIR, 'qq-cloud-associations.json'))
    try {
      qqCloudAdapter = createQqCloudAdapter({
        bridge,
        store,
        smokeProject: cloud.smokeProject,
        targetWorkerId: cloud.targetWorkerId,
        agentId: cloud.agentId,
        taskType: cloud.taskType,
        allowedUserIds: cloud.allowedUserIds,
        commandPrefix: cloud.commandPrefix,
        maxReplyChars: cloud.maxReplyChars,
        isStopped: () => config.emergencyStop,
        resolveIdentity: async ({ userId }) => {
          const identity = state.identities.find((candidate) => candidate.qqUserId === userId && candidate.enabled !== false)
          return identity ? { role: identity.role, enabled: identity.enabled !== false } : null
        },
        sendReply: sendCloudReply,
        logger: { warn: (message) => ctx.logger?.warn?.('agent-control: qq cloud', clean(message, 200)) },
      })
      if (config.emergencyStop) await qqCloudAdapter.cancelAll({ cancelKnown: false })
      if (qqCloudDisposed) return
      qqCloudDetail = 'ready'
      qqCloudPollTimer = setInterval(() => { void pollQqCloud() }, cloud.pollMs)
      qqCloudPollTimer.unref?.()
      audit('qq-cloud-enabled', { targetWorkerId: cloud.targetWorkerId, smokeProject: cloud.smokeProject })
    } catch (error) {
      qqCloudAdapter = null
      qqCloudDetail = 'initialization-error'
      ctx.logger?.warn?.('agent-control: qqCloud initialization failed', clean(error?.message, 160))
    }
  }

  async function createTask({ source, messageId, identity, intent, rawText, reply, requestedWorkerId = '' }) {
    if (!loaded) await init
    const duplicate = state.tasks.find((task) => task.sourceMessageId && task.sourceMessageId === messageId && task.source === source)
    if (duplicate) return { duplicate: true, task: duplicate }
    const seenKey = `${source}:${messageId}`
    if (state.seen[seenKey]) {
      const old = state.tasks.find((task) => task.sourceMessageId === messageId)
      if (old) return { duplicate: true, task: old }
    }
    state.seen[seenKey] = now()
    const seenEntries = Object.entries(state.seen)
    if (seenEntries.length > config.security.seenLimit) state.seen = Object.fromEntries(seenEntries.slice(-config.security.seenLimit))
    const isCodex = intent.kind === 'codex-review'
    const isClaude = intent.kind === 'claude-review'
    const isAgentTask = isCodex || isClaude
    const agentId = isClaude ? 'claude' : (isCodex ? 'codex' : 'local-router')
    let selectedWorkerId = clean(requestedWorkerId, 100)
    const workerHint = clean(intent.args?.workerHint, 20)
    if (workerHint) {
      const hinted = state.workers.find((worker) => worker.platform === workerHint && workerIsOnline(worker))
      if (hinted) selectedWorkerId = hinted.id
    }
    let requestedProject = clean(intent.args?.project, 500) || 'D:\\dsh'
    if (selectedWorkerId && requestedProject.startsWith('D:\\')) {
      const selectedWorker = state.workers.find((worker) => worker.id === selectedWorkerId)
      if (selectedWorker?.projectPaths?.[0]) requestedProject = selectedWorker.projectPaths[0]
    }
    let projectPath = isAgentTask ? (requestedProject.startsWith('/') ? requestedProject : resolve(requestedProject)) : ''
    const realProjectPath = isAgentTask ? await resolveAuthorizedProject(projectPath) : ''
    const selectedWorker = selectedWorkerId ? state.workers.find((worker) => worker.id === selectedWorkerId) : null
    const workerProjectAllowed = !selectedWorker || !projectPath || selectedWorker.projectPaths.some((allowed) => samePath(allowed, projectPath) || pathWithin(allowed, projectPath))
    const projectAllowed = (!isAgentTask || Boolean(realProjectPath)) && workerProjectAllowed
    if (realProjectPath) projectPath = realProjectPath
    const task = normalizeTask({
      id: makeId('task'),
      source,
      sourceMessageId: messageId,
      title: intent.title,
      createdAt: now(),
      userId: identity.qqUserId,
      deviceId: localDevice?.id,
      taskType: intent.kind,
      status: !projectAllowed ? 'failed' : (selectedWorker && !workerIsOnline(selectedWorker) ? 'waiting-for-worker' : (intent.requiresApproval || intent.level === 3 ? 'awaiting_approval' : 'pending')),
      requiredLevel: intent.level,
      agent: isAgentTask ? agentId : 'local-router',
      agentId,
      requestedAgent: isAgentTask ? agentId : 'local-router',
      workerId: '',
      requestedWorkerId: selectedWorkerId,
      projectPath,
      prompt: isAgentTask ? workerTaskPrompt({ prompt: intent.args?.request || rawText, agentId }) : '',
      requiredCapabilities: isAgentTask ? [agentId, 'read-only-code-analysis'] : [],
      progress: 0,
      artifacts: [],
      externalUsage: '',
      skills: [],
      executeDevice: isAgentTask ? '' : localDevice?.id,
      logs: [
        { at: now(), level: 'info', text: `收到 ${source} 指令：${clean(rawText, 160)}` },
        ...(isAgentTask ? [{ at: now(), level: 'info', text: `${agentId} 只读任务，目标项目：${projectPath}` }] : []),
      ],
      result: '',
      tokens: { source: 'none' },
      memoryIds: [],
      error: !projectAllowed ? 'project-not-authorized' : (intent.error || ''),
      intent,
      reply,
      approvalRequestedAt: intent.requiresApproval || intent.level === 3 ? now() : 0,
    })
    if (isAgentTask && projectAllowed) {
      try {
        const memories = await queryMemory({ args: { query: intent.args?.request || rawText } }, null)
        task.memoryIds = memories.memoryIds || []
        if (task.memoryIds.length) appendLog(task, 'info', `Memory Core 检索到 ${task.memoryIds.length} 条相关记忆`)
      } catch { /* memory retrieval is advisory */ }
      try {
        const network = await queryNetwork(null)
        appendLog(task, 'info', `Network Guardian: ${network.meta?.overall || 'unknown'}`)
        if (network.meta?.overall && network.meta.overall !== 'ok') appendLog(task, 'warn', '网络健康非 ok，任务仍等待 Worker 调度')
      } catch { /* network check is advisory */ }
    }
    const codexFailureAt = state.agentHealth.codex?.lastFailureAt || 0
    const codexRateLimitFresh = state.agentHealth.codex?.status === 'rate-limited' && codexFailureAt && now() - codexFailureAt < 30 * 60 * 1000
    if (isCodex && task.status === 'pending' && codexRateLimitFresh) {
      const alternate = alternateAgentFor('codex')
      const alternateReady = alternate && (state.agentHealth[alternate]?.status === 'ready' || state.workers.some((worker) => worker.agents?.[alternate]?.installed && worker.agents?.[alternate]?.authenticated))
      if (alternateReady) {
        task.status = 'awaiting_agent_approval'
        task.error = 'codex-rate-limited'
        task.result = state.agentHealth.codex?.evidence || 'Codex is rate-limited from a recent real invocation.'
        task.switchReason = 'Codex is rate-limited; no automatic agent switch'
        task.switchProposal = { from: 'codex', to: alternate, reason: task.switchReason, costNote: 'Claude Code uses the user Claude account; external usage/cost is reported by Claude CLI when available.', createdAt: now() }
        appendLog(task, 'warn', 'Codex 当前 rate-limited；已生成 Claude 切换候选，等待本地批准')
        audit('agent-switch-proposed', { taskId: task.id, from: 'codex', to: alternate, source: 'preflight' })
      }
    }
    state.tasks.push(task)
    if (state.tasks.length > config.security.maxTasks) state.tasks = state.tasks.slice(-config.security.maxTasks)
    audit('task-created', { taskId: task.id, taskType: task.taskType, level: task.requiredLevel, status: task.status, agentId: task.agentId })
    await persist()
    if (task.status === 'pending' && !isAgentTask) schedulePump()
    return { duplicate: false, task }
  }

  function applyEmergencyStop(enabled) {
    if (!enabled) {
      const generation = emergencyGeneration
      const resume = emergencyTransition.then(async () => {
        if (generation !== emergencyGeneration) return 0
        config.emergencyStop = false
        audit('emergency-stop-set', { enabled: false, cancelledCount: 0 })
        await persistConfig()
        await persist()
        return 0
      })
      emergencyTransition = resume
      return resume
    }
    emergencyGeneration += 1
    config.emergencyStop = true
    const stop = finishEmergencyStop()
    emergencyTransition = stop
    return stop
  }

  async function finishEmergencyStop() {
    let cancelledCount = 0
    if (config.emergencyStop) {
      for (const task of state.tasks) {
        if (['pending', 'assigned', 'awaiting_approval', 'awaiting_agent_approval'].includes(task.status)) {
          task.status = 'cancelled'
          task.error = 'emergency-stop'
          task.cancelledAt = now()
          task.finishedAt = now()
          appendLog(task, 'warn', '紧急停止：取消等待/已派发任务')
          cancelledCount += 1
        } else if (task.status === 'running') {
          cancelled.add(task.id)
          task.status = 'cancelled'
          task.error = 'emergency-stop'
          task.cancelledAt = now()
          task.finishedAt = now()
          controllers.get(task.id)?.abort(Object.assign(new Error('emergency-stop'), { code: 'ABORT_ERR' }))
          appendLog(task, 'warn', '紧急停止：中断执行任务；Worker 心跳将终止子进程')
          cancelledCount += 1
        }
      }
    }
    const write = persistConfig()
    const cancellations = (qqCloudAdapter || qqCloudRetiring)?.cancelAll().catch((error) => {
      ctx.logger?.warn?.('agent-control: qq cloud emergency cancel failed', clean(error?.message, 160))
      throw error
    })
    const [, cloudResults] = await Promise.all([write, cancellations])
    cancelledCount += (cloudResults || []).filter((result) => result.ok && result.state === 'cancelled').length
    audit('emergency-stop-set', { enabled: true, cancelledCount })
    await persist()
    return cancelledCount
  }

  async function approveAgentSwitch(task, approve) {
    if (task.status !== 'awaiting_agent_approval') throw Object.assign(new Error('task is not awaiting agent approval'), { statusCode: 409 })
    const proposal = task.switchProposal || {}
    if (!approve) {
      task.status = 'cancelled'
      task.cancelledAt = now()
      task.error = 'agent-switch-rejected'
      task.finishedAt = now()
      appendLog(task, 'warn', '用户拒绝 Agent 切换')
      audit('agent-switch-rejected', { taskId: task.id, from: proposal.from, to: proposal.to })
      await persist()
      await sendReply(task)
      return
    }
    const target = proposal.to
    if (!getAgent(target)) throw Object.assign(new Error('target agent is not registered'), { statusCode: 400 })
    const projectAllowed = config.security.allowedProjects.some((candidate) => pathWithin(candidate, task.projectPath))
    if (!projectAllowed) throw Object.assign(new Error('project path is no longer authorized'), { statusCode: 403 })
    const health = state.agentHealth[target]
    const workersHaveTarget = state.workers.some((worker) => worker.agents?.[target]?.installed && worker.agents?.[target]?.authenticated)
    if (health?.status !== 'ready' && !workersHaveTarget) {
      task.status = 'failed'
      task.error = `${target}-unavailable`
      task.finishedAt = now()
      appendLog(task, 'error', `目标 Agent ${target} 当前不可用`)
      await persist()
      await sendReply(task)
      return
    }
    task.requestedAgent = task.requestedAgent || proposal.from
    task.agentId = target
    task.agent = target
    if (target === 'claude' && samePath(task.projectPath, 'D:\\dsh')) {
      task.projectPath = 'D:\\dsh\\plugins\\the-one-agent-control'
      task.switchReason = `${task.switchReason}; Claude scoped to the Agent Control plugin to keep the read-only review bounded`
    }
    task.switchApprovedAt = now()
    task.switchReason = `${proposal.reason || 'agent fallback approved by local user'}`
    task.prompt = workerTaskPrompt({ prompt: task.intent?.args?.request || task.title, agentId: target })
    task.status = 'pending'
    task.workerId = ''
    task.leaseUntil = 0
    task.finishedAt = 0
    task.error = ''
    task.progress = 0
    appendLog(task, 'info', `用户批准切换到 ${target}；任务重新排队`)
    audit('agent-switch-approved', { taskId: task.id, from: proposal.from, to: target })
    await persist()
  }

  async function approveTask(task, approve) {
    if (task.status !== 'awaiting_approval') throw Object.assign(new Error('task is not awaiting approval'), { statusCode: 409 })
    if (approve) {
      task.approvedAt = now()
      appendLog(task, 'info', '本地 DSH 控制台已批准')
      audit('task-approved', { taskId: task.id })
      if (task.requiredLevel === 3 || task.taskType === 'high-risk') {
        task.status = 'failed'
        task.error = 'high-risk-not-auto-executed'
        task.result = '高风险操作已由本地 DSH 控制台审批记录，但 V1.2 不自动执行删除、系统修改、凭据或其他高风险操作。'
        task.finishedAt = now()
        appendLog(task, 'warn', '审批已记录；高风险操作按设计不自动执行')
        audit('high-risk-approved-not-executed', { taskId: task.id })
        await persist()
        await sendReply(task)
        return
      }
      task.status = 'pending'
      await persist()
      schedulePump()
    } else {
      task.status = 'cancelled'
      task.cancelledAt = now()
      task.error = 'approval-rejected'
      appendLog(task, 'warn', '本地 DSH 控制台已拒绝')
      audit('task-rejected', { taskId: task.id })
      await persist()
      await sendReply(task)
    }
  }

  async function cancelTask(task) {
    if (!task || ['completed', 'failed', 'cancelled', 'timeout'].includes(task.status)) return false
    cancelled.add(task.id)
    task.status = 'cancelled'
    task.cancelledAt = now()
    task.finishedAt = now()
    task.error = 'cancelled'
    appendLog(task, 'warn', '用户取消')
    controllers.get(task.id)?.abort(Object.assign(new Error('cancelled'), { code: 'ABORT_ERR' }))
    audit('task-cancelled', { taskId: task.id })
    await persist()
    return true
  }

  async function retryTask(task) {
    if (!['completed', 'failed', 'cancelled', 'timeout'].includes(task.status)) throw Object.assign(new Error('only terminal tasks can be retried'), { statusCode: 409 })
    const clone = normalizeTask({
      ...task,
      id: makeId('task'),
      source: 'retry',
      sourceMessageId: '',
      status: 'pending',
      createdAt: now(),
      startedAt: 0,
      finishedAt: 0,
      workerId: '',
      leaseUntil: 0,
      progress: 0,
      artifacts: [],
      attempts: [],
      switchProposal: null,
      switchReason: '',
      switchApprovedAt: 0,
      logs: [{ at: now(), level: 'info', text: `从 ${task.id} 重试` }],
      result: '',
      error: '',
      tokens: { source: 'none' },
      reply: task.reply,
    })
    state.tasks.push(clone)
    if (state.tasks.length > config.security.maxTasks) state.tasks = state.tasks.slice(-config.security.maxTasks)
    audit('task-retried', { from: task.id, to: clone.id })
    await persist()
    schedulePump()
    return clone
  }

  async function pairIdentity(qqUserId, code, { group = false } = {}) {
    if (group) throw Object.assign(new Error('group pairing is forbidden'), { statusCode: 403 })
    const pairing = state.pairing
    if (!pairing || !pairing.hash || pairing.expiresAt <= now()) throw Object.assign(new Error('pairing code expired'), { statusCode: 400 })
    if (hashText(String(code)) !== pairing.hash) throw Object.assign(new Error('pairing code invalid'), { statusCode: 403 })
    let identity = state.identities.find((item) => item.qqUserId === String(qqUserId))
    if (!identity) {
      identity = normalizeIdentity({
        qqUserId: String(qqUserId),
        role: hasOwner() ? 'member' : 'owner',
        label: 'QQ 用户',
        createdAt: now(),
        lastSeenAt: now(),
      })
      state.identities.push(identity)
      if (state.identities.length > 200) state.identities = state.identities.slice(-200)
    } else {
      identity.enabled = true
      identity.lastSeenAt = now()
    }
    state.pairing = null
    audit('identity-paired', { qqUserId: maskUserId(String(qqUserId)), role: identity.role })
    await persist()
    return identity
  }

  function extractText(event) {
    if (typeof event?.raw_message === 'string' && event.raw_message.trim()) return event.raw_message.trim()
    if (Array.isArray(event?.message)) return event.message.map((part) => part?.type === 'text' ? part.data?.text || '' : '').join('').trim()
    return typeof event?.message === 'string' ? event.message.trim() : ''
  }

  async function handleQQEvent(event, { mock = false } = {}) {
    if (mock) await qqStatus(true)
    if (!config.qq.enabled) return { status: 403, body: { ok: false, error: 'qq disabled' } }
    if (event?.post_type !== 'message') return { status: 200, body: { ok: true, ignored: 'non-message' } }
    const messageType = event.message_type === 'group' ? 'group' : 'private'
    const messageId = clean(event.message_id, 100)
    const userId = clean(event.user_id, 40)
    if (!messageId || !userId || userId === clean(event.self_id, 40)) return { status: 200, body: { ok: true, ignored: 'missing-identity' } }
    if (messageType === 'group') {
      const groupId = clean(event.group_id, 40)
      if (!config.qq.groupAllowlist.includes(groupId)) {
        audit('qq-group-ignored', { groupIdMasked: groupId ? groupId.slice(0, 2) + '***' : '', userId: maskUserId(userId) })
        await persist()
        return { status: 200, body: { ok: true, ignored: 'group-not-authorized' } }
      }
    }
    const text = extractText(event)
    if (!text) return { status: 200, body: { ok: true, ignored: 'empty-message' } }
    const cloudCommand = config.qqCloud.enabled && text.startsWith(config.qqCloud.commandPrefix)
    // Idempotency boundary: duplicate platform delivery never creates a task.
    // Cloud messages include the user ID so independent users with colliding
    // platform message IDs cannot suppress each other.
    const seenKey = cloudCommand ? `qq-cloud:${userId}:${messageId}` : `qq:${messageId}`
    if (state.seen[seenKey]) {
      if (cloudCommand) return { status: 200, body: { ok: true, duplicate: true, cloud: true } }
      const existing = state.tasks.find((task) => task.sourceMessageId === messageId)
      return { status: 200, body: { ok: true, duplicate: true, task: existing ? taskPublic(existing) : null } }
    }
    state.seen[seenKey] = now()
    const seenEntries = Object.entries(state.seen)
    if (seenEntries.length > config.security.seenLimit) state.seen = Object.fromEntries(seenEntries.slice(-config.security.seenLimit))
    let identity = ownedIdentity(userId)
    if (!identity) {
      const pair = text.match(/^\/(?:pair|绑定)\s+([A-Za-z0-9-]{4,64})$/i)
      if (pair) {
        try {
          identity = await pairIdentity(userId, pair[1], { group: messageType === 'group' })
          const task = normalizeTask({ id: makeId('task'), source: 'qq', sourceMessageId: messageId, title: '配对 QQ 身份', taskType: 'pair', status: 'completed', createdAt: now(), userId, result: identity.role === 'owner' ? '配对成功：owner' : '配对成功：member', reply: { transport: mock ? 'mock' : (config.qq.transport === 'onebot-ws' ? 'onebot-ws' : 'onebot'), messageType, userId, groupId: clean(event.group_id, 40) } })
          state.tasks.push(task)
          await persist()
          await sendReply(task)
          return { status: 200, body: { ok: true, paired: true, role: identity.role } }
        } catch (error) {
          return { status: 403, body: { ok: false, error: clean(error.message, 120) } }
        }
      }
      audit('qq-unauthorized', { userId: maskUserId(userId), messageType })
      await persist()
      return { status: 200, body: { ok: true, ignored: 'unauthorized' } }
    }
    identity.lastSeenAt = now()
    await persist()
    const intent = classifyIntent(text)
    if (intent.kind === 'emergency-stop') {
      if (identity.role !== 'owner') return { status: 200, body: { ok: true, denied: 'owner-only' } }
      const cancelledCount = await applyEmergencyStop(true)
      await sendMockReply({ transport: mock ? 'mock' : (config.qq.transport === 'onebot-ws' ? 'onebot-ws' : 'onebot'), messageType, userId, groupId: clean(event.group_id, 40) }, `[Agent Control] 紧急停止已开启并持久化；已取消/中断 ${cancelledCount} 个任务。`)
      return { status: 200, body: { ok: true, emergencyStop: true, cancelled: cancelledCount } }
    }
    if (intent.kind === 'help') {
      await sendMockReply({ transport: mock ? 'mock' : (config.qq.transport === 'onebot-ws' ? 'onebot-ws' : 'onebot'), messageType, userId, groupId: clean(event.group_id, 40) }, '[Agent Control] 可用：网络状态、Token 用量、记忆检索、任务列表、项目状态、创建受限文件；高风险只进入本地审批。')
      return { status: 200, body: { ok: true, help: true } }
    }
    if (config.emergencyStop) {
      await sendMockReply({ transport: mock ? 'mock' : (config.qq.transport === 'onebot-ws' ? 'onebot-ws' : 'onebot'), messageType, userId, groupId: clean(event.group_id, 40) }, '[Agent Control] 紧急停止开启，未执行。')
      return { status: 200, body: { ok: true, blocked: 'emergency-stop' } }
    }
    // Group chats may only use explicitly public, read-only status commands.
    if (messageType === 'group' && !['network', 'status', 'help'].includes(intent.kind)) {
      await sendMockReply({ transport: mock ? 'mock' : (config.qq.transport === 'onebot-ws' ? 'onebot-ws' : 'onebot'), messageType, userId, groupId: clean(event.group_id, 40) }, '[Agent Control] 群聊仅允许网络/系统状态查询；私人任务请在私聊中发起。')
      return { status: 200, body: { ok: true, denied: 'group-private-command' } }
    }
    if (intent.level >= 2 && identity.role !== 'owner') {
      await sendMockReply({ transport: mock ? 'mock' : (config.qq.transport === 'onebot-ws' ? 'onebot-ws' : 'onebot'), messageType, userId, groupId: clean(event.group_id, 40) }, '[Agent Control] 权限不足：该任务需要 owner。')
      return { status: 200, body: { ok: true, denied: 'owner-required' } }
    }
    if (cloudCommand) {
      if (!qqCloudAdapter) {
        delete state.seen[seenKey]
        await persist()
        const reply = { transport: mock ? 'mock' : (config.qq.transport === 'onebot-ws' ? 'onebot-ws' : 'onebot'), messageType, userId, groupId: clean(event.group_id, 40) }
        await sendMockReply(reply, '[Agent Control] 云端桥接未就绪；未创建本地任务，也未执行云端任务。')
        return { status: 200, body: { ok: true, blocked: 'qq-cloud-not-ready', detail: qqCloudDetail } }
      }
      const cloudResult = await qqCloudAdapter.handleOneBotEvent(event)
      if (cloudResult.status === 'blocked') return { status: 200, body: { ok: true, blocked: 'emergency-stop' } }
      if (cloudResult.status === 'error') {
        delete state.seen[seenKey]
        await persist()
      }
      return { status: 200, body: { ok: true, cloud: cloudResult.status, duplicate: Boolean(cloudResult.duplicate), sourceMessageId: cloudResult.sourceMessageId || messageId, cloudTaskId: cloudResult.cloudTaskId || '', replySent: Boolean(cloudResult.replySent), reason: cloudResult.reason || '' } }
    }
    const result = await createTask({
      source: 'qq', messageId, identity, intent, rawText: text,
      reply: { transport: mock ? 'mock' : (config.qq.transport === 'onebot-ws' ? 'onebot-ws' : 'onebot'), messageType, userId, groupId: clean(event.group_id, 40) },
    })
    if (result.duplicate) return { status: 200, body: { ok: true, duplicate: true, task: taskPublic(result.task) } }
    if (result.task.status === 'awaiting_approval') {
      await sendMockReply(result.task.reply, `[Agent Control] ${result.task.id}\n任务需要本地 DSH 控制台审批；QQ 消息不能批准高风险操作。`)
    } else if (result.task.status === 'awaiting_agent_approval') {
      await sendReply(result.task)
    } else if ((result.task.agentId === 'codex' || result.task.agentId === 'claude') && result.task.status === 'pending') {
      const worker = selectWorker(state.workers, result.task)
      const agentLabel = result.task.agentId === 'claude' ? 'Claude Code' : 'Codex'
      const text = worker
        ? `[Agent Control] ${result.task.id}\n已接收只读 ${agentLabel} 分析任务，等待 Worker ${worker.name} 领取。报告完成后会单独回复。`
        : `[Agent Control] ${result.task.id}\n已接收只读 ${agentLabel} 分析任务；当前没有可用的 ${agentLabel} Worker，任务已持久化排队。请启动 Portable Worker。`
      await sendMockReply(result.task.reply, text)
    } else if (result.task.status === 'failed') {
      await sendMockReply(result.task.reply, `[Agent Control] ${result.task.id}\n任务未创建/未执行：${result.task.error || 'unknown'}`)
    }
    return { status: 200, body: { ok: true, task: taskPublic(result.task), awaitingApproval: result.task.status === 'awaiting_approval' } }
  }

  async function sendMockReply(reply, text) {
    if (!reply) return
    if (reply.transport === 'mock') {
      state.outbox.push({ at: now(), messageType: reply.messageType, userId: reply.userId, groupId: reply.groupId, text })
      if (state.outbox.length > 100) state.outbox = state.outbox.slice(-100)
      await persist()
      return
    }
    const action = reply.messageType === 'group' ? 'send_group_msg' : 'send_private_msg'
    const payload = reply.messageType === 'group' ? { group_id: reply.groupId, message: text } : { user_id: reply.userId, message: text }
    try {
      await sendOneBotAction(action, payload)
    } catch (error) { audit('qq-send-failed', { error: clean(error?.message, 120) }); await persist() }
  }

  async function pairingCode() {
    const code = randomBytes(4).toString('hex').toUpperCase()
    state.pairing = { hash: hashText(code), createdAt: now(), expiresAt: now() + config.pairing.ttlMs }
    audit('pairing-created', { expiresAt: state.pairing.expiresAt })
    await persist()
    return { code, expiresAt: state.pairing.expiresAt }
  }

  function createInstallPlan(worker, provisioning) {
    if (!provisioning?.plan) return null
    const existing = state.installPlans.find((plan) => plan.workerId === worker.id && plan.agentId === provisioning.plan.agentId && plan.status === 'awaiting_approval')
    if (existing) return existing
    const plan = {
      id: makeId('install'),
      workerId: worker.id,
      workerName: worker.name,
      agentId: provisioning.plan.agentId,
      version: worker.platform === 'linux' && provisioning.plan.agentId === 'codex' ? '0.167.0' : provisioning.plan.version,
      source: worker.platform === 'linux' && provisioning.plan.agentId === 'codex' ? 'Official npm registry: @openai/codex@0.167.0' : provisioning.plan.source,
      permission: provisioning.plan.permission,
      steps: worker.platform === 'linux' && provisioning.plan.agentId === 'codex'
        ? ['Review official npm package/version', 'Approve user-level npm install', 'Install into ~/.local', 'Verify codex --version', 'Complete login manually; never copy Windows credentials']
        : provisioning.plan.steps,
      status: 'awaiting_approval',
      createdAt: now(),
      approvedAt: 0,
    }
    state.installPlans.push(plan)
    if (state.installPlans.length > 100) state.installPlans = state.installPlans.slice(-100)
    audit('install-plan-created', { planId: plan.id, workerId: worker.id, agentId: plan.agentId })
    return plan
  }

  function workerFromRequest(req) {
    const auth = String(req.headers?.authorization || '')
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
    if (!token) return null
    const hash = hashText(token)
    return state.workers.find((worker) => {
      if (!worker.tokenHash || worker.tokenHash.length !== hash.length || worker.revokedAt) return false
      try { return timingSafeEqual(Buffer.from(worker.tokenHash), Buffer.from(hash)) } catch { return false }
    }) || null
  }

  function reclaimExpiredLeases() {
    let changed = false
    for (const task of state.tasks) {
      if ((task.status === 'assigned' || task.status === 'running') && task.leaseUntil && task.leaseUntil < now() && ['codex', 'claude'].includes(task.agentId)) {
        task.status = 'pending'
        task.workerId = ''
        task.leaseUntil = 0
        task.logs.push({ at: now(), level: 'warn', text: 'Worker 租约过期，只读任务重新排队。' })
        changed = true
      }
    }
    return changed
  }

  async function bootstrapWorker() {
    const token = randomBytes(18).toString('hex')
    state.workerBootstrap = { hash: hashText(token), expiresAt: now() + 15 * 60 * 1000 }
    audit('worker-bootstrap-created', { expiresAt: state.workerBootstrap.expiresAt })
    await persist()
    return {
      token,
      expiresAt: state.workerBootstrap.expiresAt,
      command: `node D:\\dsh\\plugins\\the-one-agent-control\\worker\\worker.mjs --control ${origin}/the-one-agent-control --bootstrap-token ${token} --name "Windows Worker" --project D:\\dsh`,
    }
  }

  async function registerWorker(body) {
    const bootstrap = state.workerBootstrap
    if (!bootstrap || bootstrap.expiresAt <= now() || hashText(String(body.bootstrapToken || '')) !== bootstrap.hash) {
      throw Object.assign(new Error('invalid or expired worker bootstrap token'), { statusCode: 403 })
    }
    if (Number(body.protocolVersion) !== PROTOCOL_VERSION) {
      throw Object.assign(new Error(`unsupported worker protocol version (expected ${PROTOCOL_VERSION})`), { statusCode: 426 })
    }
    const allowedProjects = (Array.isArray(body.projectPaths) ? body.projectPaths : [])
      .filter((candidate) => config.security.allowedProjects.some((allowed) => samePath(allowed, candidate)))
    if (!allowedProjects.length) throw Object.assign(new Error('worker has no authorized project path'), { statusCode: 403 })
    const token = randomBytes(32).toString('hex')
    const workerId = `worker-${randomBytes(6).toString('hex')}`
    const worker = normalizeWorker({
      id: workerId,
      name: body.name || 'Windows Worker',
      version: body.version || '1.2.0',
      protocolVersion: body.protocolVersion || PROTOCOL_VERSION,
      platform: body.platform,
      arch: body.arch,
      os: body.os,
      status: 'online',
      capabilities: body.capabilities || [],
      agents: body.agents || {},
      agentsStatus: Object.values(body.agents || {}),
      projectPaths: allowedProjects,
      resources: body.resources || {},
      lastHeartbeatAt: now(),
      connectedAt: now(),
      tokenHash: hashText(token),
    })
    const existing = state.workers.find((candidate) => candidate.id === worker.id)
    if (existing) Object.assign(existing, worker)
    else state.workers.push(worker)
    const provisioning = planProvisioning({ agents: body.agents || {} }, 'codex')
    if (provisioning.status !== 'ready') {
      worker.lastError = provisioning.reason
      const plan = createInstallPlan(worker, provisioning)
      worker.status = provisioning.status === 'awaiting_auth' ? 'error' : 'provisioning'
      if (plan) worker.installPlanId = plan.id
    } else {
      worker.status = 'ready'
    }
    state.workerBootstrap = null
    updateAgentHealthFromWorkers()
    audit('worker-registered', { workerId, name: worker.name, codexStatus: provisioning.status, projects: allowedProjects })
    await persist()
    return { workerId, workerToken: token, protocolVersion: PROTOCOL_VERSION, provisioning }
  }

  async function workerHeartbeat(worker, body) {
    const status = ['online', 'provisioning', 'ready', 'busy', 'error', 'updating'].includes(body.status) ? body.status : worker.status
    worker.status = status
    worker.name = clean(body.name, 80) || worker.name
    worker.version = clean(body.version, 30) || worker.version
    worker.capabilities = Array.isArray(body.capabilities) ? body.capabilities.map((item) => clean(item, 60)).slice(0, 40) : worker.capabilities
    worker.agents = body.agents && typeof body.agents === 'object' ? body.agents : worker.agents
    worker.agentsStatus = Array.isArray(body.agentsStatus) ? body.agentsStatus.slice(0, 20) : worker.agentsStatus
    worker.projectPaths = Array.isArray(body.projectPaths) ? body.projectPaths.filter((path) => config.security.allowedProjects.some((allowed) => samePath(allowed, path))) : worker.projectPaths
    worker.resources = body.resources && typeof body.resources === 'object' ? { ...worker.resources, ...body.resources } : worker.resources
    worker.currentTaskId = clean(body.currentTaskId, 100)
    worker.lastHeartbeatAt = now()
    worker.lastError = ''
    for (const plan of state.installPlans) {
      if (plan.workerId === worker.id && plan.status === 'awaiting_approval' && plan.agentId === 'codex' && worker.platform === 'linux') {
        plan.version = '0.167.0'
        plan.source = 'Official npm registry: @openai/codex@0.167.0'
      }
      if (plan.workerId === worker.id && plan.status === 'installed-awaiting-auth' && worker.agents?.codex?.authenticated) {
        plan.status = 'ready'
        plan.finishedAt = now()
      }
    }
    updateAgentHealthFromWorkers()
    const accepted = planProvisioning({ agents: worker.agents }, 'codex')
    if (accepted.status === 'ready') worker.status = body.status === 'busy' ? 'busy' : 'ready'
    const running = state.tasks.find((task) => task.id === worker.currentTaskId && task.workerId === worker.id && (task.status === 'assigned' || task.status === 'running'))
    if (running && running.status !== 'cancelled') {
      running.leaseUntil = now() + 5 * 60 * 1000
    }
    let cancelTaskId = ''
    const activeId = worker.currentTaskId || running?.id || ''
    const cancelledTask = activeId ? state.tasks.find((task) => task.id === activeId && task.status === 'cancelled') : null
    if (cancelledTask) cancelTaskId = cancelledTask.id
    await persist()
    return { ok: true, protocolVersion: PROTOCOL_VERSION, cancelTaskId, provisioning: accepted }
  }

  async function claimTask(worker) {
    reclaimExpiredLeases()
    if (config.emergencyStop) return { task: null, blocked: 'emergency-stop' }
    if (!workerIsOnline(worker)) return { task: null, offline: true }
    if (worker.status === 'busy') return { task: null, busy: true }
    if (worker.currentTaskId && state.tasks.some((task) => task.id === worker.currentTaskId && ['assigned', 'running'].includes(task.status))) {
      return { task: null, busy: true }
    }
    const candidates = state.tasks.filter((task) => (task.status === 'pending' || task.status === 'waiting-for-worker') && (task.taskType === 'codex-review' || task.taskType === 'claude-review'))
    let task = candidates.find((candidate) => (!candidate.requestedWorkerId || candidate.requestedWorkerId === worker.id) && workerCanRun(worker, candidate))
    if (!task) task = state.tasks.find((candidate) => candidate.status === 'pending' && candidate.taskType === 'agent-install' && candidate.requestedWorkerId === worker.id)
    if (!task) return { task: null }
    task.workerId = worker.id
    task.status = 'assigned'
    task.leaseUntil = now() + 15 * 60 * 1000
    task.progress = Math.max(5, task.progress)
    appendLog(task, 'info', `Worker ${worker.name} 领取任务`)
    worker.currentTaskId = task.id
    worker.status = 'busy'
    audit('task-assigned', { taskId: task.id, workerId: worker.id })
    await persist()
    return {
      task: {
        id: task.id,
        agentId: task.agentId,
        taskType: task.taskType,
        projectPath: task.projectPath,
        prompt: task.prompt,
        requiredCapabilities: task.requiredCapabilities,
        createdAt: task.createdAt,
      },
    }
  }

  async function workerStart(worker, taskId) {
    const task = state.tasks.find((candidate) => candidate.id === taskId)
    if (!task || task.workerId !== worker.id) throw Object.assign(new Error('task not assigned to worker'), { statusCode: 409 })
    if (config.emergencyStop) {
      task.status = 'cancelled'
      task.error = 'emergency-stop'
      task.finishedAt = now()
      appendLog(task, 'warn', '紧急停止：拒绝 Worker 启动')
      await persist()
      return { ok: true, cancelled: true, emergencyStop: true }
    }
    if (!task.leaseUntil || task.leaseUntil <= now()) {
      task.status = 'pending'
      task.workerId = ''
      task.leaseUntil = 0
      appendLog(task, 'warn', 'Worker 启动时租约已过期；任务重新排队')
      await persist()
      return { ok: false, expired: true }
    }
    if (task.status === 'cancelled') return { ok: true, cancelled: true }
    if (['completed', 'failed', 'timeout'].includes(task.status)) return { ok: true, terminal: true }
    task.status = 'running'
    task.startedAt = now()
    task.progress = Math.max(10, task.progress)
    appendLog(task, 'info', `Worker ${worker.name} 开始执行只读 Agent 任务`)
    worker.currentTaskId = task.id
    worker.status = 'busy'
    await persist()
    return { ok: true }
  }

  async function workerLog(worker, lines) {
    for (const line of Array.isArray(lines) ? lines.slice(0, 100) : []) {
      const task = state.tasks.find((candidate) => candidate.id === line.taskId && candidate.workerId === worker.id)
      if (!task) continue
      appendLog(task, clean(line.level, 10) || 'info', line.text)
      task.progress = Math.min(95, (task.progress || 0) + 1)
    }
    await persist()
  }

  async function workerResult(worker, body) {
    const task = state.tasks.find((candidate) => candidate.id === clean(body.taskId, 100))
    if (!task) throw Object.assign(new Error('task not found'), { statusCode: 404 })
    if (task.workerId !== worker.id) throw Object.assign(new Error('task not assigned to this worker'), { statusCode: 409 })
    if (['completed', 'failed', 'timeout', 'awaiting_auth', 'awaiting_agent_approval'].includes(task.status)) {
      worker.currentTaskId = ''
      worker.status = 'ready'
      await persist()
      return { ok: true, duplicate: true, status: task.status }
    }
    worker.currentTaskId = ''
    worker.status = 'ready'
    if (task.status === 'cancelled') {
      await persist()
      return { ok: true, ignored: 'cancelled' }
    }
    const incoming = ['completed', 'failed', 'timeout', 'awaiting_auth'].includes(body.status) ? body.status : 'failed'
    const resultText = cleanText(body.result, 12000)
    const failureStatus = incoming === 'failed' ? classifyAgentFailure(body.errorCode, resultText) : ''
    task.attempts = Array.isArray(task.attempts) ? task.attempts : []
    task.attempts.push({
      agentId: task.agentId,
      workerId: worker.id,
      startedAt: task.startedAt || 0,
      finishedAt: now(),
      exitCode: body.exitCode ?? null,
      errorCode: clean(body.errorCode, 120),
      report: Array.isArray(body.artifacts) ? clean(body.artifacts[0], 500) : '',
    })
    if (task.attempts.length > 20) task.attempts = task.attempts.slice(-20)
    if (incoming === 'failed') {
      const alternate = alternateAgentFor(task.agentId)
      const alternateReady = alternate && (state.agentHealth[alternate]?.status === 'ready' || Boolean(worker.agents?.[alternate]?.installed && worker.agents?.[alternate]?.authenticated))
      setAgentHealth(task.agentId, failureStatus === 'rate-limited' ? 'rate-limited' : failureStatus === 'awaiting-auth' ? 'awaiting-auth' : 'degraded', resultText.slice(0, 400), 'worker-result')
      if (failureStatus === 'rate-limited' && alternate && alternateReady && task.requestedAgent === task.agentId) {
        task.status = 'awaiting_agent_approval'
        task.error = `${task.agentId}-rate-limited`
        task.result = resultText
        task.switchReason = `${task.agentId} reported rate-limited/usage limit; no automatic switch`
        task.switchProposal = { from: task.agentId, to: alternate, reason: task.switchReason, costNote: alternate === 'claude' ? 'Claude Code uses the user Claude account; external usage/cost is reported by Claude CLI when available.' : 'Codex uses the user ChatGPT account; external usage is unavailable in Model Hub.', createdAt: now() }
        task.finishedAt = 0
        task.leaseUntil = 0
        task.workerId = ''
        appendLog(task, 'warn', `Agent ${task.agentId} 受限；等待用户批准切换到 ${alternate}`)
        audit('agent-switch-proposed', { taskId: task.id, from: task.agentId, to: alternate })
        await persist()
        await sendReply(task)
        return { ok: true, status: task.status, awaitingAgentApproval: true }
      }
    } else if (incoming === 'completed') {
      setAgentHealth(task.agentId, 'ready', 'recent real invocation completed', 'worker-result')
    }
    task.status = incoming
    task.result = resultText
    task.artifacts = Array.isArray(body.artifacts) ? body.artifacts.map((item) => clean(item, 500)).slice(0, 20) : task.artifacts
    task.externalUsage = clean(body.externalUsage, 200) || 'external Agent usage unavailable'
    task.error = incoming === 'completed' ? '' : (incoming === 'failed' && failureStatus === 'rate-limited' ? `${task.agentId}-rate-limited` : clean(body.errorCode, 300))
    task.progress = incoming === 'completed' ? 100 : task.progress
    task.finishedAt = now()
    task.leaseUntil = 0
    appendLog(task, incoming === 'completed' ? 'info' : 'error', `Worker 回报：${incoming}${task.error ? ` (${task.error})` : ''}`)
    if (body.authRequired) task.status = 'awaiting_auth'
    if (task.taskType === 'agent-install') {
      const plan = state.installPlans.find((candidate) => candidate.id === task.installPlanId)
      if (plan) {
        plan.status = incoming === 'completed' ? 'installed-awaiting-auth' : 'failed'
        plan.result = task.result
        plan.finishedAt = now()
        plan.error = task.error
      }
    }
    if (body.errorCode === 'codex-missing') {
      const plan = createInstallPlan(worker, planProvisioning({ agents: worker.agents }, 'codex'))
      if (plan) task.installPlanId = plan.id
    }
    audit('task-worker-result', { taskId: task.id, workerId: worker.id, status: task.status, externalUsage: task.externalUsage })
    await persist()
    if (task.status === 'awaiting_auth' || task.status === 'failed' || task.status === 'completed' || task.status === 'timeout') await sendReply(task)
    return { ok: true, status: task.status }
  }

  async function revokeWorker(workerId) {
    const worker = state.workers.find((candidate) => candidate.id === workerId)
    if (!worker) throw Object.assign(new Error('worker not found'), { statusCode: 404 })
    worker.revokedAt = now()
    worker.status = 'offline'
    worker.tokenHash = ''
    worker.currentTaskId = ''
    worker.lastError = 'revoked'
    for (const task of state.tasks) {
      if (task.workerId === worker.id && ['assigned', 'running'].includes(task.status)) {
        task.status = 'failed'
        task.error = 'worker-revoked'
        task.finishedAt = now()
        appendLog(task, 'error', 'Worker 授权已撤销；任务终止')
      }
    }
    audit('worker-revoked', { workerId })
    await persist()
    return { ok: true, workerId }
  }

  async function rotateWorkerToken(worker) {
    const token = randomBytes(32).toString('hex')
    worker.tokenHash = hashText(token)
    worker.revokedAt = 0
    audit('worker-token-rotated', { workerId: worker.id })
    await persist()
    return { ok: true, workerId: worker.id, workerToken: token, protocolVersion: PROTOCOL_VERSION }
  }

  async function routeWorkerRevoke(req, res) {
    await init
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readBody(req)
    sendJson(res, 200, await revokeWorker(clean(body.workerId || body.id, 100)))
  }

  async function routeWorkerRotate(req, res) {
    await init
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readBody(req)
    const self = workerFromRequest(req)
    if (self) return sendJson(res, 200, await rotateWorkerToken(self))
    const worker = state.workers.find((candidate) => candidate.id === clean(body.workerId || body.id, 100))
    if (!worker) return sendJson(res, 404, { ok: false, error: 'worker not found' })
    sendJson(res, 200, await rotateWorkerToken(worker))
  }

  async function startWorkerGateway() {
    if (!config.workerGateway?.enabled || workerGatewayServer) return null
    const host = config.workerGateway.host || '127.0.0.1'
    const loopbackHost = /^(127\.0\.0\.1|localhost|::1)$/i.test(host)
    const cert = config.workerGateway.tlsCert ? await fs.readFile(config.workerGateway.tlsCert, 'utf8').catch(() => '') : ''
    const key = config.workerGateway.tlsKey ? await fs.readFile(config.workerGateway.tlsKey, 'utf8').catch(() => '') : ''
    if (!loopbackHost && (!cert || !key)) {
      ctx.logger?.warn?.('agent-control: refusing non-loopback worker gateway without TLS cert/key')
      return null
    }
    const handlers = new Map([
      ['/workers/register', routeWorkerRegister],
      ['/workers/heartbeat', routeWorkerHeartbeat],
      ['/workers/claim', routeWorkerClaim],
      ['/workers/start', routeWorkerStart],
      ['/workers/log', routeWorkerLog],
      ['/workers/result', routeWorkerResult],
      ['/workers/rotate', routeWorkerRotate],
    ])
    const handler = async (req, res) => {
      try {
        if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'worker gateway POST only' })
        const url = new URL(req.url || '/', `http://${req.headers.host || host}`)
        let pathname = url.pathname
        if (pathname.startsWith(API_BASE)) pathname = pathname.slice(API_BASE.length)
        const route = handlers.get(pathname)
        if (!route) return sendJson(res, 404, { ok: false, error: 'worker gateway route not found' })
        if (pathname === '/workers/rotate' && !workerFromRequest(req)) return sendJson(res, 403, { ok: false, error: 'worker authentication required for rotation' })
        await route(req, res)
      } catch (error) {
        sendJson(res, error.statusCode || 500, { ok: false, error: clean(error.message, 240) })
      }
    }
    workerGatewayServer = cert && key ? https.createServer({ cert, key }, handler) : http.createServer(handler)
    await new Promise((resolveListen, rejectListen) => {
      workerGatewayServer.once('error', rejectListen)
      workerGatewayServer.listen(config.workerGateway.port, host, () => resolveListen())
    })
    workerGatewayServer.on('error', (error) => ctx.logger?.warn?.('agent-control: worker gateway error', error))
    audit('worker-gateway-started', { host, port: config.workerGateway.port, tls: Boolean(cert && key) })
    ctx.logger?.info?.(`agent-control: worker gateway ${cert && key ? 'https' : 'http'}://${host}:${config.workerGateway.port}`)
    return { host, port: config.workerGateway.port, tls: Boolean(cert && key) }
  }

  function stopWorkerGateway() {
    if (!workerGatewayServer) return
    try { workerGatewayServer.close() } catch { /* ignore */ }
    workerGatewayServer = null
  }

  async function routeWorkerBootstrap(req, res) {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const result = await bootstrapWorker()
    sendJson(res, 200, { ok: true, ...result })
  }

  async function routeWorkerRegister(req, res) {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readBody(req)
    sendJson(res, 200, { ok: true, ...(await registerWorker(body)) })
  }

  async function routeWorkerHeartbeat(req, res) {
    const worker = workerFromRequest(req)
    if (!worker) return sendJson(res, 403, { ok: false, error: 'invalid worker token' })
    const body = await readBody(req)
    sendJson(res, 200, await workerHeartbeat(worker, body))
  }

  async function routeWorkerClaim(req, res) {
    const worker = workerFromRequest(req)
    if (!worker) return sendJson(res, 403, { ok: false, error: 'invalid worker token' })
    await readBody(req)
    sendJson(res, 200, { ok: true, ...(await claimTask(worker)) })
  }

  async function routeWorkerStart(req, res) {
    const worker = workerFromRequest(req)
    if (!worker) return sendJson(res, 403, { ok: false, error: 'invalid worker token' })
    const body = await readBody(req)
    sendJson(res, 200, { ok: true, ...(await workerStart(worker, clean(body.taskId, 100))) })
  }

  async function routeWorkerLog(req, res) {
    const worker = workerFromRequest(req)
    if (!worker) return sendJson(res, 403, { ok: false, error: 'invalid worker token' })
    const body = await readBody(req)
    await workerLog(worker, body.lines)
    sendJson(res, 200, { ok: true })
  }

  async function routeWorkerResult(req, res) {
    const worker = workerFromRequest(req)
    if (!worker) return sendJson(res, 403, { ok: false, error: 'invalid worker token' })
    const body = await readBody(req)
    sendJson(res, 200, { ok: true, ...(await workerResult(worker, body)) })
  }

  async function routeInstallPlans(req, res) {
    if (req.method === 'GET') return sendJson(res, 200, { ok: true, plans: state.installPlans.slice(-50).reverse() })
    const body = await readBody(req)
    const plan = state.installPlans.find((candidate) => candidate.id === clean(body.id, 100))
    if (!plan) return sendJson(res, 404, { ok: false, error: 'install plan not found' })
    if (body.action === 'approve') {
      if (body.confirm !== true) return sendJson(res, 400, { ok: false, error: 'confirmation required' })
      if (plan.status !== 'awaiting_approval') return sendJson(res, 409, { ok: false, error: `install plan is ${plan.status}` })
      plan.status = 'approved-awaiting-worker'
      plan.approvedAt = now()
      const installTask = normalizeTask({
        id: makeId('task'),
        source: 'provision',
        title: `安装 Agent ${plan.agentId}`,
        taskType: 'agent-install',
        status: 'pending',
        requiredLevel: 2,
        agentId: plan.agentId,
        requestedAgent: plan.agentId,
        requestedWorkerId: plan.workerId,
        workerId: '',
        prompt: plan.version,
        installPlanId: plan.id,
        logs: [{ at: now(), level: 'info', text: `本地批准安装 ${plan.agentId} ${plan.version}；等待 Worker` }],
      })
      state.tasks.push(installTask)
      if (state.tasks.length > config.security.maxTasks) state.tasks = state.tasks.slice(-config.security.maxTasks)
      audit('install-plan-approved', { planId: plan.id, agentId: plan.agentId, taskId: installTask.id })
    } else if (body.action === 'reject') {
      plan.status = 'rejected'
      plan.rejectedAt = now()
      audit('install-plan-rejected', { planId: plan.id })
    } else if (body.action === 'retry') {
      plan.status = 'awaiting_approval'
      plan.error = ''
      plan.result = ''
      plan.approvedAt = 0
      audit('install-plan-retry', { planId: plan.id })
    } else {
      return sendJson(res, 400, { ok: false, error: 'unknown install action' })
    }
    await persist()
    sendJson(res, 200, { ok: true, plan })
  }


  const routes = [
    ['/state', async (req, res) => {
      await init
      await qqStatus()
      sendJson(res, 200, publicState())
    }],
    ['/health', async (req, res) => {
      await init
      sendJson(res, 200, { ok: true, version: VERSION, loaded, localDevice: localDevice ? { id: localDevice.id, name: localDevice.name, os: localDevice.os } : null, qq: await qqStatus(), tasks: state.tasks.length, workers: state.workers.length })
    }],
    ['/qq-cloud/poll', async (req, res) => {
      await init
      if (!config.qqCloud.enabled || !qqCloudAdapter) return sendJson(res, 404, { ok: false, error: 'qq cloud adapter is not enabled' })
      const result = await pollQqCloud()
      sendJson(res, 200, { ok: true, qqCloud: qqCloudDetail, ...result })
    }],
    ['/workers/bootstrap', routeWorkerBootstrap],
    ['/workers/register', routeWorkerRegister],
    ['/workers/heartbeat', routeWorkerHeartbeat],
    ['/workers/claim', routeWorkerClaim],
    ['/workers/start', routeWorkerStart],
    ['/workers/log', routeWorkerLog],
    ['/workers/result', routeWorkerResult],
    ['/workers/install', routeInstallPlans],
    ['/workers/revoke', routeWorkerRevoke],
    ['/workers/rotate', routeWorkerRotate],
    ['/tasks', async (req, res) => {
      await init
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      const id = url.searchParams.get('id')
      if (id) {
        const task = state.tasks.find((candidate) => candidate.id === id)
        if (!task) return sendJson(res, 404, { ok: false, error: 'task not found' })
        return sendJson(res, 200, { ok: true, task: { ...taskPublic(task, { detail: true }), userIdMasked: maskUserId(task.userId) } })
      }
      sendJson(res, 200, { ok: true, tasks: state.tasks.slice().reverse().slice(0, 200).map((task) => taskPublic(task)) })
    }],
    ['/tasks/submit', async (req, res) => {
      await init
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
      const body = await readBody(req)
      const text = clean(body.text, 8000)
      if (!text) return sendJson(res, 400, { ok: false, error: 'text required' })
      const identity = state.identities.find((item) => item.role === 'owner' && item.enabled)
      if (!identity) return sendJson(res, 403, { ok: false, error: 'no active owner identity' })
      const intent = classifyIntent(text)
      if (body.project && (intent.kind === 'codex-review' || intent.kind === 'claude-review')) {
        intent.args = { ...(intent.args || {}), project: clean(body.project, 500) }
      }
      const result = await createTask({
        source: 'local',
        messageId: `local-${randomBytes(6).toString('hex')}`,
        identity,
        intent,
        rawText: text,
        reply: null,
        requestedWorkerId: clean(body.workerId, 100),
      })
      sendJson(res, 200, { ok: true, task: taskPublic(result.task, { detail: true }) })
    }],
    ['/tasks/action', async (req, res) => {
      await init
      const body = await readBody(req)
      const task = state.tasks.find((candidate) => candidate.id === clean(body.id, 100))
      if (!task) return sendJson(res, 404, { ok: false, error: 'task not found' })
      if (body.action === 'cancel') {
        await cancelTask(task)
        return sendJson(res, 200, { ok: true, task: taskPublic(task) })
      }
      if (body.action === 'retry') {
        const clone = await retryTask(task)
        return sendJson(res, 200, { ok: true, task: taskPublic(clone) })
      }
      if (body.action === 'resend') {
        if (!task.reply) return sendJson(res, 400, { ok: false, error: 'task has no reply target' })
        if (task.outbound?.status === 'sent') return sendJson(res, 409, { ok: false, error: 'reply already sent; refusing automatic duplicate' })
        await sendReply(task)
        return sendJson(res, 200, { ok: true, task: taskPublic(task, { detail: true }) })
      }
      if (body.action === 'approve' || body.action === 'reject') {
        if (body.confirm !== true) return sendJson(res, 400, { ok: false, error: 'confirmation required' })
        await approveTask(task, body.action === 'approve')
        return sendJson(res, 200, { ok: true, task: taskPublic(task) })
      }
      if (body.action === 'approve-switch' || body.action === 'reject-switch') {
        if (body.confirm !== true) return sendJson(res, 400, { ok: false, error: 'confirmation required' })
        await approveAgentSwitch(task, body.action === 'approve-switch')
        return sendJson(res, 200, { ok: true, task: taskPublic(task) })
      }
      return sendJson(res, 400, { ok: false, error: 'unknown task action' })
    }],
    ['/pairing', async (req, res) => {
      await init
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
      if (hasOwner()) return sendJson(res, 409, { ok: false, error: 'owner already paired; revoke it before pairing another owner' })
      const code = await pairingCode()
      sendJson(res, 200, { ok: true, ...code, instruction: '在 QQ 私聊发送 /pair <code>；不要发到群聊。' })
    }],
    ['/identities', async (req, res) => {
      await init
      if (req.method === 'GET') return sendJson(res, 200, { ok: true, identities: state.identities.map((identity) => ({ ...identity, qqUserId: maskUserId(identity.qqUserId) })) })
      const body = await readBody(req)
      const identity = state.identities.find((item) => item.qqUserId === clean(body.qqUserId, 40) || item.id === clean(body.id, 100))
      if (!identity) return sendJson(res, 404, { ok: false, error: 'identity not found' })
      if (body.action === 'revoke') {
        identity.enabled = false
        audit('identity-revoked', { qqUserId: maskUserId(identity.qqUserId) })
        await persist()
        return sendJson(res, 200, { ok: true })
      }
      if (body.action === 'role' && (body.role === 'owner' || body.role === 'member')) {
        identity.role = body.role
        audit('identity-role', { qqUserId: maskUserId(identity.qqUserId), role: body.role })
        await persist()
        return sendJson(res, 200, { ok: true, identity: { ...identity, qqUserId: maskUserId(identity.qqUserId) } })
      }
      sendJson(res, 400, { ok: false, error: 'unknown identity action' })
    }],
    ['/devices', async (req, res) => {
      await init
      if (req.method === 'GET') return sendJson(res, 200, { ok: true, devices: state.devices })
      const body = await readBody(req)
      if (body.action === 'register') {
        const name = clean(body.name, 60)
        if (!name) return sendJson(res, 400, { ok: false, error: 'device name required' })
        const device = normalizeDevice({ id: makeId('device'), name, type: clean(body.type, 30) || 'remote', os: clean(body.os, 80), connection: 'offline', lastHeartbeatAt: 0, authorization: 'read-only', capabilities: [] })
        state.devices.push(device)
        audit('device-registered', { deviceId: device.id, name })
        await persist()
        return sendJson(res, 200, { ok: true, device })
      }
      sendJson(res, 400, { ok: false, error: 'unsupported device action' })
    }],
    ['/approvals', async (req, res) => {
      await init
      const pending = state.tasks.filter((task) => task.status === 'awaiting_approval').map((task) => taskPublic(task, { detail: true }))
      sendJson(res, 200, { ok: true, approvals: pending })
    }],
    ['/emergency', async (req, res) => {
      await init
      const body = await readBody(req)
      if (body.confirm !== true) return sendJson(res, 400, { ok: false, error: 'confirmation required' })
      const cancelledCount = await applyEmergencyStop(body.enabled === true)
      sendJson(res, 200, { ok: true, emergencyStop: config.emergencyStop, cancelled: cancelledCount })
    }],
    ['/config', async (req, res) => {
      await init
      if (req.method === 'GET') return sendJson(res, 200, { ok: true, config })
      const body = await readBody(req)
      const incoming = body.config && typeof body.config === 'object' ? body.config : {}
      const previousQqCloud = JSON.stringify(config.qqCloud)
      config = normalizeConfig({
        ...config,
        ...incoming,
        emergencyStop: config.emergencyStop,
        qq: { ...config.qq, ...(incoming.qq && typeof incoming.qq === 'object' ? incoming.qq : {}) },
        pairing: { ...config.pairing, ...(incoming.pairing && typeof incoming.pairing === 'object' ? incoming.pairing : {}) },
        qqCloud: { ...config.qqCloud, ...(incoming.qqCloud && typeof incoming.qqCloud === 'object' ? incoming.qqCloud : {}) },
        workerGateway: { ...config.workerGateway, ...(incoming.workerGateway && typeof incoming.workerGateway === 'object' ? incoming.workerGateway : {}) },
        security: { ...config.security, ...(incoming.security && typeof incoming.security === 'object' ? incoming.security : {}) },
        services: { ...config.services, ...(incoming.services && typeof incoming.services === 'object' ? incoming.services : {}) },
        device: { ...config.device, ...(incoming.device && typeof incoming.device === 'object' ? incoming.device : {}) },
      })
      const reconfigureQqCloud = JSON.stringify(config.qqCloud) !== previousQqCloud
      if (reconfigureQqCloud) qqCloudAdapter?.stopAccepting()
      await persistConfig()
      await ensureAllowedRoots()
      stopWorkerGateway()
      if (config.workerGateway?.enabled) void startWorkerGateway().catch((error) => ctx.logger?.warn?.('agent-control: worker gateway restart failed', error))
      if (reconfigureQqCloud) await setupQqCloud()
      if (config.qq.transport === 'onebot-ws' && config.qq.enabled) void connectQQSocket(true)
      else if (qqSocket) {
        try { qqSocket.close() } catch { /* ignore */ }
        qqSocket = null
        qqConnected = false
        qqStatusCache = { at: 0, value: null }
      }
      sendJson(res, 200, { ok: true, config })
    }],
    ['/qq/event', async (req, res) => {
      await init
      const token = process.env[config.qq.accessTokenEnv] || ''
      const auth = String(req.headers?.authorization || '')
      if (!isLoopback(req)) return sendJson(res, 403, { ok: false, error: 'loopback only' })
      if (!token) return sendJson(res, 403, { ok: false, error: `OneBot ingress requires ${config.qq.accessTokenEnv} (never stored in config)` })
      if (!safeEqualText(auth, `Bearer ${token}`)) return sendJson(res, 403, { ok: false, error: 'invalid token' })
      const body = await readBody(req)
      const result = await handleQQEvent(body, { mock: false })
      if (result.status === 200) await persist()
      sendJson(res, result.status, result.body)
    }],
    ['/mock/qq/event', async (req, res) => {
      await init
      if (!isLoopback(req)) return sendJson(res, 403, { ok: false, error: 'loopback only' })
      if (config.qq.transport !== 'mock') return sendJson(res, 403, { ok: false, error: 'mock transport is not enabled' })
      const body = await readBody(req)
      const result = await handleQQEvent(body, { mock: true })
      if (result.status === 200) await persist()
      sendJson(res, result.status, result.body)
    }],
    ['/mock/outbox', async (req, res) => {
      await init
      if (config.qq.transport !== 'mock') return sendJson(res, 403, { ok: false, error: 'mock transport is not enabled' })
      sendJson(res, 200, { ok: true, outbox: state.outbox.slice(-50) })
    }],
    ['/backup', async (req, res) => {
      await init
      if (req.method === 'GET') return sendJson(res, 200, { ok: true, backups: (await listBackups()).map((file) => file.split(/[\\/]/).pop()) })
      const body = await readBody(req)
      if (body.action === 'restore') {
        if (body.confirm !== true) return sendJson(res, 400, { ok: false, error: 'confirmation required' })
        const safe = clean(body.name, 100).replace(/[^A-Za-z0-9._-]/g, '')
        const raw = await readJson(join(BACKUP_DIR, safe), null)
        if (!raw || !Array.isArray(raw.tasks)) return sendJson(res, 400, { ok: false, error: 'invalid backup' })
        state = normalizeState(raw)
        state.workers = Array.isArray(state.workers) ? state.workers.map(normalizeWorker).filter(Boolean) : []
        state.installPlans = Array.isArray(state.installPlans) ? state.installPlans.slice(-100) : []
        await persist()
        return sendJson(res, 200, { ok: true })
      }
      const name = await backup('manual')
      sendJson(res, 200, { ok: true, backup: name })
    }],
  ]

  ctx.effect(() => {
    const disposers = routes.map(([path, handler]) => ctx.webServer.register({
      kind: 'exact',
      path: `${API_BASE}${path}`,
      handler: async (req, res) => {
        try {
          if (!isLoopback(req)) return sendJson(res, 403, { ok: false, error: 'loopback only' })
          const hostHeader = String(req.headers?.host || '')
          if (hostHeader && !/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(hostHeader)) {
            return sendJson(res, 403, { ok: false, error: 'loopback Host required' })
          }
          if (req.method !== 'GET' && req.headers?.origin) {
            const allowed = new Set([`http://${req.headers.host}`, `http://localhost:${String(req.headers.host || '').split(':').pop()}`])
            if (!allowed.has(String(req.headers.origin))) return sendJson(res, 403, { ok: false, error: 'cross-origin request rejected' })
          }
          if (req.method !== 'GET' && req.headers?.['content-type'] && !String(req.headers['content-type']).includes('application/json')) {
            return sendJson(res, 415, { ok: false, error: 'application/json required' })
          }
          await handler(req, res)
        } catch (error) {
          sendJson(res, error.statusCode || 500, { ok: false, error: clean(error.message, 240) })
        }
      },
    }))
    return () => { for (const dispose of disposers) dispose() }
  }, 'agent-control: routes')

  void init.then(async () => {
    await startWorkerGateway().catch((error) => ctx.logger?.warn?.('agent-control: worker gateway failed', error))
    ctx.logger?.info?.('agent-control: ready')
  }).catch((error) => ctx.logger?.warn?.('agent-control: init failed', error))
  ctx.effect(() => () => {
    if (heartbeatTimer) clearInterval(heartbeatTimer)
    if (qqReconnectTimer) clearTimeout(qqReconnectTimer)
    qqCloudDisposed = true
    stopQqCloud()
    stopWorkerGateway()
    if (qqSocket) {
      try { qqSocket.close() } catch { /* ignore */ }
      qqSocket = null
    }
    qqConnected = false
    for (const pending of wsPending.values()) { clearTimeout(pending.timer); pending.reject(new Error('plugin disposed')) }
    wsPending.clear()
    for (const controller of controllers.values()) controller.abort(Object.assign(new Error('plugin disposed'), { code: 'ABORT_ERR' }))
  }, 'agent-control: timers')
}

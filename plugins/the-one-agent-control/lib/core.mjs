/**
 * The One · Agent Control — pure task-routing, permission and path-safety logic.
 * No I/O, no model calls, no shell execution.
 */

export const VERSION = '1.4.0'
export const TASK_STATUSES = ['pending', 'waiting-for-worker', 'awaiting_approval', 'awaiting_agent_approval', 'assigned', 'provisioning', 'awaiting_auth', 'running', 'completed', 'failed', 'cancelled', 'timeout']
export const LEVELS = { 1: 'read', 2: 'write', 3: 'high' }
export const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export function defaultConfig() {
  return {
    version: 1,
    enabled: true,
    emergencyStop: false,
    qq: {
      enabled: true,
      transport: 'onebot-ws', // onebot-ws | onebot | mock
      baseUrl: 'ws://127.0.0.1:3001',
      accessTokenEnv: 'AGENT_CONTROL_QQ_ACCESS_TOKEN',
      accessTokenFile: '',
      selfId: '',
      groupAllowlist: [],
    },
    pairing: { ttlMs: 10 * 60 * 1000 },
    qqCloud: {
      enabled: false,
      mode: 'mock',
      smokeProject: '',
      targetWorkerId: '',
      agentId: 'codex',
      taskType: 'codex-review',
      bridgeBaseUrl: '',
      bridgeTokenFile: '',
      caFile: '',
      bridgeInsecureHttpOrigin: '',
      allowedUserIds: [],
      commandPrefix: '/cloud-review',
      pollMs: 5000,
      maxReplyChars: 800,
      storeFile: '',
    },
    workerGateway: {
      enabled: false,
      host: '127.0.0.1',
      port: 8787,
      tlsCert: '',
      tlsKey: '',
    },
    security: {
      allowedRoots: ['D:\\dsh\\agent-control-workspace'],
      allowedProjects: ['D:\\dsh'],
      taskTimeoutMs: 30000,
      maxConcurrent: 1,
      maxTasks: 1000,
      seenLimit: 5000,
      autoMemoryCandidate: false,
      maxReplyChars: 2000,
      maxWriteBytes: 64 * 1024,
    },
    services: {
      networkGuardian: '/the-one-network-guardian/state',
      modelHub: '/the-one-model-hub/state',
      memoryCore: '/the-one-memory-core',
    },
    device: {
      name: 'Windows 主机',
      type: 'windows-host',
      capabilities: ['read_status', 'list_workspace', 'write_workspace_file'],
    },
  }
}

export function emptyState() {
  return {
    version: 1,
    tasks: [],
    seen: {},
    pairing: null,
    identities: [],
    devices: [],
    workers: [],
    workerBootstrap: null,
    agentHealth: {},
    installPlans: [],
    audit: [],
    outbox: [],
  }
}

export function makeId(prefix = 'task') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function normalizeConfig(input) {
  const base = defaultConfig()
  const source = input && typeof input === 'object' ? input : {}
  const qq = source.qq && typeof source.qq === 'object' ? source.qq : {}
  const security = source.security && typeof source.security === 'object' ? source.security : {}
  const services = source.services && typeof source.services === 'object' ? source.services : {}
  const device = source.device && typeof source.device === 'object' ? source.device : {}
  const gateway = source.workerGateway && typeof source.workerGateway === 'object' ? source.workerGateway : {}
  const qqCloud = source.qqCloud && typeof source.qqCloud === 'object' ? source.qqCloud : {}
  const qqTransport = qq.transport === 'mock' ? 'mock' : qq.transport === 'onebot' ? 'onebot' : 'onebot-ws'
  let qqBaseUrl = clean(qq.baseUrl, 300)
  if (qqTransport === 'onebot' && (!qqBaseUrl || /^wss?:\/\//i.test(qqBaseUrl))) qqBaseUrl = 'http://127.0.0.1:3001'
  if (!qqBaseUrl) qqBaseUrl = 'ws://127.0.0.1:3001'
  return {
    version: 1,
    enabled: source.enabled !== false,
    emergencyStop: source.emergencyStop === true,
    qq: {
      enabled: qq.enabled !== false,
      transport: qqTransport,
      baseUrl: qqBaseUrl,
      accessTokenEnv: clean(qq.accessTokenEnv, 80) || base.qq.accessTokenEnv,
      accessTokenFile: clean(qq.accessTokenFile, 500),
      selfId: clean(qq.selfId, 40),
      groupAllowlist: Array.isArray(qq.groupAllowlist) ? qq.groupAllowlist.map((id) => clean(id, 40)).filter(Boolean).slice(0, 20) : [],
    },
    pairing: { ttlMs: clamp(qq.pairingTtlMs ?? source.pairing?.ttlMs, 60000, 3600000, base.pairing.ttlMs) },
    qqCloud: {
      enabled: qqCloud.enabled === true,
      mode: qqCloud.mode === 'remote' ? 'remote' : 'mock',
      smokeProject: clean(qqCloud.smokeProject, 500),
      targetWorkerId: clean(qqCloud.targetWorkerId, 120),
      agentId: clean(qqCloud.agentId, 20) || 'codex',
      taskType: clean(qqCloud.taskType, 30) || 'codex-review',
      bridgeBaseUrl: clean(qqCloud.bridgeBaseUrl, 500),
      bridgeTokenFile: clean(qqCloud.bridgeTokenFile, 500),
      caFile: clean(qqCloud.caFile, 500),
      bridgeInsecureHttpOrigin: clean(qqCloud.bridgeInsecureHttpOrigin, 500),
      allowedUserIds: Array.isArray(qqCloud.allowedUserIds) ? qqCloud.allowedUserIds.map((id) => clean(id, 40)).filter(Boolean).slice(0, 50) : [],
      commandPrefix: clean(qqCloud.commandPrefix, 40) || '/cloud-review',
      pollMs: clamp(qqCloud.pollMs, 1000, 60000, 5000),
      maxReplyChars: clamp(qqCloud.maxReplyChars, 80, 4000, 800),
      storeFile: clean(qqCloud.storeFile, 500),
    },
    workerGateway: {
      enabled: gateway.enabled === true,
      host: clean(gateway.host, 200) || '127.0.0.1',
      port: clamp(gateway.port, 1, 65535, 8787),
      tlsCert: clean(gateway.tlsCert, 500),
      tlsKey: clean(gateway.tlsKey, 500),
    },
    security: {
      allowedRoots: Array.isArray(security.allowedRoots) ? security.allowedRoots.map((root) => clean(root, 500)).filter(Boolean).slice(0, 10) : base.security.allowedRoots,
      allowedProjects: Array.isArray(security.allowedProjects) ? security.allowedProjects.map((root) => clean(root, 500)).filter(Boolean).slice(0, 20) : base.security.allowedProjects,
      taskTimeoutMs: clamp(security.taskTimeoutMs, 1000, 300000, base.security.taskTimeoutMs),
      maxConcurrent: clamp(security.maxConcurrent, 1, 4, 1),
      maxTasks: clamp(security.maxTasks, 100, 10000, 1000),
      seenLimit: clamp(security.seenLimit, 500, 50000, 5000),
      autoMemoryCandidate: security.autoMemoryCandidate === true,
      maxReplyChars: clamp(security.maxReplyChars, 200, 4000, 2000),
      maxWriteBytes: clamp(security.maxWriteBytes, 1024, 1024 * 1024, 64 * 1024),
    },
    services: {
      networkGuardian: clean(services.networkGuardian, 200) || base.services.networkGuardian,
      modelHub: clean(services.modelHub, 200) || base.services.modelHub,
      memoryCore: clean(services.memoryCore, 200) || base.services.memoryCore,
    },
    device: {
      name: clean(device.name, 80) || base.device.name,
      type: clean(device.type, 40) || base.device.type,
      capabilities: Array.isArray(device.capabilities) ? device.capabilities.map((cap) => clean(cap, 50)).filter(Boolean).slice(0, 20) : base.device.capabilities,
    },
  }
}

export function normalizeState(input) {
  const base = emptyState()
  const source = input && typeof input === 'object' ? input : {}
  const seen = {}
  if (source.seen && typeof source.seen === 'object') {
    for (const [key, value] of Object.entries(source.seen).slice(-5000)) seen[clean(key, 120)] = Number(value) || Date.now()
  }
  return {
    version: 1,
    tasks: Array.isArray(source.tasks) ? source.tasks.slice(-10000).map(normalizeTask).filter(Boolean) : [],
    seen,
    pairing: source.pairing && typeof source.pairing === 'object' ? {
      hash: clean(source.pairing.hash, 200),
      createdAt: Number(source.pairing.createdAt) || 0,
      expiresAt: Number(source.pairing.expiresAt) || 0,
    } : null,
    identities: Array.isArray(source.identities) ? source.identities.slice(-200).map(normalizeIdentity).filter(Boolean) : [],
    devices: Array.isArray(source.devices) ? source.devices.slice(-100).map(normalizeDevice).filter(Boolean) : [],
    workers: Array.isArray(source.workers) ? source.workers.slice(-100) : [],
    workerBootstrap: source.workerBootstrap && typeof source.workerBootstrap === 'object' ? {
      hash: clean(source.workerBootstrap.hash, 200),
      expiresAt: Number(source.workerBootstrap.expiresAt) || 0,
    } : null,
    agentHealth: source.agentHealth && typeof source.agentHealth === 'object' && !Array.isArray(source.agentHealth)
      ? Object.fromEntries(Object.entries(source.agentHealth).slice(0, 20).map(([id, health]) => [clean(id, 40), {
        status: ['ready', 'not-installed', 'awaiting-auth', 'unavailable', 'rate-limited', 'unsupported', 'degraded', 'unknown'].includes(health?.status) ? health.status : 'unknown',
        installed: health?.installed === true,
        authenticated: health?.authenticated === true,
        lastCheckedAt: Number(health?.lastCheckedAt) || 0,
        lastFailureAt: Number(health?.lastFailureAt) || 0,
        lastSuccessAt: Number(health?.lastSuccessAt) || 0,
        evidence: clean(health?.evidence, 500),
        source: clean(health?.source, 100),
      }]))
      : {},
    installPlans: Array.isArray(source.installPlans) ? source.installPlans.slice(-100) : [],
    audit: Array.isArray(source.audit) ? source.audit.slice(-1000) : [],
    outbox: Array.isArray(source.outbox) ? source.outbox.slice(-100) : [],
  }
}

export function normalizeIdentity(input) {
  if (!input || typeof input !== 'object') return null
  const qqUserId = clean(input.qqUserId, 40)
  if (!qqUserId) return null
  return {
    id: clean(input.id, 100) || makeId('identity'),
    platform: 'qq',
    qqUserId,
    label: clean(input.label, 80) || 'QQ 用户',
    role: input.role === 'owner' ? 'owner' : 'member',
    enabled: input.enabled !== false,
    createdAt: Number(input.createdAt) || Date.now(),
    lastSeenAt: Number(input.lastSeenAt) || 0,
  }
}

export function normalizeDevice(input) {
  if (!input || typeof input !== 'object') return null
  const id = clean(input.id, 100)
  if (!id) return null
  return {
    id,
    name: clean(input.name, 80) || '未命名设备',
    type: clean(input.type, 40) || 'windows-host',
    os: clean(input.os, 120) || '',
    connection: input.connection === 'online' ? 'online' : 'offline',
    lastHeartbeatAt: Number(input.lastHeartbeatAt) || 0,
    authorization: input.authorization === 'owner' ? 'owner' : 'read-only',
    capabilities: Array.isArray(input.capabilities) ? input.capabilities.map((cap) => clean(cap, 60)).filter(Boolean).slice(0, 30) : [],
    recentTasks: Array.isArray(input.recentTasks) ? input.recentTasks.slice(-20) : [],
  }
}

export function normalizeTask(input) {
  if (!input || typeof input !== 'object') return null
  const id = clean(input.id, 100) || makeId('task')
  return {
    id,
    source: clean(input.source, 30) || 'qq',
    sourceMessageId: clean(input.sourceMessageId, 100),
    title: clean(input.title, 160) || clean(input.taskType, 40) || '任务',
    createdAt: Number(input.createdAt) || Date.now(),
    userId: clean(input.userId, 80),
    deviceId: clean(input.deviceId, 100),
    taskType: clean(input.taskType, 40) || 'unknown',
    status: TASK_STATUSES.includes(input.status) ? input.status : 'pending',
    requiredLevel: [1, 2, 3].includes(Number(input.requiredLevel)) ? Number(input.requiredLevel) : 1,
    agent: clean(input.agent, 80) || 'local-router',
    agentId: clean(input.agentId, 40) || 'local-router',
    requestedAgent: clean(input.requestedAgent, 40) || clean(input.agentId, 40) || 'local-router',
    workerId: clean(input.workerId, 100),
    requestedWorkerId: clean(input.requestedWorkerId, 100),
    installPlanId: clean(input.installPlanId, 100),
    projectPath: clean(input.projectPath, 500),
    prompt: cleanText(input.prompt, 8000),
    requiredCapabilities: Array.isArray(input.requiredCapabilities) ? input.requiredCapabilities.map((item) => clean(item, 60)).slice(0, 20) : [],
    leaseUntil: Number(input.leaseUntil) || 0,
    progress: clamp(input.progress, 0, 100, 0),
    artifacts: Array.isArray(input.artifacts) ? input.artifacts.map((item) => clean(item, 500)).slice(0, 20) : [],
    externalUsage: clean(input.externalUsage, 200),
    switchReason: clean(input.switchReason, 500),
    switchApprovedAt: Number(input.switchApprovedAt) || 0,
    attempts: Array.isArray(input.attempts) ? input.attempts.slice(-20).map((attempt) => ({
      agentId: clean(attempt?.agentId, 40),
      workerId: clean(attempt?.workerId, 100),
      startedAt: Number(attempt?.startedAt) || 0,
      finishedAt: Number(attempt?.finishedAt) || 0,
      exitCode: attempt?.exitCode ?? null,
      errorCode: clean(attempt?.errorCode, 120),
      report: clean(attempt?.report, 500),
    })) : [],
    switchProposal: input.switchProposal && typeof input.switchProposal === 'object' ? {
      from: clean(input.switchProposal.from, 40),
      to: clean(input.switchProposal.to, 40),
      reason: clean(input.switchProposal.reason, 500),
      costNote: clean(input.switchProposal.costNote, 500),
      createdAt: Number(input.switchProposal.createdAt) || 0,
    } : null,
    skills: Array.isArray(input.skills) ? input.skills.slice(0, 20) : [],
    executeDevice: clean(input.executeDevice, 100),
    logs: Array.isArray(input.logs) ? input.logs.slice(-100).map((entry) => ({
      at: Number(entry.at) || Date.now(),
      level: clean(entry.level, 10) || 'info',
      text: clean(entry.text, 500),
    })) : [],
    result: input.result == null ? '' : cleanText(input.result, 8000),
    tokens: {
      inputTokens: Number(input.tokens?.inputTokens) || 0,
      outputTokens: Number(input.tokens?.outputTokens) || 0,
      cacheReadTokens: Number(input.tokens?.cacheReadTokens) || 0,
      cacheWriteTokens: Number(input.tokens?.cacheWriteTokens) || 0,
      totalTokens: Number(input.tokens?.totalTokens) || 0,
      source: clean(input.tokens?.source, 30) || 'none',
    },
    memoryIds: Array.isArray(input.memoryIds) ? input.memoryIds.map((item) => clean(item, 100)).slice(0, 20) : [],
    error: clean(input.error, 500),
    intent: input.intent && typeof input.intent === 'object' ? input.intent : null,
    reply: input.reply && typeof input.reply === 'object' ? {
      transport: clean(input.reply.transport, 20) || 'mock',
      messageType: input.reply.messageType === 'group' ? 'group' : 'private',
      userId: clean(input.reply.userId, 40),
      groupId: clean(input.reply.groupId, 40),
    } : null,
    outbound: input.outbound && typeof input.outbound === 'object' ? {
      status: clean(input.outbound.status, 20) || 'pending',
      at: Number(input.outbound.at) || 0,
      error: clean(input.outbound.error, 200),
    } : { status: 'pending', at: 0, error: '' },
    startedAt: Number(input.startedAt) || 0,
    finishedAt: Number(input.finishedAt) || 0,
    approvalRequestedAt: Number(input.approvalRequestedAt) || 0,
    approvedAt: Number(input.approvedAt) || 0,
    cancelledAt: Number(input.cancelledAt) || 0,
  }
}

function clean(value, max = 200) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max)
}
export function cleanText(value, max = 8000) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max)
}
function clamp(value, min, max, fallback) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback
}

/** Stable identity: only platform IDs, never display names. */
export function identityKey(qqUserId) {
  const id = clean(qqUserId, 40)
  return id ? `qq:${id}` : ''
}

export function maskUserId(qqUserId) {
  const id = clean(qqUserId, 40)
  return id.length <= 4 ? '***' : `${id.slice(0, 2)}***${id.slice(-2)}`
}

export function classifyIntent(text) {
  const raw = clean(text, 4000)
  const lower = raw.toLowerCase()
  if (!raw) return { kind: 'unsupported', level: 1, title: '空消息', args: {}, requiresApproval: false, error: 'empty-message' }
  const pair = raw.match(/^\/(?:pair|绑定)\s+([A-Za-z0-9-]{4,64})$/i)
  if (pair) return { kind: 'pair', level: 1, title: '配对 QQ 身份', args: { code: pair[1] }, requiresApproval: false }
  if (/^\/(?:stop|停止|紧急停止)$/i.test(raw)) return { kind: 'emergency-stop', level: 3, title: '紧急停止', args: {}, requiresApproval: false }
  if (/^\/(?:help|帮助)$/i.test(raw)) return { kind: 'help', level: 1, title: '帮助', args: {}, requiresApproval: false }
  if (/^\/(?:tasks|任务)$/i.test(raw) || /(列出|查看|显示|当前|正在运行).{0,10}(任务|task)|task\s*list|运行任务/i.test(raw)) {
    return { kind: 'tasks', level: 1, title: '任务列表', args: {}, requiresApproval: false }
  }
  const highRisk = /(删除|删掉|移除文件|格式化|关机|重启电脑|安装系统|管理员|sudo|系统设置|修改权限|修改系统|ssh\s*配置|凭据|密码|发布到公网|上传到公网|批量删除)/i.test(raw)
  if (highRisk) return { kind: 'high-risk', level: 3, title: '高风险操作', args: { request: raw }, requiresApproval: true }
  if (/\bclaude\b|claude\s*code/i.test(raw)) {
    const projectMatch = raw.match(/([A-Za-z]:\\[^\s，。；;]+|\/home\/[^\s，。；;]+)/)
    return {
      kind: 'claude-review',
      level: 2,
      title: 'Claude Code 只读代码分析',
      requestedAgent: 'claude',
      args: { project: projectMatch ? projectMatch[1] : 'D:\\dsh\\plugins\\the-one-agent-control', request: raw, workerHint: /linux|ubuntu/i.test(raw) ? 'linux' : /windows/i.test(raw) ? 'windows' : '' },
      requiresApproval: false,
    }
  }
  if (/\bcodex\b|代码质量|代码审查|代码检查|代码分析|bug\s*(检查|扫描|分析)|\bcode\s*review|只读.*代码|不要修改.*文件/i.test(raw)) {
    const projectMatch = raw.match(/([A-Za-z]:\\[^\s，。；;]+|\/home\/[^\s，。；;]+)/)
    return {
      kind: 'codex-review',
      level: 2,
      title: 'Codex 只读代码分析',
      requestedAgent: 'codex',
      args: { project: projectMatch ? projectMatch[1] : 'D:\\dsh', request: raw, workerHint: /linux|ubuntu/i.test(raw) ? 'linux' : /windows/i.test(raw) ? 'windows' : '' },
      requiresApproval: false,
    }
  }
  const write = parseWriteCommand(raw)
  if (write.matched) return { kind: 'write-file', level: 2, title: '写入工作区文件', args: write.args, requiresApproval: false, error: write.error }

  if (/(网络|网况|断网|代理|dns|健康|诊断|network|connectivity)/i.test(raw)) {
    return { kind: 'network', level: 1, title: '查询网络健康', args: {}, requiresApproval: false }
  }
  if (/(token|tokens|用量|成本|费用|花费|计费|model\s*hub|模型.*(消耗|使用))/i.test(raw)) {
    return { kind: 'tokens', level: 1, title: '查询 Token 用量', args: {}, requiresApproval: false }
  }
  if (/(记忆|经验|之前|以前|历史|whale|鲸鱼|遮挡|文字模糊|living ocean)/i.test(raw)) {
    return { kind: 'memory', level: 1, title: '检索长期记忆', args: { query: raw.slice(0, 500) }, requiresApproval: false }
  }
  if (/(列出|查看|列表).{0,8}(文件|目录)|list\s+files/i.test(raw)) {
    return { kind: 'list-files', level: 1, title: '列出受限工作区', args: {}, requiresApproval: false }
  }
  if (/(项目|工作区|workspace|project)/i.test(raw)) {
    return { kind: 'project', level: 1, title: '当前项目状态', args: {}, requiresApproval: false }
  }
  if (/(状态|系统|设备|status|device)/i.test(raw)) {
    return { kind: 'status', level: 1, title: '系统与设备状态', args: {}, requiresApproval: false }
  }
  if (/(总结|汇总|进度|summary|progress)/i.test(raw)) {
    return { kind: 'summary', level: 1, title: '开发进度汇总', args: {}, requiresApproval: false }
  }
  if (/(分析|为什么|错误|报错|error|debug)/i.test(raw)) {
    return { kind: 'diagnose', level: 2, title: '错误分析请求', args: { request: raw.slice(0, 500) }, requiresApproval: true }
  }
  return { kind: 'unsupported', level: 1, title: '未识别指令', args: {}, requiresApproval: false, error: 'unsupported-intent' }
}

export function parseWriteCommand(text) {
  let match = text.match(/^(?:\/write|创建文件|新建文件|写入文件|write\s+file)\s+([^\s：:]+)\s*(?:\n|内容[:：]\s*)([\s\S]+)$/i)
  if (!match) match = text.match(/^(?:\/write|创建文件|新建文件|写入文件|write\s+file)\s+([^\s：:]+)\s+([\s\S]+)$/i)
  if (!match) {
    if (/^(?:\/write|创建文件|新建文件|写入文件|write\s+file)\b/i.test(text)) {
      return { matched: true, args: {}, error: 'write-command-needs-filename-and-content' }
    }
    return { matched: false, args: {}, error: '' }
  }
  const filename = clean(match[1], 160)
  const content = String(match[2] ?? '').trim()
  if (!filename) return { matched: true, args: {}, error: 'missing-filename' }
  if (!content) return { matched: true, args: { filename }, error: 'missing-content' }
  return { matched: true, args: { filename, content } }
}

/** Only relative paths inside an allowed root; no absolute paths, no traversal, no symlink games. */
export function safeRelativePath(filename) {
  const raw = clean(filename, 160).replace(/\\/g, '/')
  if (!raw || raw.startsWith('/') || /^[A-Za-z]:/.test(raw)) return { ok: false, error: 'absolute-path-forbidden' }
  if (raw.split('/').some((part) => part === '..' || part === '')) return { ok: false, error: 'path-traversal-forbidden' }
  if (!/^[A-Za-z0-9._\-\/]+$/.test(raw)) return { ok: false, error: 'filename-characters-forbidden' }
  if (!/\.(md|txt|json|log|csv)$/i.test(raw)) return { ok: false, error: 'extension-not-allowed' }
  return { ok: true, relative: raw }
}

export function resolveAllowedRoot(roots, relative) {
  for (const root of roots || []) {
    const normalized = String(root).replace(/[\\/]+$/, '')
    const candidate = `${normalized}\\${String(relative).replace(/\//g, '\\')}`
    if (candidate.toLowerCase().startsWith(normalized.toLowerCase() + '\\')) return candidate
  }
  return ''
}

export function canRunLevel(role, level, emergencyStop) {
  if (emergencyStop) return false
  if (role === 'owner') return level === 1 || level === 2
  return level === 1
}

export function formatTaskLine(task) {
  return `${task.status.toUpperCase()} ${task.id} · ${task.title || task.taskType}`
}

export function summarizeTask(task) {
  return {
    id: task.id,
    status: task.status,
    taskType: task.taskType,
    title: task.title || task.taskType,
    createdAt: task.createdAt,
    startedAt: task.startedAt,
    finishedAt: task.finishedAt,
    requiredLevel: task.requiredLevel,
    userId: maskUserId(task.userId),
    result: task.result,
    error: task.error,
    tokens: task.tokens,
    memoryIds: task.memoryIds,
  }
}

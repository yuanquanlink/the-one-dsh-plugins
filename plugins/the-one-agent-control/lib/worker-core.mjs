/**
 * The One · Agent Control V1.2 — portable worker/agent registry primitives.
 * Pure helpers shared by the host and the standalone worker. No DSH imports.
 */

export const PROTOCOL_VERSION = 1
export const WORKER_STATUSES = ['offline', 'online', 'provisioning', 'ready', 'busy', 'error', 'updating']

export const AGENT_REGISTRY = Object.freeze([
  {
    id: 'codex',
    name: 'Codex CLI',
    officialName: 'OpenAI Codex CLI',
    version: '0.167.0-alpha.3.2',
    versionRange: '0.167.x',
    platforms: ['win32', 'linux'],
    source: 'OpenAI Codex desktop runtime (bundled CLI)',
    installMethod: 'Use the official Codex installer/app; do not run arbitrary install commands',
    dependencies: ['git (optional, for repository checks)'],
    auth: 'ChatGPT login via `codex login status`',
    capabilities: ['code-review', 'bug-analysis', 'read-only-code-analysis'],
    sandbox: ['read-only', 'workspace-write'],
    healthCheck: ['codex --version', 'codex login status'],
    uninstall: 'Uninstall the Codex desktop app through Windows Apps',
    rollback: 'Reinstall the previous signed Codex version; never overwrite stable data',
    approved: true,
  },
  {
    id: 'claude',
    name: 'Claude Code',
    officialName: 'Anthropic Claude Code CLI',
    version: '2.1.233',
    versionRange: '2.1.x',
    platforms: ['win32', 'linux'],
    source: 'Anthropic Claude Code CLI (local installation)',
    installMethod: 'Use the official Claude Code installer; never run arbitrary install commands',
    dependencies: ['README/CLAUDE.md optional'],
    auth: 'Claude Code OAuth/API auth via `claude auth status`',
    capabilities: ['code-review', 'bug-analysis', 'read-only-code-analysis'],
    sandbox: ['plan', 'read-only-tools'],
    healthCheck: ['claude --version', 'claude auth status'],
    uninstall: 'Remove the Claude Code CLI installation',
    rollback: 'Reinstall the previous official CLI version',
    approved: true,
  },
])

export function getAgent(id) {
  return AGENT_REGISTRY.find((agent) => agent.id === id) || null
}

function cleanAgentEntry(entry) {
  if (!entry || typeof entry !== 'object') return { installed: false, authenticated: false, version: '', path: '', error: 'invalid-agent-record' }
  return {
    installed: entry.installed === true,
    authenticated: entry.authenticated === true,
    version: String(entry.version || '').slice(0, 100),
    path: String(entry.path || '').slice(0, 500),
    error: String(entry.error || '').slice(0, 200),
  }
}

export function normalizeWorkerAgents(input) {
  if (Array.isArray(input)) {
    // Migration from V1.2 pre-release array shape; preserve known agent ids.
    const migrated = {}
    for (const entry of input.slice(0, 20)) {
      const id = String(entry?.id || entry?.agentId || entry?.name || '').trim().toLowerCase()
      if (id === 'codex' || id === 'claude') migrated[id] = cleanAgentEntry(entry)
    }
    return migrated
  }
  if (!input || typeof input !== 'object') return {}
  const agents = {}
  for (const [id, entry] of Object.entries(input).slice(0, 20)) {
    if (!/^[a-z0-9_-]{1,40}$/i.test(id)) continue
    agents[id] = cleanAgentEntry(entry)
  }
  return agents
}

export function normalizeWorker(input) {
  if (!input || typeof input !== 'object') return null
  const id = String(input.id || '').trim()
  if (!id) return null
  return {
    id,
    name: String(input.name || 'Worker').slice(0, 80),
    version: String(input.version || '1.3.1').slice(0, 30),
    protocolVersion: Number(input.protocolVersion) || PROTOCOL_VERSION,
    platform: String(input.platform || 'unknown').slice(0, 30),
    arch: String(input.arch || 'unknown').slice(0, 30),
    os: String(input.os || '').slice(0, 160),
    status: WORKER_STATUSES.includes(input.status) ? input.status : 'offline',
    capabilities: Array.isArray(input.capabilities) ? input.capabilities.map(String).slice(0, 40) : [],
    agents: normalizeWorkerAgents(input.agents),
    projectPaths: Array.isArray(input.projectPaths) ? input.projectPaths.map(String).slice(0, 20) : [],
    lastHeartbeatAt: Number(input.lastHeartbeatAt) || 0,
    connectedAt: Number(input.connectedAt) || 0,
    tokenHash: String(input.tokenHash || ''),
    resources: input.resources && typeof input.resources === 'object' ? {
      cpu: String(input.resources.cpu || '').slice(0, 160),
      cores: Number(input.resources.cores) || 0,
      memoryGb: Number(input.resources.memoryGb) || 0,
      diskFreeGb: Number(input.resources.diskFreeGb) || 0,
    } : {},
    agentsStatus: Array.isArray(input.agentsStatus) ? input.agentsStatus.slice(0, 20) : [],
    currentTaskId: String(input.currentTaskId || ''),
    revokedAt: Number(input.revokedAt) || 0,
    lastError: String(input.lastError || '').slice(0, 300),
  }
}

export function workerIsOnline(worker, now = Date.now(), timeoutMs = 45000) {
  return Boolean(worker && worker.status !== 'offline' && now - Number(worker.lastHeartbeatAt || 0) <= timeoutMs)
}

export function workerCanRun(worker, task, now = Date.now()) {
  if (!workerIsOnline(worker, now)) return false
  if (!['ready', 'busy', 'online'].includes(worker.status)) return false
  if (!task || !['pending', 'waiting-for-worker'].includes(task.status)) return false
  if (task.agentId && !worker.capabilities.includes(task.agentId)) return false
  if (task.agentId === 'codex' && !worker.capabilities.includes('codex')) return false
  if (task.agentId === 'claude' && !worker.capabilities.includes('claude')) return false
  if (Array.isArray(task.requiredCapabilities)) {
    for (const capability of task.requiredCapabilities) if (!worker.capabilities.includes(capability)) return false
  }
  if (task.projectPath && !worker.projectPaths.some((path) => pathWithin(path, task.projectPath))) return false
  return true
}

export function samePath(left, right) {
  return String(left || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
    === String(right || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
}

export function pathWithin(root, target) {
  const normalizedRoot = String(root || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
  const normalizedTarget = String(target || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
  return normalizedTarget === normalizedRoot || normalizedTarget.startsWith(normalizedRoot + '\\')
}

export function selectWorker(workers, task, now = Date.now()) {
  const candidates = workers.filter((worker) => workerCanRun(worker, task, now))
  candidates.sort((left, right) => {
    if (left.status === 'ready' && right.status !== 'ready') return -1
    if (right.status === 'ready' && left.status !== 'ready') return 1
    return (right.lastHeartbeatAt || 0) - (left.lastHeartbeatAt || 0)
  })
  return candidates[0] || null
}

export function planProvisioning(environment, agentId = 'codex') {
  const agent = getAgent(agentId)
  if (!agent) return { status: 'unknown', reason: 'agent-not-registered', plan: null }
  const installed = Boolean(environment?.agents?.[agentId]?.installed)
  const authenticated = Boolean(environment?.agents?.[agentId]?.authenticated)
  const version = String(environment?.agents?.[agentId]?.version || '')
  if (installed && authenticated) return { status: 'ready', reason: '', plan: null, version }
  if (installed && !authenticated) {
    return {
      status: 'awaiting_auth',
      reason: 'Codex is installed but not logged in',
      plan: {
        agentId,
        version: agent.version,
        source: agent.source,
        permission: 'user-login',
        steps: ['Open Codex and complete ChatGPT login manually', 'Re-run worker environment check', 'Do not send credentials through QQ'],
      },
    }
  }
  return {
    status: 'awaiting_approval',
    reason: 'Codex is not installed on this worker',
    plan: {
      agentId,
      version: agent.version,
      source: agent.source,
      permission: 'user-approved-install',
      steps: ['Review fixed version/source', 'Approve installation locally on the worker', 'Run official installer', 'Verify codex --version and codex login status'],
    },
  }
}

export function classifyAgentFailure(errorCode = '', result = '') {
  const text = `${errorCode} ${result}`.toLowerCase()
  if (/usage limit|rate.?limit|quota|too many requests|429|codex-usage-limit|claude-usage-limit/.test(text)) return 'rate-limited'
  if (/insufficient balance|insufficient.?quota|billing|payment required|no credit|credit balance/.test(text)) return 'rate-limited'
  if (/not.?installed|missing|enoent|not found|codex-missing|claude-missing/.test(text)) return 'not-installed'
  if (/auth|login|unauthori[sz]ed|401|403/.test(text)) return 'awaiting-auth'
  if (/timeout|timed out|unavailable|reconnect|network/.test(text)) return 'unavailable'
  if (/unsupported|not supported/.test(text)) return 'unsupported'
  return 'failed'
}

export function defaultWorkerConfig() {
  return {
    version: 1,
    worker: {
      name: 'Windows Worker',
      projectPaths: ['D:\\dsh'],
      dataDir: '',
      codexPath: '',
      heartbeatMs: 5000,
      pollMs: 2000,
      taskTimeoutMs: 600000,
    },
  }
}

export function workerTaskPrompt(task) {
  const base = String(task?.prompt || task?.intent?.args?.request || '').slice(0, 4000)
  const agent = task?.agentId === 'claude' ? 'Claude Code' : 'Codex'
  return [
    `Read-only code review using ${agent}. Do not modify, create, delete, or rename any file.`,
    'Do NOT invoke any review/bugbot/security skill or plugin, do NOT ask the user to choose a review method, and do NOT ask clarifying questions.',
    'Inspect the project files directly using only read-only tools and produce the final report now.',
    'Analyze the project at the working root and report concrete potential bugs, risks, and quality issues.',
    'For DSH focus on the JavaScript/Markdown code under D:\\dsh\\plugins\\the-one-agent-control; skip node_modules, asar-extract, downloads, backups, media and binary assets.',
    'Return a concise Markdown report with evidence (file paths/lines where possible).',
    'If you cannot inspect something, say so; do not invent findings.',
    '',
    `User request: ${base}`,
  ].join('\n')
}

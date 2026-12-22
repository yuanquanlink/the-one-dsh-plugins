/**
 * The One · Agent Control V1.4 — headless cloud control service.
 *
 * Design goals:
 * - Worker-facing protocol is compatible with the V1.3.1 Portable Worker.
 * - Strict target Worker IDs; no fallback scheduling.
 * - SQLite-backed durable queue and audit log.
 * - Device bootstrap + per-device token; admin token from a file.
 * - No QQ credentials, Agent credentials or model credentials live here.
 * - Non-loopback HTTP is refused unless the operator explicitly opts into a
 *   trusted private network (Tailscale/WireGuard); TLS is preferred otherwise.
 */
import http from 'node:http'
import https from 'node:https'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, chmodSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

export const VERSION = '1.4.0'
export const WORKER_PROTOCOL_VERSION = 1
export const DEFAULT_HEARTBEAT_TIMEOUT_MS = 45_000
export const DEFAULT_LEASE_MS = 15 * 60_000
const MAX_BODY_BYTES = 1_000_000
const TASK_TYPES = new Set(['codex-review', 'claude-review', 'dsh-review'])
const TERMINAL = new Set(['completed', 'failed', 'cancelled', 'timeout'])

const now = () => Date.now()
const hashToken = (value) => createHash('sha256').update(String(value || '')).digest('hex')
const makeId = (prefix) => `${prefix}-${now().toString(36)}-${randomBytes(5).toString('hex')}`

function safeJson(value, fallback) {
  try { return JSON.parse(value) } catch { return fallback }
}

function normalizePath(value) {
  return String(value || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
}

function pathWithin(root, target) {
  const r = normalizePath(root)
  const t = normalizePath(target)
  return Boolean(r && t) && (t === r || t.startsWith(`${r}\\`))
}

function publicWorker(row) {
  if (!row) return null
  return {
    id: row.id,
    name: row.name,
    platform: row.platform,
    arch: row.arch,
    version: row.version,
    protocolVersion: row.protocol_version,
    status: row.revoked_at ? 'revoked' : row.status,
    online: !row.revoked_at && now() - Number(row.last_heartbeat_at || 0) <= DEFAULT_HEARTBEAT_TIMEOUT_MS,
    lastHeartbeatAt: row.last_heartbeat_at,
    currentTaskId: row.current_task_id || '',
    projectPaths: safeJson(row.project_paths, []),
    capabilities: safeJson(row.capabilities, []),
    agents: safeJson(row.agents, {}),
    resources: safeJson(row.resources, {}),
    revokedAt: row.revoked_at,
  }
}

function publicTask(row) {
  if (!row) return null
  return {
    id: row.id,
    source: row.source,
    sourceMessageId: row.source_message_id,
    requestedWorkerId: row.requested_worker_id,
    workerId: row.worker_id || '',
    agentId: row.agent_id,
    taskType: row.task_type,
    projectPath: row.project_path,
    prompt: row.prompt,
    status: row.status,
    leaseUntil: row.lease_until,
    leaseVersion: row.lease_version,
    progress: row.progress,
    result: row.result,
    error: row.error,
    exitCode: row.exit_code,
    artifacts: safeJson(row.artifacts, []),
    logs: safeJson(row.logs, []),
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    bridgeClientId: row.bridge_client_id || '',
  }
}

function readAdminToken(env) {
  const tokenFile = env.AC_ADMIN_TOKEN_FILE ? resolve(env.AC_ADMIN_TOKEN_FILE) : ''
  if (tokenFile) {
    if (!existsSync(tokenFile)) throw new Error(`AC_ADMIN_TOKEN_FILE does not exist: ${tokenFile}`)
    const token = readFileSync(tokenFile, 'utf8').trim()
    if (token.length < 24) throw new Error('admin token file must contain at least 24 characters')
    return token
  }
  if (env.AC_ADMIN_TOKEN && env.AC_ADMIN_TOKEN.length >= 24) return env.AC_ADMIN_TOKEN
  throw new Error('AC_ADMIN_TOKEN_FILE (preferred) or AC_ADMIN_TOKEN is required')
}

function tokenMatches(expected, provided) {
  const a = Buffer.from(String(expected || ''))
  const b = Buffer.from(String(provided || ''))
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b)
}

export async function startCloudControl(options = {}) {
  const env = options.env || process.env
  const dataDir = resolve(options.dataDir || env.AC_DATA_DIR || './agent-control-cloud-data')
  const preHost = String(options.host || env.AC_HOST || '127.0.0.1')
  const preTlsCert = options.tlsCert || env.AC_TLS_CERT || ''
  const preTrustedPrivateHttp = String(options.trustedPrivateHttp || env.AC_TRUSTED_PRIVATE_HTTP || '') === 'tailscale'
  const preLoopback = /^(127\.0\.0\.1|localhost|::1)$/i.test(preHost)
  const preTailscale = /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/.test(preHost)
  if (preTrustedPrivateHttp && !preLoopback && !preTailscale) {
    throw new Error('AC_TRUSTED_PRIVATE_HTTP=tailscale requires binding a Tailscale 100.64.0.0/10 IPv4 address (never 0.0.0.0)')
  }
  if (!preLoopback && !preTlsCert && !preTrustedPrivateHttp) {
    throw new Error('refusing non-loopback HTTP; configure AC_TLS_CERT/AC_TLS_KEY or explicitly AC_TRUSTED_PRIVATE_HTTP=tailscale')
  }
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  try { chmodSync(dataDir, 0o700) } catch { /* best effort on Windows */ }
  const dbFile = join(dataDir, 'state.sqlite')
  const db = new DatabaseSync(dbFile)
  let migrationOpen = false
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;')
    db.exec('BEGIN IMMEDIATE')
    migrationOpen = true
    const columns = db.prepare('PRAGMA table_info(tasks)').all().map((column) => column.name)
    db.exec(`
    CREATE TABLE IF NOT EXISTS workers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      protocol_version INTEGER NOT NULL,
      platform TEXT NOT NULL,
      arch TEXT NOT NULL,
      os TEXT NOT NULL,
      version TEXT NOT NULL,
      project_paths TEXT NOT NULL,
      capabilities TEXT NOT NULL,
      agents TEXT NOT NULL,
      resources TEXT NOT NULL,
      status TEXT NOT NULL,
      current_task_id TEXT NOT NULL DEFAULT '',
      last_heartbeat_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      revoked_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      source_message_id TEXT NOT NULL DEFAULT '',
      requested_worker_id TEXT NOT NULL,
      worker_id TEXT NOT NULL DEFAULT '',
      agent_id TEXT NOT NULL,
      task_type TEXT NOT NULL,
      project_path TEXT NOT NULL,
      prompt TEXT NOT NULL,
      status TEXT NOT NULL,
      lease_until INTEGER NOT NULL DEFAULT 0,
      lease_version INTEGER NOT NULL DEFAULT 0,
      progress INTEGER NOT NULL DEFAULT 0,
      result TEXT NOT NULL DEFAULT '',
      error TEXT NOT NULL DEFAULT '',
      exit_code INTEGER,
      artifacts TEXT NOT NULL DEFAULT '[]',
      logs TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL,
      started_at INTEGER NOT NULL DEFAULT 0,
      finished_at INTEGER NOT NULL DEFAULT 0,
      bridge_client_id TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_tasks_worker_status ON tasks(requested_worker_id, status);
    CREATE INDEX IF NOT EXISTS idx_tasks_created ON tasks(created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_source_message ON tasks(source, source_message_id) WHERE source_message_id <> '';
    CREATE TABLE IF NOT EXISTS bridge_clients (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      scope_json TEXT NOT NULL,
      max_tasks_per_minute INTEGER NOT NULL DEFAULT 30,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      revoked_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS bootstraps (
      token_hash TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at INTEGER NOT NULL,
      actor TEXT NOT NULL,
      kind TEXT NOT NULL,
      detail TEXT NOT NULL
    );
    `)
    const migrating = columns.length > 0 && !columns.includes('bridge_client_id')
    if (migrating) {
      db.exec("ALTER TABLE tasks ADD COLUMN bridge_client_id TEXT NOT NULL DEFAULT ''")
    }
    db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_bridge ON tasks(bridge_client_id, created_at)')
    if (migrating && db.prepare('PRAGMA integrity_check').all().some((row) => row.integrity_check !== 'ok')) {
      throw new Error('integrity check failed')
    }
    db.exec('COMMIT')
  } catch (error) {
    if (migrationOpen) {
      try { db.exec('ROLLBACK') } catch { /* preserve original migration error */ }
    }
    try { db.close() } catch { /* preserve migration error */ }
    throw new Error(`database migration failed: ${String(error?.message || error).slice(0, 300)}`, { cause: error })
  }

  const adminToken = options.adminToken || readAdminToken(env)
  const heartbeatTimeoutMs = Number(options.heartbeatTimeoutMs || env.AC_HEARTBEAT_TIMEOUT_MS) || DEFAULT_HEARTBEAT_TIMEOUT_MS
  const leaseMs = Number(options.leaseMs || env.AC_LEASE_MS) || DEFAULT_LEASE_MS
  const host = String(options.host || env.AC_HOST || '127.0.0.1')
  const port = Number(options.port ?? env.AC_PORT ?? 8788)
  const tlsCert = options.tlsCert || env.AC_TLS_CERT || ''
  const tlsKey = options.tlsKey || env.AC_TLS_KEY || ''
  const trustedPrivateHttp = String(options.trustedPrivateHttp || env.AC_TRUSTED_PRIVATE_HTTP || '') === 'tailscale'
  const loopback = /^(127\.0\.0\.1|localhost|::1)$/i.test(host)
  if (!loopback && !tlsCert && !trustedPrivateHttp) {
    throw new Error('refusing non-loopback HTTP; configure AC_TLS_CERT/AC_TLS_KEY or explicitly AC_TRUSTED_PRIVATE_HTTP=tailscale')
  }

  function audit(actor, kind, detail = {}) {
    db.prepare('INSERT INTO audit (at, actor, kind, detail) VALUES (?, ?, ?, ?)').run(now(), String(actor), String(kind), JSON.stringify(detail))
    db.prepare('DELETE FROM audit WHERE id NOT IN (SELECT id FROM audit ORDER BY id DESC LIMIT 5000)').run()
  }

  function workerFromRequest(req) {
    const header = String(req.headers.authorization || '')
    const token = header.startsWith('Bearer ') ? header.slice(7) : ''
    if (!token) return null
    const hash = hashToken(token)
    const row = db.prepare('SELECT * FROM workers WHERE token_hash = ?').get(hash)
    if (!row || row.revoked_at) return null
    return row
  }

  function adminFromRequest(req) {
    const header = String(req.headers.authorization || '')
    const token = header.startsWith('Bearer ') ? header.slice(7) : ''
    return tokenMatches(adminToken, token)
  }

  function sendJson(res, status, body) {
    const payload = JSON.stringify(body)
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(payload)
  }

  async function readBody(req) {
    const chunks = []
    let total = 0
    for await (const chunk of req) {
      total += chunk.length
      if (total > MAX_BODY_BYTES) throw Object.assign(new Error('request body too large'), { statusCode: 413 })
      chunks.push(chunk)
    }
    if (!chunks.length) return {}
    try {
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      throw Object.assign(new Error('invalid JSON body'), { statusCode: 400 })
    }
  }

  function requireAdmin(req) {
    if (!adminFromRequest(req)) throw Object.assign(new Error('admin authentication required'), { statusCode: 401 })
  }

  function requireWorker(req) {
    const worker = workerFromRequest(req)
    if (!worker) throw Object.assign(new Error('worker authentication required'), { statusCode: 401 })
    return worker
  }

  function bridgeFromRequest(req) {
    const header = String(req.headers.authorization || '')
    const token = header.startsWith('Bearer ') ? header.slice(7) : ''
    if (!token) return null
    const row = db.prepare('SELECT * FROM bridge_clients WHERE token_hash = ?').get(hashToken(token))
    if (!row || !row.enabled || row.revoked_at) return null
    return row
  }

  function requireBridge(req) {
    const bridge = bridgeFromRequest(req)
    if (!bridge) throw Object.assign(new Error('bridge authentication required'), { statusCode: 401 })
    return bridge
  }

  function bridgeScopes(client) {
    return safeJson(client.scope_json, {}) || {}
  }

  function bridgePublic(client) {
    if (!client) return null
    return {
      id: client.id,
      name: client.name,
      scopes: bridgeScopes(client),
      maxRequestsPerMinute: client.max_tasks_per_minute,
      enabled: Boolean(client.enabled) && !client.revoked_at,
      createdAt: client.created_at,
      revokedAt: client.revoked_at,
    }
  }

  const bridgeBuckets = new Map()
  function checkBridgeRate(client) {
    const oneMinute = 60_000
    const timestamp = now()
    const bucket = (bridgeBuckets.get(client.id) || []).filter((at) => timestamp - at < oneMinute)
    if (bucket.length >= Number(client.max_tasks_per_minute || 30)) {
      bridgeBuckets.set(client.id, bucket)
      audit('bridge', 'bridge-rate-limited', { bridgeClientId: client.id, limit: client.max_tasks_per_minute })
      throw Object.assign(new Error('bridge rate limit exceeded'), { statusCode: 429 })
    }
    bucket.push(timestamp)
    bridgeBuckets.set(client.id, bucket)
  }

  function bridgeScopeList(scopes, key) {
    return Array.isArray(scopes[key]) ? scopes[key].map((item) => String(item)).filter(Boolean) : []
  }

  function bridgeScopeAllows(client, source, targetWorkerId, projectPath, taskType, agentId) {
    const scopes = bridgeScopes(client)
    const workerOk = bridgeScopeList(scopes, 'targetWorkerIds').includes(targetWorkerId)
    const projectOk = bridgeScopeList(scopes, 'projectPaths').some((allowed) => normalizePath(allowed) === normalizePath(projectPath))
    const taskOk = bridgeScopeList(scopes, 'taskTypes').includes(taskType)
    const agentOk = bridgeScopeList(scopes, 'agentIds').includes(agentId)
    const sourceOk = bridgeScopeList(scopes, 'sourcePrefixes').some((prefix) => String(source).startsWith(prefix))
    return { workerOk, projectOk, taskOk, agentOk, sourceOk }
  }

  function touchWorker(worker, body = {}) {
    const status = ['online', 'ready', 'busy', 'provisioning', 'error'].includes(body.status) ? body.status : worker.status
    const projectPaths = Array.isArray(body.projectPaths) ? body.projectPaths.map(String).slice(0, 20) : safeJson(worker.project_paths, [])
    const capabilities = Array.isArray(body.capabilities) ? body.capabilities.map(String).slice(0, 40) : safeJson(worker.capabilities, [])
    const agents = body.agents && typeof body.agents === 'object' ? body.agents : safeJson(worker.agents, {})
    db.prepare(`UPDATE workers SET name=?, version=?, status=?, current_task_id=?, project_paths=?, capabilities=?, agents=?, resources=?, last_heartbeat_at=? WHERE id=?`)
      .run(String(body.name || worker.name).slice(0, 100), String(body.version || worker.version).slice(0, 30), status, String(body.currentTaskId || '').slice(0, 100), JSON.stringify(projectPaths), JSON.stringify(capabilities), JSON.stringify(agents), JSON.stringify(body.resources && typeof body.resources === 'object' ? body.resources : safeJson(worker.resources, {})), now(), worker.id)
    return db.prepare('SELECT * FROM workers WHERE id = ?').get(worker.id)
  }

  function reclaimExpiredLeases() {
    const rows = db.prepare(`SELECT * FROM tasks WHERE status IN ('assigned','running') AND lease_until > 0 AND lease_until < ?`).all(now())
    for (const task of rows) {
      const worker = db.prepare('SELECT * FROM workers WHERE id = ?').get(task.worker_id)
      const offline = !worker || now() - Number(worker.last_heartbeat_at || 0) > heartbeatTimeoutMs
      const next = offline ? 'waiting-for-worker' : 'pending'
      db.prepare(`UPDATE tasks SET status=?, worker_id='', lease_until=0, lease_version=lease_version+1, error='lease-expired', progress=MAX(progress,0) WHERE id=? AND status IN ('assigned','running')`)
        .run(next, task.id)
      if (worker && worker.current_task_id === task.id) db.prepare('UPDATE workers SET current_task_id=\'\' WHERE id=?').run(worker.id)
      audit('system', 'task-lease-expired', { taskId: task.id, previousWorkerId: task.worker_id, nextStatus: next })
    }
  }

  async function routeWorkerRegister(req, res) {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST only' })
    const body = await readBody(req)
    if (Number(body.protocolVersion) !== WORKER_PROTOCOL_VERSION) return sendJson(res, 426, { ok: false, error: `unsupported worker protocol version (expected ${WORKER_PROTOCOL_VERSION})` })
    const bootstrapHash = hashToken(body.bootstrapToken)
    const bootstrap = db.prepare('SELECT * FROM bootstraps WHERE token_hash = ?').get(bootstrapHash)
    if (!bootstrap || bootstrap.used_at || bootstrap.expires_at <= now()) return sendJson(res, 403, { ok: false, error: 'invalid or expired bootstrap token' })
    if (!Array.isArray(body.projectPaths) || !body.projectPaths.length) return sendJson(res, 400, { ok: false, error: 'worker must report at least one project path' })
    const workerId = makeId('worker')
    const token = randomBytes(32).toString('hex')
    const name = String(body.name || bootstrap.name || 'worker').slice(0, 100)
    db.prepare(`INSERT INTO workers (id,name,token_hash,protocol_version,platform,arch,os,version,project_paths,capabilities,agents,resources,status,current_task_id,last_heartbeat_at,created_at,revoked_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)`)
      .run(workerId, name, hashToken(token), Number(body.protocolVersion), String(body.platform || 'unknown').slice(0, 30), String(body.arch || 'unknown').slice(0, 30), String(body.os || '').slice(0, 160), String(body.version || 'unknown').slice(0, 30), JSON.stringify(body.projectPaths.map(String).slice(0, 20)), JSON.stringify(Array.isArray(body.capabilities) ? body.capabilities.map(String).slice(0, 40) : []), JSON.stringify(body.agents && typeof body.agents === 'object' ? body.agents : {}), JSON.stringify(body.resources && typeof body.resources === 'object' ? body.resources : {}), 'online', '', now(), now())
    db.prepare('UPDATE bootstraps SET used_at=? WHERE token_hash=?').run(now(), bootstrapHash)
    audit('worker', 'worker-registered', { workerId, name, platform: body.platform, projects: body.projectPaths.length })
    return sendJson(res, 200, { workerId, workerToken: token, protocolVersion: WORKER_PROTOCOL_VERSION })
  }

  async function routeWorkerHeartbeat(req, res) {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST only' })
    const worker = requireWorker(req)
    const body = await readBody(req)
    const updated = touchWorker(worker, body)
    const active = db.prepare(`SELECT * FROM tasks WHERE id=? AND worker_id=? AND status IN ('assigned','running')`).get(String(body.currentTaskId || worker.current_task_id || ''), worker.id)
    if (active) db.prepare('UPDATE tasks SET lease_until=? WHERE id=?').run(now() + leaseMs, active.id)
    const cancelled = db.prepare(`SELECT id FROM tasks WHERE worker_id=? AND status='cancelled' AND id=?`).get(worker.id, String(body.currentTaskId || worker.current_task_id || ''))
    return sendJson(res, 200, { ok: true, protocolVersion: WORKER_PROTOCOL_VERSION, cancelTaskId: cancelled?.id || '' })
  }

  async function routeWorkerClaim(req, res) {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST only' })
    const worker = requireWorker(req)
    const body = await readBody(req)
    const current = db.prepare('SELECT * FROM workers WHERE id=?').get(worker.id)
    if (current.revoked_at) return sendJson(res, 403, { ok: false, error: 'worker revoked' })
    if (current.current_task_id) {
      const active = db.prepare(`SELECT id FROM tasks WHERE id=? AND worker_id=? AND status IN ('assigned','running')`).get(current.current_task_id, worker.id)
      if (active) return sendJson(res, 200, { ok: true, task: null, busy: true })
    }
    reclaimExpiredLeases()
    const task = db.prepare(`SELECT * FROM tasks WHERE requested_worker_id=? AND status IN ('pending','waiting-for-worker') AND (agent_id NOT LIKE 'agent-install%') ORDER BY created_at ASC LIMIT 1`).get(worker.id)
    if (!task) return sendJson(res, 200, { ok: true, task: null })
    // Agent availability is reported by this Worker on heartbeat/registration.
    const reported = safeJson(current.agents, {})
    const agentInfo = reported[task.agent_id] || {}
    if (agentInfo.installed === false) return sendJson(res, 200, { ok: true, task: null, blocked: 'agent-not-installed' })
    const projectAllowed = safeJson(current.project_paths, []).some((root) => pathWithin(root, task.project_path))
    if (!projectAllowed) return sendJson(res, 200, { ok: true, task: null, blocked: 'project-not-authorized' })
    const leaseVersion = Number(task.lease_version) + 1
    db.prepare(`UPDATE tasks SET status='assigned', worker_id=?, lease_until=?, lease_version=?, progress=MAX(progress,5) WHERE id=? AND status IN ('pending','waiting-for-worker')`)
      .run(worker.id, now() + leaseMs, leaseVersion, task.id)
    db.prepare('UPDATE workers SET status=\'busy\', current_task_id=? WHERE id=?').run(task.id, worker.id)
    audit('worker', 'task-assigned', { taskId: task.id, workerId: worker.id })
    return sendJson(res, 200, {
      ok: true,
      task: {
        id: task.id,
        agentId: task.agent_id,
        taskType: task.task_type,
        projectPath: task.project_path,
        prompt: task.prompt,
        requestedWorkerId: task.requested_worker_id,
        leaseVersion,
        leaseUntil: now() + leaseMs,
      },
    })
  }

  async function routeWorkerStart(req, res) {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST only' })
    const worker = requireWorker(req)
    const body = await readBody(req)
    const task = db.prepare('SELECT * FROM tasks WHERE id=?').get(String(body.taskId || ''))
    if (!task || task.worker_id !== worker.id) return sendJson(res, 409, { ok: false, error: 'task not assigned to worker' })
    if (task.status === 'cancelled') return sendJson(res, 200, { ok: true, cancelled: true })
    if (TERMINAL.has(task.status)) return sendJson(res, 200, { ok: true, terminal: true })
    if (task.status !== 'assigned') return sendJson(res, 409, { ok: false, error: `task is ${task.status}` })
    if (task.lease_until < now()) return sendJson(res, 409, { ok: false, error: 'lease expired' })
    db.prepare(`UPDATE tasks SET status='running', started_at=?, lease_until=? WHERE id=? AND status='assigned'`).run(now(), now() + leaseMs, task.id)
    audit('worker', 'task-started', { taskId: task.id, workerId: worker.id })
    return sendJson(res, 200, { ok: true, taskId: task.id, leaseUntil: now() + leaseMs })
  }

  async function routeWorkerLog(req, res) {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST only' })
    const worker = requireWorker(req)
    const body = await readBody(req)
    const task = db.prepare('SELECT id,logs FROM tasks WHERE id=? AND worker_id=?').get(String(body.taskId || ''), worker.id)
    if (!task) return sendJson(res, 404, { ok: false, error: 'task not found for worker' })
    const logs = safeJson(task.logs, [])
    const incoming = Array.isArray(body.lines) ? body.lines.slice(-50) : []
    for (const line of incoming) logs.push({ at: Number(line.at) || now(), level: String(line.level || 'info').slice(0, 12), text: String(line.text || '').slice(0, 500) })
    db.prepare('UPDATE tasks SET logs=? WHERE id=?').run(JSON.stringify(logs.slice(-200)), task.id)
    return sendJson(res, 200, { ok: true })
  }

  async function routeWorkerResult(req, res) {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST only' })
    const worker = requireWorker(req)
    const body = await readBody(req)
    const task = db.prepare('SELECT * FROM tasks WHERE id=?').get(String(body.taskId || ''))
    if (!task) return sendJson(res, 404, { ok: false, error: 'task not found' })
    if (task.worker_id !== worker.id) return sendJson(res, 409, { ok: false, error: 'task not assigned to this worker' })
    if (task.status === 'cancelled') return sendJson(res, 409, { ok: false, error: 'task cancelled' })
    if (TERMINAL.has(task.status)) return sendJson(res, 200, { ok: true, idempotent: true, status: task.status })
    if (body.leaseVersion != null && Number(body.leaseVersion) !== Number(task.lease_version)) return sendJson(res, 409, { ok: false, error: 'stale lease version' })
    const status = String(body.status || '')
    if (!['completed', 'failed', 'awaiting_auth'].includes(status)) return sendJson(res, 400, { ok: false, error: 'invalid result status' })
    const finalStatus = status === 'awaiting_auth' ? 'awaiting_auth' : status
    db.prepare(`UPDATE tasks SET status=?, result=?, error=?, exit_code=?, artifacts=?, progress=?, finished_at=? WHERE id=? AND status IN ('assigned','running')`)
      .run(finalStatus, String(body.result || '').slice(0, 50000), String(body.error || '').slice(0, 2000), body.exitCode == null ? null : Number(body.exitCode), JSON.stringify(Array.isArray(body.artifacts) ? body.artifacts.map(String).slice(0, 20) : []), finalStatus === 'completed' ? 100 : task.progress, now(), task.id)
    db.prepare('UPDATE workers SET current_task_id=\'\', status=\'ready\' WHERE id=?').run(worker.id)
    audit('worker', 'task-result', { taskId: task.id, workerId: worker.id, status: finalStatus, exitCode: body.exitCode ?? null })
    return sendJson(res, 200, { ok: true, taskId: task.id, status: finalStatus })
  }

  async function routeWorkerRotate(req, res) {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST only' })
    const worker = requireWorker(req)
    const token = randomBytes(32).toString('hex')
    db.prepare('UPDATE workers SET token_hash=? WHERE id=?').run(hashToken(token), worker.id)
    audit('worker', 'worker-token-rotated', { workerId: worker.id })
    return sendJson(res, 200, { ok: true, workerId: worker.id, workerToken: token })
  }

  async function routeAdminBridgeClients(req, res) {
    requireAdmin(req)
    if (req.method === 'GET') {
      const rows = db.prepare('SELECT * FROM bridge_clients ORDER BY created_at DESC').all()
      return sendJson(res, 200, { ok: true, bridgeClients: rows.map(bridgePublic) })
    }
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'GET/POST only' })
    const body = await readBody(req)
    const name = String(body.name || '').trim().slice(0, 100)
    if (!name) return sendJson(res, 400, { ok: false, error: 'name is required' })
    const targetWorkerIds = [...new Set((Array.isArray(body.targetWorkerIds) ? body.targetWorkerIds : []).map(String).filter(Boolean))].slice(0, 20)
    const projectPaths = [...new Set((Array.isArray(body.projectPaths) ? body.projectPaths : []).map(String).filter(Boolean))].slice(0, 20)
    const taskTypes = [...new Set((Array.isArray(body.taskTypes) ? body.taskTypes : []).map(String).filter((type) => TASK_TYPES.has(type)))].slice(0, 10)
    const agentIds = [...new Set((Array.isArray(body.agentIds) ? body.agentIds : []).map(String).filter((id) => ['codex', 'claude', 'dsh'].includes(id)))].slice(0, 10)
    const sourcePrefixes = [...new Set((Array.isArray(body.sourcePrefixes) ? body.sourcePrefixes : ['qq']).map(String).filter(Boolean))].slice(0, 10)
    if (!targetWorkerIds.length) return sendJson(res, 400, { ok: false, error: 'targetWorkerIds is required' })
    if (!projectPaths.length) return sendJson(res, 400, { ok: false, error: 'projectPaths is required' })
    if (!taskTypes.length) return sendJson(res, 400, { ok: false, error: 'taskTypes is required' })
    if (!agentIds.length) return sendJson(res, 400, { ok: false, error: 'agentIds is required' })
    if (!sourcePrefixes.length) return sendJson(res, 400, { ok: false, error: 'sourcePrefixes is required' })
    const maxRequestsPerMinute = Math.max(1, Math.min(600, Number(body.maxRequestsPerMinute) || 30))
    const scopes = { targetWorkerIds, projectPaths, taskTypes, agentIds, sourcePrefixes }
    const id = makeId('bridge')
    const token = randomBytes(32).toString('hex')
    db.prepare('INSERT INTO bridge_clients (id,name,token_hash,scope_json,max_tasks_per_minute,enabled,created_at,revoked_at) VALUES (?,?,?,?,?,?,?,0)')
      .run(id, name, hashToken(token), JSON.stringify(scopes), maxRequestsPerMinute, 1, now())
    audit('admin', 'bridge-client-created', { bridgeClientId: id, targetWorkerIds, projectPaths, taskTypes, agentIds, maxRequestsPerMinute })
    return sendJson(res, 201, { ok: true, bridgeClientId: id, bridgeToken: token, bridgeClient: bridgePublic(db.prepare('SELECT * FROM bridge_clients WHERE id=?').get(id)) })
  }

  async function routeAdminBridgeClientAction(req, res) {
    requireAdmin(req)
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST only' })
    const body = await readBody(req)
    const client = db.prepare('SELECT * FROM bridge_clients WHERE id=?').get(String(body.bridgeClientId || ''))
    if (!client) return sendJson(res, 404, { ok: false, error: 'bridge client not found' })
    if (body.action === 'revoke') {
      db.prepare('UPDATE bridge_clients SET enabled=0, revoked_at=? WHERE id=?').run(now(), client.id)
      audit('admin', 'bridge-client-revoked', { bridgeClientId: client.id })
      return sendJson(res, 200, { ok: true, bridgeClient: bridgePublic(db.prepare('SELECT * FROM bridge_clients WHERE id=?').get(client.id)) })
    }
    if (body.action === 'rotate') {
      const token = randomBytes(32).toString('hex')
      db.prepare('UPDATE bridge_clients SET token_hash=?, enabled=1, revoked_at=0 WHERE id=?').run(hashToken(token), client.id)
      audit('admin', 'bridge-client-rotated', { bridgeClientId: client.id })
      return sendJson(res, 200, { ok: true, bridgeClientId: client.id, bridgeToken: token, bridgeClient: bridgePublic(db.prepare('SELECT * FROM bridge_clients WHERE id=?').get(client.id)) })
    }
    return sendJson(res, 400, { ok: false, error: 'unknown action' })
  }

  function bridgeTask(req, taskId) {
    const client = requireBridge(req)
    checkBridgeRate(client)
    return { client, task: db.prepare('SELECT * FROM tasks WHERE id=? AND bridge_client_id=?').get(String(taskId || ''), client.id) }
  }

  async function routeBridgeTasks(req, res) {
    const client = requireBridge(req)
    checkBridgeRate(client)
    if (req.method === 'GET') {
      const url = new URL(req.url, 'http://local')
      const sourceMessageId = String(url.searchParams.get('sourceMessageId') || '')
      const rows = sourceMessageId
        ? db.prepare('SELECT * FROM tasks WHERE bridge_client_id=? AND source_message_id=? ORDER BY created_at DESC LIMIT 20').all(client.id, sourceMessageId)
        : db.prepare('SELECT * FROM tasks WHERE bridge_client_id=? ORDER BY created_at DESC LIMIT 50').all(client.id)
      return sendJson(res, 200, { ok: true, tasks: rows.map(publicTask) })
    }
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'GET/POST only' })
    const body = await readBody(req)
    const requestedWorkerId = String(body.requestedWorkerId || '').slice(0, 100)
    const agentId = String(body.agentId || 'codex')
    const taskType = String(body.taskType || 'codex-review')
    const projectPath = String(body.projectPath || '')
    const source = String(body.source || 'qq').slice(0, 30)
    const sourceMessageId = String(body.sourceMessageId || '').slice(0, 120)
    if (!requestedWorkerId || !projectPath || !sourceMessageId) return sendJson(res, 400, { ok: false, error: 'requestedWorkerId, projectPath and sourceMessageId are required' })
    const scope = bridgeScopeAllows(client, source, requestedWorkerId, projectPath, taskType, agentId)
    if (!scope.workerOk || !scope.projectOk || !scope.taskOk || !scope.agentOk || !scope.sourceOk) {
      audit('bridge', 'bridge-scope-denied', { bridgeClientId: client.id, requestedWorkerId, projectPath, taskType, agentId })
      return sendJson(res, 403, { ok: false, error: 'task is outside bridge scope' })
    }
    const worker = db.prepare('SELECT * FROM workers WHERE id=?').get(requestedWorkerId)
    if (!worker || worker.revoked_at) return sendJson(res, 404, { ok: false, error: 'target worker not found or revoked' })
    const projects = safeJson(worker.project_paths, [])
    if (!projects.some((root) => normalizePath(root) === normalizePath(projectPath))) return sendJson(res, 400, { ok: false, error: 'projectPath is not authorized on target worker' })
    const agents = safeJson(worker.agents, {})
    if (agents[agentId] && agents[agentId].installed === false) return sendJson(res, 409, { ok: false, error: `${agentId} is not installed on target worker` })
    const storedSource = `bridge:${client.id}`
    const existing = db.prepare('SELECT * FROM tasks WHERE source=? AND source_message_id=?').get(storedSource, sourceMessageId)
    if (existing) return sendJson(res, 200, { ok: true, duplicate: true, task: publicTask(existing) })
    const online = now() - Number(worker.last_heartbeat_at || 0) <= heartbeatTimeoutMs
    const id = makeId('task')
    const status = online ? 'pending' : 'waiting-for-worker'
    db.prepare(`INSERT INTO tasks (id,source,source_message_id,requested_worker_id,worker_id,agent_id,task_type,project_path,prompt,status,lease_until,lease_version,progress,result,error,exit_code,artifacts,logs,created_at,started_at,finished_at,bridge_client_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,?)`)
      .run(id, storedSource, sourceMessageId, requestedWorkerId, '', agentId, taskType, projectPath, String(body.prompt || 'Read-only code review. Do not modify files.').slice(0, 8000), status, 0, 0, 0, '', online ? '' : 'waiting-for-worker', null, '[]', JSON.stringify([{ at: now(), level: 'info', text: `created by bridge ${client.name}; target ${requestedWorkerId}` }]), now(), client.id)
    audit('bridge', 'bridge-task-created', { bridgeClientId: client.id, taskId: id, requestedWorkerId, taskType, agentId, source })
    return sendJson(res, 201, { ok: true, task: publicTask(db.prepare('SELECT * FROM tasks WHERE id=?').get(id)) })
  }

  async function routeBridgeTask(req, res) {
    const parts = String(new URL(req.url, 'http://local').pathname).split('/').filter(Boolean)
    const cancelPath = parts.at(-1) === 'cancel'
    const taskId = String(cancelPath ? parts.at(-2) : parts.at(-1) || '')
    const { client, task } = bridgeTask(req, taskId)
    if (!task) return sendJson(res, 404, { ok: false, error: 'task not found' })
    if (req.method === 'GET') {
      audit('bridge', 'bridge-task-read', { bridgeClientId: client.id, taskId: task.id })
      return sendJson(res, 200, { ok: true, task: publicTask(task) })
    }
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'GET/POST only' })
    const body = await readBody(req)
    if (!cancelPath && body.action !== 'cancel') return sendJson(res, 400, { ok: false, error: 'only cancel action is supported' })
    if (TERMINAL.has(task.status)) return sendJson(res, 409, { ok: false, error: `task is ${task.status}` })
    db.prepare(`UPDATE tasks SET status='cancelled', error='cancelled', finished_at=? WHERE id=?`).run(now(), task.id)
    audit('bridge', 'bridge-task-cancelled', { bridgeClientId: client.id, taskId: task.id })
    return sendJson(res, 200, { ok: true, task: publicTask(db.prepare('SELECT * FROM tasks WHERE id=?').get(task.id)) })
  }

  async function routeAdminBootstrap(req, res) {
    requireAdmin(req)
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST only' })
    const body = await readBody(req)
    const token = randomBytes(24).toString('hex')
    const expiresAt = now() + 15 * 60_000
    db.prepare('INSERT INTO bootstraps (token_hash,name,created_at,expires_at,used_at) VALUES (?,?,?,?,0)').run(hashToken(token), String(body.name || '').slice(0, 100), now(), expiresAt)
    audit('admin', 'worker-bootstrap-created', { expiresAt })
    return sendJson(res, 200, { ok: true, bootstrapToken: token, expiresAt })
  }

  async function routeAdminTaskCreate(req, res) {
    requireAdmin(req)
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST only' })
    const body = await readBody(req)
    const requestedWorkerId = String(body.requestedWorkerId || '').slice(0, 100)
    if (!requestedWorkerId) return sendJson(res, 400, { ok: false, error: 'requestedWorkerId is required (strict target)' })
    const worker = db.prepare('SELECT * FROM workers WHERE id=?').get(requestedWorkerId)
    if (!worker || worker.revoked_at) return sendJson(res, 404, { ok: false, error: 'target worker not found or revoked' })
    const taskType = String(body.taskType || 'codex-review')
    if (!TASK_TYPES.has(taskType)) return sendJson(res, 400, { ok: false, error: 'unsupported taskType' })
    const source = String(body.source || 'admin').slice(0, 30)
    const sourceMessageId = String(body.sourceMessageId || '').slice(0, 100)
    if (sourceMessageId) {
      const existing = db.prepare('SELECT * FROM tasks WHERE source=? AND source_message_id=?').get(source, sourceMessageId)
      if (existing) return sendJson(res, 200, { ok: true, duplicate: true, task: publicTask(existing) })
    }
    const agentId = String(body.agentId || 'codex')
    if (!['codex', 'claude', 'dsh'].includes(agentId)) return sendJson(res, 400, { ok: false, error: 'unsupported agentId' })
    const projectPath = String(body.projectPath || '')
    if (!projectPath) return sendJson(res, 400, { ok: false, error: 'projectPath is required' })
    const projects = safeJson(worker.project_paths, [])
    if (!projects.some((root) => pathWithin(root, projectPath))) return sendJson(res, 400, { ok: false, error: 'projectPath is not authorized on target worker' })
    const agents = safeJson(worker.agents, {})
    if (agents[agentId] && agents[agentId].installed === false) return sendJson(res, 409, { ok: false, error: `${agentId} is not installed on target worker` })
    const online = now() - Number(worker.last_heartbeat_at || 0) <= heartbeatTimeoutMs
    const id = makeId('task')
    const status = online ? 'pending' : 'waiting-for-worker'
    db.prepare(`INSERT INTO tasks (id,source,source_message_id,requested_worker_id,worker_id,agent_id,task_type,project_path,prompt,status,lease_until,lease_version,progress,result,error,exit_code,artifacts,logs,created_at,started_at,finished_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,0)`)
      .run(id, source, sourceMessageId, requestedWorkerId, '', agentId, taskType, projectPath, String(body.prompt || 'Read-only code review. Do not modify files.').slice(0, 8000), status, 0, 0, 0, '', online ? '' : 'waiting-for-worker', null, '[]', JSON.stringify([{ at: now(), level: 'info', text: `created; target ${requestedWorkerId}; ${online ? 'worker online' : 'worker offline'}` }]), now())
    audit('admin', 'task-created', { taskId: id, requestedWorkerId, taskType, agentId })
    return sendJson(res, 200, { ok: true, task: publicTask(db.prepare('SELECT * FROM tasks WHERE id=?').get(id)) })
  }

  async function routeAdminTasks(req, res) {
    requireAdmin(req)
    if (req.method === 'GET') {
      const status = new URL(req.url, 'http://local').searchParams.get('status')
      const rows = status
        ? db.prepare('SELECT * FROM tasks WHERE status=? ORDER BY created_at DESC LIMIT 200').all(status)
        : db.prepare('SELECT * FROM tasks ORDER BY created_at DESC LIMIT 200').all()
      return sendJson(res, 200, { ok: true, tasks: rows.map(publicTask) })
    }
    if (req.method === 'POST') return routeAdminTaskCreate(req, res)
    return sendJson(res, 405, { ok: false, error: 'GET/POST only' })
  }

  async function routeAdminTaskAction(req, res) {
    requireAdmin(req)
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST only' })
    const body = await readBody(req)
    const task = db.prepare('SELECT * FROM tasks WHERE id=?').get(String(body.taskId || ''))
    if (!task) return sendJson(res, 404, { ok: false, error: 'task not found' })
    if (body.action === 'cancel') {
      if (TERMINAL.has(task.status)) return sendJson(res, 409, { ok: false, error: `task is ${task.status}` })
      db.prepare(`UPDATE tasks SET status='cancelled', error='cancelled', finished_at=? WHERE id=?`).run(now(), task.id)
      audit('admin', 'task-cancelled', { taskId: task.id })
      return sendJson(res, 200, { ok: true, task: publicTask(db.prepare('SELECT * FROM tasks WHERE id=?').get(task.id)) })
    }
    if (body.action === 'retry') {
      if (!TERMINAL.has(task.status) || task.status === 'completed') return sendJson(res, 409, { ok: false, error: 'only failed/cancelled/timeout can be retried' })
      db.prepare(`UPDATE tasks SET status='pending', worker_id='', lease_until=0, lease_version=lease_version+1, result='', error='', exit_code=NULL, artifacts='[]', progress=0, started_at=0, finished_at=0 WHERE id=?`).run(task.id)
      audit('admin', 'task-retried', { taskId: task.id })
      return sendJson(res, 200, { ok: true, task: publicTask(db.prepare('SELECT * FROM tasks WHERE id=?').get(task.id)) })
    }
    return sendJson(res, 400, { ok: false, error: 'unknown action' })
  }

  async function routeAdminWorkers(req, res) {
    requireAdmin(req)
    if (req.method === 'GET') {
      const rows = db.prepare('SELECT * FROM workers ORDER BY created_at DESC').all()
      return sendJson(res, 200, { ok: true, workers: rows.map(publicWorker) })
    }
    return sendJson(res, 405, { ok: false, error: 'GET only' })
  }

  async function routeAdminWorkerAction(req, res) {
    requireAdmin(req)
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST only' })
    const body = await readBody(req)
    const worker = db.prepare('SELECT * FROM workers WHERE id=?').get(String(body.workerId || ''))
    if (!worker) return sendJson(res, 404, { ok: false, error: 'worker not found' })
    if (body.action === 'revoke') {
      db.prepare('UPDATE workers SET revoked_at=?, status=\'revoked\', current_task_id=\'\' WHERE id=?').run(now(), worker.id)
      for (const task of db.prepare(`SELECT * FROM tasks WHERE worker_id=? AND status IN ('assigned','running')`).all(worker.id)) {
        db.prepare(`UPDATE tasks SET status='failed', error='worker-revoked', finished_at=? WHERE id=?`).run(now(), task.id)
      }
      audit('admin', 'worker-revoked', { workerId: worker.id })
      return sendJson(res, 200, { ok: true })
    }
    if (body.action === 'rotate') {
      const token = randomBytes(32).toString('hex')
      db.prepare('UPDATE workers SET token_hash=? WHERE id=?').run(hashToken(token), worker.id)
      audit('admin', 'worker-token-rotated', { workerId: worker.id })
      return sendJson(res, 200, { ok: true, workerToken: token })
    }
    return sendJson(res, 400, { ok: false, error: 'unknown action' })
  }

  async function routeAdminState(req, res) {
    requireAdmin(req)
    reclaimExpiredLeases()
    const workers = db.prepare('SELECT * FROM workers ORDER BY created_at DESC').all().map(publicWorker)
    const tasks = db.prepare('SELECT * FROM tasks ORDER BY created_at DESC LIMIT 100').all().map(publicTask)
    const auditRows = db.prepare('SELECT id,at,actor,kind,detail FROM audit ORDER BY id DESC LIMIT 200').all().map((row) => ({ ...row, detail: safeJson(row.detail, {}) }))
    return sendJson(res, 200, { ok: true, version: VERSION, protocolVersion: WORKER_PROTOCOL_VERSION, workers, tasks, audit: auditRows })
  }

  async function handler(req, res) {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
      const path = url.pathname
      if (req.method === 'GET' && path === '/health') return sendJson(res, 200, { ok: true, version: VERSION, protocolVersion: WORKER_PROTOCOL_VERSION })
      if (path.startsWith('/the-one-agent-control/workers/')) {
        const name = path.slice('/the-one-agent-control/workers/'.length)
        if (name === 'register') return await routeWorkerRegister(req, res)
        if (name === 'heartbeat') return await routeWorkerHeartbeat(req, res)
        if (name === 'claim') return await routeWorkerClaim(req, res)
        if (name === 'start') return await routeWorkerStart(req, res)
        if (name === 'log') return await routeWorkerLog(req, res)
        if (name === 'result') return await routeWorkerResult(req, res)
        if (name === 'rotate') return await routeWorkerRotate(req, res)
        return sendJson(res, 404, { ok: false, error: 'worker route not found' })
      }
      if (path === '/admin/v1/state') return await routeAdminState(req, res)
      if (path === '/admin/v1/bootstrap') return await routeAdminBootstrap(req, res)
      if (path === '/admin/v1/bridge-clients') return await routeAdminBridgeClients(req, res)
      if (path === '/admin/v1/bridge-clients/action') return await routeAdminBridgeClientAction(req, res)
      if (path === '/admin/v1/tasks') return await routeAdminTasks(req, res)
      if (path === '/admin/v1/tasks/action') return await routeAdminTaskAction(req, res)
      if (path === '/admin/v1/workers') return await routeAdminWorkers(req, res)
      if (path === '/admin/v1/workers/action') return await routeAdminWorkerAction(req, res)
      if (path === '/bridge/v1/tasks') return await routeBridgeTasks(req, res)
      if (path.startsWith('/bridge/v1/tasks/')) return await routeBridgeTask(req, res)
      return sendJson(res, 404, { ok: false, error: 'route not found' })
    } catch (error) {
      sendJson(res, error.statusCode || 500, { ok: false, error: String(error.message || 'internal error').slice(0, 300) })
    }
  }

  reclaimExpiredLeases()
  const cert = tlsCert ? readFileSync(tlsCert, 'utf8') : ''
  const key = tlsKey ? readFileSync(tlsKey, 'utf8') : ''
  const server = cert && key ? https.createServer({ cert, key }, handler) : http.createServer(handler)
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen)
    server.listen(port, host, () => resolveListen())
  })
  const actualPort = server.address().port
  const reclaimTimer = setInterval(() => { try { reclaimExpiredLeases() } catch { /* logged by caller */ } }, 30_000)
  reclaimTimer.unref?.()
  audit('system', 'cloud-control-started', { host, port: actualPort, tls: Boolean(cert && key), trustedPrivateHttp, dataDir })
  const close = async () => {
    clearInterval(reclaimTimer)
    await new Promise((resolveClose) => server.close(() => resolveClose()))
    try { db.close() } catch { /* ignore */ }
  }
  return { server, port: actualPort, host, version: VERSION, protocolVersion: WORKER_PROTOCOL_VERSION, dataDir, dbFile, close }
}

async function main() {
  try {
    const service = await startCloudControl()
    console.log(`[cloud-control] listening host=${service.host} port=${service.port} version=${service.version}`)
    const shutdown = async () => { await service.close(); process.exit(0) }
    process.on('SIGINT', shutdown)
    process.on('SIGTERM', shutdown)
  } catch (error) {
    console.error(`[cloud-control] fatal: ${error.message}`)
    process.exit(1)
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main()

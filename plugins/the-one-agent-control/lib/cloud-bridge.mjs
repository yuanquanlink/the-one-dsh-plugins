/**
 * The One · Agent Control V1.5 — independent Cloud Bridge prototype.
 *
 * This module deliberately has no dependency on the running DSH host, the
 * Portable Worker, QQ/OneBot, credentials, or the cloud control service's
 * source tree. It talks to the cloud admin API through an injected HTTP client
 * and an injected auth provider. No token is read, stored, logged or accepted
 * as a constructor argument.
 *
 * Intended minimal flow:
 *   QQ event (local)
 *     → bridge.submitTask({ sourceMessageId, requestedWorkerId, ... })
 *     → cloud queue
 *     → bridge.refreshTask()/waitForTask()
 *     → local caller maps terminal state back to QQ.
 *
 * The bridge is intentionally not wired into lib/index.js yet.
 */

export const BRIDGE_VERSION = '0.1.0'

export const SCOPED_BRIDGE_PATHS = Object.freeze({
  taskCreate: '/bridge/v1/tasks',
  taskList: '/bridge/v1/tasks',
  taskSourceLookup: '/bridge/v1/tasks?sourceMessageId={id}',
  taskById: '/bridge/v1/tasks/{id}',
  taskCancel: '/bridge/v1/tasks/{id}/cancel',
})

export const CLOUD_TASK_STATE = Object.freeze({
  pending: 'pending',
  'waiting-for-worker': 'waiting',
  provisioning: 'provisioning',
  assigned: 'in_progress',
  running: 'in_progress',
  awaiting_auth: 'awaiting_auth',
  completed: 'completed',
  failed: 'failed',
  cancelled: 'cancelled',
  timeout: 'timeout',
})

export const TERMINAL_STATES = Object.freeze(new Set(['completed', 'failed', 'cancelled', 'timeout']))
export const ACTIVE_STATES = Object.freeze(new Set(['pending', 'waiting', 'provisioning', 'in_progress', 'awaiting_auth']))

export class CloudBridgeError extends Error {
  constructor(message, { code = 'CLOUD_BRIDGE_ERROR', status = 0, retryable = false, cause = null, body = null } = {}) {
    super(message)
    this.name = 'CloudBridgeError'
    this.code = code
    this.status = status
    this.retryable = retryable
    this.cause = cause
    this.body = body
  }
}

function clean(value, max = 2000) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max)
}

function toState(status) {
  return CLOUD_TASK_STATE[String(status || '')] || 'unknown'
}

function normalizeTask(input) {
  if (!input || typeof input !== 'object' || !input.id) throw new CloudBridgeError('cloud response did not contain a task id', { code: 'INVALID_CLOUD_TASK' })
  return {
    cloudTaskId: String(input.id),
    sourceMessageId: clean(input.sourceMessageId, 120),
    requestedWorkerId: clean(input.requestedWorkerId, 120),
    workerId: clean(input.workerId, 120),
    agentId: clean(input.agentId, 40),
    taskType: clean(input.taskType, 60),
    projectPath: clean(input.projectPath, 500),
    status: clean(input.status, 40),
    state: toState(input.status),
    leaseVersion: Number(input.leaseVersion) || 0,
    leaseUntil: Number(input.leaseUntil) || 0,
    progress: Number(input.progress) || 0,
    result: String(input.result || ''),
    error: clean(input.error, 2000),
    exitCode: input.exitCode == null ? null : Number(input.exitCode),
    artifacts: Array.isArray(input.artifacts) ? input.artifacts.map(String).slice(0, 20) : [],
    createdAt: Number(input.createdAt) || 0,
    startedAt: Number(input.startedAt) || 0,
    finishedAt: Number(input.finishedAt) || 0,
  }
}

function requireString(value, name) {
  const text = clean(value, 500)
  if (!text) throw new CloudBridgeError(`${name} is required`, { code: 'INVALID_ARGUMENT' })
  return text
}

function validateBaseUrl(baseUrl) {
  let url
  try { url = new URL(String(baseUrl)) } catch { throw new CloudBridgeError('baseUrl must be an absolute HTTP(S) URL', { code: 'INVALID_BASE_URL' }) }
  if (!['http:', 'https:'].includes(url.protocol)) throw new CloudBridgeError('baseUrl must use HTTP or HTTPS', { code: 'INVALID_BASE_URL' })
  if (url.username || url.password) throw new CloudBridgeError('baseUrl must not contain credentials', { code: 'INVALID_BASE_URL' })
  return url.toString().replace(/\/$/, '')
}

/**
 * @param {object} options
 * @param {string} options.baseUrl cloud control origin (no admin token)
 * @param {(request: {method:string,url:string,headers:object,body:any,timeoutMs:number}) => Promise<{status:number,body:any}>} options.httpClient
 * @param {(context: {method:string,url:string}) => Promise<object>|object} options.authProvider
 * @param {(event: object) => void} [options.onTransition]
 * @param {{maxAttempts?: number, baseDelayMs?: number, maxDelayMs?: number}} [options.retry]
 * @param {(ms:number)=>Promise<void>} [options.sleep]
 * @param {() => number} [options.now]
 * @param {object} [options.paths]
 * @param {object} [options.logger]
 */
export function createCloudBridge(options = {}) {
  const baseUrl = validateBaseUrl(options.baseUrl)
  if (typeof options.httpClient !== 'function') throw new CloudBridgeError('httpClient is required', { code: 'INVALID_ARGUMENT' })
  if (typeof options.authProvider !== 'function') throw new CloudBridgeError('authProvider is required', { code: 'INVALID_ARGUMENT' })
  const httpClient = options.httpClient
  const authProvider = options.authProvider
  const now = options.now || (() => Date.now())
  const sleep = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
  const logger = options.logger || { debug() {}, warn() {} }
  const onTransition = typeof options.onTransition === 'function' ? options.onTransition : () => {}
  const timeoutMs = Number(options.timeoutMs) || 15000
  const retry = {
    maxAttempts: Math.max(1, Math.min(6, Number(options.retry?.maxAttempts) || 3)),
    baseDelayMs: Math.max(0, Math.min(5000, Number(options.retry?.baseDelayMs) || 100)),
    maxDelayMs: Math.max(0, Math.min(30000, Number(options.retry?.maxDelayMs) || 2000)),
  }
  const paths = {
    taskCreate: options.paths?.taskCreate || '/admin/v1/tasks',
    taskList: options.paths?.taskList || '/admin/v1/tasks',
    taskSourceLookup: options.paths?.taskSourceLookup || '',
    taskById: options.paths?.taskById || '',
    taskAction: options.paths?.taskAction || '/admin/v1/tasks/action',
    taskCancel: options.paths?.taskCancel || '',
    workers: options.paths?.workers || '/admin/v1/workers',
  }
  const associations = new Map() // sourceMessageId -> task
  const byTaskId = new Map() // cloudTaskId -> task
  const inFlight = new Map() // sourceMessageId -> Promise

  function emit(previousState, task, reason) {
    if (previousState === task.state && reason !== 'submitted') return
    try {
      onTransition({ previousState, state: task.state, task, reason })
    } catch (error) {
      logger.warn?.('cloud-bridge transition listener failed: ' + clean(error?.message, 200))
    }
  }

  function associate(task) {
    if (task.sourceMessageId) associations.set(task.sourceMessageId, task)
    byTaskId.set(task.cloudTaskId, task)
    return task
  }

  async function authHeaders(context) {
    let headers
    try {
      headers = await authProvider(context)
    } catch (error) {
      throw new CloudBridgeError('cloud auth provider failed', { code: 'AUTH_UNAVAILABLE', retryable: false, cause: error })
    }
    if (!headers || typeof headers !== 'object' || Array.isArray(headers)) throw new CloudBridgeError('authProvider must return a headers object', { code: 'INVALID_AUTH_HEADERS' })
    // Only allow headers, never tokens in URLs or logs.
    return Object.fromEntries(Object.entries(headers).map(([key, value]) => [String(key), String(value)]))
  }

  function retryableStatus(status) {
    return status === 408 || status === 425 || status === 429 || status >= 500
  }

  async function request(method, path, body, { maxAttempts = retry.maxAttempts, canSubmit } = {}) {
    const url = `${baseUrl}${path}`
    let lastError = null
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const headers = { accept: 'application/json', ...(await authHeaders({ method, url })) }
        if (body !== undefined) headers['content-type'] = 'application/json'
        if (canSubmit && !canSubmit()) throw new CloudBridgeError('submission blocked by emergency stop', { code: 'SUBMISSION_STOPPED' })
        const response = await httpClient({ method, url, headers, body, timeoutMs })
        if (!response || typeof response.status !== 'number') throw new CloudBridgeError('httpClient returned an invalid response', { code: 'INVALID_HTTP_RESPONSE' })
        if (response.status >= 200 && response.status < 300) {
          if (response.body && response.body.ok === false) throw new CloudBridgeError(clean(response.body.error, 300) || 'cloud rejected request', { code: 'CLOUD_REJECTED', status: response.status, body: response.body })
          return response.body || {}
        }
        const cloudMessage = clean(response.body?.error || response.body?.message, 300)
        const retryable = retryableStatus(response.status)
        const error = new CloudBridgeError(cloudMessage || `cloud HTTP ${response.status}`, {
          code: response.status === 401 || response.status === 403 ? 'AUTH_REJECTED' : 'CLOUD_HTTP_ERROR',
          status: response.status,
          retryable,
          body: response.body,
        })
        lastError = error
        if (!retryable) throw error
      } catch (error) {
        if (error instanceof CloudBridgeError && !error.retryable) throw error
        lastError = error instanceof CloudBridgeError
          ? error
          : new CloudBridgeError(`cloud request failed: ${clean(error?.message, 200)}`, { code: 'NETWORK_ERROR', retryable: true, cause: error })
      }
      if (attempt < maxAttempts) {
        const delay = Math.min(retry.maxDelayMs, retry.baseDelayMs * (2 ** (attempt - 1)))
        logger.warn?.(`cloud bridge retry ${attempt}/${maxAttempts - 1} for ${method} ${path.split('?')[0]}`)
        await sleep(delay)
      }
    }
    throw lastError || new CloudBridgeError('cloud request failed', { code: 'NETWORK_ERROR', retryable: true })
  }

  async function listTasks({ status = '' } = {}) {
    const query = status ? `?status=${encodeURIComponent(status)}` : ''
    const body = await request('GET', `${paths.taskList}${query}`)
    const rows = Array.isArray(body.tasks) ? body.tasks : []
    return rows.map(normalizeTask)
  }

  async function getTask(taskId) {
    const id = requireString(taskId, 'taskId')
    const previous = byTaskId.get(id)?.state || ''
    let found
    if (paths.taskById) {
      const body = await request('GET', paths.taskById.replace('{id}', encodeURIComponent(id)))
      found = normalizeTask(body.task)
    } else {
      const rows = await listTasks()
      found = rows.find((task) => task.cloudTaskId === id)
    }
    if (!found) throw new CloudBridgeError(`cloud task not found: ${id}`, { code: 'TASK_NOT_FOUND', status: 404 })
    const task = associate({ ...found, sourceMessageId: found.sourceMessageId || byTaskId.get(id)?.sourceMessageId || '' })
    emit(previous, task, 'refresh')
    return task
  }

  async function getTaskBySourceMessageId(sourceMessageId) {
    const key = requireString(sourceMessageId, 'sourceMessageId')
    const known = associations.get(key)
    if (known) return known
    const rows = paths.taskSourceLookup
      ? (await request('GET', paths.taskSourceLookup.replace('{id}', encodeURIComponent(key)))).tasks?.map(normalizeTask) || []
      : await listTasks()
    const found = rows.find((task) => task.sourceMessageId === key)
    if (!found) throw new CloudBridgeError(`cloud task not found for sourceMessageId: ${key}`, { code: 'TASK_NOT_FOUND', status: 404 })
    const task = associate(found)
    emit('', task, 'source-lookup')
    return task
  }

  async function submitTask(input = {}, { canSubmit } = {}) {
    const sourceMessageId = requireString(input.sourceMessageId, 'sourceMessageId')
    const requestedWorkerId = requireString(input.requestedWorkerId, 'requestedWorkerId')
    const agentId = requireString(input.agentId || 'codex', 'agentId')
    const taskType = requireString(input.taskType || 'codex-review', 'taskType')
    const projectPath = requireString(input.projectPath, 'projectPath')
    const prompt = requireString(input.prompt, 'prompt')
    const source = clean(input.source || 'qq', 30)
    if (associations.has(sourceMessageId)) {
      const task = associations.get(sourceMessageId)
      return { duplicate: true, task, association: task }
    }
    if (inFlight.has(sourceMessageId)) return inFlight.get(sourceMessageId)
    const payload = {
      requestedWorkerId,
      agentId,
      taskType,
      projectPath,
      prompt,
      source,
      sourceMessageId,
    }
    const promise = (async () => {
      const body = await request('POST', paths.taskCreate, payload, { canSubmit, maxAttempts: 1 })
      const task = associate({ ...normalizeTask(body.task), sourceMessageId })
      const duplicate = body.duplicate === true
      emit('', task, 'submitted')
      return { duplicate, task, association: task }
    })().finally(() => { inFlight.delete(sourceMessageId) })
    inFlight.set(sourceMessageId, promise)
    return promise
  }

  async function refreshTask(taskId) {
    return getTask(taskId)
  }

  async function refreshBySourceMessageId(sourceMessageId) {
    const known = associations.get(requireString(sourceMessageId, 'sourceMessageId'))
    if (!known) return getTaskBySourceMessageId(sourceMessageId)
    return getTask(known.cloudTaskId)
  }

  async function cancelTask(taskId) {
    const id = requireString(taskId, 'taskId')
    const previous = byTaskId.get(id)?.state || ''
    const body = paths.taskCancel
      ? await request('POST', paths.taskCancel.replace('{id}', encodeURIComponent(id)), {})
      : await request('POST', paths.taskAction, { taskId: id, action: 'cancel' })
    const task = body.task ? associate(normalizeTask(body.task)) : null
    if (task) emit(previous, task, 'cancelled')
    return task
  }

  async function listWorkers() {
    const body = await request('GET', paths.workers)
    return Array.isArray(body.workers) ? body.workers : []
  }

  async function waitForTask(taskId, { timeoutMs: waitTimeoutMs = 10 * 60_000, intervalMs = 2000 } = {}) {
    const id = requireString(taskId, 'taskId')
    const started = now()
    let task = byTaskId.get(id) || null
    while (!task || !TERMINAL_STATES.has(task.state)) {
      if (now() - started >= waitTimeoutMs) throw new CloudBridgeError(`timed out waiting for cloud task ${id}`, { code: 'WAIT_TIMEOUT', retryable: false })
      await sleep(intervalMs)
      task = await getTask(id)
    }
    return task
  }

  return {
    version: BRIDGE_VERSION,
    baseUrl,
    submitTask,
    getTask,
    getTaskBySourceMessageId,
    refreshTask,
    refreshBySourceMessageId,
    cancelTask,
    listTasks,
    listWorkers,
    waitForTask,
    associationFor: (sourceMessageId) => associations.get(String(sourceMessageId || '')) || null,
    taskFor: (taskId) => byTaskId.get(String(taskId || '')) || null,
    knownAssociations: () => [...associations.values()],
  }
}

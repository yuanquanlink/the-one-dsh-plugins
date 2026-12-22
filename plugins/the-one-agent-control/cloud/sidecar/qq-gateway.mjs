#!/usr/bin/env node
/**
 * Minimal cloud QQ Gateway sidecar.
 *
 * Connects to a local OneBot v11 WebSocket, enforces a fixed owner allowlist,
 * forwards private /cloud-review to the scoped Bridge API, and returns replies.
 * It never talks to the Admin API and never exposes an inbound HTTP port.
 */
import { promises as fs } from 'node:fs'
import { dirname, join } from 'node:path'
import { createCloudBridge, SCOPED_BRIDGE_PATHS } from '../../lib/cloud-bridge.mjs'
import { createBridgeTokenFileAuthProvider, createBridgeHttpClient } from '../../lib/qq-cloud-auth.mjs'
import { createQqCloudAdapter, createFileAssociationStore } from '../../lib/qq-cloud-adapter.mjs'

function env(name, fallback = '') { return String(process.env[name] || fallback) }
function fail(message) { console.error(`qq-gateway: ${message}`); process.exit(1) }
function sanitize(value, max = 40) { return String(value || '').replace(/[^0-9A-Za-z_-]/g, '').slice(0, max) }

const CONTROL_URL = env('CONTROL_URL')
const BRIDGE_TOKEN_FILE = env('BRIDGE_TOKEN_FILE')
const TARGET_WORKER_ID = env('TARGET_WORKER_ID')
const PROJECT = env('SMOKE_PROJECT')
const ONEBOT_WS_URL = env('ONEBOT_WS_URL')
const ONEBOT_TOKEN = env('ONEBOT_ACCESS_TOKEN')
const OWNER_IDS = new Set(env('QQ_OWNER_IDS').split(',').map((v) => sanitize(v)).filter(Boolean))
const STATE_DIR = env('QQ_GATEWAY_STATE', '/var/lib/qq-gateway')
const STOP_FILE = env('QQ_GATEWAY_STOP_FILE', '/var/lib/qq-gateway/STOP')
const POLL_MS = Math.max(1000, Math.min(60000, Number(env('QQ_GATEWAY_POLL_MS', '2000')) || 2000))
const MAX_REPLY = Math.max(100, Math.min(3500, Number(env('QQ_GATEWAY_MAX_REPLY', '1200')) || 1200))
const AGENT_ID = env('QQ_AGENT_ID', 'dsh')
const TASK_TYPE = env('QQ_TASK_TYPE', 'dsh-review')

if (!CONTROL_URL || !BRIDGE_TOKEN_FILE || !TARGET_WORKER_ID || !PROJECT || !ONEBOT_WS_URL) fail('missing required environment')
if (!OWNER_IDS.size) fail('QQ_OWNER_IDS is empty')
let onebotEndpoint
try { onebotEndpoint = new URL(ONEBOT_WS_URL) } catch { fail('invalid ONEBOT_WS_URL') }
if (onebotEndpoint.protocol !== 'ws:' || onebotEndpoint.hostname !== '127.0.0.1' || onebotEndpoint.username || onebotEndpoint.password || onebotEndpoint.search || onebotEndpoint.hash) fail('ONEBOT_WS_URL must be a loopback ws URL without credentials or query')
if (!ONEBOT_TOKEN) fail('ONEBOT_ACCESS_TOKEN is required')
if (!env('QQ_OWNER_IDS').split(',').every((id) => /^\d+$/.test(id.trim()))) fail('QQ_OWNER_IDS must be numeric')
if (!['dsh', 'codex', 'claude'].includes(AGENT_ID)) fail('invalid QQ_AGENT_ID')
if (!['dsh-review', 'codex-review', 'claude-review'].includes(TASK_TYPE)) fail('invalid QQ_TASK_TYPE')

let ws = null
let actionSeq = 0
const pendingActions = new Map()
let adapter = null
let pollTimer = null
let closing = false
let stopped = false

function onebotUrl() {
  const url = new URL(ONEBOT_WS_URL)
  if (ONEBOT_TOKEN) url.searchParams.set('access_token', ONEBOT_TOKEN)
  return url.toString()
}

function redactedOnebotUrl() {
  const url = new URL(ONEBOT_WS_URL)
  return `${url.protocol}//${url.host}${url.pathname}`
}

async function onebotAction(action, params, timeoutMs = 8000) {
  if (!ws || ws.readyState !== 1) throw new Error('onebot-not-connected')
  const echo = `gw-${Date.now()}-${++actionSeq}`
  const payload = JSON.stringify({ action, params, echo })
  return await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pendingActions.delete(echo); reject(new Error('onebot-action-timeout')) }, timeoutMs)
    timer.unref?.()
    pendingActions.set(echo, { resolve: (value) => { clearTimeout(timer); resolve(value) }, reject })
    try { ws.send(payload) } catch (error) { clearTimeout(timer); pendingActions.delete(echo); reject(error) }
  })
}

async function sendPrivate(userId, text) {
  return onebotAction('send_private_msg', { user_id: Number(userId), message: String(text).slice(0, MAX_REPLY) })
}

async function isStopped() {
  if (stopped) return true
  try { await fs.access(STOP_FILE); stopped = true } catch { /* not stopped */ }
  return stopped
}

async function buildAdapter() {
  const auth = createBridgeTokenFileAuthProvider({ tokenFile: BRIDGE_TOKEN_FILE, forbiddenRoots: [] })
  await auth.validate()
  const httpClient = await createBridgeHttpClient({
    baseUrl: CONTROL_URL,
    insecureHttpOrigin: CONTROL_URL,
    caFile: env('BRIDGE_CA_FILE'),
  })
  const bridge = createCloudBridge({
    baseUrl: CONTROL_URL,
    httpClient,
    authProvider: auth.authProvider,
    paths: SCOPED_BRIDGE_PATHS,
    retry: { maxAttempts: 3, baseDelayMs: 200, maxDelayMs: 2000 },
    logger: { warn: (message) => console.error(`qq-gateway: bridge ${message}`), debug() {} },
  })
  await fs.mkdir(STATE_DIR, { recursive: true })
  const store = createFileAssociationStore(join(STATE_DIR, 'associations.json'))
  return createQqCloudAdapter({
    bridge,
    store,
    smokeProject: PROJECT,
    targetWorkerId: TARGET_WORKER_ID,
    agentId: AGENT_ID,
    taskType: TASK_TYPE,
    allowedUserIds: [...OWNER_IDS],
    commandPrefix: '/cloud-review',
    maxReplyChars: MAX_REPLY,
    isStopped,
    resolveIdentity: async ({ userId }) => OWNER_IDS.has(sanitize(userId)) ? { role: 'owner', enabled: true } : null,
    sendReply: async (message) => { await sendPrivate(message.target.userId, message.text) },
    logger: { warn: (message) => console.error(`qq-gateway: ${message}`), debug() {} },
  })
}

async function handleEvent(event) {
  if (!event || event.post_type !== 'message') return
  const userId = sanitize(event.user_id)
  if (!OWNER_IDS.has(userId)) return
  if (event.message_type !== 'private') {
    return
  }
  const raw = String(event.raw_message || event.message || '')
  const [command, argument] = raw.trim().split(/\s+/, 2)
  if (command === '/cloud-stop') {
    stopped = true
    await fs.mkdir(STATE_DIR, { recursive: true }).catch(() => {})
    await fs.writeFile(STOP_FILE, new Date().toISOString(), { mode: 0o600 }).catch(() => {})
    try { await adapter?.cancelAll() } catch {}
    await sendPrivate(userId, '[Agent Control] 紧急停止已开启。').catch(() => {})
    return
  }
  if (command === '/cloud-resume') {
    await fs.rm(STOP_FILE, { force: true }).catch(() => {})
    stopped = false
    await sendPrivate(userId, '[Agent Control] 紧急停止已解除。').catch(() => {})
    return
  }
  if (command === '/cloud-cancel') {
    if (!argument) { await sendPrivate(userId, '[Agent Control] 用法：/cloud-cancel <cloudTaskId>').catch(() => {}); return }
    try {
      const task = await adapter.cancel(argument)
      await sendPrivate(userId, task ? `[Agent Control] 已请求取消 ${argument}` : `[Agent Control] 未找到 ${argument}`).catch(() => {})
    } catch (error) {
      await sendPrivate(userId, `[Agent Control] 取消失败：${String(error?.message || 'unknown').slice(0, 120)}`).catch(() => {})
    }
    return
  }
  if (command !== '/cloud-review') {
    if (command.startsWith('/cloud')) {
      await sendPrivate(userId, '[Agent Control] 未知命令。可用：/cloud-review、/cloud-cancel <taskId>、/cloud-stop、/cloud-resume。').catch(() => {})
    }
    return
  }
  const result = await adapter.handleOneBotEvent(event)
  if (result.status === 'denied' || result.status === 'error') {
    await sendPrivate(userId, `[Agent Control] ${result.status}: ${result.reason || 'rejected'}`).catch(() => {})
  }
}

function connect() {
  if (closing) return
  const safeUrl = redactedOnebotUrl()
  console.error(`qq-gateway: connecting ${safeUrl}`)
  ws = new WebSocket(onebotUrl())
  ws.addEventListener('open', () => console.error('qq-gateway: onebot connected'))
  ws.addEventListener('message', (event) => {
    let payload
    try { payload = JSON.parse(String(event.data)) } catch { return }
    if (payload.echo && pendingActions.has(payload.echo)) {
      const pending = pendingActions.get(payload.echo)
      pendingActions.delete(payload.echo)
      pending.resolve(payload)
      return
    }
    void handleEvent(payload).catch((error) => console.error(`qq-gateway: event failed: ${String(error?.message || error).slice(0, 160)}`))
  })
  ws.addEventListener('close', () => {
    if (closing) return
    console.error('qq-gateway: onebot disconnected; retrying')
    setTimeout(connect, 3000).unref?.()
  })
  ws.addEventListener('error', () => { try { ws.close() } catch {} })
}

async function main() {
  adapter = await buildAdapter()
  if (process.argv.includes('--check')) {
    console.log('QQ_GATEWAY_CHECK_OK')
    return
  }
  connect()
  pollTimer = setInterval(() => {
    if (stopped) return
    void adapter.pollOnce().catch((error) => console.error(`qq-gateway: poll failed: ${String(error?.message || error).slice(0, 160)}`))
  }, POLL_MS)
  pollTimer.unref?.()
  const shutdown = async () => {
    closing = true
    if (pollTimer) clearInterval(pollTimer)
    try { ws?.close() } catch {}
    try { await adapter?.stopAccepting() } catch {}
    process.exit(0)
  }
  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
}

main().catch((error) => fail(String(error?.message || error).slice(0, 300)))

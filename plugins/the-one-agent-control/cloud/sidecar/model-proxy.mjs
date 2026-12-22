#!/usr/bin/env node
/**
 * Local DeepSeek Messages proxy.
 *
 * Holds the real upstream key. Worker/DSH receive only a separate proxy token,
 * DEEPSEEK_BASE_URL=http://127.0.0.1:8790 and DEEPSEEK_API_KEY=<proxy token>.
 *
 * Scope: GET /models and POST /v1/messages only.
 * Authentication is required on every scoped request; loopback is not the control.
 */
import http from 'node:http'
import https from 'node:https'
import { createHash, timingSafeEqual } from 'node:crypto'
import { promises as fs, appendFileSync, lstatSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute } from 'node:path'

const DEFAULT_MODELS = ['deepseek-flash', 'deepseek-v4-pro', 'deepseek-chat', 'deepseek-reasoner']
const MAX_BODY_BYTES = 2 * 1024 * 1024

function hashToken(value) {
  return createHash('sha256').update(String(value || ''), 'utf8').digest()
}

function tokenMatches(actual, expected) {
  if (!actual || !expected) return false
  return timingSafeEqual(hashToken(actual), hashToken(expected))
}

function safeLog(logger, event) {
  // Deliberately allowlisted fields only; never headers, bodies, token, or key.
  try { logger(event) } catch { /* logging must not break a request */ }
}

function sendJson(res, status, payload) {
  if (res.headersSent) { try { res.destroy() } catch {} ; return }
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  res.end(body)
}

function safeResponseHeaders(upstream) {
  const headers = {
    'content-type': upstream.headers.get('content-type') || 'application/json',
    'cache-control': 'no-cache, no-store',
    'x-accel-buffering': 'no',
  }
  const retryAfter = upstream.headers.get('retry-after')
  if (retryAfter) headers['retry-after'] = retryAfter
  return headers
}

function upstreamUrl(upstreamBase, path) {
  const base = String(upstreamBase).replace(/\/+$/u, '')
  if (path === '/models') return new URL('/models', new URL(base).origin).toString()
  // The caller supplies '/v1/messages' already. Appending another '/v1'
  // accidentally produced '/anthropic/v1/v1/messages' (a real 404 upstream).
  if (new URL(base).pathname.endsWith('/v1')) return `${base}${path.slice(3)}`
  return `${base}${path}`
}

export function createModelProxy(options = {}) {
  const listenHost = String(options.listenHost || '127.0.0.1')
  const configuredPort = Number(options.listenPort)
  const listenPort = Number.isInteger(configuredPort) && configuredPort >= 0 ? configuredPort : 8790
  const authToken = String(options.authToken || '')
  const upstreamBase = String(options.upstreamBase || 'https://api.deepseek.com/anthropic')
  const upstreamApiKey = String(options.upstreamApiKey || '')
  const allowedModels = new Set((options.allowedModels || DEFAULT_MODELS).map(String))
  const maxConcurrency = Math.max(1, Math.min(8, Number(options.maxConcurrency) || 1))
  const timeoutMs = Math.max(1000, Math.min(30 * 60_000, Number(options.timeoutMs) || 5 * 60_000))
  const maxBodyBytes = Math.max(1024, Math.min(16 * 1024 * 1024, Number(options.maxBodyBytes) || MAX_BODY_BYTES))
  const logger = typeof options.logger === 'function' ? options.logger : () => {}
  // Cap requests and reserved output, not actual billing: input tokens and API prices
  // can vary. Reserve before forwarding so a restart never restores old allowance.
  const maxOutputTokens = Math.max(1, Math.min(16384, Number(options.maxOutputTokens) || 4096))
  const maxRequests = Math.max(1, Math.min(1_000_000, Number(options.maxRequests) || 100))
  const maxReservedOutputTokens = Math.max(1, Math.min(1_000_000_000, Number(options.maxReservedOutputTokens) || 409600))
  const budgetFile = String(options.budgetFile || '')
  let usedRequests = 0
  let reservedOutputTokens = 0
  // A single proxy instance is mandatory. Multi-instance deployments require
  // a transactional DB or a cross-process lock and are NOT supported.
  if (budgetFile) {
    if (!isAbsolute(budgetFile)) throw new Error('MODEL_PROXY_BUDGET_FILE must be absolute')
    mkdirSync(dirname(budgetFile), { recursive: true, mode: 0o700 })
    try {
      const st = lstatSync(budgetFile)
      if (!st.isFile() || (st.mode & 0o077)) throw new Error('budget file must be a private regular file')
      for (const line of readFileSync(budgetFile, 'utf8').split('\n')) {
        if (!line) continue
        const rec = JSON.parse(line)
        if (rec.version !== 1 || !Number.isSafeInteger(rec.tokens) || rec.tokens < 1) throw new Error('invalid budget journal record')
        usedRequests += 1
        reservedOutputTokens += rec.tokens
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error // fail closed on journal corruption
    }
  }
  function reserveBudget(tokens) {
    if (usedRequests >= maxRequests || reservedOutputTokens + tokens > maxReservedOutputTokens) return false
    if (budgetFile) appendFileSync(budgetFile, `${JSON.stringify({ version: 1, tokens })}\n`, { encoding: 'utf8', mode: 0o600, flag: 'a' })
    usedRequests += 1
    reservedOutputTokens += tokens
    return true
  }
  const server = http.createServer()
  let active = 0
  let closing = false

  async function readBody(req) {
    return await new Promise((resolve, reject) => {
      const chunks = []
      let total = 0
      req.on('data', (chunk) => {
        total += chunk.length
        if (total > maxBodyBytes) {
          const error = new Error('body-too-large')
          error.code = 'BODY_TOO_LARGE'
          req.destroy(error)
          reject(error)
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
      req.on('error', reject)
    })
  }

  function authorize(req) {
    return tokenMatches(req.headers['x-api-key'], authToken)
  }

  function acquire() {
    if (active >= maxConcurrency) return false
    active += 1
    return true
  }

  function release() {
    active = Math.max(0, active - 1)
  }

  async function handleModels(req, res) {
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'method_not_allowed' })
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    timer.unref?.()
    const started = Date.now()
    try {
      const upstream = await fetch(upstreamUrl(upstreamBase, '/models'), {
        method: 'GET',
        headers: { accept: 'application/json', 'x-api-key': upstreamApiKey },
        signal: controller.signal,
        redirect: 'error',
      })
      safeLog(logger, { event: 'models', status: upstream.status, ms: Date.now() - started })
      res.writeHead(upstream.status, safeResponseHeaders(upstream))
      if (upstream.body) {
        for await (const chunk of upstream.body) res.write(chunk)
      }
      res.end()
    } catch (error) {
      const status = controller.signal.aborted ? 504 : 502
      safeLog(logger, { event: 'models_error', status, code: controller.signal.aborted ? 'timeout' : 'upstream' })
      sendJson(res, status, { error: status === 504 ? 'upstream_timeout' : 'upstream_unavailable' })
    } finally {
      clearTimeout(timer)
    }
  }

  async function handleMessages(req, res) {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' })
    if (!String(req.headers['content-type'] || '').toLowerCase().includes('application/json')) {
      return sendJson(res, 415, { error: 'json_required' })
    }
    let bodyText
    try { bodyText = await readBody(req) } catch (error) {
      if (!res.headersSent) sendJson(res, error.code === 'BODY_TOO_LARGE' ? 413 : 400, { error: error.code === 'BODY_TOO_LARGE' ? 'body_too_large' : 'invalid_body' })
      return
    }
    let body
    try { body = JSON.parse(bodyText) } catch { return sendJson(res, 400, { error: 'invalid_json' }) }
    const model = typeof body?.model === 'string' ? body.model : ''
    if (!allowedModels.has(model)) {
      safeLog(logger, { event: 'scope_rejected', status: 403, model })
      return sendJson(res, 403, { error: 'model_not_allowed' })
    }
    // DSH/Anthropic-compatible clients differ in whether they send max_tokens.
    // Normalize missing/large values instead of returning a spurious HTTP 400.
    // Still bound output exposure and reserve a persistent per-request allowance.
    if (body.max_tokens !== undefined && (!Number.isSafeInteger(body.max_tokens) || body.max_tokens < 1)) {
      return sendJson(res, 400, { error: 'invalid_max_tokens' })
    }
    const boundedTokens = Math.min(body.max_tokens ?? maxOutputTokens, maxOutputTokens)
    body.max_tokens = boundedTokens
    try {
      if (!reserveBudget(boundedTokens)) return sendJson(res, 429, { error: 'budget_exhausted' })
    } catch {
      safeLog(logger, { event: 'budget_unavailable', status: 503 })
      return sendJson(res, 503, { error: 'budget_unavailable' })
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    timer.unref?.()
    let clientClosed = false
    const onClose = () => {
      clientClosed = true
      if (!res.writableEnded) controller.abort()
    }
    req.on('aborted', onClose)
    res.on('close', onClose)
    const started = Date.now()
    try {
      const upstream = await fetch(upstreamUrl(upstreamBase, '/v1/messages'), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'text/event-stream',
          'anthropic-version': String(req.headers['anthropic-version'] || '2023-06-01'),
          ...(req.headers['anthropic-beta'] ? { 'anthropic-beta': String(req.headers['anthropic-beta']) } : {}),
          'x-api-key': upstreamApiKey,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
        redirect: 'error',
      })
      safeLog(logger, { event: 'messages', status: upstream.status, model, ms: Date.now() - started, stream: true })
      res.writeHead(upstream.status, safeResponseHeaders(upstream))
      if (upstream.body) {
        for await (const chunk of upstream.body) {
          if (res.writableEnded) break
          res.write(chunk)
        }
      }
      res.end()
    } catch (error) {
      if (clientClosed) {
        safeLog(logger, { event: 'messages_cancelled', model, ms: Date.now() - started })
        return
      }
      const status = controller.signal.aborted ? 504 : 502
      safeLog(logger, { event: 'messages_error', status, model, code: controller.signal.aborted ? 'timeout' : 'upstream' })
      if (!res.headersSent) sendJson(res, status, { error: status === 504 ? 'upstream_timeout' : 'upstream_unavailable' })
      else try { res.destroy() } catch {}
    } finally {
      clearTimeout(timer)
      req.off?.('aborted', onClose)
      res.off?.('close', onClose)
    }
  }

  server.on('request', (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    if (url.pathname === '/health' && req.method === 'GET') return sendJson(res, 200, { ok: true })
    if (!['/models', '/v1/messages'].includes(url.pathname) || url.search || url.hash) {
      return sendJson(res, 404, { error: 'not_found' })
    }
    if (!authorize(req)) {
      safeLog(logger, { event: 'auth_rejected', status: 401 })
      return sendJson(res, 401, { error: 'unauthorized' })
    }
    if (!acquire()) {
      safeLog(logger, { event: 'busy', status: 429 })
      return sendJson(res, 429, { error: 'busy' })
    }
    const task = url.pathname === '/models' ? handleModels(req, res) : handleMessages(req, res)
    Promise.resolve(task)
      .catch(() => { if (!res.headersSent) sendJson(res, 500, { error: 'internal_error' }) })
      .finally(() => release())
  })

  return {
    server,
    get active() { return active },
    get usedRequests() { return usedRequests },
    get reservedOutputTokens() { return reservedOutputTokens },
    async start() {
      if (!authToken) throw new Error('proxy auth token is required')
      if (!upstreamApiKey) throw new Error('upstream API key is required')
      await new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(listenPort, listenHost, () => { server.off('error', reject); resolve() })
      })
      return server.address()
    },
    async stop() {
      closing = true
      await new Promise((resolve) => server.close(() => resolve()))
    },
  }
}

// CLI mode. Never print token or upstream key.
async function main() {
  if (!process.env.MODEL_PROXY_BUDGET_FILE) throw new Error('MODEL_PROXY_BUDGET_FILE is required for durable production quota')
  const token = process.env.MODEL_PROXY_TOKEN || (process.env.MODEL_PROXY_TOKEN_FILE ? (await fs.readFile(process.env.MODEL_PROXY_TOKEN_FILE, 'utf8')).trim() : '')
  const upstreamApiKey = process.env.DEEPSEEK_API_KEY || ''
  const proxy = createModelProxy({
    listenHost: process.env.MODEL_PROXY_HOST || '127.0.0.1',
    listenPort: Number(process.env.MODEL_PROXY_PORT || 8790),
    authToken: token,
    upstreamApiKey,
    upstreamBase: process.env.DEEPSEEK_UPSTREAM_BASE || 'https://api.deepseek.com/anthropic',
    maxConcurrency: Number(process.env.MODEL_PROXY_MAX_CONCURRENCY || 1),
    timeoutMs: Number(process.env.MODEL_PROXY_TIMEOUT_MS || 300000),
    budgetFile: process.env.MODEL_PROXY_BUDGET_FILE || '',
    maxRequests: Number(process.env.MODEL_PROXY_MAX_REQUESTS || 100),
    maxOutputTokens: Number(process.env.MODEL_PROXY_MAX_OUTPUT_TOKENS || 4096),
    maxReservedOutputTokens: Number(process.env.MODEL_PROXY_MAX_RESERVED_OUTPUT_TOKENS || 409600),
    logger: (event) => console.error(JSON.stringify(event)),
  })
  const address = await proxy.start()
  console.error(`model-proxy listening on ${address.address}:${address.port}`)
  const shutdown = async () => { try { await proxy.stop() } catch {}; process.exit(0) }
  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
}

if (process.argv[1] && (await import('node:url')).pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => { console.error(`model-proxy: ${String(error?.message || error).slice(0, 200)}`); process.exit(1) })
}

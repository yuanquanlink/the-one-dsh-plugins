/**
 * Windows scoped Bridge credentials and TLS-aware HTTP transport.
 *
 * Independent from the DSH host. Never logs tokens, never accepts an Admin
 * Token, and rejects a Bridge Token file located inside the plugin source tree.
 */
import { promises as fs } from 'node:fs'
import { resolve, isAbsolute } from 'node:path'
import http from 'node:http'
import https from 'node:https'

export class BridgeAuthError extends Error {
  constructor(message, code = 'BRIDGE_AUTH_ERROR') {
    super(message)
    this.name = 'BridgeAuthError'
    this.code = code
  }
}

function normalizePath(value) {
  return String(value || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
}

function pathWithin(root, target) {
  const r = normalizePath(root)
  const t = normalizePath(target)
  return Boolean(r && t) && (t === r || t.startsWith(`${r}\\`))
}

function assertOutsideForbidden(absolutePath, forbiddenRoots) {
  for (const root of forbiddenRoots) {
    if (!root) continue
    if (pathWithin(resolve(root), absolutePath)) throw new BridgeAuthError('bridge token file must be outside plugin source', 'TOKEN_FILE_INSIDE_REPO')
  }
}

function isLoopbackHost(hostname) {
  return hostname === '127.0.0.1' || hostname === '[::1]'
}

function isTailscaleIPv4(hostname) {
  return /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/.test(String(hostname || ''))
}

export function validateBridgeTarget(url, { insecureHttpOrigin = '' } = {}) {
  let parsed
  try { parsed = new URL(String(url)) } catch { throw new BridgeAuthError('invalid bridge URL', 'INVALID_BRIDGE_URL') }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new BridgeAuthError('bridge URL must be HTTP(S)', 'INVALID_BRIDGE_URL')
  if (parsed.username || parsed.password) throw new BridgeAuthError('bridge URL must not contain credentials', 'INVALID_BRIDGE_URL')
  if (parsed.protocol === 'http:') {
    let authorized
    try { authorized = new URL(String(insecureHttpOrigin)) } catch { /* no valid opt-in */ }
    const exact = authorized?.href === `${authorized?.origin}/` && parsed.origin === authorized.origin
    if (!exact || (!isLoopbackHost(parsed.hostname) && !isTailscaleIPv4(parsed.hostname))) {
      throw new BridgeAuthError('plain HTTP requires an exact authorized Tailscale or loopback origin', 'INSECURE_HTTP_REFUSED')
    }
  }
  return parsed
}

/**
 * Reads a raw Bridge Token from a file on each request, so rotation is picked
 * up without storing the token in config, memory, logs, or git.
 *
 * @param {object} options
 * @param {string} options.tokenFile absolute or workspace-relative path
 * @param {string[]} [options.forbiddenRoots] source/repo roots that must not contain the token
 * @param {number} [options.minLength] default 24
 */
export function createBridgeTokenFileAuthProvider(options = {}) {
  if (!options.tokenFile || typeof options.tokenFile !== 'string') throw new BridgeAuthError('bridge token file is required', 'TOKEN_FILE_REQUIRED')
  if (!isAbsolute(options.tokenFile)) throw new BridgeAuthError('bridge token file must be an absolute path', 'TOKEN_FILE_REQUIRED')
  const tokenFile = resolve(options.tokenFile)
  const forbiddenRoots = Array.isArray(options.forbiddenRoots) ? options.forbiddenRoots : []
  const minLength = Math.max(16, Math.min(512, Number(options.minLength) || 24))

  async function readToken() {
    assertOutsideForbidden(tokenFile, forbiddenRoots)
    let stat
    try { stat = await fs.stat(tokenFile) } catch (error) {
      throw new BridgeAuthError(`bridge token file is unavailable: ${error?.code || 'unreadable'}`, 'TOKEN_FILE_UNAVAILABLE')
    }
    if (!stat.isFile()) throw new BridgeAuthError('bridge token path is not a regular file', 'TOKEN_FILE_NOT_FILE')
    // POSIX mode check; Windows ACLs are the responsibility of the deployment.
    // Allow root:qq-gateway 0640 for a dedicated gateway group, but reject
    // group write/execute and every world permission. The OS still enforces
    // actual group membership when reading the file.
    if (process.platform !== 'win32' && (stat.mode & 0o037) !== 0) throw new BridgeAuthError('bridge token file permissions are too open', 'TOKEN_FILE_PERMISSIONS')
    let real
    try { real = await fs.realpath(tokenFile) } catch (error) {
      throw new BridgeAuthError(`bridge token file realpath failed: ${error?.code || 'unreadable'}`, 'TOKEN_FILE_UNAVAILABLE')
    }
    assertOutsideForbidden(real, forbiddenRoots)
    let raw
    try { raw = await fs.readFile(real, 'utf8') } catch (error) {
      throw new BridgeAuthError(`bridge token file is unreadable: ${error?.code || 'unreadable'}`, 'TOKEN_FILE_UNAVAILABLE')
    }
    const token = raw.trim()
    if (token.length < minLength) throw new BridgeAuthError('bridge token is missing or too short', 'TOKEN_INVALID')
    if (/\s/.test(token)) throw new BridgeAuthError('bridge token contains whitespace', 'TOKEN_INVALID')
    if (!/^[A-Za-z0-9._~+/=-]+$/.test(token)) throw new BridgeAuthError('bridge token contains unsupported characters', 'TOKEN_INVALID')
    return token
  }

  return {
    async authProvider() {
      const token = await readToken()
      return { authorization: `Bearer ${token}` }
    },
    async validate() { await readToken(); return true },
    tokenFile,
  }
}

/**
 * HTTP/HTTPS transport with certificate verification and bounded response.
 * No redirect following; a redirect is an error rather than a silent auth leak.
 */
export async function createBridgeHttpClient(options = {}) {
  const timeoutMs = Math.max(1000, Math.min(60000, Number(options.timeoutMs) || 15000))
  const maxResponseBytes = Math.max(1024, Math.min(4 * 1024 * 1024, Number(options.maxResponseBytes) || 2 * 1024 * 1024))
  const insecureHttpOrigin = options.insecureHttpOrigin
  const expectedOrigin = options.baseUrl ? validateBridgeTarget(options.baseUrl, { insecureHttpOrigin }).origin : ''
  let ca
  if (options.caFile) {
    try { ca = await fs.readFile(resolve(options.caFile), 'utf8') } catch (error) {
      throw new BridgeAuthError(`bridge CA file is unreadable: ${error?.code || 'unreadable'}`, 'CA_FILE_UNAVAILABLE')
    }
  }

  return function bridgeHttpClient({ method, url, headers = {}, body, timeoutMs: requestTimeoutMs }) {
    return new Promise((resolveRequest, rejectRequest) => {
      let parsed
      try {
        parsed = validateBridgeTarget(url, { insecureHttpOrigin })
        if (expectedOrigin && parsed.origin !== expectedOrigin) {
          throw new BridgeAuthError('Bridge request origin differs from configured endpoint', 'BRIDGE_ORIGIN_MISMATCH')
        }
      } catch (error) {
        rejectRequest(error)
        return
      }
      const payload = body === undefined ? null : JSON.stringify(body)
      const requestHeaders = { accept: 'application/json', ...headers }
      if (payload !== null) {
        requestHeaders['content-type'] = 'application/json'
        requestHeaders['content-length'] = Buffer.byteLength(payload)
      }
      const transport = parsed.protocol === 'https:' ? https : http
      const request = transport.request({
        method,
        protocol: parsed.protocol,
        hostname: parsed.hostname.replace(/^\[|\]$/g, ''),
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        headers: requestHeaders,
        agent: false,
        ...(parsed.protocol === 'https:' ? { rejectUnauthorized: true, ...(ca ? { ca } : {}) } : {}),
        timeout: Math.max(1000, Math.min(60000, Number(requestTimeoutMs) || timeoutMs)),
      }, (response) => {
        if (response.statusCode >= 300 && response.statusCode < 400) {
          response.resume()
          rejectRequest(new BridgeAuthError('bridge endpoint redirected; refusing to follow', 'BRIDGE_REDIRECT_REFUSED'))
          return
        }
        const chunks = []
        let total = 0
        response.on('data', (chunk) => {
          total += chunk.length
          if (total > maxResponseBytes) {
            request.destroy(new BridgeAuthError('bridge response too large', 'BRIDGE_RESPONSE_TOO_LARGE'))
            return
          }
          chunks.push(chunk)
        })
        response.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8')
          let parsedBody = {}
          if (raw) {
            try { parsedBody = JSON.parse(raw) } catch { parsedBody = {} }
          }
          resolveRequest({ status: response.statusCode, body: parsedBody })
        })
        response.on('error', rejectRequest)
      })
      request.on('timeout', () => request.destroy(new BridgeAuthError('bridge request timeout', 'BRIDGE_TIMEOUT')))
      request.on('error', (error) => rejectRequest(error instanceof BridgeAuthError ? error : new BridgeAuthError(`bridge network error: ${error?.code || error?.message || 'unknown'}`, 'BRIDGE_NETWORK_ERROR')))
      if (payload !== null) request.write(payload)
      request.end()
    })
  }
}

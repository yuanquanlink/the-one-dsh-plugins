/**
 * DSH model-provider auth probe for Network Guardian L6.
 *
 * Reuses the model providers and credentials already configured by DSH:
 *  - provider list comes from the `llm` service (registered providers)
 *  - provider baseURL/apiKeyEnv come from the active profile's llm-pi-ai config
 *    (plus the built-in DeepSeek route)
 *  - the API key is resolved through the `credentials` service at check time
 *
 * The probe is the provider's model-listing endpoint (GET {baseURL}/models),
 * which requires authentication but does not consume model tokens. No chat
 * completion is issued, so a check cannot create billable usage.
 *
 * Returned records never contain the key; only status, HTTP code, latency,
 * model count and a human-readable reason cross into reports/history.
 */

import http from 'node:http'
import https from 'node:https'

export const DEEPSEEK_DEFAULT = Object.freeze({
  id: 'deepseek-official',
  name: 'DeepSeek',
  baseURL: 'https://api.deepseek.com',
  apiKeyEnv: 'DEEPSEEK_API_KEY',
})

/** Parse `llm-pi-ai` providers from a profile cordis.patch.yml (best effort). */
export function parsePiAiProviders(text) {
  const lines = String(text ?? '').split(/\r?\n/)
  const providers = []
  let inSection = false
  let current = null
  for (const line of lines) {
    if (/^\s*-\s*id:\s*llm-pi-ai\s*$/.test(line)) {
      inSection = true
      continue
    }
    if (inSection && /^\s*-\s*id:\s*/.test(line)) break
    if (!inSection) continue
    const providerMatch = line.match(/^\s{6}([A-Za-z0-9_-]+):\s*$/)
    if (providerMatch) {
      current = { id: providerMatch[1], name: providerMatch[1], baseURL: '', apiKeyEnv: '' }
      providers.push(current)
      continue
    }
    if (!current) continue
    const field = line.match(/^\s{8}(displayName|baseURL|apiKeyEnv):\s*(.+?)\s*$/)
    if (!field) continue
    const value = field[2].replace(/^["']|["']$/g, '')
    if (field[1] === 'displayName') current.name = value
    else if (field[1] === 'baseURL') current.baseURL = value
    else if (field[1] === 'apiKeyEnv') current.apiKeyEnv = value
  }
  return providers.filter((provider) => provider.baseURL)
}

export function classifyModelAuth(result) {
  const hasKey = Boolean(result && result.hasKey)
  const httpStatus = result && Number.isInteger(result.httpStatus) ? result.httpStatus : null
  const errorCode = result && result.errorCode ? String(result.errorCode) : ''
  if (!hasKey) {
    return {
      status: 'na',
      label: '未配置凭据',
      detail: 'DSH 没有为该模型提供商配置 API Key，未发起认证请求（不适用）',
      network: 'unknown',
      errorCode: null,
    }
  }
  if (errorCode && !httpStatus) {
    return {
      status: 'fail',
      label: '网络不可达',
      detail: `无法连接模型 API（${errorCode}）`,
      network: 'unreachable',
      errorCode,
    }
  }
  if (httpStatus === null) {
    return {
      status: 'warn',
      label: '无法确定原因',
      detail: '模型 API 探测失败，未取得 HTTP 响应，原因未知',
      network: 'unknown',
      errorCode: errorCode || 'EUNKNOWN',
    }
  }
  if (httpStatus >= 200 && httpStatus < 300) {
    const count = Number.isInteger(result.modelCount) ? result.modelCount : null
    return {
      status: 'ok',
      label: '认证有效，模型列表可用',
      detail: `网络可达；DSH 凭据认证有效，模型列表接口可用${count === null ? '' : `（${count} 个模型）`}（HTTP ${httpStatus}）；未执行计费模型调用`,
      network: 'reachable',
      errorCode: null,
    }
  }
  if (httpStatus === 401) {
    return {
      status: 'fail',
      label: 'API Key 无效或已过期',
      detail: '网络可达，但携带 DSH 凭据的模型列表请求返回 401：Key 无效、已过期或未被该服务接受',
      network: 'reachable',
      errorCode: 'HTTP 401',
    }
  }
  if (httpStatus === 403) {
    return {
      status: 'fail',
      label: '权限不足或 Key 被拒绝',
      detail: '网络可达，但携带 DSH 凭据的请求返回 403：账号缺少该接口权限或 Key 被服务拒绝',
      network: 'reachable',
      errorCode: 'HTTP 403',
    }
  }
  if (httpStatus === 404) {
    return {
      status: 'fail',
      label: '接口地址错误',
      detail: '网络可达，但 model listing 路径返回 404：baseURL 配置可能不正确',
      network: 'reachable',
      errorCode: 'HTTP 404',
    }
  }
  if (httpStatus === 429) {
    return {
      status: 'warn',
      label: '请求被限流',
      detail: '网络可达且认证请求被接受，但当前返回 429（限流/额度）；稍后再试',
      network: 'reachable',
      errorCode: 'HTTP 429',
    }
  }
  if (httpStatus >= 500) {
    return {
      status: 'fail',
      label: '服务端错误',
      detail: `网络可达，但模型 API 返回 ${httpStatus}，服务端暂时不可用`,
      network: 'reachable',
      errorCode: `HTTP ${httpStatus}`,
    }
  }
  return {
    status: 'warn',
    label: '接口异常',
    detail: `网络可达，但模型 API 返回 HTTP ${httpStatus}，无法确认认证与业务状态`,
    network: 'reachable',
    errorCode: `HTTP ${httpStatus}`,
  }
}

function listUrl(baseURL) {
  const url = new URL(baseURL)
  const base = url.pathname.replace(/\/+$/, '')
  url.pathname = `${base}/models`
  url.search = ''
  return url
}

function probeListing(baseURL, apiKey, timeoutMs) {
  const started = Date.now()
  return new Promise((resolve) => {
    let url
    try {
      url = listUrl(baseURL)
    } catch {
      resolve({ httpStatus: null, errorCode: 'EINVALID_URL', modelCount: null, latencyMs: Date.now() - started })
      return
    }
    let settled = false
    let request = null
    const finish = (value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ ...value, latencyMs: Date.now() - started })
    }
    const timer = setTimeout(() => {
      try { request?.destroy() } catch { /* ignore */ }
      finish({ httpStatus: null, errorCode: 'ETIMEOUT', modelCount: null })
    }, timeoutMs + 250)
    const transport = url.protocol === 'https:' ? https : http
    try {
      request = transport.request({
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || undefined,
        path: url.pathname + url.search,
        method: 'GET',
        timeout: timeoutMs,
        headers: {
          accept: 'application/json',
          'user-agent': 'the-one-network-guardian/1.0',
          connection: 'close',
          authorization: `Bearer ${apiKey}`,
          'x-api-key': apiKey,
        },
      }, (response) => {
        let body = ''
        let bytes = 0
        response.setEncoding('utf8')
        response.on('data', (chunk) => {
          bytes += chunk.length
          if (bytes <= 64 * 1024) body += chunk
        })
        response.on('end', () => {
          let modelCount = null
          try {
            const parsed = JSON.parse(body)
            if (Array.isArray(parsed?.data)) modelCount = parsed.data.length
          } catch { /* non-JSON listing */ }
          finish({ httpStatus: response.statusCode || 0, errorCode: '', modelCount })
        })
        response.on('error', (error) => finish({ httpStatus: null, errorCode: error?.code || 'EUNKNOWN', modelCount: null }))
      })
      request.on('timeout', () => {
        try { request.destroy() } catch { /* ignore */ }
        finish({ httpStatus: null, errorCode: 'ETIMEOUT', modelCount: null })
      })
      request.on('error', (error) => finish({ httpStatus: null, errorCode: error?.code || 'EUNKNOWN', modelCount: null }))
      request.end()
    } catch (error) {
      finish({ httpStatus: null, errorCode: error?.code || 'EINVALID', modelCount: null })
    }
  })
}

/** Probe one provider with an already-resolved key; never echoes the key. */
export async function probeModelProvider(provider, apiKey, timeoutMs = 3500) {
  const result = apiKey ? await probeListing(provider.baseURL, apiKey, timeoutMs) : { httpStatus: null, errorCode: '', modelCount: null, latencyMs: 0 }
  return {
    id: provider.id,
    name: provider.name || provider.id,
    baseURL: provider.baseURL,
    apiKeyEnv: provider.apiKeyEnv,
    hasKey: Boolean(apiKey),
    httpStatus: result.httpStatus,
    errorCode: result.errorCode,
    modelCount: result.modelCount,
    latencyMs: result.latencyMs,
    ...classifyModelAuth({ ...result, hasKey: Boolean(apiKey) }),
  }
}

/**
 * Resolve keys through the DSH credentials service and probe each provider.
 * `resolveCredential(ref)` must return `{value}` or undefined; the key value is
 * used only for the request and never copied into the returned records.
 */
export async function collectModelAuth(providers, resolveCredential, timeoutMs = 3500) {
  const unique = []
  const seen = new Set()
  for (const provider of Array.isArray(providers) ? providers : []) {
    if (!provider || !provider.baseURL) continue
    const key = `${provider.id}|${provider.baseURL}`
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(provider)
  }
  return Promise.all(unique.slice(0, 6).map(async (provider) => {
    let key = ''
    try {
      const hit = resolveCredential ? await resolveCredential(provider.apiKeyEnv) : undefined
      key = hit && typeof hit.value === 'string' ? hit.value : ''
    } catch {
      key = ''
    }
    return probeModelProvider(provider, key, timeoutMs)
  }))
}

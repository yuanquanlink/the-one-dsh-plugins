#!/usr/bin/env node
/**
 * DSH Executor — invoke the official one-shot `dsh --profile headless` agent
 * through the documented JSON event stream.
 *
 * This module deliberately does not import DSH internals, read credentials, or
 * use a full Admin Token. The caller supplies a trusted DSH launcher and a
 * profile patch; task text arrives on stdin so it can never become shell syntax.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { StringDecoder } from 'node:string_decoder'

const MAX_STDOUT = 4 * 1024 * 1024
const MAX_STDERR = 256 * 1024

export function quoteCmdArg(value) {
  return `"${String(value).replace(/"/g, '\\"')}"`
}

function childEnv(extra = {}) {
  // Explicit allowlist: do not pass the Worker's full environment (which could
  // contain unrelated production secrets) into the model/tool process.
  // DSH receives only the proxy token, never the real upstream key.
  const env = {
    PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
    HOME: process.env.HOME || process.env.USERPROFILE || '/tmp',
    LANG: process.env.LANG || 'C.UTF-8',
    NO_COLOR: '1',
  }
  for (const key of ['DSH_HOME', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'ComSpec', 'PATHEXT', 'USERPROFILE']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  if (process.env.MODEL_PROXY_URL) env.DEEPSEEK_BASE_URL = String(process.env.MODEL_PROXY_URL)
  if (process.env.MODEL_PROXY_TOKEN) env.DEEPSEEK_API_KEY = String(process.env.MODEL_PROXY_TOKEN)
  // Never let caller-supplied overrides bypass the allowlist.
  for (const [key, value] of Object.entries(extra || {})) {
    if (!['PATH', 'HOME', 'LANG', 'DSH_HOME', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'ComSpec', 'PATHEXT', 'USERPROFILE'].includes(key)) {
      throw new Error(`DSH child environment override is not allowed: ${key}`)
    }
    env[key] = String(value)
  }
  return env
}

function spawnLauncher(command, args, options) {
  if (process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(command)) {
    // Build one quoted command line so a launcher path containing spaces works.
    // The launcher and arguments are trusted configuration; task text is stdin.
    const line = [command, ...args].map(quoteCmdArg).join(' ')
    return spawn(line, [], { ...options, shell: true })
  }
  return spawn(command, args, { ...options, detached: true })
}

function killTree(child) {
  if (!child || !child.pid) return
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    } else {
      // Spawn each task in its own process group and terminate the whole group,
      // so an agent helper cannot survive timeout/cancel.
      try { process.kill(-child.pid, 'SIGTERM') } catch { child.kill('SIGTERM') }
    }
  } catch { /* best effort; close event settles */ }
}

export function killProcessTree(child) { killTree(child) }

/**
 * @param {object} options
 * @param {string} options.command trusted DSH launcher (e.g. dsh.cmd)
 * @param {string[]} [options.argsPrefix] trusted extra args before profile flags (tests)
 * @param {string} [options.profile] default headless
 * @param {string} [options.patchFile] trusted profile patch; no credentials or secret
 * @param {string} [options.permissionMode] default read-only
 * @param {string} [options.approvalPolicy] default never
 * @param {number} [options.timeoutMs]
 * @param {function} [options.spawnImpl] test seam
 */
export function createDshExecutor(options = {}) {
  const command = String(options.command || '')
  if (!command) throw new Error('DSH executor requires a trusted command path')
  if (options.patchFile && !existsSync(options.patchFile)) throw new Error('DSH executor profile patch is missing')
  const argsPrefix = Array.isArray(options.argsPrefix) ? options.argsPrefix.map(String) : []
  const profile = String(options.profile || 'headless')
  const patchFile = String(options.patchFile || '')
  const permissionMode = String(options.permissionMode || 'read-only')
  const approvalPolicy = String(options.approvalPolicy || 'never')
  const timeoutMs = Math.max(1000, Math.min(30 * 60_000, Number(options.timeoutMs) || 10 * 60_000))
  const resumeSessionId = String(options.resumeSessionId || '')
  if (resumeSessionId && !/^[A-Za-z0-9._-]{1,160}$/.test(resumeSessionId)) throw new Error('invalid DSH resume session id')
  const spawnImpl = typeof options.spawnImpl === 'function' ? options.spawnImpl : spawnLauncher

  function run({ prompt, cwd, sessionId, onSpawn, onEvent, isCancelled } = {}) {
    if (typeof prompt !== 'string' || !prompt.trim()) return Promise.reject(new Error('DSH task prompt is empty'))
    const safeSession = String(sessionId || `dsh-${Date.now()}-${Math.random().toString(16).slice(2)}`)
    if (!/^[A-Za-z0-9._-]{1,160}$/.test(safeSession)) return Promise.reject(new Error('invalid DSH session id'))
    const args = [
      ...argsPrefix,
      '--profile', profile,
      ...(patchFile ? ['--patch', patchFile] : []),
      '--permission-mode', permissionMode,
      '--approval-policy', approvalPolicy,
      '--json',
      // Headless --session-id ADOPTS an existing session; it is not a way to
      // create a named fresh session. Fresh tasks then use a new runtime UUID.
      ...(resumeSessionId ? ['--session-id', resumeSessionId] : []),
    ]
    return new Promise((resolveRun) => {
      let child
      try {
        child = spawnImpl(command, args, {
          cwd: cwd || process.cwd(),
          shell: false,
          windowsHide: true,
          env: childEnv(options.env),
          stdio: ['pipe', 'pipe', 'pipe'],
        })
      } catch (error) {
        resolveRun({ status: 'failed', text: '', error: `DSH launch failed: ${error?.code || error?.message || 'unknown'}`, events: [] })
        return
      }
      let stderr = ''
      let stdoutBytes = 0
      let stderrBytes = 0
      let pendingJsonLine = ''
      const stdoutDecoder = new StringDecoder('utf8')
      let settled = false
      let timedOut = false
      let final = null
      let streamError = null
      const events = []
      const timer = setTimeout(() => {
        timedOut = true
        killTree(child)
      }, timeoutMs)
      timer.unref?.()
      try { onSpawn?.(child) } catch { /* observer must not break execution */ }
      child.stdin.on('error', () => { /* process may exit before reading stdin */ })
      child.stdin.end(prompt)
      const parseEventLine = (line) => {
        if (!line.trim()) return
        let event
        try { event = JSON.parse(line) } catch { return }
        events.push(event)
        try { onEvent?.(event) } catch { /* observer must not break execution */ }
        if (event.type === 'error' && !event.type?.startsWith('tool')) streamError = String(event.message || 'DSH error').slice(0, 1200)
        if (event.type === 'final') {
          final = event
          if (event.reason?.kind === 'error') streamError = String(event.reason.error?.message || 'DSH turn failed').slice(0, 1200)
        }
      }
      const consumeEvents = (text) => {
        pendingJsonLine += text
        let newline
        while ((newline = pendingJsonLine.indexOf('\n')) !== -1) {
          let line = pendingJsonLine.slice(0, newline)
          pendingJsonLine = pendingJsonLine.slice(newline + 1)
          if (line.endsWith('\r')) line = line.slice(0, -1)
          parseEventLine(line)
        }
      }
      child.stdout.on('data', (chunk) => {
        stdoutBytes += Buffer.byteLength(chunk)
        if (stdoutBytes > MAX_STDOUT) {
          streamError = 'DSH JSON stream exceeded allowed output size'
          killTree(child)
          return
        }
        consumeEvents(stdoutDecoder.write(chunk))
      })
      child.stderr.on('data', (chunk) => {
        const text = String(chunk)
        stderrBytes += Buffer.byteLength(text)
        if (stderrBytes <= MAX_STDERR) stderr = (stderr + text).slice(-MAX_STDERR)
      })
      child.once('error', (error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolveRun({ status: 'failed', text: '', error: `DSH process error: ${error?.code || error?.message || 'unknown'}`, events })
      })
      child.once('close', (code, signal) => {
        if (settled) return
        consumeEvents(stdoutDecoder.end() + '\n')
        settled = true
        clearTimeout(timer)
        const cancelled = Boolean(isCancelled?.())
        if (cancelled) {
          resolveRun({ status: 'cancelled', text: final?.text || '', error: 'cancelled', code, signal, events })
          return
        }
        if (timedOut) {
          resolveRun({ status: 'timeout', text: final?.text || '', error: `DSH task timed out after ${timeoutMs}ms`, code, signal, events })
          return
        }
        const completed = code === 0 && !streamError && final?.reason?.kind === 'completed'
        if (completed) {
          resolveRun({ status: 'completed', text: String(final.text || '').slice(0, 50000), error: '', code, signal, events })
          return
        }
        const reason = streamError || final?.reason?.error?.message || stderr.replace(/\s+/g, ' ').trim().slice(-800) || `DSH exited ${code ?? signal}`
        resolveRun({ status: 'failed', text: String(final?.text || '').slice(0, 50000), error: String(reason).slice(0, 1200), code, signal, events })
      })
    })
  }

  return { run, command, profile, permissionMode, approvalPolicy }
}

export const DSH_EXECUTOR_VERSION = '0.1.0'

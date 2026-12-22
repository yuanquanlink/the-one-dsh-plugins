#!/usr/bin/env node
/**
 * The One Portable Worker V1.2 (Windows first, Linux-compatible structure).
 *
 * Standalone Node program. It does NOT import DSH and does NOT need DSH
 * installed on the execution machine. It connects outbound to Agent Control,
 * registers with a one-time bootstrap token, claims read-only Codex tasks and
 * returns logs/results. No inbound port is opened.
 */

import { spawn } from 'node:child_process'
import { createResultOutbox } from './result-outbox.mjs'
import { createDshExecutor, killProcessTree } from './dsh-executor.mjs'
import https from 'node:https'
import http from 'node:http'
import { promises as fs } from 'node:fs'
import { existsSync } from 'node:fs'
import { homedir, hostname, platform, arch, release, cpus, totalmem, freemem } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'

const VERSION = '1.4.0'
const PROTOCOL_VERSION = 1
const HOME = process.env.USERPROFILE || process.env.HOME || homedir()
const DEFAULT_DATA = join(HOME, '.dsh', 'the-one-worker')
const CODEX_CANDIDATES = [
  process.env.CODEX_PATH,
  '<USER_HOME>\\AppData\\Local\\OpenAI\\Codex\\bin\\f71a721e0e6193a9\\codex.exe',
  join(HOME, '.codex', '.sandbox-bin', 'codex.exe'),
  join(HOME, 'AppData', 'Local', 'OpenAI', 'Codex', 'bin', 'codex.exe'),
  '/usr/local/bin/codex',
  '/usr/bin/codex',
  join(HOME, '.local', 'bin', 'codex'),
]
const CLAUDE_CANDIDATES = [
  process.env.CLAUDE_PATH,
  '<USER_HOME>\\.claude\\downloads\\claude-2.1.233-win32-x64.exe',
  join(HOME, '.claude', 'downloads', 'claude-2.1.233-win32-x64.exe'),
  '/usr/local/bin/claude',
  '/usr/bin/claude',
  join(HOME, '.local', 'bin', 'claude'),
]

const args = parseArgs(process.argv.slice(2))
const dataDir = resolve(args.data || DEFAULT_DATA)
const credentialsFile = join(dataDir, 'credentials.json')
const spoolDir = join(dataDir, 'pending-results')
const config = {
  control: (args.control || 'http://127.0.0.1:59512').replace(/\/$/, ''),
  name: args.name || `${hostname()} Worker`,
  projectPaths: splitArgs(args.project || 'D:\\dsh'),
  codexPath: args['codex-path'] || '',
  claudePath: args['claude-path'] || '',
  dshExecutor: args['dsh-executor'] === 'true' || process.env.DSH_EXECUTOR_ENABLED === '1',
  dshPath: args['dsh-path'] || process.env.DSH_CLI_PATH || '',
  dshProfile: args['dsh-profile'] || 'headless',
  dshPermissionMode: args['dsh-permission-mode'] || 'read-only',
  caPath: args['ca'] || '',
  pollMs: Number(args['poll-ms']) || 2000,
  heartbeatMs: Number(args['heartbeat-ms']) || 5000,
  taskTimeoutMs: Number(args['timeout-ms']) || 600000,
}
const DSH_PATCH_FILE = join(dataDir, 'dsh-executor', 'headless.patch.yml')
// Hardened headless profile. The independent model key is supplied through
// DEEPSEEK_API_KEY in the Worker environment; managed credentials remain disabled.
// The patch contains no secret.
////////////////////////////////////////////////////////////////////////
// Hardened Linux/headless profile. The independent model key is passed
// through DEEPSEEK_API_KEY, so the managed credentials rows remain disabled.
const DSH_HEADLESS_PATCH = `- id: tool-bash
  disabled: true
- id: tool-pwsh
  disabled: true
- id: tool-jobs
  disabled: true
- id: tool-web
  disabled: true
- id: tool-plugin-manager
  disabled: true
- id: tool-subagent-control
  disabled: true
- id: tool-subagent
  disabled: true
- id: tool-subagent-fork
  disabled: true
- id: tool-workflow
  disabled: true
- id: tool-skill
  disabled: true
- id: tool-executor-ptc
  disabled: true
- id: web
  disabled: true
- id: subagent
  disabled: true
- id: tool-fs
  config:
    write: false
    edit: false
    applyPatch: false
`
let dshPatchReady = false
let controlBase = config.control.endsWith('/the-one-agent-control') ? config.control : `${config.control}/the-one-agent-control`
// npm-installed agent shims use `#!/usr/bin/env node`; make this Worker's Node runtime discoverable.
process.env.PATH = `${dirname(process.execPath)}:${process.env.PATH || ''}`

let credentials = null
let running = null
let heartbeatTimer = null
let stopping = false
let status = 'online'
let logQueue = []
let logTimer = null
let heartbeatInFlight = null
const outbox = createResultOutbox({
  directory: spoolDir,
  send: (payload) => post('/workers/result', payload),
  log: (message) => console.log('[worker] ' + message),
})

main().catch(async (error) => {
  console.error('[worker] fatal', safeError(error))
  await report({ status: 'error', result: `worker fatal: ${safeError(error)}` }).catch(() => {})
  process.exitCode = 1
})

async function main() {
  await fs.mkdir(dataDir, { recursive: true })
  await fs.mkdir(join(dataDir, 'artifacts'), { recursive: true })
  await fs.mkdir(spoolDir, { recursive: true })
  await fs.mkdir(join(dataDir, 'dsh-executor'), { recursive: true })
  if (config.dshExecutor) {
    await fs.writeFile(DSH_PATCH_FILE, DSH_HEADLESS_PATCH, { encoding: 'utf8', mode: 0o600 })
    dshPatchReady = true
  }
  credentials = await loadCredentials()
  if (!credentials) {
    if (!args['bootstrap-token']) throw new Error('worker needs --bootstrap-token on first run (or saved credentials)')
    const environment = await inspectEnvironment()
    const response = await post('/workers/register', {
      bootstrapToken: args['bootstrap-token'],
      name: config.name,
      version: VERSION,
      protocolVersion: PROTOCOL_VERSION,
      platform: platform(),
      arch: arch(),
      os: `${platform()} ${release()} ${arch()}`,
      projectPaths: config.projectPaths,
      capabilities: environment.capabilities,
      agents: environment.agents,
      resources: environment.resources,
    }, false)
    credentials = { workerId: response.workerId, token: response.workerToken, control: config.control }
    await saveCredentials()
    console.log(`[worker] registered ${response.workerId}`)
  } else {
    console.log(`[worker] using saved identity ${credentials.workerId}`)
    if (!args.control && credentials.control) {
      config.control = credentials.control.replace(/\/$/, '')
      controlBase = config.control.endsWith('/the-one-agent-control') ? config.control : `${config.control}/the-one-agent-control`
    }
  }
  if (!config.projectPaths.length) throw new Error('worker projectPaths is empty')
  console.log(`[worker] control=${config.control} project=${config.projectPaths.join(',')}`)
  if (args.rotate === 'true') {
    const rotated = await post('/workers/rotate', {})
    if (!rotated.workerToken) throw new Error('control returned no rotated token')
    credentials.token = rotated.workerToken
    await saveCredentials()
    console.log('[worker] device credential rotated and saved')
    return
  }
  await flushPendingResults()
  await heartbeat()
  heartbeatTimer = setInterval(() => { heartbeat().catch(() => {}) }, config.heartbeatMs)
  heartbeatTimer.unref?.()
  while (!stopping) {
    try { await poll() } catch (error) { console.error('[worker] poll error', safeError(error)) }
    await sleep(config.pollMs)
  }
}

async function poll() {
  if (running) return
  const environment = await inspectEnvironment()
  const response = await post('/workers/claim', {
    projectPaths: config.projectPaths,
    capabilities: environment.capabilities,
  })
  const task = response.task
  if (!task) return
  await executeTask(task, environment)
}

async function executeTask(task, environment) {
  const execution = { taskId: task.id, child: null, cancelled: false, status: 'running' }
  running = execution
  status = 'busy'
  const startedAt = Date.now()
  let start
  try {
    start = await post('/workers/start', { taskId: task.id })
  } catch (error) {
    console.error('[worker] start confirmation failed; refusing to launch agent', safeError(error))
    running = null
    status = 'ready'
    return
  }
  if (start.cancelled || start.expired || start.terminal || start.emergencyStop) {
    running = null
    status = 'ready'
    return
  }
  try {
    if (execution.cancelled) {
      await finish(task, 'cancelled', 'Task cancelled before launch.')
      return
    }
    const agentId = String(task.agentId || '')
    if (task.taskType === 'agent-install') {
      await installAgent(task)
      return
    }
    if (!['codex', 'claude', 'dsh'].includes(agentId)) {
      throw Object.assign(new Error(`unsupported task agent: ${task.agentId}`), { code: 'E_AGENT_UNSUPPORTED' })
    }
    const agentInfo = environment.agents[agentId]
    if (!agentInfo?.installed) {
      await finish(task, 'failed', `${agentId} CLI is not installed on this worker. An install plan requires local approval.`, {
        errorCode: `${agentId}-missing`,
      })
      return
    }
    if (agentId !== 'dsh' && !agentInfo?.authenticated) {
      await finish(task, 'failed', `${agentId} CLI is not authenticated. Complete login locally; do not send credentials through QQ.`, {
        errorCode: `${agentId}-awaiting-auth`,
        authRequired: true,
      })
      return
    }
    const requestedProject = resolve(task.projectPath || config.projectPaths[0])
    const project = await resolveAuthorizedProject(requestedProject)
    if (!project || !existsSync(project)) {
      await finish(task, 'failed', 'Project directory is not authorized or does not exist on this worker.', { errorCode: 'project-not-authorized' })
      return
    }
    const before = await gitStatus(project)
    if (execution.cancelled) {
      await finish(task, 'cancelled', 'Task cancelled before agent launch.')
      return
    }
    const reportPath = join(dataDir, 'artifacts', `${task.id}.md`)
    const prompt = String(task.prompt || '').slice(0, 8000)
    if (agentId === 'dsh') {
      await executeDsh(task, project, before, reportPath, prompt, startedAt, execution)
      return
    }
    if (agentId === 'claude') {
      await executeClaude(task, project, before, reportPath, prompt, startedAt)
      return
    }
    const codexArgs = [
      'exec',
      '-C', project,
      '-s', 'read-only',
      '--skip-git-repo-check',
      '--ephemeral',
      '-c', 'approval_policy="never"',
      '--json',
      '-o', reportPath,
      prompt,
    ]
    const child = spawn(environment.agents.codex.path, codexArgs, {
      cwd: project,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1' },
    })
    attachTaskChild(child)
    let stdout = ''
    let stderr = ''
    let killedForTimeout = false
    const timeout = setTimeout(() => { killedForTimeout = true; try { child.kill() } catch { /* ignore */ } }, config.taskTimeoutMs)
    timeout.unref?.()
    child.stdout.on('data', (chunk) => {
      const text = String(chunk)
      stdout = (stdout + text).slice(-200000)
      for (const line of text.split(/\r?\n/)) {
        if (!line.trim()) continue
        try {
          const event = JSON.parse(line)
          const message = event?.msg?.message || event?.message || event?.type || ''
          if (message) queueLog(task.id, 'info', String(message).slice(0, 300))
        } catch { /* raw output is not logged to avoid noise */ }
      }
    })
    child.stderr.on('data', (chunk) => { stderr = (stderr + String(chunk)).slice(-100000) })
    const exit = await waitForTaskChild(child).finally(() => clearTimeout(timeout))
    const after = await gitStatus(project)
    const changed = changedStatus(before, after)
    const readOnlyNote = before.ok
      ? (changed ? 'READ-ONLY CHECK FAILED: project git status changed during execution.' : 'Read-only check: no git status change observed.')
      : 'Read-only check: project is not a Git repository; Codex read-only sandbox was enforced, no git baseline comparison possible.'
    let report = ''
    try { report = await fs.readFile(reportPath, 'utf8') } catch { report = '' }
    const usageLimit = (stdout + stderr).match(/You[’']ve hit your usage limit[^\n]*/i)?.[0]
      || (/usage limit|quota/i.test(stdout + stderr) ? 'Codex usage limit reached' : '')
    const diagnostic = usageLimit
      || (stderr || stdout).replace(/\s+/g, ' ').trim().slice(-1200)
    const result = [
      `Codex read-only analysis ${exit.code === 0 ? 'completed' : 'failed'} (exit ${exit.code ?? exit.signal}).`,
      `Report: ${reportPath}`,
      report ? `\n${report}` : '\nNo output-last-message report was produced.',
      diagnostic ? `\nCodex diagnostic: ${diagnostic}` : '',
      changed ? '\nREAD-ONLY CHECK FAILED: project git status changed during execution.' : `\n${readOnlyNote}`,
      '\nExternal Agent usage: unavailable (Codex uses its own ChatGPT account; Model Hub cannot observe it).',
    ].join('\n').slice(0, 12000)
    const finalStatus = killedForTimeout ? 'timeout' : (exit.code === 0 && !changed ? 'completed' : 'failed')
    await finish(task, finalStatus, result, {
      exitCode: exit.code,
      durationMs: Date.now() - startedAt,
      artifacts: [reportPath],
      errorCode: changed ? 'readonly-violation' : killedForTimeout ? 'timeout' : exit.code !== 0 ? (usageLimit ? 'codex-usage-limit' : 'codex-exit') : '',
      externalUsage: 'unavailable',
      stdoutTail: stdout.slice(-2000),
      stderrTail: stderr.slice(-2000),
    })
  } catch (error) {
    await finish(task, 'failed', safeError(error), { errorCode: error?.code || 'worker-error' })
  } finally {
    running = null
    status = 'ready'
    await flushLogs()
  }
}

async function listCodeFiles(root) {
  const files = []
  const skipped = new Set(['node_modules', '.git', 'downloads', 'asar-extract', 'backups', 'media', 'artifacts', 'dist', 'coverage'])
  async function walk(directory, depth) {
    if (files.length >= 120 || depth > 4) return
    let entries = []
    try { entries = await fs.readdir(directory, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (files.length >= 120) break
      if (skipped.has(entry.name)) continue
      const full = join(directory, entry.name)
      if (entry.isDirectory()) await walk(full, depth + 1)
      else if (/\.(mjs|js|json|md|toml|yml|yaml)$/i.test(entry.name)) files.push(full)
    }
  }
  await walk(root, 0)
  return files
}

async function installAgent(task) {
  const agentId = String(task.agentId || '')
  const version = String(task.prompt || '0.167.0').trim() || '0.167.0'
  if (platform() !== 'linux') {
    await finish(task, 'failed', 'Automatic installation is only enabled for user-level Linux npm packages in V1.3.1.', { errorCode: 'platform-unsupported' })
    return
  }
  if (agentId !== 'codex') {
    await finish(task, 'failed', 'Only the official @openai/codex package is enabled for automatic Linux installation.', { errorCode: 'agent-unsupported' })
    return
  }
  const prefix = join(HOME, '.local')
  const npm = join(dirname(process.execPath), 'npm')
  const argsList = ['install', '--global', '--prefix', prefix, `@openai/codex@${version}`]
  const child = spawn(npm, argsList, {
    cwd: dataDir,
    shell: false,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH || ''}`, NO_COLOR: '1' },
  })
  attachTaskChild(child)
  let stdout = ''
  let stderr = ''
  const timeout = setTimeout(() => { try { child.kill() } catch { /* ignore */ } }, 5 * 60 * 1000)
  timeout.unref?.()
  child.stdout.on('data', (chunk) => { stdout = (stdout + String(chunk)).slice(-100000) })
  child.stderr.on('data', (chunk) => { stderr = (stderr + String(chunk)).slice(-100000) })
  const exit = await waitForTaskChild(child).finally(() => clearTimeout(timeout))
  const binary = join(prefix, 'bin', 'codex')
  let versionOutput = ''
  let verify = { ok: false, output: '' }
  if (existsSync(binary)) verify = await runCapture(binary, ['--version'], 30000)
  versionOutput = verify.output || ''
  const ok = exit.code === 0 && existsSync(binary)
  const result = [
    `Official npm installation ${ok ? 'completed' : 'failed'} for @openai/codex@${version}.`,
    `Binary: ${binary}`,
    versionOutput ? `Version: ${versionOutput}` : 'Version verification failed',
    stderr ? `stderr: ${stderr.replace(/\s+/g, ' ').slice(-1200)}` : '',
    'Credentials were not copied; authentication must be completed manually in this Linux environment.',
  ].filter(Boolean).join('\n').slice(0, 12000)
  await finish(task, ok ? 'completed' : 'failed', result, {
    exitCode: exit.code,
    artifacts: [],
    errorCode: ok ? '' : 'agent-install-failed',
    externalUsage: 'unknown (official npm install; no model call)',
    stdoutTail: stdout.slice(-2000),
    stderrTail: stderr.slice(-2000),
  })
}

async function executeDsh(task, project, before, reportPath, prompt, startedAt, execution) {
  if (!dshPatchReady || !config.dshPath) {
    await finish(task, 'failed', 'DSH executor is not configured on this Worker.', { errorCode: 'dsh-not-configured' })
    return
  }
  const executor = createDshExecutor({
    command: config.dshPath,
    profile: config.dshProfile,
    patchFile: DSH_PATCH_FILE,
    permissionMode: config.dshPermissionMode,
    approvalPolicy: 'never',
    timeoutMs: config.taskTimeoutMs,
  })
  const taskPrompt = [
    'You are the DSH Agent executing a read-only code review task from the trusted local Worker.',
    `Project: ${project}`,
    'Do not modify files, run write commands, install packages, change permissions, or access outside the project.',
    'Return a concise review report with findings and file references.',
    '',
    prompt,
  ].join('\n')
  let loggedToolCalls = 0
  const result = await executor.run({
    prompt: taskPrompt,
    cwd: project,
    sessionId: `dsh-${String(task.id).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 120)}`,
    onSpawn: (child) => {
      attachTaskChild(child)
      execution.kill = () => { killProcessTree(child) }
    },
    onEvent: (event) => {
      if (!event || typeof event.type !== 'string') return
      if ((event.type === 'tool_call' || event.type === 'tool_result') && loggedToolCalls < 20) {
        loggedToolCalls += 1
        queueLog(task.id, 'info', `DSH ${event.type}`)
      } else if (event.type === 'error') {
        queueLog(task.id, 'warn', String(event.message || 'DSH error').slice(0, 300))
      }
    },
    isCancelled: () => execution.cancelled,
  })
  const after = await gitStatus(project)
  const changed = changedStatus(before, after)
  const readOnlyNote = before.ok
    ? (changed ? 'READ-ONLY CHECK FAILED: project git status changed during execution.' : 'Read-only check: no git status change observed.')
    : 'Read-only check: DSH headless permission-mode read-only was requested; project is not a Git repository.'
  if (result.status === 'cancelled') {
    await finish(task, 'cancelled', 'DSH task cancelled by Worker heartbeat.')
    return
  }
  if (result.status === 'timeout') {
    await finish(task, 'timeout', 'DSH task timed out.', { errorCode: 'dsh-timeout', durationMs: Date.now() - startedAt })
    return
  }
  if (changed) {
    await finish(task, 'failed', 'DSH read-only violation: project git status changed during execution.', { errorCode: 'readonly-violation', artifacts: [reportPath] })
    return
  }
  if (result.status !== 'completed') {
    await finish(task, 'failed', `DSH Agent failed: ${result.error || 'unknown error'}`, { errorCode: 'dsh-failed', artifacts: [reportPath] })
    return
  }
  const report = [
    'DSH Agent read-only analysis completed.',
    result.text || 'No report text was produced.',
    readOnlyNote,
  ].join('\n').slice(0, 12000)
  try { await fs.writeFile(reportPath, report, 'utf8') } catch { /* report delivery still works */ }
  await finish(task, 'completed', report, { artifacts: [reportPath] })
}

async function executeClaude(task, project, before, reportPath, prompt, startedAt) {
  const candidateFiles = await listCodeFiles(project)
  const scopedPrompt = `${prompt}\n\nKnown candidate files (use Read/Grep/Glob; these are enough):\n${candidateFiles.join('\n')}\nUse ONLY Read/Grep/Glob. Do NOT call PowerShell, Bash, or any shell/list command. Return the final report now.`
  const argsList = [
    '-p', scopedPrompt,
    '--output-format', 'json',
    '--permission-mode', 'dontAsk',
    '--allowedTools', 'Read,Grep,Glob',
    '--disallowedTools', 'Bash,PowerShell,Edit,Write,MultiEdit,NotebookEdit',
    '--max-turns', '10',
    '--no-session-persistence',
  ]
  if (running?.cancelled) {
    await finish(task, 'cancelled', 'Task cancelled before Claude launch.')
    return
  }
  const child = spawn(CLAUDE_CANDIDATES.find((candidate) => candidate && existsSync(candidate)) || config.claudePath, argsList, {
    cwd: project,
    shell: false,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NO_COLOR: '1' },
  })
  attachTaskChild(child)
  let stdout = ''
  let stderr = ''
  let killedForTimeout = false
  const timeout = setTimeout(() => { killedForTimeout = true; try { child.kill() } catch { /* ignore */ } }, config.taskTimeoutMs)
  timeout.unref?.()
  child.stdout.on('data', (chunk) => { stdout = (stdout + String(chunk)).slice(-200000); queueLog(task.id, 'info', 'Claude Code 输出中') })
  child.stderr.on('data', (chunk) => { stderr = (stderr + String(chunk)).slice(-100000) })
  const exit = await waitForTaskChild(child).finally(() => clearTimeout(timeout))
  const after = await gitStatus(project)
  const changed = changedStatus(before, after)
  const readOnlyNote = before.ok
    ? (changed ? 'READ-ONLY CHECK FAILED: project git status changed during execution.' : 'Read-only check: no git status change observed.')
    : 'Read-only check: project is not a Git repository; Claude was restricted to Read/Grep/Glob and no write tools.'
  let parsed = null
  try {
    const last = stdout.trim().split(/\r?\n/).filter(Boolean).slice(-1)[0]
    parsed = JSON.parse(last)
  } catch { parsed = null }
  const resultText = String(parsed?.result || '').trim()
  const claudeError = String(parsed?.error || parsed?.message || '').trim()
  const claudeSubtype = String(parsed?.subtype || '').trim()
  const permissionDenials = Array.isArray(parsed?.permission_denials) ? parsed.permission_denials.slice(0, 5) : []
  if (resultText) await fs.writeFile(reportPath, resultText, 'utf8').catch(() => {})
  const usage = parsed?.usage || {}
  const cost = Number(parsed?.total_cost_usd)
  const externalUsage = Number.isFinite(cost)
    ? `Claude CLI reported cost USD ${cost}; tokens in=${usage.input_tokens || 0} out=${usage.output_tokens || 0} cacheCreate=${usage.cache_creation_input_tokens || 0} cacheRead=${usage.cache_read_input_tokens || 0} (source: Claude CLI JSON; not Model Hub)`
    : 'unavailable (Claude CLI produced no usage metadata; Model Hub cannot observe it)'
  const diagnostic = stderr.replace(/\s+/g, ' ').trim().slice(-1200)
  const result = [
    `Claude Code read-only analysis ${exit.code === 0 ? 'completed' : 'failed'} (exit ${exit.code ?? exit.signal}).`,
    `Report: ${reportPath}`,
    resultText ? `\n${resultText.slice(0, 8000)}` : `\nNo result text was produced.${claudeError ? ` Claude error: ${claudeError}` : ''}${claudeSubtype ? ` subtype=${claudeSubtype}` : ''}${permissionDenials.length ? ` permission_denials=${JSON.stringify(permissionDenials)}` : ''}`,
    diagnostic ? `\nClaude diagnostic: ${diagnostic}` : '',
    `\n${readOnlyNote}`,
    `\nExternal Agent usage: ${externalUsage}`,
  ].join('\n').slice(0, 12000)
  const finalStatus = killedForTimeout ? 'timeout' : (exit.code === 0 && resultText && !changed ? 'completed' : 'failed')
  await finish(task, finalStatus, result, {
    exitCode: exit.code,
    durationMs: Date.now() - startedAt,
    artifacts: resultText ? [reportPath] : [],
    errorCode: changed ? 'readonly-violation' : killedForTimeout ? 'timeout' : !resultText ? 'claude-no-result' : exit.code === 0 ? '' : 'claude-exit',
    externalUsage,
    stdoutTail: stdout.slice(-4000),
    stderrTail: stderr.slice(-4000),
  })
}

async function finish(task, finalStatus, result, extra = {}) {
  await flushLogs()
  const payload = {
    taskId: task.id,
    status: finalStatus,
    result: String(result),
    leaseVersion: Number(task.leaseVersion || 0),
    ...extra,
  }
  if (running?.taskId === task.id && running.cancelled) {
    payload.status = 'cancelled'
    payload.errorCode = 'cancelled'
  }
  await outbox.submit(payload)
  console.log('[worker] task ' + task.id + ' ' + payload.status)
}

function waitForTaskChild(child) {
  return new Promise((resolveExit, rejectExit) => {
    child.once('error', rejectExit)
    child.once('close', (code, signal) => resolveExit({ code, signal }))
  })
}

function attachTaskChild(child) {
  running.child = child
  if (running.cancelled) { try { running.kill ? running.kill() : child.kill() } catch { /* direct child only */ } }
}

async function flushPendingResults() { await outbox.flush() }

async function heartbeat() {
  if (heartbeatInFlight) return heartbeatInFlight
  heartbeatInFlight = heartbeatOnce().finally(() => { heartbeatInFlight = null })
  return heartbeatInFlight
}

async function heartbeatOnce() {
  const environment = await inspectEnvironment()
  const execution = running
  const response = await post('/workers/heartbeat', {
    status: execution ? 'busy' : status,
    name: config.name,
    version: VERSION,
    capabilities: environment.capabilities,
    agents: environment.agents,
    agentsStatus: Object.values(environment.agents),
    currentTaskId: execution?.taskId || '',
    resources: environment.resources,
    projectPaths: config.projectPaths,
  })
  // Bind cancellation to this execution, not a later claim of the same task ID.
  if (execution && running === execution && response?.cancelTaskId === execution.taskId) {
    execution.cancelled = true
    try { execution.kill ? execution.kill() : execution.child?.kill() } catch { /* direct child only; no tree guarantee */ }
  }
  await flushPendingResults()
}

function queueLog(taskId, level, text) {
  logQueue.push({ taskId, level, text: String(text).slice(0, 500) })
  if (!logTimer) {
    logTimer = setTimeout(() => { logTimer = null; void flushLogs() }, 1500)
    logTimer.unref?.()
  }
}

async function flushLogs() {
  if (!logQueue.length) return
  const batch = logQueue.splice(0, 100)
  await post('/workers/log', { lines: batch }).catch(() => { logQueue.unshift(...batch) })
}

let environmentCache = { at: 0, value: null }
let environmentInFlight = null

async function inspectEnvironment() {
  if (environmentCache.value && Date.now() - environmentCache.at < 5000) return environmentCache.value
  if (environmentInFlight) return environmentInFlight
  environmentInFlight = inspectEnvironmentUncached()
    .then((value) => {
      environmentCache = { at: Date.now(), value }
      return value
    })
    .finally(() => { environmentInFlight = null })
  return environmentInFlight
}

async function inspectEnvironmentUncached() {
  const commands = await inspectCommands()
  const codex = await inspectCodex(commands)
  const claude = await inspectClaude()
  const dsh = await inspectDsh()
  const projects = []
  for (const project of config.projectPaths) {
    projects.push({
      path: project,
      exists: existsSync(project),
      git: (await gitStatus(project)).ok ? 'repository' : 'not-a-git-repository',
    })
  }
  const cpusInfo = cpus()
  const capabilities = ['node', 'environment-inspector']
  if (codex.installed) capabilities.push('codex')
  if (codex.authenticated) capabilities.push('codex-authenticated')
  if (claude.installed) capabilities.push('claude')
  if (claude.authenticated) capabilities.push('claude-authenticated')
  if (dsh.installed) capabilities.push('dsh')
  if (commands.git?.installed) capabilities.push('git')
  if ((codex.installed && codex.authenticated) || (claude.installed && claude.authenticated) || dsh.installed) capabilities.push('read-only-code-analysis')
  return {
    capabilities,
    agents: { codex, claude, dsh },
    resources: {
      cpu: cpusInfo[0]?.model || '',
      cores: cpusInfo.length,
      memoryGb: Math.round(totalmem() / 1024 ** 3 * 10) / 10,
      diskFreeGb: await diskFreeGb(),
      hostname: hostname(),
      platform: platform(),
      arch: arch(),
    },
    commands,
    projects,
    environmentVariableNames: Object.keys(process.env).filter((key) => /^(CODEX|OPENAI|PATH|HOME|USERPROFILE|DSH)/.test(key)),
  }
}

async function inspectCommands() {
  return {
    node: { installed: true, version: process.version },
    npm: await commandVersion('npm', ['--version']),
    git: await commandVersion('git', ['--version']),
  }
}

async function inspectCodex(commands) {
  let path = config.codexPath
  if (!path) path = await discoverCodex()
  if (!path) path = CODEX_CANDIDATES.find((candidate) => candidate && existsSync(candidate)) || ''
  if (!path) {
    for (const candidate of ['codex.exe', 'codex.cmd', 'codex']) {
      const found = await which(candidate)
      if (found) { path = found; break }
    }
  }
  if (!path) return { installed: false, authenticated: false, version: '', path: '', error: 'codex-not-found' }
  const version = await commandVersion(path, ['--version'])
  const auth = await commandVersion(path, ['login', 'status'])
  const authenticated = Boolean(auth.ok && /logged in/i.test(auth.output || ''))
  return { installed: true, authenticated, version: version.output || '', path, authOutput: auth.output ? '[redacted]' : '', error: version.ok ? '' : 'codex-version-failed' }
}

async function discoverCodex() {
  const roots = [
    join(HOME, 'AppData', 'Local', 'OpenAI', 'Codex', 'bin'),
    join(HOME, '.codex', '.sandbox-bin'),
  ]
  const candidates = []
  for (const root of roots) {
    let entries = []
    try { entries = await fs.readdir(root, { withFileTypes: true }) } catch { continue }
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name.match(/^[a-f0-9]{8,}$/i)) {
        const nested = join(root, entry.name, 'codex.exe')
        if (existsSync(nested)) candidates.push(nested)
      } else if (entry.isFile() && entry.name === 'codex.exe') {
        candidates.push(join(root, entry.name))
      }
    }
  }
  const withStats = []
  for (const candidate of candidates) {
    try { withStats.push({ path: candidate, mtime: (await fs.stat(candidate)).mtimeMs }) } catch { /* ignore */ }
  }
  withStats.sort((left, right) => right.mtime - left.mtime)
  return withStats[0]?.path || ''
}

async function inspectDsh() {
  if (!config.dshExecutor) return { enabled: false, installed: false, authenticated: false, version: '', path: '', error: 'dsh-executor-disabled' }
  let path = config.dshPath
  if (!path) {
    path = await which('dsh')
  }
  if (!path || (!existsSync(path) && !path.includes('/') && !path.includes('\\'))) {
    return { enabled: true, installed: false, authenticated: false, version: '', path: '', error: 'dsh-cli-not-found' }
  }
  // Authentication is resolved by DSH's managed credential store on first use;
  // this Worker does not read or prove the credential.
  return { enabled: true, installed: true, authenticated: false, version: '', path, error: 'auth-verified-on-first-task' }
}

async function inspectClaude() {
  let path = config.claudePath
  if (!path) path = CLAUDE_CANDIDATES.find((candidate) => candidate && existsSync(candidate)) || ''
  if (!path) return { installed: false, authenticated: false, version: '', path: '', error: 'claude-not-found' }
  const version = await commandVersion(path, ['--version'])
  const auth = await commandVersion(path, ['auth', 'status'])
  let authenticated = false
  try { authenticated = JSON.parse(auth.output || '{}').loggedIn === true } catch { authenticated = /loggedIn['"]?\s*[:=]\s*true/i.test(auth.output || '') }
  return { installed: true, authenticated, version: version.output || '', path, authOutput: auth.output ? '[redacted]' : '', error: version.ok ? '' : 'claude-version-failed' }
}

async function commandVersion(command, argsList) {
  return runCapture(command, argsList, 20000)
}

async function gitStatus(project) {
  if (!existsSync(project)) return { ok: false, output: '' }
  return runCapture('git', ['-C', project, 'status', '--porcelain'], 15000)
}

function changedStatus(before, after) {
  if (!before.ok || !after.ok) return false
  return before.output !== after.output
}

async function runCapture(command, argsList, timeoutMs) {
  return new Promise((resolveRun) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    let child
    try {
      child = spawn(command, argsList, { shell: false, windowsHide: true, env: { ...process.env, NO_COLOR: '1' } })
    } catch (error) {
      resolveRun({ ok: false, code: null, output: '', error: safeError(error) })
      return
    }
    const timer = setTimeout(() => { try { child.kill() } catch { /* ignore */ } }, timeoutMs)
    timer.unref?.()
    child.stdout.on('data', (chunk) => { stdout = (stdout + String(chunk)).slice(-30000) })
    child.stderr.on('data', (chunk) => { stderr = (stderr + String(chunk)).slice(-30000) })
    child.on('error', (error) => { if (settled) return; settled = true; clearTimeout(timer); resolveRun({ ok: false, code: null, output: '', error: safeError(error) }) })
    child.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolveRun({ ok: code === 0, code, output: (stdout || stderr).trim() })
    })
  })
}

async function which(command) {
  const result = await runCapture(platform() === 'win32' ? 'where.exe' : 'which', [command], 10000)
  return result.ok ? result.output.split(/\r?\n/)[0].trim() : ''
}

async function post(path, body, authenticated = true) {
  const url = new URL(`${controlBase}${path}`)
  const transport = url.protocol === 'https:' ? https : http
  const ca = config.caPath ? await fs.readFile(config.caPath).catch((error) => {
    throw Object.assign(new Error(`cannot read Worker CA file: ${safeError(error)}`), { code: 'E_TLS_CA' })
  }) : undefined
  const payload = JSON.stringify(body)
  return new Promise((resolvePost, rejectPost) => {
    const request = transport.request({
      method: 'POST',
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: `${url.pathname}${url.search}`,
      headers: {
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(payload),
        ...(authenticated && credentials?.token ? { authorization: `Bearer ${credentials.token}` } : {}),
      },
      ...(url.protocol === 'https:' ? { ca, rejectUnauthorized: true } : {}),
      timeout: 20000,
    }, (response) => {
      let raw = ''
      response.setEncoding('utf8')
      response.on('data', (chunk) => { raw += chunk })
      response.on('aborted', () => rejectPost(new Error('control response aborted')))
      response.on('error', rejectPost)
      response.on('end', () => {
        let data = {}
        try { data = raw ? JSON.parse(raw) : {} } catch { data = {} }
        if (response.statusCode < 200 || response.statusCode >= 300) {
          rejectPost(Object.assign(new Error(data.error || `HTTP ${response.statusCode}`), { code: 'E_CONTROL', statusCode: response.statusCode, controlError: typeof data.error === 'string' ? data.error : '' }))
          return
        }
        resolvePost(data)
      })
    })
    request.on('timeout', () => request.destroy(new Error('control request timeout')))
    request.on('error', rejectPost)
    request.end(payload)
  })
}

async function report(payload) {
  if (!credentials?.token) return
  await post('/workers/result', payload).catch(() => {})
}

async function loadCredentials() {
  try {
    const raw = JSON.parse(await fs.readFile(credentialsFile, 'utf8'))
    if (raw?.workerId && raw?.token && raw?.control) return raw
  } catch { /* first run */ }
  return null
}

async function saveCredentials() {
  await fs.mkdir(dataDir, { recursive: true })
  await fs.writeFile(credentialsFile, JSON.stringify(credentials, null, 2), { encoding: 'utf8', mode: 0o600 })
}

async function diskFreeGb() {
  try {
    const stats = await fs.statfs(config.projectPaths[0] || dataDir)
    return Math.round(Number(stats.bavail) * Number(stats.bsize) / 1024 ** 3 * 10) / 10
  } catch { return 0 }
}

function parseArgs(list) {
  const parsed = {}
  for (let index = 0; index < list.length; index += 1) {
    const item = list[index]
    if (!item.startsWith('--')) continue
    const key = item.slice(2)
    const value = list[index + 1]
    if (value && !value.startsWith('--')) { parsed[key] = value; index += 1 } else parsed[key] = 'true'
  }
  return parsed
}
function splitArgs(value) {
  return String(value || '').split(',').map((item) => item.trim()).filter(Boolean)
}
function samePath(left, right) {
  return String(left || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
    === String(right || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
}
function pathWithin(root, target) {
  const normalizedRoot = String(root || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
  const normalizedTarget = String(target || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
  return normalizedTarget === normalizedRoot || normalizedTarget.startsWith(normalizedRoot + '\\')
}
async function resolveAuthorizedProject(projectPath) {
  let realProject = ''
  try { realProject = await fs.realpath(projectPath) } catch { return '' }
  for (const allowed of config.projectPaths) {
    try {
      const realRoot = await fs.realpath(allowed)
      if (pathWithin(realRoot, realProject)) return realProject
    } catch { /* skip */ }
  }
  return ''
}
function safeError(error) {
  return String(error?.code ? `${error.code}: ${error.message}` : error?.message || error).slice(0, 300)
}
function sleep(ms) { return new Promise((resolveSleep) => setTimeout(resolveSleep, ms)) }

process.on('SIGINT', async () => {
  stopping = true
  if (heartbeatTimer) clearInterval(heartbeatTimer)
  if (running?.child) { try { running.kill ? running.kill() : running.child.kill() } catch { /* ignore */ } }
  await post('/workers/heartbeat', { status: 'offline', currentTaskId: '' }).catch(() => {})
  process.exit(0)
})

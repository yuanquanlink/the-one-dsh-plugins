/**
 * The One · Memory Core — DSH host plugin.
 *
 * Owns the local memory store, hybrid (keyword) retrieval, system-prompt
 * reference injection, skill candidates/versions and the loopback API for the
 * browser panel. It never edits DSH core memory/compaction and never writes
 * project plugin code.
 */

import { promises as fs } from 'node:fs'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  buildInjection,
  defaultConfig,
  emptyData,
  extractCandidate,
  generateSkillFromExperience,
  isSensitiveText,
  makeId,
  memoryStats,
  normalizeMemory,
  parseSkillFile,
  renderSkillFile,
  resolveProject,
  searchMemories,
  summarizeUserMessages,
  validateSkillCandidate,
} from './core.mjs'
import { seedData } from './seed.mjs'

export const name = 'memory-core'
export const inject = ['webServer']

const VERSION = '1.0.0'
const API_BASE = '/the-one-memory-core'
const MAX_BODY = 512 * 1024
const STATE_DIR = join(homedir(), '.dsh', 'the-one-memory-core')
const DATA_FILE = join(STATE_DIR, 'data.json')
const CONFIG_FILE = join(STATE_DIR, 'config.json')
const BACKUP_DIR = join(STATE_DIR, 'backups')
const SKILLS_DIR = join(homedir(), '.dsh', 'skills')
const SKILL_VERSIONS_DIR = join(STATE_DIR, 'skill-versions')

const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max)
const isLoopback = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req?.socket?.remoteAddress || '')

function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body) })
  res.end(body)
}
function sendText(res, status, text, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'content-length': Buffer.byteLength(text) })
  res.end(text)
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) { reject(Object.assign(new Error('body too large'), { statusCode: 413 })); req.destroy(); return }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!chunks.length) return resolve({})
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))) } catch { reject(Object.assign(new Error('invalid json'), { statusCode: 400 })) }
    })
    req.on('error', reject)
  })
}
async function readJson(file, fallback = null) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')) } catch { return fallback }
}
async function writeJsonAtomic(file, value) {
  await fs.mkdir(dirname(file), { recursive: true })
  const temp = `${file}.tmp`
  await fs.writeFile(temp, JSON.stringify(value, null, 2), 'utf8')
  await fs.rename(temp, file)
}

function normalizeConfig(input) {
  const base = defaultConfig()
  const source = input && typeof input === 'object' ? input : {}
  const projects = Array.isArray(source.projects) ? source.projects.slice(0, 50).map((project) => {
    const id = clean(project?.id, 60).replace(/[^A-Za-z0-9_-]/g, '')
    return id ? {
      id,
      name: clean(project.name, 80) || id,
      keywords: Array.isArray(project.keywords) ? project.keywords.map((item) => clean(item, 40).toLowerCase()).filter(Boolean).slice(0, 30) : [],
      paths: Array.isArray(project.paths) ? project.paths.map((item) => clean(item, 300)).filter(Boolean).slice(0, 30) : [],
    } : null
  }).filter(Boolean) : base.projects
  return {
    version: 1,
    autoCapture: source.autoCapture !== false,
    autoInject: source.autoInject !== false,
    requireApproval: source.requireApproval !== false,
    maxInjectChars: Math.min(6000, Math.max(400, Number(source.maxInjectChars) || base.maxInjectChars)),
    maxMemories: Math.min(20000, Math.max(100, Number(source.maxMemories) || base.maxMemories)),
    maxInjections: Math.min(5000, Math.max(50, Number(source.maxInjections) || base.maxInjections)),
    maxSummaries: Math.min(500, Math.max(10, Number(source.maxSummaries) || base.maxSummaries)),
    projects,
    privacy: {
      storeQuotes: source.privacy?.storeQuotes !== false,
      storeCwd: source.privacy?.storeCwd !== false,
    },
    seeded: Boolean(source.seeded),
  }
}

function normalizeData(input) {
  const source = input && typeof input === 'object' ? input : {}
  const data = emptyData()
  data.version = 1
  data.memories = Array.isArray(source.memories) ? source.memories.slice(-20000).map((memory) => {
    try {
      if (memory?.status === 'deleted') return null
      return normalizeMemory(memory, memory)
    } catch { return null }
  }).filter(Boolean) : []
  data.skillCandidates = Array.isArray(source.skillCandidates) ? source.skillCandidates.slice(-200) : []
  data.skillVersions = source.skillVersions && typeof source.skillVersions === 'object' ? source.skillVersions : {}
  data.skillUsage = source.skillUsage && typeof source.skillUsage === 'object' ? source.skillUsage : {}
  data.evolution = Array.isArray(source.evolution) ? source.evolution.slice(-500) : []
  data.injections = Array.isArray(source.injections) ? source.injections.slice(-1000) : []
  data.summaries = Array.isArray(source.summaries) ? source.summaries.slice(-200) : []
  data.seeded = Boolean(source.seeded)
  return data
}

function fileForSkill(name) {
  return join(SKILLS_DIR, name, 'SKILL.md')
}

async function readSkillFile(file) {
  try {
    const text = await fs.readFile(file, 'utf8')
    const parsed = parseSkillFile(text)
    const name = parsed.frontmatter.name
    if (!name) return null
    return {
      name,
      description: parsed.frontmatter.description || '',
      whenToUse: parsed.frontmatter.whenToUse || '',
      content: parsed.content,
      path: file,
      disableModelInvocation: String(parsed.frontmatter['disable-model-invocation'] || '').toLowerCase() === 'true',
      userInvocable: String(parsed.frontmatter['user-invocable'] || '').toLowerCase() !== 'false',
      version: parsed.frontmatter.metadata?.version || 'unknown',
    }
  } catch {
    return null
  }
}

async function readSkillCatalog() {
  const catalog = []
  try {
    const entries = await fs.readdir(SKILLS_DIR, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isDirectory()) {
        const skill = await readSkillFile(join(SKILLS_DIR, entry.name, 'SKILL.md'))
        if (skill) catalog.push(skill)
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        const skill = await readSkillFile(join(SKILLS_DIR, entry.name))
        if (skill) catalog.push(skill)
      }
    }
  } catch { /* skills root absent */ }
  return catalog.sort((left, right) => left.name.localeCompare(right.name))
}

export function apply(ctx, pluginConfig) {
  void pluginConfig
  ctx.logger?.info?.('memory-core: starting')

  let config = normalizeConfig(defaultConfig())
  let data = emptyData()
  let loaded = false
  let saveTimer = null
  let savePromise = Promise.resolve()
  let recoveryNote = ''
  let systemPromptDisposer = null
  const processed = new Set()
  const injectionCache = new Map()
  let lastUserCache = new Map()
  const pendingInput = new Map()

  const stateFileLoad = (async () => {
    await fs.mkdir(STATE_DIR, { recursive: true }).catch(() => {})
    config = normalizeConfig(await readJson(CONFIG_FILE, defaultConfig()))
    let raw = await readJson(DATA_FILE, null)
    if (!raw) {
      const backups = await listBackupFiles()
      for (const file of backups) {
        const candidate = await readJson(file, null)
        if (candidate && Array.isArray(candidate.memories)) {
          raw = candidate
          recoveryNote = `主数据缺失或损坏，已从备份恢复：${file}`
          break
        }
      }
    }
    if (!raw) {
      const seeded = seedData()
      data = emptyData()
      data.memories = seeded.memories
      data.skillCandidates = seeded.candidates
      data.seeded = true
      config = normalizeConfig({ ...config, seeded: true })
      await writeJsonAtomic(DATA_FILE, data)
      await writeJsonAtomic(CONFIG_FILE, config)
      await backupData('seed')
    } else {
      data = normalizeData(raw)
      if (!data.seeded) {
        const seeded = seedData()
        const existing = new Set(data.memories.map((memory) => memory.id))
        for (const memory of seeded.memories) if (!existing.has(memory.id)) data.memories.push(memory)
        data.skillCandidates.push(...seeded.candidates)
        data.seeded = true
        await writeJsonAtomic(DATA_FILE, data)
      }
    }
    loaded = true
    // Daily local safety backup (bounded to the latest ten files).
    try {
      const backups = await listBackupFiles()
      let newest = 0
      if (backups[0]) newest = (await fs.stat(backups[0])).mtimeMs
      if (!newest || Date.now() - newest > 24 * 60 * 60 * 1000) await backupData('daily')
    } catch { /* backup failure must not block startup */ }
  })()

  function scheduleSave() {
    if (saveTimer) return
    saveTimer = setTimeout(() => {
      saveTimer = null
      void saveData()
    }, 300)
    saveTimer.unref?.()
  }

  async function saveData() {
    if (!loaded) return
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null }
    savePromise = savePromise.then(() => writeJsonAtomic(DATA_FILE, data)).catch((error) => {
      ctx.logger?.warn?.('memory-core: save failed', error)
    })
    await savePromise
  }

  async function purgeMemoryFromBackups(id) {
    const files = await listBackupFiles()
    for (const file of files) {
      try {
        const backup = await readJson(file, null)
        if (!backup || !Array.isArray(backup.memories)) continue
        const next = backup.memories.filter((memory) => memory.id !== id)
        if (next.length !== backup.memories.length) await writeJsonAtomic(file, { ...backup, memories: next })
      } catch { /* a malformed backup is left untouched; the primary data is authoritative */ }
    }
  }
  async function backupData(reason = 'manual') {
    await saveData()
    await fs.mkdir(BACKUP_DIR, { recursive: true })
    const name = `data-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
    await fs.writeFile(join(BACKUP_DIR, name), JSON.stringify({ ...data, backupReason: reason, backupAt: Date.now() }), 'utf8')
    const files = await listBackupFiles()
    for (const old of files.slice(10)) await fs.unlink(old).catch(() => {})
    return name
  }

  async function listBackupFiles() {
    try {
      const entries = await fs.readdir(BACKUP_DIR)
      return entries.filter((name) => name.endsWith('.json')).sort().reverse().map((name) => join(BACKUP_DIR, name))
    } catch { return [] }
  }

  function logEvolution(entry) {
    data.evolution.push({ id: makeId('evo'), at: Date.now(), ...entry })
    if (data.evolution.length > 500) data.evolution = data.evolution.slice(-500)
    scheduleSave()
  }

  function upsertCandidateFromUserText(session, event) {
    if (!config.autoCapture) return
    if (!event || event.type !== 'user/message') return
    if (event.data?.source?.kind !== 'user') return
    const blocks = Array.isArray(event.data?.content) ? event.data.content : []
    const text = blocks.filter((block) => block.type === 'text').map((block) => block.text).join('\n')
    if (!text) return
    const sessionId = String(session?.id || '')
    const cwd = config.privacy.storeCwd && typeof session?.header?.cwd === 'string' ? session.header.cwd : ''
    let title = ''
    try { title = ctx.get?.('sessionTitle')?.get?.(session)?.title || '' } catch { /* ignore */ }
    const project = resolveProject(config.projects, { cwd, title, query: text })
    const preferProject = Boolean(project.projectId) && /(插件|项目|代码|架构|接口|版本|路径|部署|DSH|测试|诊断|模型|token|费用)/i.test(text)
    const candidate = extractCandidate(text, {
      sessionId, cwd, title, projects: config.projects, preferProject, privacy: config.privacy,
    })
    if (!candidate || candidate.rejected) {
      if (candidate?.rejected) logEvolution({ kind: 'memory-rejected', reason: candidate.reason, sessionId })
      return
    }
    const duplicate = data.memories.find((memory) => memory.status !== 'deleted' && memory.content === candidate.content)
    if (duplicate) {
      duplicate.seenCount = (duplicate.seenCount || 1) + 1
      duplicate.updatedAt = Date.now()
      scheduleSave()
      return
    }
    data.memories.push(candidate)
    if (data.memories.length > config.maxMemories) data.memories = data.memories.slice(-config.maxMemories)
    logEvolution({ kind: 'memory-candidate', memoryId: candidate.id, sessionId, scope: candidate.scope, type: candidate.type })
    scheduleSave()
  }

  function bindListeners() {
    ctx.effect(() => {
      const offSession = ctx.on('session/event', (session, event) => {
        try {
          const key = `${session?.id || ''}:${event?.seq}`
          if (processed.has(key)) return
          processed.add(key)
          if (processed.size > 3000) processed = new Set([...processed].slice(-1500))
          if (event?.type === 'user/message') upsertCandidateFromUserText(session, event)
          if (event?.type === 'turn/end') pendingInput.delete(String(session?.id || ''))
          if (event?.type === 'tool/call') {
            const toolName = event.data?.name || event.data?.toolName
            if (toolName === 'skill') {
              let args = event.data?.arguments
              if (typeof args === 'string') { try { args = JSON.parse(args) } catch { args = null } }
              const skillName = args?.name
              if (skillName) {
                data.skillUsage[skillName] = (data.skillUsage[skillName] || 0) + 1
                scheduleSave()
              }
            }
          }
        } catch (error) {
          ctx.logger?.warn?.('memory-core: session event handling failed', error)
        }
      }, { global: true })
      // The system prompt is assembled BEFORE session/event sees the current
      // turn's user message. Capture the claimed inbox message so the very
      // first model step of a new session can still retrieve project memories.
      const offClaimed = ctx.on('agent/inbox/claimed', ({ agent, message } = {}) => {
        try {
          if (message?.source?.kind !== 'user') return
          const blocks = Array.isArray(message.content) ? message.content : []
          const text = blocks.filter((block) => block.type === 'text').map((block) => String(block.text || '')).join('\n').trim()
          if (!text) return
          const sessionId = String(agent?.session?.id || '')
          if (!sessionId) return
          pendingInput.set(sessionId, { text: text.slice(0, 2000), at: Date.now() })
          if (pendingInput.size > 50) pendingInput.delete([...pendingInput.keys()][0])
        } catch (error) {
          ctx.logger?.warn?.('memory-core: pending input capture failed', error)
        }
      }, { global: true })
      return () => {
        if (typeof offSession === 'function') offSession()
        if (typeof offClaimed === 'function') offClaimed()
      }
    }, 'memory-core: session events')
  }

  function lastUserText(session) {
    if (!session) return ''
    const currentLength = typeof session.log?.length === 'number' ? session.log.length : 0
    const cached = lastUserCache.get(session.id)
    if (cached && cached.length === currentLength) return cached.text
    let text = ''
    try {
      const events = session.snapshotEvents ? session.snapshotEvents() : []
      for (let index = events.length - 1; index >= 0; index -= 1) {
        const event = events[index]
        if (event.type !== 'user/message' || event.data?.source?.kind !== 'user') continue
        text = (event.data.content || []).filter((block) => block.type === 'text').map((block) => block.text).join('\n').slice(0, 1500)
        break
      }
    } catch { /* ignore */ }
    lastUserCache.set(session.id, { length: currentLength, text })
    if (lastUserCache.size > 50) lastUserCache = new Map([...lastUserCache].slice(-25))
    return text
  }

  function contextSection(context) {
    try {
      if (!config.autoInject) return ''
      const agent = context?.agent
      const session = agent?.session
      if (!session) return ''
      const sessionId = String(session.id || '')
      const cwd = typeof session.header?.cwd === 'string' ? session.header.cwd : ''
      let title = ''
      try { title = ctx.get?.('sessionTitle')?.get?.(session)?.title || '' } catch { /* ignore */ }
      const pending = pendingInput.get(sessionId)
      const pendingFresh = pending && Date.now() - pending.at < 20000 ? pending.text : ''
      const userText = pendingFresh || lastUserText(session)
      const cacheKey = `${sessionId}:${userText.length}:${title}:${userText.slice(0, 80)}`
      const cached = injectionCache.get(sessionId)
      if (cached && cached.key === cacheKey) return cached.text
      const injection = buildInjection(data.memories, config.projects, {
        enabled: true,
        sessionId,
        cwd,
        title,
        lastUserText: userText,
        maxChars: config.maxInjectChars,
      })
      injectionCache.set(sessionId, { key: cacheKey, text: injection.text })
      if (injection.ids.length) {
        data.injections.push({ id: makeId('inj'), at: Date.now(), sessionId, memoryIds: injection.ids, chars: injection.chars })
        if (data.injections.length > config.maxInjections) data.injections = data.injections.slice(-config.maxInjections)
        scheduleSave()
      }
      return injection.text
    } catch (error) {
      ctx.logger?.warn?.('memory-core: context injection failed', error)
      return ''
    }
  }

  function bindSystemPrompt() {
    const systemPrompt = ctx.get?.('systemPrompt')
    if (!systemPrompt || typeof systemPrompt.section !== 'function') return
    ctx.effect(() => {
      systemPromptDisposer = systemPrompt.section({
        name: 'memory-core:reference',
        order: 9000,
        text: (context) => contextSection(context),
      })
      return () => {
        if (typeof systemPromptDisposer === 'function') systemPromptDisposer()
        systemPromptDisposer = null
      }
    }, 'memory-core: prompt section')
  }

  // --------------------------------------------------------------------
  // API helpers
  // --------------------------------------------------------------------
  function memoryList(query = {}) {
    const projectId = query.project || ''
    const memories = searchMemories(data.memories, query.q || '', {
      projectId,
      sessionId: query.session || '',
      scope: query.scope || '',
      type: query.type || '',
      statuses: query.status ? [query.status] : ['active'],
      includeAll: query.all === '1',
      limit: Math.min(100, Number(query.limit) || 30),
    })
    return memories
  }

  function findMemory(id) {
    return data.memories.find((memory) => memory.id === id)
  }

  function skillsPayload() {
    return {
      candidates: data.skillCandidates.slice().sort((left, right) => right.updatedAt - left.updatedAt),
      versions: data.skillVersions,
      usage: data.skillUsage,
    }
  }

  async function createCandidateFromMemory(memory) {
    if (!memory || memory.type !== 'experience') throw Object.assign(new Error('only experience memories can seed a skill'), { statusCode: 400 })
    const project = config.projects.find((item) => item.id === memory.projectId)
    const candidate = generateSkillFromExperience(memory, project?.name || '')
    if (!candidate) throw Object.assign(new Error('failed to generate skill candidate'), { statusCode: 400 })
    if (data.skillCandidates.some((item) => item.name === candidate.name && item.status !== 'rejected')) {
      throw Object.assign(new Error('a candidate with this skill name already exists'), { statusCode: 409 })
    }
    data.skillCandidates.push(candidate)
    logEvolution({ kind: 'skill-candidate', skillId: candidate.id, name: candidate.name, memoryId: memory.id })
    scheduleSave()
    return candidate
  }

  async function testCandidate(candidate) {
    const validation = validateSkillCandidate(candidate)
    const result = {
      status: validation.ok ? 'passed' : 'failed',
      at: Date.now(),
      issues: validation.issues,
      checks: [
        { name: '标准 SKILL.md 结构', ok: validation.ok, detail: validation.issues.join('；') || 'ok' },
        { name: 'kebab-case 名称', ok: /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(candidate.name) },
        { name: '无凭据/密钥', ok: !isSensitiveText(candidate.content) },
      ],
    }
    candidate.test = result
    candidate.updatedAt = Date.now()
    logEvolution({ kind: 'skill-test', skillId: candidate.id, name: candidate.name, result: result.status, issues: result.issues })
    scheduleSave()
    return result
  }

  async function approveCandidate(candidate, overwrite = false) {
    if (!candidate.test || candidate.test.status !== 'passed') {
      throw Object.assign(new Error('candidate must pass an explicit test before approval'), { statusCode: 400 })
    }
    const test = candidate.test
    await fs.mkdir(join(SKILLS_DIR, candidate.name), { recursive: true })
    const target = fileForSkill(candidate.name)
    let previous = null
    if (existsSync(target)) {
      previous = await fs.readFile(target, 'utf8')
      const managed = Boolean(data.skillVersions[candidate.name]?.length)
      if (!managed && !overwrite) throw Object.assign(new Error('a skill with this name already exists and is not managed by Memory Core; explicit overwrite required'), { statusCode: 409 })
      await fs.mkdir(join(SKILL_VERSIONS_DIR, candidate.name), { recursive: true })
      await fs.writeFile(join(SKILL_VERSIONS_DIR, candidate.name, `${Date.now()}.skill.md`), previous, 'utf8')
    }
    const content = renderSkillFile(candidate)
    const temp = `${target}.tmp`
    await fs.writeFile(temp, content, 'utf8')
    await fs.rename(temp, target)
    const version = candidate.version || '0.1.0'
    data.skillVersions[candidate.name] = data.skillVersions[candidate.name] || []
    data.skillVersions[candidate.name].push({ version, file: target, content, at: Date.now(), candidateId: candidate.id, note: 'approved' })
    if (data.skillVersions[candidate.name].length > 10) data.skillVersions[candidate.name] = data.skillVersions[candidate.name].slice(-10)
    candidate.status = 'approved'
    candidate.updatedAt = Date.now()
    candidate.test = test
    logEvolution({ kind: 'skill-approved', skillId: candidate.id, name: candidate.name, version, path: target, overwritten: Boolean(previous) })
    scheduleSave()
    return { name: candidate.name, path: target, version, overwritten: Boolean(previous) }
  }

  async function rollbackSkill(name, versionIndex) {
    const versions = data.skillVersions[name]
    if (!Array.isArray(versions) || versions.length < 2) throw Object.assign(new Error('no previous managed version to roll back to'), { statusCode: 400 })
    const targetIndex = Number.isInteger(versionIndex) && versionIndex >= 0 && versionIndex < versions.length ? versionIndex : versions.length - 2
    const entry = versions[targetIndex]
    await fs.mkdir(join(SKILLS_DIR, name), { recursive: true })
    await fs.writeFile(fileForSkill(name), entry.content, 'utf8')
    data.skillVersions[name] = versions.slice(0, targetIndex + 1)
    logEvolution({ kind: 'skill-rollback', name, version: entry.version, at: Date.now() })
    scheduleSave()
    return { name, version: entry.version }
  }

  async function toggleSkill(name, disabled) {
    const target = fileForSkill(name)
    const text = await fs.readFile(target, 'utf8')
    const updated = text.match(/^disable-model-invocation:/m)
      ? text.replace(/^disable-model-invocation:.*$/m, `disable-model-invocation: ${disabled ? 'true' : 'false'}`)
      : text.replace(/^---\r?\n/, `---\n${disabled ? 'disable-model-invocation: true\n' : ''}`)
    await fs.writeFile(target, updated, 'utf8')
    logEvolution({ kind: 'skill-toggle', name, disabled })
    return { name, disabled }
  }

  async function summarizeLiveSession(sessionId) {
    const sessions = ctx.get?.('sessions')
    const session = sessions?.get?.(sessionId)
    if (!session) throw Object.assign(new Error('session not live; summary is available only for the current live session'), { statusCode: 404 })
    const events = session.snapshotEvents ? session.snapshotEvents() : []
    const userTexts = []
    for (const event of events) {
      if (event.type !== 'user/message' || event.data?.source?.kind !== 'user') continue
      const text = (event.data.content || []).filter((block) => block.type === 'text').map((block) => block.text).join('\n')
      if (text) userTexts.push(text)
    }
    const summary = summarizeUserMessages(userTexts, { sessionId })
    if (!summary.summary) throw Object.assign(new Error('session has no user messages to summarize'), { statusCode: 400 })
    const record = {
      id: makeId('sum'),
      sessionId,
      at: Date.now(),
      summary: summary.summary,
      constraints: summary.constraints,
      goals: summary.goals,
      decisions: summary.decisions,
      messageCount: summary.messageCount,
      chars: summary.summary.length,
      estimatedTokens: Math.ceil(summary.summary.length / 4),
      source: 'local-extractive',
      verified: false,
    }
    data.summaries.push(record)
    if (data.summaries.length > config.maxSummaries) data.summaries = data.summaries.slice(-config.maxSummaries)
    logEvolution({ kind: 'summary', sessionId, summaryId: record.id, chars: record.chars })
    scheduleSave()
    return record
  }

  // --------------------------------------------------------------------
  // API routes
  // --------------------------------------------------------------------
  const guard = (handler) => async (req, res) => {
    if (!isLoopback(req)) return sendJson(res, 403, { ok: false, error: 'loopback only' })
    await stateFileLoad
    try { await handler(req, res) } catch (error) {
      sendJson(res, error.statusCode || 500, { ok: false, error: clean(error.message, 240) })
    }
  }

  async function routeState(req, res) {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const skills = await readSkillCatalog()
    const projects = config.projects.map((project) => ({
      ...project,
      memories: data.memories.filter((memory) => memory.status !== 'deleted' && memory.scope === 'project' && memory.projectId === project.id).length,
      active: data.memories.filter((memory) => memory.status === 'active' && memory.projectId === project.id).length,
      recent: data.memories.filter((memory) => memory.status !== 'deleted' && memory.projectId === project.id).slice(-3).reverse().map((memory) => ({ id: memory.id, title: memory.title, status: memory.status })),
    }))
    sendJson(res, 200, {
      ok: true,
      version: VERSION,
      config,
      stats: memoryStats(data.memories, data.skillCandidates, data.injections),
      projects,
      recentMemories: data.memories.filter((memory) => memory.status !== 'deleted').slice(-12).reverse(),
      experiences: data.memories.filter((memory) => memory.status === 'active' && memory.type === 'experience').slice(-20),
      candidates: data.skillCandidates.slice().sort((left, right) => right.updatedAt - left.updatedAt),
      skills,
      skillUsage: data.skillUsage,
      skillVersions: data.skillVersions,
      evolution: data.evolution.slice(-80).reverse(),
      injections: data.injections.slice(-30).reverse(),
      summaries: data.summaries.slice(-20).reverse(),
      recoveryNote,
      backups: (await listBackupFiles()).map((file) => file.split(/[\\/]/).pop()),
      lastSessionId: data.injections.slice(-1)[0]?.sessionId || data.memories.slice().reverse().find((memory) => memory.sessionId)?.sessionId || '',
      promptInjectionAvailable: Boolean(systemPromptDisposer) || Boolean(ctx.get?.('systemPrompt')),
      storage: { stateDir: STATE_DIR, skillsDir: SKILLS_DIR },
    })
  }

  async function routeMemories(req, res) {
    if (req.method === 'GET') {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const query = Object.fromEntries(url.searchParams.entries())
      return sendJson(res, 200, { ok: true, memories: memoryList(query) })
    }
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readBody(req)
    const action = clean(body.action, 30) || 'create'
    if (action === 'create') {
      const memory = normalizeMemory({
        ...body.memory,
        status: body.approved === true ? 'active' : 'candidate',
        verified: body.approved === true ? Boolean(body.memory?.verified) : false,
      })
      const duplicate = data.memories.find((item) => item.status !== 'deleted' && item.content === memory.content)
      if (duplicate) return sendJson(res, 409, { ok: false, error: 'duplicate memory content', memory: duplicate })
      data.memories.push(memory)
      logEvolution({ kind: 'memory-created', memoryId: memory.id, scope: memory.scope, type: memory.type, status: memory.status })
      scheduleSave()
      return sendJson(res, 200, { ok: true, memory })
    }
    if (action === 'import') {
      if (body.confirm !== true || !Array.isArray(body.memories)) return sendJson(res, 400, { ok: false, error: 'confirm and memories array required' })
      let imported = 0
      for (const raw of body.memories.slice(0, 500)) {
        try {
          const memory = normalizeMemory({
            ...raw,
            status: 'candidate',
            verified: false,
          })
          if (data.memories.some((item) => item.status !== 'deleted' && item.content === memory.content)) continue
          data.memories.push(memory)
          imported += 1
        } catch { /* skip malformed imported memory */ }
      }
      logEvolution({ kind: 'memory-import', count: imported })
      scheduleSave()
      return sendJson(res, 200, { ok: true, imported })
    }
    const id = clean(body.id, 100)
    const memory = findMemory(id)
    if (!memory) return sendJson(res, 404, { ok: false, error: 'memory not found' })
    if (action === 'update') {
      const updated = normalizeMemory(body.memory || {}, memory)
      updated.id = memory.id
      updated.createdAt = memory.createdAt
      if (updated.content !== memory.content || updated.title !== memory.title) {
        // Never silently overwrite a remembered fact: archive the old version
        // and create a new candidate that explicitly supersedes it.
        memory.status = 'archived'
        memory.updatedAt = Date.now()
        const replacement = normalizeMemory({
          ...updated,
          id: makeId('mem'),
          createdAt: Date.now(),
          status: body.approved === true ? 'active' : 'candidate',
          verified: body.approved === true ? Boolean(body.memory?.verified) : false,
          supersedes: [...new Set([...(memory.supersedes || []), memory.id])],
          source: { ...updated.source, kind: updated.source?.kind || 'manual-edit' },
        })
        data.memories.push(replacement)
        memory.supersededBy = replacement.id
        logEvolution({ kind: 'memory-superseded', memoryId: memory.id, replacementId: replacement.id })
        scheduleSave()
        return sendJson(res, 200, { ok: true, memory: replacement, superseded: memory.id })
      }
      Object.assign(memory, updated)
      if (body.approved === true) { memory.status = 'active'; memory.verified = true }
      logEvolution({ kind: 'memory-updated', memoryId: memory.id })
      scheduleSave()
      return sendJson(res, 200, { ok: true, memory })
    }
    if (action === 'approve' || action === 'verify') {
      memory.status = 'active'
      memory.verified = true
      memory.updatedAt = Date.now()
      logEvolution({ kind: 'memory-approved', memoryId: memory.id })
      scheduleSave()
      return sendJson(res, 200, { ok: true, memory })
    }
    if (action === 'archive') {
      memory.status = 'archived'
      memory.updatedAt = Date.now()
      logEvolution({ kind: 'memory-archived', memoryId: memory.id })
      scheduleSave()
      return sendJson(res, 200, { ok: true, memory })
    }
    if (action === 'pin' || action === 'unpin') {
      memory.pinned = action === 'pin'
      memory.updatedAt = Date.now()
      scheduleSave()
      return sendJson(res, 200, { ok: true, memory })
    }
    if (action === 'delete') {
      if (body.confirm !== true) return sendJson(res, 400, { ok: false, error: 'confirmation required' })
      // Hard delete the content locally; only the memory id remains in the audit log.
      data.memories = data.memories.filter((item) => item.id !== memory.id)
      data.injections = data.injections.filter((entry) => !(entry.memoryIds || []).includes(memory.id))
      await purgeMemoryFromBackups(memory.id)
      logEvolution({ kind: 'memory-deleted', memoryId: memory.id })
      scheduleSave()
      return sendJson(res, 200, { ok: true, deleted: true })
    }
    return sendJson(res, 400, { ok: false, error: 'unknown memory action' })
  }

  async function routeExtract(req, res) {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readBody(req)
    const sessions = ctx.get?.('sessions')
    const session = sessions?.get?.(clean(body.sessionId, 200))
    if (!session) return sendJson(res, 404, { ok: false, error: 'session not live' })
    const events = session.snapshotEvents ? session.snapshotEvents() : []
    const userTexts = events.filter((event) => event.type === 'user/message' && event.data?.source?.kind === 'user')
      .map((event) => (event.data.content || []).filter((block) => block.type === 'text').map((block) => block.text).join('\n'))
      .filter(Boolean)
    let created = 0
    let cwd = typeof session.header?.cwd === 'string' ? session.header.cwd : ''
    let title = ''
    try { title = ctx.get?.('sessionTitle')?.get?.(session)?.title || '' } catch { /* ignore */ }
    const project = resolveProject(config.projects, { cwd, title, query: userTexts.join(' ') })
    for (const text of userTexts) {
      const candidate = extractCandidate(text, { sessionId: session.id, cwd, title, projects: config.projects, preferProject: Boolean(project.projectId), privacy: config.privacy })
      if (!candidate || candidate.rejected) continue
      if (data.memories.some((memory) => memory.status !== 'deleted' && memory.content === candidate.content)) continue
      data.memories.push(candidate)
      created += 1
    }
    if (created) { logEvolution({ kind: 'memory-extracted', sessionId: session.id, count: created }); scheduleSave() }
    sendJson(res, 200, { ok: true, created })
  }

  async function routeContextPreview(req, res) {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const sessionId = url.searchParams.get('sessionId') || ''
    const sessions = ctx.get?.('sessions')
    const session = sessionId ? sessions?.get?.(sessionId) : undefined
    let title = ''
    let cwd = ''
    let last = ''
    if (session) {
      title = ctx.get?.('sessionTitle')?.get?.(session)?.title || ''
      cwd = typeof session.header?.cwd === 'string' ? session.header.cwd : ''
      last = lastUserText(session)
    }
    const injection = buildInjection(data.memories, config.projects, { enabled: true, sessionId, cwd, title, lastUserText: last, maxChars: config.maxInjectChars })
    sendJson(res, 200, { ok: true, injection, project: resolveProject(config.projects, { cwd, title, query: last }) })
  }

  async function routeSummary(req, res) {
    if (req.method === 'GET') {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const sessionId = url.searchParams.get('sessionId') || ''
      const session = sessionId ? ctx.get?.('sessions')?.get?.(sessionId) : undefined
      let rawChars = 0
      if (session) {
        const events = session.snapshotEvents ? session.snapshotEvents() : []
        rawChars = events.filter((event) => event.type === 'user/message' && event.data?.source?.kind === 'user')
          .reduce((sum, event) => sum + (event.data.content || []).filter((block) => block.type === 'text').reduce((inner, block) => inner + block.text.length, 0), 0)
      }
      const existing = data.summaries.filter((item) => item.sessionId === sessionId).slice(-1)[0] || null
      return sendJson(res, 200, { ok: true, summary: existing, comparison: existing ? { rawChars, summaryChars: existing.chars, ratio: rawChars ? existing.chars / rawChars : null, estimatedTokensSaved: Math.max(0, Math.ceil((rawChars - existing.chars) / 4)), note: '仅字符/Token 估算；未做任务质量对照测试' } : null })
    }
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readBody(req)
    const record = await summarizeLiveSession(clean(body.sessionId, 200))
    const rawChars = record.messageCount ? undefined : undefined
    sendJson(res, 200, { ok: true, summary: record, comparison: { rawChars: null, summaryChars: record.chars, note: '本地抽取式摘要；未修改 DSH 历史；未做任务质量对照' } })
  }

  async function routeSkills(req, res) {
    if (req.method === 'GET') {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.searchParams.get('format') === 'json') {
        return sendJson(res, 200, { ok: true, catalog: await readSkillCatalog(), ...skillsPayload() })
      }
      return sendJson(res, 200, { ok: true, catalog: await readSkillCatalog(), ...skillsPayload() })
    }
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readBody(req)
    const action = clean(body.action, 30)
    if (action === 'candidate') {
      const memory = findMemory(clean(body.memoryId, 100))
      const candidate = await createCandidateFromMemory(memory)
      return sendJson(res, 200, { ok: true, candidate })
    }
    const candidate = data.skillCandidates.find((item) => item.id === clean(body.id, 100))
    if (!candidate) return sendJson(res, 404, { ok: false, error: 'skill candidate not found' })
    if (action === 'test') return sendJson(res, 200, { ok: true, test: await testCandidate(candidate) })
    if (action === 'approve') {
      if (body.confirm !== true) return sendJson(res, 400, { ok: false, error: 'confirmation required' })
      const result = await approveCandidate(candidate, body.overwrite === true)
      return sendJson(res, 200, { ok: true, result })
    }
    if (action === 'reject') {
      candidate.status = 'rejected'
      candidate.updatedAt = Date.now()
      logEvolution({ kind: 'skill-rejected', skillId: candidate.id, name: candidate.name })
      scheduleSave()
      return sendJson(res, 200, { ok: true, candidate })
    }
    return sendJson(res, 400, { ok: false, error: 'unknown skill action' })
  }

  async function routeSkillOps(req, res) {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readBody(req)
    const action = clean(body.action, 30)
    if (action === 'rollback') {
      const result = await rollbackSkill(clean(body.name, 80), body.versionIndex)
      return sendJson(res, 200, { ok: true, result })
    }
    if (action === 'toggle') {
      const result = await toggleSkill(clean(body.name, 80), Boolean(body.disabled))
      scheduleSave()
      return sendJson(res, 200, { ok: true, result })
    }
    if (action === 'import') {
      if (!Array.isArray(body.candidates)) return sendJson(res, 400, { ok: false, error: 'candidates array required' })
      const imported = []
      for (const raw of body.candidates.slice(0, 50)) {
        if (!raw || !raw.name || !raw.content) continue
        if (data.skillCandidates.some((item) => item.name === raw.name && item.status !== 'rejected')) continue
        const candidate = {
          id: makeId('skill'), name: clean(raw.name, 80), description: clean(raw.description, 160), whenToUse: clean(raw.whenToUse, 240),
          content: String(raw.content).slice(0, 20000), version: '0.1.0', status: 'pending', origin: { kind: 'import' },
          test: { status: 'not-tested', at: null, issues: [] }, usageCount: 0, createdAt: Date.now(), updatedAt: Date.now(), history: [],
        }
        data.skillCandidates.push(candidate)
        imported.push(candidate)
      }
      logEvolution({ kind: 'skill-import', count: imported.length })
      scheduleSave()
      return sendJson(res, 200, { ok: true, imported })
    }
    return sendJson(res, 400, { ok: false, error: 'unknown skill operation' })
  }

  async function routeSkillVersions(req, res) {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const name = clean(url.searchParams.get('name'), 80)
    const versions = (data.skillVersions[name] || []).map((entry, index) => ({
      index,
      version: entry.version,
      at: entry.at,
      chars: String(entry.content || '').length,
      lines: String(entry.content || '').split(/\r?\n/).length,
      candidateId: entry.candidateId || '',
      current: index === (data.skillVersions[name] || []).length - 1,
    }))
    sendJson(res, 200, { ok: true, name, versions })
  }

  async function routeConfig(req, res) {
    if (req.method === 'GET') return sendJson(res, 200, { ok: true, config })
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readBody(req)
    config = normalizeConfig(body.config || body)
    await writeJsonAtomic(CONFIG_FILE, config)
    sendJson(res, 200, { ok: true, config })
  }

  async function routeExport(req, res) {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const format = url.searchParams.get('format') || 'json'
    if (format === 'skills') {
      const catalog = await readSkillCatalog()
      return sendJson(res, 200, { ok: true, exportedAt: Date.now(), catalog, ...skillsPayload() })
    }
    sendJson(res, 200, { ok: true, exportedAt: Date.now(), config, data })
  }

  async function routeBackup(req, res) {
    if (req.method === 'GET') {
      const files = await listBackupFiles()
      return sendJson(res, 200, { ok: true, backups: files.map((file) => file.split(/[\\/]/).pop()) })
    }
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readBody(req)
    if (body?.action === 'restore') {
      if (body.confirm !== true) return sendJson(res, 400, { ok: false, error: 'confirmation required' })
      const safe = clean(body.name, 120).replace(/[^A-Za-z0-9._-]/g, '')
      const file = join(BACKUP_DIR, safe)
      const restored = await readJson(file, null)
      if (!restored || !Array.isArray(restored.memories)) return sendJson(res, 400, { ok: false, error: 'invalid backup' })
      data = normalizeData(restored)
      await saveData()
      logEvolution({ kind: 'data-restored', backup: safe })
      return sendJson(res, 200, { ok: true, restored: safe })
    }
    const name = await backupData('manual')
    sendJson(res, 200, { ok: true, backup: name })
  }

  async function routeClear(req, res) {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readBody(req)
    if (body?.confirm !== true) return sendJson(res, 400, { ok: false, error: 'confirmation required' })
    await backupData('before-clear')
    data = emptyData()
    data.seeded = true
    await saveData()
    sendJson(res, 200, { ok: true, cleared: true })
  }

  async function routeHealth(req, res) {
    sendJson(res, 200, {
      ok: true, version: VERSION, loaded,
      memories: data.memories.length, skills: data.skillCandidates.length,
      promptInjectionAvailable: Boolean(ctx.get?.('systemPrompt')),
      systemPromptDisposer: Boolean(systemPromptDisposer),
      recoveryNote,
    })
  }

  ctx.effect(() => {
    const disposers = [
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/state`, handler: guard(routeState) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/memories`, handler: guard(routeMemories) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/extract`, handler: guard(routeExtract) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/context/preview`, handler: guard(routeContextPreview) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/summary`, handler: guard(routeSummary) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/skills`, handler: guard(routeSkills) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/skills/ops`, handler: guard(routeSkillOps) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/skills/versions`, handler: guard(routeSkillVersions) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/config`, handler: guard(routeConfig) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/export`, handler: guard(routeExport) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/backup`, handler: guard(routeBackup) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/clear`, handler: guard(routeClear) }),
      ctx.webServer.register({ kind: 'exact', path: `${API_BASE}/health`, handler: guard(routeHealth) }),
    ]
    return () => { for (const dispose of disposers) dispose() }
  }, 'memory-core: routes')

  void stateFileLoad.then(() => {
    bindListeners()
    bindSystemPrompt()
    ctx.logger?.info?.(`memory-core: loaded ${data.memories.length} memories, ${data.skillCandidates.length} skill candidates`)
  })
}

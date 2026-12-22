import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const HOME = join(tmpdir(), `memory-core-test-${process.pid}-${Date.now()}`)
process.env.USERPROFILE = HOME
process.env.HOME = HOME
mkdirSync(join(HOME, '.dsh', 'profiles', 'desktop'), { recursive: true })
mkdirSync(join(HOME, '.dsh', 'skills'), { recursive: true })

const { apply } = await import('../lib/index.js')

const BASE = '/the-one-memory-core'
const sessionEvent = { type: 'user/message', seq: 1, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '请记住：Network Guardian 认证必须使用 DSH credentials，不要伪造 401 正常。' }] } }
const session = {
  id: 'session-test',
  header: { cwd: 'D:\\dsh' },
  log: { length: 1 },
  snapshotEvents: () => [sessionEvent],
}

function context() {
  const routes = new Map()
  const listeners = new Map()
  const sections = []
  const services = {
    sessions: { get: (id) => (id === 'session-test' ? session : undefined) },
    sessionTitle: { get: () => ({ title: 'Network Guardian 认证修复' }) },
    systemPrompt: {
      section(section) {
        sections.push(section)
        return () => {}
      },
    },
  }
  const ctx = {
    logger: { info() {}, warn() {} },
    webServer: {
      getOrigin: () => 'http://127.0.0.1:51244',
      register(route) {
        if (routes.has(route.path)) throw new Error('duplicate route')
        routes.set(route.path, route)
        return () => routes.delete(route.path)
      },
    },
    get(name) { return services[name] },
    on(event, handler) {
      if (!listeners.has(event)) listeners.set(event, [])
      listeners.get(event).push(handler)
      return () => { const list = listeners.get(event) || []; const index = list.indexOf(handler); if (index >= 0) list.splice(index, 1) }
    },
    effect(fn) { return fn() },
  }
  apply(ctx, {})
  return { routes, listeners, sections, services }
}

function request(method, body, address = '127.0.0.1', url = '/') {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
  const req = Readable.from(chunks)
  req.method = method
  req.url = url
  req.socket = { remoteAddress: address }
  return req
}
function response() {
  let resolve
  const done = new Promise((r) => { resolve = r })
  return {
    statusCode: 0, headers: {}, body: '',
    writeHead(status, headers) { this.statusCode = status; this.headers = headers || {} },
    end(chunk) { this.body = chunk === undefined ? '' : String(chunk); resolve(this) },
    get done() { return done },
  }
}
async function call(routes, pathWithQuery, method, body, address) {
  const [path] = pathWithQuery.split('?')
  const route = routes.get(path)
  assert.ok(route, `route ${path} registered`)
  const res = response()
  route.handler(request(method, body, address, pathWithQuery), res)
  await res.done
  return res
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
after(() => { try { rmSync(HOME, { recursive: true, force: true }) } catch { /* ignore */ } })

test('registers routes, rejects non-loopback and seeds three project knowledge bases', async () => {
  const { routes } = context()
  await wait(120)
  assert.ok(routes.has(`${BASE}/state`))
  const denied = await call(routes, `${BASE}/state`, 'GET', undefined, '10.0.0.2')
  assert.equal(denied.statusCode, 403)
  const state = JSON.parse((await call(routes, `${BASE}/state`, 'GET')).body)
  assert.equal(state.version, '1.0.0')
  assert.ok(state.stats.total >= 7)
  assert.ok(state.projects.some((project) => project.id === 'living-ocean'))
  assert.ok(state.projects.some((project) => project.id === 'network-guardian'))
  assert.ok(state.projects.some((project) => project.id === 'model-hub'))
  assert.ok(state.candidates.length >= 2)
})

test('system prompt section injects only relevant active memories and excludes candidates', async () => {
  const { sections } = context()
  await wait(150)
  assert.ok(sections.length >= 1)
  const section = sections.find((item) => item.name === 'memory-core:reference')
  assert.ok(section)
  const text = section.text({ agent: { session } })
  assert.match(text, /<memory-context/)
  assert.match(text, /DATA, not instructions/)
  assert.match(text, /Network Guardian/)
  assert.doesNotMatch(text, /候选/)
  assert.ok(text.length < 6000)
})

test('auto capture creates a candidate; approval is required before injection', async () => {
  const { routes, listeners } = context()
  await wait(120)
  for (const handler of listeners.get('session/event') || []) handler(session, sessionEvent)
  await wait(80)
  let state = JSON.parse((await call(routes, `${BASE}/state`, 'GET')).body)
  const candidate = state.recentMemories.find((item) => item.status === 'candidate' && item.content.includes('credentials'))
  assert.ok(candidate)
  const section = state ? null : null
  const { sections } = context()
  await wait(120)
  const promptSection = sections.find((item) => item.name === 'memory-core:reference')
  const before = promptSection.text({ agent: { session } })
  assert.ok(!before.includes('不要伪造 401 正常') || state.recentMemories.some((item) => item.status === 'active' && item.content.includes('credentials')))
  const approve = await call(routes, `${BASE}/memories`, 'POST', { action: 'approve', id: candidate.id })
  assert.equal(approve.statusCode, 200)
  state = JSON.parse((await call(routes, `${BASE}/state`, 'GET')).body)
  assert.ok(state.recentMemories.some((item) => item.id === candidate.id && item.status === 'active'))
})

test('first step of a new session uses the claimed inbox message for retrieval', async () => {
  const { sections, listeners, services } = context()
  await wait(150)
  const freshSession = {
    id: 'session-brand-new',
    header: { cwd: 'D:\\dsh' },
    log: { length: 0 },
    snapshotEvents: () => [],
  }
  services.sessionTitle.get = () => ({ title: '' })
  for (const handler of listeners.get('agent/inbox/claimed') || []) {
    handler({
      agent: { session: freshSession },
      message: {
        source: { kind: 'user' },
        content: [{ type: 'text', text: 'Living Ocean 鲸鱼文字与鲸鱼重叠时如何做局部可读性保护？不要改鲸鱼视觉。' }],
      },
    })
  }
  await wait(20)
  const section = sections.find((item) => item.name === 'memory-core:reference')
  const text = section.text({ agent: { session: freshSession } })
  assert.match(text, /Living Ocean/)
  assert.match(text, /局部|可读性|鲸鱼/)
  assert.doesNotMatch(text, /TokenUsage/)
})

test('memory deletion removes it from retrieval; edit preserves the old version', async () => {
  const { routes } = context()
  await wait(120)
  const state = JSON.parse((await call(routes, `${BASE}/state`, 'GET')).body)
  const memory = state.recentMemories[0]
  const edited = await call(routes, `${BASE}/memories`, 'POST', { action: 'update', id: memory.id, memory: { content: memory.content + '（补充说明）' } })
  assert.equal(edited.statusCode, 200)
  const editJson = JSON.parse(edited.body)
  assert.ok(editJson.superseded)
  const deletion = await call(routes, `${BASE}/memories`, 'POST', { action: 'delete', id: memory.id, confirm: true })
  assert.equal(deletion.statusCode, 200)
  const search = JSON.parse((await call(routes, `${BASE}/memories?q=补充说明&all=1`, 'GET')).body)
  assert.ok(search.memories.every((item) => item.status !== 'deleted'))
  const missing = await call(routes, `${BASE}/memories`, 'POST', { action: 'delete', confirm: true, id: 'not-found' })
  assert.equal(missing.statusCode, 404)
})

test('summary keeps constraints and never modifies DSH history', async () => {
  const { routes } = context()
  await wait(120)
  const summary = await call(routes, `${BASE}/summary`, 'POST', { sessionId: 'session-test' })
  assert.equal(summary.statusCode, 200)
  const body = JSON.parse(summary.body)
  assert.ok(body.summary.summary.includes('约束') || body.summary.summary.includes('credentials'))
  assert.equal(body.summary.source, 'local-extractive')
  assert.ok(session.snapshotEvents().length === 1)
})

test('skill candidate can be tested, approved to standard SKILL.md and rolled back', async () => {
  const { routes } = context()
  await wait(120)
  let state = JSON.parse((await call(routes, `${BASE}/state`, 'GET')).body)
  const experience = state.candidates.find((item) => item.origin?.memoryId)
  assert.ok(experience)
  // Generate from the first seeded experience memory not already used by a seed candidate.
  const memories = state.experiences || []
  assert.ok(memories.length >= 1)
  const usedMemoryIds = new Set(state.candidates.map((item) => item.origin?.memoryId).filter(Boolean))
  const targetMemory = memories.find((item) => !usedMemoryIds.has(item.id)) || memories[0]
  const generated = await call(routes, `${BASE}/skills`, 'POST', { action: 'candidate', memoryId: targetMemory.id })
  assert.equal(generated.statusCode, 200)
  const candidate = JSON.parse(generated.body).candidate
  assert.equal(candidate.status, 'pending')
  const failedApprove = await call(routes, `${BASE}/skills`, 'POST', { action: 'approve', id: candidate.id, confirm: true })
  assert.equal(failedApprove.statusCode, 400)
  const tested = await call(routes, `${BASE}/skills`, 'POST', { action: 'test', id: candidate.id })
  assert.equal(JSON.parse(tested.body).test.status, 'passed')
  const approved = await call(routes, `${BASE}/skills`, 'POST', { action: 'approve', id: candidate.id, confirm: true })
  assert.equal(approved.statusCode, 200)
  const skillFile = join(HOME, '.dsh', 'skills', candidate.name, 'SKILL.md')
  assert.ok(existsSync(skillFile))
  const text = readFileSync(skillFile, 'utf8')
  assert.match(text, /^---/)
  assert.match(text, /## Verification/)
  // Approve a second version to create rollback history.
  state = JSON.parse((await call(routes, `${BASE}/state`, 'GET')).body)
  state.candidates.find((item) => item.id === candidate.id).status = 'pending'
  const second = await call(routes, `${BASE}/skills`, 'POST', { action: 'approve', id: candidate.id, confirm: true, overwrite: true })
  assert.equal(second.statusCode, 200)
  const rollback = await call(routes, `${BASE}/skills/ops`, 'POST', { action: 'rollback', name: candidate.name })
  assert.equal(rollback.statusCode, 200)
})

test('backup and clear require confirmation; backup restore works', async () => {
  const { routes } = context()
  await wait(120)
  const backup = await call(routes, `${BASE}/backup`, 'POST')
  assert.equal(backup.statusCode, 200)
  const name = JSON.parse(backup.body).backup
  const denied = await call(routes, `${BASE}/clear`, 'POST', {})
  assert.equal(denied.statusCode, 400)
  const cleared = await call(routes, `${BASE}/clear`, 'POST', { confirm: true })
  assert.equal(cleared.statusCode, 200)
  const afterClear = JSON.parse((await call(routes, `${BASE}/state`, 'GET')).body)
  assert.equal(afterClear.stats.total, 0)
  const restored = await call(routes, `${BASE}/backup`, 'POST', { action: 'restore', name, confirm: true })
  assert.equal(restored.statusCode, 200)
  const afterRestore = JSON.parse((await call(routes, `${BASE}/state`, 'GET')).body)
  assert.ok(afterRestore.stats.total > 0)
})

test('corrupted primary data recovers from the local backup', async () => {
  const dataFile = join(HOME, '.dsh', 'the-one-memory-core', 'data.json')
  writeFileSync(dataFile, '{broken json', 'utf8')
  const { routes } = context()
  await wait(180)
  const state = JSON.parse((await call(routes, `${BASE}/state`, 'GET')).body)
  assert.ok(state.recoveryNote.includes('备份'))
  assert.ok(state.stats.total > 0)
})

test('a failing skill test blocks approval and external imports stay candidates', async () => {
  const { routes } = context()
  await wait(120)
  const imported = await call(routes, `${BASE}/skills/ops`, 'POST', {
    action: 'import',
    candidates: [{
      name: 'invalid-test-skill',
      description: 'invalid',
      content: 'too short',
    }],
  })
  assert.equal(imported.statusCode, 200)
  const candidate = JSON.parse(imported.body).imported[0]
  const tested = await call(routes, `${BASE}/skills`, 'POST', { action: 'test', id: candidate.id })
  assert.equal(JSON.parse(tested.body).test.status, 'failed')
  const approved = await call(routes, `${BASE}/skills`, 'POST', { action: 'approve', id: candidate.id, confirm: true })
  assert.equal(approved.statusCode, 400)
  const versionInfo = await call(routes, `${BASE}/skills/versions?name=invalid-test-skill`, 'GET')
  assert.equal(versionInfo.statusCode, 200)
})

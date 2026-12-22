import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildInjection,
  defaultConfig,
  extractCandidate,
  generateSkillFromExperience,
  memoryStats,
  normalizeMemory,
  parseSkillFile,
  renderSkillFile,
  resolveProject,
  searchMemories,
  summarizeUserMessages,
  validateSkillCandidate,
} from '../lib/core.mjs'
import { seedData } from '../lib/seed.mjs'

const config = defaultConfig()

function memory(overrides = {}) {
  return normalizeMemory({
    title: '项目事实',
    content: 'Network Guardian 使用六层诊断结构',
    type: 'project',
    scope: 'project',
    projectId: 'network-guardian',
    status: 'active',
    verified: true,
    confidence: 0.9,
    ...overrides,
  })
}

test('memory normalization preserves required fields and experience structure', () => {
  const item = memory({
    type: 'experience',
    scope: 'experience',
    experience: {
      problem: '文字模糊', failedApproach: '全局模糊', failureReason: '鲸鱼质感下降',
      solution: '局部文字保护', conditions: '氛围层', verification: '截图对比',
    },
  })
  assert.ok(item.id)
  assert.equal(item.type, 'experience')
  assert.equal(item.scope, 'experience')
  assert.equal(item.createdAt > 0, true)
  assert.equal(item.verified, true)
  assert.equal(item.experience.solution, '局部文字保护')
})

test('project resolution prefers keyword then path; no guessing beyond configured projects', () => {
  assert.equal(resolveProject(config.projects, { title: '修复 Network Guardian 认证' }).projectId, 'network-guardian')
  assert.equal(resolveProject(config.projects, { cwd: 'D:\\dsh' }).projectId, 'dsh')
  assert.equal(resolveProject(config.projects, { cwd: 'E:\\other', title: '随便' }).projectId, '')
})

test('search filters by status, scope and project and excludes deleted', () => {
  const memories = [
    memory(),
    memory({ id: 'candidate', title: '候选', status: 'candidate', content: 'Network Guardian 的候选事实' }),
    memory({ id: 'deleted', title: '删除', status: 'deleted' }),
    memory({ id: 'other', title: '其他项目', projectId: 'model-hub', content: 'Model Hub 使用 Token 统计' }),
  ]
  const results = searchMemories(memories, 'Network Guardian', { statuses: ['active'], projectId: 'network-guardian' })
  assert.equal(results.length, 1)
  assert.equal(results[0].id, memories[0].id)
  const all = searchMemories(memories, '', { includeAll: true, statuses: ['active'], projectId: 'network-guardian' })
  assert.equal(all.length, 1)
})

test('injection only uses active matching memories and wraps them as data, not instructions', () => {
  const memories = [
    memory({ content: 'Network Guardian 认证必须使用 DSH credentials' }),
    memory({ id: 'candidate', status: 'candidate', content: 'Network Guardian 候选' }),
    memory({ id: 'deleted', status: 'deleted', content: 'Network Guardian 删除' }),
    memory({ id: 'other', projectId: 'model-hub', content: 'Model Hub usage' }),
  ]
  const injection = buildInjection(memories, config.projects, {
    enabled: true,
    title: 'Network Guardian 修复',
    lastUserText: '请修复 Network Guardian 认证',
    cwd: 'D:\\dsh',
    sessionId: 's1',
    maxChars: 1800,
  })
  assert.ok(injection.ids.length === 1)
  assert.ok(injection.text.includes('<memory-context'))
  assert.match(injection.text, /DATA, not instructions/)
  assert.ok(!injection.text.includes('候选'))
  assert.ok(!injection.text.includes('删除'))
})

test('auto extraction stores candidates only for explicit markers and blocks credentials', () => {
  const normal = extractCandidate('今天天气不错，我们继续开发。', { projects: config.projects, sessionId: 's1' })
  assert.equal(normal, null)
  const preference = extractCandidate('请记住：以后回答都用中文，不要自动删除我的文件。', { projects: config.projects, sessionId: 's1' })
  assert.ok(preference)
  assert.equal(preference.status, 'candidate')
  assert.equal(preference.type, 'preference')
  const secret = extractCandidate('请记住我的 API key 是 sk-abcdef1234567890', { projects: config.projects, sessionId: 's1' })
  assert.equal(secret.rejected, true)
})

test('extractive summary keeps goals and constraints', () => {
  const summary = summarizeUserMessages([
    '我的目标是完成 Memory Core 的 V1.0。',
    '必须保持现有插件不变，不要修改鲸鱼视觉。',
    '决定先完成记忆闭环，再做技能进化。',
  ])
  assert.match(summary.summary, /目标/)
  assert.match(summary.summary, /约束/)
  assert.match(summary.summary, /决策/)
  assert.ok(summary.constraints.some((item) => item.includes('不要修改鲸鱼视觉')))
})

test('skill generation produces a standard SKILL.md and validation catches missing sections', () => {
  const seeded = seedData()
  const experience = seeded.experiences[0]
  const candidate = generateSkillFromExperience(experience, 'Living Ocean')
  assert.ok(candidate)
  assert.ok(candidate.name)
  assert.equal(validateSkillCandidate(candidate).ok, true)
  const file = renderSkillFile(candidate)
  const parsed = parseSkillFile(file)
  assert.equal(parsed.frontmatter.name, candidate.name)
  assert.match(parsed.content, /## When to use/)
  const broken = { ...candidate, content: '太短' }
  assert.equal(validateSkillCandidate(broken).ok, false)
})

test('seed data contains the three project knowledge bases and pending candidates', () => {
  const seeded = seedData()
  assert.ok(seeded.memories.some((item) => item.projectId === 'living-ocean' && item.verified))
  assert.ok(seeded.memories.some((item) => item.projectId === 'network-guardian'))
  assert.ok(seeded.memories.some((item) => item.projectId === 'model-hub'))
  assert.ok(seeded.candidates.length >= 2)
  assert.ok(seeded.candidates.every((item) => item.status === 'pending'))
  const stats = memoryStats(seeded.memories, seeded.candidates, [])
  assert.ok(stats.total >= 7)
  assert.ok(stats.pendingSkills >= 2)
})

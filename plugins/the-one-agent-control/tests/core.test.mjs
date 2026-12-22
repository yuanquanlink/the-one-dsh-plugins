import test from 'node:test'
import assert from 'node:assert/strict'
import {
  canRunLevel,
  classifyIntent,
  defaultConfig,
  identityKey,
  maskUserId,
  normalizeTask,
  parseWriteCommand,
  resolveAllowedRoot,
  safeRelativePath,
  summarizeTask,
} from '../lib/core.mjs'

test('intent router recognizes read-only commands and task types', () => {
  assert.equal(classifyIntent('检查一下我的 DSH 网络状态').kind, 'network')
  assert.equal(classifyIntent('今天 AI 用了多少 Token？').kind, 'tokens')
  assert.equal(classifyIntent('之前鲸鱼遮挡文字是怎么解决的？').kind, 'memory')
  assert.equal(classifyIntent('列出正在运行的任务').kind, 'tasks')
  assert.equal(classifyIntent('查看当前运行任务').kind, 'tasks')
  assert.equal(classifyIntent('用 Claude Code 只读检查 D:\\dsh 代码质量，不修改文件').kind, 'claude-review')
  assert.equal(classifyIntent('查看当前项目').kind, 'project')
  assert.equal(classifyIntent('查看状态').kind, 'status')
  assert.equal(classifyIntent('总结今天的开发进度').kind, 'summary')
  assert.equal(classifyIntent('创建文件 note.md\nhello').kind, 'write-file')
  assert.equal(classifyIntent('删除 test.md').kind, 'high-risk')
  assert.equal(classifyIntent('讲个笑话').kind, 'unsupported')
})

test('write parser and path safety reject traversal and absolute paths', () => {
  assert.deepEqual(parseWriteCommand('创建文件 note.md\nhello').args, { filename: 'note.md', content: 'hello' })
  assert.equal(parseWriteCommand('创建文件 note.md 内容：hello').args.content, 'hello')
  assert.equal(safeRelativePath('note.md').ok, true)
  assert.equal(safeRelativePath('../secret.txt').ok, false)
  assert.equal(safeRelativePath('C:\\secret.txt').ok, false)
  assert.equal(safeRelativePath('/etc/passwd').ok, false)
  assert.equal(safeRelativePath('note.exe').ok, false)
  const root = resolveAllowedRoot(['D:\\dsh\\agent-control-workspace'], 'note.md')
  assert.match(root, /agent-control-workspace\\note\.md$/)
})

test('permissions require owner for write and emergency stop blocks all', () => {
  assert.equal(canRunLevel('owner', 1, false), true)
  assert.equal(canRunLevel('owner', 2, false), true)
  assert.equal(canRunLevel('member', 2, false), false)
  assert.equal(canRunLevel('owner', 1, true), false)
  assert.equal(canRunLevel('owner', 3, false), false)
})

test('task normalization persists required fields and masks user IDs', () => {
  const task = normalizeTask({
    id: 'task-1', source: 'qq', sourceMessageId: 'm1', title: '测试',
    status: 'completed', userId: '10001', taskType: 'network', requiredLevel: 1,
    result: 'ok', logs: [{ at: 1, level: 'info', text: 'x' }], reply: { transport: 'mock', messageType: 'private', userId: '10001' },
  })
  assert.equal(task.title, '测试')
  assert.equal(task.status, 'completed')
  assert.equal(task.reply.transport, 'mock')
  assert.equal(maskUserId('10001'), '10***01')
  assert.equal(identityKey('10001'), 'qq:10001')
  assert.equal(summarizeTask(task).userId, '10***01')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { createCloudBridge, CloudBridgeError } from '../lib/cloud-bridge.mjs'

const AUTH_HEADERS = { authorization: 'Bearer test-only-not-a-real-token' }

function cloudTask(overrides = {}) {
  return {
    id: 'task-cloud-1',
    sourceMessageId: 'qq-message-1',
    requestedWorkerId: 'worker-linux-1',
    workerId: '',
    agentId: 'codex',
    taskType: 'codex-review',
    projectPath: '/srv/project',
    status: 'pending',
    leaseVersion: 0,
    progress: 0,
    result: '',
    error: '',
    exitCode: null,
    artifacts: [],
    createdAt: 1700000000000,
    ...overrides,
  }
}

function mockHttp(handler) {
  const calls = []
  async function httpClient(request) {
    calls.push(request)
    return handler(request, calls.length)
  }
  return { calls, httpClient }
}

function build(http, options = {}) {
  return createCloudBridge({
    baseUrl: 'http://127.0.0.1:8788',
    httpClient: http.httpClient,
    authProvider: async () => AUTH_HEADERS,
    retry: { maxAttempts: 3, baseDelayMs: 0, maxDelayMs: 0 },
    sleep: async () => {},
    ...options,
  })
}

test('submits a strict target task and resolves completion', async () => {
  let polls = 0
  const http = mockHttp((request) => {
    if (request.method === 'POST' && request.url.endsWith('/admin/v1/tasks')) {
      return { status: 200, body: { ok: true, task: cloudTask() } }
    }
    if (request.method === 'GET' && request.url.includes('/admin/v1/tasks')) {
      polls += 1
      return { status: 200, body: { ok: true, tasks: [cloudTask({ status: 'completed', result: '## Report\nOK', exitCode: 0, finishedAt: 1700000001000 })] } }
    }
    throw new Error('unexpected request ' + request.method + ' ' + request.url)
  })
  const transitions = []
  const bridge = build(http, { onTransition: (event) => transitions.push(event) })

  const submitted = await bridge.submitTask({
    sourceMessageId: 'qq-message-1',
    requestedWorkerId: 'worker-linux-1',
    agentId: 'codex',
    taskType: 'codex-review',
    projectPath: '/srv/project',
    prompt: 'Read-only review. Do not modify files.',
  })
  assert.equal(submitted.duplicate, false)
  assert.equal(submitted.task.state, 'pending')
  assert.equal(http.calls[0].headers.authorization, AUTH_HEADERS.authorization)
  assert.equal(http.calls[0].body.sourceMessageId, 'qq-message-1')
  assert.equal(http.calls[0].body.requestedWorkerId, 'worker-linux-1')

  const completed = await bridge.refreshTask('task-cloud-1')
  assert.equal(completed.state, 'completed')
  assert.equal(completed.result, '## Report\nOK')
  assert.equal(completed.exitCode, 0)
  assert.equal(bridge.associationFor('qq-message-1').cloudTaskId, 'task-cloud-1')
  assert.equal(polls, 1)
  assert.ok(transitions.some((event) => event.state === 'completed'))
})

test('maps waiting-for-worker, in-progress and terminal states', async () => {
  const sequence = ['assigned', 'running', 'completed']
  let index = 0
  const http = mockHttp((request) => {
    if (request.method === 'POST') return { status: 200, body: { ok: true, task: cloudTask({ status: 'waiting-for-worker' }) } }
    const status = sequence[Math.min(index++, sequence.length - 1)]
    return { status: 200, body: { ok: true, tasks: [cloudTask({ status })] } }
  })
  const bridge = build(http)
  const submitted = await bridge.submitTask({
    sourceMessageId: 'qq-message-1', requestedWorkerId: 'worker-linux-1', agentId: 'codex', taskType: 'codex-review', projectPath: '/srv/project', prompt: 'review',
  })
  assert.equal(submitted.task.state, 'waiting')
  const assigned = await bridge.refreshTask('task-cloud-1')
  assert.equal(assigned.state, 'in_progress')
  const running = await bridge.refreshTask('task-cloud-1')
  assert.equal(running.state, 'in_progress')
  const completed = await bridge.refreshTask('task-cloud-1')
  assert.equal(completed.state, 'completed')
})

test('surfaces failed task details', async () => {
  const http = mockHttp((request) => {
    if (request.method === 'POST') return { status: 200, body: { ok: true, task: cloudTask() } }
    return { status: 200, body: { ok: true, tasks: [cloudTask({ status: 'failed', error: 'codex-usage-limit', result: 'quota exceeded', exitCode: 1 })] } }
  })
  const bridge = build(http)
  await bridge.submitTask({ sourceMessageId: 'qq-message-1', requestedWorkerId: 'worker-linux-1', agentId: 'codex', taskType: 'codex-review', projectPath: '/srv/project', prompt: 'review' })
  const failed = await bridge.refreshTask('task-cloud-1')
  assert.equal(failed.state, 'failed')
  assert.equal(failed.error, 'codex-usage-limit')
  assert.equal(failed.exitCode, 1)
})

test('cancels via the cloud action API and updates association', async () => {
  const transitions = []
  const http = mockHttp((request) => {
    if (request.method === 'POST' && request.url.endsWith('/admin/v1/tasks')) return { status: 200, body: { ok: true, task: cloudTask() } }
    if (request.method === 'POST' && request.url.endsWith('/admin/v1/tasks/action')) return { status: 200, body: { ok: true, task: cloudTask({ status: 'cancelled', finishedAt: 1700000002000 }) } }
    throw new Error('unexpected request')
  })
  const bridge = build(http, { onTransition: (event) => transitions.push(event) })
  await bridge.submitTask({ sourceMessageId: 'qq-message-1', requestedWorkerId: 'worker-linux-1', agentId: 'codex', taskType: 'codex-review', projectPath: '/srv/project', prompt: 'review' })
  const cancelled = await bridge.cancelTask('task-cloud-1')
  assert.equal(cancelled.state, 'cancelled')
  assert.deepEqual(http.calls.at(-1).body, { taskId: 'task-cloud-1', action: 'cancel' })
  assert.equal(bridge.associationFor('qq-message-1').state, 'cancelled')
  assert.ok(transitions.some((event) => event.state === 'cancelled'))
})

test('deduplicates the same sourceMessageId locally and on server replay', async () => {
  let posts = 0
  const http = mockHttp((request) => {
    if (request.method === 'POST') {
      posts += 1
      return { status: 200, body: { ok: true, task: cloudTask() } }
    }
    throw new Error('unexpected request')
  })
  const bridge = build(http)
  const input = { sourceMessageId: 'qq-message-1', requestedWorkerId: 'worker-linux-1', agentId: 'codex', taskType: 'codex-review', projectPath: '/srv/project', prompt: 'review' }
  const first = await bridge.submitTask(input)
  const second = await bridge.submitTask(input)
  assert.equal(posts, 1)
  assert.equal(first.duplicate, false)
  assert.equal(second.duplicate, true)
  assert.equal(second.task.cloudTaskId, first.task.cloudTaskId)

  const serverReplay = mockHttp((request) => {
    if (request.method === 'POST') return { status: 200, body: { ok: true, duplicate: true, task: cloudTask() } }
    throw new Error('unexpected request')
  })
  const bridge2 = build(serverReplay)
  const replay = await bridge2.submitTask(input)
  assert.equal(replay.duplicate, true)
  assert.equal(serverReplay.calls.length, 1)
})

test('coalesces concurrent submissions for one QQ message', async () => {
  let posts = 0
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const http = mockHttp(async (request) => {
    if (request.method === 'POST') {
      posts += 1
      await gate
      return { status: 200, body: { ok: true, task: cloudTask() } }
    }
    throw new Error('unexpected request')
  })
  const bridge = build(http)
  const input = { sourceMessageId: 'qq-message-1', requestedWorkerId: 'worker-linux-1', agentId: 'codex', taskType: 'codex-review', projectPath: '/srv/project', prompt: 'review' }
  const pending = Promise.all([bridge.submitTask(input), bridge.submitTask(input)])
  release()
  const [left, right] = await pending
  assert.equal(posts, 1)
  assert.equal(left.task.cloudTaskId, right.task.cloudTaskId)
})

test('retries transient reads but never retries a task create after an uncertain response', async () => {
  let attempts = 0
  const transient = mockHttp((request) => {
    attempts += 1
    if (attempts === 1) throw Object.assign(new Error('reset'), { code: 'ECONNRESET' })
    return { status: 200, body: { ok: true, tasks: [cloudTask()] } }
  })
  const bridge = build(transient)
  const [result] = await bridge.listTasks()
  assert.equal(result.cloudTaskId, 'task-cloud-1')
  assert.equal(attempts, 2)

  let authAttempts = 0
  const denied = mockHttp(() => {
    authAttempts += 1
    return { status: 401, body: { ok: false, error: 'admin authentication required' } }
  })
  const deniedBridge = build(denied)
  await assert.rejects(
    () => deniedBridge.submitTask({ sourceMessageId: 'qq-message-2', requestedWorkerId: 'worker-linux-1', agentId: 'codex', taskType: 'codex-review', projectPath: '/srv/project', prompt: 'review' }),
    (error) => error instanceof CloudBridgeError && error.code === 'AUTH_REJECTED' && error.retryable === false,
  )
  assert.equal(authAttempts, 1)

  let retryAttempts = 0
  const unavailable = mockHttp(() => {
    retryAttempts += 1
    return { status: 503, body: { ok: false, error: 'unavailable' } }
  })
  const unavailableBridge = build(unavailable)
  await assert.rejects(
    () => unavailableBridge.submitTask({ sourceMessageId: 'qq-message-3', requestedWorkerId: 'worker-linux-1', agentId: 'codex', taskType: 'codex-review', projectPath: '/srv/project', prompt: 'review' }),
    (error) => error instanceof CloudBridgeError && error.retryable === true,
  )
  assert.equal(retryAttempts, 1)
})

test('looks up by sourceMessageId and reports missing tasks', async () => {
  const http = mockHttp((request) => {
    if (request.method === 'POST') return { status: 200, body: { ok: true, task: cloudTask() } }
    return { status: 200, body: { ok: true, tasks: [cloudTask({ status: 'completed', result: 'done' })] } }
  })
  const bridge = build(http)
  await bridge.submitTask({ sourceMessageId: 'qq-message-1', requestedWorkerId: 'worker-linux-1', agentId: 'codex', taskType: 'codex-review', projectPath: '/srv/project', prompt: 'review' })
  const found = await bridge.refreshBySourceMessageId('qq-message-1')
  assert.equal(found.cloudTaskId, 'task-cloud-1')
  assert.equal(found.state, 'completed')

  const empty = mockHttp(() => ({ status: 200, body: { ok: true, tasks: [] } }))
  const emptyBridge = build(empty)
  await assert.rejects(() => emptyBridge.getTaskBySourceMessageId('missing'), (error) => error instanceof CloudBridgeError && error.code === 'TASK_NOT_FOUND')
})

test('does not log or put the injected credential in task payloads', async () => {
  const warnings = []
  let reads = 0
  const http = mockHttp((request) => {
    if (request.method === 'GET') {
      if (++reads === 1) throw new Error('temporary network failure')
      return { status: 200, body: { ok: true, tasks: [] } }
    }
    return { status: 200, body: { ok: true, task: cloudTask() } }
  })
  const bridge = build(http, { logger: { warn: (message) => warnings.push(message), debug() {} } })
  await bridge.listTasks()
  await bridge.submitTask({ sourceMessageId: 'qq-message-1', requestedWorkerId: 'worker-linux-1', agentId: 'codex', taskType: 'codex-review', projectPath: '/srv/project', prompt: 'review' })
  assert.ok(warnings.length >= 1)
  assert.ok(warnings.every((line) => !line.includes(AUTH_HEADERS.authorization)))
  assert.ok(http.calls.every((call) => !JSON.stringify(call.body ?? null).includes(AUTH_HEADERS.authorization)))
})

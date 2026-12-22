import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCloudBridge, SCOPED_BRIDGE_PATHS } from '../lib/cloud-bridge.mjs'
import { createFileAssociationStore, createMemoryAssociationStore, createQqCloudAdapter } from '../lib/qq-cloud-adapter.mjs'

const SMOKE = '/srv/agent-control-smoke-project'
const WORKER = 'worker-smoke-linux'
const OWNER = '10001'
const OTHER = '10002'
const AUTH = { authorization: 'Bearer test-only-not-real' }

function cloudTask(overrides = {}) {
  return {
    id: 'task-cloud-smoke-1',
    sourceMessageId: 'qq-smoke-1',
    requestedWorkerId: WORKER,
    workerId: '',
    agentId: 'codex',
    taskType: 'codex-review',
    projectPath: SMOKE,
    status: 'pending',
    leaseVersion: 1,
    progress: 0,
    result: '',
    error: '',
    exitCode: null,
    artifacts: [],
    createdAt: 1700000000000,
    ...overrides,
  }
}

function privateEvent(overrides = {}) {
  return {
    post_type: 'message',
    message_type: 'private',
    message_id: 'qq-smoke-1',
    user_id: OWNER,
    self_id: '99999',
    raw_message: '/cloud-review smoke-project read-only check',
    ...overrides,
  }
}

function harness({ handler, allowedUserIds = [OWNER], identityRole = 'owner', maxReplyChars = 800, maxPromptChars = 4000, store = createMemoryAssociationStore(), httpOptions = {}, ownerIds = [OWNER], sendReply: replyOverride = null, notificationRetryBaseMs = 500, now } = {}) {
  const calls = []
  let state = 'pending'
  let result = ''
  let failure = ''
  const httpClient = async (request) => {
    calls.push(request)
    return handler(request, {
      get state() { return state },
      set state(value) { state = value },
      get result() { return result },
      set result(value) { result = value },
      get failure() { return failure },
      set failure(value) { failure = value },
    }, calls.length)
  }
  const bridge = createCloudBridge({
    baseUrl: 'http://127.0.0.1:8788',
    httpClient,
    authProvider: async () => AUTH,
    retry: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0 },
    sleep: async () => {},
    ...httpOptions,
  })
  const replies = []
  const adapter = createQqCloudAdapter({
    bridge,
    store,
    smokeProject: SMOKE,
    targetWorkerId: WORKER,
    allowedUserIds,
    resolveIdentity: async ({ userId }) => ({ role: ownerIds.includes(userId) ? identityRole : 'member', enabled: true }),
    sendReply: replyOverride || (async (message) => { replies.push(message) }),
    maxReplyChars,
    maxPromptChars,
    notificationRetryBaseMs,
    now,
    commandPrefix: '/cloud-review',
  })
  return { adapter, bridge, store, replies, calls }
}

test('lost create response is recovered by exact message ID after stop and restart, without POST replay', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'qq-cloud-inflight-'))
  const file = join(directory, 'associations.json')
  const options = { paths: SCOPED_BRIDGE_PATHS, retry: { maxAttempts: 3 }, sleep: async () => {} }
  let sourceMessageId
  let visible = false
  let created = 0
  let cancelled = 0
  let time = 1000
  const handler = async ({ method, url, body }) => {
    const target = new URL(url)
    if (method === 'POST' && target.pathname === '/bridge/v1/tasks') {
      created++
      sourceMessageId = body.sourceMessageId
      throw Object.assign(new Error('synthetic lost response'), { code: 'BRIDGE_TIMEOUT' })
    }
    const task = cloudTask({ sourceMessageId, status: 'pending' })
    if (method === 'GET') {
      assert.equal(target.searchParams.get('sourceMessageId'), sourceMessageId)
      return { status: 200, body: { ok: true, tasks: visible ? [task] : [] } }
    }
    assert.equal(target.pathname, `/bridge/v1/tasks/${task.id}/cancel`)
    cancelled++
    return { status: 200, body: { ok: true, task: { ...task, status: 'cancelled' } } }
  }
  const event = privateEvent({ message_id: 'm'.repeat(120) })
  const first = harness({ handler, store: createFileAssociationStore(file), httpOptions: options })
  assert.equal((await first.adapter.handleOneBotEvent(event)).status, 'submission-unknown')
  assert.equal(created, 1)
  assert.match(sourceMessageId, /^qq:sha256:[a-f0-9]{64}$/)
  assert.deepEqual(await first.adapter.cancelAll(), [])
  const wrongEndpoint = harness({ handler, store: createFileAssociationStore(file), httpOptions: { ...options, baseUrl: 'http://127.0.0.1:8789' } })
  assert.match((await wrongEndpoint.adapter.pollOnce()).results[0].error, /original Bridge endpoint/)
  assert.equal(wrongEndpoint.calls.length, 0)
  const restarted = harness({ handler, store: createFileAssociationStore(file), httpOptions: options, now: () => time })
  assert.equal((await restarted.adapter.handleOneBotEvent(event)).status, 'duplicate')
  assert.equal((await restarted.adapter.pollOnce()).results[0].retryable, true)
  assert.equal(cancelled, 0)
  visible = true
  assert.equal((await restarted.adapter.pollOnce()).polled, 0)
  time += 1000
  assert.equal((await restarted.adapter.pollOnce()).results[0].state, 'cancelled')
  assert.equal(created, 1)
  assert.equal(cancelled, 1)
  assert.deepEqual(restarted.replies.map(({ kind }) => kind), ['cancelled'])
})

test('stop while authentication is in flight prevents the create request from starting', { timeout: 5000 }, async () => {
  let releaseAuth
  let observeAuth
  const auth = new Promise((resolve) => { releaseAuth = resolve })
  const observed = new Promise((resolve) => { observeAuth = resolve })
  const { adapter, calls } = harness({
    handler: respondTask(),
    httpOptions: { authProvider: async () => { observeAuth(); await auth; return AUTH } },
  })
  const submitting = adapter.handleOneBotEvent(privateEvent())
  await observed
  await adapter.cancelAll()
  releaseAuth()
  assert.equal((await submitting).reason, 'emergency-stop')
  assert.equal(calls.length, 0)
})

test('cancellation conflict reports the actual terminal result when the Worker finished first', async () => {
  const { adapter, replies } = harness({ handler({ method, url }) {
    if (method === 'POST' && url.endsWith('/bridge/v1/tasks')) return { status: 201, body: { task: cloudTask() } }
    if (method === 'POST') return { status: 409, body: { ok: false, error: 'task is completed' } }
    return { status: 200, body: { task: cloudTask({ status: 'completed', result: 'synthetic result' }) } }
  }, httpOptions: { paths: SCOPED_BRIDGE_PATHS } })
  assert.equal((await adapter.handleOneBotEvent(privateEvent())).status, 'accepted')
  assert.equal((await adapter.cancelAll())[0].state, 'completed')
  assert.deepEqual(replies.map(({ kind }) => kind), ['accepted', 'completed'])
})

function respondTask(overrides = {}) {
  return (request) => {
    if (request.method === 'POST' && request.url.endsWith('/admin/v1/tasks')) {
      return { status: 200, body: { ok: true, task: cloudTask(overrides) } }
    }
    throw new Error(`unexpected request ${request.method} ${request.url}`)
  }
}

test('accepts an allowlisted owner private message and maps it to the fixed smoke project', async () => {
  const { adapter, calls, replies } = harness({ handler: respondTask() })
  const result = await adapter.handleOneBotEvent(privateEvent({ raw_message: '/cloud-review check this project; do not read /etc' }))
  assert.equal(result.status, 'accepted')
  assert.equal(result.sourceMessageId, 'qq-smoke-1')
  assert.equal(result.cloudTaskId, 'task-cloud-smoke-1')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].method, 'POST')
  assert.equal(calls[0].body.sourceMessageId, 'qq:10001:qq-smoke-1')
  assert.equal(calls[0].body.requestedWorkerId, WORKER)
  assert.equal(calls[0].body.projectPath, SMOKE)
  assert.equal(calls[0].body.taskType, 'codex-review')
  assert.match(calls[0].body.prompt, /Do not modify/)
  assert.equal(replies.length, 1)
  assert.equal(replies[0].kind, 'accepted')
  assert.equal(replies[0].target.userId, OWNER)
  const association = await adapter.getAssociation('qq-smoke-1')
  assert.equal(association.cloudTaskId, 'task-cloud-smoke-1')
  assert.equal(association.projectPath, SMOKE)
})

test('rejects group messages even for an owner, without creating a task', async () => {
  const { adapter, calls, replies } = harness({ handler: respondTask() })
  const result = await adapter.handleOneBotEvent(privateEvent({ message_type: 'group', group_id: 'group-1' }))
  assert.equal(result.status, 'denied')
  assert.equal(result.reason, 'private-only')
  assert.equal(calls.length, 0)
  assert.equal(replies.length, 0)
})

test('rejects non-owner and non-allowlisted users', async () => {
  const member = harness({ handler: respondTask(), identityRole: 'member' })
  assert.equal((await member.adapter.handleOneBotEvent(privateEvent())).status, 'denied')
  assert.equal(member.calls.length, 0)

  const notAllowed = harness({ handler: respondTask(), allowedUserIds: [OTHER] })
  assert.equal((await notAllowed.adapter.handleOneBotEvent(privateEvent())).status, 'denied')
  assert.equal(notAllowed.calls.length, 0)
})

test('duplicate QQ message does not submit twice or acknowledge twice', async () => {
  const { adapter, calls, replies } = harness({ handler: respondTask() })
  const first = await adapter.handleOneBotEvent(privateEvent())
  const second = await adapter.handleOneBotEvent(privateEvent())
  assert.equal(first.status, 'accepted')
  assert.equal(second.status, 'duplicate')
  assert.equal(second.duplicate, true)
  assert.equal(calls.length, 1)
  assert.equal(replies.length, 1)
})

test('polls pending → completed and sends completion exactly once', async () => {
  let state = 'pending'
  const { adapter, calls, replies } = harness({
    handler: (request) => {
      if (request.method === 'POST') return { status: 200, body: { ok: true, task: cloudTask({ status: 'pending' }) } }
      if (request.method === 'GET') return { status: 200, body: { ok: true, tasks: [cloudTask({ status: state, result: 'review complete', exitCode: 0 })] } }
      throw new Error('unexpected')
    },
  })
  await adapter.handleOneBotEvent(privateEvent())
  state = 'completed'
  const firstPoll = await adapter.pollOnce()
  assert.equal(firstPoll.polled, 1)
  assert.equal(firstPoll.results[0].state, 'completed')
  assert.equal(replies.length, 2)
  assert.equal(replies.at(-1).kind, 'completed')
  assert.match(replies.at(-1).text, /review complete/)
  await adapter.pollOnce()
  assert.equal(replies.length, 2)
  assert.ok(calls.some((request) => request.method === 'GET'))
})

test('surfaces failed state as a failure reply', async () => {
  const { adapter, replies } = harness({
    handler: (request) => {
      if (request.method === 'POST') return { status: 200, body: { ok: true, task: cloudTask() } }
      return { status: 200, body: { ok: true, tasks: [cloudTask({ status: 'failed', error: 'codex-usage-limit', result: 'quota exceeded', exitCode: 1 })] } }
    },
  })
  await adapter.handleOneBotEvent(privateEvent())
  await adapter.pollOnce()
  assert.equal(replies.length, 2)
  assert.equal(replies.at(-1).kind, 'failed')
  assert.match(replies.at(-1).text, /codex-usage-limit/)
})

test('cancels via bridge and sends one cancellation notification', async () => {
  const { adapter, replies, calls } = harness({
    handler: (request) => {
      if (request.method === 'POST' && request.url.endsWith('/admin/v1/tasks')) return { status: 200, body: { ok: true, task: cloudTask() } }
      if (request.method === 'POST' && request.url.endsWith('/admin/v1/tasks/action')) return { status: 200, body: { ok: true, task: cloudTask({ status: 'cancelled' }) } }
      throw new Error('unexpected')
    },
  })
  await adapter.handleOneBotEvent(privateEvent())
  const result = await adapter.cancel('qq-smoke-1')
  assert.equal(result.ok, true)
  assert.equal(result.state, 'cancelled')
  assert.deepEqual(calls.at(-1).body, { taskId: 'task-cloud-smoke-1', action: 'cancel' })
  assert.equal(replies.filter((message) => message.kind === 'cancelled').length, 1)
  await adapter.pollOnce()
  assert.equal(replies.filter((message) => message.kind === 'cancelled').length, 1)
})

test('reports waiting-for-worker once and keeps polling', async () => {
  const { adapter, replies } = harness({
    handler: (request) => {
      if (request.method === 'POST') return { status: 200, body: { ok: true, task: cloudTask({ status: 'waiting-for-worker' }) } }
      return { status: 200, body: { ok: true, tasks: [cloudTask({ status: 'waiting-for-worker' })] } }
    },
  })
  await adapter.handleOneBotEvent(privateEvent())
  await adapter.pollOnce()
  await adapter.pollOnce()
  assert.equal(replies.filter((message) => message.kind === 'waiting').length, 1)
  assert.equal((await adapter.getAssociation('qq-smoke-1')).notified.terminal, false)
})

test('network interruption during polling retains association and recovers', async () => {
  let getCalls = 0
  let state = 'pending'
  const { adapter, replies } = harness({
    handler: (request) => {
      if (request.method === 'POST') return { status: 200, body: { ok: true, task: cloudTask() } }
      getCalls += 1
      if (getCalls === 1) throw Object.assign(new Error('reset'), { code: 'ECONNRESET' })
      return { status: 200, body: { ok: true, tasks: [cloudTask({ status: state, result: 'recovered' })] } }
    },
  })
  await adapter.handleOneBotEvent(privateEvent())
  const interrupted = await adapter.pollOnce()
  assert.equal(interrupted.results[0].ok, false)
  assert.equal((await adapter.getAssociation('qq-smoke-1')).notified.terminal, false)
  state = 'completed'
  await adapter.pollOnce()
  assert.equal(replies.at(-1).kind, 'completed')
  assert.match(replies.at(-1).text, /recovered/)
})

test('persists sourceMessageId → cloudTaskId across process restart and does not duplicate completion', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'qq-cloud-restart-'))
  const file = join(directory, 'associations.json')
  let state = 'pending'
  const handler = (request) => {
    if (request.method === 'POST') return { status: 200, body: { ok: true, task: cloudTask() } }
    return { status: 200, body: { ok: true, tasks: [cloudTask({ status: state, result: 'persisted completion' })] } }
  }
  try {
    const first = harness({ handler, store: createFileAssociationStore(file) })
    await first.adapter.handleOneBotEvent(privateEvent())
    assert.equal(first.replies.length, 1)

    const restoredStore = createFileAssociationStore(file)
    const second = harness({ handler, store: restoredStore })
    const association = await second.adapter.getAssociation('qq-smoke-1')
    assert.equal(association.cloudTaskId, 'task-cloud-smoke-1')
    state = 'completed'
    await second.adapter.pollOnce()
    assert.equal(second.replies.filter((message) => message.kind === 'completed').length, 1)

    const third = harness({ handler, store: createFileAssociationStore(file) })
    await third.adapter.pollOnce()
    assert.equal(third.replies.length, 0)
  } finally {
    rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})

test('truncates long completion results to the configured reply limit', async () => {
  const { adapter, replies } = harness({
    handler: (request) => {
      if (request.method === 'POST') return { status: 200, body: { ok: true, task: cloudTask() } }
      return { status: 200, body: { ok: true, tasks: [cloudTask({ status: 'completed', result: 'x'.repeat(1000) })] } }
    },
    maxReplyChars: 160,
  })
  await adapter.handleOneBotEvent(privateEvent())
  await adapter.pollOnce()
  const completion = replies.find((message) => message.kind === 'completed')
  assert.ok(completion)
  assert.ok(completion.text.length <= 160)
  assert.ok(completion.text.endsWith('…'))
})

test('duplicate event after completion never creates or completes twice', async () => {
  let state = 'pending'
  const { adapter, calls, replies } = harness({
    handler: (request) => {
      if (request.method === 'POST') return { status: 200, body: { ok: true, task: cloudTask() } }
      return { status: 200, body: { ok: true, tasks: [cloudTask({ status: state, result: 'once' })] } }
    },
  })
  await adapter.handleOneBotEvent(privateEvent())
  state = 'completed'
  await adapter.pollOnce()
  const completionCount = replies.filter((message) => message.kind === 'completed').length
  assert.equal(completionCount, 1)
  const duplicate = await adapter.handleOneBotEvent(privateEvent())
  assert.equal(duplicate.status, 'duplicate')
  assert.equal(calls.filter((request) => request.method === 'POST').length, 1)
  assert.equal(replies.filter((message) => message.kind === 'completed').length, 1)
})

test('different users with the same QQ message_id get distinct associations and cloud tasks', async () => {
  const { adapter, calls } = harness({
    allowedUserIds: [OWNER, OTHER],
    ownerIds: [OWNER, OTHER],
    handler: (request) => {
      if (request.method !== 'POST') throw new Error('unexpected')
      const cloudSource = request.body.sourceMessageId
      return { status: 200, body: { ok: true, task: cloudTask({ id: `task-${cloudSource}`, sourceMessageId: cloudSource }) } }
    },
  })
  const first = await adapter.handleOneBotEvent(privateEvent({ user_id: OWNER }))
  const second = await adapter.handleOneBotEvent(privateEvent({ user_id: OTHER }))
  assert.equal(first.status, 'accepted')
  assert.equal(second.status, 'accepted')
  assert.equal(calls.length, 2)
  assert.notEqual(calls[0].body.sourceMessageId, calls[1].body.sourceMessageId)
  assert.notEqual(first.cloudTaskId, second.cloudTaskId)
  assert.equal((await adapter.getAssociation('qq-smoke-1', OWNER)).userId, OWNER)
  assert.equal((await adapter.getAssociation('qq-smoke-1', OTHER)).userId, OTHER)
})

test('timeout state is surfaced as a failed terminal notification', async () => {
  const { adapter, replies } = harness({
    handler: (request) => {
      if (request.method === 'POST') return { status: 200, body: { ok: true, task: cloudTask() } }
      return { status: 200, body: { ok: true, tasks: [cloudTask({ status: 'timeout', error: 'task timeout' })] } }
    },
  })
  await adapter.handleOneBotEvent(privateEvent())
  await adapter.pollOnce()
  assert.equal(replies.at(-1).kind, 'failed')
  assert.match(replies.at(-1).text, /timeout/)
})

test('failed QQ notification is retried with backoff without duplicate success', async () => {
  let state = 'pending'
  let failCompletion = true
  const replies = []
  const { adapter } = harness({
    handler: (request) => {
      if (request.method === 'POST') return { status: 200, body: { ok: true, task: cloudTask() } }
      return { status: 200, body: { ok: true, tasks: [cloudTask({ status: state, result: 'notified' })] } }
    },
    notificationRetryBaseMs: 80,
    sendReply: async (message) => {
      if (message.kind === 'completed' && failCompletion) {
        failCompletion = false
        throw new Error('OneBot send unavailable')
      }
      replies.push(message)
    },
  })
  await adapter.handleOneBotEvent(privateEvent())
  state = 'completed'
  await adapter.pollOnce()
  const firstAssociation = await adapter.getAssociation('qq-smoke-1')
  assert.equal(firstAssociation.notified.terminal, false)
  assert.ok(firstAssociation.nextNotifyAt > 0)
  await new Promise((resolve) => setTimeout(resolve, 120))
  await adapter.pollOnce()
  assert.equal(replies.filter((message) => message.kind === 'completed').length, 1)
  await adapter.pollOnce()
  assert.equal(replies.filter((message) => message.kind === 'completed').length, 1)
})

test('large QQ inputs are bounded before entering the cloud prompt', async () => {
  const { adapter, calls } = harness({
    maxPromptChars: 200,
    handler: (request) => {
      if (request.method === 'POST') return { status: 200, body: { ok: true, task: cloudTask() } }
      throw new Error('unexpected')
    },
  })
  await adapter.handleOneBotEvent(privateEvent({ raw_message: `/cloud-review ${'x'.repeat(5000)}` }))
  assert.equal(calls.length, 1)
  assert.ok(calls[0].body.prompt.length < 1000)
  assert.ok(!calls[0].body.prompt.includes('x'.repeat(5000)))
})

test('an unacknowledged accepted reply is retried after restart-like polling', async () => {
  let failAck = true
  const replies = []
  const { adapter } = harness({
    notificationRetryBaseMs: 80,
    handler: (request) => {
      if (request.method === 'POST') return { status: 200, body: { ok: true, task: cloudTask() } }
      return { status: 200, body: { ok: true, tasks: [cloudTask({ status: 'pending' })] } }
    },
    sendReply: async (message) => {
      if (message.kind === 'accepted' && failAck) {
        failAck = false
        throw new Error('QQ send failed')
      }
      replies.push(message)
    },
  })
  const accepted = await adapter.handleOneBotEvent(privateEvent())
  assert.equal(accepted.replySent, false)
  const association = await adapter.getAssociation('qq-smoke-1')
  assert.equal(association.notified.accepted, false)
  await new Promise((resolve) => setTimeout(resolve, 120))
  await adapter.pollOnce()
  assert.equal(replies.filter((message) => message.kind === 'accepted').length, 1)
  assert.equal((await adapter.getAssociation('qq-smoke-1')).notified.accepted, true)
})



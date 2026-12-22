import test from 'node:test'
import assert from 'node:assert/strict'
import { planProvisioning, selectWorker, workerCanRun, normalizeWorker, classifyAgentFailure } from '../lib/worker-core.mjs'

test('provisioning: missing Codex requires approval and never auto-installs', () => {
  const plan = planProvisioning({ agents: { codex: { installed: false, authenticated: false } } })
  assert.equal(plan.status, 'awaiting_approval')
  assert.equal(plan.plan.permission, 'user-approved-install')
  assert.equal(plan.plan.version, '0.167.0-alpha.3.2')
})

test('provisioning: installed but unauthenticated enters awaiting_auth', () => {
  const plan = planProvisioning({ agents: { codex: { installed: true, authenticated: false, version: '0.167.0-alpha.3.2' } } })
  assert.equal(plan.status, 'awaiting_auth')
})

test('provisioning: installed and authenticated is ready', () => {
  const plan = planProvisioning({ agents: { codex: { installed: true, authenticated: true, version: '0.167.0-alpha.3.2' } } })
  assert.equal(plan.status, 'ready')
})

test('registry: Claude Code is an approved read-only agent', () => {
  const plan = planProvisioning({ agents: { codex: { installed: true, authenticated: true }, claude: { installed: true, authenticated: true, version: '2.1.233' } } }, 'claude')
  assert.equal(plan.status, 'ready')
})

test('scheduler selects only online worker with capability and project access', () => {
  const task = { status: 'pending', agentId: 'codex', projectPath: 'D:\\dsh', requiredCapabilities: ['codex'] }
  const workers = [
    { id: 'offline', status: 'offline', lastHeartbeatAt: Date.now(), capabilities: ['codex'], projectPaths: ['D:\\dsh'] },
    { id: 'wrong-project', status: 'ready', lastHeartbeatAt: Date.now(), capabilities: ['codex'], projectPaths: ['C:\\other'] },
    { id: 'good', status: 'ready', lastHeartbeatAt: Date.now(), capabilities: ['codex', 'read-only-code-analysis'], projectPaths: ['D:\\dsh'] },
  ]
  assert.equal(workerCanRun(workers[1], task), false)
  assert.equal(selectWorker(workers, task).id, 'good')
})

test('worker agents object survives normalization and restart', () => {
  const first = normalizeWorker({
    id: 'w1',
    agents: {
      codex: { installed: true, authenticated: true, version: '0.167.0-alpha.3.2', path: 'C:\\codex.exe' },
      claude: { installed: true, authenticated: true, version: '2.1.233', path: 'C:\\claude.exe' },
    },
    capabilities: ['codex', 'claude'],
    projectPaths: ['D:\\dsh'],
  })
  assert.equal(first.agents.codex.installed, true)
  assert.equal(first.agents.claude.authenticated, true)
  const second = normalizeWorker(first)
  assert.equal(second.agents.codex.installed, true)
  assert.equal(second.agents.claude.installed, true)
})

test('legacy worker agents array is migrated without losing Codex/Claude', () => {
  const migrated = normalizeWorker({ id: 'w2', agents: [{ id: 'codex', installed: true, authenticated: true }, { id: 'claude', installed: true, authenticated: false }] })
  assert.equal(migrated.agents.codex.installed, true)
  assert.equal(migrated.agents.claude.installed, true)
  assert.equal(migrated.agents.claude.authenticated, false)
})
test('agent failure classification distinguishes rate limits and auth', () => {
  assert.equal(classifyAgentFailure('codex-usage-limit', ''), 'rate-limited')
  assert.equal(classifyAgentFailure('', 'You have hit your usage limit'), 'rate-limited')
  assert.equal(classifyAgentFailure('', 'API Error: 403 insufficient balance'), 'rate-limited')
  assert.equal(classifyAgentFailure('codex-awaiting-auth', ''), 'awaiting-auth')
  assert.equal(classifyAgentFailure('', 'command not found: codex'), 'not-installed')
  assert.equal(classifyAgentFailure('claude-no-result', 'permission denied'), 'failed')
})

test('worker online state is derived from heartbeat freshness', () => {
  const task = { status: 'pending', agentId: 'codex', projectPath: 'D:\\dsh', requiredCapabilities: ['codex'] }
  const stale = { id: 'stale', status: 'ready', lastHeartbeatAt: Date.now() - 120000, capabilities: ['codex'], projectPaths: ['D:\\dsh'] }
  assert.equal(workerCanRun(stale, task), false)
})

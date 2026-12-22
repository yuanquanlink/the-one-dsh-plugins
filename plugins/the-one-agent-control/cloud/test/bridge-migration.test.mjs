import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { startCloudControl } from '../control-service.mjs'

const ADMIN = 'test-admin-token-v152-migration-0123456789'

test('migration failure aborts startup instead of returning a false healthy state', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'cloud-migration-fail-v152-'))
  try {
    const dbFile = join(dataDir, 'state.sqlite')
    const old = new DatabaseSync(dbFile)
    old.exec(`CREATE TABLE tasks (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      source_message_id TEXT NOT NULL DEFAULT '',
      requested_worker_id TEXT NOT NULL,
      worker_id TEXT NOT NULL DEFAULT '',
      agent_id TEXT NOT NULL,
      task_type TEXT NOT NULL,
      project_path TEXT NOT NULL,
      prompt TEXT NOT NULL,
      status TEXT NOT NULL,
      lease_until INTEGER NOT NULL DEFAULT 0,
      lease_version INTEGER NOT NULL DEFAULT 0,
      progress INTEGER NOT NULL DEFAULT 0,
      result TEXT NOT NULL DEFAULT '',
      error TEXT NOT NULL DEFAULT '',
      exit_code INTEGER,
      artifacts TEXT NOT NULL DEFAULT '[]',
      logs TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL,
      started_at INTEGER NOT NULL DEFAULT 0,
      finished_at INTEGER NOT NULL DEFAULT 0
    )`)
    // Force the migration's CREATE INDEX to fail after ALTER (index/table name collision).
    old.exec('CREATE TABLE idx_tasks_bridge (x INTEGER)')
    old.close()
    await assert.rejects(
      () => startCloudControl({ dataDir, adminToken: ADMIN, host: '127.0.0.1', port: 0 }),
      /database migration failed/,
    )
    const check = new DatabaseSync(dbFile)
    const columns = check.prepare('PRAGMA table_info(tasks)').all().map((column) => column.name)
    const integrity = check.prepare('PRAGMA integrity_check').get()
    const bridgeClients = check.prepare("SELECT name FROM sqlite_schema WHERE name='bridge_clients'").get()
    check.close()
    assert.equal(columns.includes('bridge_client_id'), false)
    assert.equal(bridgeClients, undefined)
    assert.equal(integrity.integrity_check, 'ok')
  } finally {
    try { rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* Windows SQLite handle */ }
  }
})
test('existing V1.4 tasks table is migrated with bridge_client_id', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'cloud-migration-v152-'))
  try {
    const dbFile = join(dataDir, 'state.sqlite')
    const old = new DatabaseSync(dbFile)
    old.exec(`CREATE TABLE tasks (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      source_message_id TEXT NOT NULL DEFAULT '',
      requested_worker_id TEXT NOT NULL,
      worker_id TEXT NOT NULL DEFAULT '',
      agent_id TEXT NOT NULL,
      task_type TEXT NOT NULL,
      project_path TEXT NOT NULL,
      prompt TEXT NOT NULL,
      status TEXT NOT NULL,
      lease_until INTEGER NOT NULL DEFAULT 0,
      lease_version INTEGER NOT NULL DEFAULT 0,
      progress INTEGER NOT NULL DEFAULT 0,
      result TEXT NOT NULL DEFAULT '',
      error TEXT NOT NULL DEFAULT '',
      exit_code INTEGER,
      artifacts TEXT NOT NULL DEFAULT '[]',
      logs TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL,
      started_at INTEGER NOT NULL DEFAULT 0,
      finished_at INTEGER NOT NULL DEFAULT 0
    )`)
    old.exec(`CREATE TABLE workers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      protocol_version INTEGER NOT NULL,
      platform TEXT NOT NULL,
      arch TEXT NOT NULL,
      os TEXT NOT NULL,
      version TEXT NOT NULL,
      project_paths TEXT NOT NULL,
      capabilities TEXT NOT NULL,
      agents TEXT NOT NULL,
      resources TEXT NOT NULL,
      status TEXT NOT NULL,
      current_task_id TEXT NOT NULL DEFAULT '',
      last_heartbeat_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      revoked_at INTEGER NOT NULL DEFAULT 0
    )`)
    old.prepare(`INSERT INTO tasks (id,source,source_message_id,requested_worker_id,worker_id,agent_id,task_type,project_path,prompt,status,created_at)
      VALUES ('task-legacy','qq','legacy-message','worker-legacy','','codex','codex-review','/srv/legacy','legacy prompt','completed',1)`).run()
    old.prepare(`INSERT INTO workers (id,name,token_hash,protocol_version,platform,arch,os,version,project_paths,capabilities,agents,resources,status,last_heartbeat_at,created_at)
      VALUES ('worker-legacy','legacy','legacy-token-hash',1,'linux','x64','linux','test','["/srv/legacy"]','[]','{}','{}','ready',1,1)`).run()
    old.close()
    const service = await startCloudControl({ dataDir, adminToken: ADMIN, host: '127.0.0.1', port: 0 })
    try {
      const migrated = new DatabaseSync(dbFile)
      const columns = migrated.prepare('PRAGMA table_info(tasks)').all().map((column) => column.name)
      const legacyTask = migrated.prepare('SELECT * FROM tasks WHERE id=?').get('task-legacy')
      const legacyWorker = migrated.prepare('SELECT * FROM workers WHERE id=?').get('worker-legacy')
      const integrity = migrated.prepare('PRAGMA integrity_check').get()
      migrated.close()
      assert.ok(columns.includes('bridge_client_id'))
      assert.equal(legacyTask.status, 'completed')
      assert.equal(legacyTask.prompt, 'legacy prompt')
      assert.equal(legacyTask.bridge_client_id, '')
      assert.equal(legacyWorker.name, 'legacy')
      assert.equal(integrity.integrity_check, 'ok')
    } finally {
      await service.close()
    }
  } finally {
    try { rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* Windows SQLite handle */ }
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('executor unit denies service credential directories while keeping its own state writable', () => {
  const unit = readFileSync(new URL('../cloud/sidecar/dsh-executor.service', import.meta.url), 'utf8')
  const denied = unit.match(/^InaccessiblePaths=(.*)$/m)?.[1].split(/\s+/) || []
  for (const path of ['/etc/dsh-sidecar', '/var/lib/dsh-sidecar', '/etc/qq-gateway', '/var/lib/qq-gateway', '/etc/the-one-agent-control', '/var/lib/the-one-agent-control', '/etc/dsh-model-proxy', '/var/lib/dsh-model-proxy']) {
    assert.ok(denied.includes(`-${path}`), `missing deny mount for ${path}`)
  }
  assert.match(unit, /^ProtectProc=invisible$/m)
  assert.match(unit, /^ProtectSystem=strict$/m)
  assert.match(unit, /^ProtectHome=true$/m)
  assert.match(unit, /^ReadWritePaths=\/var\/lib\/dsh-exec$/m)
  assert.ok(!denied.includes('-/var/lib/dsh-exec'))
})

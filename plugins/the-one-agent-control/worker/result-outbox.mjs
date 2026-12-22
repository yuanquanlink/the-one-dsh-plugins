import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

// Only exact application rejections from the result endpoint are permanent.
// Auth, proxy errors, unknown 4xx, 429 and 5xx may recover without changing data.
export function permanentResultRejection(error) {
  if (error?.code !== 'E_CONTROL') return ''
  const reasons = {
    409: ['task cancelled', 'stale lease version', 'task not assigned to this worker'],
    404: ['task not found'],
    400: ['invalid result status'],
  }
  return reasons[error.statusCode]?.includes(error.controlError) ? error.controlError : ''
}

export function createResultOutbox({ directory, send, log = () => {} }) {
  let tail = Promise.resolve()
  const serial = (operation) => {
    const next = tail.then(operation)
    tail = next.catch(() => {})
    return next
  }
  async function archive(file, category, reason, statusCode = null) {
    const target = join(directory, category)
    await fs.mkdir(target, { recursive: true })
    const name = `${Date.now()}-${randomUUID()}`
    // Save bounded, allowlisted diagnostics, never request headers or credentials.
    await fs.writeFile(join(target, `${name}.meta.json`), JSON.stringify({
      at: new Date().toISOString(), reason, statusCode,
    }), { mode: 0o600 })
    await fs.rename(file, join(target, `${name}.json`))
    log(`result ${category}: ${reason}`)
  }
  async function deliver(file, payload) {
    if (payload.status === 'cancelled') {
      await archive(file, 'quarantine', 'local task cancelled')
      return
    }
    try {
      await send(payload)
    } catch (error) {
      const reason = permanentResultRejection(error)
      if (reason) await archive(file, 'quarantine', reason, error.statusCode)
      else log('result delivery deferred; pending result retained')
      return
    }
    // Retain acknowledged evidence too; no destructive cleanup is performed.
    await archive(file, 'delivered', 'acknowledged')
  }
  return {
    submit: (payload) => serial(async () => {
      await fs.mkdir(directory, { recursive: true })
      const base = `${String(payload.taskId).replace(/[^a-zA-Z0-9_.-]/g, '_')}-${randomUUID()}`
      const file = join(directory, `${base}.json`)
      const temporary = `${file}.tmp`
      await fs.writeFile(temporary, JSON.stringify(payload), { mode: 0o600 })
      await fs.rename(temporary, file)
      await deliver(file, payload)
    }),
    flush: () => serial(async () => {
      await fs.mkdir(directory, { recursive: true })
      for (const name of await fs.readdir(directory)) {
        if (!name.endsWith('.json')) continue
        const file = join(directory, name)
        let payload
        try { payload = JSON.parse(await fs.readFile(file, 'utf8')) }
        catch (error) {
          if (error instanceof SyntaxError) await archive(file, 'quarantine', 'invalid JSON')
          else throw error
          continue
        }
        if (!payload || typeof payload.taskId !== 'string' || !payload.taskId || typeof payload.status !== 'string') {
          await archive(file, 'quarantine', 'invalid result payload')
          continue
        }
        await deliver(file, payload)
      }
    }),
  }
}

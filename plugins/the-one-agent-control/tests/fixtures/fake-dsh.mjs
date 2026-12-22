#!/usr/bin/env node
import { readFileSync } from 'node:fs'

const mode = process.env.FAKE_DSH_MODE || 'complete'
const argv = process.argv.slice(2)
const prompt = readFileSync(0, 'utf8')
const sessionIndex = argv.indexOf('--session-id')
const sessionArg = sessionIndex >= 0 ? argv[sessionIndex + 1] || '' : ''
console.log(JSON.stringify({ type: 'status', message: 'fake dsh started', args: argv, sessionArg, promptChars: prompt.length }))
if (mode === 'split') {
  const event = Buffer.from(JSON.stringify({ type: 'final', text: 'FAKE SPLIT 中文 REPORT', reason: { kind: 'completed' } }) + '\n', 'utf8')
  const marker = event.indexOf(Buffer.from('中'))
  process.stdout.write(event.subarray(0, marker + 1)) // split UTF-8 codepoint
  await new Promise((resolve) => setTimeout(resolve, 40))
  process.stdout.write(event.subarray(marker + 1))
  process.exit(0)
}
if (mode === 'slow') {
  await new Promise((resolve) => setTimeout(resolve, 5000))
}
if (mode === 'fail') {
  console.log(JSON.stringify({ type: 'final', text: '', reason: { kind: 'error', error: { message: 'fake dsh failure' } } }))
  process.exit(1)
}
if (mode === 'env') {
  console.log(JSON.stringify({
    type: 'final',
    text: JSON.stringify({
      proxy: process.env.DEEPSEEK_API_KEY || '',
      base: process.env.DEEPSEEK_BASE_URL || '',
      real: process.env.REAL_MODEL_KEY || '',
    }),
    reason: { kind: 'completed' },
  }))
  process.exit(0)
}
console.log(JSON.stringify({ type: 'final', text: 'FAKE DSH REPORT: read-only review complete', reason: { kind: 'completed' } }))
process.exit(0)

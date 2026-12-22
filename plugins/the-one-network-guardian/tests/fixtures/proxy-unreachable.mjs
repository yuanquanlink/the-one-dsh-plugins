import runDiagnostics from '../../lib/diagnostics.mjs'

const report = await runDiagnostics({
  apiTargets: [{ label: 'Local API', url: 'http://127.0.0.1:1/health' }],
  dnsDomains: ['api.deepseek.com'],
  sshEnabled: false,
  timeoutMs: 800,
  qqAdapter: { installed: false, enabled: false },
})
const layer = report.layers.find((item) => item.id === 'L3')
console.log(JSON.stringify({ status: layer.status, details: layer.details }))

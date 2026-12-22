window.__ModuleLoader__.load({
  id: 'the-one-model-hub',
  factory: function (require) {
    var module = { exports: {} }
    var exports = module.exports
    var React = require('react')
    var h = React.createElement
    var PANEL_ID = 'model-hub'
    var API = '/the-one-model-hub'

    var T = {
      ok: { text: '正常', color: 'var(--dsw-alias-state-success-primary,#1f9d63)', bg: 'rgba(31,157,99,.10)' },
      warn: { text: '注意', color: 'var(--dsw-alias-state-warning-primary,#b7791f)', bg: 'rgba(183,121,31,.12)' },
      fail: { text: '失败', color: 'var(--dsw-alias-state-error-primary,#d14343)', bg: 'rgba(209,67,67,.10)' },
      na: { text: '无数据', color: 'var(--dsw-alias-label-tertiary,#858b98)', bg: 'rgba(133,139,152,.10)' },
    }
    var COLORS = ['#3b6ea5', '#2f9e8f', '#b7791f', '#9b5fb5', '#d14343', '#5b7a99', '#5c9a43', '#a86b32']

    function injectStyles() {
      var css = [
        '.mh-root{height:100%;overflow:auto;padding:26px 30px 60px;box-sizing:border-box;color:var(--dsw-alias-label-primary,#1f2430);font-size:13px;line-height:1.55}',
        '.mh-head{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;margin-bottom:18px;flex-wrap:wrap}',
        '.mh-title{font-size:22px;font-weight:650;letter-spacing:.2px;margin:0 0 6px}',
        '.mh-sub{display:flex;gap:14px;flex-wrap:wrap;color:var(--dsw-alias-label-secondary,#5c6270);font-size:12px;align-items:center}',
        '.mh-actions{display:flex;gap:9px;flex-wrap:wrap}',
        '.mh-btn{border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12));background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#1f2430);border-radius:8px;padding:7px 12px;font:inherit;cursor:pointer;white-space:nowrap}',
        '.mh-btn:hover{background:var(--dsw-alias-bg-layer-2,#f4f5f7)}',
        '.mh-btn.primary{background:var(--dsw-alias-state-success-primary,#1f9d63);border-color:transparent;color:#fff}',
        '.mh-btn.primary:hover{filter:brightness(1.05)}',
        '.mh-btn:disabled{opacity:.5;cursor:not-allowed}',
        '.mh-cards{display:grid;grid-template-columns:repeat(6,minmax(140px,1fr));gap:12px;margin-bottom:16px}',
        '.mh-card{background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08));border-radius:12px;padding:14px 16px;box-shadow:0 1px 2px rgba(0,0,0,.03)}',
        '.mh-card .k{font-size:12px;color:var(--dsw-alias-label-secondary,#5c6270);margin-bottom:6px}',
        '.mh-card .v{font-size:20px;font-weight:650;letter-spacing:.2px}',
        '.mh-card .n{font-size:11.5px;color:var(--dsw-alias-label-tertiary,#858b98);margin-top:4px}',
        '.mh-note{font-size:12px;color:var(--dsw-alias-label-secondary,#5c6270)}',
        '.mh-banner{display:flex;gap:12px;align-items:flex-start;border-radius:10px;padding:11px 14px;margin-bottom:14px;border:1px solid transparent}',
        '.mh-banner.warn{background:rgba(183,121,31,.09);border-color:rgba(183,121,31,.25)}',
        '.mh-banner.fail{background:rgba(209,67,67,.08);border-color:rgba(209,67,67,.25)}',
        '.mh-banner.info{background:rgba(59,110,165,.07);border-color:rgba(59,110,165,.2)}',
        '.mh-grid{display:grid;grid-template-columns:repeat(2,minmax(300px,1fr));gap:14px;margin-bottom:16px}',
        '.mh-card.pad{padding:16px 18px}',
        '.mh-sec-head{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px}',
        '.mh-sec-title{font-size:14px;font-weight:620}',
        '.mh-filters{display:flex;gap:9px;flex-wrap:wrap;align-items:center;margin-bottom:16px;background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08));border-radius:10px;padding:10px 12px}',
        '.mh-input,.mh-select{border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.14));border-radius:7px;background:var(--dsw-alias-bg-layer-1,#fff);color:inherit;font:inherit;padding:6px 8px;min-width:120px}',
        '.mh-input[type=date]{min-width:132px}',
        '.mh-area{width:100%;min-height:150px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.14));border-radius:8px;padding:9px 10px;font:12px/1.55 ui-monospace,Consolas,monospace;background:var(--dsw-alias-bg-layer-1,#fff);color:inherit;box-sizing:border-box}',
        '.mh-table{width:100%;border-collapse:collapse;font-size:12px}',
        '.mh-table th{text-align:left;font-weight:600;color:var(--dsw-alias-label-secondary,#5c6270);padding:7px 8px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08));white-space:nowrap}',
        '.mh-table td{padding:7px 8px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.05));vertical-align:top}',
        '.mh-table tr:hover td{background:var(--dsw-alias-bg-layer-2,#f6f7f9)}',
        '.mh-pill{display:inline-flex;align-items:center;gap:5px;border-radius:999px;padding:2px 8px;font-size:11.5px;white-space:nowrap}',
        '.mh-dot{width:6px;height:6px;border-radius:50%;display:inline-block}',
        '.mh-empty{padding:22px 10px;text-align:center;color:var(--dsw-alias-label-tertiary,#858b98);font-size:12.5px}',
        '.mh-bars{display:flex;flex-direction:column;gap:8px}',
        '.mh-bar-row{display:grid;grid-template-columns:180px 1fr 90px;gap:10px;align-items:center;font-size:12px}',
        '.mh-bar-track{height:8px;background:var(--dsw-alias-bg-layer-2,#eef0f3);border-radius:6px;overflow:hidden}',
        '.mh-bar-fill{height:100%;border-radius:6px}',
        '.mh-chart{width:100%;height:190px}',
        '.mh-settings{display:grid;grid-template-columns:repeat(2,minmax(260px,1fr));gap:14px}',
        '.mh-field{display:flex;flex-direction:column;gap:5px;font-size:12px}',
        '.mh-field > span{color:var(--dsw-alias-label-secondary,#5c6270)}',
        '.mh-toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);background:rgba(20,24,32,.92);color:#fff;padding:9px 16px;border-radius:8px;font-size:12.5px;z-index:999999}',
        '.mh-hist{display:grid;grid-template-columns:150px 1fr 80px;gap:10px;font-size:12px;padding:6px 2px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.05))}',
        '.mh-mono{font-family:ui-monospace,Consolas,monospace;font-size:11.5px}',
        '.mh-warn-box{background:rgba(183,121,31,.08);border:1px solid rgba(183,121,31,.2);border-radius:9px;padding:10px 12px;font-size:12px;margin-bottom:10px}',
        '.mh-tag{font-size:11px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12));border-radius:5px;padding:1px 6px;color:var(--dsw-alias-label-secondary,#5c6270)}',
        '@media(max-width:1500px){.mh-cards{grid-template-columns:repeat(3,minmax(150px,1fr))}}',
        '@media(max-width:1100px){.mh-cards{grid-template-columns:repeat(2,minmax(150px,1fr))}.mh-grid{grid-template-columns:1fr}.mh-settings{grid-template-columns:1fr}}',
      ].join('\n')
      if (document.querySelector('style[data-plugin-css="the-one-model-hub"]')) return
      var style = document.createElement('style')
      style.setAttribute('data-plugin-css', 'the-one-model-hub')
      style.textContent = css
      document.head.appendChild(style)
    }

    async function api(path, options) {
      var response = await fetch(API + path, Object.assign({ credentials: 'same-origin' }, options || {}))
      var type = response.headers.get('content-type') || ''
      if (type.indexOf('application/json') >= 0) {
        var data = await response.json()
        if (!response.ok) throw new Error(data && data.error ? data.error : 'HTTP ' + response.status)
        return data
      }
      var text = await response.text()
      if (!response.ok) throw new Error(text || 'HTTP ' + response.status)
      return text
    }

    function fmtNum(value) {
      if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—'
      return Number(value).toLocaleString('zh-CN')
    }
    function fmtCompact(value) {
      var n = Number(value)
      if (!Number.isFinite(n)) return '—'
      if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B'
      if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M'
      if (n >= 1e4) return (n / 1e4).toFixed(1) + '万'
      return n.toLocaleString('zh-CN')
    }
    function fmtMoney(value, unknownLabel) {
      if (value === null || value === undefined || !Number.isFinite(Number(value))) return unknownLabel || '—'
      return '¥' + Number(value).toFixed(value < 1 ? 4 : 2)
    }
    function fmtTime(ms) {
      if (!ms) return '—'
      var d = new Date(ms)
      return d.toLocaleString('zh-CN', { hour12: false })
    }
    function fmtShortTime(ms) {
      if (!ms) return '—'
      var d = new Date(ms)
      return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
    }
    function pct(value) {
      if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—'
      return (Number(value) * 100).toFixed(1) + '%'
    }
    function statusOf(record) {
      if (record.status === 'ok') return 'ok'
      if (record.status === 'aborted') return 'na'
      return 'fail'
    }
    function statusLabel(record) {
      return record.status === 'ok' ? '成功' : record.status === 'aborted' ? '取消' : record.status === 'incomplete' ? '未完成' : '失败'
    }
    function sourceLabel(source) {
      if (source === 'manual') return '手动'
      if (source === 'inferred-keyword') return '推断（标题关键词）'
      if (source === 'inferred-path') return '推断（工作区路径）'
      if (source === 'inferred-workspace') return '推断（工作区）'
      return '未归类'
    }

    function pill(status, text) {
      var tone = T[status] || T.na
      return h('span', { className: 'mh-pill', style: { color: tone.color, background: tone.bg } },
        h('i', { className: 'mh-dot', style: { background: tone.color } }),
        text || tone.text
      )
    }

    function LineChart(props) {
      var data = props.data || []
      if (!data.length) return h('div', { className: 'mh-empty' }, props.empty || '暂无数据')
      var width = 640
      var height = 170
      var pad = 30
      var max = Math.max(1, ...data.map(function (item) { return Number(item[props.valueKey] || 0) }))
      var points = data.map(function (item, index) {
        var x = pad + (data.length === 1 ? 0 : (index * (width - pad * 2)) / (data.length - 1))
        var y = height - pad - (Number(item[props.valueKey] || 0) / max) * (height - pad * 2)
        return { x: x, y: y, item: item }
      })
      var path = points.map(function (point, index) { return (index ? 'L' : 'M') + point.x.toFixed(1) + ' ' + point.y.toFixed(1) }).join(' ')
      return h('svg', { className: 'mh-chart', viewBox: '0 0 ' + width + ' ' + height, preserveAspectRatio: 'none' },
        h('line', { x1: pad, y1: height - pad, x2: width - pad, y2: height - pad, stroke: 'rgba(0,0,0,.12)' }),
        h('path', { d: path, fill: 'none', stroke: props.color || '#3b6ea5', strokeWidth: 2 }),
        points.map(function (point, index) {
          return h('circle', { key: index, cx: point.x, cy: point.y, r: 2.4, fill: props.color || '#3b6ea5' })
        }),
        h('text', { x: pad, y: 14, fontSize: 10, fill: '#858b98' }, props.label || ''),
        h('text', { x: width - pad, y: 14, fontSize: 10, fill: '#858b98', textAnchor: 'end' }, '峰值 ' + fmtCompact(max))
      )
    }

    function Bars(props) {
      var rows = props.rows || []
      if (!rows.length) return h('div', { className: 'mh-empty' }, props.empty || '暂无数据')
      var max = Math.max(1, ...rows.map(function (row) { return Number(row.value) || 0 }))
      return h('div', { className: 'mh-bars' }, rows.slice(0, props.limit || 8).map(function (row, index) {
        return h('div', { className: 'mh-bar-row', key: row.key || index },
          h('span', { title: row.label, style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, row.label),
          h('div', { className: 'mh-bar-track' }, h('div', { className: 'mh-bar-fill', style: { width: (Number(row.value) / max * 100).toFixed(1) + '%', background: COLORS[index % COLORS.length] } })),
          h('span', { className: 'mh-mono', style: { textAlign: 'right' } }, row.display)
        )
      }))
    }

    function StatCard(props) {
      return h('div', { className: 'mh-card' },
        h('div', { className: 'k' }, props.label),
        h('div', { className: 'v' }, props.value),
        h('div', { className: 'n' }, props.note || '')
      )
    }

    function SettingsSection(props) {
      var config = props.config
      var [open, setOpen] = React.useState(false)
      var [savedDraft, setDraft] = React.useState(null)
      var [busy, setBusy] = React.useState(false)
      var draft = savedDraft || serializeSettings(config)
      function setField(key, value) { setDraft(Object.assign({}, draft, { [key]: value })) }
      function toggle() {
        if (!open && !savedDraft) setDraft(serializeSettings(config))
        setOpen(!open)
      }
      function save() {
        var parsed
        try {
          parsed = JSON.parse(draft.prices || '[]')
          if (!Array.isArray(parsed)) throw new Error('价格表必须是 JSON 数组')
        } catch (error) {
          props.onError(error.message)
          return
        }
        setBusy(true)
        var projectBudgets = {}
        Object.keys(draft.projectBudgets || {}).forEach(function (key) {
          var value = Number(draft.projectBudgets[key])
          if (Number.isFinite(value) && value >= 0) projectBudgets[key] = value
        })
        var next = Object.assign({}, config, {
          prices: parsed,
          fx: {
            usdToCny: draft.usdToCny === '' ? null : Number(draft.usdToCny),
            source: draft.fxSource || 'manual',
            updatedAt: new Date().toISOString(),
          },
          budgets: {
            dailyCNY: draft.daily === '' ? null : Number(draft.daily),
            monthlyCNY: draft.monthly === '' ? null : Number(draft.monthly),
            projects: projectBudgets,
          },
          recordingEnabled: !!draft.recordingEnabled,
          privacy: {
            storeSessionTitle: draft.storeSessionTitle !== false,
            storeCwd: draft.storeCwd !== false,
          },
          retentionDays: Number(draft.retentionDays) || 180,
          subscriptions: draft.subscriptionMonthly !== '' && Number(draft.subscriptionMonthly) > 0
            ? [{ name: draft.subscriptionName || '订阅模型', monthlyFeeCNY: Number(draft.subscriptionMonthly), note: '手动配置' }]
            : [],
        })
        api('/config', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ config: next }) })
          .then(function () { props.toast('设置已保存'); props.reload() })
          .catch(function (error) { props.onError(error.message) })
          .finally(function () { setBusy(false) })
      }
      return h('section', { className: 'mh-card pad' },
        h('div', { className: 'mh-sec-head' },
          h('div', null,
            h('div', { className: 'mh-sec-title' }, '费率与预算设置'),
            h('div', { className: 'mh-note' }, '费率默认留空，所有费用按你配置的费率估算；空费率不会伪造 ¥0。')
          ),
          h('button', { className: 'mh-btn', onClick: toggle }, open ? '收起' : '展开')
        ),
        !open ? null : h('div', { style: { marginTop: 10 } },
          h('div', { className: 'mh-settings' },
            h('label', { className: 'mh-field' }, h('span', null, '日预算（CNY，留空=不设）'),
              h('input', { className: 'mh-input', type: 'number', min: 0, value: draft.daily, onChange: function (e) { setField('daily', e.target.value) } })
            ),
            h('label', { className: 'mh-field' }, h('span', null, '月预算（CNY，留空=不设）'),
              h('input', { className: 'mh-input', type: 'number', min: 0, value: draft.monthly, onChange: function (e) { setField('monthly', e.target.value) } })
            ),
            h('label', { className: 'mh-field' }, h('span', null, '美元兑人民币（固定汇率，手动配置）'),
              h('input', { className: 'mh-input', type: 'number', min: 0, step: '0.0001', value: draft.usdToCny, onChange: function (e) { setField('usdToCny', e.target.value) } })
            ),
            h('label', { className: 'mh-field' }, h('span', null, '汇率来源说明'),
              h('input', { className: 'mh-input', value: draft.fxSource, onChange: function (e) { setField('fxSource', e.target.value) } })
            ),
            h('label', { className: 'mh-field' }, h('span', null, '采集开关'),
              h('select', { className: 'mh-select', value: draft.recordingEnabled ? 'on' : 'off', onChange: function (e) { setField('recordingEnabled', e.target.value === 'on') } },
                h('option', { value: 'on' }, '开启（记录后续模型请求元数据）'),
                h('option', { value: 'off' }, '暂停采集（不记录新请求）')
              )
            ),
            h('label', { className: 'mh-field' }, h('span', null, '隐私：记录会话标题'),
              h('select', { className: 'mh-select', value: draft.storeSessionTitle ? 'on' : 'off', onChange: function (e) { setField('storeSessionTitle', e.target.value === 'on') } },
                h('option', { value: 'on' }, '记录（便于项目归属）'),
                h('option', { value: 'off' }, '不记录')
              )
            ),
            h('label', { className: 'mh-field' }, h('span', null, '隐私：记录工作目录'),
              h('select', { className: 'mh-select', value: draft.storeCwd ? 'on' : 'off', onChange: function (e) { setField('storeCwd', e.target.value === 'on') } },
                h('option', { value: 'on' }, '记录（便于路径归属）'),
                h('option', { value: 'off' }, '不记录')
              )
            ),
            h('label', { className: 'mh-field' }, h('span', null, '本地保留天数'),
              h('input', { className: 'mh-input', type: 'number', min: 1, max: 3650, value: draft.retentionDays, onChange: function (e) { setField('retentionDays', e.target.value) } })
            ),
            h('label', { className: 'mh-field' }, h('span', null, '订阅制名称（可选）'),
              h('input', { className: 'mh-input', value: draft.subscriptionName, onChange: function (e) { setField('subscriptionName', e.target.value) } })
            ),
            h('label', { className: 'mh-field' }, h('span', null, '订阅费（CNY/月，单独统计）'),
              h('input', { className: 'mh-input', type: 'number', min: 0, value: draft.subscriptionMonthly, onChange: function (e) { setField('subscriptionMonthly', e.target.value) } })
            )
          ),
          h('div', { style: { marginTop: 12 } },
            Object.keys(draft.projectBudgets || {}).map(function (projectId) {
              var project = (config.projects || []).find(function (item) { return item.id === projectId })
              return h('label', { className: 'mh-field', key: projectId, style: { marginBottom: 8 } },
                h('span', null, '项目预算：' + (project ? project.name : projectId) + '（CNY，留空=不设）'),
                h('input', { className: 'mh-input', type: 'number', min: 0, value: draft.projectBudgets[projectId], onChange: function (e) {
                  var next = Object.assign({}, draft.projectBudgets)
                  next[projectId] = e.target.value
                  setDraft(Object.assign({}, draft, { projectBudgets: next }))
                } })
              )
            })
          ),
          h('label', { className: 'mh-field', style: { marginTop: 10 } }, h('span', null, '价格表 JSON（每百万 Token，单位由 currency 指定；effectiveFrom 生效日期）'),
            h('textarea', { className: 'mh-area', value: draft.prices, onChange: function (e) { setField('prices', e.target.value) }, spellCheck: false })
          ),
          h('div', { className: 'mh-note', style: { marginTop: 6 } },
            '示例：[{"provider":"deepseek-official","model":"deepseek-v4.1-flash","currency":"CNY","inputPerM":2,"outputPerM":8,"cacheReadPerM":0.5,"cacheWritePerM":2,"effectiveFrom":"2026-01-01","note":"我的费率"}]'
          ),
          h('button', { className: 'mh-btn primary', style: { marginTop: 12 }, disabled: busy, onClick: save }, busy ? '保存中…' : '保存设置')
        )
      )
    }

    function serializeSettings(config) {
      var projectBudgets = {}
      ;(config.projects || []).forEach(function (project) {
        var value = config.budgets && config.budgets.projects ? config.budgets.projects[project.id] : null
        projectBudgets[project.id] = value === null || value === undefined ? '' : String(value)
      })
      return {
        daily: config.budgets && config.budgets.dailyCNY !== null && config.budgets.dailyCNY !== undefined ? String(config.budgets.dailyCNY) : '',
        monthly: config.budgets && config.budgets.monthlyCNY !== null && config.budgets.monthlyCNY !== undefined ? String(config.budgets.monthlyCNY) : '',
        usdToCny: config.fx && config.fx.usdToCny !== null && config.fx.usdToCny !== undefined ? String(config.fx.usdToCny) : '',
        fxSource: config.fx ? config.fx.source || 'manual' : 'manual',
        recordingEnabled: config.recordingEnabled !== false,
        storeSessionTitle: !config.privacy || config.privacy.storeSessionTitle !== false,
        storeCwd: !config.privacy || config.privacy.storeCwd !== false,
        retentionDays: config.retentionDays || 180,
        subscriptionName: (config.subscriptions || [])[0]?.name || '',
        subscriptionMonthly: (config.subscriptions || [])[0]?.monthlyFeeCNY ?? '',
        prices: JSON.stringify(config.prices || [], null, 2),
        projectBudgets,
      }
    }

    class ErrorBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }
      static getDerivedStateFromError(error) { return { error } }
      componentDidCatch(error) { try { console.error('model-hub render error', error) } catch { /* ignore */ } }
      render() {
        if (this.state.error) {
          return h('div', { className: 'mh-root' },
            h('div', { className: 'mh-banner fail' }, h('div', null, '模型与成本页面渲染失败：' + (this.state.error.message || String(this.state.error)))),
            h('div', { className: 'mh-note' }, '插件统计仍由 host 继续记录；请查看 DSH 开发者工具中的错误堆栈。')
          )
        }
        return this.props.children
      }
    }

    function ModelHubRoot() {
      return h(ErrorBoundary, null, h(ModelHubPage))
    }

    function ModelHubPage() {
      var [data, setData] = React.useState(null)
      var [models, setModels] = React.useState(null)
      var [network, setNetwork] = React.useState(null)
      var [error, setError] = React.useState('')
      var [toast, setToast] = React.useState('')
      var [loading, setLoading] = React.useState(false)
      var [filters, setFilters] = React.useState({ from: '', to: '', project: '', model: '', provider: '' })

      function showToast(text) {
        setToast(text)
        setTimeout(function () { setToast('') }, 2400)
      }
      function query() {
        var parts = []
        Object.keys(filters).forEach(function (key) { if (filters[key]) parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(filters[key])) })
        return parts.length ? '?' + parts.join('&') : ''
      }
      function load() {
        setLoading(true)
        setError('')
        api('/state' + query()).then(function (next) {
          setData(next)
        }).catch(function (e) { setError(e.message) }).finally(function () { setLoading(false) })
        api('/models').then(setModels).catch(function () { setModels(null) })
        fetch('/the-one-network-guardian/state', { credentials: 'same-origin' })
          .then(function (response) { return response.ok ? response.json() : null })
          .then(function (value) { setNetwork(value) })
          .catch(function () { setNetwork(null) })
      }
      React.useEffect(function () { load(); var timer = setInterval(load, 20000); return function () { clearInterval(timer) } }, [])
      React.useEffect(function () { load() }, [filters.from, filters.to, filters.project, filters.model, filters.provider])

      function exportFile(format) {
        fetch(API + '/export' + query() + (query() ? '&' : '?') + 'format=' + format, { credentials: 'same-origin' })
          .then(function (response) {
            if (!response.ok) return response.text().then(function (text) { throw new Error(text || 'HTTP ' + response.status) })
            return response.text()
          })
          .then(function (text) {
            var blob = new Blob([text], { type: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8' })
            var url = URL.createObjectURL(blob)
            var a = document.createElement('a')
            a.href = url
            a.download = 'model-hub-' + new Date().toISOString().replace(/[:.]/g, '-') + '.' + format
            document.body.appendChild(a)
            a.click()
            a.remove()
            setTimeout(function () { URL.revokeObjectURL(url) }, 2000)
            showToast('已导出 ' + format.toUpperCase())
          })
          .catch(function (e) { setError(e.message) })
      }
      function backup() {
        api('/backup', { method: 'POST' }).then(function (result) { showToast('已备份：' + result.backup); load() }).catch(function (e) { setError(e.message) })
      }
      function restore(name) {
        if (!window.confirm('从备份恢复会覆盖当前统计数据，确定继续？')) return
        api('/backup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'restore', name: name, confirm: true }) })
          .then(function () { showToast('已恢复备份'); load() }).catch(function (e) { setError(e.message) })
      }
      function clearData() {
        if (!window.confirm('确定清空所有 Token 统计记录？此操作不可撤销（配置和备份保留）。')) return
        api('/clear', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: true }) })
          .then(function () { showToast('统计记录已清空'); load() }).catch(function (e) { setError(e.message) })
      }
      function assignProject(sessionId, projectId) {
        api('/mapping', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: sessionId, projectId: projectId }) })
          .then(function () { showToast('项目归属已保存'); load() }).catch(function (e) { setError(e.message) })
      }

      if (!data) return h('div', { className: 'mh-root' }, h('div', { className: 'mh-empty' }, loading ? '正在读取本地统计…' : 'Model Hub 尚未就绪'))

      var summary = data.summary
      var config = data.config || {}
      var totals = summary.totals
      var hasRecords = totals.requests > 0
      var current = data.current || {}
      var costLabel = data.costConfigured ? '' : '费率未配置'
      var projectRows = summary.byProject.filter(function (row) { return row.requests > 0 })
      var modelRows = summary.byModel
      var networkText = network ? (network.latest && network.latest.overall === 'ok' ? '网络正常' : '网络需注意') : 'Network Guardian 未连接'
      var modelOptions = modelRows.map(function (row) { return { key: row.provider + '/' + row.model, label: row.model } })
      var providerOptions = summary.byProvider.map(function (row) { return row.provider })

      return h('div', { className: 'mh-root' },
        h('div', { className: 'mh-head' },
          h('div', null,
            h('h2', { className: 'mh-title' }, '模型与成本'),
            h('div', { className: 'mh-sub' },
              h('span', null, '当前模型：' + (current.model ? (current.provider + ' / ' + current.model) : '未记录')),
              h('span', null, '记录数：' + fmtNum(data.records)),
              h('span', null, networkText),
              data.costConfigured ? h('span', null, '费用为按配置费率的估算') : h('span', null, '费用：费率未配置，显示 Token 原值'),
              data.subscriptionMonthlyCNY ? h('span', null, '订阅制：¥' + data.subscriptionMonthlyCNY + '/月（不计入 Token 估算）') : null
            )
          ),
          h('div', { className: 'mh-actions' },
            h('button', { className: 'mh-btn', onClick: function () { load() }, disabled: loading }, loading ? '刷新中…' : '刷新'),
            h('button', { className: 'mh-btn', onClick: function () { exportFile('csv') } }, '导出 CSV'),
            h('button', { className: 'mh-btn', onClick: function () { exportFile('json') } }, '导出 JSON'),
            h('button', { className: 'mh-btn', onClick: backup }, '备份')
          )
        ),
        error ? h('div', { className: 'mh-banner fail' }, h('div', null, '请求失败：' + error)) : null,
        !data.recordingEnabled ? h('div', { className: 'mh-banner info' }, '采集已暂停：不会记录新的模型请求。') : null,
        !hasRecords ? h('div', { className: 'mh-banner info' },
          h('div', null,
            h('b', null, '尚未捕获到模型请求'),
            h('div', { className: 'mh-note' }, '插件只记录安装后的请求。请在 DSH 中正常发起一次模型对话，随后刷新即可看到真实 Token Usage；不会为了统计额外调用付费模型。')
          )
        ) : null,
        (data.alerts || []).map(function (alert, index) {
          return h('div', { key: index, className: 'mh-banner ' + (alert.level === 'over' ? 'fail' : 'warn') }, alert.message)
        }),
        h('div', { className: 'mh-cards' },
          StatCard({ label: '今日 Token', value: fmtCompact(summary.today.totalTokens), note: fmtNum(summary.today.requests) + ' 次请求' }),
          StatCard({ label: '今日费用', value: fmtMoney(summary.today.costCNY, costLabel), note: summary.today.costPartial ? '部分请求费率缺失' : '' }),
          StatCard({ label: '本周费用', value: fmtMoney(summary.week.costCNY, costLabel), note: summary.week.requests + ' 次请求' }),
          StatCard({ label: '本月费用', value: fmtMoney(summary.month.costCNY, costLabel), note: summary.month.requests + ' 次请求' }),
          StatCard({ label: '累计费用', value: fmtMoney(totals.costCNY, costLabel), note: totals.costUnknownRequests ? totals.costUnknownRequests + ' 次无法计价' : '按配置费率估算' }),
          StatCard({ label: '当前模型', value: current.model || '—', note: current.provider || '' })
        ),
        h('div', { className: 'mh-filters' },
          h('span', { className: 'mh-note' }, '筛选'),
          h('input', { className: 'mh-input', type: 'date', value: filters.from, onChange: function (e) { setFilters(Object.assign({}, filters, { from: e.target.value })) } }),
          h('input', { className: 'mh-input', type: 'date', value: filters.to, onChange: function (e) { setFilters(Object.assign({}, filters, { to: e.target.value })) } }),
          h('select', { className: 'mh-select', value: filters.project, onChange: function (e) { setFilters(Object.assign({}, filters, { project: e.target.value })) } },
            h('option', { value: '' }, '全部项目'),
            (config.projects || []).map(function (project) { return h('option', { key: project.id, value: project.id }, project.name) })
          ),
          h('select', { className: 'mh-select', value: filters.model, onChange: function (e) { setFilters(Object.assign({}, filters, { model: e.target.value })) } },
            h('option', { value: '' }, '全部模型'),
            modelOptions.map(function (option) { return h('option', { key: option.key, value: option.label }, option.label) })
          ),
          h('select', { className: 'mh-select', value: filters.provider, onChange: function (e) { setFilters(Object.assign({}, filters, { provider: e.target.value })) } },
            h('option', { value: '' }, '全部供应商'),
            providerOptions.map(function (provider) { return h('option', { key: provider, value: provider }, provider) })
          ),
          h('button', { className: 'mh-btn', onClick: function () { setFilters({ from: '', to: '', project: '', model: '', provider: '' }) } }, '重置')
        ),
        h('div', { className: 'mh-grid' },
          h('section', { className: 'mh-card pad' },
            h('div', { className: 'mh-sec-head' }, h('div', { className: 'mh-sec-title' }, '每日费用趋势'), h('span', { className: 'mh-note' }, data.costConfigured ? '估算（配置费率）' : '费率未配置')),
            LineChart({ data: summary.daily, valueKey: 'costCNY', color: '#3b6ea5', label: '每日估算费用（CNY）', empty: hasRecords ? '所选范围费用未知或未配置费率' : '暂无数据' })
          ),
          h('section', { className: 'mh-card pad' },
            h('div', { className: 'mh-sec-head' }, h('div', { className: 'mh-sec-title' }, '每日 Token'), h('span', { className: 'mh-note' }, '真实 provider usage')),
            LineChart({ data: summary.daily, valueKey: 'totalTokens', color: '#2f9e8f', label: '每日 Token', empty: '暂无数据' })
          )
        ),
        h('div', { className: 'mh-grid' },
          h('section', { className: 'mh-card pad' },
            h('div', { className: 'mh-sec-head' }, h('div', { className: 'mh-sec-title' }, '模型 Token 消耗')),
            Bars({ rows: modelRows.map(function (row) { return { key: row.key, label: row.model, value: row.totalTokens, display: fmtCompact(row.totalTokens) } }), empty: '暂无模型数据' })
          ),
          h('section', { className: 'mh-card pad' },
            h('div', { className: 'mh-sec-head' }, h('div', { className: 'mh-sec-title' }, '模型成本对比'), h('span', { className: 'mh-note' }, data.costConfigured ? '估算' : '费率未配置')),
            Bars({ rows: modelRows.filter(function (row) { return row.costCNY !== null }).map(function (row) { return { key: row.key, label: row.model, value: row.costCNY, display: fmtMoney(row.costCNY) } }), empty: '费率未配置，无法计算成本' })
          )
        ),
        h('section', { className: 'mh-card pad' },
          h('div', { className: 'mh-sec-head' }, h('div', { className: 'mh-sec-title' }, '项目成本分布'), h('span', { className: 'mh-note' }, '归属可由关键词/路径推断，手动映射优先')),
          Bars({ rows: projectRows.map(function (row) { return { key: row.projectId, label: row.projectName, value: row.totalTokens, display: fmtCompact(row.totalTokens) + (row.costCNY !== null ? ' / ' + fmtMoney(row.costCNY) : ' / 费用未知') } }), empty: '暂无项目数据' })
        ),
        h('section', { className: 'mh-card pad', style: { marginBottom: 16 } },
          h('div', { className: 'mh-sec-head' }, h('div', { className: 'mh-sec-title' }, '项目累计费用'), h('span', { className: 'mh-note' }, '未归类记录不会冒充项目成本')),
          projectRows.length ? h('table', { className: 'mh-table' },
            h('thead', null, h('tr', null, ['项目', '请求', 'Token', '估算费用', '预算', '消耗', '归属'].map(function (label) { return h('th', { key: label }, label) }))),
            h('tbody', null, projectRows.map(function (row) {
              var budget = config.budgets && config.budgets.projects ? config.budgets.projects[row.projectId] : null
              var ratio = budget && row.costCNY !== null ? row.costCNY / budget : null
              return h('tr', { key: row.projectId },
                h('td', null, h('b', null, row.projectName), h('div', { className: 'mh-note' }, sourceLabel(row.projectSource))),
                h('td', null, fmtNum(row.requests)),
                h('td', null, fmtCompact(row.totalTokens)),
                h('td', null, fmtMoney(row.costCNY, '未配置费率')),
                h('td', null, budget ? fmtMoney(budget) : '未设置'),
                h('td', null, ratio === null ? '—' : (ratio * 100).toFixed(1) + '%'),
                h('td', null, sourceLabel(row.projectSource)),
              )
            }))
          ) : h('div', { className: 'mh-empty' }, '暂无项目数据')
        ),
        h('section', { className: 'mh-card pad', style: { marginBottom: 16 } },
          h('div', { className: 'mh-sec-head' }, h('div', { className: 'mh-sec-title' }, '最近模型请求'), h('span', { className: 'mh-note' }, '只记录元数据，不保存聊天正文')),
          hasRecords ? h('div', { style: { overflowX: 'auto' } },
            h('table', { className: 'mh-table' },
              h('thead', null, h('tr', null, ['时间', '供应商 / 模型', '项目', '输入', '缓存读', '缓存写', '输出', '总 Token', '耗时', '单次费用', '状态'].map(function (label) { return h('th', { key: label }, label) }))),
              h('tbody', null, summary.recent.slice(0, 40).map(function (record) {
                return h('tr', { key: record.id },
                  h('td', null, fmtShortTime(record.at)),
                  h('td', null, h('div', null, record.model), h('div', { className: 'mh-mono' }, record.provider)),
                  h('td', null, record.projectName, h('div', { className: 'mh-note' }, record.projectSource === 'manual' ? '手动' : '推断')),
                  h('td', null, fmtNum(record.inputTokens)),
                  h('td', null, fmtNum(record.cacheReadTokens)),
                  h('td', null, fmtNum(record.cacheWriteTokens)),
                  h('td', null, fmtNum(record.outputTokens)),
                  h('td', null, fmtNum(record.totalTokens), h('div', { className: 'mh-note' }, record.usageSource === 'provider' ? '真实' : '不可用')),
                  h('td', null, record.latencyMs + ' ms'),
                  h('td', null, fmtMoney(record.costCNY, record.costReason || '未配置费率')),
                  h('td', null, pill(statusOf(record), statusLabel(record)))
                )
              }))
            )
          ) : h('div', { className: 'mh-empty' }, '暂无请求记录')
        ),
        h('section', { className: 'mh-card pad', style: { marginBottom: 16 } },
          h('div', { className: 'mh-sec-head' }, h('div', { className: 'mh-sec-title' }, '模型清单'), h('span', { className: 'mh-note' }, '能力未知的不猜测；密钥不在页面展示')),
          models && models.models && models.models.length ? h('div', { style: { overflowX: 'auto' } },
            h('table', { className: 'mh-table' },
              h('thead', null, h('tr', null, ['模型', '供应商', '接口类型', '启用', '最近状态', '平均延迟', '上下文', '工具', '视觉', '费率'].map(function (label) { return h('th', { key: label }, label) }))),
              h('tbody', null, models.models.map(function (model) {
                var price = model.price
                return h('tr', { key: model.provider + '/' + model.model },
                  h('td', null, model.name, h('div', { className: 'mh-mono' }, model.model)),
                  h('td', null, model.providerName),
                  h('td', null, model.apiType),
                  h('td', null, model.enabled ? '是' : '否'),
                  h('td', null, model.lastStatus ? pill(model.lastStatus === 'ok' ? 'ok' : model.lastStatus === 'aborted' ? 'na' : 'fail', model.lastStatus === 'ok' ? '成功' : model.lastStatus) : '无数据'),
                  h('td', null, model.avgLatencyMs !== null ? Math.round(model.avgLatencyMs) + ' ms' : '未知'),
                  h('td', null, model.contextWindow ? fmtCompact(model.contextWindow) : '未知'),
                  h('td', null, '未知'),
                  h('td', null, model.supportsVision === true ? '支持' : model.supportsVision === false ? '不支持' : '未知'),
                  h('td', null, price ? (price.currency + ' 入' + price.inputPerM + '/出' + price.outputPerM) : '未配置')
                )
              }))
            )
          ) : h('div', { className: 'mh-empty' }, '模型清单加载中或当前没有已注册模型')
        ),
        h('div', { className: 'mh-grid' },
          h('section', { className: 'mh-card pad' },
            h('div', { className: 'mh-sec-head' }, h('div', { className: 'mh-sec-title' }, '模型推荐（不自动切换）')),
            (data.recommendation && data.recommendation.recommendations.length) ? data.recommendation.recommendations.map(function (item, index) {
              return h('div', { key: index, className: 'mh-warn-box' },
                h('b', null, item.title + ' · ' + item.model),
                h('div', { className: 'mh-note' }, item.evidence),
                h('div', { className: 'mh-note' }, item.note)
              )
            }) : h('div', { className: 'mh-empty' }, data.recommendation ? data.recommendation.note : '暂无建议')
          ),
          h('section', { className: 'mh-card pad' },
            h('div', { className: 'mh-sec-head' }, h('div', { className: 'mh-sec-title' }, 'Token 优化建议')),
            (data.optimization && data.optimization.suggestions.length) ? data.optimization.suggestions.map(function (item, index) {
              return h('div', { key: index, className: 'mh-warn-box' },
                h('b', null, item.title),
                h('div', { className: 'mh-note' }, item.evidence),
                h('div', { className: 'mh-note' }, '建议：' + item.action)
              )
            }) : h('div', { className: 'mh-empty' }, data.optimization ? data.optimization.note : '暂无建议')
          )
        ),
        h('section', { className: 'mh-card pad', style: { marginBottom: 16 } },
          h('div', { className: 'mh-sec-head' }, h('div', { className: 'mh-sec-title' }, '会话项目归属'), h('span', { className: 'mh-note' }, '手动归属优先，推断归属会标注')),
          (data.recentSessions || []).length ? h('div', null, data.recentSessions.slice(0, 12).map(function (session) {
            return h('div', { className: 'mh-hist', key: session.sessionId },
              h('span', null, fmtShortTime(session.lastAt)),
              h('span', null,
                h('div', null, session.sessionTitle || '(无标题)'),
                h('div', { className: 'mh-note' }, (session.cwd || 'cwd 未记录') + ' · ' + session.requests + ' 次请求')
              ),
              h('select', { className: 'mh-select', value: session.projectId, onChange: function (e) { assignProject(session.sessionId, e.target.value) } },
                (config.projects || []).map(function (project) { return h('option', { key: project.id, value: project.id }, project.name) })
              )
            )
          })) : h('div', { className: 'mh-empty' }, '暂无会话记录')
        ),
        h(SettingsSection, { config: config, reload: load, toast: showToast, onError: function (message) { setError(message) } }),
        h('section', { className: 'mh-card pad', style: { marginTop: 14 } },
          h('div', { className: 'mh-sec-head' }, h('div', { className: 'mh-sec-title' }, '数据管理'), h('span', { className: 'mh-note' }, '本地持久化；备份含统计元数据，不含聊天正文或密钥')),
          h('div', { className: 'mh-actions' },
            h('button', { className: 'mh-btn', onClick: backup }, '立即备份'),
            h('button', { className: 'mh-btn', onClick: function () { exportFile('json') } }, '导出全部 JSON'),
            h('button', { className: 'mh-btn', onClick: clearData }, '清空统计（需确认）')
          ),
          (data.backups || []).length ? h('div', { style: { marginTop: 10 } }, data.backups.map(function (name) {
            return h('div', { className: 'mh-hist', key: name },
              h('span', null, name),
              h('span', { className: 'mh-note' }, '本地备份'),
              h('button', { className: 'mh-btn', onClick: function () { restore(name) } }, '恢复')
            )
          })) : h('div', { className: 'mh-note', style: { marginTop: 8 } }, '暂无备份')
        ),
        toast ? h('div', { className: 'mh-toast' }, toast) : null
      )
    }

    function SidebarIcon(props) {
      var size = props.size || 16
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' },
        h('rect', { x: 3, y: 4, width: 18, height: 14, rx: 3 }),
        h('path', { d: 'M3 9h18' }),
        h('path', { d: 'M7 14h4' }),
        h('path', { d: 'M15 13v4' }),
        h('path', { d: 'M13 15h4' })
      )
    }

    function apply(ctx) {
      injectStyles()
      ctx.slots.inject('sidebar.panellist', function () {
        return ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 13,
          label: function () { return '模型与成本' },
        }, SidebarIcon)
      })
      ctx.slots.inject('main', function () {
        return ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
        }, ModelHubRoot)
      })
    }

    exports.apply = apply
    exports.inject = ['slots']
    return module.exports
  },
})

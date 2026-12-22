/* The One · Network Guardian — browser half.
 * Lazy-CJS bundle for the DSH module loader. Registers a left-sidebar entry
 * and a full main panel; talks to the host plugin over same-origin HTTP.
 */
window.__ModuleLoader__.load({
  id: 'the-one-network-guardian',
  factory: function (require) {
    var module = { exports: {} }
    var exports = module.exports
    var React = require('react')
    var h = React.createElement

    var PANEL_ID = 'network-guardian'
    var API = '/the-one-network-guardian'
    var STYLE_ID = 'the-one-network-guardian-style'

    var T = {
      ok: { text: '正常', color: 'var(--dsw-alias-state-success-primary, #17a673)', bg: 'rgba(23,166,115,.10)' },
      warn: { text: '注意', color: 'var(--dsw-alias-state-warn-primary, #d68b00)', bg: 'rgba(214,139,0,.10)' },
      fail: { text: '故障', color: 'var(--dsw-alias-state-error-primary, #d64545)', bg: 'rgba(214,69,69,.10)' },
      na: { text: '不适用', color: 'var(--dsw-alias-label-tertiary, #8a8f98)', bg: 'rgba(128,128,128,.10)' },
    }
    var OVERALL = {
      ok: { title: '网络与设备健康', text: '一切正常', tone: 'ok' },
      warn: { title: '网络与设备健康', text: '有需要关注的项', tone: 'warn' },
      fail: { title: '网络与设备健康', text: '存在故障', tone: 'fail' },
    }

    var CSS = [
      '.ng-root{height:100%;overflow:auto;padding:28px 36px 56px;color:var(--dsw-alias-label-primary,#1b1c1f);background:var(--dsw-alias-bg-base,#fff);font-size:14px;line-height:1.6;box-sizing:border-box}',
      '.ng-inner{max-width:1080px;margin:0 auto;display:flex;flex-direction:column;gap:18px}',
      '.ng-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap}',
      '.ng-title{font-size:22px;font-weight:650;margin:0 0 4px}',
      '.ng-sub{color:var(--dsw-alias-label-secondary,#5c6270);font-size:13px;display:flex;gap:14px;flex-wrap:wrap}',
      '.ng-actions{display:flex;gap:10px;flex-wrap:wrap}',
      '.ng-btn{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.14));background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#1b1c1f);border-radius:8px;padding:7px 12px;font-size:13px;cursor:pointer;transition:background .15s}',
      '.ng-btn:hover{background:var(--dsw-alias-bg-layer-2,#f4f5f7)}',
      '.ng-btn:disabled{opacity:.5;cursor:default}',
      '.ng-btn.primary{background:var(--dsw-alias-brand-primary,#4d6bfe);border-color:transparent;color:#fff}',
      '.ng-btn.primary:hover{filter:brightness(1.05)}',
      '.ng-pill{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:600}',
      '.ng-dot{width:8px;height:8px;border-radius:50%;display:inline-block;flex:none}',
      '.ng-card{border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.10));border-radius:14px;background:var(--dsw-alias-bg-layer-1,#fff);padding:16px 18px}',
      '.ng-banner{border-radius:12px;padding:12px 16px;display:flex;gap:10px;align-items:flex-start;border:1px solid transparent;font-size:13px}',
      '.ng-banner.warn{background:rgba(214,139,0,.08);border-color:rgba(214,139,0,.25)}',
      '.ng-banner.fail{background:rgba(214,69,69,.08);border-color:rgba(214,69,69,.25)}',
      '.ng-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(330px,1fr));gap:14px}',
      '.ng-layer{display:flex;flex-direction:column;gap:8px}',
      '.ng-layer-head{display:flex;align-items:center;gap:10px;justify-content:space-between}',
      '.ng-layer-title{display:flex;align-items:center;gap:9px;font-weight:600;font-size:15px}',
      '.ng-lat{font-size:12px;color:var(--dsw-alias-label-tertiary,#8a8f98);font-variant-numeric:tabular-nums}',
      '.ng-summary{color:var(--dsw-alias-label-secondary,#5c6270);font-size:13px}',
      '.ng-details{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:5px;border-top:1px dashed var(--dsw-alias-border-l2,rgba(0,0,0,.12));padding-top:9px;margin-top:2px}',
      '.ng-detail{display:flex;gap:10px;align-items:baseline;font-size:12.5px;color:var(--dsw-alias-label-secondary,#5c6270)}',
      '.ng-detail b{font-weight:500;color:var(--dsw-alias-label-primary,#1b1c1f);min-width:86px;flex:none}',
      '.ng-detail span{overflow-wrap:anywhere}',
      '.ng-tips{display:flex;flex-direction:column;gap:4px;font-size:12.5px;color:var(--dsw-alias-state-warn-primary,#b77a00);background:rgba(214,139,0,.06);border-radius:8px;padding:8px 10px}',
      '.ng-more{background:none;border:none;color:var(--dsw-alias-brand-primary,#4d6bfe);font-size:12.5px;cursor:pointer;padding:0;text-align:left}',
      '.ng-settings{display:grid;gap:14px}',
      '.ng-row{display:flex;gap:14px;align-items:center;justify-content:space-between;flex-wrap:wrap}',
      '.ng-field{display:flex;flex-direction:column;gap:5px;font-size:12.5px;color:var(--dsw-alias-label-secondary,#5c6270);flex:1;min-width:240px}',
      '.ng-input, .ng-select, .ng-area{border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.14));border-radius:8px;background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#1b1c1f);padding:7px 10px;font-size:13px;font-family:inherit;box-sizing:border-box;width:100%}',
      '.ng-area{min-height:64px;resize:vertical;font-family:ui-monospace,Consolas,monospace;font-size:12.5px}',
      '.ng-switch{width:38px;height:22px;border-radius:999px;border:none;background:rgba(128,128,128,.35);position:relative;cursor:pointer;flex:none}',
      '.ng-switch.on{background:var(--dsw-alias-brand-primary,#4d6bfe)}',
      '.ng-switch i{position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:#fff;transition:left .15s;display:block}',
      '.ng-switch.on i{left:18px}',
      '.ng-history{display:flex;flex-direction:column;gap:1px}',
      '.ng-hist{display:grid;grid-template-columns:170px 1fr 90px;gap:12px;font-size:12.5px;color:var(--dsw-alias-label-secondary,#5c6270);padding:7px 2px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.06));cursor:pointer;background:none;border-left:none;border-right:none;border-top:none;text-align:left;width:100%;font-family:inherit}',
      '.ng-hist:hover{background:var(--dsw-alias-bg-layer-2,#f4f5f7)}',
      '.ng-hist:last-child{border-bottom:none}',
      '.ng-hist .ng-pill{justify-self:start}',
      '.ng-empty{color:var(--dsw-alias-label-tertiary,#8a8f98);font-size:13px;padding:8px 0}',
      '.ng-note{font-size:12px;color:var(--dsw-alias-label-tertiary,#8a8f98)}',
      '.ng-toast{position:sticky;bottom:16px;align-self:flex-end;background:rgba(20,22,26,.88);color:#fff;border-radius:8px;padding:8px 14px;font-size:12.5px}',
      '.ng-spin{display:inline-block;width:13px;height:13px;border:2px solid rgba(255,255,255,.35);border-top-color:#fff;border-radius:50%;animation:ngspin .8s linear infinite}',
      '@keyframes ngspin{to{transform:rotate(360deg)}}',
    ].join('\n')

    function injectStyles() {
      if (document.getElementById(STYLE_ID)) return
      var tag = document.createElement('style')
      tag.id = STYLE_ID
      tag.textContent = CSS
      document.head.appendChild(tag)
    }

    async function api(path, options) {
      var res = await fetch(API + path, Object.assign({ credentials: 'same-origin' }, options || {}))
      var type = res.headers.get('content-type') || ''
      if (type.indexOf('application/json') >= 0) {
        var data = await res.json()
        if (!res.ok) throw new Error(data && data.error ? data.error : 'HTTP ' + res.status)
        return data
      }
      var text = await res.text()
      if (!res.ok) throw new Error(text || 'HTTP ' + res.status)
      return text
    }

    function tone(status) {
      return T[status] || T.na
    }

    function pill(status, label) {
      var t = tone(status)
      return h('span', { className: 'ng-pill', style: { color: t.color, background: t.bg } },
        h('i', { className: 'ng-dot', style: { background: t.color } }),
        label || t.text)
    }

    function fmtTime(ms) {
      if (!ms) return '—'
      try {
        return new Date(ms).toLocaleString('zh-CN', { hour12: false })
      } catch (e) {
        return String(ms)
      }
    }

    function SidebarIcon(props) {
      var size = props && props.size ? props.size : 20
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
        h('circle', { cx: 12, cy: 12, r: 8.2 }),
        h('path', { d: 'M3.8 12h16.4M12 3.8c2.4 2.6 2.4 13.8 0 16.4M12 3.8c-2.4 2.6-2.4 13.8 0 16.4' })
      )
    }

    function LayerCard(props) {
      var layer = props.layer
      var [open, setOpen] = React.useState(false)
      var t = tone(layer.status)
      var details = layer.details || []
      var suggestions = layer.suggestions || []
      return h('section', { className: 'ng-card ng-layer' },
        h('div', { className: 'ng-layer-head' },
          h('div', { className: 'ng-layer-title' },
            h('i', { className: 'ng-dot', style: { background: t.color } }),
            h('span', null, layer.id + ' · ' + layer.title)
          ),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
            layer.latencyMs != null ? h('span', { className: 'ng-lat' }, layer.latencyMs + ' ms') : null,
            pill(layer.status)
          )
        ),
        h('div', { className: 'ng-summary' }, layer.summary || '—'),
        suggestions.length ? h('div', { className: 'ng-tips' }, suggestions.slice(0, 4).map(function (tip, i) {
          return h('div', { key: i }, '建议：' + tip)
        })) : null,
        details.length ? h('div', null,
          open ? h('ul', { className: 'ng-details' }, details.map(function (item, i) {
            return h('li', { key: i, className: 'ng-detail' },
              h('b', null, item.label),
              h('span', null, item.value)
            )
          })) : null,
          h('button', { className: 'ng-more', onClick: function () { setOpen(!open) } },
            open ? '收起详情' : '查看详情（' + details.length + '）')
        ) : null
      )
    }

    function HistRow(props) {
      var item = props.item
      return h('button', { className: 'ng-hist', onClick: props.onOpen, title: '查看当时的完整诊断' },
        h('span', null, fmtTime(item.at)),
        h('span', null, pill(item.overall)),
        h('span', null, item.durationMs + ' ms')
      )
    }

    function NetworkPage() {
      var [state, setState] = React.useState(null)
      var [error, setError] = React.useState('')
      var [running, setRunning] = React.useState(false)
      var [toast, setToast] = React.useState('')
      var [settingsOpen, setSettingsOpen] = React.useState(false)
      var [draft, setDraft] = React.useState(null)
      var [saving, setSaving] = React.useState(false)
      var [selected, setSelected] = React.useState(null)
      var [detailLoading, setDetailLoading] = React.useState(false)

      function load() {
        return api('/state').then(function (data) {
          setState(data)
          setError('')
          if (data.config) {
            setDraft(function (prev) { return prev || serializeConfig(data.config) })
          }
        }).catch(function (e) {
          setError(e && e.message ? e.message : String(e))
        })
      }

      React.useEffect(function () {
        load()
        var timer = setInterval(function () { load() }, 15000)
        return function () { clearInterval(timer) }
      }, [])

      function run() {
        if (running) return
        setRunning(true)
        setError('')
        api('/run', { method: 'POST' }).then(function () {
          return load()
        }).then(function () {
          setToast('检测完成')
          setTimeout(function () { setToast('') }, 2200)
        }).catch(function (e) {
          setError(e && e.message ? e.message : String(e))
        }).finally(function () {
          setRunning(false)
        })
      }

      function copyReport() {
        copyReportById(latest && latest.id)
      }

      function copyReportById(id) {
        var path = '/report' + (id ? '?id=' + encodeURIComponent(id) : '')
        api(path, { method: 'GET' }).then(function (text) {
          var done = function () {
            setToast('脱敏报告已复制')
            setTimeout(function () { setToast('') }, 2200)
          }
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text, done) })
          } else {
            fallbackCopy(text, done)
          }
        }).catch(function (e) {
          setError(e && e.message ? e.message : String(e))
        })
      }

      function exportReport(id) {
        var target = id || (selected && selected.id) || (latest && latest.id)
        api('/report' + (target ? '?id=' + encodeURIComponent(target) : ''), { method: 'GET' }).then(function (text) {
          var blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
          var url = URL.createObjectURL(blob)
          var a = document.createElement('a')
          a.href = url
          a.download = 'network-guardian-report-' + new Date().toISOString().replace(/[:.]/g, '-') + '.txt'
          document.body.appendChild(a)
          a.click()
          a.remove()
          setTimeout(function () { URL.revokeObjectURL(url) }, 3000)
          setToast('脱敏报告已导出')
          setTimeout(function () { setToast('') }, 2200)
        }).catch(function (e) {
          setError(e && e.message ? e.message : String(e))
        })
      }

      function openHistory(item) {
        if (!item || !item.id) return
        setDetailLoading(true)
        api('/history/item?id=' + encodeURIComponent(item.id), { method: 'GET' }).then(function (data) {
          setSelected(data.report)
        }).catch(function (e) {
          setError(e && e.message ? e.message : String(e))
        }).finally(function () {
          setDetailLoading(false)
        })
      }

      function clearHistory() {
        if (!window.confirm('确定清空所有历史检测记录？此操作不可撤销（最近一次结果仍保留）。')) return
        api('/history/clear', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ confirm: true }),
        }).then(function () {
          setSelected(null)
          setToast('历史记录已清空')
          setTimeout(function () { setToast('') }, 2200)
          return load()
        }).catch(function (e) {
          setError(e && e.message ? e.message : String(e))
        })
      }

      function failureText(report) {
        if (!report || !Array.isArray(report.layers)) return ''
        var lines = ['The One · Network Guardian — 故障诊断', '时间: ' + fmtTime(report.finishedAt), '总体: ' + report.overall, '']
        report.layers.forEach(function (layer) {
          if (layer.status !== 'fail' && layer.status !== 'warn') return
          lines.push('[' + layer.id + '] ' + layer.title + ' — ' + tone(layer.status).text + (layer.latencyMs == null ? '' : ' (' + layer.latencyMs + 'ms)'))
          if (layer.errorCode) lines.push('错误代码: ' + layer.errorCode)
          lines.push('摘要: ' + layer.summary)
          ;(layer.impact || []).forEach(function (impact) { lines.push('影响: ' + impact) })
          ;(layer.details || []).forEach(function (item) { lines.push('- ' + item.label + ': ' + item.value) })
          ;(layer.suggestions || []).forEach(function (tip) { lines.push('建议: ' + tip) })
          lines.push('')
        })
        return lines.join('\n')
      }

      function copyFailure() {
        var text = failureText(latest)
        if (!text) return
        var done = function () {
          setToast('故障诊断已复制')
          setTimeout(function () { setToast('') }, 2200)
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text, done) })
        } else {
          fallbackCopy(text, done)
        }
      }

      function fallbackCopy(text, done) {
        var ta = document.createElement('textarea')
        ta.value = text
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        try { document.execCommand('copy'); done() } catch (e) { setError('复制失败，请手动选择报告文本') }
        ta.remove()
      }

      function saveSettings() {
        if (!draft) return
        setSaving(true)
        setError('')
        api('/config', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(parseConfig(draft)),
        }).then(function (data) {
          setState(function (prev) { return prev ? Object.assign({}, prev, { config: data.config }) : prev })
          setToast('设置已保存')
          setTimeout(function () { setToast('') }, 2200)
          return load()
        }).catch(function (e) {
          setError(e && e.message ? e.message : String(e))
        }).finally(function () {
          setSaving(false)
        })
      }

      var latest = state && state.latest ? state.latest : null
      var config = state && state.config ? state.config : null
      var overall = latest && latest.overall ? latest.overall : null
      var o = overall && OVERALL[overall] ? OVERALL[overall] : null
      var layers = latest && Array.isArray(latest.layers) ? latest.layers : []

      return h('div', { className: 'ng-root' },
        h('div', { className: 'ng-inner' },
          h('header', { className: 'ng-head' },
            h('div', null,
              h('h1', { className: 'ng-title' }, '网络与设备'),
              h('div', { className: 'ng-sub' },
                o ? h('span', { style: { color: tone(o.tone).color, fontWeight: 600 } }, '总体：' + o.text) : h('span', null, '尚未检测'),
                h('span', null, '最近检测：' + fmtTime(state && state.lastCheckedAt)),
                config ? h('span', null, config.autoCheck ? '自动检查：每 ' + config.intervalMinutes + ' 分钟' : '自动检查：关闭') : null,
                config && config.autoCheck && state && state.nextCheckAt ? h('span', null, '下次自动检查：' + fmtTime(state.nextCheckAt)) : null
              )
            ),
            h('div', { className: 'ng-actions' },
              h('button', { className: 'ng-btn', onClick: function () { exportReport() }, disabled: !latest }, '导出报告'),
              h('button', { className: 'ng-btn', onClick: copyReport, disabled: !latest }, '复制报告'),
              h('button', { className: 'ng-btn primary', onClick: run, disabled: running || (state && state.running) },
                running || (state && state.running) ? h('i', { className: 'ng-spin' }) : null,
                running ? '检测中…' : '重新检测'
              )
            )
          ),

          error ? h('div', { className: 'ng-banner fail' }, '请求失败：' + error) : null,
          latest && latest.error ? h('div', { className: 'ng-banner fail' }, '上次检测异常：' + latest.error) : null,
          latest && overall !== 'ok' ? h('div', { className: 'ng-banner ' + (overall === 'fail' ? 'fail' : 'warn') },
            h('div', { style: { flex: 1 } },
              h('b', null, overall === 'fail' ? '检测到故障' : '检测到需要注意的项'),
              h('div', { className: 'ng-note' }, '请查看下方各层建议。本插件只给出建议，不会自动修改系统代理、DNS、防火墙或 SSH 配置。')
            ),
            h('button', { className: 'ng-btn', onClick: copyFailure }, '复制故障诊断')
          ) : null,

          h('div', { className: 'ng-grid' },
            layers.length ? layers.map(function (layer) {
              return h(LayerCard, { key: layer.id, layer: layer })
            }) : h('div', { className: 'ng-card ng-empty' }, '还没有检测结果，点击右上角「重新检测」。')
          ),

          h('section', { className: 'ng-card' },
            h('div', { className: 'ng-layer-head', style: { marginBottom: settingsOpen ? 14 : 0 } },
              h('div', { className: 'ng-layer-title' }, '检查设置'),
              h('button', { className: 'ng-btn', onClick: function () { setSettingsOpen(!settingsOpen) } },
                settingsOpen ? '收起' : '展开')
            ),
            settingsOpen && draft ? h('div', { className: 'ng-settings' },
              h('div', { className: 'ng-row' },
                h('div', { className: 'ng-field' }, h('span', null, '自动定时检查'), h('span', { className: 'ng-note' }, '定时在后台运行，失败会写入日志并显示在界面。')),
                h('button', {
                  className: 'ng-switch' + (draft.autoCheck ? ' on' : ''),
                  onClick: function () { setDraft(Object.assign({}, draft, { autoCheck: !draft.autoCheck })) },
                  'aria-pressed': draft.autoCheck,
                }, h('i', null))
              ),
              h('div', { className: 'ng-row' },
                h('label', { className: 'ng-field' }, h('span', null, '检查间隔'),
                  h('select', {
                    className: 'ng-select', value: String(draft.intervalMinutes),
                    onChange: function (e) { setDraft(Object.assign({}, draft, { intervalMinutes: Number(e.target.value) })) },
                  }, [1, 5, 15, 30, 60, 120].map(function (value) {
                    return h('option', { key: value, value: String(value) }, value + ' 分钟')
                  }))
                ),
                h('label', { className: 'ng-field' }, h('span', null, 'Mesh 设备名（Tailscale，可选）'),
                  h('input', { className: 'ng-input', value: draft.meshPeer, placeholder: '例如 my-laptop',
                    onChange: function (e) { setDraft(Object.assign({}, draft, { meshPeer: e.target.value })) } })
                )
              ),
              h('label', { className: 'ng-field' }, h('span', null, 'API 服务（DSH 模型凭据自动使用；自定义目标每行：名称|URL[|TOKEN_ENV]）'),
                h('textarea', { className: 'ng-area', value: draft.apiTargets, placeholder: 'DeepSeek API|https://api.deepseek.com|DEEPSEEK_API_KEY',
                  onChange: function (e) { setDraft(Object.assign({}, draft, { apiTargets: e.target.value })) } })
              ),
              h('label', { className: 'ng-field' }, h('span', null, 'DNS 检测域名（每行一个）'),
                h('textarea', { className: 'ng-area', value: draft.dnsDomains,
                  onChange: function (e) { setDraft(Object.assign({}, draft, { dnsDomains: e.target.value })) } })
              ),
              h('div', { className: 'ng-row' },
                h('div', { className: 'ng-field' }, h('span', null, 'SSH 目标检查'), h('span', { className: 'ng-note' }, '读取 ~/.ssh/config 中的 Host 别名，仅做 TCP 连通性检查。')),
                h('button', {
                  className: 'ng-switch' + (draft.sshEnabled ? ' on' : ''),
                  onClick: function () { setDraft(Object.assign({}, draft, { sshEnabled: !draft.sshEnabled })) },
                  'aria-pressed': draft.sshEnabled,
                }, h('i', null))
              ),
              h('div', { className: 'ng-row' },
                h('span', { className: 'ng-note' }, '配置保存在 ~/.dsh/the-one-network-guardian/config.json'),
                h('button', { className: 'ng-btn primary', onClick: saveSettings, disabled: saving }, saving ? '保存中…' : '保存设置')
              )
            ) : null
          ),

          h('section', { className: 'ng-card' },
            h('div', { className: 'ng-layer-head', style: { marginBottom: 8 } },
              h('div', { className: 'ng-layer-title' }, '历史检测'),
              h('div', { style: { display: 'flex', gap: 10, alignItems: 'center' } },
                h('span', { className: 'ng-note' }, state && state.history ? '最近 ' + Math.min(10, state.history.length) + ' 次' : ''),
                h('button', { className: 'ng-btn', onClick: function () { exportReport(selected && selected.id) }, disabled: !selected && !latest }, '导出' + (selected ? '该次' : '最近') + '报告'),
                h('button', { className: 'ng-btn', onClick: clearHistory, disabled: !(state && state.history && state.history.length) }, '清空历史')
              )
            ),
            state && state.history && state.history.length
              ? h('div', { className: 'ng-history' }, state.history.slice(0, 10).map(function (item) {
                return h(HistRow, { key: item.id || item.at, item: item, onOpen: function () { openHistory(item) } })
              }))
              : h('div', { className: 'ng-empty' }, '暂无历史记录'),
            detailLoading ? h('div', { className: 'ng-empty' }, '正在读取历史详情…') : null,
            selected ? h('div', { style: { marginTop: 14, borderTop: '1px dashed var(--dsw-alias-border-l2,rgba(0,0,0,.12))', paddingTop: 14 } },
              h('div', { className: 'ng-layer-head', style: { marginBottom: 8 } },
                h('div', null,
                  h('div', { className: 'ng-layer-title' }, '历史详情 · ' + fmtTime(selected.finishedAt)),
                  h('div', { className: 'ng-note' }, '总体 ' + tone(selected.overall).text + '，耗时 ' + selected.durationMs + ' ms（此快照不会随当前状态改变）')
                ),
                h('div', { style: { display: 'flex', gap: 8 } },
                  h('button', { className: 'ng-btn', onClick: function () { copyReportById(selected.id) } }, '复制该次报告'),
                  h('button', { className: 'ng-btn', onClick: function () { setSelected(null) } }, '关闭')
                )
              ),
              h('div', { className: 'ng-grid' }, (selected.layers || []).map(function (layer) {
                var t = tone(layer.status)
                return h('div', { key: layer.id, className: 'ng-card', style: { padding: '12px 14px' } },
                  h('div', { className: 'ng-layer-head' },
                    h('div', { className: 'ng-layer-title' },
                      h('i', { className: 'ng-dot', style: { background: t.color } }),
                      h('span', null, layer.id + ' · ' + layer.title)
                    ),
                    h('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
                      layer.latencyMs != null ? h('span', { className: 'ng-lat' }, layer.latencyMs + ' ms') : null,
                      pill(layer.status)
                    )
                  ),
                  h('div', { className: 'ng-summary' }, layer.summary),
                  layer.errorCode ? h('div', { className: 'ng-note' }, '错误代码：' + layer.errorCode) : null,
                  (layer.impact || []).length ? h('div', { className: 'ng-note' }, '影响：' + layer.impact.join('；')) : null,
                  (layer.suggestions || []).length ? h('div', { className: 'ng-tips' }, layer.suggestions.slice(0, 3).map(function (tip, i) {
                    return h('div', { key: i }, '建议：' + tip)
                  })) : null
                )
              }))
            ) : null
          )
        ),
        toast ? h('div', { className: 'ng-toast' }, toast) : null
      )
    }

    function serializeConfig(config) {
      return {
        autoCheck: config.autoCheck,
        intervalMinutes: config.intervalMinutes,
        meshPeer: config.meshPeer || '',
        sshEnabled: config.sshEnabled,
        apiTargets: (config.apiTargets || []).map(function (item) {
          return item.label + '|' + item.url + (item.tokenEnv ? '|' + item.tokenEnv : '')
        }).join('\n'),
        dnsDomains: (config.dnsDomains || []).join('\n'),
      }
    }

    function parseConfig(draft) {
      var targets = String(draft.apiTargets || '').split('\n').map(function (line) {
        var parts = line.split('|').map(function (part) { return part.trim() })
        if (parts.length < 2) return { label: 'API', url: line.trim() }
        var target = { label: parts[0] || 'API', url: parts[1] }
        if (parts[2]) target.tokenEnv = parts[2]
        return target
      }).filter(function (item) { return /^https?:\/\//.test(item.url) })
      var domains = String(draft.dnsDomains || '').split('\n').map(function (line) { return line.trim() }).filter(Boolean)
      return {
        autoCheck: !!draft.autoCheck,
        intervalMinutes: Number(draft.intervalMinutes) || 30,
        meshPeer: draft.meshPeer || '',
        sshEnabled: !!draft.sshEnabled,
        apiTargets: targets,
        dnsDomains: domains,
      }
    }

    function apply(ctx) {
      injectStyles()
      ctx.slots.inject('sidebar.panellist', function () {
        return ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 12,
          label: function () { return '网络与设备' },
        }, SidebarIcon)
      })
      ctx.slots.inject('main', function () {
        return ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
        }, NetworkPage)
      })
    }

    exports.apply = apply
    exports.inject = ['slots']
    return module.exports
  },
})

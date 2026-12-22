window.__ModuleLoader__.load({
  id: 'the-one-memory-core',
  factory: function (require) {
    var module = { exports: {} }
    var exports = module.exports
    var React = require('react')
    var h = React.createElement
    var PANEL_ID = 'memory-core'
    var API = '/the-one-memory-core'

    function injectStyles() {
      if (document.querySelector('style[data-plugin-css="the-one-memory-core"]')) return
      var css = [
        '.mc-root{height:100%;overflow:auto;padding:26px 30px 60px;box-sizing:border-box;color:var(--dsw-alias-label-primary,#1f2430);font-size:13px;line-height:1.55}',
        '.mc-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap;margin-bottom:16px}',
        '.mc-title{font-size:22px;font-weight:650;margin:0 0 5px;letter-spacing:.2px}',
        '.mc-sub{display:flex;gap:14px;flex-wrap:wrap;color:var(--dsw-alias-label-secondary,#5c6270);font-size:12px}',
        '.mc-actions{display:flex;gap:8px;flex-wrap:wrap}',
        '.mc-btn{border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12));background:var(--dsw-alias-bg-layer-1,#fff);color:inherit;border-radius:8px;padding:6px 11px;font:inherit;font-size:12px;cursor:pointer;white-space:nowrap}',
        '.mc-btn:hover{background:var(--dsw-alias-bg-layer-2,#f4f5f7)}',
        '.mc-btn.primary{background:var(--dsw-alias-state-success-primary,#1f9d63);border-color:transparent;color:#fff}',
        '.mc-btn.danger{color:#b23b3b;border-color:rgba(178,59,59,.3)}',
        '.mc-btn:disabled{opacity:.45;cursor:not-allowed}',
        '.mc-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08));padding-bottom:7px}',
        '.mc-tab{border:none;background:none;color:var(--dsw-alias-label-secondary,#5c6270);padding:6px 10px;border-radius:6px;cursor:pointer;font:inherit}',
        '.mc-tab.active{background:var(--dsw-alias-bg-layer-2,#eef0f3);color:var(--dsw-alias-label-primary,#1f2430);font-weight:600}',
        '.mc-cards{display:grid;grid-template-columns:repeat(6,minmax(130px,1fr));gap:11px;margin-bottom:15px}',
        '.mc-card{background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08));border-radius:12px;padding:13px 15px;box-shadow:0 1px 2px rgba(0,0,0,.03)}',
        '.mc-card .k{font-size:11.5px;color:var(--dsw-alias-label-secondary,#5c6270);margin-bottom:5px}',
        '.mc-card .v{font-size:20px;font-weight:650}',
        '.mc-card .n{font-size:11px;color:var(--dsw-alias-label-tertiary,#858b98);margin-top:3px}',
        '.mc-card.pad{padding:15px 17px}',
        '.mc-grid{display:grid;grid-template-columns:repeat(2,minmax(300px,1fr));gap:13px;margin-bottom:14px}',
        '.mc-sec-head{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:9px}',
        '.mc-sec-title{font-size:14px;font-weight:620}',
        '.mc-note{font-size:11.5px;color:var(--dsw-alias-label-secondary,#5c6270)}',
        '.mc-empty{padding:20px 8px;text-align:center;color:var(--dsw-alias-label-tertiary,#858b98);font-size:12.5px}',
        '.mc-banner{border-radius:9px;padding:9px 12px;margin-bottom:12px;font-size:12px;border:1px solid transparent}',
        '.mc-banner.warn{background:rgba(183,121,31,.09);border-color:rgba(183,121,31,.22)}',
        '.mc-banner.info{background:rgba(59,110,165,.07);border-color:rgba(59,110,165,.18)}',
        '.mc-banner.fail{background:rgba(178,59,59,.08);border-color:rgba(178,59,59,.22)}',
        '.mc-mem{border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08));border-radius:10px;padding:11px 13px;margin-bottom:9px;background:var(--dsw-alias-bg-layer-1,#fff)}',
        '.mc-mem .top{display:flex;justify-content:space-between;gap:10px;align-items:flex-start;margin-bottom:4px}',
        '.mc-mem .title{font-weight:600;font-size:12.5px}',
        '.mc-pill{display:inline-flex;align-items:center;border-radius:999px;padding:1px 7px;font-size:11px;white-space:nowrap}',
        '.mc-meta{display:flex;gap:8px;flex-wrap:wrap;color:var(--dsw-alias-label-tertiary,#858b98);font-size:11px;margin-top:6px}',
        '.mc-source{font-size:11px;color:var(--dsw-alias-label-secondary,#5c6270);margin-top:5px;word-break:break-all}',
        '.mc-filters{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08));border-radius:9px;padding:9px 11px}',
        '.mc-input,.mc-select,.mc-area{border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.14));border-radius:7px;background:var(--dsw-alias-bg-layer-1,#fff);color:inherit;font:inherit;font-size:12px;padding:6px 8px;min-width:120px}',
        '.mc-area{width:100%;min-height:90px;box-sizing:border-box;resize:vertical}',
        '.mc-row{display:grid;grid-template-columns:repeat(2,minmax(200px,1fr));gap:10px}',
        '.mc-field{display:flex;flex-direction:column;gap:4px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#5c6270)}',
        '.mc-table{width:100%;border-collapse:collapse;font-size:12px}',
        '.mc-table th{text-align:left;padding:6px 8px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08));color:var(--dsw-alias-label-secondary,#5c6270);font-weight:600}',
        '.mc-table td{padding:6px 8px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.05));vertical-align:top}',
        '.mc-tag{font-size:10.5px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12));border-radius:4px;padding:0 5px;color:var(--dsw-alias-label-secondary,#5c6270)}',
        '.mc-proj{display:grid;grid-template-columns:repeat(3,minmax(180px,1fr));gap:11px}',
        '.mc-toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);background:rgba(20,24,32,.92);color:#fff;padding:9px 16px;border-radius:8px;font-size:12.5px;z-index:999999}',
        '.mc-pre{white-space:pre-wrap;word-break:break-word;background:var(--dsw-alias-bg-layer-2,#f5f6f8);border-radius:8px;padding:10px;max-height:260px;overflow:auto;font-size:11.5px;line-height:1.6}',
        '.mc-badge{display:inline-flex;gap:4px;align-items:center;font-size:11.5px;color:var(--dsw-alias-label-secondary,#5c6270)}',
        '@media(max-width:1500px){.mc-cards{grid-template-columns:repeat(3,minmax(140px,1fr))}.mc-proj{grid-template-columns:repeat(2,minmax(180px,1fr))}}',
        '@media(max-width:1100px){.mc-grid{grid-template-columns:1fr}.mc-cards{grid-template-columns:repeat(2,minmax(140px,1fr))}.mc-proj{grid-template-columns:1fr}}',
      ].join('\n')
      var style = document.createElement('style')
      style.setAttribute('data-plugin-css', 'the-one-memory-core')
      style.textContent = css
      document.head.appendChild(style)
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
    function fmtTime(ms) { return ms ? new Date(ms).toLocaleString('zh-CN', { hour12: false }) : '—' }
    function fmtShort(ms) { return ms ? new Date(ms).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '—' }
    function esc(text) { return String(text || '').replace(/[&<>]/g, function (ch) { return ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : '&gt;' }) }

    function statusPill(status) {
      var map = {
        active: ['启用', 'rgba(31,157,99,.12)', '#1f9d63'],
        candidate: ['候选', 'rgba(183,121,31,.13)', '#a86b12'],
        archived: ['归档', 'rgba(133,139,152,.13)', '#6b7280'],
        deleted: ['已删除', 'rgba(178,59,59,.1)', '#b23b3b'],
      }
      var item = map[status] || map.archived
      return h('span', { className: 'mc-pill', style: { background: item[1], color: item[2] } }, item[0])
    }
    function scopeText(scope) {
      return { user: '用户', project: '项目', session: '会话', experience: '经验' }[scope] || scope
    }
    function typeText(type) {
      return { goal: '目标', preference: '偏好', environment: '环境', habit: '习惯', decision: '决策', project: '项目', experience: '经验', note: '笔记', summary: '摘要' }[type] || type
    }

    function MemoryItem(props) {
      var memory = props.memory
      var [expanded, setExpanded] = React.useState(false)
      return h('div', { className: 'mc-mem' },
        h('div', { className: 'top' },
          h('div', null,
            h('div', { className: 'title' }, memory.title || memory.content.slice(0, 40)),
            h('div', { style: { marginTop: 4 } }, h('span', { className: 'mc-note' }, memory.content.slice(0, expanded ? 4000 : 140) + (!expanded && memory.content.length > 140 ? '…' : '')))
          ),
          h('div', { style: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' } },
            statusPill(memory.status),
            memory.pinned ? h('span', { className: 'mc-tag' }, '置顶') : null,
            h('span', { className: 'mc-tag' }, scopeText(memory.scope)),
            h('span', { className: 'mc-tag' }, typeText(memory.type))
          )
        ),
        h('div', { className: 'mc-meta' },
          h('span', null, '可信度 ' + Math.round((memory.confidence || 0) * 100) + '%'),
          h('span', null, memory.verified ? '已验证' : '未验证'),
          h('span', null, fmtShort(memory.updatedAt)),
          memory.projectId ? h('span', null, '项目：' + memory.projectId) : null,
          memory.seenCount > 1 ? h('span', null, '出现 ' + memory.seenCount + ' 次') : null
        ),
        h('div', { className: 'mc-source' }, '来源：' + (memory.source?.kind || 'unknown') + (memory.source?.path ? ' · ' + memory.source.path : '') + (memory.source?.sessionId ? ' · ' + memory.source.sessionId : '')),
        h('div', { className: 'mc-actions', style: { marginTop: 8 } },
          memory.content.length > 140 ? h('button', { className: 'mc-btn', onClick: function () { setExpanded(!expanded) } }, expanded ? '收起' : '展开') : null,
          memory.status === 'candidate' ? h('button', { className: 'mc-btn primary', onClick: function () { props.onAction(memory, 'approve') } }, '确认启用') : null,
          h('button', { className: 'mc-btn', onClick: function () { props.onEdit(memory) } }, '编辑'),
          h('button', { className: 'mc-btn', onClick: function () { props.onAction(memory, memory.pinned ? 'unpin' : 'pin') } }, memory.pinned ? '取消置顶' : '置顶'),
          memory.status !== 'archived' && memory.status !== 'deleted' ? h('button', { className: 'mc-btn', onClick: function () { props.onAction(memory, 'archive') } }, '归档') : null,
          h('button', { className: 'mc-btn danger', onClick: function () { if (window.confirm('删除这条记忆？内容会从主数据和本地备份中清理，仅审计日志保留 ID；可先导出/备份。')) props.onAction(memory, 'delete') } }, '删除')
        )
      )
    }

    function MemoryCorePage() {
      var [data, setData] = React.useState(null)
      var [tab, setTab] = React.useState('overview')
      var [error, setError] = React.useState('')
      var [toast, setToast] = React.useState('')
      var [query, setQuery] = React.useState('')
      var [filterScope, setFilterScope] = React.useState('')
      var [filterType, setFilterType] = React.useState('')
      var [filterProject, setFilterProject] = React.useState('')
      var [filterStatus, setFilterStatus] = React.useState('active')
      var [results, setResults] = React.useState([])
      var [modelHub, setModelHub] = React.useState(null)
      var [network, setNetwork] = React.useState(null)
      var [newMemory, setNewMemory] = React.useState({ title: '', content: '', type: 'note', scope: 'user', projectId: '' })
      var [summaryId, setSummaryId] = React.useState('')
      var [summary, setSummary] = React.useState(null)
      var [summaryCompare, setSummaryCompare] = React.useState(null)

      function showToast(text) { setToast(text); setTimeout(function () { setToast('') }, 2400) }
      function load() {
        api('/state').then(function (next) {
          setData(next)
          setError('')
          setSummaryId(function (previous) { return previous || next.lastSessionId || '' })
        }).catch(function (e) { setError(e.message) })
      }
      function search() {
        var params = []
        if (query) params.push('q=' + encodeURIComponent(query))
        if (filterScope) params.push('scope=' + encodeURIComponent(filterScope))
        if (filterType) params.push('type=' + encodeURIComponent(filterType))
        if (filterProject) params.push('project=' + encodeURIComponent(filterProject))
        if (filterStatus) params.push('status=' + encodeURIComponent(filterStatus))
        params.push('all=1')
        api('/memories?' + params.join('&')).then(function (result) { setResults(result.memories) }).catch(function (e) { setError(e.message) })
      }
      React.useEffect(function () {
        load()
        search()
        var timer = setInterval(load, 20000)
        return function () { clearInterval(timer) }
      }, [])
      React.useEffect(function () { search() }, [query, filterScope, filterType, filterProject, filterStatus])
      React.useEffect(function () {
        fetch('/the-one-model-hub/state', { credentials: 'same-origin' }).then(function (res) { return res.ok ? res.json() : null }).then(setModelHub).catch(function () { setModelHub(null) })
        fetch('/the-one-network-guardian/state', { credentials: 'same-origin' }).then(function (res) { return res.ok ? res.json() : null }).then(setNetwork).catch(function () { setNetwork(null) })
      }, [])

      function action(memory, name) {
        var body = { action: name, id: memory.id }
        if (name === 'delete') body.confirm = true
        api('/memories', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
          .then(function () { showToast('记忆已更新'); load(); search() }).catch(function (e) { setError(e.message) })
      }
      function editMemory(memory) {
        var content = window.prompt('编辑记忆内容（保存后会生成新的候选版本，不覆盖旧记录）：', memory.content)
        if (content === null) return
        api('/memories', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'update', id: memory.id, memory: { content: content, title: memory.title } }) })
          .then(function (result) { showToast(result.superseded ? '已生成新候选，旧版本保留归档' : '已更新'); load(); search() }).catch(function (e) { setError(e.message) })
      }
      function createMemory(approved) {
        if (!newMemory.content.trim()) return
        api('/memories', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'create', memory: newMemory, approved: approved }) })
          .then(function () { setNewMemory({ title: '', content: '', type: 'note', scope: 'user', projectId: '' }); showToast(approved ? '已保存并启用' : '已保存为候选'); load(); search() })
          .catch(function (e) { setError(e.message) })
      }
      function skillAction(candidate, actionName) {
        var body = { action: actionName, id: candidate.id }
        if (actionName === 'approve') { if (!window.confirm('将候选技能写入 ~/.dsh/skills 并启用？只会写入标准 SKILL.md，不执行任意代码。')) return; body.confirm = true }
        api('/skills', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
          .then(function () { showToast('技能操作完成'); load() }).catch(function (e) { setError(e.message) })
      }
      function generateSkill(memoryId) {
        api('/skills', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'candidate', memoryId: memoryId }) })
          .then(function () { showToast('已生成候选技能'); load() }).catch(function (e) { setError(e.message) })
      }
      function rollbackSkill(name) {
        if (!window.confirm('回滚技能到上一个 Memory Core 管理的版本？')) return
        api('/skills/ops', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'rollback', name: name }) })
          .then(function () { showToast('已回滚'); load() }).catch(function (e) { setError(e.message) })
      }
      function toggleSkill(name, disabled) {
        api('/skills/ops', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'toggle', name: name, disabled: disabled }) })
          .then(function () { showToast(disabled ? '已停用技能' : '已启用技能'); load() }).catch(function (e) { setError(e.message) })
      }
      function showSkillVersions(name) {
        api('/skills/versions?name=' + encodeURIComponent(name)).then(function (result) {
          var text = result.versions.length ? result.versions.map(function (item) { return 'v' + item.version + '  ' + fmtTime(item.at) + '  ' + item.lines + ' 行' + (item.current ? '  (当前)' : '') }).join('\n') : '没有 Memory Core 管理的版本'
          window.alert('技能版本：' + name + '\n\n' + text)
        }).catch(function (e) { setError(e.message) })
      }
      function summarize() {
        if (!summaryId.trim()) return
        api('/summary', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: summaryId.trim() }) })
          .then(function (result) { setSummary(result.summary); setSummaryCompare(result.comparison); showToast('已生成非破坏性摘要'); load() })
          .catch(function (e) { setError(e.message) })
      }
      function exportFile(format) {
        fetch(API + '/export?format=' + format, { credentials: 'same-origin' }).then(function (res) { return res.text() }).then(function (text) {
          var blob = new Blob([text], { type: 'application/json;charset=utf-8' })
          var url = URL.createObjectURL(blob)
          var a = document.createElement('a'); a.href = url; a.download = 'memory-core-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json'
          document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url) }, 2000)
          showToast('已导出')
        }).catch(function (e) { setError(e.message) })
      }
      function backup() {
        api('/backup', { method: 'POST' }).then(function (result) { showToast('已备份：' + result.backup); load() }).catch(function (e) { setError(e.message) })
      }
      function clearAll() {
        if (!window.confirm('清空 Memory Core 的记忆、候选技能、摘要与注入记录？会先自动备份。')) return
        api('/clear', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: true }) })
          .then(function () { showToast('已清空并备份'); load(); search() }).catch(function (e) { setError(e.message) })
      }
      function restoreBackup(name) {
        if (!window.confirm('用备份 ' + name + ' 覆盖当前 Memory Core 数据？')) return
        api('/backup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'restore', name: name, confirm: true }) })
          .then(function () { showToast('已从备份恢复'); load(); search() }).catch(function (e) { setError(e.message) })
      }
      function importMemoriesFile(event) {
        var file = event.target.files && event.target.files[0]
        if (!file) return
        file.text().then(function (text) {
          var parsed = JSON.parse(text)
          var memories = parsed.memories || (parsed.data && parsed.data.memories) || []
          if (!Array.isArray(memories) || !memories.length) throw new Error('文件中没有 memories')
          return api('/memories', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'import', confirm: true, memories: memories }) })
        }).then(function (result) { showToast('已导入 ' + result.imported + ' 条记忆（候选）'); load(); search() })
          .catch(function (e) { setError(e.message) })
        event.target.value = ''
      }
      function exportSkills() {
        fetch(API + '/export?format=skills', { credentials: 'same-origin' }).then(function (res) { return res.text() }).then(function (text) {
          var blob = new Blob([text], { type: 'application/json;charset=utf-8' })
          var url = URL.createObjectURL(blob); var a = document.createElement('a')
          a.href = url; a.download = 'memory-core-skills.json'; document.body.appendChild(a); a.click(); a.remove()
          setTimeout(function () { URL.revokeObjectURL(url) }, 2000); showToast('技能已导出')
        }).catch(function (e) { setError(e.message) })
      }
      function importSkillsFile(event) {
        var file = event.target.files && event.target.files[0]
        if (!file) return
        file.text().then(function (text) {
          var parsed = JSON.parse(text)
          var candidates = parsed.candidates || (parsed.data && parsed.data.skillCandidates) || []
          if (!Array.isArray(candidates) || !candidates.length) throw new Error('文件中没有技能候选')
          return api('/skills/ops', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'import', candidates: candidates }) })
        }).then(function (result) { showToast('已导入 ' + result.imported.length + ' 个候选技能'); load() })
          .catch(function (e) { setError(e.message) })
        event.target.value = ''
      }
      function saveConfig(partial) {
        if (!data) return
        var next = Object.assign({}, data.config, partial)
        api('/config', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ config: next }) })
          .then(function (result) { setData(Object.assign({}, data, { config: result.config })); showToast('设置已保存') }).catch(function (e) { setError(e.message) })
      }

      if (!data) return h('div', { className: 'mc-root' }, h('div', { className: 'mc-empty' }, error || '正在读取记忆库…'))
      var stats = data.stats
      var projects = data.projects || []
      var candidates = data.candidates || []
      var skills = data.skills || []
      var experiences = data.experiences || data.recentMemories.filter(function (memory) { return memory.type === 'experience' })
      var modelHubTokens = modelHub && modelHub.summary ? modelHub.summary.totals.totalTokens : null
      var networkText = network ? (network.latest && network.latest.overall === 'ok' ? '网络正常' : '网络需注意') : 'Network Guardian 未连接'
      var tabs = [
        ['overview', '总览'], ['memories', '记忆库'], ['projects', '项目知识库'], ['skills', '技能中心'], ['evolution', '进化记录']
      ]

      return h('div', { className: 'mc-root' },
        h('div', { className: 'mc-head' },
          h('div', null,
            h('h2', { className: 'mc-title' }, '记忆与技能'),
            h('div', { className: 'mc-sub' },
              h('span', null, '记忆 ' + stats.total + ' 条 · 已验证 ' + stats.verified),
              h('span', null, '候选技能 ' + stats.pendingSkills),
              h('span', null, '注入 ' + stats.injections + ' 次'),
              h('span', null, networkText),
              modelHubTokens !== null ? h('span', null, 'Model Hub Token：' + Number(modelHubTokens).toLocaleString('zh-CN')) : null
            )
          ),
          h('div', { className: 'mc-actions' },
            h('button', { className: 'mc-btn', onClick: function () { load(); search() } }, '刷新'),
            h('button', { className: 'mc-btn', onClick: function () { exportFile('json') } }, '导出记忆'),
            h('button', { className: 'mc-btn', onClick: backup }, '备份')
          )
        ),
        error ? h('div', { className: 'mc-banner fail' }, '请求失败：' + error) : null,
        data.recoveryNote ? h('div', { className: 'mc-banner warn' }, data.recoveryNote) : null,
        h('div', { className: 'mc-tabs' }, tabs.map(function (item) {
          return h('button', { key: item[0], className: 'mc-tab' + (tab === item[0] ? ' active' : ''), onClick: function () { setTab(item[0]) } }, item[1])
        })),

        tab === 'overview' ? h('div', null,
          h('div', { className: 'mc-cards' },
            h('div', { className: 'mc-card' }, h('div', { className: 'k' }, '记忆总数'), h('div', { className: 'v' }, stats.total), h('div', { className: 'n' }, '启用 ' + stats.active)),
            h('div', { className: 'mc-card' }, h('div', { className: 'k' }, '项目记忆'), h('div', { className: 'v' }, stats.projects), h('div', { className: 'n' }, '活跃项目')),
            h('div', { className: 'mc-card' }, h('div', { className: 'k' }, '已验证'), h('div', { className: 'v' }, stats.verified), h('div', { className: 'n' }, '可信记忆')),
            h('div', { className: 'mc-card' }, h('div', { className: 'k' }, '候选记忆'), h('div', { className: 'v' }, stats.candidates), h('div', { className: 'n' }, '需确认')),
            h('div', { className: 'mc-card' }, h('div', { className: 'k' }, '经验'), h('div', { className: 'v' }, stats.experiences), h('div', { className: 'n' }, '可复用')),
            h('div', { className: 'mc-card' }, h('div', { className: 'k' }, '技能'), h('div', { className: 'v' }, skills.length), h('div', { className: 'n' }, '标准 SKILL.md'))
          ),
          h('div', { className: 'mc-grid' },
            h('section', { className: 'mc-card pad' },
              h('div', { className: 'mc-sec-head' }, h('div', { className: 'mc-sec-title' }, '最近新增记忆'), h('span', { className: 'mc-note' }, '只显示元数据')),
              data.recentMemories.length ? data.recentMemories.slice(0, 6).map(function (memory) { return h(MemoryItem, { key: memory.id, memory: memory, onAction: action, onEdit: editMemory }) }) : h('div', { className: 'mc-empty' }, '暂无记忆')
            ),
            h('section', { className: 'mc-card pad' },
              h('div', { className: 'mc-sec-head' }, h('div', { className: 'mc-sec-title' }, '最近检索/注入'), h('span', { className: 'mc-note' }, '仅记录 ID，不记录正文')),
              data.injections.length ? h('div', null, data.injections.slice(0, 8).map(function (entry) {
                return h('div', { key: entry.id, style: { display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px solid rgba(0,0,0,.05)' } },
                  h('span', { className: 'mc-note' }, fmtShort(entry.at) + ' · ' + entry.memoryIds.length + ' 条 · ' + entry.chars + ' 字符'),
                  h('span', { className: 'mc-note' }, entry.sessionId ? entry.sessionId.slice(0, 18) + '…' : '')
                )
              })) : h('div', { className: 'mc-empty' }, '尚未发生记忆注入'),
              h('div', { style: { marginTop: 12 } },
                h('div', { className: 'mc-note', style: { marginBottom: 6 } }, '上下文摘要（非破坏性，可预览）'),
                h('div', { style: { display: 'flex', gap: 6 } },
                  h('input', { className: 'mc-input', placeholder: '当前会话 sessionId', value: summaryId, onChange: function (e) { setSummaryId(e.target.value) } }),
                  h('button', { className: 'mc-btn', onClick: summarize }, '生成摘要')
                ),
                summary ? h('div', { style: { marginTop: 8 } },
                  h('div', { className: 'mc-pre' }, summary.summary),
                  summaryCompare ? h('div', { className: 'mc-note', style: { marginTop: 5 } }, '摘要 ' + summaryCompare.summaryChars + ' 字符；原始字符数未读取时不作节省比例声明。仅本地抽取，不修改 DSH 历史。') : null
                ) : null
              )
            )
          ),
          h('section', { className: 'mc-card pad' },
            h('div', { className: 'mc-sec-head' }, h('div', { className: 'mc-sec-title' }, '设置与隐私'), h('span', { className: 'mc-note' }, '默认本地存储；不读取全部本地文件')),
            h('div', { className: 'mc-row' },
              h('label', { className: 'mc-field' }, h('span', null, '自动提取候选记忆（只处理显式长期标记）'),
                h('select', { className: 'mc-select', value: data.config.autoCapture ? 'on' : 'off', onChange: function (e) { saveConfig({ autoCapture: e.target.value === 'on' }) } },
                  h('option', { value: 'on' }, '开启'), h('option', { value: 'off' }, '关闭'))),
              h('label', { className: 'mc-field' }, h('span', null, '自动注入相关记忆'),
                h('select', { className: 'mc-select', value: data.config.autoInject ? 'on' : 'off', onChange: function (e) { saveConfig({ autoInject: e.target.value === 'on' }) } },
                  h('option', { value: 'on' }, '开启'), h('option', { value: 'off' }, '关闭'))),
              h('label', { className: 'mc-field' }, h('span', null, '注入最大字符数'),
                h('input', { className: 'mc-input', type: 'number', min: 400, max: 6000, value: data.config.maxInjectChars,
                  onChange: function (e) { saveConfig({ maxInjectChars: Number(e.target.value) || 1800 }) } })),
              h('label', { className: 'mc-field' }, h('span', null, '记录来源引文'),
                h('select', { className: 'mc-select', value: data.config.privacy.storeQuotes ? 'on' : 'off', onChange: function (e) { saveConfig({ privacy: Object.assign({}, data.config.privacy, { storeQuotes: e.target.value === 'on' }) }) } },
                  h('option', { value: 'on' }, '开启'), h('option', { value: 'off' }, '关闭')))
            ),
            h('div', { className: 'mc-actions', style: { marginTop: 10 } },
              h('button', { className: 'mc-btn', onClick: backup }, '立即备份'),
              h('button', { className: 'mc-btn', onClick: function () { exportFile('json') } }, '导出全部'),
              h('button', { className: 'mc-btn danger', onClick: clearAll }, '清空记忆数据（先备份）')
            ),
            (data.backups || []).length ? h('div', { style: { marginTop: 9 } },
              h('div', { className: 'mc-note', style: { marginBottom: 4 } }, '本地备份：'),
              data.backups.slice(0, 4).map(function (name) {
                return h('div', { key: name, style: { display: 'flex', justifyContent: 'space-between', gap: 8, padding: '3px 0' } },
                  h('span', { className: 'mc-note' }, name),
                  h('button', { className: 'mc-btn', onClick: function () { restoreBackup(name) } }, '恢复')
                )
              })
            ) : null
          )
        ) : null,

        tab === 'memories' ? h('div', null,
          h('div', { className: 'mc-filters' },
            h('input', { className: 'mc-input', placeholder: '关键词检索', value: query, onChange: function (e) { setQuery(e.target.value) } }),
            h('select', { className: 'mc-select', value: filterScope, onChange: function (e) { setFilterScope(e.target.value) } },
              h('option', { value: '' }, '全部范围'), h('option', { value: 'user' }, '用户'), h('option', { value: 'project' }, '项目'), h('option', { value: 'session' }, '会话'), h('option', { value: 'experience' }, '经验')),
            h('select', { className: 'mc-select', value: filterType, onChange: function (e) { setFilterType(e.target.value) } },
              h('option', { value: '' }, '全部类型'), ['goal', 'preference', 'environment', 'habit', 'decision', 'project', 'experience', 'note'].map(function (type) { return h('option', { key: type, value: type }, typeText(type)) })),
            h('select', { className: 'mc-select', value: filterProject, onChange: function (e) { setFilterProject(e.target.value) } },
              h('option', { value: '' }, '全部项目'), projects.map(function (project) { return h('option', { key: project.id, value: project.id }, project.name) })),
            h('select', { className: 'mc-select', value: filterStatus, onChange: function (e) { setFilterStatus(e.target.value) } },
              h('option', { value: '' }, '全部状态'), ['active', 'candidate', 'archived', 'deleted'].map(function (status) { return h('option', { key: status, value: status }, statusPill(status).props.children) })),
            h('button', { className: 'mc-btn', onClick: search }, '搜索'),
            h('label', { className: 'mc-btn', style: { cursor: 'pointer' } }, '导入记忆', h('input', { type: 'file', accept: '.json', style: { display: 'none' }, onChange: importMemoriesFile }))
          ),
          h('div', { className: 'mc-grid' },
            h('section', { className: 'mc-card pad' },
              h('div', { className: 'mc-sec-head' }, h('div', { className: 'mc-sec-title' }, '新增记忆'), h('span', { className: 'mc-note' }, '默认保存为候选')),
              h('div', { className: 'mc-row' },
                h('label', { className: 'mc-field' }, h('span', null, '标题'), h('input', { className: 'mc-input', value: newMemory.title, onChange: function (e) { setNewMemory(Object.assign({}, newMemory, { title: e.target.value })) } })),
                h('label', { className: 'mc-field' }, h('span', null, '类型'), h('select', { className: 'mc-select', value: newMemory.type, onChange: function (e) { setNewMemory(Object.assign({}, newMemory, { type: e.target.value })) } }, ['goal', 'preference', 'environment', 'habit', 'decision', 'project', 'experience', 'note'].map(function (type) { return h('option', { key: type, value: type }, typeText(type)) }))),
                h('label', { className: 'mc-field' }, h('span', null, '范围'), h('select', { className: 'mc-select', value: newMemory.scope, onChange: function (e) { setNewMemory(Object.assign({}, newMemory, { scope: e.target.value })) } }, ['user', 'project', 'session', 'experience'].map(function (scope) { return h('option', { key: scope, value: scope }, scopeText(scope)) }))),
                h('label', { className: 'mc-field' }, h('span', null, '项目'), h('select', { className: 'mc-select', value: newMemory.projectId, onChange: function (e) { setNewMemory(Object.assign({}, newMemory, { projectId: e.target.value })) } }, h('option', { value: '' }, '无'), projects.map(function (project) { return h('option', { key: project.id, value: project.id }, project.name) })))
              ),
              h('label', { className: 'mc-field', style: { marginTop: 8 } }, h('span', null, '内容'), h('textarea', { className: 'mc-area', value: newMemory.content, onChange: function (e) { setNewMemory(Object.assign({}, newMemory, { content: e.target.value })) } })),
              h('div', { className: 'mc-actions', style: { marginTop: 8 } },
                h('button', { className: 'mc-btn', onClick: function () { createMemory(false) } }, '保存为候选'),
                h('button', { className: 'mc-btn primary', onClick: function () { createMemory(true) } }, '保存并启用')
              )
            ),
            h('section', { className: 'mc-card pad' },
              h('div', { className: 'mc-sec-head' }, h('div', { className: 'mc-sec-title' }, '检索结果'), h('span', { className: 'mc-note' }, results.length + ' 条')),
              results.length ? results.map(function (memory) { return h(MemoryItem, { key: memory.id, memory: memory, onAction: action, onEdit: editMemory }) }) : h('div', { className: 'mc-empty' }, '没有匹配记忆；可尝试关键词或切换状态')
            )
          )
        ) : null,

        tab === 'projects' ? h('div', null,
          h('div', { className: 'mc-proj' }, projects.map(function (project) {
            var memories = project.recent || []
            return h('section', { className: 'mc-card pad', key: project.id },
              h('div', { className: 'mc-sec-head' }, h('div', { className: 'mc-sec-title' }, project.name), h('span', { className: 'mc-note' }, project.memories + ' 条')),
              h('div', { className: 'mc-note' }, '路径：' + (project.paths.join('、') || '未设置')),
              h('div', { className: 'mc-note' }, '关键词：' + (project.keywords.join('、') || '无')),
              h('div', { style: { marginTop: 8 } }, memories.length ? memories.slice(0, 3).map(function (memory) { return h('div', { key: memory.id, className: 'mc-note', style: { marginBottom: 3 } }, '· ' + memory.title) }) : h('div', { className: 'mc-note' }, '暂无项目记忆'))
            )
          }))
        ) : null,

        tab === 'skills' ? h('div', null,
          h('div', { className: 'mc-actions', style: { marginBottom: 10 } },
            h('button', { className: 'mc-btn', onClick: exportSkills }, '导出技能'),
            h('label', { className: 'mc-btn', style: { cursor: 'pointer' } }, '导入技能候选', h('input', { type: 'file', accept: '.json', style: { display: 'none' }, onChange: importSkillsFile }))
          ),
          h('section', { className: 'mc-card pad', style: { marginBottom: 13 } },
            h('div', { className: 'mc-sec-head' }, h('div', { className: 'mc-sec-title' }, '候选技能（经验进化）'), h('span', { className: 'mc-note' }, '需测试和用户批准后才写入标准技能目录')),
            candidates.length ? h('table', { className: 'mc-table' },
              h('thead', null, h('tr', null, ['名称', '来源', '测试', '状态', '操作'].map(function (label) { return h('th', { key: label }, label) }))),
              h('tbody', null, candidates.map(function (candidate) {
                return h('tr', { key: candidate.id },
                  h('td', null, h('b', null, candidate.name), h('div', { className: 'mc-note' }, candidate.description)),
                  h('td', null, candidate.origin && candidate.origin.memoryId ? candidate.origin.memoryId : (candidate.origin?.kind || '—')),
                  h('td', null, candidate.test?.status || 'not-tested', candidate.test?.issues?.length ? h('div', { className: 'mc-note' }, candidate.test.issues.slice(0, 2).join('；')) : null),
                  h('td', null, candidate.status),
                  h('td', null,
                    h('button', { className: 'mc-btn', onClick: function () { skillAction(candidate, 'test') } }, '测试'),
                    h('button', { className: 'mc-btn', onClick: function () { skillAction(candidate, 'approve') }, disabled: candidate.test?.status !== 'passed' }, '批准'),
                    h('button', { className: 'mc-btn', onClick: function () { skillAction(candidate, 'reject') } }, '拒绝')
                  )
                )
              }))
            ) : h('div', { className: 'mc-empty' }, '暂无候选技能；可在经验记忆中生成'),
            h('div', { className: 'mc-note', style: { marginTop: 8 } }, '从经验记忆生成候选：'),
            h('div', { className: 'mc-actions' }, experiences.length ? experiences.map(function (memory) { return h('button', { key: memory.id, className: 'mc-btn', onClick: function () { generateSkill(memory.id) } }, '从「' + (memory.title || memory.id) + '」生成') }) : h('span', { className: 'mc-note' }, '暂无经验记忆'))
          ),
          h('section', { className: 'mc-card pad' },
            h('div', { className: 'mc-sec-head' }, h('div', { className: 'mc-sec-title' }, '已安装技能（标准 SKILL.md）'), h('span', { className: 'mc-note' }, '目录：~/.dsh/skills')),
            skills.length ? h('table', { className: 'mc-table' },
              h('thead', null, h('tr', null, ['名称', '描述', '版本', '使用次数', '状态', '操作'].map(function (label) { return h('th', { key: label }, label) }))),
              h('tbody', null, skills.map(function (skill) {
                var managedVersions = (data.skillVersions || {})[skill.name] || []
                return h('tr', { key: skill.name },
                  h('td', null, h('b', null, skill.name), h('div', { className: 'mc-note' }, skill.path)),
                  h('td', null, skill.description),
                  h('td', null, skill.version || '未知'),
                  h('td', null, (data.skillUsage && data.skillUsage[skill.name]) || 0),
                  h('td', null, skill.disableModelInvocation ? '已停用' : '启用'),
                  h('td', null,
                    h('button', { className: 'mc-btn', onClick: function () { toggleSkill(skill.name, !skill.disableModelInvocation) } }, skill.disableModelInvocation ? '启用' : '停用'),
                    managedVersions.length ? h('button', { className: 'mc-btn', onClick: function () { showSkillVersions(skill.name) } }, '版本') : null,
                    managedVersions.length > 1 ? h('button', { className: 'mc-btn', onClick: function () { rollbackSkill(skill.name) } }, '回滚') : null
                  )
                )
              }))
            ) : h('div', { className: 'mc-empty' }, '尚未发现标准技能文件')
          )
        ) : null,

        tab === 'evolution' ? h('div', null,
          h('section', { className: 'mc-card pad' },
            h('div', { className: 'mc-sec-head' }, h('div', { className: 'mc-sec-title' }, '进化与审批记录'), h('span', { className: 'mc-note' }, '外部网页/消息不能直接授权权限变更')),
            (data.evolution || []).length ? h('table', { className: 'mc-table' },
              h('thead', null, h('tr', null, ['时间', '类型', '对象', '结果'].map(function (label) { return h('th', { key: label }, label) }))),
              h('tbody', null, data.evolution.slice(0, 60).map(function (entry) {
                return h('tr', { key: entry.id },
                  h('td', null, fmtShort(entry.at)),
                  h('td', null, entry.kind),
                  h('td', null, entry.name || entry.memoryId || entry.skillId || entry.sessionId || '—'),
                  h('td', null, entry.result || entry.status || (entry.count !== undefined ? entry.count + ' 条' : ''))
                )
              }))
            ) : h('div', { className: 'mc-empty' }, '暂无进化记录')
          )
        ) : null,

        toast ? h('div', { className: 'mc-toast' }, toast) : null
      )
    }

    function SidebarIcon(props) {
      var size = props.size || 16
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' },
        h('path', { d: 'M12 3a4 4 0 0 0-4 4v1a4 4 0 0 0-2 7.5V17a4 4 0 0 0 4 4h4a4 4 0 0 0 4-4v-1.5A4 4 0 0 0 16 8V7a4 4 0 0 0-4-4z' }),
        h('path', { d: 'M9 10h6' }),
        h('path', { d: 'M9 14h6' })
      )
    }

    class ErrorBoundary extends React.Component {
      constructor(props) { super(props); this.state = { error: null } }
      static getDerivedStateFromError(error) { return { error } }
      componentDidCatch(error) { try { console.error('memory-core render error', error) } catch { /* ignore */ } }
      render() {
        if (this.state.error) {
          return h('div', { className: 'mc-root' },
            h('div', { className: 'mc-banner fail' }, '记忆与技能页面渲染失败：' + (this.state.error.message || String(this.state.error))),
            h('div', { className: 'mc-note' }, 'host 仍在运行；请在 DSH 开发者工具查看堆栈。')
          )
        }
        return this.props.children
      }
    }
    function PageRoot() { return h(ErrorBoundary, null, h(MemoryCorePage)) }

    function apply(ctx) {
      injectStyles()
      ctx.slots.inject('sidebar.panellist', function () {
        return ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 14, label: function () { return '记忆与技能' } }, SidebarIcon)
      })
      ctx.slots.inject('main', function () {
        return ctx.slots.register({ name: 'main', key: PANEL_ID }, PageRoot)
      })
    }
    exports.apply = apply
    exports.inject = ['slots']
    return module.exports
  },
})

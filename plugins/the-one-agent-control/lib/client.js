window.__ModuleLoader__.load({
  id: 'the-one-agent-control',
  factory: function (require) {
    var module = { exports: {} }
    var exports = module.exports
    var React = require('react')
    var h = React.createElement
    var API = '/the-one-agent-control'
    var MC = '/the-one-memory-core'
    var PANEL_ID = 'agent-control'

    function injectStyles() {
      if (document.querySelector('style[data-plugin-css="the-one-agent-control"]')) return
      var css = [
        '.ac-root{height:100%;overflow:auto;padding:26px 30px 60px;box-sizing:border-box;color:var(--dsw-alias-label-primary,#1f2430);font-size:13px;line-height:1.55}',
        '.ac-head{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:15px}',
        '.ac-title{font-size:22px;font-weight:650;margin:0 0 4px}',
        '.ac-sub{display:flex;gap:13px;flex-wrap:wrap;color:var(--dsw-alias-label-secondary,#5c6270);font-size:12px}',
        '.ac-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center}',
        '.ac-btn{border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12));background:var(--dsw-alias-bg-layer-1,#fff);color:inherit;border-radius:8px;padding:6px 11px;font:inherit;font-size:12px;cursor:pointer;white-space:nowrap}',
        '.ac-btn:hover{background:var(--dsw-alias-bg-layer-2,#f4f5f7)}',
        '.ac-btn.primary{background:var(--dsw-alias-state-success-primary,#1f9d63);border-color:transparent;color:#fff}',
        '.ac-btn.danger{color:#b23b3b;border-color:rgba(178,59,59,.3)}',
        '.ac-btn:disabled{opacity:.45;cursor:not-allowed}',
        '.ac-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:13px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08));padding-bottom:7px}',
        '.ac-tab{border:none;background:none;color:var(--dsw-alias-label-secondary,#5c6270);padding:6px 10px;border-radius:6px;cursor:pointer;font:inherit}',
        '.ac-tab.active{background:var(--dsw-alias-bg-layer-2,#eef0f3);color:var(--dsw-alias-label-primary,#1f2430);font-weight:600}',
        '.ac-cards{display:grid;grid-template-columns:repeat(6,minmax(130px,1fr));gap:11px;margin-bottom:14px}',
        '.ac-card{background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08));border-radius:12px;padding:13px 15px}',
        '.ac-card .k{font-size:11.5px;color:var(--dsw-alias-label-secondary,#5c6270)}',
        '.ac-card .v{font-size:20px;font-weight:650;margin-top:4px}',
        '.ac-card .n{font-size:11px;color:var(--dsw-alias-label-tertiary,#858b98);margin-top:3px}',
        '.ac-sec{background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08));border-radius:12px;padding:15px 17px;margin-bottom:13px}',
        '.ac-grid{display:grid;grid-template-columns:repeat(2,minmax(300px,1fr));gap:13px}',
        '.ac-sec-title{font-size:14px;font-weight:620;margin-bottom:8px}',
        '.ac-note{font-size:11.5px;color:var(--dsw-alias-label-secondary,#5c6270)}',
        '.ac-empty{padding:20px 8px;text-align:center;color:var(--dsw-alias-label-tertiary,#858b98);font-size:12.5px}',
        '.ac-banner{border-radius:9px;padding:9px 12px;margin-bottom:11px;font-size:12px;border:1px solid transparent}',
        '.ac-banner.warn{background:rgba(183,121,31,.09);border-color:rgba(183,121,31,.22)}',
        '.ac-banner.fail{background:rgba(178,59,59,.08);border-color:rgba(178,59,59,.22)}',
        '.ac-banner.info{background:rgba(59,110,165,.07);border-color:rgba(59,110,165,.18)}',
        '.ac-table{width:100%;border-collapse:collapse;font-size:12px}',
        '.ac-table th{text-align:left;padding:7px 8px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08));color:var(--dsw-alias-label-secondary,#5c6270);font-weight:600}',
        '.ac-table td{padding:7px 8px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.05));vertical-align:top}',
        '.ac-pill{display:inline-flex;border-radius:999px;padding:1px 7px;font-size:11px;white-space:nowrap}',
        '.ac-input,.ac-select,.ac-area{border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.14));border-radius:7px;background:var(--dsw-alias-bg-layer-1,#fff);color:inherit;font:inherit;font-size:12px;padding:6px 8px}',
        '.ac-area{width:100%;min-height:70px;box-sizing:border-box;resize:vertical}',
        '.ac-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}',
        '.ac-pre{white-space:pre-wrap;word-break:break-word;background:var(--dsw-alias-bg-layer-2,#f5f6f8);border-radius:8px;padding:10px;max-height:280px;overflow:auto;font-size:11.5px;line-height:1.55}',
        '.ac-code{font-family:ui-monospace,Consolas,monospace;background:var(--dsw-alias-bg-layer-2,#f5f6f8);border-radius:6px;padding:8px;word-break:break-all}',
        '.ac-toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);background:rgba(20,24,32,.92);color:#fff;padding:9px 16px;border-radius:8px;font-size:12.5px;z-index:999999}',
        '.ac-task-detail{background:var(--dsw-alias-bg-layer-2,#f5f6f8);border-radius:8px;padding:10px;margin-top:8px}',
        '@media(max-width:1500px){.ac-cards{grid-template-columns:repeat(3,minmax(140px,1fr))}}',
        '@media(max-width:1100px){.ac-grid{grid-template-columns:1fr}.ac-cards{grid-template-columns:repeat(2,minmax(140px,1fr))}}',
      ].join('\n')
      var style = document.createElement('style')
      style.setAttribute('data-plugin-css', 'the-one-agent-control')
      style.textContent = css
      document.head.appendChild(style)
    }

    async function api(path, options) {
      var response = await fetch(API + path, Object.assign({ credentials: 'same-origin' }, options || {}))
      var data = await response.json().catch(function () { return {} })
      if (!response.ok) throw new Error(data.error || 'HTTP ' + response.status)
      return data
    }
    async function mcApi(path) {
      var response = await fetch(MC + path, { credentials: 'same-origin' })
      if (!response.ok) return null
      return response.json()
    }
    function fmt(ms) { return ms ? new Date(ms).toLocaleString('zh-CN', { hour12: false }) : '—' }
    function short(ms) { return ms ? new Date(ms).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '—' }

    function StatusPill(props) {
      var map = {
        pending: ['等待', 'rgba(133,139,152,.13)', '#6b7280'],
        awaiting_approval: ['待审批', 'rgba(183,121,31,.14)', '#a86b12'],
        awaiting_agent_approval: ['待切换审批', 'rgba(183,121,31,.14)', '#a86b12'],
        assigned: ['已派发', 'rgba(59,110,165,.12)', '#3b6ea5'],
        provisioning: ['准备环境', 'rgba(183,121,31,.14)', '#a86b12'],
        awaiting_auth: ['待登录', 'rgba(183,121,31,.14)', '#a86b12'],
        running: ['执行中', 'rgba(59,110,165,.12)', '#3b6ea5'],
        completed: ['完成', 'rgba(31,157,99,.12)', '#1f9d63'],
        failed: ['失败', 'rgba(178,59,59,.1)', '#b23b3b'],
        cancelled: ['已取消', 'rgba(133,139,152,.12)', '#6b7280'],
        timeout: ['超时', 'rgba(178,59,59,.1)', '#b23b3b'],
      }
      var item = map[props.status] || map.pending
      return h('span', { className: 'ac-pill', style: { background: item[1], color: item[2] } }, item[0])
    }

    function TaskTable(props) {
      var tasks = props.tasks || []
      if (!tasks.length) return h('div', { className: 'ac-empty' }, '暂无任务记录')
      return h('table', { className: 'ac-table' },
        h('thead', null, h('tr', null, ['状态', '任务', '来源', '创建', '操作'].map(function (label) { return h('th', { key: label }, label) }))),
        h('tbody', null, tasks.map(function (task) {
          return h(React.Fragment, { key: task.id },
            h('tr', null,
              h('td', null, h(StatusPill, { status: task.status })),
              h('td', null, h('div', { style: { fontWeight: 600 } }, task.title || task.taskType), h('div', { className: 'ac-note' }, task.id)),
              h('td', null, task.source || '—', h('div', { className: 'ac-note' }, task.deviceId || '')),
              h('td', null, short(task.createdAt)),
              h('td', null,
                h('button', { className: 'ac-btn', onClick: function () { props.onDetail(task.id) } }, '详情'),
                ['pending', 'assigned', 'running', 'awaiting_approval', 'awaiting_agent_approval', 'provisioning', 'awaiting_auth'].indexOf(task.status) >= 0 ? h('button', { className: 'ac-btn danger', onClick: function () { props.onCancel(task.id) } }, '取消') : null,
                ['completed', 'failed', 'cancelled', 'timeout'].indexOf(task.status) >= 0 ? h('button', { className: 'ac-btn', onClick: function () { props.onRetry(task.id) } }, '重试') : null,
                task.status === 'awaiting_approval' ? h('button', { className: 'ac-btn primary', onClick: function () { props.onApprove(task.id) } }, '批准') : null,
                task.status === 'awaiting_approval' ? h('button', { className: 'ac-btn', onClick: function () { props.onReject(task.id) } }, '拒绝') : null,
                task.status === 'awaiting_agent_approval' ? h('button', { className: 'ac-btn primary', onClick: function () { props.onApproveSwitch(task.id) } }, '批准切换') : null,
                task.status === 'awaiting_agent_approval' ? h('button', { className: 'ac-btn', onClick: function () { props.onRejectSwitch(task.id) } }, '拒绝切换') : null
              )
            ),
            props.detailId === task.id ? h('tr', null,
              h('td', { colSpan: 5 }, h('div', { className: 'ac-task-detail' },
                h('div', { className: 'ac-note' }, '实际结果'),
                h('div', { className: 'ac-pre' }, task.result || task.error || '（无）'),
                h('div', { className: 'ac-note', style: { marginTop: 6 } }, '执行日志'),
                h('div', { className: 'ac-pre' }, (task.logs || []).map(function (log) { return '[' + short(log.at) + '] ' + log.level + ' ' + log.text }).join('\n') || '（无）'),
                h('div', { className: 'ac-note', style: { marginTop: 6 } }, 'Token: ' + ((task.tokens && task.tokens.totalTokens) || 0) + '（本任务未调用模型）'),
                task.agentId ? h('div', { className: 'ac-note' }, 'Agent: ' + task.agentId + ' · Worker: ' + (task.workerId || '—') + ' · 项目: ' + (task.projectPath || '—')) : null,
                task.requestedAgent ? h('div', { className: 'ac-note' }, '请求 Agent: ' + task.requestedAgent + ' · 实际 Agent: ' + (task.agentId || '—') + (task.switchReason ? ' · 切换原因: ' + task.switchReason : '')) : null,
                (task.attempts || []).length ? h('div', { className: 'ac-note' }, '执行尝试: ' + task.attempts.map(function (attempt) { return attempt.agentId + '@' + (attempt.workerId || '—') + ' exit=' + (attempt.exitCode === null ? '—' : attempt.exitCode) + ' ' + (attempt.errorCode || '') }).join(' | ')) : null,
                task.switchProposal ? h('div', { className: 'ac-note' }, '切换候选: ' + task.switchProposal.from + ' → ' + task.switchProposal.to + ' · ' + (task.switchProposal.reason || '')) : null,
                task.externalUsage ? h('div', { className: 'ac-note' }, '外部 Agent 用量: ' + task.externalUsage) : null,
                task.progress ? h('div', { className: 'ac-note' }, '进度: ' + task.progress + '%') : null,
                (task.artifacts || []).length ? h('div', { className: 'ac-note' }, '报告文件: ' + task.artifacts.join(' · ')) : null
              ))
            ) : null
          )
        }))
      )
    }

    function AgentControlPage() {
      var [data, setData] = React.useState(null)
      var [tab, setTab] = React.useState('overview')
      var [error, setError] = React.useState('')
      var [toast, setToast] = React.useState('')
      var [detailId, setDetailId] = React.useState('')
      var [pairCode, setPairCode] = React.useState('')
      var [deviceName, setDeviceName] = React.useState('')
      var [skills, setSkills] = React.useState(null)
      var [workerGuide, setWorkerGuide] = React.useState('')
      var [workerToken, setWorkerToken] = React.useState('')

      function show(text) { setToast(text); setTimeout(function () { setToast('') }, 2600) }
      function load() {
        api('/state').then(function (next) { setData(next); setError('') }).catch(function (e) { setError(e.message) })
      }
      React.useEffect(function () {
        load()
        var timer = setInterval(load, 5000)
        mcApi('/skills').then(setSkills).catch(function () { setSkills(null) })
        return function () { clearInterval(timer) }
      }, [])
      function action(path, body) {
        return api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) })
      }
      function taskAction(taskId, actionName) {
        if (['approve', 'reject', 'approve-switch', 'reject-switch'].indexOf(actionName) >= 0) {
          var label = actionName === 'approve' ? '批准该任务？高风险任务仍不会自动执行。' : actionName === 'reject' ? '拒绝该任务？' : actionName === 'approve-switch' ? '批准切换到候选 Agent？只有本地控制台可批准。' : '拒绝 Agent 切换？'
          if (!window.confirm(label)) return
        }
        action('/tasks/action', { id: taskId, action: actionName, confirm: true }).then(function () { show('任务已更新'); load() }).catch(function (e) { setError(e.message) })
      }
      function generatePairing() {
        action('/pairing').then(function (result) { setPairCode(result.code); show('配对码已生成，请在 QQ 私聊发送 /pair ' + result.code) }).catch(function (e) { setError(e.message) })
      }
      function revokeIdentity(identity) {
        if (!window.confirm('撤销该 QQ 身份？撤销后其消息不会再创建任务。')) return
        action('/identities', { action: 'revoke', id: identity.id }).then(function () { show('已撤销'); load() }).catch(function (e) { setError(e.message) })
      }
      function setRole(identity, role) {
        action('/identities', { action: 'role', id: identity.id, role: role }).then(function () { show('角色已更新'); load() }).catch(function (e) { setError(e.message) })
      }
      function toggleEmergency() {
        if (!data) return
        var next = !data.stats.emergencyStop
        if (!window.confirm(next ? '开启紧急停止？所有任务将不再执行。' : '关闭紧急停止？')) return
        action('/emergency', { confirm: true, enabled: next }).then(function () { show(next ? '紧急停止已开启' : '紧急停止已关闭'); load() }).catch(function (e) { setError(e.message) })
      }
      function registerDevice() {
        if (!deviceName.trim()) return
        action('/devices', { action: 'register', name: deviceName.trim(), type: 'remote', os: '未连接' }).then(function () { setDeviceName(''); show('设备注册为离线/只读；未配置 SSH'); load() }).catch(function (e) { setError(e.message) })
      }
      function refreshSkills() { mcApi('/skills').then(setSkills).catch(function () { setSkills(null) }); show('技能目录已刷新') }
      function bootstrapWorker() {
        action('/workers/bootstrap').then(function (result) { setWorkerGuide(result.command || ''); show('Worker 引导令牌已生成，15 分钟内有效') }).catch(function (e) { setError(e.message) })
      }
      function workerAction(workerId, actionName) {
        if (actionName === 'revoke' && !window.confirm('撤销该 Worker？其凭据立即失效，正在执行的任务会终止。')) return
        if (actionName === 'rotate' && !window.confirm('轮换该 Worker 凭据？旧 token 立即失效。')) return
        action('/workers/' + actionName, { workerId: workerId }).then(function (result) {
          if (result.workerToken) setWorkerToken(result.workerToken)
          show(actionName === 'revoke' ? 'Worker 已撤销' : 'Worker 凭据已轮换')
          load()
        }).catch(function (e) { setError(e.message) })
      }
      function installAction(plan, actionName) {
        if (actionName === 'approve' && !window.confirm('批准对固定版本 Agent 的本地安装计划？不会自动执行 QQ 消息里的安装命令。')) return
        action('/workers/install', { id: plan.id, action: actionName, confirm: true }).then(function () { show('安装计划已' + (actionName === 'approve' ? '批准（仍需在 Worker 本地完成安装）' : '拒绝')); load() }).catch(function (e) { setError(e.message) })
      }

      if (!data) return h('div', { className: 'ac-root' }, h('div', { className: 'ac-empty' }, error || '正在读取 Agent Control…'))
      var stats = data.stats
      var qq = data.qq || {}
      var tabs = [['overview', '总览'], ['tasks', '任务管理'], ['workers', 'Worker 管理'], ['devices', '设备管理'], ['permissions', '权限中心'], ['agents', 'Agent 与技能']]
      var tasks = data.tasks || []
      var workers = data.workers || []
      var agents = data.agents || []
      var installPlans = data.installPlans || []
      var running = tasks.filter(function (task) { return task.status === 'running' })
      var local = (data.devices || []).filter(function (device) { return device.id.indexOf('local-') === 0 })[0]
      var remote = (data.devices || []).filter(function (device) { return device.id.indexOf('local-') !== 0 })
      return h('div', { className: 'ac-root' },
        h('div', { className: 'ac-head' },
          h('div', null,
            h('h2', { className: 'ac-title' }, '智能体控制'),
            h('div', { className: 'ac-sub' },
              h('span', null, 'QQ：' + (qq.connected ? '在线' : '离线') + ' · ' + (qq.transport || '—')),
              h('span', null, '本机：' + (local ? local.name : '—')),
              h('span', null, '运行任务：' + running.length),
              h('span', null, '今日完成：' + stats.todayCompleted + ' / 失败：' + stats.todayFailed)
            )
          ),
          h('div', { className: 'ac-actions' },
            h('button', { className: 'ac-btn', onClick: load }, '刷新'),
            h('button', { className: 'ac-btn ' + (stats.emergencyStop ? 'danger' : ''), onClick: toggleEmergency }, stats.emergencyStop ? '关闭紧急停止' : '紧急停止')
          )
        ),
        error ? h('div', { className: 'ac-banner fail' }, error) : null,
        stats.emergencyStop ? h('div', { className: 'ac-banner warn' }, '紧急停止已开启：新任务不会执行，已创建任务会标记失败。') : null,
        !qq.connected ? h('div', { className: 'ac-banner warn' }, 'QQ 未连接：' + (qq.detail || '—') + '。可完成本地/模拟测试，但真实手机 QQ 指令当前不可用。') : null,
        h('div', { className: 'ac-tabs' }, tabs.map(function (item) {
          return h('button', { key: item[0], className: 'ac-tab' + (tab === item[0] ? ' active' : ''), onClick: function () { setTab(item[0]) } }, item[1])
        })),

        tab === 'overview' ? h('div', null,
          h('div', { className: 'ac-cards' },
            h('div', { className: 'ac-card' }, h('div', { className: 'k' }, 'QQ 连接'), h('div', { className: 'v', style: { color: qq.connected ? '#1f9d63' : '#b23b3b' } }, qq.connected ? '在线' : '离线'), h('div', { className: 'n' }, qq.transport === 'mock' ? 'Mock（测试）' : 'OneBot')),
            h('div', { className: 'ac-card' }, h('div', { className: 'k' }, '已授权设备'), h('div', { className: 'v' }, data.devices.length), h('div', { className: 'n' }, '本机 + 远程')),
            h('div', { className: 'ac-card' }, h('div', { className: 'k' }, '正在执行'), h('div', { className: 'v' }, stats.running), h('div', { className: 'n' }, '并发上限 1')),
            h('div', { className: 'ac-card' }, h('div', { className: 'k' }, '今日完成'), h('div', { className: 'v' }, stats.todayCompleted), h('div', { className: 'n' }, '今日总 ' + stats.todayTotal)),
            h('div', { className: 'ac-card' }, h('div', { className: 'k' }, '今日失败'), h('div', { className: 'v' }, stats.todayFailed), h('div', { className: 'n' }, '含取消/超时')),
            h('div', { className: 'ac-card' }, h('div', { className: 'k' }, '待审批'), h('div', { className: 'v' }, stats.awaitingApproval), h('div', { className: 'n' }, '仅本地控制台'))
          ),
          h('div', { className: 'ac-grid' },
            h('section', { className: 'ac-sec' },
              h('div', { className: 'ac-sec-title' }, '最近任务'),
              h(TaskTable, { tasks: tasks.slice(0, 8), detailId: detailId, onDetail: function (id) { setDetailId(detailId === id ? '' : id) }, onCancel: function (id) { taskAction(id, 'cancel') }, onRetry: function (id) { taskAction(id, 'retry') }, onApprove: function (id) { taskAction(id, 'approve') }, onReject: function (id) { taskAction(id, 'reject') }, onApproveSwitch: function (id) { taskAction(id, 'approve-switch') }, onRejectSwitch: function (id) { taskAction(id, 'reject-switch') } })
            ),
            h('section', { className: 'ac-sec' },
              h('div', { className: 'ac-sec-title' }, '连接与数据服务'),
              h('div', { className: 'ac-note' }, 'QQ：' + (qq.detail || '未检查')),
              h('div', { className: 'ac-note' }, 'QQ access token 配置：' + (data.config.qq.accessTokenConfigured ? ('已配置（' + (qq.tokenSource === 'env' ? '环境变量' : qq.tokenSource === 'file' ? '既有 NapCat 配置文件' : '未知来源') + '；值不显示）') : '未设置')),
              h('div', { className: 'ac-note' }, '服务入口：' + data.services.origin),
              h('div', { className: 'ac-note', style: { marginTop: 6 } }, 'Executor：local-router（无 shell；无模型调用）'),
              h('div', { className: 'ac-note' }, '本机能力：' + ((local && local.capabilities) || []).join('、'))
            )
          )
        ) : null,

        tab === 'tasks' ? h('section', { className: 'ac-sec' },
          h('div', { className: 'ac-sec-title' }, '任务管理'),
          h('div', { className: 'ac-note', style: { marginBottom: 8 } }, '所有状态来自真实 Task Manager；取消/重试会持久化。'),
          h(TaskTable, { tasks: tasks, detailId: detailId, onDetail: function (id) { setDetailId(detailId === id ? '' : id) }, onCancel: function (id) { taskAction(id, 'cancel') }, onRetry: function (id) { taskAction(id, 'retry') }, onApprove: function (id) { taskAction(id, 'approve') }, onReject: function (id) { taskAction(id, 'reject') }, onApproveSwitch: function (id) { taskAction(id, 'approve-switch') }, onRejectSwitch: function (id) { taskAction(id, 'reject-switch') } })
        ) : null,

        tab === 'workers' ? h('div', null,
          h('section', { className: 'ac-sec' },
            h('div', { className: 'ac-sec-title' }, 'Portable Worker'),
            h('div', { className: 'ac-note', style: { marginBottom: 8 } }, 'Worker 主动向控制中心轮询，不开放入站端口；状态来自真实心跳，不依赖 UI。'),
            h('div', { className: 'ac-row', style: { marginBottom: 8 } },
              h('button', { className: 'ac-btn primary', onClick: bootstrapWorker }, '生成一次性 Worker 引导命令')
            ),
            workerGuide ? h('div', { className: 'ac-pre' }, workerGuide) : null,
            workers.length ? h('table', { className: 'ac-table' }, h('thead', null, h('tr', null, ['Worker', '状态', '平台/版本', '能力', '心跳', '当前任务', '操作'].map(function (label) { return h('th', { key: label }, label) }))), h('tbody', null, workers.map(function (worker) {
              return h('tr', { key: worker.id },
                h('td', null, h('b', null, worker.name), h('div', { className: 'ac-note' }, worker.id)),
                h('td', null, worker.online ? worker.status : 'offline'),
                h('td', null, (worker.platform || '—') + ' / ' + (worker.version || '—'), h('div', { className: 'ac-note' }, worker.os || '')),
                h('td', null, (worker.capabilities || []).join('、') || '—'),
                h('td', null, worker.lastHeartbeatAt ? short(worker.lastHeartbeatAt) : '—'),
                h('td', null, worker.currentTaskId || '—'),
                h('td', null,
                  h('button', { className: 'ac-btn', onClick: function () { workerAction(worker.id, 'rotate') } }, '轮换凭据'),
                  h('button', { className: 'ac-btn danger', onClick: function () { workerAction(worker.id, 'revoke') } }, '撤销')
                )
              )
            }))) : h('div', { className: 'ac-empty' }, '没有 Worker；点击上方生成引导命令，在目标 Windows/Linux 机器运行')
          ),
          workerToken ? h('section', { className: 'ac-sec' }, h('div', { className: 'ac-sec-title' }, '轮换后的 Worker token'), h('div', { className: 'ac-pre' }, workerToken), h('div', { className: 'ac-note' }, '只显示一次；请在 Worker 本机安全保存/更新。')) : null,
          h('section', { className: 'ac-sec' },
            h('div', { className: 'ac-sec-title' }, 'Worker 网关'),
            h('div', { className: 'ac-note' }, '当前 Gateway：' + ((data.config.workerGateway && data.config.workerGateway.enabled) ? ('已启用 ' + data.config.workerGateway.host + ':' + data.config.workerGateway.port + (data.config.workerGateway.tlsCert ? ' · TLS' : ' · loopback HTTP')) : '未启用')),
            h('div', { className: 'ac-note' }, '非 loopback Gateway 必须配置 TLS 证书/私钥，否则不会启动；管理 API 始终仅 loopback。')
          ),
          h('section', { className: 'ac-sec' },
            h('div', { className: 'ac-sec-title' }, 'Agent Registry'),
            agents.length ? h('table', { className: 'ac-table' }, h('thead', null, h('tr', null, ['Agent', '状态', '固定版本', '认证', '能力'].map(function (label) { return h('th', { key: label }, label) }))), h('tbody', null, agents.map(function (agent) {
              return h('tr', { key: agent.id },
                h('td', null, h('b', null, agent.name), h('div', { className: 'ac-note' }, agent.id)),
                h('td', null, agent.status),
                h('td', null, agent.version || '—'),
                h('td', null, agent.auth || '—'),
                h('td', null, (agent.capabilities || []).join('、') || '—')
              )
            }))) : h('div', { className: 'ac-empty' }, 'Agent Registry 未加载')
          ),
          h('section', { className: 'ac-sec' },
            h('div', { className: 'ac-sec-title' }, '安装审批'),
            installPlans.length ? h('table', { className: 'ac-table' }, h('thead', null, h('tr', null, ['Agent', '版本', '权限', '状态', '操作'].map(function (label) { return h('th', { key: label }, label) }))), h('tbody', null, installPlans.map(function (plan) {
              return h('tr', { key: plan.id },
                h('td', null, plan.agentId),
                h('td', null, plan.version || '—'),
                h('td', null, plan.permission || '—'),
                h('td', null, plan.status),
                h('td', null,
                  plan.status === 'awaiting_approval' ? h('button', { className: 'ac-btn primary', onClick: function () { installAction(plan, 'approve') } }, '批准') : null,
                  plan.status === 'awaiting_approval' ? h('button', { className: 'ac-btn', onClick: function () { installAction(plan, 'reject') } }, '拒绝') : null
                )
              )
            }))) : h('div', { className: 'ac-empty' }, '没有安装计划')
          )
        ) : null,

        tab === 'devices' ? h('div', null,
          h('section', { className: 'ac-sec' },
            h('div', { className: 'ac-sec-title' }, '本机设备'),
            local ? h('div', null,
              h('div', null, h('b', null, local.name), ' · ', local.os),
              h('div', { className: 'ac-note' }, 'ID：' + local.id + ' · 授权：' + local.authorization + ' · 心跳：' + fmt(local.lastHeartbeatAt)),
              h('div', { className: 'ac-note' }, '能力：' + (local.capabilities || []).join('、'))
            ) : h('div', { className: 'ac-empty' }, '本机设备尚未注册'),
            h('div', { className: 'ac-note', style: { marginTop: 8 } }, 'V1.0 只执行本机受限任务；远程设备仅注册/状态展示，不自动扫描、不开放公网端口、不执行 SSH。')
          ),
          h('section', { className: 'ac-sec' },
            h('div', { className: 'ac-sec-title' }, '已授权远程设备'),
            remote.length ? h('table', { className: 'ac-table' }, h('thead', null, h('tr', null, ['名称', '类型', '状态', '授权', '能力'].map(function (label) { return h('th', { key: label }, label) }))), h('tbody', null, remote.map(function (device) { return h('tr', { key: device.id }, h('td', null, device.name), h('td', null, device.type), h('td', null, device.connection === 'online' ? '在线' : '离线'), h('td', null, device.authorization), h('td', null, (device.capabilities || []).join('、') || '—')) }))) : h('div', { className: 'ac-empty' }, '尚未注册远程设备'),
            h('div', { className: 'ac-row', style: { marginTop: 10 } },
              h('input', { className: 'ac-input', placeholder: '远程设备名称', value: deviceName, onChange: function (e) { setDeviceName(e.target.value) } }),
              h('button', { className: 'ac-btn', onClick: registerDevice }, '注册为离线只读设备')
            )
          )
        ) : null,

        tab === 'permissions' ? h('div', null,
          h('section', { className: 'ac-sec' },
            h('div', { className: 'ac-sec-title' }, 'QQ 身份与配对'),
            h('div', { className: 'ac-note', style: { marginBottom: 8 } }, '身份只按平台稳定 user_id 判断，不使用昵称。首次绑定需一次性配对码，仅允许私聊。'),
            h('div', { className: 'ac-row' },
              h('button', { className: 'ac-btn primary', onClick: generatePairing, disabled: !!data.pairings && data.pairings.active }, '生成一次性配对码'),
              pairCode ? h('span', { className: 'ac-code' }, pairCode) : null
            ),
            data.identities.length ? h('table', { className: 'ac-table', style: { marginTop: 10 } }, h('thead', null, h('tr', null, ['QQ 用户（脱敏）', '角色', '状态', '最后活动', '操作'].map(function (label) { return h('th', { key: label }, label) }))), h('tbody', null, data.identities.map(function (identity) {
              return h('tr', { key: identity.id },
                h('td', null, identity.qqUserId),
                h('td', null, identity.role),
                h('td', null, identity.enabled ? '启用' : '已撤销'),
                h('td', null, fmt(identity.lastSeenAt)),
                h('td', null,
                  h('button', { className: 'ac-btn', onClick: function () { setRole(identity, identity.role === 'owner' ? 'member' : 'owner') } }, identity.role === 'owner' ? '降为 member' : '升为 owner'),
                  h('button', { className: 'ac-btn danger', onClick: function () { revokeIdentity(identity) } }, '撤销')
                )
              )
            }))) : h('div', { className: 'ac-empty' }, '尚无已授权 QQ 身份')
          ),
          h('section', { className: 'ac-sec' },
            h('div', { className: 'ac-sec-title' }, '待本地审批'),
            data.approvals.length ? data.approvals.map(function (task) {
              return h('div', { key: task.id, style: { borderBottom: '1px solid rgba(0,0,0,.06)', padding: '7px 0' } },
                h('div', null, h('b', null, task.title), ' · ' + task.id),
                h('div', { className: 'ac-note' }, '等级 ' + task.requiredLevel + ' · ' + task.source + ' · ' + fmt(task.createdAt)),
                h('div', { className: 'ac-note' }, 'QQ 消息不能批准；只能在 DSH 本地控制台操作。'),
                h('div', { className: 'ac-actions', style: { marginTop: 5 } },
                  h('button', { className: 'ac-btn primary', onClick: function () { taskAction(task.id, 'approve') } }, '批准'),
                  h('button', { className: 'ac-btn danger', onClick: function () { taskAction(task.id, 'reject') } }, '拒绝')
                )
              )
            }) : h('div', { className: 'ac-empty' }, '没有等待审批的任务')
          ),
          h('section', { className: 'ac-sec' },
            h('div', { className: 'ac-sec-title' }, 'Agent 切换审批'),
            (data.agentApprovals || []).length ? data.agentApprovals.map(function (task) {
              var proposal = task.switchProposal || {}
              return h('div', { key: task.id, style: { borderBottom: '1px solid rgba(0,0,0,.06)', padding: '7px 0' } },
                h('div', null, h('b', null, proposal.from || '—'), ' → ', h('b', null, proposal.to || '—'), ' · ' + task.id),
                h('div', { className: 'ac-note' }, proposal.reason || task.error || ''),
                h('div', { className: 'ac-note' }, proposal.costNote || '外部 Agent 用量未知'),
                h('div', { className: 'ac-note' }, 'QQ 消息不能批准；切换会重新验证项目授权与 Agent 状态。'),
                h('div', { className: 'ac-actions', style: { marginTop: 5 } },
                  h('button', { className: 'ac-btn primary', onClick: function () { taskAction(task.id, 'approve-switch') } }, '批准切换'),
                  h('button', { className: 'ac-btn danger', onClick: function () { taskAction(task.id, 'reject-switch') } }, '拒绝切换')
                )
              )
            }) : h('div', { className: 'ac-empty' }, '没有等待审批的 Agent 切换')
          ),
          h('section', { className: 'ac-sec' },
            h('div', { className: 'ac-sec-title' }, '权限模型'),
            h('div', { className: 'ac-note' }, 'Level 1：只读查询，owner/member 通过身份验证后可执行。'),
            h('div', { className: 'ac-note' }, 'Level 2：受限写入，仅 owner 且仅允许根目录；V1.0 只支持受限文件写入。'),
            h('div', { className: 'ac-note' }, 'Level 3：高风险，等待 DSH 本地审批；V1.0 审批后也不会自动执行删除/系统/SSH/凭据操作。'),
            h('div', { className: 'ac-note' }, '紧急停止：' + (stats.emergencyStop ? '已开启' : '关闭') + '。')
          ),
          h('section', { className: 'ac-sec' },
            h('div', { className: 'ac-sec-title' }, '审计记录'),
            (data.audit || []).length ? h('div', { className: 'ac-pre' }, data.audit.slice(0, 30).map(function (entry) { return '[' + short(entry.at) + '] ' + entry.kind + ' ' + JSON.stringify(entry).slice(0, 180) }).join('\n')) : h('div', { className: 'ac-empty' }, '暂无审计记录')
          )
        ) : null,

        tab === 'agents' ? h('div', null,
          h('section', { className: 'ac-sec' },
            h('div', { className: 'ac-sec-title' }, 'Agent 实时状态'),
            (data.agents || []).length ? h('table', { className: 'ac-table' }, h('thead', null, h('tr', null, ['Agent', '状态', '安装', '认证', '最近检测', '证据'].map(function (label) { return h('th', { key: label }, label) }))), h('tbody', null, (data.agents || []).map(function (agent) {
              var health = agent.health || {}
              return h('tr', { key: agent.id },
                h('td', null, agent.name || agent.id),
                h('td', null, agent.status),
                h('td', null, health.installed ? '是' : '否'),
                h('td', null, health.authenticated ? '是' : '否'),
                h('td', null, health.lastCheckedAt ? short(health.lastCheckedAt) : '—'),
                h('td', null, health.evidence || '—')
              )
            }))) : h('div', { className: 'ac-empty' }, 'Agent Registry 未加载')
          ),
          h('section', { className: 'ac-sec' },
            h('div', { className: 'ac-sec-title' }, '可用 Agent / Executor'),
            h('div', { className: 'ac-note' }, 'local-router：确定性意图路由 + 受限本机执行器；不调用模型、不执行 shell。'),
            h('div', { className: 'ac-note' }, '任务 Token：0（Agent Control 自身不发起模型调用；外部 Agent 用量单独标注）。'),
            h('div', { className: 'ac-note' }, 'Memory Core：任务前可按需检索经验；任务后可选择性生成候选记忆，不会自动升级技能。')
          ),
          h('section', { className: 'ac-sec' },
            h('div', { className: 'ac-sec-title' }, 'Memory Core 技能目录'),
            h('div', { className: 'ac-actions', style: { marginBottom: 8 } }, h('button', { className: 'ac-btn', onClick: refreshSkills }, '刷新技能')),
            skills && skills.catalog && skills.catalog.length ? h('div', null,
              h('div', { className: 'ac-note', style: { marginBottom: 5 } }, '已安装标准技能'),
              h('div', { className: 'ac-pre' }, skills.catalog.map(function (skill) { return skill.name + ' · ' + (skill.description || '') }).join('\n'))
            ) : h('div', { className: 'ac-note' }, '没有已安装标准技能（正式技能需在 Memory Core 中批准）'),
            skills && skills.candidates && skills.candidates.length ? h('div', { style: { marginTop: 8 } },
              h('div', { className: 'ac-note', style: { marginBottom: 5 } }, '候选技能（待批准）'),
              h('div', { className: 'ac-pre' }, skills.candidates.filter(function (item) { return item.status !== 'rejected' }).slice(0, 10).map(function (item) { return item.name + ' · ' + item.status + ' · test=' + (item.test && item.test.status) }).join('\n'))
            ) : null
          ),
          h('section', { className: 'ac-sec' },
            h('div', { className: 'ac-sec-title' }, '任务调用关系'),
            tasks.length ? h('div', { className: 'ac-pre' }, tasks.slice(0, 15).map(function (task) { return task.id + ' → ' + (task.agent || 'local-router') + ' → ' + task.taskType + ' → ' + task.status }).join('\n')) : h('div', { className: 'ac-empty' }, '暂无任务')
          )
        ) : null,

        toast ? h('div', { className: 'ac-toast' }, toast) : null
      )
    }

    class ErrorBoundary extends React.Component {
      constructor(props) { super(props); this.state = { error: null } }
      static getDerivedStateFromError(error) { return { error } }
      componentDidCatch(error) { try { console.error('agent-control render error', error) } catch { /* ignore */ } }
      render() {
        if (this.state.error) return h('div', { className: 'ac-root' }, h('div', { className: 'ac-banner fail' }, '智能体控制页面渲染失败：' + (this.state.error.message || String(this.state.error))))
        return this.props.children
      }
    }
    function PageRoot() { return h(ErrorBoundary, null, h(AgentControlPage)) }
    function SidebarIcon(props) {
      var size = props.size || 16
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' },
        h('circle', { cx: 12, cy: 12, r: 3 }),
        h('path', { d: 'M12 2v3M12 19v3M2 12h3M19 12h3' }),
        h('path', { d: 'm4.9 4.9 2.1 2.1M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1' })
      )
    }
    function apply(ctx) {
      injectStyles()
      ctx.slots.inject('sidebar.panellist', function () {
        return ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 15, label: function () { return '智能体控制' } }, SidebarIcon)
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

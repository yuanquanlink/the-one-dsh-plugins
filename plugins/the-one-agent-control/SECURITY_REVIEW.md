# Agent Control 安全审查 V1.0

## 1. 执行边界

- **没有 shell**：`lib/index.js` 不调用 `child_process`、`exec`、`spawn`、PowerShell 或系统命令。
- **没有任意文件读写**：只允许 `security.allowedRoots` 下的文件列表/写入；拒绝绝对路径、`..`、非白名单扩展名；不覆盖。
- **没有任意网络控制**：只读三个服务的既有 HTTP API；不发模型请求；不写其他插件数据。
- **没有远程执行**：设备只注册，不实现 SSH/云执行。

## 2. 身份与授权

- 只用平台稳定 `user_id`，不用昵称。
- 首次绑定一次性配对码，仅私聊。
- 未授权私聊不会创建任务；未授权群聊直接忽略。
- 群聊默认空 allowlist；即使加入，只允许 network/status/help。
- 成员不能执行 Level 2/3。
- QQ 消息不能批准高风险；approve/reject 只在 loopback 本地 API/UI。
- 身份可撤销；撤销后立即拒绝。

## 3. 高风险与紧急停止

- `high-risk` 意图进入 `awaiting_approval`，不执行。
- 拒绝 → `cancelled`，无副作用（实测文件仍存在）。
- 批准 → 任务进入执行器；V1.0 执行器仍返回失败“不自动执行危险操作”，避免批准即危险。
- 紧急停止持久化；新任务不创建，pending 不执行。
- 审计记录所有关键动作，不记录 token。

## 4. 去重与重启

- 同一 `message_id` 持久化去重；重复投递只返回 duplicate，不新任务（实测 task_delta=1）。
- 插件/进程重启将遗留 pending/running 标记失败，不自动重跑。
- 单任务超时 30s 默认；有限重试；并发 1；无无限循环。

## 5. 凭据

- OneBot access token 从环境变量 `AGENT_CONTROL_QQ_ACCESS_TOKEN` 或既有 NapCat OneBot JSON（`accessTokenFile`）读取；不写入配置/state/日志/UI，不打印。
- 真实 WS 连接使用既有 OneBot WS server；HTTP `/qq/event` 仅备用，要求 Bearer token。
- 未复制 `.credentials.yaml`、QQ token、DSH API Key 到插件数据。
- 扫描插件数据/文档/备份中无真实秘密；测试用例中的假值不算。

## 6. 数据隐私

- Task 记录只保存必要内容（结果、日志、Memory ID、来源）；QQ user_id 在 UI/API 中脱敏。
- 群聊不能访问私人记忆；Memory 查询只返回当前私聊结果，不向其他用户广播。
- Mock outbox 只在测试 transport 下可用，loopback。
- 配置 API 不返回 token 值，只返回环境变量名/是否设置。

## 7. 残余风险

| 风险 | 说明 | 建议 |
| --- | --- | --- |
| 本机全权限 | 当前 DSH 会话 danger-full-access | 正式使用最小权限 |
| loopback API 无独立 token | 本机进程/模型可调用管理 API | 后续加 UI 一次性审批 token |
| 真实 QQ 安全场景 | 真实私聊 5 条命令已通过；未做第二账号/群聊/高风险真实操作；平台重放行为未实测 | 后续在授权账号/群做隔离验收 |
| 无消息签名 | 依赖 OneBot token + loopback | 保持 token 强随机、仅本机 |
| 文件写无覆盖 | 安全但用户体验受限 | 后续显式版本化 |
| 高风险未执行 | 只审批不执行 | 若未来执行需独立沙箱/逐项确认 |

## 8. 结论

Agent Control 的控制面设计满足最小权限/可审计目标：无 shell、无跨插件写入、无 QQ 提权、审批本地化、路径受控、去重/超时/紧急停止有测试。真实手机五条私聊命令已通过；未授权第二账号、真实群聊、高风险真实操作仍未实测；不把自动化/Mock 结果描述为这些真实场景已通过。

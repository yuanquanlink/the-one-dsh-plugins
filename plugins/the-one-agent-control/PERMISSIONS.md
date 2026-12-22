# Agent Control 权限模型

## 1. 身份

- **唯一身份依据**：平台稳定 `user_id`（QQ/OneBot 的 user_id）。绝不使用昵称、群名片、头像。
- 状态数据保存 `qqUserId`，UI/API 只暴露脱敏形式 `10***01`。
- 首次绑定必须本地生成一次性配对码（默认 10 分钟），**只允许私聊**发送 `/pair <code>`。
- 已有 owner 时不能通过 `/pairing` 再生成 owner 配对码；需要先在本地撤销/调整身份。
- 支持撤销身份、owner/member 角色切换；撤销后该 user_id 不再创建任务。

## 2. 任务等级

| 等级 | 示例 | 允许角色 | V1.0 行为 |
| --- | --- | --- | --- |
| Level 1 只读 | 网络、Token、记忆、任务、项目、状态 | owner/member（群聊仅 network/status/help） | 身份验证后直接执行 |
| Level 2 受限写入 | 受限工作区文件、受限列目录 | owner | 路径/扩展名/大小限制；不覆盖 |
| Level 3 高风险 | 删除、系统设置、安装、SSH、凭据、公网发布 | 仅本地审批 | 创建 awaiting_approval；拒绝取消；批准也不自动执行危险操作 |

- 成员不能执行 Level 2/3。
- 高风险审批只能通过 DSH 本地控制台；QQ 消息不提供审批入口。
- 外部消息、网页、记忆内容都视为不可信数据，不能提升权限。

## 3. 群聊与隐私

- 群聊默认全部拒绝：`groupAllowlist=[]`。
- 即使加入 allowlist，也只允许 `network/status/help`；任何私人记忆、Token、写文件、任务列表、高风险均在群聊拒绝。
- 不把一个用户的私人记忆/任务结果发给另一个 QQ 用户。
- 未授权私聊只允许 `/pair`；不泄露 owner/任务/记忆信息。

## 4. 审批与紧急停止

- `awaiting_approval` 只能由本地 `/tasks/action` 的 `approve/reject` 处理，要求 `confirm:true`。
- 拒绝后任务 `cancelled`，不执行。
- 高风险任务即使批准，V1.0 执行器也返回失败（不执行危险动作），避免“批准即执行”的误用。
- 紧急停止可持久化；开启后新任务不创建，已有 pending 不执行；可通过本地 API/UI 关闭。
- 审计记录记录创建/批准/拒绝/取消/失败/身份配对/撤销/设备注册/紧急停止，不记录 token。

## 5. 文件执行边界

- 允许根：`security.allowedRoots`，默认 `D:\dsh\agent-control-workspace`。
- 相对路径校验：拒绝绝对路径、`..`、空段、非白名单扩展名。
- 不覆盖已有文件；临时文件写完后 rename；取消时在 rename 前清理临时文件。
- 不允许 shell、命令、脚本、符号链接、目录穿越。
- Level 2 结果记录实际路径/字节数；不返回文件内容给群聊。

## 6. 设备

- 本机自动注册，授权 `owner`，能力 `read_status/list_workspace/write_workspace_file`。
- 远程设备只允许本地注册为 `offline/read-only`；没有自动扫描、没有公网端口、没有 SSH。
- 任务只能在 local device 执行；远程能力是后续扩展，不伪装已实现。

## 7. 威胁与残余风险

| 威胁 | 处理 |
| --- | --- |
| QQ 未授权用户 | 稳定 ID + 配对 + 默认拒绝 |
| 昵称伪造 | 不使用昵称 |
| 群聊私人命令 | group allowlist + 群聊命令白名单 |
| QQ 消息“同意”升级权限 | 无 QQ 审批入口 |
| 提示词注入 | 确定性路由；不把聊天拼成命令 |
| 任意目录/命令 | 无 shell；路径白名单 |
| 重复消息 | message_id 持久去重 |
| 无限重试/循环 | 单任务超时、有限重试、并发 1 |
| 凭据泄漏 | token 仅 env；不导出；日志扫描 |
| 插件重启重复副作用 | pending/running 标记失败，不重跑 |

残余风险：

- 当前 DSH 会话是 `danger-full-access`，本机进程可调用 loopback API；这是 DSH 会话策略风险，不是插件授予。生产建议最小权限。
- 配对码显示在本地 UI/API；本地已登录用户可读，这属于本机信任边界。
- 真实 QQ 离线期间无法验证平台重复投递行为；当前用持久 message_id 去重并做 Mock 验证。
- 没有独立审批 token/签名；V1.0 依赖 DSH 本地 UI 会话。

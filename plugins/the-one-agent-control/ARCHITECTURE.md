# Agent Control 架构

## 1. 定位

Agent Control 是 DSH 的**控制面**，不是第二套机器人或第二套记忆系统：

- 通信层复用现有 QQ/OneBot/NapCat 或测试 Mock；不接管登录、不重写平台适配器。
- 执行层只做确定性路由与受限本地动作；不复制 DSH Agent 框架，不运行 shell。
- 数据层只读 Network Guardian / Model Hub / Memory Core 的既有 HTTP API。
- 权限/审批/审计/紧急停止是本插件自己的职责。

## 2. 组件

| 组件 | 文件 | 职责 |
| --- | --- | --- |
| 纯逻辑 | `lib/core.mjs` | 意图路由、权限、路径安全、任务归一化、ID 脱敏 |
| Host | `lib/index.js` | 状态持久化、Task Manager、OneBot/Mock、服务适配器、API |
| Client | `lib/client.js` | 「智能体控制」五区 UI |
| 测试 | `tests/*.test.mjs` | 核心/宿主/Mock 端到端 |

## 3. 入站流程

```text
OneBot 事件 POST /the-one-agent-control/qq/event
  或 Mock POST /mock/qq/event
    ↓ loopback 检查 / token 检查（OneBot 必须）
  解析 message_id, message_type, user_id, raw_message
    ↓ 群聊 allowlist；不满足则忽略
  持久化 seen[message_id] 去重边界
    ↓
  未授权 → 仅私聊 /pair <code>；不创建任务
    ↓
  identity 角色 + 意图分类 + 权限等级
    ↓
  task pending / awaiting_approval
    ↓
  Task Manager 队列（并发 1）
    ↓
  服务查询 / 受限写入 / 高风险拒绝
    ↓
  result + logs + audit 持久化
    ↓
  回复到原 QQ 会话（Mock 写入 outbox）
```

## 4. Task Manager

任务状态机：

```text
pending → running → completed
                  → failed
                  → cancelled
                  → timeout
awaiting_approval → pending（本地批准）→ running ...
                  → cancelled（本地拒绝）
```

- 同一个 `message_id` 只创建一个任务，重复投递返回 duplicate，不再次执行。
- 单任务超时使用 `taskTimeoutMs`；取消会 abort 正在进行的 fetch，并在文件 rename 前检查取消。
- 插件/进程重启时，遗留 `pending/running` 任务标为 `failed: interrupted-by-restart`，**不自动重跑**。
- 并发上限 1；后续可通过 `maxConcurrent` 扩展。
- 审计记录最多 1000 条；任务最多 1000 条；seen 去重键最多 5000。

## 5. 服务适配器

全部为只读 HTTP 读取：

- Network Guardian：`/the-one-network-guardian/state`
- Model Hub：`/the-one-model-hub/state`
- Memory Core：`/state`、`/memories`、`/skills`

网络读取只做有限重试（最多 2 次），不无限循环。没有任何 Memory Core/Model Hub/Network Guardian 写操作。

## 6. 执行器

V1.0 可用动作：

- `network` / `tokens` / `memory` / `tasks` / `project` / `status` / `summary` / `list-files`：只读。
- `write-file`：仅 owner、仅 `allowedRoots` 内的相对路径、扩展名白名单、最大 64KB、不覆盖；临时文件 + rename。
- `high-risk`：只做审批记录；V1.0 不执行删除/系统/SSH/凭据。
- `diagnose`：未实现，明确失败，不伪装成功。

**没有 shell、没有任意命令、没有 SSH、没有浏览器、没有凭据读取。**

## 7. 数据

`~/.dsh/the-one-agent-control/state.json`：任务、seen、配对、身份、设备、审计、Mock outbox。

`config.json`：QQ、安全、服务路径、设备配置。OneBot access token 只从环境变量读取，从不写入配置。

备份：`backups/`，最多 5 份；初始化/手动/恢复前可备份。

## 8. 与四款既有插件的关系

- **Living Ocean**：不改视觉、不启停、不读其代码；仅在 DSH 同进程中共存。
- **Network Guardian**：只读 state；不修改检测逻辑/历史。
- **Model Hub**：只读 summary；不修改统计口径/usage。
- **Memory Core**：只读记忆/技能；生成候选记忆默认关闭；不自动升级技能。

## 9. 未实现/后续

- 真实 QQ 登录/收发：等现有 OneBot 登录可用后配置 token 再验证。
- 通用 AI 任务执行/多 Agent：未实现，避免未受控自治。
- SSH/云服务器执行：仅设备注册占位，不开放实际连接。
- 完整 DSH 进程重启：需用户确认后执行。

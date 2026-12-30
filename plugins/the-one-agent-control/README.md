# The One · Agent Control V1.5.2（开发中）

> 2026-11-18：Windows Scoped Bridge + DSH Executor 完成。**真实 DSH Headless CLI 已成功调用真实模型完成一次 smoke-project 只读审查；文件哈希未变化；未部署腾讯云、未启用真实 QQ。**
>
> - Scoped Bridge：`/bridge/v1/*`、独立 Bridge Token、scope、限流、撤销、Worker 状态一致性修复。
> - DSH Executor：官方 `dsh --profile headless --json`，默认关闭，`agentId=dsh`/`taskType=dsh-review`，不依赖 Codex CLI。
> - 真实模型验收：`docs/V1.5.2_DSH_REAL_MODEL_ACCEPTANCE.md`；架构与模拟测试：`docs/V1.5.2_DSH_EXECUTOR_REPORT.md`。
> - 真实 QQ 联调准备：`docs/V1.5.2_DSH_REAL_QQ_PREP.md`。**安全阻塞：read-only 只限制写入，PowerShell 仍可读取项目外文件；启用真实 QQ 前必须完成 OS/工具级读隔离。**
> - 隔离验证：`docs/DSH_EXECUTOR_ISOLATION_REPORT.md`。应用层 shell/web/write 可禁用；OS 读取隔离需专用低权限账户/ACL（未执行）。
> - V2.0 云端自治计划：`docs/DSH_CLOUD_AUTONOMOUS_V2_PLAN.md`。Linux DSH CLI 已隔离安装并验证 `--check`；真实模型调用因缺独立 Linux 凭据未通过；未部署。
> - Linux 隔离/资源/QQ 模板：`cloud/deploy/linux/`（`APPROVAL_CHECKLIST.md` 为逐项批准操作）。
> - 最快真实 Linux 模型验证：`bash cloud/deploy/linux/dsh-model-check.sh run`（隐藏输入独立 key，不落盘）。

## V1.5.2 当前状态

| 项 | 状态 |
| --- | --- |
| Windows Scoped Bridge | 本地实现+测试，**未部署** |
| DSH Executor | 本地实现+模拟测试+真实模型验收 |
| DSH 真实模型/账号 | **已成功一次**（deepseek-official 默认路由；详见验收报告） |
| 真实 QQ/腾讯云 | **BLOCKED**：未部署；read-only 读取边界未隔离 |
| Codex CLI | 保留兼容，不再是 DSH 任务必需依赖 |
| 真实 QQ 联调 | **停止在生产操作前**（见 PREP 报告） |

本地验证：

```powershell
node --test --test-force-exit tests/dsh-executor.test.mjs
node --test --test-force-exit tests/dsh-worker-cloud-integration.test.mjs
node --test --test-force-exit tests/qq-cloud-dsh-closed-loop.test.mjs
node --test --test-force-exit cloud/test/bridge-auth.test.mjs
```

## V1.4.0 Cloud Control Service

> 2026-11-13：V1.4 **Cloud Control Service 本地实现完成**：独立 headless 服务、SQLite 持久队列、严格指定 Worker、设备 token、租约/取消/审计；8 项云服务自动化测试通过，并用真实 V1.3.1 Worker 协议 + 测试 Codex fixture 完成本地端到端验证。**腾讯云尚未部署**；Tailscale/TLS/安全组仍待人工批准。详见 `docs/AGENT_CONTROL_V1.4_ARCHITECTURE.md`、`cloud/README.md`。

V1.4 不替换 DSH/QQ/本地 V1.3.1，而是增加可部署到 2C2GB Ubuntu CVM 的轻量控制面。云端只调度任务和保存报告，不保存 QQ、Codex、Claude、模型或 DSH 凭据；Worker 在本地执行 Agent。

## V1.4 当前状态

| 项 | 状态 |
| --- | --- |
| 云端控制服务代码 | 已完成 |
| SQLite 持久队列/审计 | 已完成 |
| Worker 协议兼容 V1.3.1 | 已完成 |
| 严格 Worker ID/项目授权 | 已完成并测试 |
| 本地自动化 | **8/8** |
| 真实 Worker + fake Codex 本地联调 | 通过（明确为 fixture） |
| 腾讯云生产部署 | **未执行** |
| Tailscale/TLS 远程 | **未验证** |
| 真实云服务器任务 | **未执行** |

快速命令：

```text
node --test --test-force-exit cloud/test/control-service.test.mjs
node cloud/control-service.mjs   # 需要 AC_ADMIN_TOKEN_FILE/AC_DATA_DIR/AC_HOST 等环境
```

部署手册：`cloud/deploy/README.md`。云端未变更安全组、未安装 Tailscale、未启动生产服务。

## V1.3.1 历史验收（真实 QQ/WSL2）

> 2026-11-11 16:05：**真实手机 QQ → Linux Worker → Codex → 报告 → QQ 已通过**。入站 `1280009546`，任务 `task-mwbtzx57-metixq`，Worker `worker-96832c477607`，exit 0，QQ 出站 `sent`。这是 WSL2 跨环境验收，不是跨物理机器验收。详见 `docs/AGENT_CONTROL_V1.3.1_ACCEPTANCE.md`。

通过 QQ/OneBot 或本地控制台发起任务，经身份/权限/Task Manager / Worker 调度，读取 Network Guardian、Model Hub、Memory Core 的真实状态，或在受限目录执行本机低风险任务，并把结果回复到原会话。V1.3.1 增加 WSL2 Linux Worker、Linux Agent 自动安装与跨环境调度。

## 当前真实状态（2026-11-11 00:45）

- 插件：`the-one-agent-control@1.3.1`。
- 分支：`feat/agent-control-v1.3.1`。
- WSL2：Ubuntu 24.04.5 LTS，用户 `the_one`，Node v24.22.2。
- Linux Worker：`worker-96832c477607` / `Ubuntu-Worker-2`，status ready，platform linux。
- Windows Worker：`worker-9704dbf6b712` / `WindowsWorker`，status ready。
- Worker Gateway：`127.0.0.1:8787`，管理面仍 loopback-only。
- Linux Codex：`/home/the_one/.local/bin/codex`, `0.167.0`，已登录 ChatGPT。
- 真实 Linux 任务：`task-mwawrczw-ece0ll` completed / exit 0 / 报告真实回传。
- 真实 QQ 调用 Linux：`task-mwbtzx57-metixq`，入站 `1280009546`，QQ 出站 **sent**。
- 自动安装：审批计划 → Worker 官方 npm 安装 → `installed-awaiting-auth` → 登录后 `ready`。
- QQ：在线；V1.3.1 Linux QQ 实机已通过。
- 自动化：**31/31**。

| 项 | 状态 |
| --- | --- |
| WSL2 Ubuntu | **真实运行** |
| Linux Worker | **真实注册/心跳/任务执行** |
| Linux Codex | **真实安装/登录/执行** |
| 自动安装 | **真实执行**（官方 npm，固定 0.167.0） |
| 双 Worker | Windows + Linux 均 ready |
| 断线恢复 | Linux Worker 停止→offline→pending task→重启→claim，已测 |
| 取消 | Linux 真实 Codex 进程取消后无残留，已测 |
| 控制中心重启 | 运行中任务保留租约，已修复并实测 |
| 跨物理机器 | **未验收**（WSL2 同一物理机） |
| QQ Linux 实机 | **通过（入站 1280009546，出站 sent）** |

## V1.2.2 真实 QQ Codex（历史，已通过）

| 手机指令 | 入站消息 ID | 任务 ID | 执行 | 出站 |
| --- | --- | --- | --- | --- |
| 查看 DSH 状态 | `403229255` | `task-mw96armu-ivbh7n` | completed | sent |
| 检查网络健康 | `1330430652` | `task-mw96n472-td67sh` | completed（L1–L6 真实结果） | sent（用户确认收到） |
| 今天用了多少 Token | `629148460` | `task-mw96ciqd-abswfu` | completed（Model Hub 真实数据） | sent |
| 之前鲸鱼遮挡文字怎么解决的 | `1865238722` | `task-mw96bp86-p8w0ep` | completed（3 条 verified + 来源） | sent |
| 查看当前运行任务 | `1447275258` | `task-mw96jtqo-bx6cwg` | completed | sent（手机已收到） |

另：真实配对任务 `task-mw969d9w-hkn3e5` 成功绑定 owner（脱敏 `31***57`）。早期超时/未识别任务保留为历史审计，不修改历史数据。

## 核心闭环

```text
QQ / Mock / 本地 API
  → 稳定 user_id 身份校验
  → 一次性配对（仅私聊）
  → 意图识别（确定性路由）
  → 权限等级
  → Task Manager（持久化/去重/取消/重试/超时）
  → 受控执行器（只读服务查询 / 受限文件写入）
  → 审计 + 结果回复
  → 可选：记录 Memory Core 候选经验（默认关闭）
```

V1.0 **不执行 shell 命令**，**不自动调用模型**，因此任务自身 Token 为 0；如果未来接入 DSH Agent 模型调用，Usage 由 Model Hub 原生捕获。

## 快速开始

```text
plugin_manager install_bundle  target: D:\dsh\plugins\the-one-agent-control
plugin_manager set_bundle      target: the-one-agent-control  enabled: true
```

打开 DSH 左侧「智能体控制」：

1. 「权限中心」生成一次性配对码。
2. 手机 QQ **私聊**机器人，发送 `/pair <code>`。
3. 发送只读查询，例如“检查一下我的 DSH 网络状态”“今天 AI 用了多少 Token？”“之前鲸鱼遮挡文字是怎么解决的？”。
4. Level 2 受限写入仅在 owner 私聊、允许根目录内可用。
5. Level 3 高风险只进入本地审批，QQ 消息不能批准；V1.0 批准也不会执行危险操作。

## QQ / OneBot 接入

实际 NapCat 当前只配置了 **OneBot WebSocket server**：`127.0.0.1:3001`，没有 HTTP server。因此生产默认使用 `onebot-ws`：

```json
{
  "qq": {
    "enabled": true,
    "transport": "onebot-ws",
    "baseUrl": "ws://127.0.0.1:3001",
    "accessTokenEnv": "AGENT_CONTROL_QQ_ACCESS_TOKEN",
    "accessTokenFile": "<USER_HOME>\\QQNoticeRelay\\napcat\\NapCat.52230.Shell\\versions\\9.9.33-52230\\resources\\app\\napcat\\config\\onebot11.json"
  }
}
```

- Agent Control **不保存** token 值；优先读环境变量 `AGENT_CONTROL_QQ_ACCESS_TOKEN`，否则从 `accessTokenFile` 读取既有 NapCat OneBot 配置的 token（不显示、不写日志）。
- `/qq/event` 只用于 HTTP 备用 transport；真实 NapCat 的 WS 事件由 WebSocket 客户端直接消费。
- 发送回复使用 WS action `send_private_msg` / `send_group_msg`。
- 群聊默认禁用；只有显式 `groupAllowlist` 的群可以查询 network/status/help，私人任务必须私聊。
- 不接管账号、不自动登录、不扫描局域网、不开放公网控制端口。

当前审计：`NapCat`/`QQNoticeRelay` 的 `supervisor-status.json` 显示 `login-required`，OneBot 3001 未监听；`@xmanrui/dsh-im` 支持 QQ 官方机器人，但 `~/.dsh/integrations/dsh-qq/config.json` 不存在；`ds-bot` 是 DSH 内部 Bot，不是 QQ 传输层。Agent Control 已切到 `onebot-ws` 并从既有 NapCat 配置读取 token（不显示），但**登录前不会显示在线**；登录后需要真机扫码验收。

## 配置

配置文件：`~/.dsh/the-one-agent-control/config.json`（界面或 `GET/POST /the-one-agent-control/config` 读写；缺失时使用默认值）。

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 持久化开关字段；当前代码未用它整体禁用插件路由（各功能由下列分项控制） |
| `emergencyStop` | `false` | 持久化的紧急停止；开启后取消/中断当前任务并阻止新任务执行 |
| `qq.enabled` | `true` | 是否启用 QQ / OneBot 通道 |
| `qq.transport` | `onebot-ws` | `onebot-ws`（WebSocket）、`onebot`（HTTP 备用）或 `mock`（仅测试） |
| `qq.baseUrl` | `ws://127.0.0.1:3001` | OneBot 端点；`onebot` 模式未填或为 ws/wss 时回退为 `http://127.0.0.1:3001` |
| `qq.accessTokenEnv` | `AGENT_CONTROL_QQ_ACCESS_TOKEN` | 读取 token 的环境变量名，不存值 |
| `qq.accessTokenFile` | `""`（空） | 可选的既有 NapCat OneBot JSON 路径；需自行填写或改用环境变量。只读取 `token` / `network.websocketServers` / `network.websocketClients` 中的 token，不复制、不打印、不写回 |
| `qq.selfId` | `""` | 机器人自身 QQ 号（可选字段） |
| `qq.groupAllowlist` | `[]` | 显式允许的群号；群聊只处理受限查询，私人任务必须私聊 |
| `pairing.ttlMs` | `600000`（10 分钟） | 一次性配对码有效期（60000–3600000） |
| `qqCloud.enabled` | `false` | 是否启用可选的 QQ→云端控制服务桥接 |
| `qqCloud.mode` | `mock` | `mock` 或 `remote`；`remote` 需要 `bridgeBaseUrl` 与 `bridgeTokenFile`，缺少时云端路径禁用 |
| `qqCloud.smokeProject` / `targetWorkerId` / `agentId` / `taskType` | `""` / `""` / `codex` / `codex-review` | 云端桥接任务的目标项目、指定 Worker、Agent（`codex`/`claude`/`dsh`）与任务类型 |
| `qqCloud.bridgeBaseUrl` / `bridgeTokenFile` / `caFile` / `bridgeInsecureHttpOrigin` | 空 | Bridge 地址、token 文件、可选 CA 文件与允许的本机 HTTP 来源（仅回环地址可用） |
| `qqCloud.allowedUserIds` / `commandPrefix` / `pollMs` / `maxReplyChars` / `storeFile` | `[]` / `/cloud-review` / `5000` / `800` / `""` | 桥接允许的用户、命令前缀、轮询间隔、回复长度上限与关联存储文件（默认 `state` 目录下 `qq-cloud-associations.json`） |
| `workerGateway.enabled` | `false` | 是否启用 Portable Worker Gateway 监听 |
| `workerGateway.host` / `port` | `127.0.0.1` / `8787` | 监听地址与端口；非 loopback 地址必须同时提供 TLS 证书和私钥，否则拒绝启动 |
| `workerGateway.tlsCert` / `tlsKey` | `""` | TLS 证书与私钥文件路径（可选） |
| `security.allowedRoots` | `["D:\\dsh\\agent-control-workspace"]` | 受限文件写入/列目录白名单根目录（启动时创建） |
| `security.allowedProjects` | `["D:\\dsh"]` | 允许 Worker 登记与任务使用的项目路径 |
| `security.taskTimeoutMs` | `30000` | 单任务超时（1000–300000） |
| `security.maxConcurrent` | `1` | 配置字段（1–4）；当前本地任务队列仍串行执行 |
| `security.maxTasks` | `1000` | 持久任务条数上限（100–10000） |
| `security.seenLimit` | `5000` | 去重消息 ID 缓存条数上限（500–50000） |
| `security.maxReplyChars` | `2000` | 文本回复长度上限（200–4000） |
| `security.maxWriteBytes` | `65536` | 单次受限文件写入字节上限（1024–1048576） |
| `security.autoMemoryCandidate` | `false` | 持久化字段；当前代码未引用它生成 Memory Core 候选 |
| `services.networkGuardian` / `modelHub` / `memoryCore` | `/the-one-network-guardian/state` / `/the-one-model-hub/state` / `/the-one-memory-core` | 同源 loopback 服务路径，用于只读查询另外三个插件 |
| `device.name` / `type` / `capabilities` | `Windows 主机` / `windows-host` / 3 项能力 | 本机设备注册信息 |

## 读写文件与外部服务

- 本地数据（`~/.dsh/the-one-agent-control/` 或 `%USERPROFILE%\.dsh\the-one-agent-control\`）：读取/写入 `config.json` 与 `state.json`；创建/恢复/清理 `backups/`（最多 5 份）；启用 `qqCloud` 且未指定 `storeFile` 时读写 `qq-cloud-associations.json`。
- 只读配置/凭据文件（仅在对应功能启用时）：`qq.accessTokenFile`（NapCat OneBot JSON）、`workerGateway.tlsCert`/`tlsKey`、`qqCloud.bridgeTokenFile`/`caFile`/`storeFile`。
- 工作区文件：仅对 `security.allowedRoots` 内、相对路径且扩展名为 `.md/.txt/.json/.log/.csv` 的文件做受限写入（不覆盖，受 `maxWriteBytes` 限制）；不执行 shell、删除或系统设置修改。
- 外部服务 / 网络：
  - QQ / OneBot：`onebot-ws` 连接 `qq.baseUrl`（默认本机 `ws://127.0.0.1:3001`），`onebot` 通过 HTTP 调用同一端点，`mock` 不发网络请求；不自行登录 QQ、不扫描局域网。
  - 三个配套插件：通过 DSH `webServer` 的同源 loopback 地址读取 `services.*` 指定的 API。
  - 可选云端桥接：仅 `qqCloud.enabled=true` 时连接配置的 `bridgeBaseUrl`；默认关闭，不向其它外部地址发请求。
  - 可选 Worker Gateway：仅 `workerGateway.enabled=true` 时监听 `workerGateway.host:port`（默认 `127.0.0.1:8787`，非 loopback 需 TLS）。
  - 插件自身不监听其它端口；`/the-one-agent-control/*` API 仅接受 loopback 且校验 Host/Origin（非回环 403，body 上限 512KB）。`cloud/` 下的 headless 控制服务、sidecar 与部署脚本是独立组件，不会随插件自动启动。

## 本地任务

V1.0 支持：

- 网络健康：Network Guardian `/state`
- Token/费用：Model Hub `/state`（费用未配置时明确未知）
- 记忆检索：Memory Core `/memories`，带来源/verified
- 任务列表、项目状态、系统状态、系统汇总
- 受限工作区文件列表
- 受限工作区文件写入（`.md/.txt/.json/.log/.csv`，禁止绝对路径/`..`，不覆盖）
- 高风险：只创建 `awaiting_approval`，本地批准/拒绝；V1.0 不执行

不支持：任意 shell、删除、系统设置、安装、SSH、浏览器、凭据读取、公网发布、多 Agent 自治、真实远程设备执行。

## Task Manager

每个任务持久化：

`id/source/createdAt/userId/deviceId/taskType/status/requiredLevel/agent/skills/executeDevice/logs/result/tokens/memoryIds/error`

状态：`pending / awaiting_approval / running / completed / failed / cancelled / timeout`

- 同一 `message_id` 重复投递只保留一个任务；
- 进程/插件重启时 `pending/running` 标为失败，不自动重跑副作用；
- 支持查询、取消、重试、审批、审计；
- 任务 Token 显示 0 且 `source=none`，因为 V1.0 不发起模型调用。

## API（loopback）

> 当前所有 Agent Control API（包括 `/workers/*`）只接受 loopback。Portable Worker 的代码结构可移植到其他 Windows/Linux，但跨机器部署需要先实现 TLS/受控隧道；V1.2 **不开放公网端口**，也不宣称已完成远程 Worker 部署。

| 路径 | 说明 |
| --- | --- |
| GET `/the-one-agent-control/state` | 总状态/任务/设备/身份/审批/审计/QQ |
| GET `/health` | 加载/QQ 状态 |
| GET `/tasks? id=` / POST `/tasks/action` | 查询；cancel/retry/approve/reject |
| POST `/pairing` | 生成本地一次性配对码（已有 owner 时拒绝） |
| GET/POST `/identities` | 列表/撤销/角色 |
| GET/POST `/devices` | 设备列表/注册离线只读远程 |
| GET `/approvals` | 待本地审批 |
| POST `/emergency` | 紧急停止开关（需 confirm） |
| GET/POST `/config` | 配置 |
| POST `/qq/event` | OneBot HTTP 备用入站（loopback + token）；真实 WS 模式不经过此路由 |
| POST `/mock/qq/event` | Mock 测试入站，仅 `transport=mock` |
| GET `/mock/outbox` | Mock 回复 |
| GET/POST `/backup` | 备份/恢复 |

## 自动化测试

```powershell
& '<USER_HOME>\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe' --test tests/core.test.mjs tests/host.test.mjs
```

**18/18 通过**：意图路由、写入解析、路径安全、权限、配对、未授权、网络/Token/记忆、受限写入、越权路径、L3 审批拒绝、重复去重、超时、紧急停止、群聊拒绝、取消/重试、OneBot HTTP 鉴权/发送、OneBot WebSocket 连接/接收/回复、插件重载持久化。

## 文件

- `lib/core.mjs`：纯任务/权限/路径/审计逻辑
- `lib/index.js`：host API、OneBot/Mock、Task Manager、执行器
- `lib/client.js`：DSH「智能体控制」页面
- `tests/*.test.mjs`
- `ARCHITECTURE.md`、`PERMISSIONS.md`、`QQ_INTEGRATION.md`、`DEVICES.md`、`SECURITY_REVIEW.md`、`TEST_REPORT.md`
- 数据：`~/.dsh/the-one-agent-control/{config.json,state.json,backups/}`
- 受限工作区：`D:\dsh\agent-control-workspace`

## 安装 / 卸载

### 通过 npm 安装（推荐，发布后可用）

```sh
dsh plugin --profile web add the-one-agent-control
```

把 `web` 换成你的 DSH profile 名。若该版本发布不足 24 小时，pnpm 的 release-age 机制会跳过它，此时写明版本：

```sh
dsh plugin --profile web add the-one-agent-control@1.4.0
```

### 本地目录 / plugin_manager

```text
plugin_manager install_bundle  target: D:\dsh\plugins\the-one-agent-control
plugin_manager set_bundle      target: the-one-agent-control  enabled: false
plugin_manager set_bundle      target: the-one-agent-control  enabled: true
plugin_manager remove_bundle   target: the-one-agent-control
```

卸载不删除 `~/.dsh/the-one-agent-control` 和受限工作区文件；需要时手动清理。

## 备份 / 恢复 / 回滚

- 插件状态：`~/.dsh/the-one-agent-control/state.json`；配置：`config.json`；备份：`backups/`（最多 5 份）。
- UI/API：`GET /backup`、`POST /backup`、`POST /backup {action:"restore",name,confirm:true}`。
- 代码回滚：
  ```text
  git -C D:\dsh\plugins\the-one-agent-control switch feat/agent-control
  git -C D:\dsh\plugins\the-one-agent-control checkout v1.1.0
  ```
- 系统级 Agent Control 交付备份：见 `D:\dsh\backups\agent-control-v1.0.0-*`（交付时生成）。
- 不执行 `git reset --hard`；不覆盖四款既有插件 tag。

## 已知限制

- 真实 QQ 当前未连接；没有手机端真实收发证据。
- 没有 AI 自由推理/多 Agent 自治；是确定性路由 + 受限执行器，便于安全验收。
- 没有 SSH/云服务器执行；只做设备注册与状态占位。
- L3 不执行；只记录审批结果。
- 没有完整 DSH 进程重启测试（未主动中断当前会话）。
- Mock QQ 结果不能描述为真实生产验证。

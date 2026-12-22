# Changelog

## V2.0 Cloud Autonomy — 2026-11-19（调查/设计，未部署）

- 生成 `docs/DSH_CLOUD_AUTONOMOUS_V2_PLAN.md`。
- 只读确认云端 Control `/health` 200（1.4.0）与 Tailscale 可达；无 SSH/TAT，云资源指标未验证。
- 新增 Linux 隔离模板：`cloud/deploy/linux/`（独立 DSH 安装/只读 runner、模型 key 安装、systemd/容器资源限制、QQ Gateway compose、只读 inventory、逐项批准清单）。
- 已在 WSL 隔离安装并验证 `dsh --profile headless --help`、`dsh-readonly-smoke.sh --check`；无独立 Linux key，真实模型调用未通过 `MISSING_CREDENTIAL`。
- 当前 Windows NapCat 仅 127.0.0.1，电脑关机后无法接收 QQ。
- 新增 `cloud/deploy/linux/dsh-model-check.sh`：隐藏输入独立 key，一次性真实只读验收，不落盘、不打印。
- 新增 `cloud/sidecar/` 最小 sidecar/QQ Gateway 部署构件；DSH_PREFIX 可复用已有 Linux DSH 安装，不重复 npm 安装。
- 修正 Linux key 方法：headless 不启用 managed credentials，使用启动环境 `DEEPSEEK_API_KEY`；合成 key 已验证从 MISSING_CREDENTIAL 变为 AUTH 401。
- 未执行真实 key 模型、未部署、未登录 QQ、未修改生产服务。

## V1.5.2 — 2026-11-18（Scoped Bridge + DSH Executor）

- Scoped Bridge：独立 Bridge Token、`/bridge/v1/*`、scope、限流、撤销/轮换、审计；Bridge/Admin 取消任务不再错误释放运行中 Worker。
- 紧急停止在 Cloud 分支之前；迁移事务化/失败中止；HTTP 目标限制；Worker 状态一致性回归。
- DSH Executor：官方 `dsh --profile headless --json`，`agentId=dsh`/`taskType=dsh-review`，默认关闭，不依赖 Codex CLI；真实模型完成一次 smoke-project 只读审查（app.js SHA-256 未变），fake DSH 完成 QQ mock → Cloud → Worker → QQ mock 闭环。
- 测试：DSH Executor 7/7、DSH Worker 1/1、QQ DSH 闭环 1/1；真实模型验收见 `docs/V1.5.2_DSH_REAL_MODEL_ACCEPTANCE.md`。
- 真实权限探针：read-only 阻止写文件，但 PowerShell 仍可读取项目外文件；真实 QQ 前必须完成读隔离，见 `docs/V1.5.2_DSH_REAL_QQ_PREP.md`。
- 未部署腾讯云、未启用真实 QQ、未调用真实 DSH 模型。

## V1.4.0 — 2026-11-13（headless Cloud Control Service）

### 新增
- `cloud/control-service.mjs`：独立 Node 24 headless 控制服务；SQLite 持久任务/Worker/审计。
- 兼容 V1.3.1 Portable Worker 协议：bootstrap/register/heartbeat/claim/start/log/result/rotate。
- 管理 API：任务创建/查询/取消/重试、Worker 列表/撤销/轮换、状态/审计。
- 严格 `requestedWorkerId`，不做自动回退；离线目标任务 `waiting-for-worker`。
- lease_version 结果校验、过期租约恢复、取消优先、结果幂等。
- 非 loopback HTTP 默认拒绝；TLS 或显式 Tailscale 私网模式才可绑定私网 IP。
- Ubuntu systemd/env/install/backup/rollback 模板；2C2GB 控制面资源限制。
- 8 项 cloud service 自动化测试；真实 Worker 协议 + fake Codex fixture 本地联调。

### 未完成
- 腾讯云生产部署、Tailscale/TLS 远程、真实云服务器 Worker/Agent 任务。
- QQ 云端接入（QQ 仍留本地）；多实例数据库。

## V1.3.1 — 2026-11-11（WSL2 Linux Worker / 真实自动安装 / 跨环境执行）

### 新增
- WSL2 Ubuntu 24.04 Portable Worker 支持与 gateway 注册。
- Linux Agent 自动安装任务：审批计划 → Worker 官方 npm 安装 → `installed-awaiting-auth` → 登录后 `ready`。
- POSIX 项目路径支持、natural-language `Linux Worker` 路由、`requestedWorkerId` 调度。
- `waiting-for-worker` 状态；离线 Worker 任务等待恢复。
- 控制中心重启保留只读运行任务租约，避免立即重排重复执行。
- Worker 子进程 PATH 注入，支持 npm `#!/usr/bin/env node` shim。

### 真实验证
- Linux Codex `0.167.0` 官方 npm 安装、ChatGPT device auth 登录。
- 真实 Linux Codex 只读任务 `task-mwawrczw-ece0ll`：completed，exit 0，报告回传；Linux 项目 git 无改动。
- 真实 QQ：入站 `1280009546`，任务 `task-mwbtzx57-metixq`，Linux Worker `worker-96832c477607`，exit 0，QQ 出站 sent。
- Windows/Linux 双 Worker 调度；指定 Worker 领取。
- Linux Worker 离线→pending→重启恢复→claim；取消终止真实 Codex 进程。
- 31/31 自动化。
- 未完成：跨物理机器、真实断网/结果上传故障注入、云端。

## V1.3.0 — 2026-11-10（跨机器通信基础/设备生命周期）

### 新增
- 独立 Worker Gateway：管理面与 Worker 面分离；远程 Gateway 强制 TLS，非 loopback 无证书拒绝启动。
- Worker 协议版本检查；bootstrap → 独立设备 token；设备撤销、凭据轮换（self/admin）、`--rotate`。
- 指定 Worker 调度 `requestedWorkerId`；Gateway 仅暴露 Worker 协议接口，管理/配置/任务审批不暴露。
- Linux Agent 路径候选与 `which` 分支（未在 Linux 实机验证）。
- Worker 环境检测 5 秒缓存 + 单飞锁。

### 安全修复
- 写文件随机临时名 + `wx` 排他创建；`cleanText` 保留多行；项目 realpath 校验；未授权消息 seen 裁剪；重试状态清理；maxTasks 截断修复；QQ 急停统一持久化/取消；Worker start 失败拒绝启动；claim busy/租约/能力检查；控制 API Host 校验。

### 验证
- 31/31 自动化；loopback Gateway 双 Worker 实测；非 loopback TLS guard；撤销/协议拒绝。
- 未验收：真实跨物理机器、Linux、Tailscale、TLS 远程、自动安装、真实断网、云端。
- 真实 QQ V1.3 未执行（当前 login-required）；V1.2.2 QQ Codex E2E 仍有效。

## V1.2.2 — 2026-11-10（多 Agent 状态、故障转移与可靠性）

### 新增
- Agent 真实状态：ready/not-installed/awaiting-auth/unavailable/rate-limited/unsupported/degraded/unknown；区分安装、认证、最近真实调用。
- Codex rate-limit 故障转移：记录失败、生成 Claude 候选、等待本地 `approve-switch`，不自动切换；保留请求/实际 Agent、原因、尝试历史。
- 任务队列：start 时租约/取消二次校验；取消后禁止启动；重复结果幂等；急停取消 assigned/running/awaiting 任务并通知 Worker 终止子进程。
- Agent 健康从真实调用结果更新，仅登录不再冒充 ready。
- UI：Agent 状态、切换审批、请求/实际 Agent、尝试历史、报告位置。

### 验证
- 30/30 自动化。
- **真实 QQ Codex 端到端通过**：消息 `292175407` → 任务 `task-mwamrt5d-81ufhz` → Worker → Codex exit 0 → 报告 → QQ sent。
- Codex 健康 ready；Claude 真实 403 insufficient balance，故障转移审批机制已验证但 Claude 报告未完成。
- 真实 QQ E2E 已通过（Codex）；真实断网故障注入仍未完成。

## V1.2.1 — 2026-11-09（外部 Agent 审查修复）

### 修复
- **P0** Worker `agents` 对象归一化：插件/进程重启、注册/心跳后不再被清空；旧数组结构安全迁移；Codex/Claude 能力和任务领取恢复。
- **P1** 高风险任务审批：记录本地批准，但明确 `high-risk-not-auto-executed`，不再误报 permission-denied，也不执行危险操作。
- **P1** 心跳只续租 `worker.currentTaskId` 对应任务，避免旧任务永久卡住/新任务被误回收。
- **P2** `/config` 深合并，不再重置未提交的嵌套字段。
- **P2** `/backup` restore 同样执行 Worker 归一化。
- **P2** OneBot HTTP ingress token 使用 timing-safe 比较。
- 取消信号使用当前任务 ID；删除死代码；Claude Code 只读适配与文件清单。
- 自动化测试 27/27。

### 真实验证
- 真实手机 QQ Claude Code 任务 `task-mw9ezv0q-6ejy5w` completed/sent。
- 真实本地 Claude 任务 `task-mw9fda58-x31hm4` completed。
- 真实高风险审批任务失败原因明确，未执行危险操作。
- Codex 真实 QQ 任务仍因 ChatGPT usage limit 阻塞。

## V1.2.0-pre — 2026-11-09（Worker + Codex，真实 QQ 报告被额度阻塞）

### 新增
- Portable Worker：独立 Node 进程，注册/心跳/领取/执行/日志/结果/spool/取消/离线恢复。
- Agent Registry：Codex 固定清单、环境检测、认证状态、安装审批计划。
- Environment Inspector：OS/CPU/RAM/磁盘/Node/npm/Git/Codex/项目/环境变量名。
- Agent Runner：Codex 只读 `exec`，参数化 spawn、超时、日志、退出码、只读检查。
- Scheduler：能力/项目/在线匹配、租约、心跳续约、过期回收、重复 claim 拒绝。
- UI：Worker 管理、Agent Registry、安装审批、任务 Agent/Worker/进度/报告。
- 安全：Origin/JSON 校验、Worker token、Junction/符号链接路径校验、结果 spool。

### 验收
- 23/23 自动化；本地真实 Codex 任务 completed；真实 QQ 任务到达 Codex 但被 ChatGPT usage limit 拒绝（`task-mw9bos6g-yl7ey4`）。
- 未打最终通过 tag；需额度恢复/授权账号后重试真实 QQ 报告。

## V1.1.0 — 2026-11-09（真实 QQ 实机验收通过）

### 新增/修复
- 真实 NapCat OneBot **WebSocket 客户端**：连接 `ws://127.0.0.1:3001`、消费 message 事件、WS action 回复、断线退避重连。
- Token 来源支持环境变量或既有 NapCat OneBot JSON（`accessTokenFile`），token 不写入配置/日志/UI。
- 真实手机 5 条指令验收通过：DSH 状态、网络健康、Token、鲸鱼经验、当前任务。
- 记录真实入站 message_id、任务 ID、执行结果、出站状态；早期超时历史保留。
- 修复“查看当前运行任务”未识别；WS action 超时标记为 unknown，支持本地手动重发。
- 自动化测试 18/18；真实 QQ owner 配对；DSH 19:13 完整重启后连接/任务恢复。

### 安全边界
- 真实配对/私聊任务通过；未授权第二账号/群聊/高风险真实操作未执行，由自动化隔离测试覆盖。
- 未执行危险系统命令。

## V1.0.0 — 2026-11-09

### 新增
- 独立 DSH 插件 `the-one-agent-control`：QQ/OneBot（或 Mock）→ 身份校验 → 权限 → Task Manager → 受限执行 → 审计/回复。
- Task Manager：持久化任务、状态机（pending/awaiting_approval/running/completed/failed/cancelled/timeout）、查询/取消/重试/审批、message_id 去重、超时、紧急停止。
- 权限：稳定 QQ user_id、一次性私聊配对、owner/member、Level 1/2/3、群聊默认拒绝、私人命令不进群、QQ 不能批准高风险。
- 执行器：只读 Network Guardian/Model Hub/Memory Core；受限工作区列目录/写文件；路径白名单；无 shell。
- 设备：本机自动注册/心跳/能力；远程设备仅本地注册为离线只读；无扫描/无公网/无 SSH。
- UI「智能体控制」：总览、任务、设备、权限、Agent/技能；所有状态来自真实 API。
- 集成：Network Guardian `/state`、Model Hub `/state`、Memory Core `/memories`/`/skills`；任务 Token=0（不发起模型调用）。
- 安全：OneBot token 仅环境变量；`/qq/event` 无 token 拒绝；审计不记录凭据；Mock QQ 适配器仅测试。
- 文档：README、ARCHITECTURE、PERMISSIONS、QQ_INTEGRATION、DEVICES、SECURITY_REVIEW、TEST_REPORT。

### 测试
- 自动化 18/18：意图、路径、权限、配对、未授权、三服务查询、写入、审批、去重、超时、紧急停止、群聊、取消/重试、重载。
- 真实本机 E2E（Mock QQ，真实三服务）：网络/Token/记忆/写入/未授权/高风险审批/重复/群聊/紧急停止通过。
- Memory Core UTF-8 往返通过；唯一字面 `????` 记录归档隔离，未重建。

### 未完成
- 真实手机 QQ（NapCat 当前 login-required，OneBot 3001 未监听；DSH-IM QQ 未配置）。
- 真实远程设备/SSH/云执行。
- 完整 DSH 进程重启（需用户确认）。
- 通用 AI 自主任务/多 Agent。

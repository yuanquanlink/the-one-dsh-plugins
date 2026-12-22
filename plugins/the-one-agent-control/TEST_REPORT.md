# Agent Control 自动化与端到端测试报告

## V0.1 Linux DSH key / Sidecar（2026-11-19）

- 确认 DSH 0.2.2-rc.1 headless 认证：启动环境 `DEEPSEEK_API_KEY`，不启用 managed credentials。
- 合成 key 实测：不再 `MISSING_CREDENTIAL`，返回 `AUTH 401`，证明 env 读取路径正确；未使用真实 key。
- 新增 `dsh-model-check.sh`（隐藏输入、一次性、临时项目、hash 检查）和 sidecar/QQ Gateway 构件。
- sidecar 脚本 bash 语法、gateway `--check`、`node --check`、`git diff --check` 通过。
- 未执行真实 Linux 模型、未部署、未登录 QQ。

## V2.0 Cloud Autonomy 调查（2026-11-19）

- 云端 Control `/health` 200，版本 1.4.0；Tailscale 可达。
- Linux WSL 隔离安装 `@deepseek-ai/dsh@0.2.2-rc.1`（约 920MB），`dsh --profile headless --help` 通过。
- `dsh-readonly-smoke.sh --check` 通过；缺 key 正确拒绝，不打印 key；`bash -n` 全部模板通过。
- Linux 真实模型调用：**未通过**，`MISSING_CREDENTIAL`，缺独立 Linux 凭据；未使用 fake。
- 云 CPU/内存/磁盘/systemd 未验证：无 SSH/TAT 只读访问。
- 详细方案与资源/QQ/批准模板：`docs/DSH_CLOUD_AUTONOMOUS_V2_PLAN.md`、`cloud/deploy/linux/`。

## V1.5.2 DSH Executor 真实模型验收（2026-11-18）

- 真实 DSH Headless CLI：exit 0，约 17.8s，final completed，读取 app.js 并识别减法 Bug。
- 真实 DSH Executor：completed，约 27.4s，final 解析正确。
- 真实隔离 Worker + 本地 Cloud Service：`dsh-review`/`dsh` 任务 completed。
- smoke-project SHA-256 前后一致，只有 app.js。
- 未调用 Codex CLI。
- 隔离权限探针：read-only 拒绝写 `marker.txt`，但通过 `pwsh` 读取项目外 `C:\Windows\win.ini` 成功；真实 QQ 前必须增加读隔离。
- 详见 `docs/V1.5.2_DSH_REAL_MODEL_ACCEPTANCE.md` 与 `docs/V1.5.2_DSH_REAL_QQ_PREP.md`。

## V1.5.2 DSH Executor 本地模拟

- DSH Executor：**7/7**
- DSH Worker ↔ 本地 Cloud Service：**1/1**
- QQ mock → Cloud → DSH Worker → QQ mock：**1/1**
- 使用 fake `dsh` launcher，不调用真实模型、不读取真实 DSH 凭据，不依赖 Codex CLI。
- 真实 DSH 模型/账号、腾讯云生产、真实 QQ 仍未验收。

## V1.5.2 Scoped Bridge / 修复回归

- Windows auth：11/11
- Windows scoped 集成：6/6
- Scoped Bridge API：10/10
- 原 Cloud Service：8/8
- Cloud Bridge：9/9
- Bridge ↔ 本地 cloud service：1/1
- QQ-Cloud Adapter：20/20
- 宿主集成：8/8
- Worker 状态一致性：2/2
- V1.4 数据库迁移：2/2
- 主测试：51/51

## V1.4.0 Cloud Control Service（2026-11-13）

- Cloud service 自动化：**8/8 通过**（`cloud/test/control-service.test.mjs`）。
- 覆盖：admin auth、bootstrap 一次性/协议 426、Worker 注册/心跳、严格 Worker 目标、未授权 Worker、start/log/leaseVersion result、stale lease、重复 result 幂等、cancel 优先、revoke、非 loopback 无 TLS 拒绝、sourceMessageId 去重、未授权项目。
- 本地协议联调：真实 V1.3.1 Worker 进程 → cloud service → fake Codex fixture；任务 completed/exit0；离线任务 waiting-for-worker，Worker 恢复后领取完成。
- **fake Codex fixture 不是真实 Agent**；真实 Agent 执行证据见 V1.3.1。
- 原有测试：31/31。
- **未执行**：腾讯云部署、Tailscale/TLS 远程、真实云服务器任务、真实网络断线注入。

详细：`D:\dsh\docs\AGENT_CONTROL_V1.4_ARCHITECTURE.md`、`cloud/README.md`、`cloud/deploy/README.md`。

## V1.3.1 WSL2 Linux Worker 与自动安装（2026-11-11 00:45）

- 自动化：**31/31 通过**。
- WSL2：Ubuntu 24.04.5 LTS，Node v24.22.2，Git 2.43，普通用户 `the_one`。
- Linux Worker：`worker-96832c477607` 通过 Gateway 注册/心跳；平台 linux、版本 1.3.1。
- 自动安装：批准计划后由 Worker 执行官方 npm `@openai/codex@0.167.0`，安装到 `~/.local`，未复制 Windows 凭据；登录后 `ready`。
- 真实 Linux Codex：`task-mwawrczw-ece0ll` completed，exit 0；真实 Markdown 报告；项目 git 无改动。
- 真实 QQ 调用 Linux：入站 `1280009546`，任务 `task-mwbtzx57-metixq`，Worker `worker-96832c477607`，exit 0，QQ 出站 **sent**。
- 双 Worker：WindowsWorker + Ubuntu-Worker-2 均 ready；指定 Linux Worker 任务只由 Linux 领取。
- 断线：停止 Linux Worker → offline；创建任务保持 pending/waiting；重启恢复身份后领取并运行。
- 取消：Linux Codex 进程被终止，无残留 `codex exec`。
- 控制中心重启：运行中任务保留租约，不再被立即重排；该问题已修复并实测。
- 未完成：真实跨物理机器、真实网络断开/结果上传断线、云端。
- 真实 QQ V1.2.2 历史记录仍有效。

详细：`D:\dsh\docs\AGENT_CONTROL_V1.3.1_ACCEPTANCE.md`。

## V1.3.0 跨机器通信/设备生命周期（2026-11-10 21:42）

- 自动化：**31/31 通过**。
- Gateway：loopback HTTP `127.0.0.1:8787` 实测；非 loopback 无 TLS 时拒绝启动（实测端口不监听）。
- 第二独立 Worker：`worker-90cc1be7d95e` 通过 Gateway 注册/心跳/指定 claim；与宿主同机，**不是跨物理机器**。
- Gateway 匿名 rotate：403；设备撤销：通过，旧 token 随后被拒。
- 协议版本 999：注册 426。
- 安全修复：随机临时文件/wx、cleanText 多行、项目 realpath、seen 裁剪、重试字段、maxTasks、Worker 环境缓存、QQ 急停、start 失败拒绝、claim busy/租约检查、Host 校验。
- 未验收：真实跨物理机器、Linux、Tailscale、Gateway TLS 远程、自动安装、真实断网故障注入、云端部署。
- 真实 QQ V1.3 未执行（当前 NapCat login-required）；V1.2.2 QQ Codex 成功记录仍保留。

详细：`D:\dsh\docs\AGENT_CONTROL_V1.3.0_ACCEPTANCE.md`、`D:\dsh\docs\AGENT_CONTROL_V1.3.0_CLOUD_PLAN.md`。

## V1.2.2 多 Agent 与可靠性（2026-11-10 19:52）

- 自动化：**30/30 通过**。
- 真实 QQ E2E：**通过（Codex）**。
  - 入站消息 ID：`292175407`
  - 任务：`task-mwamrt5d-81ufhz`
  - Worker：`worker-9704dbf6b712`
  - Codex exit 0，任务 completed，QQ 出站 sent
  - 报告：`<USER_HOME>\.dsh\the-one-worker\artifacts\task-mwamrt5d-81ufhz.md`
- Agent 真实状态：Codex **ready**；Claude **rate-limited**（403 insufficient balance）。
- 故障转移：Codex rate-limit → Claude 候选、本地批准、未批准不切换；Claude 当前余额不足，未能完成真实报告。
- 租约/取消/start 二次校验：宿主测试通过；取消后不能启动；重复结果幂等。
- 重复 QQ 消息/重复 claim/超时/急停/未授权项目：宿主测试通过。
- Worker agents 归一化/重启恢复：通过。
- 结果上传 spool：实现存在；未做真实断网故障注入。
- 真实 QQ Claude 历史成功：`task-mw9ezv0q-6ejy5w` completed/sent（余额耗尽前）。
- Codex 报告另列出 8 项后续加固项，见验收报告。

详细报告：`D:\dsh\docs\AGENT_CONTROL_V1.2.2_ACCEPTANCE.md`。

## V1.2.1 Portable Worker / Agent（2026-11-09 23:35）

- 自动化：**27/27 通过**（core + worker-core + host）。
- A 环境发现：Worker 真实检测 Codex `0.167.0-alpha.3.2`、Claude Code `2.1.233`、Node/Git/Windows/CPU/RAM/磁盘。
- B 安装模拟：缺失 Codex → fixed-version install plan/awaiting_approval；未修改真实安装。
- C 真实 Codex 本地任务：`task-mw9a16ls-imk8h4` completed，exit 0，真实报告。
- C2 真实 Claude Code 本地任务：`task-mw9fda58-x31hm4` completed，exit 0，真实报告。
- D 真实 QQ Claude Code：`task-mw9ezv0q-6ejy5w` **completed/sent**，真实报告已回 QQ（用户提供）。
- D2 真实 QQ Codex：`task-mw9bos6g-yl7ey4` 到达 Worker/Codex，但 ChatGPT **usage limit**，exit 1；**未通过，不得冒充**。
- E 权限：CSRF 403、未授权项目拒绝、重复 claim 拒绝、取消、高风险审批明确不执行、参数化无 shell。
- F 离线恢复：Worker 停止时任务持久化 pending，重启后领取。
- G 重复派发：第二次 claim 返回 null。
- H 兼容：四插件 API 200，其他四插件 git 干净，鲸鱼 hash 未变。
- P0/P1/P2 审查修复：见 `D:\dsh\docs\AGENT_CONTROL_V1.2.1_REVIEW_FIXES.md`。

详细阻塞与日志：`D:\dsh\docs\AGENT_CONTROL_V1.2_ACCEPTANCE.md`、`D:\dsh\docs\AGENT_CONTROL_V1.2.1_REVIEW_FIXES.md`。

## 0. V1.1 真实 QQ 实机验收（2026-11-09 19:26）

- NapCat **online**；OneBot **WebSocket** `127.0.0.1:3001` 已监听；Agent Control `connected=true`。
- 真实 owner 配对成功（脱敏 `31***57`）；真实手机 5 条命令全部由 QQ 发出、DSH 执行、QQ 返回。
- 5 条命令的入站消息 ID、任务 ID、执行结果、出站状态见下表。
- 早期网络/Token 各一条 WS action 超时（`failed`/`unknown`）历史保留；随后手机重发成功，用户确认收到网络结果；不修改历史数据。
- 真实 QQ 安全场景中：配对/owner/私聊任务已实测；未授权第二账号、群聊、高风险真实操作未执行（由自动化隔离测试覆盖，见第 1 节）。
- DSH 19:13 完整重启后，QQ WS、身份、任务恢复；四款原插件 API 正常。

### 真实手机五条命令

| 手机指令 | 入站消息 ID | 任务 ID | 执行 | 出站 |
| --- | --- | --- | --- | --- |
| 查看 DSH 状态 | `403229255` | `task-mw96armu-ivbh7n` | completed | sent |
| 检查网络健康 | `1330430652` | `task-mw96n472-td67sh` | completed，L1–L6 真实结果 | sent（用户确认收到） |
| 今天用了多少 Token | `629148460` | `task-mw96ciqd-abswfu` | completed，Model Hub 真实数据 | sent |
| 之前鲸鱼遮挡文字怎么解决的 | `1865238722` | `task-mw96bp86-p8w0ep` | completed，3 条 verified + 来源 | sent |
| 查看当前运行任务 | `1447275258` | `task-mw96jtqo-bx6cwg` | completed | sent（手机已收到） |

- 配对任务：`task-mw969d9w-hkn3e5`，completed/sent，owner 已绑定。
- 任务自身 Token：全部 0，`source=none`；Agent Control 不调用模型。

## 1. 自动化测试

命令：

```powershell
& '<USER_HOME>\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe' --test --test-force-exit tests/core.test.mjs tests/host.test.mjs
```

结果：**18 / 18 通过，0 失败**（`tests/last-run.txt`）。

覆盖：

- 意图路由：network/tokens/memory/tasks/project/status/summary/write/high-risk/unsupported；
- 写入解析、绝对路径/`..`/扩展名拒绝；
- owner/member/紧急停止权限；
- 稳定 user_id、脱敏、任务字段；
- 未授权不创建任务；
- 配对码绑定 owner；
- Level 1 网络/Token/记忆真实适配器（Mock 服务）；
- Level 2 受限写入与越权失败；
- Level 3 审批拒绝、文件无副作用；
- 重复 message_id 去重；
- 超时（300–1000ms 限制，模拟延迟 1.6s）；
- 紧急停止阻断；
- 群聊未授权拒绝；
- 取消/重试；
- OneBot HTTP 入站鉴权、出站 `send_private_msg`；
- OneBot WebSocket 连接、事件接收、出站 action；
- 插件重载保留 identity/tasks，不自动重跑。

## 2. 真实本机 E2E（Mock QQ，真实三服务 API）

证据：`D:\dsh\docs\evidence\agent-control-e2e.json`。

使用 Agent Control 的 Mock QQ 入站/outbox；Network Guardian、Model Hub、Memory Core 为真实运行 API。**不是手机 QQ 实测。**

| 测试 | 结果 | 证据 |
| --- | --- | --- |
| 1 网络状态 | completed；返回 L1–L6 实际结果 | task `task-mw8qzaq1-r8fhvw` |
| 2 Token | completed；返回 Model Hub 真实总量（402 请求 / 190,959,036 totalTokens，费用未知） | `task-mw8qzaxs-tz4ftq` |
| 3 记忆 | completed；3 条 verified 记忆 + 来源 `D:\dsh\dsh-whale-skin-安装说明.md` | `task-mw8qzb5l-vf06jh`，memoryIds `seed-living-ocean-2/1`、`seed-exp-whale-blur` |
| 4 本机低风险写入 | completed；写入 `D:\dsh\agent-control-workspace\agent-control-e2e.md`，51 bytes | `task-mw8qzbdd-r8nml9` |
| 5 未授权用户 | `ignored=unauthorized`，不创建任务 | `e2e-unauth` |
| 6 高风险审批 | 初始 `awaiting_approval`；文件仍存在；本地 reject → `cancelled`；文件仍存在 | `task-mw8qzbkk-l3xpfc` |
| 7 重复消息 | 第二次 `duplicate=true`；task_delta=1 | `e2e-duplicate` |
| 群聊 | 未授权群 `group-not-authorized`，不创建任务 | `e2e-group` |
| 紧急停止 | 新消息 `blocked=emergency-stop`；task_delta=0 | `/emergency` 实测 |

任务 Token 均为 **0**、`source=none`；V1.0 Agent Control 不发起模型调用。

## 3. 任务字段验证

实际任务包含：Task ID、source、createdAt、userId（脱敏视图）、deviceId、taskType、status、requiredLevel、agent、skills、executeDevice、logs、result、tokens、memoryIds、error。持久化于 `~/.dsh/the-one-agent-control/state.json`。

## 4. QQ 状态

- 真实 QQ：**online**。NapCat 已登录，OneBot WS `127.0.0.1:3001` 已连接。
- Agent Control UI/health 真实显示 `connected=true`；断线时显示离线并重连。
- 真实手机五条命令已通过；Mock/WS 测试仍单独记录，不冒充手机实机。

### 真实安全测试边界

- 真实电话配对/owner 私聊任务：通过。
- 未授权第二账号、真实群聊普通消息、真实高风险操作未执行；这些由自动化隔离测试覆盖（未授权、群聊、去重、L3 审批拒绝、路径/超时/紧急停止）。
- 真实 QQ 断线重连：审计中有 `qq-ws-disconnected`/`qq-ws-connected`，最终恢复在线。
- 未执行任何危险系统命令。

## 5. 失败/恢复

| 场景 | 结果 |
| --- | --- |
| 写入路径 `../escape.md` | failed，路径安全拒绝 |
| 高风险删除 | 拒绝后 cancelled，文件未删 |
| 任务超时 | timeout，仅一个任务记录 |
| 重复投递 | 1 个任务 |
| 插件重载 | 身份/任务保留，pending/running 不自动重跑 |
| 真实 QQ 断线 | 实际离线状态可显示；真实重连未测 |
| 完整 DSH 重启 | **未主动执行**（当前会话使用中，需用户确认） |

## 6. Memory Core 编码验收

- 原始 `data.json` 为 UTF-8、无 BOM、0 个 U+FFFD；seed/项目记忆中文正常。
- 实际测试记录：中文/英文/特殊符号/长文本 title/content 往返 **完全一致**；read-back 正确；测试记录随后删除。
- 唯一损坏记录 `mem-mw80qvoo-3q9ai6`：标题/中文已为字面 `????`，发生在更早的 PowerShell HTTP 客户端编码层，非文件存储层；无可信未损坏备份，**未猜测重建**，已归档隔离，不再注入。
- 原库备份：`D:\dsh\backups\agent-control-preflight-20261109-120701`。
- 证据：`D:\dsh\docs\evidence\memory-encoding-evidence.json`。

## 7. 未验证 / 不能声称通过

- 真实手机 QQ 收发、OneBot 平台实际重放行为；
- 图片/文件/语音附件；
- 真实远程设备/SSH/云服务器；
- 完整 DSH 进程重启；
- 通用 AI 自由推理/多 Agent 自主执行；
- 正式技能执行/审批链（Agent Control 只读 Memory 技能目录）。

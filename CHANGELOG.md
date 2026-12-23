# 更新日志

本文件汇总 **The One · DSH Plugins Suite** 的公开发布记录，以及四个插件目录里已有 CHANGELOG、README 与 GitHub Release 中写明的版本。

整理原则：

- 只收录仓库内已有文字和 GitHub 公开发布，不补写未记载的功能。
- 公开 git 历史目前只有一次提交：`f77f33d`（2026-12-22，`feat: initial sanitized public release of The One DSH plugin suite`）。更早的逐版本开发记录保存在各插件 CHANGELOG 中，那些提交没有进入本公开仓库。
- 插件 CHANGELOG 里的本机路径、备份目录和机器名不在此重复。
- 各插件更细的条目仍以插件自己的 CHANGELOG 为准。

---

## 套件公开发布

### [v1.4.0] — 2026-12-22

GitHub Release：[v1.4.0 — Initial Sanitized Public Release (4 DSH Plugins)](https://github.com/yuanquanlink/the-one-dsh-plugins/releases/tag/v1.4.0)

Release 说明原文要点：

- 包含 `the-one-agent-control`（v1.4.0，local code complete / cloud E2E pending）、`the-one-memory-core`（v1.0.0）、`the-one-model-hub`（v1.0.0）、`the-one-network-guardian`（v1.0.0）。
- 已移除凭据与私人路径。

同日提交 `f77f33d` 将上述四个插件作为脱敏公开套件放入本仓库。根目录 README 当时写明：本地代码与安全构件就绪，腾讯云生产环境尚未验收。

版本对照（公开发布时仓库内文件）：

| 来源 | Agent Control | Memory Core | Model Hub | Network Guardian |
| --- | --- | --- | --- | --- |
| GitHub Release v1.4.0 | v1.4.0 | v1.0.0 | v1.0.0 | v1.0.0 |
| 各插件 `package.json` | `1.4.0` | `1.0.0` | `1.0.0` | `1.0.0` |
| Agent Control README 标题 | V1.5.2（开发中） | — | — | — |
| Agent Control CHANGELOG 最新条目 | V2.0 Cloud Autonomy（2026-11-19，调查/设计，未部署） | — | — | — |

因此：套件 tag 是 `v1.4.0`，但 Agent Control 目录同时保存了 1.4.0 之后的本地开发文档。这些后续版本没有单独的 GitHub Release。

---

## the-one-agent-control

详细条目见 [`plugins/the-one-agent-control/CHANGELOG.md`](plugins/the-one-agent-control/CHANGELOG.md)。下列日期与结论均来自该文件。

### V2.0 Cloud Autonomy — 2026-11-19（调查/设计，未部署）

- 写出 `docs/DSH_CLOUD_AUTONOMOUS_V2_PLAN.md`。
- 只读确认当时云端 Control `/health` 返回 200（版本 1.4.0）且 Tailscale 可达；无 SSH/TAT，云资源指标未验证。
- 新增 Linux 隔离模板 `cloud/deploy/linux/`。
- 在 WSL 隔离安装并验证 `dsh --profile headless --help` 与 `dsh-readonly-smoke.sh --check`；无独立 Linux key，真实模型调用未通过（`MISSING_CREDENTIAL`）。
- 新增 `cloud/sidecar/` 最小 sidecar / QQ Gateway 部署构件。
- 未执行真实 key 模型、未部署、未登录 QQ、未修改生产服务。

### V1.5.2 — 2026-11-18（Scoped Bridge + DSH Executor）

- Scoped Bridge：独立 Bridge Token、`/bridge/v1/*`、scope、限流、撤销/轮换、审计。
- DSH Executor：官方 `dsh --profile headless --json`，默认关闭；真实模型完成一次 smoke-project 只读审查（`app.js` 哈希未变）。
- 测试记录：DSH Executor 7/7、DSH Worker 1/1、QQ DSH 闭环 1/1。真实模型验收见 `docs/V1.5.2_DSH_REAL_MODEL_ACCEPTANCE.md`。
- 真实权限探针：read-only 阻止写文件，但当时 PowerShell 仍可读取项目外文件。
- 未部署腾讯云、未启用真实 QQ。

### V1.4.0 — 2026-11-13（headless Cloud Control Service）

- 新增独立 Node headless 控制服务 `cloud/control-service.mjs`，SQLite 持久任务/Worker/审计。
- 兼容 V1.3.1 Portable Worker 协议；非 loopback HTTP 默认拒绝。
- 8 项 cloud service 自动化测试；真实 Worker 协议 + fake Codex fixture 本地联调。
- 未完成：腾讯云生产部署、Tailscale/TLS 远程、真实云服务器 Worker/Agent 任务、QQ 云端接入。

这是 GitHub Release 与 `package.json` 标注的 Agent Control 版本。

### V1.3.1 — 2026-11-11（WSL2 Linux Worker）

- WSL2 Ubuntu 24.04 Portable Worker、Linux Agent 自动安装、指定 Worker 调度。
- CHANGELOG 记录真实 Linux Codex 只读任务完成，以及真实 QQ 调用 Linux Worker 后出站 sent。
- 自动化 31/31。未完成：跨物理机器、真实断网/结果上传故障注入、云端。

### V1.3.0 — 2026-11-10（跨机器通信基础）

- 独立 Worker Gateway；远程 Gateway 强制 TLS。
- 自动化 31/31。未验收：真实跨物理机器、Linux 实机、Tailscale、TLS 远程。

### V1.2.2 — 2026-11-10

- Agent 真实状态、Codex 限流后的故障转移审批、任务队列租约与取消。
- CHANGELOG 记录真实 QQ Codex 端到端通过。自动化 30/30。

### V1.2.1 — 2026-11-09

- Worker `agents` 归一化、高风险任务审批语义、心跳续租等修复。自动化 27/27。

### V1.2.0-pre — 2026-11-09

- Portable Worker、Agent Registry、只读 Codex runner。自动化 23/23。真实 QQ 报告当时被额度阻塞。未打最终通过 tag。

### V1.1.0 — 2026-11-09

- 真实 NapCat OneBot WebSocket 客户端；CHANGELOG 记录真实手机 5 条指令验收通过。自动化 18/18。

### V1.0.0 — 2026-11-09

- 独立 DSH 插件：QQ/OneBot（或 Mock）→ 身份校验 → 权限 → Task Manager → 受限执行 → 审计/回复。
- 自动化 18/18。当时未完成：真实手机 QQ、真实远程设备、完整 DSH 进程重启。

---

## the-one-memory-core

详细条目见 [`plugins/the-one-memory-core/CHANGELOG.md`](plugins/the-one-memory-core/CHANGELOG.md)。

### V1.0.0 — 2026-11-08

- 四层长期记忆（用户/项目/会话/经验）、项目知识库、经验复用、标准技能中心与受控候选技能进化。
- 通过 DSH `ctx.systemPrompt.section` 注入已验证 active 记忆；候选/归档/删除不注入。
- 关键词检索；语义模型不可用时降级，不调用付费 embedding。
- CHANGELOG 记录自动化 17/17。已知限制：无 embedding 语义检索；技能测试为静态校验；正式候选技能等待用户批准。

插件 README 的测试节后来写的是 17/17（core 8 + host 9）；同目录 `tests/last-run.txt` 记录 18 tests / 18 pass。本次 Linux 复查 `npm test` 为 18/18。公开仓库未改这些历史文件。

---

## the-one-model-hub

详细条目见 [`plugins/the-one-model-hub/CHANGELOG.md`](plugins/the-one-model-hub/CHANGELOG.md)。

### V1.0.0 — 2026-11-08

- 通过 DSH `llm/stream` 捕获真实 provider usage，不保存聊天正文。
- 本地 `usage.jsonl` 持久化；费率、项目归属、日/月/项目预算（80%/100% 提醒，只提醒不拦截）。
- 不记录 API Key、请求正文、消息内容；仅 loopback API。
- CHANGELOG 记录自动化 17/17。已知：无历史回填；无 provider 逐请求账单；费用为配置费率估算。

---

## the-one-network-guardian

详细条目见 [`plugins/the-one-network-guardian/CHANGELOG.md`](plugins/the-one-network-guardian/CHANGELOG.md)。

### V1.0.0-final — 2026-11-08（正式封版）

- L6 复用 DSH 模型配置与凭据，请求服务商 `/models` 做认证检查；零计费对话调用。
- 区分「DSH 模型网络」与「DSH 模型认证」；按 401/403/429/404/5xx/无 Key/网络失败给出不同结果。
- CHANGELOG 记录 model-auth 6 项，总计 39 tests。
- 修复：DSH 后端 401/403 不再让 L6 一直告警；总体状态在凭据有效且其余层健康时可以是 `ok`。

`package.json` 仍为 `1.0.0`。插件 README 标题为「V1.0.0（最终封版）」。

### V1.0.0 — 2026-11-08（封版）

- L6 不再把 401/403 当作正常；总体状态按 `fail > warn > ok` 计算，忽略 `na`。
- 历史升级为完整报告快照；自动检测间隔最小 1 分钟。
- CHANGELOG 记录 29/29 通过。
- 同文件记载当时的本机回滚路径与 tag `v1.0.0`；这些属于插件原仓库历史，未出现在本公开套件的 git tag 中。本套件 GitHub tag 只有 `v1.4.0`。

---

## 相关但不在本仓库内

- [ascii-whale-overlay](https://github.com/yuanquanlink/ascii-whale-overlay)：独立仓库。GitHub 发布记录中有 `v3.0.0`。根目录 README 曾误链到本仓库不存在的 `extras/ascii-whale-overlay/`。

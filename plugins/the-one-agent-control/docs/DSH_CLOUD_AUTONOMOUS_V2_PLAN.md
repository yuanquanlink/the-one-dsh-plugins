# The One DSH · 云端自治计划 V2.0 调查报告

- 时间：2026-11-19
- 状态：**只读调查与设计；未修改生产云、Windows Worker、系统账户、防火墙；未购买服务器；未创建 QQ 登录；未部署**
- 目标：Windows 关机后，手机 QQ → 腾讯云 QQ Gateway → Cloud Control → Linux DSH Headless → 结果回 QQ
- 本报告在第一个需要生产变更/额外付费的操作前停止。

## A. 当前云服务器是否足以承载 DSH

### 已独立验证

Tailscale 节点：

```text
vm-0-9-ubuntu  100.94.118.96  linux  active; relay "sfo"
```

只读健康检查：

```text
GET http://100.94.118.96:8788/health
HTTP 200
{"ok":true,"version":"1.4.0","protocolVersion":1}
```

可确认：

- Cloud Control 服务在运行；
- 现有版本仍报告 `1.4.0`；
- Tailscale 可达（当前经由 DERP relay sfo，非直连）。

### 无法独立验证的云资源

当前没有获得以下只读通道：

- SSH 公钥/密码（`Permission denied (publickey,password)`）；
- Tailscale SSH（host key/权限不可用）；
- TAT/qcloud CLI（本机未安装，未使用生产 token）；
- Admin token 不可读取。

因此以下项目**未经实测**：

- CPU/内存/磁盘/可用空间；
- Ubuntu 精确版本与 systemd 服务状态；
- SQLite 文件大小/增长；
- Node、Docker、容器运行时；
- 当前 CVM 的实际负载与 OOM 风险。

部署文档记录为 Ubuntu 24.04.5、2 vCPU / 2 GB、Node 24.22.3；这是文档事实，不是本轮实测。

### 结论

**不能确认 2C2GB 足以同时运行 Control + QQ Gateway + DSH Executor。**

按保守估算：

| 模块 | 预计内存 |
|---|---|
| Ubuntu + systemd + 基础服务 | 300–500 MB |
| Cloud Control + SQLite | 100–300 MB |
| Linux DSH Headless（单任务） | 400 MB–1 GB（Node + 会话/工具） |
| Linux QQ Gateway/NapCat/OneBot | 800 MB–1.5 GB |
| 余量/缓存 | 300 MB+ |

2 GB 只能勉强跑 Control + 一个 DSH 任务，且没有 QQ Gateway 余量；并发或模型上下文较大时存在 OOM 风险。

**A 结论：不够稳妥；需要至少 4 GB，推荐 8 GB 或独立 CVM。**

## B. 推荐部署架构与资源消耗

### 推荐：独立 `dsh-runtime` CVM（首选）

Linux 资源限制模板：`cloud/deploy/linux/dsh-executor.service`；QQ 隔离模板：`cloud/deploy/linux/qq-gateway.compose.yml`；逐项批准清单：`cloud/deploy/linux/APPROVAL_CHECKLIST.md`。

```text
手机 QQ
  → 云端 QQ Gateway（NapCat/OneBot，仅 loopback/Tailscale）
  → Cloud Control（鉴权/队列/SQLite，现有服务或同机隔离实例）
  → Linux Worker（非 root）
  → DSH Headless（独立 profile，read-only）
  → 授权项目副本（每任务独立目录）
  → Result Notifier → QQ Gateway → 手机 QQ
```

建议配置：

- **4 vCPU / 8 GB RAM / 60–100 GB SSD**；
- 或最低 2 vCPU / 4 GB，只跑单任务且无并发；
- 独立 CVM 与现有生产 Control 分离，降低升级/故障域风险；
- 若预算受限：保留现有 2C2GB Control，另建 `dsh-runtime` 2C4GB；QQ Gateway 与 DSH 同机时优先 8GB。

组件隔离：

1. `qq-gateway`：独立非 root 用户/容器，仅 loopback 或 Tailscale 暴露 OneBot；无公网监听。
2. `cloud-control`：现有 Node/SQLite；不与 DSH 共享用户。
3. `dsh-exec`：独立非 root 用户/容器；只读挂载项目副本；不挂载 Docker socket、宿主根目录、SSH 私钥、用户 home。
4. `result-notifier`：可由 QQ Gateway 进程负责；与执行器仅通过受控本地队列/HTTP 通信。
5. 凭据分离：
   - DSH 模型凭据 → 独立 `dsh-exec` 用户/容器 secret；
   - QQ 凭据 → QQ Gateway 用户/容器；
   - Bridge Token → Control/Worker 专用文件；
   - Admin Token 不进执行器。

systemd/容器要求：

- 非 root 用户运行；
- `MemoryMax`/CPUQuota/pids limit；
- 自动重启，但崩溃循环上限；
- journald/日志轮转；
- 只读根文件系统（容器）+ 可写临时目录；
- 只允许模型 API/Cloud 出口；拒绝公网入站；
- 任务超时/取消/进程组清理；
- DSH 退出后回收子进程（容器 PID namespace 或 systemd KillMode=control-group）。

### 复用现有 CVM 对比

| 方案 | 成本 | 安全/资源 |
|---|---|---|
| 复用 2C2GB | 无新增 | 资源不足、与生产 Control 同故障域、QQ Gateway 风险高；不推荐 |
| 新 2C4GB | 新增 | 最小可行，单任务；QQ Gateway 可能紧张 |
| 新 4C8GB | 新增 | **推荐**，可隔离 DSH/QQ/Control，留并发余量 |
| 新独立 VM + 隔离网络 | 最高 | 最强隔离，但维护成本高 |

**没有购买或调整任何 CVM。**

## C. Linux DSH 真模型运行测试结果

### 本轮新增交付

Linux 隔离部署模板已创建于 `cloud/deploy/linux/`：

- `setup-isolated-dsh.sh`：在私有前缀安装 `@deepseek-ai/dsh@0.2.2-rc.1`，复制合成项目，不改系统服务/账户；
- `dsh-readonly-smoke.sh`：临时项目副本 + read-only + hash 检查；`--check` 不调用模型；
- `install-dsh-model-key.sh`：root-only，从 0600 源文件安装独立模型 key，不打印；
- `dsh-executor.service`：非 root、只读项目、MemoryMax/CPUQuota/TasksMax；
- `qq-gateway.compose.yml`：loopback-only QQ Gateway 模板；
- `cloud-control-limits.conf`：Control 资源/网络限制；
- `inventory-readonly.sh`：只读云盘点；
- `APPROVAL_CHECKLIST.md`：逐项批准清单。

已实测：

- `setup-isolated-dsh.sh` 在 WSL 隔离前缀安装成功；
- `dsh --version` -> `0.2.2-rc.1`；
- `dsh --profile headless --help` 通过；
- `dsh-readonly-smoke.sh --check` 通过（合成 key 仅用于 presence 检查，不调用模型）；
- 缺 key 时正确输出 `MODEL_KEY_MISSING`，不打印 key；
- 所有 shell 模板 `bash -n` 通过；
- 临时安装/项目已清理。

### 真实模型仍未通过

Linux 真实调用：

```text
MISSING_CREDENTIAL: llm-deepseek: no API key for provider route "deepseek-official"
```

原因：WSL 没有可用的独立 Linux key；未复制 Windows 凭据、未使用 fake launcher。
需用户提供独立 Linux key 后执行 `dsh-readonly-smoke.sh run`。

### 已完成（隔离 WSL，非生产）

环境：

```text
Ubuntu 24.04.5 LTS (WSL2)
Node v24.22.2
npm 11.19.1
```

官方 npm 包：

```text
@deepseek-ai/dsh@0.2.2-rc.1
engines.node >=24.9.0
```

在隔离前缀安装：

```text
/tmp/dsh-linux
安装体积约 920 MB
```

实际验证：

```text
dsh --version  -> 0.2.2-rc.1
dsh --profile headless --help
```

Linux headless 帮助与 Windows 一致，支持：

```text
--json
--session-id
--permission-mode
--approval-policy
--add-dir
```

创建合成项目副本：

```text
/tmp/dsh-linux-acceptance/project/app.js
SHA-256 931ca159...d3ef2
```

### 未通过：真实模型调用

真实运行：

```text
dsh --profile headless \
  --patch hardened.patch.yml \
  --permission-mode read-only \
  --approval-policy never \
  --json
```

结果：

```text
EXIT=1
MISSING_CREDENTIAL: llm-deepseek: no API key for provider route "deepseek-official"
```

原因：

- WSL 环境没有可用的独立 `DEEPSEEK_API_KEY`；
- 未复制 Windows DSH 凭据；
- 未伪造 key、未使用 fake launcher、未绕过登录。

结论：

- **Linux CLI 安装/启动/headless profile 已验证；**
- **Linux 真实 DeepSeek 模型调用未完成**；
- 需要用户提供**独立、合法授权**的 Linux 模型凭据（不经过聊天明文，不复制 Windows 凭据文件）；
- 之后才能验证结果解析、超时、取消、退出码、消耗和 Linux 隔离。

### Linux 隔离环境现状

- WSL 有 `unshare`/user namespace（可创建 `unshare -Ur -m`）；
- 无 `bwrap`、Docker、Podman、firejail；
- 安装容器/沙箱需要系统变更，未执行；
- 生产目标建议使用独立非 root 用户 + 只读挂载/容器，而不是依赖 WSL。

## D. QQ Gateway 上云方案

### 当前事实

Windows 上运行 NapCat：

- 进程：`NapCatWinBootMain.exe`、`QQ.exe`；
- 监听：`127.0.0.1:5283`、`127.0.0.1:6099`（仅 loopback）；
- 因此 **Windows 关机后无法接收 QQ 消息**。

### 候选

1. **NapCat Linux（Docker/原生）+ OneBot**：
   - 需要用户扫码登录 QQ；
   - 仅监听 loopback/Tailscale；
   - 容器独立，不暴露管理端口；
   - 需要账号兼容性和多端登录风险评估。
2. **LLOneBot/Lagrange 等**：
   - 需要独立评估协议稳定性、账号风险、维护状态；
   - 不自行导入登录凭据。
3. 保留 Windows NapCat 仅作备用：
   - 不满足 Windows 关机目标。

### 账号/风控

- 不自动登录生产 QQ；
- 不由代理创建登录会话；
- 同一 QQ 在 Windows 与 Linux 同时登录可能导致互踢/风控；
- 必须由用户决定：迁移账号、使用测试账号或保留单端登录；
- owner 配对、私聊白名单、群聊拒绝、消息去重、断线恢复保持现有逻辑。

### 建议

- QQ Gateway 独立容器/用户；
- OneBot 端口只绑定 `127.0.0.1` 或 Tailscale 地址；
- 公网入站为零；
- Gateway 与 DSH 执行器不使用同一个 Linux 用户；
- 登录二维码/验证码由用户本人完成，不进入聊天记录。

### 登录与回滚模板

模板：`cloud/deploy/linux/qq-gateway.compose.yml`，执行前替换为已批准、版本固定的镜像。

1. 创建无登录 `qq-gateway` 用户；`data/napcat` 权限 0700。
2. 经用户批准后启动 compose。
3. 用户本人从受控终端/日志查看登录二维码并扫码；不复制二维码/凭据到聊天。
4. 验证 OneBot/WebUI 仅监听 `127.0.0.1`，公网不可达。
5. 持久化目录只做加密主机快照；不回传到 Windows/git/聊天。
6. 回滚：停止容器 → 恢复上一镜像/快照 → 重新登录（如会话失效）。
7. Windows NapCat 与 Linux 同时登录同一账号的风险由用户决定；测试期间不得同时在线。

## E. 生产备份、升级、回滚和恢复

### 现有 Control（如果升级）

```bash
sudo AC_DATA_DIR=/var/lib/the-one-agent-control \
     AC_BACKUP_DIR=/var/backups/the-one-agent-control \
     bash cloud/deploy/backup.sh
sqlite3 <backup.sqlite> "PRAGMA integrity_check;"
```

步骤：

1. 备份 SQLite/WAL + 当前 release。
2. 停止 `agent-control-cloud.service`。
3. 新 release 独立目录，保留旧 release。
4. 启动后验证 `/health`、Worker 心跳、Admin bridge-clients。
5. 迁移失败则停止并恢复备份；不得伪造健康状态。
6. 回滚：停止服务 → `rollback.sh` 旧 release → 恢复数据库 → 启动验证。

### 新 `dsh-runtime` CVM

- 全新服务器不涉及现有 SQLite；但仍需部署前快照/镜像。
- DSH workspace 每任务独立，不保留可写项目；日志轮转。
- 首次部署先不接 QQ，只本地/远程 worker 验证。
- 不在生产 Control 上直接安装 DSH 运行时。

## F. Windows 完全关机后的端到端验收方案

前置：

- 云端 QQ Gateway 已登录并收到消息；
- 云端 DSH 独立模型凭据可用；
- Linux Worker 已注册；
- Bridge scope 固定到测试 Worker/project；
- Windows 仅作为观测端，不提供 QQ/NapCat/Worker/DSH。

步骤：

1. 关闭/停止 Windows NapCat、Windows Worker（需用户批准；本轮未做）。
2. 手机 QQ 发送 owner 私聊 `/cloud-review`。
3. 云端 QQ Gateway 接收消息并去重。
4. Control 创建 `dsh-review` 任务，持久化到 SQLite。
5. Linux Worker claim → DSH Headless → 真实模型只读审查。
6. 结果回 Control，Notifier 通过 QQ Gateway 回手机。
7. 检查：
   - 任务 completed；
   - 结果内容正确；
   - 项目副本哈希不变；
   - 无 Codex；
   - Windows 全程离线；
   - 日志/资源/取消/重启恢复。
8. 再次测试取消、超时、QQ 断线重连、Worker 重启。

**当前未执行，因为没有云端 QQ 登录、Linux 凭据和部署批准。**

## G. 需要单独批准的操作

### 必须由你批准/提供

1. **独立 Linux 模型凭据**：通过安全渠道提供，不复制 Windows 凭据；用于真实 Linux DSH 模型验收。
2. **只读云访问**：TAT 只读命令输出或授权 SSH 只读账户，用于 CPU/内存/磁盘/systemd/Node/Docker 检查；不提供生产 token。
3. **CVM 资源决定**：购买/升级到 4C8GB（推荐）或 2C4GB；不自动购买。
4. **系统变更**：创建 `dsh-exec`/QQ Gateway 用户、目录、ACL、容器运行时、只读挂载。
5. **网络变更**：Tailscale/防火墙出口白名单；不开放公网入站。
6. **QQ 账号**：由你本人完成 Linux QQ/NapCat 登录；不由代理导入凭据或创建会话。
7. **Cloud Control 升级/重启**和备份恢复演练。
8. **真实手机 QQ 验收**。

### 当前停止点

以上均未执行。没有生产部署、没有购买、没有修改云/系统账户/防火墙、没有创建 QQ 登录、没有 commit/push。

## H. 风险与未决项

- 2C2GB 资源不足，可能 OOM。
- Linux DSH 真模型未验收（缺独立凭据）。
- 云端 QQ 登录未准备；账号多端风险未评估。
- Windows 关机端到端未测试。
- 云端读取隔离/网络出口尚未在 Linux 上实测。
- 现有 Cloud Control 版本 1.4.0，是否需要升级 scoped Bridge/DSH 任务类型需后续批准。
- 没有真实云指标，无法给出精确容量结论。

## 结论

- **A**：当前 2C2GB 不能确认足够；倾向不足，需要至少 4GB、推荐 8GB 或独立 CVM。
- **B**：推荐独立 `dsh-runtime` + 非 root/容器隔离 + 独立 QQ Gateway；不建议把 QQ/DSH 直接塞进现有 2C2GB 生产。
- **C**：Linux CLI 已安装并验证 headless 启动；**真实模型调用因缺独立 Linux 凭据未通过**，不得声称通过。
- **D**：Linux QQ Gateway 可行但需账号登录和多端风险评估；当前 Windows NapCat 关机即失联。
- **E/F**：方案已列出，未执行。
- **G**：等待你批准上述生产/系统/付费操作。

本报告是**调查与设计**，不是部署或真实验收报告。

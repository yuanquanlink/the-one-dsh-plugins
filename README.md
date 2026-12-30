> **The One 系列**：本仓库为 The One 体系成员，相关仓库：[the-one-life](https://github.com/yuanquanlink/the-one-life) · [the-one-mobile](https://github.com/yuanquanlink/the-one-mobile) · [genesis-os](https://github.com/yuanquanlink/genesis-os) · [agent-hub](https://github.com/yuanquanlink/agent-hub)。

# The One · DSH Plugins Suite

<p align="center">
  <strong>面向 DeepSeek Harness（DSH）的模块化插件套件</strong><br>
  受控远程执行 · 分层长期记忆 · 真实 Token / 人民币预算 · 六层网络与服务健康监测
</p>

<p align="center">
  <a href="https://github.com/yuanquanlink/the-one-dsh-plugins/releases/tag/v1.4.0"><img src="https://img.shields.io/github/v/release/yuanquanlink/the-one-dsh-plugins?style=flat-square&label=Release" alt="Release v1.4.0"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-22c55e?style=flat-square" alt="License: MIT"></a>
  <a href="#plugins"><img src="https://img.shields.io/badge/Plugins-4-2563eb?style=flat-square" alt="Plugins: 4"></a>
  <a href="#install"><img src="https://img.shields.io/badge/Node.js-%3E%3D22-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js >= 22"></a>
  <a href="https://linkyuan-space.pages.dev/projects/dsh-plugins/"><img src="https://img.shields.io/badge/Project%20Page-linkyuan--space-0ea5e9?style=flat-square" alt="Project page"></a>
  <a href="https://github.com/yuanquanlink/the-one-dsh-plugins/stargazers"><img src="https://img.shields.io/github/stars/yuanquanlink/the-one-dsh-plugins?style=flat-square&color=f59e0b" alt="GitHub stars"></a>
</p>

<p align="center">
  <a href="#plugins">插件一览</a> ·
  <a href="#install">安装与快速开始</a> ·
  <a href="#architecture">架构</a> ·
  <a href="#status">当前状态</a> ·
  <a href="#principles">设计原则</a> ·
  <a href="#layout">目录导览</a> ·
  <a href="#docs">文档索引</a> ·
  <a href="#history">开发历程</a> ·
  <a href="#verification">验证范围</a> ·
  <a href="CHANGELOG.md">更新日志</a>
</p>

> **A modular Harness Engineering plugin suite for DeepSeek Harness (DSH)** — permissioned remote Agent control, layered long-term memory, real token/CNY cost governance, and six-layer network health diagnostics.
>
> **一套面向 DeepSeek Harness（DSH）的模块化 Harness 工程插件套件**：覆盖受控远程执行、分层长期记忆、真实 Token 与人民币预算治理、以及六层网络/设备/服务健康监测。

> **Privacy & Security**: This public release excludes local credentials, runtime logs, databases, backups, and machine-specific paths (`<USER_HOME>` / `<OWNER_QQ>` / `<OWNER_EMAIL>`).

开发历程中收录了当时在本机 DSH 里留下的历史截图，见 [开发历程](#history)。这些是 2026-11-08 至 11-09 的界面记录，不是当前版本的实时截图。四个插件的 UI 仍需安装进本机 DSH 后才能看到；这里不放生成图或示意图冒充实拍。

供 dsh-market 使用的插件截图副本位于 `plugins/<name>/screenshots/`，由各插件目录下的 `screenshots.json` 以相对路径声明；原图保留在 `docs/history-assets/`。

---

<a id="plugins"></a>

## 插件一览

| 插件 | 公开版本 | 职责 | 文档与测试 |
| --- | --- | --- | --- |
| [**`the-one-agent-control`**](plugins/the-one-agent-control/) | `package.json` 为 `1.4.0`；插件 README 写到 V1.5.2（开发中） | **本地代码完成 / 云端端到端待验收**：QQ/OneBot 网关适配、Scoped Bridge、DSH Executor、隔离模型代理（`model-proxy.mjs`）、非 root systemd 单元与回滚脚本 | [README](plugins/the-one-agent-control/README.md) · [ARCHITECTURE](plugins/the-one-agent-control/ARCHITECTURE.md) · [PERMISSIONS](plugins/the-one-agent-control/PERMISSIONS.md) · [SECURITY_REVIEW](plugins/the-one-agent-control/SECURITY_REVIEW.md) · [TEST_REPORT](plugins/the-one-agent-control/TEST_REPORT.md) · [CHANGELOG](plugins/the-one-agent-control/CHANGELOG.md) |
| [**`the-one-memory-core`**](plugins/the-one-memory-core/) | `v1.0.0` | 分层长期记忆、项目知识库、可复用技能与受控自我进化 | [README](plugins/the-one-memory-core/README.md) · [CHANGELOG](plugins/the-one-memory-core/CHANGELOG.md) · [tests/](plugins/the-one-memory-core/tests/) |
| [**`the-one-model-hub`**](plugins/the-one-model-hub/) | `v1.0.0` | 模型管理、真实 Token 用量、人民币成本核算与按项目预算 | [README](plugins/the-one-model-hub/README.md) · [CHANGELOG](plugins/the-one-model-hub/CHANGELOG.md) · [tests/](plugins/the-one-model-hub/tests/) |
| [**`the-one-network-guardian`**](plugins/the-one-network-guardian/) | `v1.0.0` | 六层网络、设备与本地服务健康诊断中心 | [README](plugins/the-one-network-guardian/README.md) · [SPEC](plugins/the-one-network-guardian/SPEC.md) · [CHANGELOG](plugins/the-one-network-guardian/CHANGELOG.md) · [tests/](plugins/the-one-network-guardian/tests/) |

相关但不包含在本仓库中的项目：

| 项目 | 说明 |
| --- | --- |
| [**`ascii-whale-overlay`**](https://github.com/yuanquanlink/ascii-whale-overlay) | DSH ASCII 鲸鱼氛围层补丁（独立仓库，当前发布 `v3.0.0`）。羽化 Canvas 2D 文字避让蒙版（`Range.getClientRects()`），无全局模糊，不覆盖主题 token。[中文说明](https://github.com/yuanquanlink/ascii-whale-overlay/blob/main/README.zh-CN.md) · [`patch-ascii-whales.py`](https://github.com/yuanquanlink/ascii-whale-overlay/blob/main/patch-ascii-whales.py) |

每个插件自带 `package.json`、`cordis.patch.yml`、`README.md` 和 `tests/`。Memory Core、Model Hub、Network Guardian、Agent Control 另有各自的 `CHANGELOG.md`。套件级汇总见根目录 [CHANGELOG.md](CHANGELOG.md)。

---

<a id="install"></a>

## 安装与快速开始

这些插件面向已安装的 **DeepSeek Harness**。本仓库是脱敏后的源码套件，**不是**可单独 `npm install` 启动的应用，也没有根目录 `package.json`；四个插件各自是独立的 npm 包。

### 通过 npm 一键安装（发布后可用）

```sh
dsh plugin --profile web add the-one-agent-control
dsh plugin --profile web add the-one-memory-core
dsh plugin --profile web add the-one-model-hub
dsh plugin --profile web add the-one-network-guardian
```

把 `web` 换成你的 DSH profile 名。若某个版本发布不足 24 小时，pnpm 的 release-age 机制会跳过它，此时在包名后写明版本（例如 `dsh plugin --profile web add the-one-memory-core@1.0.0`）。

### 环境要求

- DeepSeek Harness（插件文档中的本机实测版本为 `0.2.2-rc.1`）
- Node.js `>= 22`（各插件 `package.json` 的 `engines` 字段）
- 可选：NapCat / OneBot，仅 Agent Control 的真实 QQ 通道需要

### 获取源码

```sh
git clone https://github.com/yuanquanlink/the-one-dsh-plugins.git
cd the-one-dsh-plugins
```

也可从 [Release v1.4.0](https://github.com/yuanquanlink/the-one-dsh-plugins/releases/tag/v1.4.0) 下载源码包。

### 安装到 DSH（本地源码）

各插件 README 也记录了 DSH 的本地插件安装 / `plugin_manager` 方式。把路径换成你克隆后的插件目录，不要沿用作者机器上的 `D:\dsh\plugins\...`。

以 Network Guardian 为例（其余三个插件相同，只改目录名）：

1. 打开 DSH → 设置 → 插件 → 添加插件 → 从本地安装
2. 指向本仓库中的 `plugins/the-one-network-guardian`
3. 安装后启用；左侧应出现对应页面

`plugin_manager` 写法（路径按你的克隆位置替换）：

```text
plugin_manager install_bundle  target: <REPO>/plugins/the-one-network-guardian
plugin_manager set_bundle      target: the-one-network-guardian  enabled: true
```

四个插件对应的侧栏入口（来自各插件 README）：

| 插件 | 侧栏页面 |
| --- | --- |
| `the-one-agent-control` | 智能体控制 |
| `the-one-memory-core` | 记忆与技能 |
| `the-one-model-hub` | 模型与成本 |
| `the-one-network-guardian` | 网络与设备 |

建议安装顺序：先装 Network Guardian、Model Hub、Memory Core，再装 Agent Control。Agent Control 会只读查询前三个插件的 loopback API。

### 装好后可以先做的事

1. **Network Guardian**：打开「网络与设备」，点「重新检测」，查看六层结果。L6 的模型认证检查请求服务商 `/models`，插件文档写明这不是计费对话调用。
2. **Model Hub**：在 DSH 里正常对话一次，打开「模型与成本」查看真实 Token。未配置费率时费用显示为未知，不会用 ¥0 代替。
3. **Memory Core**：打开「记忆与技能」。自动提取只处理带显式长期标记的消息，候选记忆需确认后才会注入。
4. **Agent Control**：打开「智能体控制」→「权限中心」生成一次性配对码。真实 QQ 需要本机 NapCat/OneBot 已登录；未连接时不要把 Mock 结果当成生产验收。

更细的配置、API 和限制见各插件 README。

### 运行自动化测试

测试使用 Node 内置测试运行器，不需要先 `npm install`。在对应插件目录执行：

```sh
cd plugins/the-one-memory-core && npm test
cd plugins/the-one-model-hub && npm test
cd plugins/the-one-network-guardian && npm test
cd plugins/the-one-agent-control && npm test
```

Agent Control 还有多组额外脚本（`test:bridge`、`test:cloud`、`test:dsh-executor` 等），见 [`plugins/the-one-agent-control/package.json`](plugins/the-one-agent-control/package.json)。本次在 Linux 云端环境中的实际结果见 [验证范围](#verification)。

---

<a id="architecture"></a>

## 架构

```mermaid
flowchart TB
    User["User / QQ / OneBot / Local UI"] --> AC["the-one-agent-control<br/>Remote Commands · Permissions · Task Queue · Worker"]
    AC --> MH["the-one-model-hub v1.0.0<br/>Model Registry · Real Token Usage · CNY Budgets"]
    AC --> MC["the-one-memory-core v1.0.0<br/>Layered Memory · Project Knowledge · Controlled Evolution"]
    AC --> NG["the-one-network-guardian v1.0.0<br/>6-Layer Network / Device / Service Diagnostics"]
```

Agent Control 是控制面：身份校验、权限、任务队列和受限执行。它通过 loopback HTTP 读取另外三个插件的状态，不复制它们的存储。Model Hub 从 DSH `llm/stream` 捕获 provider 返回的真实 usage；Memory Core 只注入已启用记忆；Network Guardian 做六层探测并给出建议，不自动改系统设置。

公开 Release 把套件标为 `v1.4.0`。Agent Control 目录里还保留了后续本地开发文档（V1.5.x / V2.0 调查），这些版本**没有**单独打成 GitHub Release。详见 [当前状态](#status) 和 [CHANGELOG.md](CHANGELOG.md)。

---

<a id="status"></a>

## Cloud V0.1 Status (Honest Snapshot)

以下状态说明保留自公开发布时的 README，未改写结论：

- **Local code & security primitives ready**: Scoped Bridge, SQLite Control Queue, DSH Executor, isolated `model-proxy.mjs` (budget journal + fail-closed), hardened `dsh-executor.service` (`InaccessiblePaths` + `ProtectProc=invisible`), and `qq-gateway.mjs` OneBot adapter.
- **Not yet verified in Tencent Cloud production**: Real cloud DeepSeek Key, NapCat/QQ cloud login, real cloud QQ → DSH end-to-end loop, peak memory validation (1.9 GiB vs 4 GiB), full OS filesystem read sandboxing, and rebuilding the deployment zip from the latest local code.
- **Cross-platform test note**: Windows `chmod` semantics cause the budget-journal permission test to differ from Linux; Linux verification is still pending.

补充核对（2026-12-23，只根据本仓库文件与 GitHub 公开发布记录）：

- GitHub Release / tag 目前只有 [`v1.4.0`](https://github.com/yuanquanlink/the-one-dsh-plugins/releases/tag/v1.4.0)，说明为 Initial Sanitized Public Release。
- `the-one-agent-control/package.json` 版本是 `1.4.0`；同目录 README 标题是「V1.5.2（开发中）」；CHANGELOG 还记录了 2026-11-19 的 V2.0 云端自治调查（未部署）。
- Agent Control 插件 README 写明：真实 QQ / 腾讯云仍为 BLOCKED；read-only 限制了写入，但启用真实 QQ 前仍需完成读隔离。

---

<a id="principles"></a>

## 设计原则

1. **Permissioned Execution** — Remote commands pass through explicit allowlists, task leases, and constrained worker execution rather than unbounded shell access.
2. **Traceable Evidence** — Acceptance reports, security reviews, changelogs, and automated unit tests live alongside every plugin.
3. **Budget & Reliability Visibility** — Token usage, CNY costs, and six-layer service health are treated as first-class operational signals.
4. **Controlled Memory Evolution** — Long-term memory and skills are layered and auditable instead of unbounded prompt stuffing.

---

<a id="layout"></a>

## 目录导览

```text
the-one-dsh-plugins/
├── README.md                         # 本页：定位、安装、架构、验证范围
├── CHANGELOG.md                      # 套件级变更汇总（来自各插件 CHANGELOG 与公开发布）
├── LICENSE                           # MIT
├── .gitignore
├── docs/                             # 开发历程、设计、验证与历史截图
│   ├── development-history.md
│   ├── design/
│   ├── verification/
│   ├── parts/
│   └── history-assets/
└── plugins/
    ├── the-one-agent-control/        # 远程控制、Worker、云端控制面、安全与测试
    │   ├── lib/                      # host / client / 核心逻辑 / QQ 云适配
    │   ├── worker/                   # Portable Worker 与 DSH Executor
    │   ├── cloud/                    # headless 控制服务、部署模板、sidecar
    │   ├── docs/                     # V1.4–V2.0 调查与验收报告
    │   ├── tests/                    # 插件与集成测试
    │   └── *.md                      # README、架构、权限、安全审查、测试报告
    ├── the-one-memory-core/          # 分层记忆、知识库、技能与受控进化
    ├── the-one-model-hub/            # 模型目录、Token 与人民币预算
    └── the-one-network-guardian/     # 六层网络 / 设备 / 服务健康中心
```

`ascii-whale-overlay` 不在本仓库目录树中，见 [yuanquanlink/ascii-whale-overlay](https://github.com/yuanquanlink/ascii-whale-overlay)。

---

<a id="history"></a>

## 开发历程

这套插件从 2026-11-07 晚上给 DSH 加鲸鱼氛围层开始。11-08 一天内完成 Network Guardian、Model Hub 和 Memory Core 三个基础插件，并在当晚做了四插件集成验收。11-09 起新增 Agent Control，从 QQ 控制面逐步演进到 Portable Worker、Linux Worker 和云端控制服务；11-18 至 11-27 继续做 QQ 云端桥接和云端候选。

- [逐版本开发历程](docs/development-history.md)
- 设计：[套件架构](docs/design/suite-architecture.md) · [Agent Control 权限与安全演进](docs/design/agent-control-security-evolution.md) · [云端架构与部署设计](docs/design/cloud-architecture.md)
- 验证：[验证记录摘要](docs/verification/verification-summary.md)
- 分篇：[Network Guardian](docs/parts/network-guardian.md) · [Model Hub](docs/parts/model-hub.md) · [Memory Core](docs/parts/memory-core.md) · [Agent Control](docs/parts/agent-control.md) · [Portable Worker 与 Worker Gateway](docs/parts/portable-worker-and-gateway.md)

---

<a id="docs"></a>

## 文档索引

### 套件

- [更新日志](CHANGELOG.md)
- [MIT 许可证](LICENSE)
- [项目介绍页](https://linkyuan-space.pages.dev/projects/dsh-plugins/)
- [Release v1.4.0](https://github.com/yuanquanlink/the-one-dsh-plugins/releases/tag/v1.4.0)

### Agent Control

- [README](plugins/the-one-agent-control/README.md) · [ARCHITECTURE](plugins/the-one-agent-control/ARCHITECTURE.md) · [PERMISSIONS](plugins/the-one-agent-control/PERMISSIONS.md) · [DEVICES](plugins/the-one-agent-control/DEVICES.md) · [QQ_INTEGRATION](plugins/the-one-agent-control/QQ_INTEGRATION.md)
- [SECURITY_REVIEW](plugins/the-one-agent-control/SECURITY_REVIEW.md) · [TEST_REPORT](plugins/the-one-agent-control/TEST_REPORT.md) · [CHANGELOG](plugins/the-one-agent-control/CHANGELOG.md)
- 云端：[cloud/README.md](plugins/the-one-agent-control/cloud/README.md) · [部署手册](plugins/the-one-agent-control/cloud/deploy/README.md) · [Linux 隔离模板](plugins/the-one-agent-control/cloud/deploy/linux/README.md) · [sidecar](plugins/the-one-agent-control/cloud/sidecar/README.md)
- 阶段报告：[`docs/`](plugins/the-one-agent-control/docs/)（含 V1.5.2 真实模型验收、读隔离准备、V2.0 云端自治计划）

### 其余插件

- Memory Core：[README](plugins/the-one-memory-core/README.md) · [CHANGELOG](plugins/the-one-memory-core/CHANGELOG.md)
- Model Hub：[README](plugins/the-one-model-hub/README.md) · [CHANGELOG](plugins/the-one-model-hub/CHANGELOG.md)
- Network Guardian：[README](plugins/the-one-network-guardian/README.md) · [SPEC](plugins/the-one-network-guardian/SPEC.md) · [CHANGELOG](plugins/the-one-network-guardian/CHANGELOG.md)

### 相关仓库

- [ascii-whale-overlay](https://github.com/yuanquanlink/ascii-whale-overlay)
- [agent-hub](https://github.com/yuanquanlink/agent-hub) — Local-first multi-engine AI Agent task hub with SQLite Inbox/Outbox & SHA-256 approval gates
- [wechat-ai-agent](https://github.com/yuanquanlink/wechat-ai-agent) — 5-layer WeChat AI Agent MVP with webhook verification, dedup, debounce & memory
- [windows-live-island](https://github.com/yuanquanlink/windows-live-island) — Windows Dynamic Island desktop overlay for notifications & Agent events

---

<a id="verification"></a>

## 验证范围

本节只记录**已经核对过的事实**。插件 README / TEST_REPORT 里的历史本机验收仍然有效，但那些结果来自作者当时的 Windows / WSL / DSH 环境，不是这次云端复查跑出来的。

### 仓库与发布（2026-12-23）

| 项 | 结果 |
| --- | --- |
| 默认分支 | `main`：首次脱敏发布为 `f77f33d`，此后已合入 README 升级与开发历程文档（`#1`、`#2`）及 The One 系列互链 |
| Release / tag | 仅 `v1.4.0` |
| CI | 当前仓库没有 `.github/workflows`（干净 Linux 上仍有 2 个测试失败，暂未接入 CI） |
| 界面截图 | 插件运行界面截图已随开发历程整理在 `docs/history-assets/`（共 5 张） |
| `extras/ascii-whale-overlay/` | 目录不存在；独立仓库 [yuanquanlink/ascii-whale-overlay](https://github.com/yuanquanlink/ascii-whale-overlay) 存在 |

### 本次 Linux 环境中的 Node 测试

环境：Linux，Node.js `v22.24.0`，未安装 DSH Desktop / DSH CLI。日期：2026-12-23。

| 命令 | 结果 |
| --- | --- |
| `plugins/the-one-memory-core` → `npm test` | 18 tests，18 pass，0 fail |
| `plugins/the-one-model-hub` → `npm test` | 17 tests，17 pass，0 fail |
| `plugins/the-one-network-guardian` → `npm test` | 39 tests，37 pass，**2 fail** |
| `plugins/the-one-agent-control` → `npm test` | 34 tests，32 pass，0 fail，2 skipped |

Network Guardian 失败项：

1. `DNS failure is reported as a failure without leaking IPs`：测试假定 `definitely-missing-host.invalid` 解析失败。本环境的 DNS（`198.18.0.53`）会给 `.invalid` 返回地址，L4 因此得到 `ok`。
2. `report route is text/plain and includes the disclaimer`：干净 `HOME` 下还没有检测报告时，`GET /report` 返回 404，测试期望 200。

Agent Control 默认 `npm test` 跳过的 2 项：非 Windows 上的 DSH desktop host WebSocket 集成；以及 `worker-runtime` 里仅 Windows 执行的子进程用例。

仓库内共有 **29** 个 `*.test.mjs` 文件。Agent Control 默认脚本只跑其中 4 个。其余文件在同一 Linux 环境中逐个执行的结果：

- 多数集成测试通过（含 cloud bridge、QQ mock 闭环、model-proxy 单元测试、cloud control service）。
- `tests/host.test.mjs`：整文件跳过（需要 Windows DSH desktop runtime 与本机 `ws`）。
- `tests/model-proxy-dsh.test.mjs`、`tests/model-proxy-linux-real.test.mjs`：跳过（本机没有对应 DSH CLI 路径）。
- `tests/qq-cloud-auth.test.mjs`：12 tests，11 pass，**1 fail**。用例要读取 `tests/fixtures/test-cert.pem` 与 `test-key.pem`，公开仓库里没有这两个文件。

因此：**当前不能把「全套测试在干净 Linux / GitHub Actions 上全绿」写成事实。** 本次也没有加入会失败的 CI 工作流。未在本次环境中验证：DSH 插件安装与侧栏 UI、真实 QQ、真实模型调用、腾讯云部署。

### 明确未做的事

- 没有在本次环境安装或启动 DeepSeek Harness。
- 历史界面截图见 `docs/history-assets/`；未额外运行实时云端界面抓取。
- 没有把历史 TEST_REPORT 中的 51/51、真实 QQ 消息 ID 等数字重新跑一遍。

---

## 反馈与许可

问题与建议请到 [GitHub Issues](https://github.com/yuanquanlink/the-one-dsh-plugins/issues)。请勿粘贴真实凭据、QQ 号或本机路径。

本项目基于 [MIT 许可证](LICENSE) 开源。

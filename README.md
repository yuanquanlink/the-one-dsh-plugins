# The One · DSH Plugins Suite

[![Stars](https://img.shields.io/github/stars/yuanquanlink/the-one-dsh-plugins?style=flat-square&color=f59e0b)](https://github.com/yuanquanlink/the-one-dsh-plugins/stargazers)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e?style=flat-square)](LICENSE)
[![Plugins](https://img.shields.io/badge/Plugins-4-2563eb?style=flat-square)](#plugins-overview)
[![Node.js](https://img.shields.io/badge/Node.js-ESM-339933?style=flat-square&logo=nodedotjs&logoColor=white)](#)

> **A modular Harness Engineering plugin suite for DeepSeek Harness (DSH)** — combining permissioned remote Agent control, layered long-term memory, real token/CNY cost governance, and six-layer network health diagnostics.
>
> **一套面向 DeepSeek Harness（DSH）的模块化 Harness 工程插件套件**：覆盖受控远程执行、分层长期记忆、真实 Token 与人民币预算治理、以及六层网络/设备/服务健康监测。

> **Privacy & Security**: This public release excludes local credentials, runtime logs, databases, backups, and machine-specific paths (`<USER_HOME>` / `<OWNER_QQ>` / `<OWNER_EMAIL>`).

---

## Architecture Overview

```mermaid
flowchart TB
    User["User / QQ / OneBot / Local UI"] --> AC["the-one-agent-control (v1.4.0)<br/>Remote Commands · Permissions · Task Queue · Worker"]
    AC --> MH["the-one-model-hub (v1.0.0)<br/>Model Registry · Real Token Usage · CNY Budgets"]
    AC --> MC["the-one-memory-core (v1.0.0)<br/>Layered Memory · Project Knowledge · Controlled Evolution"]
    AC --> NG["the-one-network-guardian (v1.0.0)<br/>6-Layer Network / Device / Service Diagnostics"]
```

---

## Plugins Overview

| Plugin | Version | Responsibility | Docs & Tests |
| --- | --- | --- | --- |
| [**`the-one-agent-control`**](plugins/the-one-agent-control/) | `v1.4.0` | **Local code complete / Cloud E2E pending**: QQ/OneBot gateway adapter, scoped bridge, DSH executor, isolated model proxy (`model-proxy.mjs`), non-root systemd units & rollback scripts | [README](plugins/the-one-agent-control/README.md) · [ARCHITECTURE](plugins/the-one-agent-control/ARCHITECTURE.md) · [PERMISSIONS](plugins/the-one-agent-control/PERMISSIONS.md) · [SECURITY_REVIEW](plugins/the-one-agent-control/SECURITY_REVIEW.md) · [TEST_REPORT](plugins/the-one-agent-control/TEST_REPORT.md) |
| [**`the-one-memory-core`**](plugins/the-one-memory-core/) | `v1.0.0` | Layered long-term memory, project knowledge base, reusable skills & controlled self-evolution | [README](plugins/the-one-memory-core/README.md) · [CHANGELOG](plugins/the-one-memory-core/CHANGELOG.md) · [tests/](plugins/the-one-memory-core/tests/) |
| [**`the-one-model-hub`**](plugins/the-one-model-hub/) | `v1.0.0` | Model management, real token usage tracking, CNY cost accounting & per-project budgets | [README](plugins/the-one-model-hub/README.md) · [CHANGELOG](plugins/the-one-model-hub/CHANGELOG.md) · [tests/](plugins/the-one-model-hub/tests/) |
| [**`the-one-network-guardian`**](plugins/the-one-network-guardian/) | `v1.0.0` | Six-layer network, device & local service health diagnostics center | [README](plugins/the-one-network-guardian/README.md) · [SPEC](plugins/the-one-network-guardian/SPEC.md) · [tests/](plugins/the-one-network-guardian/tests/) |
| [**`ascii-whale-overlay`**](extras/ascii-whale-overlay/) | `v3` | Dynamic ASCII whale ambiance overlay for DSH UI — feathered Canvas 2D text-node avoidance mask (`Range.getClientRects()`), zero blur, no theme token overrides | [说明文档](extras/ascii-whale-overlay/README.zh-CN.md) · [`patch-ascii-whales.py`](extras/ascii-whale-overlay/patch-ascii-whales.py) |

## Cloud V0.1 Status (Honest Snapshot)

- **Local code & security primitives ready**: Scoped Bridge, SQLite Control Queue, DSH Executor, isolated `model-proxy.mjs` (budget journal + fail-closed), hardened `dsh-executor.service` (`InaccessiblePaths` + `ProtectProc=invisible`), and `qq-gateway.mjs` OneBot adapter.
- **Not yet verified in Tencent Cloud production**: Real cloud DeepSeek Key, NapCat/QQ cloud login, real cloud QQ → DSH end-to-end loop, peak memory validation (1.9 GiB vs 4 GiB), full OS filesystem read sandboxing, and rebuilding the deployment zip from the latest local code.
- **Cross-platform test note**: Windows `chmod` semantics cause the budget-journal permission test to differ from Linux; Linux verification is still pending.

---

## Design Principles

1. **Permissioned Execution** — Remote commands pass through explicit allowlists, task leases, and constrained worker execution rather than unbounded shell access.
2. **Traceable Evidence** — Acceptance reports, security reviews, changelogs, and automated unit tests live alongside every plugin.
3. **Budget & Reliability Visibility** — Token usage, CNY costs, and six-layer service health are treated as first-class operational signals.
4. **Controlled Memory Evolution** — Long-term memory and skills are layered and auditable instead of unbounded prompt stuffing.

## Structure

```text
the-one-dsh-plugins/
├── plugins/
│   ├── the-one-agent-control/      # Remote control, cloud/worker, security & tests
│   ├── the-one-memory-core/        # Layered memory, knowledge & evolution
│   ├── the-one-model-hub/          # Model registry, token & CNY budget tracking
│   └── the-one-network-guardian/   # 6-layer network/device/service health center
├── LICENSE
└── README.md
```

Each plugin is self-contained with its own `package.json`, `cordis.patch.yml`, `README.md`, `CHANGELOG.md`, and `tests/`.

## Related Projects

- [**agent-hub**](https://github.com/yuanquanlink/agent-hub) — Local-first multi-engine AI Agent task hub with SQLite Inbox/Outbox & SHA-256 approval gates
- [**wechat-ai-agent**](https://github.com/yuanquanlink/wechat-ai-agent) — 5-layer WeChat AI Agent MVP with webhook verification, dedup, debounce & memory
- [**windows-live-island**](https://github.com/yuanquanlink/windows-live-island) — Windows Dynamic Island desktop overlay for notifications & Agent events

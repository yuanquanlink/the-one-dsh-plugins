# Agent Control（智能体控制）

> 第四个插件，也是版本最多的一个。本地 git 从 2026-11-09 到 11-13 有 23 次提交、24 个 tag，之后还有 11-18 至 11-27 的 V1.5 系列和云端候选。

## 它解决什么问题

让用户用手机 QQ 给本机 DSH 发指令，查看状态、检查网络、查询用量、检索记忆，之后还能把只读代码审查交给 Codex、Claude Code 或 DSH 执行，并把报告发回 QQ。前提是远程入口不能变成任意命令执行。

## 核心链路

```text
QQ / OneBot（或 Mock）
  → 身份校验（稳定 QQ 用户 ID、一次性私聊配对）
  → 权限（owner / member，三级权限，群聊默认拒绝）
  → 任务管理（持久化、状态机、去重、超时、取消、重试、审批）
  → 受限执行（只读查询其他插件；白名单写入；无 shell）
  → 审计与回复
```

## 版本演进

| 版本 | 日期 | 新增能力 |
| --- | --- | --- |
| V1.0.0 | 11-09 | QQ/OneBot 控制面、任务管理、权限、受限执行 |
| V1.1.0 | 11-09 | 真实 NapCat OneBot WebSocket；真实手机 QQ 5 条指令通过 |
| V1.2 | 11-09 至 11-10 | Portable Worker、Agent Registry、Codex/Claude 只读执行、故障转移审批 |
| V1.3 | 11-10 至 11-11 | Worker Gateway、设备生命周期、WSL2 Linux Worker |
| V1.4.0 | 11-13 | headless 云端控制服务、SQLite 队列 |
| V1.5 系列 | 11-18 | QQ 云端适配、Scoped Bridge、DSH Executor |
| V2.0 | 11-19 | 云端自治调查与设计 |

## 有意思的细节

- **审查意见真的改了代码**：V1.2.0-pre 期间，本地 Codex 只读审查指出了结果回传丢失、路径联接绕过等问题；V1.2.1 根据真实 QQ 发起的 Claude Code 审查报告修复了 7 类问题，包括 Worker 能力在重启后被清空的 P0 问题。
- **不冒充**：文档多次写明没有完成的部分，例如「不把本机第二个 Worker 进程称为真实跨机器」「不能用 Claude/本地结果冒充」Codex 的真实 QQ 结果。
- **额度阻塞**：V1.2 期间 Codex 因账号用量上限无法完成真实 QQ 任务，直到 V1.2.2 才通过。

## 截图

![11-09 Agent Control V1.0「智能体控制」总览](../history-assets/2026-11-09-agent-control-v1-overview.png)

截图中 QQ 显示为离线，界面提示可以完成本地和模拟测试。

## 相关文档

- [权限与安全演进](../design/agent-control-security-evolution.md)
- [云端架构与部署设计](../design/cloud-architecture.md)
- [Portable Worker 与 Worker Gateway](portable-worker-and-gateway.md)

# Portable Worker 与 Worker Gateway

> Agent Control V1.2 至 V1.4 里逐步成形的执行层。它把「接收指令的控制面」和「真正运行 Agent 的进程」分开。

## Portable Worker（V1.2.0-pre，11-09）

- 独立的 Node 进程，负责注册、心跳、领取任务、执行、记录日志、回传结果、结果暂存、取消和离线恢复。
- 配合 Agent Registry 保存 Agent 的固定清单；Environment Inspector 只读检查系统、Node、Git、Agent 版本和登录状态。
- Agent Runner 以只读方式、参数化地启动 Codex 或 Claude Code，不拼接 shell 命令；执行前后比较 git 状态。
- Scheduler 按能力、项目和在线状态匹配 Worker，使用租约和心跳续租。
- 安全：Worker 使用独立 Token，控制端只存哈希；校验目录联接和符号链接，防止绕过路径检查。

## Worker Gateway（V1.3.0-pre，11-10）

- 把管理面和 Worker 面分开。Gateway 只暴露 Worker 协议接口，不暴露配置、审批等管理接口。
- 非本机地址绑定时必须有 TLS 证书，否则拒绝启动；Worker 固定校验证书。
- 设备注册：一次性引导 Token 换成独立设备 Token；支持协议版本检查、设备撤销和凭据轮换。
- 任务可以指定 Worker。

## Linux Worker（V1.3.1，11-11）

- 支持 WSL2 Ubuntu 24.04 上的 Worker。
- Linux Agent 自动安装任务：先生成审批计划，再由 Worker 用官方 npm 安装，安装后等待登录，登录后才算就绪。没有复制 Windows 上的凭据。
- 目标 Worker 离线时任务进入等待；控制中心重启时保留运行中只读任务的租约，避免重复执行。

## 云端复用（V1.4，11-13）

V1.4 的 headless 云端控制服务兼容 V1.3.1 的 Worker 协议，Worker 主动向外轮询，因此不需要在 Worker 一侧开放入站端口。任务必须指定 Worker，不做自动回退；租约版本防止过期结果覆盖。

## 验证到哪一步

- 同一台 Windows 上的第二个 Worker 进程（V1.3.0-pre）。
- 同一台物理机上的 Windows 与 WSL2 Linux 两个 Worker（V1.3.1）。
- 本地云服务与真实 Worker 进程联调（V1.4）。

真实跨物理机器、Tailscale / TLS 远程和云服务器上的 Worker 都没有验收。

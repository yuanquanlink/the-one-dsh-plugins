# 设备管理说明

## 已实现

- **本机设备**自动注册：稳定 ID（hostname/platform/arch 哈希前缀）、名称、Windows 类型、OS、在线状态、最后心跳、owner 授权、能力列表。
- **远程设备注册**：本地 API/UI 可登记名称、类型、OS、离线/只读授权；不会自动发现、不会扫描局域网、不会开公网端口、不会 SSH。
- 任务记录 `deviceId`/`executeDevice`，当前只在本机执行。
- 心跳每 30 秒更新本机时间；设备能力只列 `read_status/list_workspace/write_workspace_file`。

## 未实现

- SSH/云服务器实际连接与命令执行。
- 远程文件传输、远程 shell、端口转发、唤醒、GPU 调度。
- 自动设备发现、公网控制入口、无认证 SSH。

## 安全约束

- 远程设备必须由用户主动注册；注册结果默认 `offline`/`read-only`。
- 当前任务执行器始终选本机设备；不会把 Level 2/3 发送到未实现的远程执行器。
- 设备 API 只允许 loopback；UI 显示真实注册状态，不伪造在线。
- 未来接入 SSH 时必须使用既有安全连接（密钥/凭据管理系统）、逐设备授权、命令白名单、超时/取消/审计，且不得启用密码/无认证 SSH。

## 数据

`state.json.devices`：

```json
{
  "id": "local-...",
  "name": "Windows 主机",
  "type": "windows-host",
  "os": "win32 ...",
  "connection": "online",
  "lastHeartbeatAt": 0,
  "authorization": "owner",
  "capabilities": ["read_status", "list_workspace", "write_workspace_file"],
  "recentTasks": []
}
```

远程设备只显示离线/只读；没有把“已注册”描述为“可执行”。

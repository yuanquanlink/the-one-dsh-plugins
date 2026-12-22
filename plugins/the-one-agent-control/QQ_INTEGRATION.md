# QQ 接入审计与说明

## 1. 现有 QQ/机器人架构（实际调查）

| 组件 | 位置 | 实际情况 |
| --- | --- | --- |
| QQ 客户端 + NapCat | `<USER_HOME>\QQNoticeRelay\napcat\NapCat.52230.Shell\QQ.exe` | 正在运行，但 NapCat 状态 `login-required` |
| QQNoticeRelay | `<USER_HOME>\QQNoticeRelay` | 现有 NapCat OneBot 转发器；只做**群→群消息转发**，不是命令入口；配置 OneBot `ws://127.0.0.1:3001`、source/target 群，当前未登录 |
| OneBot 端点 | `127.0.0.1:3001` | **未监听**（Test-NetConnection False） |
| DSH-IM | `@xmanrui/dsh-im@5.9.0` | 支持 QQ 官方机器人（AppID/AppSecret、WebSocket、私聊/群、文件等）；但 `~/.dsh/integrations/dsh-qq/config.json` 不存在，**未配置 QQ** |
| DS Bot | `ds-bot@0.2.0` | DSH 内部长期 Bot/群聊，不是 QQ 传输层 |
| 当前 Agent Control | 新插件 | OneBot 适配器已实现；生产默认 `onebot`，当前 `connected=false` |

### 支持的通信能力（由现有平台/适配器决定）

- NapCat OneBot 通常支持私聊/群聊/图片/文件等，但当前未登录、未监听，未实测。
- DSH-IM QQ 官方机器人支持私聊/群聊与格式消息；未配置，未实测。
- Agent Control V1.0 只消费 OneBot 的 **message 事件**和发送 **private/group text**；不实现新的平台适配器，不接管 QQ 登录。
- DS Bot 可以继续用于 DSH 内 Bot 协作，不作为 QQ 通道复用。

## 2. 为什么不冒充真实 QQ

当前没有可用的已授权 QQ 入站/出站通道：

- NapCat `login-required`，OneBot 3001 未监听；
- DSH-IM QQ 未配置；
- QQNoticeRelay 是出站转发，不是用户命令入口；
- 不尝试扫码登录、破解、接管账号或绕过平台限制。

因此：

- **真实手机 QQ → DSH 的控制链路本轮未通过；**
- Agent Control 的 QQ 逻辑通过 **Mock QQ 事件**做了端到端验证；
- 任何“手机 QQ 已打通”的结论都不成立。

## 3. 恢复真实 QQ 的安全步骤（需要用户操作）

1. 在已安装的 NapCat/QQ 中完成**用户本人扫码登录**（不要使用他人账号）。
2. NapCat 已配置 OneBot **WebSocket server**：`127.0.0.1:3001`，token 存在其 `onebot11.json`；确保该 WS server 启用，且只监听本机。无需另开 HTTP server。
3. Agent Control 已配置：
   ```json
   { "qq": { "transport": "onebot-ws", "baseUrl": "ws://127.0.0.1:3001", "accessTokenEnv": "AGENT_CONTROL_QQ_ACCESS_TOKEN", "accessTokenFile": "C:\\\\Users\\\\The One\\\\QQNoticeRelay\\\\napcat\\\\NapCat.52230.Shell\\\\versions\\\\9.9.33-52230\\\\resources\\\\app\\\\napcat\\\\config\\\\onebot11.json", "groupAllowlist": [] } }
   ```
   token 从环境变量或该既有 NapCat JSON 读取，不打印、不复制。
4. 登录成功后，Agent Control 会自动重连 `ws://127.0.0.1:3001`；DSH「智能体控制」应显示 QQ 在线。若日志显示离线，检查 `supervisor-status.json`、OneBot WS 端口和 NapCat 登录。
5. 在「权限中心」生成配对码；手机 QQ **私聊**发送 `/pair <code>`。
6. 仅验证私聊只读命令，再逐级验证 Level 2；高风险保持本地审批。
7. 不把 token 发到聊天；不要把 WS 端口暴露到公网。

## 4. 群聊与隐私

- `groupAllowlist` 默认空；即使加入，群聊仅允许 network/status/help。
- 不把私人记忆、Token、任务结果发群。
- 群聊不会自动执行个人管理命令；不支持用群昵称识别身份。

## 5. 真实 QQ 验证清单（尚未执行）

| 项 | 状态 |
| --- | --- |
| 私聊文字接收 | 未验证（QQ 离线） |
| 私聊文字回复 | 未验证 |
| 群聊 @ 接收 | 未验证 |
| 图片/文件/语音 | 未验证；V1.0 未实现附件解析 |
| 重复投递 | Mock 已验证；真实平台待验证 |
| 账号 ID 稳定性 | 代码按 user_id；真实平台待验证 |
| 断线恢复 | OneBot 离线状态已观察；真实重连待验证 |

## 6. 结论

- Agent Control 的通信层设计是**复用现有 OneBot**，不是从零造机器人。
- 但当前 QQ 平台侧不可用，**真实 QQ 未接入**；Mock 测试只能证明控制面逻辑，不证明手机端。
- 恢复真实接入需要用户完成登录/配置，属于后续验证项，不应在报告中描述为已完成。

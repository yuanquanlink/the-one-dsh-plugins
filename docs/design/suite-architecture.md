# 套件架构整理

> 整理自 Agent Control 的架构文档、Network Guardian 的开发规格、Memory Core 与 Model Hub 的 README，以及 11-09 的 V1 系统基线和系统清单。这里只做归纳，不新增原文没有的设计。

## 组成

| 模块 | 界面入口 | 与 DSH 的接入点 | 数据 |
| --- | --- | --- | --- |
| Living Ocean（ASCII 鲸鱼氛围层） | 覆盖在界面上方的前景画布 | Web 客户端覆盖层，不依赖其他插件 | 插件自身配置 |
| Network Guardian | 左侧「网络与设备」 | Cordis host 插件注册 HTTP API 和定时检查 | 配置、历史、最近一次报告 |
| Model Hub | 左侧「模型与成本」 | DSH `llm/stream` 瀑布流，只读捕获服务商用量 | `usage.jsonl`、费率与项目映射配置 |
| Memory Core | 左侧「记忆与技能」 | `systemPrompt.section`、`session/event`、`agent/inbox/claimed`、标准技能目录 | 本地 JSON，原子写入，每日备份 |
| Agent Control | 左侧「智能体控制」 | OneBot 事件入口、任务管理、Worker 接口 | 任务、去重键、配对、身份、设备、审计 |

## 插件之间的关系

- 三个基础插件通过 DSH profile 以 bundle 方式加载。系统清单记录：它们在启动时注册固定路由，重复注册会抛错；实际启动没有出现重复路由错误。
- Memory Core 可以在界面里读取 Network Guardian 和 Model Hub 的公开状态接口，用来显示网络和 Token 概况，但不读取它们的数据文件，也不反向修改。
- Agent Control 的架构文档把它定位为「DSH 的控制面，不是第二套机器人或第二套记忆系统」：通信层复用现有 QQ/OneBot/NapCat，执行层只做确定性路由和受限本地动作，数据层只读另外三个插件的 HTTP 接口。
- 鲸鱼氛围层与其他插件只是共存关系。Network Guardian 的规格和各插件变更记录都写明不修改鲸鱼文件。

## 共同的设计约束

1. **本机回环 API**：插件的 HTTP API 只对本机开放，非回环地址返回 403。
2. **不保存凭据**：Model Hub 不记录 API Key；Network Guardian 的 L6 只在 host 内存中使用 Key 请求 `/models`，测试断言序列化结果不含 Key；Agent Control 的 OneBot Token 只从环境变量或既有配置文件读取。
3. **报告脱敏**：Network Guardian 的规格规定 IP 脱敏、URL 中的账号信息和 token 类参数替换，不显示 Tailscale IP。
4. **危险操作需要确认**：清空历史、清空数据、批准技能都需要显式确认。
5. **生命周期可清理**：Memory Core 通过 `ctx.effect` 注册路由和监听器，卸载时释放；单独禁用某个插件不影响其他插件。

## 数据上限（V1 基线记录）

- Model Hub：最多 20,000 条记录，保留 180 天。
- Memory Core：最多 5,000 条记忆、1,000 条注入记录、100 条摘要、10 份本地备份。
- Network Guardian：历史有上限（V1.0.0 记录为最多 20 次）。
- Agent Control V1.0：审计最多 1,000 条，任务最多 1,000 条，去重键最多 5,000 个。

## 已知限制（V1 基线）

- Memory Core 只有关键词检索，没有 embedding 语义检索；跨多个项目的任务只选一个项目上下文。
- 自动上下文压缩没有实现，只有非破坏性的抽取式摘要。
- 技能测试是静态校验，不执行脚本。
- 当时的 DSH 会话是全权限策略，这是会话设置，不是插件设置。

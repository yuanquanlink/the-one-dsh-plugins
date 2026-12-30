# The One · Network Guardian V1.0.0（最终封版）

DeepSeek Harness 独立插件：六层网络 / 设备 / 服务健康诊断，带「网络与设备」面板、完整历史快照、定时检查与脱敏报告。

> V1.0.0-final（2026-11-08）：新增 DSH 模型配置/凭据复用，L6 现在能验证 DSH 当前模型 API 的凭据是否真的有效（`GET /models` 认证检查，不产生计费模型调用）。

> 现有项目检查结论：当前 DSH（app.asar）与 `~/.dsh/profiles/desktop` 中没有现成的 network / health / Tailscale 诊断模块，本插件为独立实现，未重复开发已有模块。

## V1.0 重点

- **L6 复用 DSH 模型配置与凭据**：从 DSH `llm` 服务读取已注册提供商，从 DSH `credentials` 服务解析 API Key，请求服务商 `/models` 认证接口；不要求用户重复填写 Key，不存储/不打印 Key，也不自动发起任何计费模型调用。
- **L6 严格区分「网络可达」与「业务可用」**：401/403 只证明收到 HTTP 响应，标记为「需要认证 / 业务未验证」；2xx/3xx 才计为业务可用；连接失败才是故障；携带 DSH 凭据返回 401/403 时明确标记「Key 无效/权限不足」，而不是模糊的「需要认证」。
- **API 目标支持凭据验证**：设置中每行 `名称|URL[|TOKEN_ENV]`，插件只保存环境变量名（不保存 Token），有凭据时发送 Bearer 并区分「业务可用 / 认证失败 / 不可达」。
- **历史完整快照**：每次检测保存完整六层结果（明细、延迟、状态、错误代码、影响、建议），点击历史行查看当时快照；快照不随当前状态改变。
- **历史管理**：持久化、最多 20 次、点击查看详情、确认后清空、导出/复制脱敏报告（当前或指定历史）。
- **自动检测可验证**：真实定时执行；可开关；间隔 1–1440 分钟；单定时器；防并发；关闭 DSH 后停止（应用内定时器，不是系统级后台服务）；重启后恢复配置。
- **异常诊断更具体**：错误代码、失败层/目标、可能原因、影响、修复建议；支持「复制故障诊断」。
- **状态体系统一**：绿=符合健康条件；橙=异常/权限/需确认；红=明确失败；灰=未安装/不适用/未配置/无法确定，均有文字说明；不适用不拉低总体。
- **性能与安全**：请求超时、无无限重试、禁止并发检测、历史/日志有上限、仅 loopback API、自动脱敏、不扫描局域网、不修改任何系统设置。

## 功能

- **L1 本机网络**：网卡状态、主目标 + 对照目标连通性与延迟，区分本机网络 / 外网 / 目标服务故障
- **L2 系统代理**：Windows 注册表代理（直连 / 手动 / PAC）、代理端口探测、凭据隐藏
- **L3 进程环境**：HTTP_PROXY / HTTPS_PROXY / ALL_PROXY / NO_PROXY（大小写变体），检测冲突与不可达端口
- **L4 DNS**：系统 DNS 解析耗时；失败时公共 DNS 对照；不显示解析 IP
- **L5 设备互联**：Tailscale 检测；未安装=「不适用」；运行中显示在线设备，可检查指定设备
- **L6 应用服务**：自动复用 DSH 已配置的模型提供商与凭据（认证检查用 `/models`，不计费）；DSH 后端、QQ 适配器、SSH 目标（仅别名）、自定义 API 服务（支持凭据环境变量）
- 左侧「网络与设备」页面：总体状态、六层卡片、延迟、错误代码、影响、修复建议、上次/下次检测时间、重新检测、复制/导出报告
- 历史检测：点击查看完整快照、清空需确认、导出该次报告
- 自动检测：默认每 30 分钟；可关闭；间隔 1/5/15/30/60/120 分钟；失败写 `health.log`
- 仅建议，**绝不自动修改**系统代理、DNS、防火墙、SSH、账号或 API 配置
- 与动态鲸鱼插件兼容：未修改鲸鱼任何文件；页面使用 DSH 主题 token

## 安装

### 通过 npm 安装（推荐，发布后可用）

```sh
dsh plugin --profile web add the-one-network-guardian
```

把 `web` 换成你的 DSH profile 名。若该版本发布不足 24 小时，pnpm 的 release-age 机制会跳过它，此时写明版本：

```sh
dsh plugin --profile web add the-one-network-guardian@1.0.0
```

### 通过 DSH 插件管理（本地目录）

1. DSH → 设置 → 插件 → 添加插件 → 从本地安装
2. 指向：`D:\dsh\plugins\the-one-network-guardian`
3. 安装后自动启用；左侧出现「网络与设备」

### 开发时 plugin_manager

```text
plugin_manager install_bundle  target: D:\dsh\plugins\the-one-network-guardian
plugin_manager set_bundle      target: the-one-network-guardian  enabled: false
plugin_manager set_bundle      target: the-one-network-guardian  enabled: true
plugin_manager remove_bundle   target: the-one-network-guardian
```

## 使用

- 左侧「网络与设备」：六层卡片；「查看详情」展开明细；「重新检测」立即执行；「导出报告 / 复制报告」输出脱敏文本
- 历史检测：点击任一行查看该次完整快照；「导出该次报告」「复制该次报告」「关闭」；「清空历史」需确认
- 「检查设置」：自动检查开关、间隔、API 服务（`名称|URL[|TOKEN_ENV]`）、DNS 域名、Mesh 设备名、SSH 开关
- 有故障或注意项时，顶部 banner 提供「复制故障诊断」

数据目录：`%USERPROFILE%\.dsh\the-one-network-guardian\`

| 文件 | 说明 |
| --- | --- |
| `config.json` | 用户配置（持久化；不保存 Token） |
| `history.json` | 最近 20 次完整报告快照 |
| `latest.json` | 最近一次完整报告（重启后仍显示） |
| `health.log` | 失败/注意时追加日志（自动截断，已脱敏） |

## 配置项

配置文件：`~/.dsh/the-one-network-guardian/config.json`（界面「检查设置」或 `GET/POST /the-one-network-guardian/config` 读写）。

| 键 | 默认值 | 作用 |
| --- | --- | --- |
| `autoCheck` | `true` | 是否启用应用内定时检测 |
| `intervalMinutes` | `30` | 自动检测间隔（1–1440 分钟） |
| `apiTargets` | `[{"label":"DeepSeek API","url":"https://api.deepseek.com"}]` | 自定义 API 服务健康探测目标（最多 10 个）；每项可带 `tokenEnv`（只保存环境变量名，不保存 Token） |
| `dnsDomains` | `["api.deepseek.com","github.com"]` | L4 要测试解析的域名（最多 10 个） |
| `meshPeer` | `""` | L5 要在 Tailscale 在线设备中检查的设备名（留空则只统计在线数量） |
| `sshEnabled` | `true` | L6 是否读取 `~/.ssh/config` 的 Host 并做 TCP 端口探测 |

## 读写文件与外部服务

- 写入：`~/.dsh/the-one-network-guardian/` 下的 `config.json`、`history.json`（最多 20 次完整快照）、`latest.json`、`health.log`（失败/注意时追加，超过 1MB 截断）。不修改系统代理、DNS、防火墙、SSH 或账号配置。
- 只读读取：
  - `~/.dsh/profiles/desktop/package.json` 与 `~/.dsh/profiles/web/package.json`：检测 `ds-bot` / `@xmanrui/dsh-im` 是否安装并启用（QQ 适配器状态）。
  - `~/.dsh/profiles/desktop/cordis.patch.yml`：解析 `llm-pi-ai` 提供商的 `api`/`baseURL`；模型凭据通过 DSH `credentials` 服务在检测时解析，仅用于 `/models` 请求，不写入配置/报告/日志。
  - `~/.dsh/integrations/*/config.json`（名称含 `im`/`qq`/`bot` 的适配器目录）：提取 URL 端点并做 TCP 探测。
  - `~/.ssh/config`：只读取 Host 别名、HostName、Port 做 TCP 探测，不读取私钥。
  - 环境变量 `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY` / `NO_PROXY`（及大小写变体）；Windows 注册表通过 `reg query` 读取系统代理设置；可调用本机 `tailscale` 可执行文件执行 `tailscale status --json`。
- 外部网络：
  - L1 对 `https://api.deepseek.com`（主目标）和 `https://www.baidu.com`（对照目标）发 HTTP(S) 请求。
  - L2/L3 对系统代理/环境变量代理地址做 TCP 端口探测。
  - L4 做系统 DNS 查询；失败时使用 `223.5.5.5`、`1.1.1.1` 做公共 DNS 对照。
  - L6 探测 DSH 后端 origin、已启用的 QQ 适配器端点、`~/.ssh/config` 中的 SSH 目标、`apiTargets` 自定义 API（可选 Bearer）；对 DSH 已注册的模型提供商请求 `GET <baseURL>/models` 做认证检查（最多 6 个），不发起计费对话/补全请求。
  - 不扫描局域网，不开放监听端口；管理的 HTTP API 只通过 DSH `webServer` 注册且仅接受 loopback（非回环 403，请求体上限 128KB）。

## 状态含义

| 状态 | 颜色 | 含义 |
| --- | --- | --- |
| `ok` / 正常 | 绿 | 检测结果符合健康条件（L6 表示业务已验证可用） |
| `warn` / 注意 | 橙 | 异常、权限/认证问题或需要用户确认（含「网络可达但业务未验证」） |
| `fail` / 故障 | 红 | 明确检测失败 / 不可达 |
| `na` / 不适用 | 灰 | 未安装、未配置、不适用或无法确定，附文字说明 |

总体：`fail` > `warn` > `ok`，忽略 `na`；不会再出现「401 提示 + 一切正常」。

## L6 判定规则

| 结果 | 判定 |
| --- | --- |
| DSH 凭据 + `/models` 返回 2xx | `ok` 认证有效、模型列表可用（未计费模型调用；业务对话未执行） |
| 携带 DSH 凭据返回 401 | `fail` API Key 无效或已过期 |
| 携带 DSH 凭据返回 403 | `fail` 账号权限不足或 Key 被拒绝 |
| 429 | `warn` 请求被限流/额度不足 |
| 404 | `fail` 接口地址（baseURL）错误 |
| 5xx | `fail` 服务端错误 |
| 连接失败/超时/DNS 失败 | `fail` + 错误代码 |
| DSH 未配置该提供商凭据 | `na` 未配置凭据（不发起认证请求） |
| HTTP 2xx/3xx（自定义 API） | `ok` 业务可用 |

## HTTP API（仅 loopback）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/the-one-network-guardian/state` | 配置、最近报告、历史摘要、运行状态、下次检测时间 |
| POST | `/the-one-network-guardian/run` | 立即检测（并发返回 409） |
| GET | `/the-one-network-guardian/report[?id=]` | 纯文本脱敏报告（当前/指定历史） |
| GET | `/the-one-network-guardian/config` | 读取配置 |
| POST | `/the-one-network-guardian/config` | 保存并校验配置 |
| GET | `/the-one-network-guardian/history/item?id=` | 完整历史快照 |
| POST | `/the-one-network-guardian/history/clear` | 清空历史，必须 `{"confirm":true}` |

非 127.0.0.1 / ::1 请求返回 403；JSON body 上限 128KB。

## 安全与脱敏

- IPv4 保留前三段、IPv6 前两组；URL 去 userinfo；token/secret/password/api_key/auth/sig 等查询参数值替换 `***`
- 不读取 SSH 私钥；不显示 Tailscale IP、cookie、代理账号密码；不显示 DNS 解析 IP
- 只有真实认证/业务检查成功才显示可用；无法观测显示「不适用/无法确定」，不伪报
- DSH 模型凭据在每次检测时通过 `credentials` 服务解析，仅在内存中用于 `/models` 请求；不写入配置、历史、报告或日志
- 不自动发起计费模型调用：只请求 `/models` 认证接口，界面明确标注「未执行计费模型调用」
- 只给建议，不执行任何系统修改；不扫描局域网；不向外部发送配置
- 报告与历史在写入前即脱敏；API 仅回环

## 自动检测说明

- 由 DSH 应用进程内的 `setInterval` 调度，**不是系统级后台服务**；DSH 关闭后定时器停止
- 单一定时器；`running` 互斥；手动/定时任务不会并发；并发手动请求返回 409
- 配置持久化到 `config.json`，插件重载/应用重启后恢复
- 下次执行时间由「上次完成时间 + 间隔」计算；界面显示「下次自动检查」

## 测试

```powershell
& '<USER_HOME>\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe' --test tests/host.test.mjs tests/diagnostics.test.mjs tests/model-auth.test.mjs
```

覆盖：脱敏、代理注册表/环境变量、DNS 错误、SSH、Tailscale、overall 计算、L6 认证语义、DSH 模型凭据 `/models` 检查（200/401/403/429/500/无 Key/网络不可达）、API 业务健康、API 不可达、代理端口不可达（子进程）、QQ/Tailscale 不适用、历史完整快照/详情/确认清空、报告 id、403/405/409 并发、配置持久化与 tokenEnv、Key 不泄漏。

最近结果：**39 tests / 39 pass / 0 fail**（输出见 `tests/last-run.txt`）。

## 本机实测（2026-11-08 / final）

- 正常检测：overall `ok`；L1–L4 ok；L5 na；L6 ok
  - L6：**DSH 模型 DeepSeek 认证有效（HTTP 200，2 个模型）**；**Kimi 认证有效（HTTP 200，5 个模型）**；DSH 后端 401 为应用认证保护（不适用）；QQ/SSH 不适用；自定义 API 由 DSH 模型配置覆盖
  - 认证检查使用 DSH 已保存凭据，未要求重复填写 Key；只请求 `/models`，未执行计费模型调用
- 自动检测：1 分钟间隔实测触发（last 20:53:38 → 20:55:31，next +1 分钟）；关闭后超过一个间隔 last 不变
- 历史：20 条上限；点击历史行查看当时完整快照（含 L6 网络/认证分行、错误代码、影响、建议）；确认清空逻辑测试通过
- 关闭/启用：关闭后 API 404、侧栏入口消失；启用后恢复 200 与入口，配置/历史保留
- 鲸鱼插件：文件哈希与备份一致，动画/尺寸/颜色/轨迹未变；页面与鲸鱼同时运行稳定；页面文字可读，未新增视觉修改

## 已知限制

- 应用内定时器，DSH 退出即停止；不是服务/计划任务
- 模型 API 验证使用 `/models` 认证接口：能证明 Key 有效、服务可达、模型列表可用；**为免计费不会自动发起对话/补全请求**，因此「实际对话业务」仍需你在 DSH 正常使用时验证（界面已明确标注）
- 模型提供商仅检查 DSH 已注册的提供商；未注册/无 baseURL 的提供商不检查
- QQ 适配器没有可观测本地端点时只能「不适用/无法确认在线」；需要适配器暴露 ws/http 状态端点
- SSH 仅 TCP 检查 Host/HostName/Port，不支持 ProxyJump/Include；Tailscale 未安装即不适用
- 历史最多 20 次（防止无限增长）；日志 1MB 截断
- 检测依赖系统命令 `reg` / `tailscale`，缺失时降级为「注意/不适用」，不会崩溃

## 回滚

- 修改前备份：`D:\dsh\backups\guardian-v0.1-2026-11-08-1632\`（V1.0 改进前的 lib/tests/README/SPEC/package.json/cordis.patch.yml）
- 本轮 final 修改前备份：`D:\dsh\backups\guardian-v1.0.0-final-2026-11-08-21\`
- Git：`D:\dsh\plugins\the-one-network-guardian`；上一版封版 commit `9b1f2b4`（tag `v1.0.0`），本轮 final 提交后新增 tag `v1.0.0-final`（不覆盖旧 tag）
- 回滚上一版：`git checkout 9b1f2b4 -- .` 或从备份目录恢复 `lib/`、`tests/`、`README.md`、`package.json`

## 本次修改文件（V1.0 final）

- `lib/model-auth.mjs`（新增）：解析 DSH `llm-pi-ai` 提供商配置、通过 DSH credentials 解析 Key、`/models` 认证探测与状态分类；Key 不进入返回值
- `lib/index.js`：复用 DSH `llm`/`credentials` 服务收集模型认证结果并传给 L6
- `lib/diagnostics.mjs`：L6 新增「DSH 模型网络/认证」分行、跳过已被 DSH 覆盖的同主机自定义 API、总体状态按模型认证结果计算
- `lib/client.js`：无需改 UI 结构；详情自动展示新增的模型网络/认证行（沿用现有详情组件）
- `tests/model-auth.test.mjs`（新增）：200/401/403/429/500/无 Key/网络不可达/Key 不泄漏
- `tests/diagnostics.test.mjs`：新增 L6 模型网络/认证分行与去重测试
- `tests/host.test.mjs`：新增并发 409 测试
- `README.md`、`CHANGELOG.md`：final 文档
- `package.json`：保持 1.0.0

未修改：`dsh-ascii-whales` / 鲸鱼补丁 / 主题 / 聊天记录 / QQ 机器人 / 模型配置 / 其他插件。

## 许可

MIT；无第三方运行时依赖。

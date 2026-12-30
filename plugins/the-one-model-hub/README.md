# The One · Model Hub V1.0.0

DSH 独立插件：模型统一管理、真实 Token Usage 统计、人民币成本估算、项目归属、预算提醒、模型推荐与 Token 优化建议。

> 只读取 DSH `llm/stream` 的请求元数据与 provider TokenUsage；**不保存聊天正文、API Key 或请求内容**。费用只有在用户配置费率后才会估算；不会伪造真实账单。

## V1.0 已实现

1. **真实 Token 统计（核心）**
   - 拦截 DSH 官方 `llm/stream` waterfall，记录每次真实模型请求的 provider usage；
   - 输入（未缓存）、输出、缓存读取、缓存写入、reasoning、总 Token、TTFT、总耗时、状态、错误码、所属会话/工作区/项目；
   - 区分 `provider` 真实 Usage 与 `unavailable`（无法取得）；**不会把字符数当成真实 Token**；
   - 缓存 Token 作为独立桶，不与 input 重复统计；费用按各自单价计算；
   - 只记录安装后的请求（无历史回填），不发起额外付费模型调用。

2. **模型统一管理**
   - 读取 DSH `llm` 已注册 provider 与模型；
   - 显示模型、供应商、API 类型（能确认时）、启用状态、最近状态、平均延迟、上下文窗口、视觉/工具能力（无法确认显示「未知」）、当前费率；
   - 不展示任何密钥；密钥由 DSH credentials 管理。

3. **人民币成本与费率**
   - 费率表支持：输入/输出/缓存读/缓存写单价（每百万 Token）、CNY/USD、按供应商/模型匹配、生效日期；
   - 历史费用按请求时间的费率规则计算，费率变更不会改写旧请求的真实 Token；
   - USD 费用需手动配置固定汇率（含来源与更新时间），不伪造实时汇率；
   - 订阅制模型单独统计订阅费，不按 Token 虚构扣费；
   - 无费率时明确显示「费率未配置 / 费用未知」，不显示 ¥0。

4. **开发项目成本**
   - 项目归属优先级：**手动映射 > 标题关键词推断 > 工作区路径推断 > 工作区名称推断 > 未归类**；
   - 推断归属在界面明确标注「推断（标题关键词/工作区路径）」，不写成确定事实；
   - 可按项目、会话、模型、供应商、日期筛选；项目累计费用/趋势；
   - 支持手动修改任意会话归属，历史记录随之按当前归属重新统计。

5. **仪表盘**
   - 左侧导航「模型与成本」（浅色、与 DSH 风格一致）；
   - 今日/本周/本月/累计 Token 与费用、当前模型；
   - 每日费用/Token 趋势、模型 Token/成本对比、项目成本分布；
   - 最近请求明细、模型清单、项目归属管理、优化建议、推荐；
   - 无数据时展示真实空状态，绝不填充假数据；
   - 与 Network Guardian 的接口集成：页面读取其 `/state` 显示网络/模型认证健康，不重复发起探测。

6. **预算与提醒**
   - 日预算、月预算、项目预算；消耗百分比；80% 提醒、100% 超出提醒；
   - V1.0 只提醒，不中断模型调用。

7. **推荐与优化**
   - 推荐依据：实际费率下的平均单次估算成本、成功率、平均延迟、样本量；
   - 数据不足时明确说明「依据不足」，不强行推荐；
   - 不自动切换当前模型；
   - Token 优化只分析元数据（失败率、缓存读取占比、提示长度、会话上下文增长），不读取聊天正文；不宣称未经对照测试的节省比例，不自动删除上下文。

8. **数据与隐私**
   - 本地持久化 `~/.dsh/the-one-model-hub/`：`usage.jsonl`、`config.json`、`session-maps.json`、`models-cache.json`、`backups/`；
   - DSH 重启/插件重载后恢复；
   - CSV/JSON 导出，按时间/项目/模型/供应商筛选；
   - 备份/恢复、清空（需确认）、保留天数与记录上限；
   - 用户可关闭采集、关闭标题/工作目录记录；默认只记录元数据，不记录正文或密钥。

## 实际数据来源

- **DSH `llm/stream` waterfall**：每次 provider 适配器返回的 `usage` chunk 是真实 TokenUsage（`inputTokens` 为未缓存输入；`cacheReadTokens`/`cacheWriteTokens` 独立）。
- **DSH `sessions` / `sessionTitle` / `agentDefaultModel`**：会话、标题、工作目录与当前默认模型。
- **DSH `llm.listProviders()` / `llm.listModels()`**：模型清单与已知能力。
- **DSH `workspace.json`**：工作区归属参考。
- **Network Guardian loopback API**：只读其健康状态，避免重复探测。

## 费用语义

- **真实费用**：V1.0 没有 provider 账单接口，无法获得逐请求真实扣费；不伪造。
- **估算费用**：用户配置费率后按真实 Usage 计算，界面标注「估算（按配置费率）」。
- **未知费用**：无费率/缺缓存费率/缺 FX 时显示「未配置」，不会用 ¥0 冒充。

## 配置项

配置文件：`~/.dsh/the-one-model-hub/config.json`（界面设置区或 `GET/POST /the-one-model-hub/config` 读写）。

| 键 | 默认值 | 作用 |
| --- | --- | --- |
| `recordingEnabled` | `true` | 是否从 `llm/stream` 采集真实 Usage；关闭后只保留历史数据 |
| `currency` | `CNY` | 展示币种，固定为人民币；USD 费率通过 `fx.usdToCny` 换算 |
| `fx.usdToCny` | `null` | 手动配置的 USD→CNY 汇率；未配置时 USD 费用显示未知 |
| `fx.source` / `fx.updatedAt` | `manual` / `""` | 汇率来源与更新时间（手动填写，不自动抓取） |
| `prices` | `[]` | 费率规则数组：`provider`/`model`（`*` 为通配）、`currency`（`CNY` 或 `USD`）、`billing`（`token` 或 `subscription`）、`inputPerM`/`outputPerM`/`cacheReadPerM`/`cacheWritePerM`（每百万 Token）、`monthlyFee`、`effectiveFrom`、`note` |
| `budgets.dailyCNY` / `budgets.monthlyCNY` | `null` | 日/月预算（CNY）；仅用于 80% 与 100% 提醒，不拦截调用 |
| `budgets.projects` | `{}` | 按项目 ID 设置的项目预算（CNY） |
| `projects` | 内置项目 + `unassigned` | 项目列表（`id/name/keywords/paths`），用于归属推断与筛选 |
| `sessionMaps` | `{}` | 会话到项目的归属映射（同时保存在 `session-maps.json`） |
| `retentionDays` | `180` | 记录保留天数（1–3650），启动时过滤过期记录 |
| `maxRecords` | `20000` | 记录条数上限（100–50000），超出时截断旧记录 |
| `privacy.storeSessionTitle` | `true` | 是否在请求记录中保存会话标题 |
| `privacy.storeCwd` | `true` | 是否在请求记录中保存工作目录 |
| `subscriptions` | `[]` | 订阅制服务列表：`name`、`monthlyFeeCNY`、`note` |

## 读写文件与外部服务

- 本地数据（`~/.dsh/the-one-model-hub/`）：读取/追加/重写 `usage.jsonl`；读取/写入 `config.json`、`session-maps.json`、`models-cache.json`；创建备份 `backups/backup-*.json` 并在恢复时写回配置、映射与用量文件。
- 只读参考文件：`~/.dsh/storages/workspace.json`（工作区归属）、`~/.dsh/profiles/desktop/cordis.patch.yml`（尽力读取 `llm-pi-ai` 提供商的 `api`/`baseURL` 用于模型目录展示）。
- DSH 服务：通过 `llm/stream` waterfall 获取 provider 返回的真实 TokenUsage；通过 DSH `llm` 服务列出提供商与模型、读取会话/标题/工作区信息。不保存 API Key、聊天正文或请求内容。
- 外部服务：本插件不直接发起对外 HTTP 请求，也不调用模型服务；宿主只在 DSH `webServer` 上注册仅回环可访问的 API（非回环返回 403，JSON body 上限 256KB）。页面读取 `/the-one-network-guardian/state` 展示网络状态（同源 loopback，不重复探测）。

## 快速开始

1. 安装插件（见下），在 DSH 正常对话一次；Model Hub 开始记录。
2. 打开左侧「模型与成本」，查看真实 Token。
3. 在「费率与预算设置」中填入你的供应商实际费率（每百万 Token），点击保存，费用变为估算值。
4. 在「会话项目归属」中为当前会话选择项目（例如 Model Hub / Network Guardian / Living Ocean）。
5. 需要时设置预算、导出 CSV/JSON、备份数据。

## 安装

### 通过 npm 安装（推荐，发布后可用）

```sh
dsh plugin --profile web add the-one-model-hub
```

把 `web` 换成你的 DSH profile 名。若该版本发布不足 24 小时，pnpm 的 release-age 机制会跳过它，此时写明版本：

```sh
dsh plugin --profile web add the-one-model-hub@1.0.0
```

### 本地目录 / plugin_manager

```text
plugin_manager install_bundle  target: D:\dsh\plugins\the-one-model-hub
plugin_manager set_bundle      target: the-one-model-hub  enabled: false
plugin_manager set_bundle      target: the-one-model-hub  enabled: true
plugin_manager remove_bundle   target: the-one-model-hub
```

或在 DSH 设置 → 插件 → 从本地安装选择该目录。

## HTTP API（仅 loopback）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/the-one-model-hub/state?from&to&project&model&provider` | 聚合统计、配置、推荐、优化、会话归属 |
| GET | `/the-one-model-hub/health` | 采集状态 |
| GET/POST | `/the-one-model-hub/config` | 读取/保存费率、预算、项目、隐私、采集开关 |
| POST | `/the-one-model-hub/mapping` | `{sessionId, projectId}` 手动归属（projectId 为空=清除） |
| GET | `/the-one-model-hub/requests` | 请求明细 |
| GET | `/the-one-model-hub/models?refresh=1` | 模型清单 |
| GET | `/the-one-model-hub/export?format=csv|json` | 导出（支持筛选） |
| GET/POST | `/the-one-model-hub/backup` | 列出/创建/恢复备份（恢复需 confirm） |
| POST | `/the-one-model-hub/clear` | 清空统计（需 `{"confirm":true}`） |

非回环请求 403；JSON body 上限 256KB。

## 测试

```powershell
& '<USER_HOME>\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe' --test tests/core.test.mjs tests/host.test.mjs
```

覆盖：Usage 归一化（缓存桶不重复）、费率生效日期/优先级、CNY/USD/FX/订阅、项目归属、聚合/筛选、预算提醒、推荐样本不足、优化建议、CSV 脱敏、路由 403、`llm/stream` 真实 Usage 捕获、失败请求错误码、无 Usage 不伪造、配置/映射/导出/清空确认、模型目录不泄漏凭据。

最近结果：**17 tests / 17 pass / 0 fail**（见 `tests/last-run.txt`）。

## 本机实测（2026-11-08）

- DSH `0.2.2-rc.1`，插件 V1.0.0 安装并启用；左侧「模型与成本」页面正常。
- 真实捕获：截至本次测试约 **81 次 DeepSeek provider 请求、41.76M Token**（缓存读取占多数）；`usageSource=provider`，输入/输出/缓存读/缓存写均为真实字段。
- 项目归属：当前会话手动映射到 **Model Hub**（页面显示「手动」）；关键词/路径推断归属会标注「推断」。
- 费用：未配置正式费率时显示「费率未配置」，不伪造金额；用临时测试费率验证过成本计算与预算提醒（验证后已恢复为空费率，不作为正式费用）。
- Network Guardian：页面读取其 `/state`，显示「网络正常」；未重复探测。
- 历史/持久化：插件重载、卸载重装后记录、映射、配置保留。
- 动态鲸鱼：文件哈希与备份一致，未修改渲染/轨迹/颜色/透明度；与 Model Hub 同时运行正常。
- 自动化测试：**17 / 17 通过**（核心 12 + host 5）。

## 开发过程实际 API 花费

- Model Hub 本身捕获的真实 provider Token：约 **41.76M Token**（截至本次测试；缓存读取占多数）。
- 金额：**无法核实**，因为当前没有配置供应商费率，也没有 provider 逐请求账单接口；不伪造人民币金额。
- 填好费率后，仪表盘会按真实 Usage 显示「估算」金额；实际扣费请以供应商账单为准。

## 已知限制

- **无历史回填**：插件只记录安装后的请求；安装前的 DSH 历史不会自动导入。
- **无 provider 逐请求真实账单**：费用是按用户费率的估算；没有费率就没有金额。
- **模型能力**：上下文窗口/工具支持/视觉能力取决于 provider 适配器是否提供；无法确认显示「未知」。
- **项目归属**：标题关键词/路径推断可能误判，界面标注推断并允许手动修正；不声称自动推断为事实。
- **Kimi/其他 provider 真实验证**：当前机器日常请求使用 DeepSeek；其他 provider 的 Usage 由 DSH 适配器统一为同一 TokenUsage 契约，V1.0 用 Mock 测试字段兼容；未为了验收强制产生付费 Kimi 调用。
- **插件关闭后不统计**：这是预期行为；关闭/卸载后 API 404，DSH 其他功能正常。
- 推荐不评估任务质量；优化建议没有对照测试，不承诺具体节省比例。
- V1.0 不自动切换模型、不自动压缩/删除上下文、不硬性拦截预算。

## 文件结构

```
lib/index.js       host：llm/stream 捕获、持久化、API、模型目录、备份
lib/core.mjs       纯函数：Usage/费率/项目/聚合/预算/推荐/优化/CSV
lib/client.js      DSH 客户端：侧栏「模型与成本」+ 仪表盘
tests/core.test.mjs
tests/host.test.mjs
cordis.patch.yml
package.json
```

## 回滚

- 插件独立目录：`D:\dsh\plugins\the-one-model-hub`；数据目录 `~/.dsh/the-one-model-hub`。
- 卸载：`plugin_manager remove_bundle target: the-one-model-hub`（数据目录保留，可手动删除）。
- 本插件为新增插件，未修改 Living Ocean / Network Guardian / 主题 / 聊天记录 / 模型配置 / 密钥。

## 许可

MIT；无第三方运行时依赖。

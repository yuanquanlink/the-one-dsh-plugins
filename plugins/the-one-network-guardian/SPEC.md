# The One · Network Guardian — 开发规格（v0.1）

DSH 插件：六层网络/设备/服务健康诊断 + 左侧「网络与设备」面板 + 定时检查 + 历史与脱敏报告。

## 0. 环境事实（2026-11-08）
- DSH Desktop：`0.2.2-rc.1`（app.asar 未变），profile：`<USER_HOME>\.dsh\profiles\desktop`
- 已安装插件：`ds-bot`、`@xmanrui/dsh-im`、`@ebony-vinyl/dsh-our-free-model`、`dsh-ascii-whales`
- **当前 DSH 安装与 profile 中没有现成的 network / health / tailscale 诊断模块**（已检索 asar 包名和已装插件），因此本插件从零实现；不重复造已有模块。
- 鲸鱼氛围层已完成并备份在 `D:\dsh\backups\whale-2026-11-08`，本插件不得修改其文件。

## 1. 插件包结构

```
the-one-network-guardian/
├── package.json
├── cordis.patch.yml
├── lib/
│   ├── index.js          # Cordis host 插件：配置、HTTP API、调度、持久化（Lead 负责）
│   ├── diagnostics.mjs   # 纯 Node 六层诊断实现（host-engine 负责）
│   └── client.js         # 浏览器半侧 lazy-CJS bundle（Lead 负责）
├── tests/
│   ├── diagnostics.test.mjs
│   └── host.test.mjs
├── SPEC.md
└── README.md
```

## 2. Host 半侧

`lib/index.js` 导出 Cordis 插件：

```js
export const name = 'network-guardian'
export const inject = ['webServer']
export function apply(ctx, config) { /* ... */ }
```

职责：
- 读取/保存配置与历史（见 §4）
- 注册 HTTP API（见 §3）
- 每 30s 检查一次是否到点，按 `config.intervalMinutes` 自动运行 `runDiagnostics`
- 运行失败/超时写日志并保存最近一次结果
- 所有输出必须脱敏（见 §5）

### HTTP API（同源，通过 DSH webServer 注册）
所有响应 `application/json; charset=utf-8`，除 report 为 `text/plain`。
仅接受 loopback 请求（`req.socket.remoteAddress` 为 127.0.0.1/::1/::ffff:127.0.0.1），否则 403。

1. `GET /the-one-network-guardian/state`
   → `{ ok:true, config, latest, history, running, lastCheckedAt, nextCheckAt, serverTime, version }`
2. `POST /the-one-network-guardian/run`
   → 同步执行一次诊断（最长 ~20s），返回 `{ ok:true, report }`；并发时返回 409。
3. `GET /the-one-network-guardian/report`
   → `text/plain` 脱敏报告（与 UI 的“复制报告”一致）。
4. `GET /the-one-network-guardian/config`
   → `{ ok:true, config }`
5. `POST /the-one-network-guardian/config`
   body：`{ intervalMinutes?, autoCheck?, apiTargets?, dnsDomains?, meshPeer?, sshEnabled? }`
   → `{ ok:true, config }`，校验失败 400 + `{ ok:false, error }`。

请求体上限 128KB；方法不符 405；未知路径 404。

## 3. 诊断数据契约（`runDiagnostics(options)`）

`lib/diagnostics.mjs` 默认导出：

```js
export default async function runDiagnostics(options) => Report
```

`options`：
```js
{
  apiTargets: [{ label: string, url: string }],   // 用户配置的 API 服务
  dnsDomains: string[],                           // 额外 DNS 检测域名
  meshPeer: string,                               // 可选 Tailscale 设备名
  sshEnabled: boolean,
  timeoutMs: number                               // 默认 5000
}
```

`Report`：
```js
{
  version: 1,
  startedAt: number,        // ms epoch
  finishedAt: number,
  durationMs: number,
  overall: 'ok' | 'warn' | 'fail',
  layers: Layer[]
}
```

`Layer`：
```js
{
  id: 'L1'|'L2'|'L3'|'L4'|'L5'|'L6',
  title: string,           // 本机网络 / 系统代理 / 进程环境 / DNS / 设备互联 / 应用服务
  status: 'ok'|'warn'|'fail'|'na',
  latencyMs: number|null,
  summary: string,         // 一句话（中文）
  details: [{ label: string, value: string, state?: 'ok'|'warn'|'fail'|'na' }],
  suggestions: string[]    // 仅建议，不自动修改任何系统配置
}
```

`overall` 规则：任一 `fail` → fail；否则任一 `warn` → warn；否则 ok（`na` 不参与）。

### 各层要求

**L1 本机网络**
- 检查本机网卡是否 up（`os.networkInterfaces` 中存在非内部 IPv4/IPv6 地址）
- 对主目标（默认 `https://api.deepseek.com`）做 HTTP(S) 请求/ TCP 连接，测延迟
- 对对照目标（默认 `https://www.baidu.com`）做同样检查
- 分类：对照失败且本机网卡无地址 → 本机网络故障；对照成功而主目标失败 → 目标服务故障；两者都失败 → 外网/网络故障
- 超时设置合理（默认 4s），禁止占用过久

**L2 系统代理**
- Windows：读注册表 `HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings` 的 `ProxyEnable`、`ProxyServer`、`AutoConfigURL`（用 `reg query`，不要用原生模块）
- 代理模式：direct / manual / pac
- 若 manual：解析 host:port（允许 per-protocol 形式），TCP 连接测端口，测延迟
- 诊断：代理开启但端口不通 → warn/fail；PAC 无法判断则 info/na
- 不输出代理凭据；host 若为 IP 则脱敏

**L3 进程环境**
- 读取 `process.env` 的 `HTTP_PROXY/HTTPS_PROXY/ALL_PROXY/NO_PROXY`（大小写都看）
- 展示脱敏后的代理 URL（去掉 user:pass，IP 脱敏）
- 冲突识别：HTTP vs HTTPS 主机/端口不一致、代理指向不可达端口、`NO_PROXY` 覆盖主目标但 env 仍设置、env 代理开但系统代理关闭（提示但不判失败）
- 不输出完整 env、不带凭据

**L4 DNS**
- 对 `api.deepseek.com`、`github.com` 及用户额外域名执行 `dns.promises.resolve4/6`，记录耗时
- 若系统 DNS 失败/超时，用公共 DNS（223.5.5.5 / 1.1.1.1，Node `dns.Resolver`）对照；系统失败而公共成功 → DNS 配置问题
- 只显示“成功 / 失败 + 记录数 + 耗时”，**不显示解析出的 IP**
- 失败原因归类：ENOTFOUND / ETIMEOUT / ESERVFAIL / 其他

**L5 设备互联（Tailscale / Mesh）**
- 检测 `tailscale`：PATH 查找 + 常见安装路径 `C:\Program Files\Tailscale\tailscale.exe`
- `tailscale status --json`（3s 超时）解析 `BackendState`（Running/Stopped/NeedsLogin）与 peers
- 未安装 → `status:'na'`，summary “未安装，不适用”，**不得判为故障**
- 已安装但未运行/未登录 → warn，并给建议
- 运行中：显示在线设备数与总设备数；设备名脱敏（仅显示用户配置的 meshPeer 时才显示该名称）
- 若 `meshPeer` 配置且该 peer 在线 → ok；找不到该 peer → warn
- 绝不输出 Tailscale IP

**L6 应用服务**
- DSH 后端：对 `http://127.0.0.1:<webServer.port>/` 发 GET（3000ms），HTTP 2xx/3xx 视为在线（host 把自身 origin 传给 runDiagnostics 或由 index 单独补这一项）
- QQ 机器人适配器：检测已启用的 `ds-bot` / `@xmanrui/dsh-im`（由 index 读 profile package.json + loader 条目传入 `qqAdapter:{installed,enabled}`）；若未安装/未启用 → na；启用则尝试从 `C:\Users\<user>\.dsh\integrations\*\config.json` 提取可检查的 ws/wss/http 端点，TCP 连接 → ok/fail；无端点 → `warn`“已启用，未找到可观测连接端点”。不得伪造在线。
- SSH 目标：解析 `~/.ssh/config` 的 Host 段（跳过 `*`、`!`），最多 8 个；对每个 HostName:Port（默认 22）TCP 连接测延迟（2.5s）；只显示别名，不显示 IP；无配置 → na
- API 服务：`apiTargets` 逐个 HTTP(S) 请求（GET，5s，忽略 body 只取状态码/延迟）；2xx/3xx/401/403 视为服务可达（认证问题单独说明），5xx/超时/连接失败 → fail；URL 中 userinfo 与 query 中的 token 类参数必须脱敏；没有配置时就只检查默认 DeepSeek API。

**脱敏规则（所有层通用）**
- IP 显示为 `203.0.113.*`（保留前 3 段）或完全省略；IPv6 显示前 2 段
- URL userinfo 删除；query 参数名匹配 `token|key|secret|password|auth|sig|signature` 的值替换为 `***`
- 不显示代理账号密码、SSH 私钥、Tailscale IP、cookie
- 报告是给人看的文本，同时要足够定位问题（域名、端口、延迟、错误码可以保留）

### 错误处理
- 每层独立 try/catch；单层异常 → 该层 `fail` 并带简短原因，不影响其它层
- 所有外部命令（reg/netsh/tailscale/ssh）超时 kill，stdout 截断
- `runDiagnostics` 总时长目标 < 12s

## 4. 配置与历史（Host 持久化）
目录：`%USERPROFILE%\.dsh\the-one-network-guardian\`
- `config.json`：
```json
{
  "intervalMinutes": 30,
  "autoCheck": true,
  "apiTargets": [{ "label": "DeepSeek API", "url": "https://api.deepseek.com" }],
  "dnsDomains": ["api.deepseek.com", "github.com"],
  "meshPeer": "",
  "sshEnabled": true
}
```
- `history.json`：最近 20 次 `{ at, durationMs, overall, layers:[{id,title,status,latencyMs,summary}] }`
- `health.log`：仅失败/异常时追加一行（时间 + 层 + 原因，已脱敏），单文件上限 1MB 自动截断

## 5. 浏览器半侧（`lib/client.js`）
- lazy-CJS：`window.__ModuleLoader__.load({ id: 'the-one-network-guardian', factory })`
- 导出 `apply(ctx)` / `inject`
- 左侧导航 `sidebar.panellist`：id `network-guardian`，label“网络与设备”，图标 `IconGlobeOutlineRegular`
- 主面板 `main` key `network-guardian`：页面组件
- 页面内容：
  - 顶部：总体状态（健康/注意/故障/检测中）、最近检测时间、按钮“重新检测”“复制报告”
  - 六层卡片：状态点、标题、延迟、摘要、展开详情、修复建议
  - 设置区：自动检查开关、间隔（5/15/30/60 分钟）、API 目标编辑、DNS 域名编辑、Mesh 设备名、SSH 开关
  - 历史：最近 10 次检测的状态与耗时
  - 失败提示：若最近结果非 ok，显示 banner
- 兼容鲸鱼氛围层（不修改其文件；页面使用 DSH 主题 token）
- 不可暴露敏感信息（渲染前已脱敏）

## 6. 测试
- `tests/diagnostics.test.mjs`：脱敏、IP mask、URL 清洗、SSH config 解析、Tailscale JSON 解析、overall 计算、proxy 解析、分类逻辑；真实环境跑一次 `runDiagnostics` 冒烟（网络不可用时不 fail 测试，断言结构）
- `tests/host.test.mjs`：mock ctx/webServer 调 apply，直接调用 route handler（mock req/res）验证 200/403/400/405、配置读写、report 文本
- `node --test tests/*.test.mjs` 全绿

## 7. 交付
- 通过 `plugin_manager install_bundle` 安装（本地目录），安装后 HMR 生效
- 不修改鲸鱼插件文件
- 文档：README（安装/使用/配置/故障排查/卸载/许可）
- 实机截图与测试输出

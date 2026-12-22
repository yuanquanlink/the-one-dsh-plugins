/**
 * First-run project knowledge for the three shipped The One projects.
 * Facts come from the projects' own documented architecture and verified
 * development results; they are not invented user statements. Skill
 * candidates remain pending until the user approves them.
 */

import { generateSkillFromExperience, normalizeMemory } from './core.mjs'

const NOW = Date.now()

function projectMemory(id, projectId, title, content, sourcePath, tags = []) {
  return normalizeMemory({
    id,
    title,
    content,
    type: 'project',
    scope: 'project',
    projectId,
    source: { kind: 'project-document', path: sourcePath, at: NOW },
    confidence: 0.95,
    verified: true,
    status: 'active',
    tags: ['project-knowledge', ...tags],
  })
}

function experienceMemory(id, projectId, title, content, experience, sourcePath) {
  return normalizeMemory({
    id,
    title,
    content,
    type: 'experience',
    scope: 'experience',
    projectId,
    source: { kind: 'project-document', path: sourcePath, at: NOW },
    confidence: 0.9,
    verified: true,
    status: 'active',
    tags: ['verified-experience'],
    experience,
  })
}

export function seedData() {
  const memories = [
    projectMemory('seed-living-ocean-1', 'living-ocean',
      'Living Ocean：鲸鱼氛围层不能整体改造',
      'Living Ocean 是独立的动态 ASCII 鲸鱼氛围层，覆盖在 UI 上方。稳定版本不得整体降低鲸鱼透明度、添加模糊滤镜或改变原有渲染方式；任何可读性修复只允许做局部文字/图标的阅读保护。',
      'D:\\dsh\\dsh-whale-skin-安装说明.md', ['whale', 'ascii', 'canvas']),
    projectMemory('seed-living-ocean-2', 'living-ocean',
      'Living Ocean：局部保护遮罩方案',
      '鲸鱼文字可读性通过文字节点 Range 矩形 + 羽化局部 mask 处理，只遮挡文字/图标附近，不整条鲸鱼褪色；鲸鱼仍自由游动并保持深蓝色锐利 ASCII 质感。',
      'D:\\dsh\\dsh-whale-skin-安装说明.md', ['whale', 'mask', 'readability']),
    projectMemory('seed-network-guardian-1', 'network-guardian',
      'Network Guardian：六层诊断结构',
      'Network Guardian 使用 L1 本机网络、L2 系统代理、L3 进程环境、L4 DNS、L5 设备互联（Tailscale）、L6 应用服务六层结构；总体状态 fail > warn > ok，na 不降低健康度；历史保存完整快照，清空需确认。',
      'D:\\dsh\\plugins\\the-one-network-guardian\\README.md', ['network', 'diagnostics', 'six-layers']),
    projectMemory('seed-network-guardian-2', 'network-guardian',
      'Network Guardian：认证与网络可达分离',
      'DSH 模型 API 认证通过 DSH credentials 解析 key，并请求服务商 /models 检查；401/403 只能证明服务可达，不能判定业务正常；不自动发起计费模型调用；DSH 302/401 等状态必须分开显示。',
      'D:\\dsh\\plugins\\the-one-network-guardian\\README.md', ['auth', 'models', 'network']),
    projectMemory('seed-model-hub-1', 'model-hub',
      'Model Hub：真实 Token Usage 捕获',
      'Model Hub 通过 DSH llm/stream waterfall 捕获 provider TokenUsage；inputTokens 是未缓存输入，cacheReadTokens/cacheWriteTokens 为独立桶，totalTokens 由各桶相加；不保存聊天正文或 API Key，不额外调用付费模型。',
      'D:\\dsh\\plugins\\the-one-model-hub\\README.md', ['token', 'usage', 'llm-stream']),
    projectMemory('seed-model-hub-2', 'model-hub',
      'Model Hub：费用与归属规则',
      'Model Hub 没有 provider 逐请求账单；费用必须由用户配置费率后按真实 Usage 估算，无费率显示未配置而不是 ¥0；USD 需要手动固定汇率；订阅制单独统计；项目归属手动映射优先，推断会标注；无历史回填。',
      'D:\\dsh\\plugins\\the-one-model-hub\\README.md', ['cost', 'pricing', 'project-attribution']),
    projectMemory('seed-model-hub-3', 'model-hub',
      'Model Hub：项目归属与历史范围',
      'Model Hub 只记录安装后的请求，安装前历史不回填；项目归属优先级为手动 > 标题关键词 > 工作区路径；当前会话可手动映射为 Model Hub，避免被旧标题误判为 Living Ocean。',
      'D:\\dsh\\plugins\\the-one-model-hub\\README.md', ['project', 'history', 'limitations']),
  ]

  const experiences = [
    experienceMemory('seed-exp-whale-blur', 'living-ocean',
      '鲸鱼重叠导致文字模糊时，不能全局降透明度',
      '界面文字与鲸鱼重叠时应优先局部保护文字，不应对整条鲸鱼加模糊或降低透明度；否则会破坏已验证的锐利深蓝 ASCII 质感。',
      {
        problem: '动态鲸鱼经过检测卡片时影响文字可读性',
        failedApproach: '对整个鲸鱼层降低透明度并添加 blur(2px) 滤镜',
        failureReason: '整条鲸鱼褪色、ASCII 颗粒变糊，用户明确否决',
        solution: '保持鲸鱼原渲染，仅在文字/图标节点附近使用羽化局部 mask 与必要的前景可读性保护',
        conditions: '任何覆盖 UI 的氛围层/粒子层可读性修复；必须保留视觉质感时',
        verification: '对比修改前后截图，确认鲸鱼锐利度、颜色和轨迹不变，文字可读；不修改鲸鱼源码',
      },
      'D:\\dsh\\dsh-whale-skin-安装说明.md'),
    experienceMemory('seed-exp-auth-semantics', 'network-guardian',
      'HTTP 401/403 不能当作业务正常',
      '模型/API 健康检查必须分离网络可达、认证状态与业务可用；401/403 只能证明 HTTP 服务可达，必须标记为需要认证或认证失败，不能用匿名探测断言密钥失效。',
      {
        problem: 'L6 显示正常但 API 返回 401，用户无法判断业务是否真的可用',
        failedApproach: '把 401/403 视为可达并计入正常',
        failureReason: '认证未验证，总体状态错误地显示为健康',
        solution: '复用 DSH credentials 发送真实凭据请求 /models；2xx 才算认证有效，401/403 标记失败/未验证；不自动产生计费调用',
        conditions: 'DSH 模型 API、供应商健康检查、L6 状态判断',
        verification: 'Mock 200/401/403/429/500 + 实际 DSH 凭据 200 检查；总体状态随认证结果变化',
      },
      'D:\\dsh\\plugins\\the-one-network-guardian\\README.md'),
    experienceMemory('seed-exp-usage-semantics', 'model-hub',
      'Token Usage 缓存桶不能重复统计',
      'DSH TokenUsage 的 inputTokens 是未缓存输入，缓存读取/写入是独立桶；总 Token 与费用必须按桶相加，不能把缓存 Token 再算进 input，也不能把字符数当真实 Token。',
      {
        problem: '统计真实成本时容易把缓存命中 Token 重复计入输入或把估算当真实',
        failedApproach: '用 input+output 简单相加或按字符数估算真实 Token',
        failureReason: '缓存费用和总量被高估/低估，无法与 provider 账单对齐',
        solution: '直接读取 provider usage 的 input/output/cacheRead/cacheWrite 分桶，缓存费率独立；无法取得 usage 时明确标记 unavailable',
        conditions: '模型 Token 统计、成本估算、缓存计费相关插件',
        verification: '真实 DeepSeek usage 捕获；缓存桶单测；无 Usage 测试不伪造',
      },
      'D:\\dsh\\plugins\\the-one-model-hub\\README.md'),
  ]

  const candidates = []
  const whaleSkill = generateSkillFromExperience(experiences[0], 'Living Ocean')
  if (whaleSkill) candidates.push(whaleSkill)
  const authSkill = generateSkillFromExperience(experiences[1], 'Network Guardian')
  if (authSkill) candidates.push(authSkill)

  const userCandidate = normalizeMemory({
    id: 'seed-user-candidate-1',
    title: '用户偏好：中文、谨慎精准修改、保护已有插件',
    content: '用户偏好中文沟通；要求精准修改、保留已验证成果，不要无关重构；不得修改 Living Ocean 鲸鱼视觉、Network Guardian 和 Model Hub 的稳定功能。',
    type: 'preference',
    scope: 'user',
    source: { kind: 'session', sessionId: '', quote: '来自本轮任务约束摘要，待用户确认', at: NOW },
    confidence: 0.7,
    verified: false,
    status: 'candidate',
    tags: ['preference', 'candidate'],
  })
  memories.push(userCandidate)
  memories.push(...experiences)

  return { memories, experiences, candidates }
}

/**
 * user-quotes / profiles.mjs —— 分类层：通用内核 + 场景预设
 *
 * 分三类，**只差词表与预算，不差内核**：
 *   n2v     长篇项目级（连载改编：角色/分集/伏笔/口型/配色…），项目根 D:\dsh\n2v-projects
 *   s2v     短篇（脚本→分镜→首尾帧→视频），项目根 D:\dsh\s2v-projects（可配）
 *   generic 任何其它目录（通用主题：需求/验收/边界/偏好…）
 *
 * 纪律：内核（存储/可见性/去重/口径卡/注入/门禁）**不许出现任何 n2v 专有名词**；
 *       n2v/s2v 的差异只能落在这个文件里。
 */
import path from 'node:path'

const N2V_SCOPES = {
  角色: /(人物|角色|长相|外貌|脸|发型|服装|定妆)/,
  配色: /(配色|颜色|色调|棕黄|偏黄|冷色|暖色)/,
  剧情: /(剧情|情节|伏笔|改编|原文|章节|分集)/,
  字幕: /(字幕|字号|断句|标点|条数)/,
  节奏: /(镜长|节奏|空档|割裂|太慢|太快|时长)/,
  口型: /(口型|嘴|对不上|张嘴)/,
  配音: /(tts|旁白|声音|音色|配音|原生音频)/i,
  小窗: /(小窗|画中画|14b|14c|hud)/i,
  门控: /(门控|门禁|cost.?gate|ask.?gate)/i,
  交接: /(交接|换代|handoff|新会话)/i,
  经验库: /(经验|技能|仓库|palace)/,
  出片: /(成片|渲染|导出|合成|ep\d+)/i,
  成本: /(token|成本|消耗|上下文|压缩)/i,
}

const S2V_SCOPES = {
  脚本: /(脚本|剧本|台词|文案|对白)/,
  分镜: /(分镜|镜头|镜号|storyboard)/i,
  首尾帧: /(首帧|尾帧|首尾|起幅|落幅)/,
  画面提示词: /(画面提示词|画面描述|prompt|文生图提示词)/i,
  运动提示词: /(运动提示词|运镜|镜头运动|机位)/,
  角色一致: /(角色一致|一致性|脸崩|换脸|形象统一)/,
  转场: /(转场|衔接|切镜)/,
  字幕配音: /(字幕|配音|音色|tts|旁白)/i,
  时长: /(时长|秒数|太长|太短|节奏)/,
  合规: /(合规|隐晦|审核|擦边|规避)/,
  成片: /(成片|导出|合成|渲染)/,
}

const GENERIC_SCOPES = {
  需求: /(我要|需要|希望|目标|验收)/,
  边界: /(不要|别|禁止|边界|红线)/,
  偏好: /(偏好|习惯|喜欢|倾向|以后都)/,
  工具: /(工具|脚本|命令|插件|配置)/,
  流程: /(流程|步骤|顺序|交接|归档)/,
  质量: /(测试|门禁|回归|验证|对不上|不对)/,
  成本: /(token|成本|上下文|缓存|压缩)/i,
}

export const PROFILES = {
  n2v: {
    id: 'n2v',
    label: 'n2v 长篇（项目级连载）',
    roots: [process.env.N2V_PROJECTS_DIR || 'D:\\dsh\\n2v-projects'],
    scopeDict: N2V_SCOPES,
    budget: { maxChars: 1400, maxRows: 20 },
    markers: { seal: ['[独立评估]', '[SEAL]', '[仅存档]'], open: ['[解除]', '[OPEN]'] },
    note: '长篇：口径卡允许 1400 字；角色/剧情类原话优先保留',
  },
  s2v: {
    id: 's2v',
    label: 's2v 短篇（脚本→视频）',
    roots: [
      process.env.S2V_PROJECTS_DIR || 'D:\\dsh\\s2v-projects',
      path.join(process.env.DSH_HOME || 'C:\\Users\\Administrator\\.dsh', 'stv-projects'),
    ],
    scopeDict: S2V_SCOPES,
    budget: { maxChars: 900, maxRows: 12 },
    markers: { seal: ['[独立评估]', '[SEAL]', '[仅存档]'], open: ['[解除]', '[OPEN]'] },
    note: '短篇：单集产出快、口径变化快 ⇒ 预算更小(900 字)，只留最新口径',
  },
  generic: {
    id: 'generic',
    label: '通用（任意项目目录）',
    roots: [],
    scopeDict: GENERIC_SCOPES,
    budget: { maxChars: 1200, maxRows: 15 },
    markers: { seal: ['[独立评估]', '[SEAL]', '[仅存档]'], open: ['[解除]', '[OPEN]'] },
    note: '通用：不假设任何领域词；未命中主题落「其他」',
  },
}

/** 按路径判定预设；命中不了就 generic */
export function detectProfile(projectDir) {
  const d = path.resolve(String(projectDir || '')).toLowerCase()
  for (const key of ['n2v', 's2v']) {
    const p = PROFILES[key]
    if (p.roots.some((r) => d === String(r).toLowerCase() || d.startsWith(String(r).toLowerCase() + path.sep))) return p
  }
  return PROFILES.generic
}

/** kind 显式指定优先；否则按路径判定 */
export function profileOf(kind, projectDir) {
  const k = String(kind || '').trim().toLowerCase()
  if (k && PROFILES[k]) return PROFILES[k]
  return detectProfile(projectDir)
}

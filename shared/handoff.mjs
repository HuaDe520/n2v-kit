/**
 * handoff.mjs —— 「自动交接指令」的**附加块**唯一实现（PUA 接力 / 专家加载）
 *
 * 谁用（两份调用方，同一份逻辑 —— AGENT-CONVENTIONS §4.7）：
 *   ① `skills/novel-to-video/tools/serve-workbench.mjs` 的 `autoSwitchProject()`（项目模式 / 看门狗）
 *   ② `plugins/n2v-tools/index-v15.js` 的 `n2v_handoff` 通用会话模式
 *
 * ## 为什么要有这两块（2026-10-21 用户要求）
 * 用户原话：「**让n2v的自动交接功能与pua和专家插件联动,然后为技能写入一些加载专家的规定**
 * （如果模型可以召唤专家的话,不行的话做个联动让他行）」
 *
 * - **PUA 接力**：PUA 的状态（味道/模式/失败计数/压力等级）**不在会话之间传递**（存在各会话自己的命令日志里）。
 *   换代后新会话是"干净"的 ⇒ 旧代攒的失败计数、已排除的假设、压力等级全丢，PUA 的「任务不重置」当场失效。
 *   ⇒ 交接单里必须有一行机器可读的 `PUA:` 标记（技能侧已写进规约），本模块把它认出来并展开成接力块。
 *   - 没有标记 ⇒ **不注入**（不能让每个项目都被强行 PUA 化；用户没开 PUA 就不该看到那些话术）。
 *
 * - **专家加载**：Agency 专家的"原生召唤"要看会话有没有 `summon_expert` 工具。
 *   有 ⇒ 直接用；没有 ⇒ 用桥 CLI（`tools/expert.mjs`）把同一份人格文本读出来。
 *   交接指令里两种路都写明，由**接手方自己看工具列表**决定 —— 不靠工作台猜。
 *
 * ## 失败一律 fail-open
 * 交接是"把活交给下一代"，不能因为读标记/读名单失败就卡住换代：
 * 拿不到就**少一段话**，绝不编造名单或状态。
 */
import fs from 'node:fs'
import path from 'node:path'
import { BRIDGE } from './agency.mjs'

/** 交接单候选文件名（与 n2v-tools 的 detectHandoffDocs 同族；这里只读 PUA 标记） */
export const HANDOFF_DOC_NAMES = ['00-HANDOFF.md', 'DEV-HANDOFF.md', '交接单.md', 'PROGRESS.md', '00-DECISIONS.md']

/** PUA 标记行：`PUA: on · mode=pua · flavor=alibaba · level=L2 · failures=3` */
const PUA_MARKER_RE = /(?:^|\s|\|\s*)(?:[-*]\s*)?PUA\s*[:：]\s*(.+)$/i

/** 状态值里表示"开着"的词 */
const ON_WORDS = ['on', 'true', 'yes', 'enabled', '开', '启用', '在']
const OFF_WORDS = ['off', 'false', 'no', 'disabled', '关', '停', '不在']

function readHead(p, maxBytes = 200 * 1024) {
  try {
    const fd = fs.openSync(p, 'r')
    try {
      const buf = Buffer.alloc(maxBytes)
      const n = fs.readSync(fd, buf, 0, maxBytes, 0)
      return buf.subarray(0, n).toString('utf-8')
    } finally { fs.closeSync(fd) }
  } catch { return null }
}

/**
 * 从项目目录的交接单/账本里找 PUA 标记。
 * @returns {{found:boolean, doc?:string, line?:string, raw?:string, on?:boolean, values?:object}}
 */
export function puaMarkerOf(dir) {
  const d = String(dir || '').trim()
  if (!d) return { found: false }
  for (const name of HANDOFF_DOC_NAMES) {
    const p = path.join(d, name)
    if (!fs.existsSync(p)) continue
    const text = readHead(p)
    if (!text) continue
    for (const ln of text.split(/\r?\n/)) {
      const m = ln.match(PUA_MARKER_RE)
      if (!m) continue
      const raw = m[1].trim()
      const values = {}
      // 拆 `key=value` / `key：value`；分隔符 · | ; , ，、
      for (const part of raw.split(/[·|;；,，、]+/)) {
        const kv = part.match(/^\s*([A-Za-z_]+)\s*[=:：]\s*(.+?)\s*$/)
        if (kv) values[kv[1].toLowerCase()] = kv[2]
      }
      const first = raw.split(/[\s·|;；,，、=:：]+/).filter(Boolean)[0] || ''
      const low = first.toLowerCase()
      const on = values.on != null
        ? ON_WORDS.includes(String(values.on).toLowerCase()) || String(values.on).includes('开')
        : OFF_WORDS.some((w) => low.includes(w)) ? false
          : ON_WORDS.some((w) => low.includes(w)) ? true : null
      return { found: true, doc: name, line: ln.trim(), raw, on, values }
    }
  }
  return { found: false }
}

/** PUA 接力块（只在交接单标了 `PUA: on` 时生成） */
export function buildPuaBlock(marker) {
  if (!marker || !marker.found || marker.on === false) return ''
  const ids = marker.values || {}
  const bits = [
    ids.mode ? 'mode=' + ids.mode : '',
    ids.flavor ? 'flavor=' + ids.flavor : '',
    ids.level ? 'level=' + ids.level : '',
    ids.failures ? 'failures=' + ids.failures : '',
  ].filter(Boolean)

  // PUA 是"宿主里真的开着"还是"交接单里记着"——两者措辞不同（2026-10-21 纠偏）：
  //   armed（插件直接读 puaConfiguration 服务、并已在新代里 configure 打开）⇒ systemPrompt 里就是原文，**不要再让它读一遍原文**；
  //   只有交接单标记（旧的/别的客户端）才要求它自己按 pua_reference 补读。
  const armed = /(已武装|systemPrompt 里就是)/.test(String(marker.raw || ''))
  const first = armed
    ? '· PUA 原文**已由宿主注入本会话的 systemPrompt**（换代的同一套配置已写到新代）—— 不要再用 pua_reference 重读原文；'
    : '· 先读原文核心：用 `pua_reference` 工具读 `skills/pua/SKILL.md`（拿不到就如实说"PUA 原文不可达"，别凭记忆复述）；'

  return [
    // 原样引用交接单里的那一行（§4.1：转述只能当线索）—— 模型要沿用数字时能在原文里核对
    '【PUA 接力】来源（' + marker.doc + '）：' + (marker.raw || bits.join(' · ')),
    '本代沿用同一套 PUA 纪律，**失败计数与压力等级不归零、不重开账**：',
    first,
    '· 沿用上一代的 味道/模式、失败计数、已排除的假设、压力等级 —— 交接单/状态行里没写的，**别自己编数字**；',
    '· PUA 原文「任务不重置」：接管/重新分配必须带「前任已失败 N 次、压力等级 LX、已排除…」；',
    '· 用户说 `/pua off` 或明确不想听话术 ⇒ 立刻停用，只保留「真实证据 + 验收」的要求。',
  ].join('\n')
}

/** 专家加载块（启用名单可选；拿不到就明说，不编造） */
export function buildExpertBlock(enabledNames) {
  const names = Array.isArray(enabledNames) ? enabledNames.filter(Boolean) : []
  const rosterLine = names.length
    ? '（用户已启用的专家：' + names.join('、') + '）'
    : '（启用名单读不出 ⇒ 先跑 `node ' + BRIDGE + ' doctor`）'
  return [
    '【专家加载】需要领域判断时（叙事结构/人物弧线、分镜与视频提示词、数据管道、AI 工程）用 The Agency 专家：',
    '· 工具列表里有 `summon_expert` ⇒ 直接召唤' + rosterLine + '；',
    '· 没有（子代理/没装插件）⇒ 桥：`node ' + BRIDGE + ' list` 看名单，`node ' + BRIDGE + ' show <名字> [--task "…"]` 打印人格文本，按它干活；',
    '· 硬约束：一次最多 1 位；要求专家**只读咨询、不要写/改项目文件**（结论回主会话落盘）；计入子代理配额（同时活跃 ≤2、单阶段 ≤5）⇒ 禁用 summon_experts / 专家团；专家结论与现场证据冲突 ⇒ 以证据为准；',
    '· 细则：技能 `_common/AGENT-CONVENTIONS.md` §5。',
  ].join('\n')
}

/**
 * 汇总交接附加块。
 * @param {object} o
 * @param {string} o.dir            项目目录（找交接单里的 PUA 标记）
 * @param {'auto'|true|false} o.puaMode       auto=按标记；true=总是注入（需有标记值，否则用通用提示）；false=不注入
 * @param {'auto'|true|false} o.expertsMode   auto/true 且拿到名册才注入；false=不注入
 * @param {() => string[]} o.enabledNames    拿启用专家显示名的回调（懒调用，避免每次交接都扫资产）
 * @returns {{puaBlock:string, expertBlock:string, puaMarker:object, extra:string}}
 */
export function buildHandoffExtras({ dir, puaMode = 'auto', expertsMode = 'auto', enabledNames } = {}) {
  const out = { puaBlock: '', expertBlock: '', puaMarker: { found: false }, extra: '' }
  if (puaMode !== false) {
    const marker = puaMarkerOf(dir)
    out.puaMarker = marker
    if (puaMode === true && !marker.found) {
      out.puaBlock = buildPuaBlock({ found: true, doc: '（未记录）', raw: 'on', on: true, values: {} })
    } else {
      out.puaBlock = buildPuaBlock(marker)
    }
  }
  if (expertsMode !== false) {
    let names = []
    try { names = typeof enabledNames === 'function' ? (enabledNames() || []) : (enabledNames || []) } catch { names = [] }
    out.expertBlock = buildExpertBlock(names)
  }
  out.extra = [out.puaBlock, out.expertBlock].filter(Boolean).join('\n')
  return out
}

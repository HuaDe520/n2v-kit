// @dsh-local/cost-gate —— 「省 token」静态门控（host 半边）· **一道插件，四道门**
//
// 目的：把「已经写进技能/经验、但仍然会被再踩」的约定**焊到动作上** —— 靠机制，不靠记性。
//  ① dispatch 门：派 subagent / subagent_fork 前 → 9 条省 token 硬锚点 + 派发前四问（含现场读数）
//  ② context  门：**整篇**读一个大文件前 → 拦一次，给出"切片读 / 先搜后读 / 脚本摘要落盘"三条更省的路
//  ③ pitfall  门：命令或文件内容命中**已实证的已知坑** → 拦一次，直接给修法
//  ④ branch   门：要对某分支的产物动手、而本会话还没读过管这件事的那一册 → 提醒/拦一次，**只给你要的那一册**
//                （这是 gen16 设计的"动作触发"落地：不必要读的别多读，要读就读对的那一册）
//
// 静态插件：行在 %DSH_HOME%\profiles\web\cordis.patch.yml 的 insert 列表里（写法照 confirm-panel）。
//
// ⚠️ 生效方式（本部署 2026-09-13 实测）：web profile 的 patchReload=live，profile-boot 会挂
//    @deepseek-ai/cordis-plugin-hmr 并 watchUserPatches ⇒ 改 cordis.patch.yml **秒级热重组，不必重启**。
//    改本文件（插件代码）后重启 DSH 最稳；改 **rules.json**（规则数据，含每道门的开关与阈值）按 TTL
//    自动重读（默认 15 秒），**不必重启**。
//
// 钩子契约（2026-09-13 用 cordis_inspect_query host/Event listEvents 核实，勿凭记忆改）：
//   'tools/pre-execute'(this: Scoped<ToolRuntime>, exec: ToolExecution, next: () => Promise<PreToolDecision>)
//     : Promise<PreToolDecision>                                 ← waterfall
//   ToolExecution = { callId, rootCallId?, name, arguments, agent?, parent?, signal, token }
//   PreToolDecision = { kind:'allow' } | { kind:'deny', reason } | { kind:'ask', reason? }
//   ⚠️ 工具名在 exec.name（**不是** exec.toolName —— 实测按 toolName 写会永远不触发且不报错！）
//      exec.arguments 是**已解析**的参数对象（实测 subagent 的 arguments.prompt 是字符串）。
//   ⚠️ deny 的 reason 会落成 `Error: <reason>` 进模型上下文并显示在会话里 —— 这就是"怼到眼前"的通道。
//
// 四道门共用的行为准则（缺一不可）：
//   · **只拦一次**：reason 里明说「原样重发即通过」⇒ 强制看到规则，但**不死循环、不需用户点任何东西**；
//   · **下游优先**：先 await next()，别人已经拒了就不重复消费我的窗口；
//   · **fail-open**：读数/规则读不到就放行（门控绝不能因为自己的故障卡住生产）；
//   · **判据要实证**：rules.json 里每条坑都带 verified（哪次实测的）—— 没实证的不放，
//     误报多的门禁会被使用者学会忽略（gen17 第 91 条经验）。
//
// 可调（环境变量，改完重启 DSH；也可直接改 rules.json，不必重启）：
//   COST_GATE_GATES        要开哪几道门，默认 'dispatch,context,pitfall,branch'
//   COST_GATE_MODE         dispatch 门的决策方式：deny（默认）| ask | warn（只记日志不拦）| off
//   COST_GATE_TOOLS        dispatch 门认的工具，默认 'subagent,subagent_fork'（可加 workflow,ralph）
//   COST_GATE_QUIET_MS     dispatch 门静默窗口，默认 90000
//   COST_GATE_MAX_DENIES   dispatch 门单会话上限，默认 6（兜底防死循环）
//   COST_GATE_CONTEXT_QUIET_MS / COST_GATE_PITFALL_QUIET_MS   另两道门的静默窗口，默认各 600000
//   COST_GATE_MIN_FREE_GB  dispatch 门 ④ 可用内存阈值，默认 6
//   COST_GATE_SKILL        锚点来源文件，默认 n2v 技能 SKILL.md
//   COST_GATE_RULES        规则数据文件，默认本目录 rules.json
//   COST_GATE_RULES_TTL_MS 规则重读间隔，默认 15000
//   COST_GATE_DISABLE      置 1 = 四道门全关（插件仍挂载，只在日志里说明）
//
// ⚠️ ④ 的读数校准（2026-09-13 实测过，别当成误报）：os.freemem() 在 Windows 上就是
//    「可用内存」（GlobalMemoryStatusEx.ullAvailPhys，与 perf counter \Memory\Available MBytes、
//    任务管理器「可用」三者一致，实测 2.39 / 2.37 / 2.36 GB 对得上）。
//    本部署常见结局：**ComfyUI（8188）常驻会占 10~18GB**（实测 18.5GB）⇒ 可用内存长期只有 2~3GB，
//    ④ 会常态报 ❌。这不是插件误报 —— 是提示你要区分「常驻服务」与「跑飞进程」，见下面的提示行。


/* --- 可移植根（2026-11-30）：本机绝对路径一律可被环境变量覆盖 ---
 * N2V_KIT / N2V_PROJECTS / N2V_OUTPUT / N2V_UI；未设置时回退本机默认（行为与旧版一致）。
 * install.ps1 写这四个用户级变量 ⇒ clone 到任意路径都能跑。 */
function n2vRoot(kind) {
  const d = { kit: 'D:/dsh/n2v-kit', projects: 'D:/dsh/n2v-projects', output: 'D:/dsh/output', ui: 'D:/dsh/script-to-video-ui' }
  const v = process.env['N2V_' + String(kind).toUpperCase()]
  return (v && String(v).trim()) || d[kind]
}
function n2vUrl(kind, rest) { return 'file://' + (n2vRoot(kind) + rest).replace(/\\/g, '/') }

import os from 'node:os'
import path from 'node:path'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
const { featureEnabled } = await import(n2vUrl('kit', '/shared/features.mjs'))

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_SKILL = 'C:\\Users\\Administrator\\.agents\\skills\\novel-to-video\\SKILL.md'
const DEFAULT_RULES = path.join(HERE, 'rules.json')
const SECTION_KEY = '省 token 硬锚点'

// 兜底文本（与技能 SKILL.md 该节同源；技能读不到时用，保证 dispatch 门永不空转）
const FALLBACK_ANCHORS = `🚨 派子代理前的省 token 硬锚点（技能核心 · 横切）
 1. 原文不进上下文：整本书按 2–4 个大块（每块 40–60 万 token ≈ 200–350 章）一次读完即落盘
 2. 一本书的 token 账：中文 1 字 ≈ 0.6–1 token；1000 章/200 万字 ≈ 150–210 万 token（放不进 1M 窗口）
 3. ❌ 反面教材：一章一代理实测烧 ¥17.52 / 1617 步；按"块"读只要 ¥2–4（贵 4~10 倍）
 4. 子代理硬上限：同时活跃 ≤2、单阶段累计 ≤5；本部署同进程运行 ⇒ 禁 fan-out（含 workflow 大规模扇出）
 5. 派发前四问：① 能脚本化吗 ② 粒度 ≥20 章（按块/卷）吗 ③ running 子代理 <2 吗 ④ 可用内存 ≥6GB 吗
 6. 长任务只回摘要：输出重定向落盘（> out.log 2>&1），主会话只留「路径 + 一句话结果」
 7. 替代优先级：脚本 > 单会话分块 > 少量子代理 >（禁用）大规模扇出
 8. 健康线：每步输入 ≤80k（样板 57k/步）；>150k/步 = 工作集失控
 9. 熔断信号：Memory Compression 异常增大 / 可用内存 <4GB / DSH 无响应 / 会话列表大量 running ⇒ 立即停派`

function envNum(name, fallback) {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 ? n : fallback
}
function envFlag(name) {
  const raw = String(process.env[name] ?? '').trim().toLowerCase()
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on'
}
function envList(name, fallback) {
  const raw = String(process.env[name] ?? '').trim()
  const src = raw === '' ? fallback : raw
  return src.split(',').map(s => s.trim()).filter(s => s !== '')
}
/** 环境变量存在且是合法非负数 ⇒ 返回它；否则返回 undefined（用于"设了才优先"的旋钮）。 */
function optNum(name) {
  const raw = process.env[name]
  if (raw === undefined || String(raw).trim() === '') return undefined
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

/** 截取 SKILL.md 里「🚨 省 token 硬锚点」那一节（到下一个 `## ` 标题为止），逐字不改写。 */
function extractSection(text) {
  const lines = String(text).split(/\r?\n/)
  let start = -1
  for (let i = 0; i < lines.length; i++) {
    if (/^##\s/.test(lines[i]) && lines[i].includes(SECTION_KEY)) { start = i; break }
  }
  if (start < 0) return undefined
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) { end = i; break }
  }
  const body = lines.slice(start, end).join('\n').trim()
  return body === '' ? undefined : body
}

/** 超时兜底：任何读数/解析拿不到就 fail-open（门控绝不因为自己的故障卡住派发）。 */
function withTimeout(promise, ms) {
  return new Promise(resolve => {
    let done = false
    const timer = setTimeout(() => { if (!done) { done = true; resolve(undefined) } }, ms)
    Promise.resolve(promise).then(
      v => { if (!done) { done = true; clearTimeout(timer); resolve(v) } },
      () => { if (!done) { done = true; clearTimeout(timer); resolve(undefined) } },
    )
  })
}

/** 取这次工具调用里的"文本面"（命令 / 文件内容 / 脚本 …）。 */
function textOf(exec) {
  const a = exec.arguments
  if (a === null || typeof a !== 'object') return ''
  const parts = []
  for (const k of ['command', 'content', 'new_string', 'old_string', 'prompt', 'script']) {
    const v = a[k]
    if (typeof v === 'string' && v !== '') parts.push(v)
  }
  return parts.join('\n')
}
/** 取这次工具调用里的"路径面"。 */
function pathOf(exec) {
  const a = exec.arguments
  if (a === null || typeof a !== 'object') return ''
  for (const k of ['file_path', 'path', 'notebook_path']) {
    const v = a[k]
    if (typeof v === 'string' && v !== '') return v
  }
  return ''
}
function bytesLabel(n) {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`
  return `${(n / 1024).toFixed(1)} KB`
}

export default {
  name: 'cost-gate',
  apply(ctx) {
    const gates = new Set(envList('COST_GATE_GATES', 'dispatch,context,pitfall,branch'))
    const mode = String(process.env.COST_GATE_MODE ?? 'deny').trim().toLowerCase()
    // 门① 的四个旋钮（工具集/窗口/上限/内存阈值）：**环境变量设了就优先**（临时急用、一键关），
    // 否则用 rules.json 的 dispatch 节 —— 那样改工具集也不必重启。
    const envToolsList = envList('COST_GATE_TOOLS', '')
    const envTools = envToolsList.length > 0 ? new Set(envToolsList) : undefined
    const envQuietMs = optNum('COST_GATE_QUIET_MS')
    const envMaxDenies = optNum('COST_GATE_MAX_DENIES')
    const envMinFreeGb = optNum('COST_GATE_MIN_FREE_GB')
    const DEFAULT_DISPATCH_TOOLS = new Set(['subagent', 'subagent_fork'])
    const skillPath = String(process.env.COST_GATE_SKILL ?? DEFAULT_SKILL)
    const rulesPath = String(process.env.COST_GATE_RULES ?? DEFAULT_RULES)
    // 挂载自报的落点。⚠️ 必须可改：单测会在同一目录反复挂载，异步写入可能**落在真实自报之后**
    //   ⇒ 用一份单测写的假自报把"已上线"伪造出来（本机制自己踩过的坑）。单测把它指到临时目录。
    const mountReportPath = String(process.env.COST_GATE_MOUNT_REPORT ?? path.join(HERE, 'last-mount.json'))
    const rulesTtl = envNum('COST_GATE_RULES_TTL_MS', 15000)
    const ctxQuietMs = envNum('COST_GATE_CONTEXT_QUIET_MS', 600000)
    const pitQuietMs = envNum('COST_GATE_PITFALL_QUIET_MS', 600000)
    const disabled = envFlag('COST_GATE_DISABLE') || mode === 'off'
    const onDispatch = !disabled && gates.has('dispatch')
    const onContext = !disabled && gates.has('context')
    const onPitfall = !disabled && gates.has('pitfall')
    const onBranch = !disabled && gates.has('branch')

    const lastGateAt = new Map()  // windowKey -> 上次被拦的时间戳（四道门共用一个表，key 里带门名）
    const denyCount = new Map()   // sessionKey -> dispatch 门本会话累计拦截次数
    const branchRead = new Map()  // `${session}|${where}|${key}` -> 已读到该册（本进程内的读册证据）
    const branchMissingWarned = new Set() // 指向的册不在磁盘上，只告警一次
    // ⑤ 模板门的读证据（gen28）：本会话读过本机官方工作流模板目录 ⇒ 说明"先查现成方案"这一步已经做了
    const tplRead = new Set()     // `${session}` -> 已读过 templates/ 下的模板（本进程内的读证据）
    const tplMissingWarned = new Set()

    /**
     * 门① 的**有效**配置：优先级 = 环境变量（设了才优先，临时急用/一键关） > rules.json 的 dispatch 节 > 内置默认。
     * ⚠️ 走 rules.json 的意义：**改工具集/窗口/阈值不必重启 DSH**（TTL 15 秒重读）。
     */
    function dispatchCfg(r) {
      const d = r !== undefined && r.loaded === true ? r.dispatch : undefined
      const tools = envTools !== undefined
        ? envTools
        : (d !== undefined && d.tools !== undefined && d.tools.size > 0 ? d.tools : DEFAULT_DISPATCH_TOOLS)
      return {
        tools,
        quietMs: envQuietMs ?? d?.quietMs ?? 90000,
        maxDenies: envMaxDenies ?? d?.maxDenies ?? 6,
        minFreeGb: envMinFreeGb ?? d?.minFreeGb ?? 6,
      }
    }

    // ── 锚点正文缓存（技能是单一来源；5 分钟刷新，读不到则 60 秒内不重试）──────────
    let anchorsCache = { at: 0, text: undefined, ttl: 300000 }
    async function anchorsText() {
      const now = Date.now()
      if (anchorsCache.text !== undefined && now - anchorsCache.at < anchorsCache.ttl) return anchorsCache.text
      let text
      try {
        const fs = ctx.get('fs')
        if (fs !== undefined) {
          const target = await withTimeout(fs.resolve(skillPath), 2000)
          if (target !== undefined) {
            const raw = await withTimeout(fs.readText(target), 2000)
            if (typeof raw === 'string') text = extractSection(raw)
          }
        }
      } catch { /* 读不到就走兜底 */ }
      if (text === undefined) {
        anchorsCache = { at: now, text: FALLBACK_ANCHORS, ttl: 60000 }
        return anchorsCache.text
      }
      anchorsCache = { at: now, text, ttl: 300000 }
      return text
    }

    // ── 规则数据（rules.json）：TTL 重读 ⇒ 改规则不必重启；读不到就**关掉那几道门**（fail-open，
    //    但日志里显式说明，免得"以为在保护、其实没跑"）────────────────────────────
    let rules = { loaded: false, at: 0, bomb: undefined, pitfalls: [], branches: undefined, tplGuards: undefined }
    let rulesWarned = false
    async function loadRules(force) {
      const now = Date.now()
      if (!force && rules.loaded && now - rules.at < rulesTtl) return rules
      rules.at = now
      let doc
      try {
        const raw = await withTimeout(readFile(rulesPath, 'utf8'), 2000)
        if (typeof raw === 'string') doc = JSON.parse(raw.replace(/^\uFEFF/, ''))
      } catch (error) {
        if (!rulesWarned) {
          rulesWarned = true
          console.log(`[cost-gate] ⚠️ 规则读不到（${rulesPath}）：${String(error && error.message)} ⇒ context/pitfall/branch 三道门本回合**不生效**（fail-open，不阻断生产）`)
        }
        return rules
      }
      if (doc === null || typeof doc !== 'object') return rules

      // ② context 门
      const bombRaw = doc.contextBomb
      let bomb
      if (bombRaw !== null && typeof bombRaw === 'object' && bombRaw.enabled !== false) {
        const patterns = []
        for (const p of Array.isArray(bombRaw.namePatterns) ? bombRaw.namePatterns : []) {
          try { patterns.push(new RegExp(String(p))) } catch { console.log(`[cost-gate] ⚠️ contextBomb.namePatterns 里有非法正则，已跳过：${String(p)}`) }
        }
        bomb = { minBytes: Number(bombRaw.minBytes) > 0 ? Number(bombRaw.minBytes) : 32768, patterns }
        // heavyNames：本项目惯读的重型账本/手册名。**能测到大小就按 minBytes 判；测不到（相对路径那条盲区）就拦一次**
        const heavyRaw = bombRaw.heavyNames
        if (heavyRaw !== null && typeof heavyRaw === 'object') {
          const hp = []
          for (const p of Array.isArray(heavyRaw.patterns) ? heavyRaw.patterns : []) {
            try { hp.push(new RegExp(String(p))) } catch { console.log(`[cost-gate] ⚠️ contextBomb.heavyNames 里有非法正则，已跳过：${String(p)}`) }
          }
          if (hp.length > 0) {
            bomb.heavy = { minBytes: Number(heavyRaw.minBytes) > 0 ? Number(heavyRaw.minBytes) : bomb.minBytes, patterns: hp }
          }
        }
      }

      // ④ branch 门（覆盖**两个技能** n2v/stv 与**整个经验仓库** exp）
      const brRaw = doc.branches
      let branches
      if (brRaw !== null && typeof brRaw === 'object' && brRaw.enabled !== false) {
        const roots = (brRaw.roots !== null && typeof brRaw.roots === 'object') ? brRaw.roots : {}
        const maps = []
        for (const m of Array.isArray(brRaw.maps) ? brRaw.maps : []) {
          if (m === null || typeof m !== 'object' || typeof m.key !== 'string') continue
          let pathRe
          try { pathRe = new RegExp(String(m.pathMatch ?? '$^')) } catch { console.log(`[cost-gate] ⚠️ branch ${m.key} 的 pathMatch 非法，已跳过`); continue }
          const where = String(m.where ?? 'n2v')   // n2v | stv | exp
          const manual = String(m.manual ?? '')
          const root = String(roots[where] ?? '')
          const isExp = where === 'exp'
          maps.push({
            key: m.key, where, manual, pathRe, why: String(m.why ?? ''),
            tools: new Set(Array.isArray(m.tools) ? m.tools.map(String) : []),
            manualPath: root === '' ? manual : path.join(root, manual),
            manualBase: path.basename(manual).toLowerCase(),
            readHint: typeof m.readHint === 'string' && m.readHint !== ''
              ? m.readHint
              : isExp
                ? `node <项目>/_exp-for.mjs ${m.key}`
                : `node ${path.join(root, 'tools', '_skill-for.mjs')} ${m.key} --full`,
          })
        }
        // 自保：该册必须真的在磁盘上。不在 ⇒ **停用该映射并告警一次**
        //（否则这道门会永远指不到东西，而 fail-open 会让它"静默失效"—— 最难发现的一类坏）
        const seenKeys = new Set()
        const kept = []
        const dropped = []
        for (const m of maps) {
          const id = `${m.where}:${m.key}`
          if (seenKeys.has(id)) console.log(`[cost-gate] ⚠️ branches.maps 里 ${id} 重复，后一条会覆盖前一条的读册记录`)
          seenKeys.add(id)
          let exists = false
          try { exists = (await withTimeout(stat(m.manualPath), 800)) !== undefined } catch { exists = false }
          if (!exists) {
            if (!branchMissingWarned.has(id)) {
              branchMissingWarned.add(id)
              console.log(`[cost-gate] ⚠️ branch ${id} 指向的册不在磁盘上，已停用该映射：${m.manualPath}（跑 _chk-gate-rules.mjs 复核）`)
            }
            dropped.push(id)
            continue
          }
          kept.push(m)
        }
        branches = {
          mode: String(brRaw.mode ?? 'warn').toLowerCase(),
          quietMs: Number(brRaw.quietMs) > 0 ? Number(brRaw.quietMs) : 3600000,
          maps: kept,
          dropped,
        }
      }

      // ⑤ 模板门（gen28）：判据＝"在工作流文件上动刀"＋"本会话没有读模板的证据"
      const tgRaw = doc.tplGuards
      let tplGuards
      if (tgRaw !== null && typeof tgRaw === 'object' && tgRaw.enabled !== false) {
        const dirMark = String(tgRaw.templateDirMark ?? 'comfyui_workflow_templates_json/templates/')
        const srcMark = String(tgRaw.sourceFieldMark ?? '_sourceTemplate')
        const cusMark = String(tgRaw.customFieldMark ?? '_customWorkflow')
        const anchorRe = new RegExp(String(tgRaw.workflowAnchor ?? "(class_type\\s*:|widgets_values|\"nodes\"\\s*:\\s*\\[)"))
        const items = []
        for (const it of Array.isArray(tgRaw.items) ? tgRaw.items : []) {
          if (it === null || typeof it !== 'object' || typeof it.id !== 'string') continue
          if (typeof it.fix !== 'string' || it.fix === '') { console.log(`[cost-gate] ⚠️ tplGuards ${it.id} 没写 fix，已跳过`); continue }
          const c = {
            id: it.id, title: String(it.title ?? it.id), rule: String(it.rule ?? ''), source: String(it.source ?? ''),
            verified: String(it.verified ?? ''), why: String(it.why ?? ''), fix: it.fix,
          }
          try {
            if (typeof it.pathMatch === 'string') c.pathRe = new RegExp(it.pathMatch)
            if (typeof it.match === 'string') c.anchorRe = new RegExp(it.match)
          } catch (error) {
            console.log(`[cost-gate] ⚠️ tplGuards ${it.id} 的正则非法，已跳过：${String(error && error.message)}`)
            continue
          }
          if (c.pathRe === undefined && c.anchorRe === undefined) { console.log(`[cost-gate] ⚠️ tplGuards ${it.id} 没有任何匹配条件，已跳过`); continue }
          items.push(c)
        }
        if (items.length > 0) tplGuards = { dirMark, srcMark, cusMark, anchorRe, items }
      }

      // ③ pitfall 门
      const pitfalls = []
      for (const p of Array.isArray(doc.pitfalls) ? doc.pitfalls : []) {
        if (p === null || typeof p !== 'object' || typeof p.id !== 'string') continue
        const c = { id: p.id, title: String(p.title ?? p.id), rule: String(p.rule ?? ''), source: String(p.source ?? ''), verified: String(p.verified ?? ''), why: String(p.why ?? ''), fix: String(p.fix ?? ''), tools: new Set(Array.isArray(p.tools) ? p.tools.map(String) : []) }
        // warnOnly（gen28）：现场提醒类规则（如"跑大任务前先数 ComfyUI 实例数"）只打日志、不 deny ——
        // 它们描述的是"该做的纪律"，不是"正在踩的坑"；拦一个好命令只会制造噪音（经验 91）。
        if (p.warnOnly === true) c.warnOnly = true
        try {
          if (typeof p.match === 'string') c.match = new RegExp(p.match)
          if (typeof p.pathMatch === 'string') c.pathMatch = new RegExp(p.pathMatch)
          if (typeof p.textMatch === 'string') c.textMatch = new RegExp(p.textMatch)
          if (Array.isArray(p.allMatch)) c.allMatch = p.allMatch.map(s => new RegExp(String(s)))
          if (typeof p.notMatch === 'string') c.notMatch = new RegExp(p.notMatch)
        } catch (error) {
          console.log(`[cost-gate] ⚠️ 规则 ${p.id} 的正则非法，已跳过：${String(error && error.message)}`)
          continue
        }
        if (c.match === undefined && c.pathMatch === undefined && c.textMatch === undefined && c.allMatch === undefined) {
          console.log(`[cost-gate] ⚠️ 规则 ${p.id} 没有任何匹配条件，已跳过`)
          continue
        }
        pitfalls.push(c)
      }

      // ① dispatch 门（工具集/窗口/上限/内存阈值都从 rules.json 读 ⇒ 改它不必重启）
      const dRaw = doc.dispatch
      let dispatch
      if (dRaw !== null && typeof dRaw === 'object') {
        const dt = []
        for (const t of Array.isArray(dRaw.tools) ? dRaw.tools : []) if (typeof t === 'string' && t !== '') dt.push(t)
        dispatch = {
          tools: new Set(dt),
          quietMs: Number(dRaw.quietMs) > 0 ? Number(dRaw.quietMs) : undefined,
          maxDenies: Number(dRaw.maxDenies) > 0 ? Number(dRaw.maxDenies) : undefined,
          minFreeGb: Number.isFinite(Number(dRaw.minFreeGb)) && Number(dRaw.minFreeGb) >= 0 ? Number(dRaw.minFreeGb) : undefined,
        }
      }

      rules = { loaded: true, at: now, bomb, pitfalls, branches, dispatch, tplGuards }
      rulesWarned = false
      return rules
    }

    /**
     * ⑤ 模板门的读证据（gen28）：从任意调用里攒"本会话读过本机官方工作流模板"的证据。
     * 判据＝**read 工具的 file_path** 里出现 `comfyui_workflow_templates_json/templates/`。
     * ⚠️ 两条收紧（都是本门自己上线当天实测出来的）：
     *   ① **只认 read**，不认 pwsh —— 否则「随便一条带 templates 路径的命令」就能自我发证（本门第一次挂在
     *      gen28 亲测：我用 `node -e ...` 打印模板内容，gate 就把这次 pwsh 记成证据了）。要豁免就显式写
     *      `_sourceTemplate:` 声明，别把"我见过这个路径"冒充"我读过模板"。
     *   ② 只认"真的指向那一层目录"，不认泛泛的 ComfyUI 路径 ⇒ 宁窄勿宽（MAINTENANCE §3.6 第 2 条）。
     */
    function noteTemplate(exec) {
      if (String(exec.name) !== 'read') return
      const t = pathOf(exec)
      if (t === '' || !/comfyui_workflow_templates_json[\\/]+templates/i.test(t)) return
      const session = exec.agent !== undefined && exec.agent.id !== undefined ? String(exec.agent.id) : '__global__'
      if (!tplRead.has(session)) {
        tplRead.add(session)
        console.log(`[cost-gate] 模板门：session=${session} 已攒到「读过官方工作流模板」证据（read ${path.basename(t)}）`)
      }
    }

    /**
     * ⑤ 模板门的原因文本（gen28）：把"官方模板就在盘上"怼到眼前 —— 与经验 95 的 fix 同源。
     */
    function buildTplReason(item, exec) {
      const lines = head('🧩 模板门控（cost-gate · 静态插件）—— 本次调用被拦下 1 次，读完原样重发即通过')
      lines.push('你要在工作流文件上动刀，但**本会话没有任何"读过本机官方模板"的证据**：')
      lines.push('')
      lines.push(`【坑】${item.title}`)
      lines.push(`【规则来源】${item.rule}`)
      lines.push(`【实证】${item.verified}`)
      lines.push('')
      lines.push(`【为什么是坑】${item.why}`)
      lines.push('')
      lines.push(`【本次调用】${String(exec.name)} ／ 路径 ${pathOf(exec)}`)
      lines.push('')
      lines.push('【照这个写就不用重发】')
      lines.push(item.fix)
      lines.push('')
      lines.push(`【确实要这么干】原样重发即通过（同会话同规则 ${Math.round(pitQuietMs / 60000)} 分钟内只拦一次）。`)
      return lines.join('\n')
    }

    /** dispatch 门的现场读数（③ 活跃子代理数、④ 可用内存）。 */
    async function liveReadout(exec) {
      const out = { running: undefined, freeGb: undefined, totalGb: undefined }
      try {
        const free = os.freemem() / (1024 * 1024 * 1024)
        const total = os.totalmem() / (1024 * 1024 * 1024)
        if (Number.isFinite(free)) out.freeGb = free
        if (Number.isFinite(total)) out.totalGb = total
      } catch { /* ignore */ }
      try {
        const sub = ctx.get('subagents')
        const id = exec.agent !== undefined ? exec.agent.id : undefined
        if (sub !== undefined && id !== undefined) {
          const kids = await withTimeout(sub.listChildren(id, exec.signal), 1500)
          if (Array.isArray(kids)) {
            out.running = kids.filter(k => k !== null && typeof k === 'object' && k.kind === 'child' && k.activity === 'running').length
          }
        }
      } catch { /* fail-open */ }
      return out
    }

    function mark(ok, label, detail) {
      return ok === undefined ? `❔ ${label} —— 读数不可用，请自行确认：${detail}`
        : ok ? `✅ ${label} —— 现场读数：${detail}`
          : `❌ ${label} —— 现场读数：${detail}`
    }
    function head(title) {
      return [title, '', '【这是门控，不是错误，也不是工具被禁用】',
        '· 读完下面这段，把**同一次调用原样重发**即通过（同一个坑只拦一次）。',
        '· 若判据确实不适用 —— 按下面的"更省的做法"改写，而不是重发。', '']
    }

    // ── 门① dispatch：派子代理前的 9 条硬锚点 ──────────────────────────────────
    async function buildDispatchReason(exec, attempt, cfg) {
      const body = await anchorsText()
      const live = await liveReadout(exec)
      const running = live.running
      const freeGb = live.freeGb
      const totalGb = live.totalGb
      const a = exec.arguments
      const prompt = a !== null && typeof a === 'object' && typeof a.prompt === 'string'
        ? a.prompt.replace(/\s+/g, ' ').trim().slice(0, 60) : ''
      const lines = head('🚨 省 token 硬锚点门控（cost-gate · 静态插件）—— 本次调用被拦下 1 次，读完原样重发即通过')
      lines.push(`你在派 ${exec.name} 之前必须先过这 9 条。`)
      lines.push(`（同一会话 ${Math.round(cfg.quietMs / 1000)} 秒内只拦一次，本会话已拦 ${attempt}/${cfg.maxDenies} 次。）`)
      lines.push('')
      lines.push(`【内容源】${skillPath} 的「${SECTION_KEY}」一节（运行时读取，逐字）`)
      lines.push('──────────────────────────────────────────────')
      lines.push(body)
      lines.push('──────────────────────────────────────────────')
      lines.push('【派发前四问 · cost-gate 现场自检】')
      lines.push(' ① 能脚本化吗 —— 需自答（替代优先级：脚本 > 单会话分块 > 少量子代理；能脚本化就别派代理）')
      lines.push(` ② 粒度 ≥20 章（按块/卷）吗 —— 需自答（本次：${exec.name}${prompt === '' ? '' : ` ／ prompt 开头「${prompt}」`}）`)
      lines.push(` ${mark(running === undefined ? undefined : running < 2, '③ running 子代理 <2 吗', running === undefined ? '查不到（不阻塞）' : `${running} 个活跃`)}`)
      const freeDetail = freeGb === undefined ? '查不到（不阻塞）'
        : `${freeGb.toFixed(1)} GB 可用${totalGb === undefined ? '' : ` / ${totalGb.toFixed(1)} GB 总`}`
      lines.push(` ${mark(freeGb === undefined ? undefined : freeGb >= cfg.minFreeGb, `④ 可用内存 ≥${cfg.minFreeGb}GB 吗`, freeDetail)}`)
      if (running !== undefined && running >= 2) lines.push(' ⚠️ ③ 已不满足：**现在不许再派**，先等已有子代理收尾（硬上限：同时活跃 ≤2、单阶段累计 ≤5）。')
      if (freeGb !== undefined && freeGb < cfg.minFreeGb) {
        lines.push(` ⚠️ ④ 已不满足：可用内存 <${cfg.minFreeGb}GB，派发会拖慢/撑崩同进程的 DSH（熔断线 <4GB）。`)
        if (totalGb !== undefined && totalGb - freeGb >= 10) {
          lines.push(' ↳ 本机总内存不小而可用很低 ⇒ **先分清「常驻服务」与「跑飞进程」再决定**：')
          lines.push('   本部署常见的是 ComfyUI（8188）常驻占 10~18GB（正常常驻，不是泄漏）；查一下是谁占的：')
          lines.push('   `Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 5 Name,Id,@{n=\'GB\';e={[math]::Round($_.WorkingSet64/1GB,1)}}`')
          lines.push('   确认是常驻服务 ⇒ 按「本次只派 1 个、不新增并发」对待；是跑飞进程或低于 4GB 熔断线 ⇒ 停派。')
        }
      }
      return lines.join('\n')
    }

    // ── 门② context：整篇读大文件 ───────────────────────────────────────────────
    async function resolveHostPath(p) {
      try {
        const fs = ctx.get('fs')
        if (fs !== undefined) {
          const target = await withTimeout(fs.resolve(p), 1200)
          if (target !== undefined) {
            const hostPath = fs.processPath(target)
            if (typeof hostPath === 'string' && hostPath !== '') return hostPath
          }
        }
      } catch { /* 落到下面的兜底 */ }
      try { return path.isAbsolute(p) ? p : path.resolve(process.cwd(), p) } catch { return p }
    }
    /**
     * 拿文件字节数（context 门判"是不是大文件"）。三条路依次试，全失败返回 undefined ⇒ fail-open。
     * ① 部署自己的 fs 服务 —— 契约 **2026-09-13 用动态探针实测**：`fs.stat(target)` 返回 `{ version, type, size }`；
     *    `fs.resolve()` → `fs.processPath()` 能把绝对路径（`\` 与 `/` 两种写法都行）还原成宿主路径。
     * ② node fs：把 FsTarget 转成宿主路径再 stat（服务不可用时的兜底）。
     * ⚠️ **已知盲区（实测）**：**相对路径**由 `fs.resolve()` 按**进程 cwd**（本机实测是 `D:\dsh\script-to-video-ui`）解析，
     *    不是会话工作区 ⇒ 相对读大文件时这里会 stat 不到 ⇒ fail-open 漏掉这道门（**不误报**）。
     *    所以炸弹**名单**（`workbench.html`、`*-full-*.md`）才是相对路径下的主力判据 —— 它不需要 stat。
     */
    async function fileSize(p) {
      try {
        const fs = ctx.get('fs')
        if (fs !== undefined && typeof fs.stat === 'function') {
          const target = await withTimeout(fs.resolve(p), 1200)
          if (target !== undefined) {
            const info = await withTimeout(fs.stat(target), 1000)
            if (info !== undefined && typeof info.size === 'number') return info.size
          }
        }
      } catch { /* 落到下一条 */ }
      try {
        const host = await resolveHostPath(p)
        const st = await withTimeout(stat(host), 1000)
        if (st !== undefined && typeof st.size === 'number') return st.size
      } catch { /* 落到最后：返回 undefined */ }
      return undefined
    }
    async function buildContextReason(exec, size, base) {
      const lines = head('🧯 上下文炸弹门控（cost-gate · 静态插件）—— 本次整篇读被拦下 1 次，读完原样重发即通过')
      lines.push('你正在**整篇**读一个大文件，它一次就吃掉本步工作集的一大块：')
      lines.push(`· 目标：${pathOf(exec)}`)
      if (size !== undefined) lines.push(`· 大小：${bytesLabel(size)}（≈ ${Math.round(size / 3 / 1000)}k token 粗估，中文按 1 字≈1 token / UTF-8 3 字节算）`)
      lines.push(`· 判据：**没有 limit/offset 的整篇读** 且（超过规则阈值 或 命中归档/生成物名单${base === undefined ? '' : `「${base}」`}）`)
      lines.push('')
      lines.push('【为什么拦】省 token 硬锚点 1「原文不进上下文」+ 6「长任务只回摘要」+ 8「健康线 ≤80k/步」：')
      lines.push('大文件整篇读进上下文，是最典型的"只要一句话、付了全部的账"。')
      lines.push('')
      lines.push('【更省的三条路（选一条就不用重发）】')
      lines.push(' ① 只读要的那段：read(file_path, offset=…, limit=…)')
      lines.push(' ② 先搜后读：grep 定位行号，再按行切片读')
      lines.push(' ③ 机器摘要落盘：写个小脚本抽取字段 → 主会话只留「路径 + 一句话结果」')
      lines.push('')
      lines.push(`【确实需要整篇读】把同一次调用**原样重发**即通过（同会话同目标 ${Math.round(ctxQuietMs / 60000)} 分钟内只拦一次）。`)
      return lines.join('\n')
    }

    // ── 门③ pitfall：命中已实证的已知坑 ────────────────────────────────────────
    function matchPitfall(rule, exec) {
      if (rule.tools.size > 0 && !rule.tools.has(String(exec.name))) return false
      const text = textOf(exec)
      const p = pathOf(exec)
      if (rule.pathMatch !== undefined && !rule.pathMatch.test(p)) return false
      if (rule.textMatch !== undefined && !rule.textMatch.test(text)) return false
      if (rule.match !== undefined && !rule.match.test(text)) return false
      if (rule.allMatch !== undefined && !rule.allMatch.every(re => re.test(text))) return false
      if (rule.notMatch !== undefined && rule.notMatch.test(text)) return false
      return true
    }
    function buildPitfallReason(rule, exec) {
      const lines = head('⛔ 已知坑门控（cost-gate · 静态插件）—— 本次调用被拦下 1 次，读完原样重发即通过')
      lines.push('你正要踩一个**已经踩过、已经写进技能/经验仓库**的坑：')
      lines.push('')
      lines.push(`【坑】${rule.title}`)
      if (rule.rule !== '') lines.push(`【规则来源】${rule.rule}${rule.source === '' ? '' : ` ｜ ${rule.source}`}`)
      if (rule.verified !== '') lines.push(`【实证】${rule.verified}`)
      lines.push('')
      lines.push(`【为什么是坑】${rule.why}`)
      lines.push('')
      lines.push(`【照这个写就不用重发】${rule.fix}`)
      lines.push('')
      lines.push(`【确实要这么干】原样重发即通过（同会话同规则 ${Math.round(pitQuietMs / 60000)} 分钟内只拦一次）。`)
      return lines.join('\n')
    }

    // ── 门④ branch：读册前置（技能/经验侧的"动作触发"落地）────────────────────
    /** 从任意工具调用里攒"本会话读过哪一册"的证据：read 那一册，或跑了 _skill-for/_exp-for <册>。 */
    function noteEvidence(exec) {
      const b = rules.branches
      if (b === undefined || b.maps.length === 0) return
      const session = exec.agent !== undefined && exec.agent.id !== undefined ? String(exec.agent.id) : '__global__'
      const name = String(exec.name)
      if (name === 'read') {
        const p = pathOf(exec).toLowerCase().replace(/\\/g, '/')
        if (p === '') return
        for (const m of b.maps) {
          if (p.endsWith(m.manualBase) || p.includes('/' + m.manual.toLowerCase())) {
            branchRead.set(`${session}|${m.where}|${m.key}`, Date.now())
          }
        }
        return
      }
      if (name === 'pwsh') {
        const cmd = textOf(exec)
        if (cmd === '') return
        const viaSkill = cmd.includes('_skill-for.mjs')
        const viaExp = cmd.includes('_exp-for.mjs')
        if (!viaSkill && !viaExp) return
        for (const m of b.maps) {
          if ((m.where === 'exp' ? viaExp : viaSkill) && cmd.includes(m.key)) {
            branchRead.set(`${session}|${m.where}|${m.key}`, Date.now())
          }
        }
      }
    }
    function buildBranchReason(hits, exec) {
      const warn = rules.branches.mode === 'warn'
      const lines = head(`📚 技能/经验分册前置门控（cost-gate · 静态插件）—— 本次调用被${warn ? '记下（当前 warn 模式：只提醒不拦）' : '拦下 1 次'}，读完原样重发即通过`)
      lines.push('你要动的东西有**专门的一册在管**，而**本会话还没读过它**（读册记录从本插件挂载那一刻起算）：')
      lines.push('')
      lines.push(`· 动作：${String(exec.name)} ／ ${pathOf(exec)}`)
      lines.push('· 该读（**只读列出来的这些**，不是 19 册全读 —— 这正是「不必要读的别多读」）：')
      for (const m of hits) {
        lines.push(`  ▸ [${m.where}] ${m.manualPath}`)
        lines.push(`      为什么是它：${m.why}`)
        lines.push(`      怎么读：${m.readHint}`)
      }
      lines.push('')
      lines.push(`【读完原样重发即通过】同会话同分支 ${Math.round(rules.branches.quietMs / 60000)} 分钟只提醒一次。`)
      return lines.join('\n')
    }

    function prune() {
      if (lastGateAt.size <= 400) return
      const cut = Date.now() - 3600000
      for (const [k, t] of lastGateAt) if (t < cut) lastGateAt.delete(k)
    }
    function inWindow(key, ms) {
      const last = lastGateAt.get(key)
      return last !== undefined && Date.now() - last < ms
    }

    // ── 主流水线 ────────────────────────────────────────────────────────────────
    ctx.on('tools/pre-execute', async (exec, next) => {
      if (disabled || !featureEnabled('costGate')) return next()
      if (exec === null || typeof exec !== 'object') return next()
      const name = String(exec.name)

      // 规则数据（TTL 缓存，代价是一次 Map 查）：工具集/阈值都在里面 ⇒ 改它不必重启
      const rulesNow = await loadRules(false)
      const dcfg = onDispatch ? dispatchCfg(rulesNow) : undefined
      const wantEvidence = onBranch && (name === 'read' || name === 'pwsh')
      const wantDispatch = onDispatch && dcfg.tools.has(name)
      const wantPitfall = onPitfall && name !== 'read' && name !== 'grep' && name !== 'glob'
      const wantContext = onContext && name === 'read'
      const wantBranch = onBranch && (name === 'write' || name === 'edit')
      // ⑤ 模板门（gen28）：写工作流之前必须先读本机官方模板（同一个病的第三次 ⇒ 焊成门）
      const wantTpl = rulesNow.loaded && rulesNow.tplGuards !== undefined && rulesNow.tplGuards.items.length > 0
        && (name === 'write' || name === 'edit' || name === 'pwsh')
      if (!wantEvidence && !wantDispatch && !wantPitfall && !wantContext && !wantBranch && !wantTpl) return next()

      // 先让下游（沙箱 / hooks / 其它门禁）表态：别人已经拒了就不重复消费我的窗口
      const downstream = await next()
      if (downstream === null || typeof downstream !== 'object' || downstream.kind !== 'allow') return downstream

      const session = exec.agent !== undefined && exec.agent.id !== undefined ? String(exec.agent.id) : '__global__'

      // 攒读册证据（要在判定之前：刚读完那一册的那次 read/pwsh 本身也算数）
      if (wantEvidence && rulesNow.loaded) noteEvidence(exec)
      // 攒"读过官方模板"证据（同上：这一次 read/pwsh 本身就算数）
      if (wantTpl) noteTemplate(exec)

      // 门⑤ 模板（写工作流前的"先查现成方案"）
      if (wantTpl) {
        const g = rulesNow.tplGuards
        const p = pathOf(exec)
        const text = textOf(exec)
        for (const item of g.items) {
          if (String(exec.name) === 'pwsh') {
            // pwsh 侧要求更硬：命令里必须真的指向模板目录 —— 避免一切写脚本的动作被无差别拦
            if (!/comfyui_workflow_templates_json[\\/]+templates/i.test(text)) continue
          }
          if (item.pathRe !== undefined && !item.pathRe.test(p)) continue
          if (item.anchorRe !== undefined && !item.anchorRe.test(text)) continue
          const hasEvidence = tplRead.has(session)
            || text.includes(g.sourceFieldMark)
            || text.includes(g.customFieldMark)
          if (hasEvidence) continue
          const key = `${session}|tpl|${item.id}`
          if (inWindow(key, pitQuietMs)) continue
          lastGateAt.set(key, Date.now())
          prune()
          const reason = buildTplReason(item, exec)
          console.log(`[cost-gate] GATE tpl rule=${item.id} tool=${name} session=${session} path=${p}`)
          return { kind: 'deny', reason }
        }
      }

      // 门① dispatch
      if (wantDispatch) {
        const key = `${session}|dispatch`
        const count = denyCount.get(key) ?? 0
        if (!inWindow(key, dcfg.quietMs) && count < dcfg.maxDenies) {
          lastGateAt.set(key, Date.now())
          denyCount.set(key, count + 1)
          prune()
          const reason = await buildDispatchReason(exec, count + 1, dcfg)
          const line = `[cost-gate] GATE dispatch tool=${name} mode=${mode} session=${session} attempt=${count + 1}/${dcfg.maxDenies}`
          if (mode === 'warn') { console.log(line + ' (warn: 只记录，不拦)'); console.log(reason); return downstream }
          console.log(line)
          return mode === 'ask' ? { kind: 'ask', reason } : { kind: 'deny', reason }
        }
      }

      // 门② context（read 整篇读大文件）
      if (wantContext) {
        const a = exec.arguments
        const given = pathOf(exec)
        const whole = a !== null && typeof a === 'object' && a.limit === undefined && a.offset === undefined
        if (given !== '' && whole) {
          const bomb = rulesNow.loaded ? rulesNow.bomb : undefined
          if (bomb !== undefined) {
            const base = path.basename(given)
            // ① 生成物/归档名单：不需要 stat，永远算炸弹
            let hitBase
            for (const re of bomb.patterns) if (re.test(base)) { hitBase = base; break }
            // ② 重型账本名单：要 stat；测不到大小就算命中（宁严一次，也不放过几万 token）
            let hitHeavy
            if (hitBase === undefined && bomb.heavy !== undefined) {
              for (const re of bomb.heavy.patterns) if (re.test(base)) { hitHeavy = base; break }
            }
            let size
            if (hitBase === undefined && (bomb.minBytes > 0 || hitHeavy !== undefined)) size = await fileSize(given)
            const tooBig = size !== undefined && size > bomb.minBytes
            const heavyHit = hitHeavy !== undefined && (size === undefined || size >= bomb.heavy.minBytes)
            if (hitBase !== undefined || tooBig || heavyHit) {
              const key = `${session}|context|${given}`
              if (!inWindow(key, ctxQuietMs)) {
                lastGateAt.set(key, Date.now())
                prune()
                const label = hitBase !== undefined ? hitBase : heavyHit ? `${hitHeavy}（重型账本名）` : undefined
                const reason = await buildContextReason(exec, size, label)
                console.log(`[cost-gate] GATE context path=${given} size=${size === undefined ? 'n/a' : size} session=${session}`)
                return { kind: 'deny', reason }
              }
            }
          }
        }
      }

      // 门③ pitfall（已知坑）
      if (wantPitfall) {
        const r = rulesNow
        if (r.loaded && r.pitfalls.length > 0) {
          for (const rule of r.pitfalls) {
            if (!matchPitfall(rule, exec)) continue
            const key = `${session}|pitfall|${rule.id}`
            if (inWindow(key, pitQuietMs)) continue
            lastGateAt.set(key, Date.now())
            prune()
            const reason = buildPitfallReason(rule, exec)
            if (rule.warnOnly === true) {
              console.log(`[cost-gate] GATE pitfall(warnOnly·只记不拦) rule=${rule.id} tool=${name} session=${session}`)
              console.log(reason)
              continue
            }
            console.log(`[cost-gate] GATE pitfall rule=${rule.id} tool=${name} session=${session}`)
            return { kind: 'deny', reason }
          }
        }
      }

      // 门④ branch（读册前置；覆盖两个技能 + 整个经验仓库）
      if (wantBranch) {
        const r = rulesNow
        const b = r.loaded ? r.branches : undefined
        if (b !== undefined && b.maps.length > 0) {
          const p = pathOf(exec)
          if (p !== '') {
            const norm = p.replace(/\\/g, '/')
            const hits = []
            for (const m of b.maps) {
              if (m.tools.size > 0 && !m.tools.has(name)) continue
              if (!m.pathRe.test(norm) && !m.pathRe.test(p)) continue
              if (branchRead.has(`${session}|${m.where}|${m.key}`)) continue
              if (inWindow(`${session}|branch|${m.where}|${m.key}`, b.quietMs)) continue
              hits.push(m)
            }
            if (hits.length > 0) {
              for (const m of hits) lastGateAt.set(`${session}|branch|${m.where}|${m.key}`, Date.now())
              prune()
              const reason = buildBranchReason(hits, exec)
              const tag = hits.map(m => `${m.where}:${m.key}`).join(',')
              if (b.mode === 'warn') {
                console.log(`[cost-gate] GATE branch(warn) ${tag} tool=${name} session=${session} path=${p}`)
                console.log(reason)
                return downstream
              }
              console.log(`[cost-gate] GATE branch ${tag} tool=${name} session=${session} path=${p}`)
              return { kind: 'deny', reason }
            }
          }
        }
      }

      return downstream
    })

    // 启动时：① 试读一次规则，把"到底加载了几条"打进日志 ② 落一份**挂载自报**
    // （⚠️ 本项目教训：「建了门禁」≠「门禁在跑」。这份自报让"到底哪一版上线了"可被机器证明 ——
    //   重启后 `Get-Content <本目录>\last-mount.json` 一眼就能看出是哪一版、规则读到几条。）
    loadRules(true).then(async r => {
      const n = r.loaded ? r.pitfalls.length : 0
      const bomb = r.loaded && r.bomb !== undefined ? `${r.bomb.minBytes}B` : '关'
      const br = r.loaded && r.branches !== undefined ? `${r.branches.mode}(${r.branches.maps.length}条)` : '关'
      const tg = r.loaded && r.tplGuards !== undefined ? `${r.tplGuards.items.length}条` : '关'
      const dNow = dispatchCfg(r)
      console.log(`[cost-gate] mounted v4+门⑤tpl ${disabled ? '(DISABLED)' : ''} gates=[${[...gates].join(',')}] mode=${mode} dispatchTools=[${[...dNow.tools].join(',')}] quiet=${dNow.quietMs}ms maxDenies=${dNow.maxDenies} ／ context炸弹阈值=${bomb} ／ pitfalls=${n}条 ／ branch=${br} ／ tpl=${tg} ／ rules=${rulesPath}`)
      try {
        const report = {
          // ⚠️ 故意保持 4：Gen27/Gen28 的 `_chk-costgate-mount.mjs` 把 `version === 4` 写成断言，
          //    改 5 会让**别的项目**的验收脚本变红（那是别人的绿）。第五道门改由 `tplGuards` 字段自报证明在跑。
          version: 4,
          at: new Date().toISOString(),
          pid: process.pid,
          disabled,
          gates: [...gates],
          dispatchMode: mode,
          dispatchTools: [...dNow.tools],
          dispatchQuietMs: dNow.quietMs,
          dispatchMaxDenies: dNow.maxDenies,
          dispatchMinFreeGb: dNow.minFreeGb,
          rulesFile: rulesPath,
          rulesLoaded: r.loaded === true,
          contextBomb: r.bomb === undefined ? null : { minBytes: r.bomb.minBytes, namePatterns: r.bomb.patterns.length },
          pitfalls: r.loaded ? r.pitfalls.map(p => p.id) : [],
          branch: r.branches === undefined ? null : { mode: r.branches.mode, maps: r.branches.maps.map(m => `${m.where}:${m.key}`), droppedMissingManual: r.branches.dropped },
          tplGuards: r.tplGuards === undefined ? null : { items: r.tplGuards.items.map(i => i.id), dirMark: r.tplGuards.dirMark, note: '⑤ 模板门（gen28）：写工作流前必须先读本机官方模板，证据三选一（读过 templates/ ／ _sourceTemplate ／ _customWorkflow）' },
          note: '由 @dsh-local/cost-gate 在 apply() 时写入：证明本进程里这一版真的挂上了、规则真的读到了。若版本号不是你期望的 ⇒ DSH 还没重启（改代码后必须重启才生效）。⚠️ 验收时必须同时看 pid 是否还活着 —— 单测进程写的自报会留在同一个文件里。',
        }
        await writeFile(mountReportPath, JSON.stringify(report, null, 2) + '\n', 'utf8')
      } catch { /* 自报失败不影响门控 */ }
    })
  },
}

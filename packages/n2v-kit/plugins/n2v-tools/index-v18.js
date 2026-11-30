// @dsh-local/n2v-tools —— 把 n2v/s2v 工具链暴露成 DSH 工具
// v18（2026-11-30）：路径可移植（N2V_KIT 等 env 覆盖，静态 file:///D:/dsh 导入改动态）
// v17（2026-11-29）：**上下文压力改读精确投影** —— n2v_ctx 不再把"读不到"显示成 0%，
//   /n2v/generations 的 pct 不再恒 null；取不到就报未知并给排查步骤（工作台侧同步修了看门狗）。
// 目的：agent 不靠记忆猜 bash，直接调用：
//   n2v_service   服务状态/起停/打开
//   n2v_watchdog  看门狗状态/启动/确保
//   n2v_sync      同步体检/执行（dry-run 默认）
//   n2v_features  统一开关读取/设置
//   n2v_send      跨代会话投递（旧代在干活 → 报告发给新一代）
//   n2v_handoff   换代/交接（项目模式 + **通用会话模式：任意会话可用**；preview 零副作用 / run 真拉起下一代）
//   n2v_ctx       上下文压力与运行态（换代判据）
//   n2v_comfy     ComfyUI 状态/队列/打断/重启（卡死自救）
//   n2v_check     项目门禁全套（交付前跑；附带宫殿/偏好双份漂移核验）
//   n2v_palace    技能宫殿：status/check/rebuild/routes/play/search
//   n2v_prefs     偏好真源：status/list/add/inject/due（add 一次写全三处）
//   n2v_video    读视频：下载→转写→抓帧（B站 1080p/字幕/whisper；帧带时间码+网格）
//   n2v_expert   Agency 专家桥（list/show/doctor）：本会话没有 summon_expert 时读同一份人格文本（shared/agency.mjs）
//   GET /n2v/handoff/state   交接状态（代数/绑定/阈值/PUA·专家开关）——给「上下文面板」里的交接块用（同源，无 CORS）
//   POST /n2v/session        会话 RPC 白名单代理（list/create/rename/prompt/projections）——工作台不再依赖启动 token
//   GET /n2v/generations     跨代上下文视图（同项目各代的占用/档位/是否在跑）——上下文面板用来判断"该不该交接"

/* --- 可移植根（2026-11-30）：本机绝对路径一律可被环境变量覆盖 ---
 * N2V_KIT / N2V_PROJECTS / N2V_OUTPUT / N2V_UI；未设置时回退本机默认（行为与旧版一致）。
 * install.ps1 写这四个用户级变量 ⇒ clone 到任意路径都能跑。 */
function n2vRoot(kind) {
  const d = { kit: 'D:/dsh/n2v-kit', projects: 'D:/dsh/n2v-projects', output: 'D:/dsh/output', ui: 'D:/dsh/script-to-video-ui' }
  const v = process.env['N2V_' + String(kind).toUpperCase()]
  return (v && String(v).trim()) || d[kind]
}
function n2vUrl(kind, rest) { return 'file://' + (n2vRoot(kind) + rest).replace(/\\/g, '/') }

import { defineTool } from '@deepseek-ai/dsh-tools'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
const { readFeatures, writeFeatures, DEFAULTS: FEATURE_DEFAULTS } = await import(n2vUrl('kit', '/shared/features.mjs'))
/* 交接指令的附加块（PUA 接力 / 专家加载）与工作台共用同一份实现 —— 别在这里再写一套（AGENT-CONVENTIONS §4.7） */
const { buildHandoffExtras, buildPuaBlock } = await import(n2vUrl('kit', '/shared/handoff.mjs'))
const { describeEnvironment } = await import(n2vUrl('kit', '/shared/agency.mjs'))

const execFileP = promisify(execFile)
const KIT = n2vRoot('kit')
const NODE = process.execPath
const SERVICES = ['workbench', 'workshop', 'comfy', 'monitor', 'watchdog', 'comfywatch', 'manager']
const WATCHDOGS = ['monitor', 'watchdog', 'comfywatch']
const WORKBENCH = process.env.N2V_WORKBENCH_URL || 'http://127.0.0.1:8898'
const BINDS = n2vRoot('projects') + '/.project-sessions.json'
const trunc = (s, n = 8000) => String(s || '').slice(0, n)

async function run(args, timeout = 120000) {
  try {
    const r = await execFileP(NODE, [path.join(KIT, 'kit.mjs'), ...args], { windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 })
    return { code: 0, out: String(r.stdout || '') + String(r.stderr || '') }
  } catch (e) {
    return { code: typeof e.code === 'number' ? e.code : 1, out: String(e.stdout || '') + String(e.stderr || '') + (e.killed ? '\n[timeout]' : '') }
  }
}

async function runScript(script, args, timeout = 120000) {
  try {
    const r = await execFileP(NODE, [path.join(KIT, script), ...args], { windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024 })
    return { code: 0, out: String(r.stdout || '') + String(r.stderr || '') }
  } catch (e) {
    return { code: typeof e.code === 'number' ? e.code : 1, out: String(e.stdout || '') + String(e.stderr || '') + (e.killed ? '\n[timeout]' : '') }
  }
}

function parseStatus(out) {
  try {
    const m = String(out || '').match(/\[[\s\S]*\]/)
    return m ? JSON.parse(m[0]) : []
  } catch { return [] }
}

/* ── 8890 管理器自动拉起（2026-10-25）──────────────────────────
 * 症状：打开侧栏「工具管理器」，面板只甩一句「管理器未启动：…（先运行 node kit.mjs start manager）」。
 * 根因：8890 的管理器是独立进程，插件只负责展示，从来没人负责把它叫起来。
 * 做法：面板探测失败 → 同源 POST /n2v/manager/ensure → 宿主转调 kit.mjs start manager
 *      （kit.mjs 走 WMI 启动 ⇒ 进程脱离 DSH job object，DSH 退出后管理器仍在），
 *      等端口就绪再回包；并发请求共用同一个 job，避免面板轮询把管理器拉成一堆。
 */
function portOpen(port, timeout = 900) {
  return new Promise((resolve) => {
    const s = net.connect({ host: '127.0.0.1', port })
    let done = false
    const fin = (v) => { if (done) return; done = true; try { s.destroy() } catch { /* ignore */ } resolve(v) }
    s.setTimeout(timeout)
    s.once('connect', () => fin(true))
    s.once('timeout', () => fin(false))
    s.once('error', () => fin(false))
  })
}

let managerEnsureJob = null
function ensureManagerUp() {
  if (managerEnsureJob) return managerEnsureJob
  managerEnsureJob = (async () => {
    if (await portOpen(8890)) return { ok: true, up: true, started: false, out: '管理器已在运行（8890）' }
    const r = await run(['start', 'manager'], 120000)
    let up = false
    const deadline = Date.now() + 30000
    while (Date.now() < deadline) {
      if (await portOpen(8890)) { up = true; break }
      await new Promise((res) => setTimeout(res, 500))
    }
    return { ok: up, up, started: true, out: trunc(r.out, 3000) || (up ? '管理器已启动（8890）' : '启动后 30s 内仍不可达，看 D:/dsh/n2v-kit/.run/manager.log') }
  })().finally(() => { managerEnsureJob = null })
  return managerEnsureJob
}

async function statusRows() {
  const r = await run(['status', '--json'], 30000)
  return { code: r.code, services: parseStatus(r.out), raw: r.out }
}

function svcLine(s) {
  return `${s.name}: ${s.verdict}${s.port ? ' port=' + s.port : ''}${s.pid ? ' pid=' + s.pid : ''}`
}

/* ================= n2v_send：跨代会话投递 =================
 * 通道（不是看门狗）：工作台 POST /api/send → DSH RPC session/prompt(mode:'queue')。
 * 落点两种：
 *   project  ⇒ 按 .project-sessions.json 的绑定解析到该项目**当前代**（换代自动跟随）；
 *   session  ⇒ 点名某一代会话（旧代只是改名为 ·存档，仍可被投递 ⇒ 会造出"双主人"）。
 * 为什么默认用 project：旧代（genN·存档）在跑长任务时，报告必须进新一代；
 *   用 project 不依赖调用方记住当前是第几代（绑定表是真相）。
 */
function readBinds() {
  try { return JSON.parse(fs.readFileSync(BINDS, 'utf-8')) } catch { return {} }
}

// 自动交接配置（工作台 ROOT/.auto-handoff.json）：跨代视图要用**同一份**软/硬阈值
const AUTO_CFG = n2vRoot('projects') + '/.auto-handoff.json'
function readAutoCfgFile() {
  const def = { softAt: 500000, hardAt: 750000, pua: 'auto', experts: 'auto', autoSwitch: true }
  try { const j = JSON.parse(fs.readFileSync(AUTO_CFG, 'utf-8')) || {}; return { ...def, ...j } } catch { return def }
}

async function wbFetch(pathname, init, timeoutMs = 30000) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(WORKBENCH + pathname, { ...init, signal: ctrl.signal })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* 非 JSON */ }
    return { status: res.status, json, text }
  } catch (e) {
    return { status: 0, json: null, text: '', error: e && e.name === 'AbortError' ? 'timeout' : String((e && e.message) || e) }
  } finally {
    clearTimeout(timer)
  }
}

const DOWN_HINT = '工作台 8898 不可达（DOWN/HUNG）⇒ 先 n2v_service action=ensure name=workbench，再看 n2v_service action=status'
const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').trim()
const PROJECTS_ROOT = process.env.N2V_PROJECTS_ROOT || n2vRoot('projects')
const COMFY = process.env.N2V_COMFY_URL || 'http://127.0.0.1:8188'
const MANAGER = process.env.N2V_MANAGER_URL || 'http://127.0.0.1:8890'
const PREFS_INJECT = process.env.N2V_INJECT_FILE || n2vRoot('output') + '/experience/prefs-inject.md'
const PREFS_USER = process.env.N2V_PREFS_ROOT || n2vRoot('output') + '/experience/prefs/user'

async function callJson(url, init, timeoutMs = 30000) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* 非 JSON */ }
    return { status: res.status, json, text }
  } catch (e) {
    return { status: 0, json: null, text: '', error: e && e.name === 'AbortError' ? 'timeout' : String((e && e.message) || e) }
  } finally {
    clearTimeout(timer)
  }
}

function projectDir(name) {
  const s = String(name || '').trim()
  if (!s) return null
  return path.isAbsolute(s) ? s : path.join(PROJECTS_ROOT, s)
}

// 偏好注入是否新鲜：prefs-inject.md 必须不旧于任意一条 prefs/user/*.md（只改真源不重建注入 = 漂移）
function prefsInjectionFresh() {
  try {
    const inj = fs.statSync(PREFS_INJECT).mtimeMs
    let newest = 0
    for (const f of fs.readdirSync(PREFS_USER)) {
      if (!f.endsWith('.md')) continue
      const t = fs.statSync(path.join(PREFS_USER, f)).mtimeMs
      if (t > newest) newest = t
    }
    return { inj, newest, fresh: newest <= inj }
  } catch { return null }
}

// 交接代号：`书名·gen7` → { base:'书名', gen:7 }；无代号 → { base:原标题, gen:1 }
function splitGen(title) {
  const m = String(title || '').match(/^(.*?)·gen(\d+)(?:·存档)?$/)
  if (m) return { base: m[1], gen: Number(m[2]) }
  return { base: String(title || '').replace(/·存档$/, ''), gen: 1 }
}

// 启用专家的显示名（交接指令用）；读不出就 []，块里会如实写"名单读不出"，不编造
function enabledExpertNames() {
  try { const env = describeEnvironment(); return ((env.enabled && env.enabled.items) || []).map((x) => x.name) } catch { return [] }
}


// 通用交接：目录里有哪些"接手方该先读"的文件
const HANDOFF_DOC_NAMES = ['00-HANDOFF.md', '00-DECISIONS.md', 'HANDOFF.md', '交接单.md', 'README.md', 'AGENTS.md', 'CLAUDE.md', 'PROGRESS.md']
function detectHandoffDocs(cwd) {
  if (!cwd) return []
  const out = []
  for (const n of HANDOFF_DOC_NAMES) {
    try { if (fs.existsSync(path.join(cwd, n))) out.push(n) } catch { /* ignore */ }
  }
  return out
}

export default {
  inject: ['tools', 'sessionController', 'sessions', 'sessionTitle', 'commands'],
  apply(ctx) {
    /* ================= 上下文压力：**只看精确投影**（v17 / 2026-11-29） =================
     * 用户报障：「n2v 自动换代上下文监测有问题」。实测根因（双份错）：
     *   ① 工作台看门狗把 `tokenUsage` 四项求和当上下文占用 → 把 **cacheRead 累计量**（实测 2.8M）
     *      当压力 ⇒ 任何跑过几轮的会话都判 hard ⇒ 提醒 + 25 分钟空闲后**自动换代**（真实只有 13.6%）；
     *   ② 本插件的 n2v_ctx / generations 读 `session/list` 的 `projections.values.contextPressure`，
     *      而 list 现在只回**轻量投影**（contextPressure / contextBreakdown / sessionStats 全 null）
     *      ⇒ tokens 取不到 → n2v_ctx 显示「0%·压力正常」、generations 的 pct 全 null。
     * 正解：需要压力就调 `sessionController.projections({sessionId})`（全量投影，形状 `{ values: {...} }`）。
     * 纪律：**取不到就报"未知"，绝不补 0** —— 补 0 等于把监测调成静默瞎掉。 */
    async function projValues(sessionId) {
      if (!sessionId || !ctx.sessionController || typeof ctx.sessionController.projections !== 'function') return null
      try {
        const r = await ctx.sessionController.projections({ sessionId }, new AbortController().signal)
        if (!r || typeof r !== 'object') return null
        if (r.values && typeof r.values === 'object') return r.values
        if (r.projections && typeof r.projections === 'object') return r.projections
        return r
      } catch (e) { return null }
    }
    function pressureFrom(vals) {
      const cp = (vals && vals.contextPressure) || {}
      if (typeof cp.pressureTokens === 'number' && cp.pressureTokens > 0) {
        return { tokens: cp.pressureTokens, window: (typeof cp.contextWindow === 'number' && cp.contextWindow > 0) ? cp.contextWindow : 1000000, src: 'contextPressure' }
      }
      const cb = (vals && vals.contextBreakdown) || {}
      const s = (cb.systemTokens || 0) + (cb.messageTokens || 0) + (cb.toolsTokens || 0)
      if (s > 0) return { tokens: s, window: 1000000, src: 'contextBreakdown' }
      return { tokens: null, window: 1000000, src: 'unknown' }
    }
    /* list 快照 → 精确投影：先白拿（便宜），拿不到再查（准） */
    async function pressureOfSession(sessionId, snap) {
      const quick = pressureFrom(snap && snap.projections && snap.projections.values)
      if (quick.tokens != null) return quick
      return pressureFrom(await projValues(sessionId))
    }

    /* ---- 目标接力 helper：必须放在 apply(ctx) 里，否则闭包拿不到 ctx（曾经放在模块层 ⇒ ctx is not defined → 永远"没有目标"） ---- */
    /* ================= PUA 交接（2026-10-21 纠偏） =================
 * 用户原话：「感觉pua交接时没继承啊,联动做起来了吗」。
 * 事实：第一版靠交接单里的 "PUA: on · mode=…" 标记——而没有任何项目写过这行 ⇒ **从未注入过**。
 * 正确来源：PUA 插件把状态存在会话自己的命令日志里，且对外提供 puaConfiguration 服务
 * （store.configuration(session) 读、store.configure(session, patch) 写）。
 * ⇒ 交接时①直接读调用方真实状态（不依赖交接单），②把状态行写进接手指令，
 *   ③在新代里用同一套 configure 事件把 PUA 真正打开（否则只有一句"按 PUA 干活"的嘱咐，systemPrompt 里没有 PUA 原文）。
 */
function puaSvc() {
  try { return (typeof ctx.get === 'function' ? ctx.get('puaConfiguration') : undefined) || null } catch { return null }
}
function puaStateOfSession(sess) {
  const svc = puaSvc()
  if (!svc || !svc.store || !sess) return null
  try { const c = svc.store.configuration(sess); return (c && c.enabled) ? c : null } catch { return null }
}
function puaStateLine(c, armed) {
  if (!c) return ''
  // armed=true 只在"已确认写进新代"时用：指令里会告诉新代不要再读一遍原文（systemPrompt 里已经是了）
  // 项目模式（工作台建会话+投递是一体的）只能先在指令里写状态，事后才 configure ⇒ armed=false，措辞不含"已武装"
  return 'on · mode=' + (c.mode || 'pua') + ' · flavor=' + (c.flavor || 'alibaba') + ' · 来源=宿主 PUA 状态' + (armed ? '（已武装新代，systemPrompt 里就是原文）' : '（待写回新代；systemPrompt 里暂未注入）')
}
// 在目标会话里写入一条合法的 pua 配置命令（与 /pua config 完全同一套事件），返回结果说明
function armPua(sess, c) {
  const svc = puaSvc()
  if (!svc || !svc.store) return { ok: false, why: '本部署没有 puaConfiguration 服务（PUA 插件未加载）' }
  if (!sess) return { ok: false, why: '拿不到新会话对象（会话不是活的）' }
  if (!c) return { ok: false, why: '旧代没有开启 PUA' }
  try {
    const patch = { enabled: true }
    if (c.mode) patch.mode = c.mode
    if (c.flavor && c.flavor !== 'auto') patch.flavor = c.flavor
    svc.store.configure(sess, patch)
    return { ok: true, patch }
  } catch (e) { return { ok: false, why: String((e && e.message) || e) } }
}

    /* ================= 目标（goal）接力（2026-10-21） =================
 * 用户原话：「交接后也不知道关目标」。
 * goal 是**自动续跑**的授权（armed 时一轮轮自己跑）；换代只改会话名，旧代照样继续跑 ⇒ 双主人 + 烧 token。
 * 这里做三件事：①把旧代目标原样写进接手指令；②交接成功后**自动暂停旧代活动目标**；③给 n2v_goal 手动开关。
 */
function goalsSvc() {
  try { return (typeof ctx.get === 'function' ? ctx.get('goals') : undefined) || null } catch { return null }
}
function goalOfAgent(agent) {
  try { const g = goalsSvc(); return g && agent ? (g.get(agent) || null) : null } catch { return null }
}
function goalLine(g) {
  if (!g) return ''
  return '【目标接力】上一代有 goal：' + String(g.objective || '').slice(0, 200)
    + '（phase=' + g.phase + ' · rev=' + g.revision + ' · rounds ' + (g.roundsStarted || 0) + '/' + (g.maxGoalRounds || '∞') + ' · ' + g.activation + '）\n'
    + '· 一个目标只能有一个主人：要接着推进就在**新代**续建/续跑同一目标（update_goal）；\n'
    + '· 不想继续就 complete/clear 掉，别放着让它自动续跑（旧代会一轮轮烧 token）。'
}
async function pauseAgentGoal(agent) {
  try {
    const g = goalsSvc()
    if (!g) return { ok: false, why: '本部署没有 goals 服务' }
    if (!agent) return { ok: false, why: '拿不到所属 agent' }
    const cur = g.get(agent)
    if (!cur) return { ok: true, skipped: '没有目标' }
    if (cur.phase !== 'active') return { ok: true, skipped: 'phase=' + cur.phase + '（不续跑）' }
    const v = g.pause(agent, { id: cur.id, revision: cur.revision })
    return { ok: true, view: v }
  } catch (e) { return { ok: false, why: String((e && e.message) || e) } }
}
async function agentOfSession(sessionId) {
  try {
    const r = await ctx.sessionController.resolveAgent(sessionId)
    return (r && r.agent) || null
  } catch (e) { return null }
}
// 交接成功后暂停调用方（旧代）的活动目标；返回一句可拼进 out 的话
async function pauseCallerGoalAfterHandoff(exec) {
  const cfg = readAutoCfgFile()
  if (cfg.goalPause === false) return ''
  const agent = exec && exec.agent
  const g = goalOfAgent(agent)
  if (!g) return ''
  if (g.phase !== 'active') return '\n目标接力：旧代目标 phase=' + g.phase + '（本来就不续跑）'
  const p = await pauseAgentGoal(agent)
  return p.ok
    ? '\n目标接力：旧代活动目标已**暂停**（rev ' + (p.view && p.view.revision) + '）—— 新代要接着推进就用 update_goal 续建；不想推进就 complete/clear。'
    : '\n目标接力：旧代目标**暂停失败**（' + (p.why || '') + '）⇒ 先手动 update_goal pause，或让用户在目标面板关掉，别让两代同时跑。'
}

    const disposers = []
    const tools = ctx.tools
    const reg = (def) => { const d = tools.register(defineTool(def)); if (d) disposers.push(d) }

    reg({
      name: 'n2v_service',
      description: 'n2v/s2v 本地服务管理：查状态、启动/停止/重启、打开工作台/工坊/管理器/ComfyUI。替代手拼 `node kit.mjs status|start|stop|open`。注意 stop manager 会被拒绝，start all 不包含 ComfyUI。',
      parameters: {
        action: { type: 'string', required: true, description: 'status | start | stop | restart | open | ensure' },
        name: { type: 'string', description: 'workbench | workshop | comfy | monitor | watchdog | comfywatch | manager | all（status/ensure 可省略）' },
      },
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true }, out: { type: 'string' }, code: { type: 'integer' }, services: { type: 'array' } } },
        render(args, value) { return [{ type: 'text', text: (value.ok ? '✅ ' : '❌ ') + (value.out || '') }] },
      },
      execute: async (args) => {
        const action = String(args.action || '').trim()
        const name = String(args.name || '').trim()
        if (!['status', 'start', 'stop', 'restart', 'open', 'ensure'].includes(action)) return { ok: false, out: 'action 必须是 status|start|stop|restart|open|ensure' }
        if (action === 'status' || action === 'ensure') {
          const st = await statusRows()
          if (action === 'status') return { ok: st.code === 0, code: st.code, services: st.services, out: ['n2v 服务状态：', ...st.services.map(svcLine)].join('\n') }
          const wanted = name ? (name === 'all' ? ['workbench', 'workshop', 'monitor', 'manager'] : [name]) : ['workbench', 'workshop', 'monitor']
          const lines = []
          for (const n of wanted) {
            const cur = st.services.find((s) => s.name === n)
            if (!cur) { lines.push(`${n}: 未知服务`); continue }
            if (cur.verdict === 'UP' || cur.verdict === 'RUNNING') { lines.push(`${n}: 已在运行（跳过）`); continue }
            const r = await run(['start', n], 150000)
            lines.push(`${n}: ${r.code === 0 ? '已启动' : '启动失败'} ${trunc(r.out, 500)}`)
          }
          const after = await statusRows()
          return { ok: true, code: 0, services: after.services, out: lines.join('\n') + '\n\n' + after.services.map(svcLine).join('\n') }
        }
        if (!SERVICES.includes(name)) return { ok: false, out: 'name 必须是 ' + SERVICES.join(' | ') + ' | all' }
        if (name === 'all' && action === 'start') return { ok: false, out: '拒绝 start all（会连带启动 ComfyUI）；请点名启动，或对 workbench/workshop/monitor 用 ensure。' }
        if (action === 'stop' && name === 'manager') return { ok: false, out: '拒绝 stop manager（管理面板自身）' }
        const r = await run([action, name], action === 'open' ? 60000 : 150000)
        return { ok: r.code === 0, code: r.code, out: trunc(r.out, 4000) || `${action} ${name} exit=${r.code}` }
      },
    })

    reg({
      name: 'n2v_watchdog',
      description: '看门狗/服务看护（已拆分）：watchdog=只续跑批次（不拉 ComfyUI）；comfywatch=只自愈 ComfyUI/工坊（不续跑）；monitor=健康轮询。agent 长批次/无人值守前应 ensure watchdog；要修 ComfyUI 再显式 ensure comfywatch。',
      parameters: {
        action: { type: 'string', required: true, description: 'status | start | stop | ensure' },
        target: { type: 'string', description: 'monitor | watchdog | comfywatch | both(=monitor+watchdog) | all(含 comfywatch，可能拉起 ComfyUI)；默认 watchdog' },
      },
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true }, out: { type: 'string' }, code: { type: 'integer' } } },
        render(args, value) { return [{ type: 'text', text: (value.ok ? '✅ ' : '❌ ') + (value.out || '') }] },
      },
      execute: async (args) => {
        const action = String(args.action || 'status').trim()
        const target = String(args.target || 'watchdog').trim()
        if (!['status', 'start', 'stop', 'ensure'].includes(action)) return { ok: false, out: 'action 必须是 status|start|stop|ensure' }
        const map = { monitor: ['monitor'], watchdog: ['watchdog'], comfywatch: ['comfywatch'], both: ['monitor', 'watchdog'], all: WATCHDOGS }
        const names = map[target]
        if (!names) return { ok: false, out: 'target 必须是 monitor|watchdog|comfywatch|both|all' }
        const st = await statusRows()
        const lines = []
        for (const n of names) {
          const cur = st.services.find((s) => s.name === n)
          lines.push(`${n}: ${cur ? cur.verdict : '未知'}`)
        }
        if (action === 'status') return { ok: true, code: 0, out: lines.join('\n') }
        if (action === 'ensure') {
          for (const n of names) {
            const cur = st.services.find((s) => s.name === n)
            if (cur && (cur.verdict === 'UP' || cur.verdict === 'RUNNING')) { lines.push(`${n}: 已在运行（跳过）`); continue }
            const r = await run(['start', n], 150000)
            lines.push(`${n}: ${r.code === 0 ? '已启动' : '启动失败'} ${trunc(r.out, 500)}`)
          }
          return { ok: true, code: 0, out: lines.join('\n') }
        }
        const results = []
        for (const n of names) {
          const r = await run([action, n], 150000)
          results.push(`${n}: ${r.code === 0 ? action + ' ok' : action + ' failed'} ${trunc(r.out, 400)}`)
        }
        return { ok: true, code: 0, out: results.join('\n') }
      },
    })

    reg({
      name: 'n2v_sync',
      description: 'n2v/s2v 统一同步：默认只做 --check（只报不改）；要执行必须显式给 dir（proj2kit=活侧→仓，kit2proj=仓→活侧）和 only。禁止用本工具覆盖用户偏好（experience 真相在活侧，方向用 proj2kit）。',
      parameters: {
        action: { type: 'string', required: true, description: 'check | run' },
        dir: { type: 'string', description: 'run 必填：proj2kit | kit2proj' },
        only: { type: 'string', description: 'skills | chain | plugins | experience（run 必填）' },
      },
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true }, out: { type: 'string' }, code: { type: 'integer' } } },
        render(args, value) { return [{ type: 'text', text: (value.ok ? '✅ ' : '❌ ') + (value.out || '') }] },
      },
      execute: async (args) => {
        const action = String(args.action || 'check').trim()
        if (action === 'check') {
          const r = await runScript('sync.mjs', ['--check'], 120000)
          return { ok: r.code === 0, code: r.code, out: trunc(r.out, 12000) }
        }
        if (action !== 'run') return { ok: false, out: 'action 必须是 check|run' }
        const dir = String(args.dir || '').trim()
        const only = String(args.only || '').trim()
        if (!['proj2kit', 'kit2proj'].includes(dir)) return { ok: false, out: 'run 必须显式给 dir=proj2kit|kit2proj' }
        if (!['skills', 'chain', 'plugins', 'experience'].includes(only)) return { ok: false, out: 'run 必须显式给 only=skills|chain|plugins|experience' }
        if (only === 'experience' && dir !== 'proj2kit') return { ok: false, out: 'experience 真相在活侧，只允许 dir=proj2kit（禁止用仓覆盖用户偏好）' }
        const r = await runScript('sync.mjs', ['--go', '--dir', dir, '--only', only], 180000)
        return { ok: r.code === 0, code: r.code, out: trunc(r.out, 12000) }
      },
    })

    reg({
      name: 'n2v_features',
      description: 'n2v 统一开关：读取/设置 askGate、costGate、confirmPanel、confirmPanelClient、toolManager、skillPalace。设置后门控即时生效；侧栏入口需刷新页面。',
      parameters: {
        action: { type: 'string', required: true, description: 'get | set' },
        key: { type: 'string', description: 'get 可省略；set 必填，例如 askGate' },
        value: { type: 'boolean', description: 'set 必填：true/关 false' },
      },
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true }, out: { type: 'string' }, features: { type: 'object', additionalProperties: true } } },
        render(args, value) { return [{ type: 'text', text: (value.ok ? '✅ ' : '❌ ') + (value.out || '') }] },
      },
      execute: async (args) => {
        const action = String(args.action || 'get').trim()
        const key = String(args.key || '').trim()
        if (action === 'get') {
          const f = readFeatures()
          return { ok: true, features: f, out: Object.entries(f).map(([k, v]) => `${k}=${v ? 'on' : 'off'}`).join('  ') }
        }
        if (action !== 'set') return { ok: false, out: 'action 必须是 get|set' }
        if (!Object.prototype.hasOwnProperty.call(FEATURE_DEFAULTS, key)) return { ok: false, out: '未知开关：' + key + '（可选 ' + Object.keys(FEATURE_DEFAULTS).join(', ') + '）' }
        if (typeof args.value !== 'boolean') return { ok: false, out: 'set 需要 value=true|false' }
        const f = writeFeatures({ [key]: args.value })
        return { ok: true, features: f, out: `${key}=${f[key] ? 'on' : 'off'}（门控即时生效；侧栏入口刷新页面生效）` }
      },
    })

    reg({
      name: 'n2v_send',
      description: '往 n2v 项目会话投递一条消息（工作台 /api/send → DSH session/prompt，mode:queue：会话空闲才接单，忙时排队）。'
        + '落点二选一：project=该项目**当前绑定代**（换代自动跟随；旧代在跑长任务时，完成报告/收尾指令一律用它发往新一代）；'
        + 'session=点名某一代会话（旧代只是改名为 ·存档、并未退休，投给它＝与旧代同时干活，会双主人改同一批文件）。'
        + 'action=sessions 先列会话、看各项目当前是第几代。',
      parameters: {
        action: { type: 'string', description: 'send（默认）| sessions' },
        instruction: { type: 'string', description: '要投递的正文；常是"产物完成/需要收尾"的报告或指令（send 必填）。' },
        project: { type: 'string', description: 'n2v-projects 下的项目名 → 发到该项目当前绑定代；与 session 二选一。' },
        session: { type: 'string', description: '会话 id（session-…）→ 直接发到该会话（含 ·存档 旧代）；仅在确知那一代空闲、且明确要投给它时用。' },
      },
      output: {
        schema: {
          type: 'object', additionalProperties: false,
          properties: {
            ok: { type: 'boolean', required: true }, out: { type: 'string' },
            sessionId: { type: 'string' }, gen: { type: 'integer' }, created: { type: 'boolean' },
            sessions: { type: 'array' }, binds: { type: 'object', additionalProperties: true },
          },
        },
        render(args, value) { return [{ type: 'text', text: (value.ok ? '✅ ' : '❌ ') + (value.out || '') }] },
      },
      execute: async (args) => {
        const action = String(args.action || 'send').trim()
        if (action === 'sessions') {
          const r = await wbFetch('/api/sessions', { method: 'GET' })
          if (r.error || !r.json) return { ok: false, out: '读取会话失败：' + (r.error || r.text || ('HTTP ' + r.status)) + '\n' + DOWN_HINT }
          const binds = readBinds()
          const cur = {}
          for (const [name, b] of Object.entries(binds)) if (b && b.sessionId) cur[b.sessionId] = { project: name, gen: b.gen || 1 }
          const items = (r.json.items || []).filter((s) => !s.blank)
          const fmt = (s) => `${s.running ? '⏳' : '·'} ${(s.title || s.cwd || s.sessionId)}${cur[s.sessionId] ? `【当前代 ${cur[s.sessionId].project}·gen${cur[s.sessionId].gen}】` : ''} · ${s.sessionId}`
          // 输出有界：n2v 项目会话全列（跨代都在这里），其余只报数量 —— 246 个会话全列会淹掉上下文。
          const isN2v = (s) => /n2v-projects/i.test(String(s.cwd || '')) || !!cur[s.sessionId]
          const n2v = items.filter(isN2v)
          const other = items.length - n2v.length
          const lines = n2v.slice(0, 80).map(fmt)
          if (n2v.length > 80) lines.push(`…n2v 会话还有 ${n2v.length - 80} 个未列出`)
          const bindLines = Object.entries(binds).map(([name, b]) => `${name} → ${b.title || ''}（gen${b.gen || 1}）· ${b.sessionId}`)
          return {
            ok: true, sessions: n2v, binds: cur,
            out: [
              `n2v 项目会话 ${n2v.length} 个（⏳=运行中；【当前代】=绑定表里的当前代）：`, ...lines,
              other > 0 ? `\n其余（非 n2v）会话 ${other} 个未列出：要投递请直接给 session id，或按项目名用 project。` : '',
              '', '当前绑定：', ...(bindLines.length ? bindLines : ['(无)']),
            ].filter(Boolean).join('\n').slice(0, 8000),
          }
        }
        if (action !== 'send') return { ok: false, out: 'action 必须是 send|sessions' }
        const instruction = String(args.instruction || '').trim()
        if (!instruction) return { ok: false, out: 'instruction 不能为空（要做的事/要交接的报告写进去）' }
        const project = String(args.project || '').trim()
        const session = String(args.session || '').trim()
        if (!project && !session) return { ok: false, out: '必须给 project（当前代，推荐）或 session（指定某一代）之一——不猜"最近会话"，避免投错代。' }
        if (project && session) return { ok: false, out: 'project 与 session 只能给一个：project=当前代，session=点名某一代。' }
        const body = session ? { instruction, sessionId: session } : { instruction, projectName: project }
        const r = await wbFetch('/api/send', {
          method: 'POST',
          headers: { 'content-type': 'application/json; charset=utf-8' },
          body: JSON.stringify(body),
        }, 60000)
        if (r.error) return { ok: false, out: '投递失败：' + r.error + '\n' + DOWN_HINT }
        if (!r.json) return { ok: false, out: '投递失败：HTTP ' + r.status + ' ' + trunc(r.text, 300) }
        if (!r.json.ok) return { ok: false, out: '投递失败：' + (r.json.error || JSON.stringify(r.json).slice(0, 300)) }
        const sid = r.json.sessionId || session
        const gen = typeof r.json.gen === 'number' ? r.json.gen : undefined
        const where = r.json.title || r.json.boundTitle || sid
        const note = r.json.created ? '（为项目新建了专属会话）' : ''
        const archive = r.json.archivedOld ? '，旧会话已改名 ·存档' : ''
        return {
          ok: true, sessionId: sid, gen, created: !!r.json.created,
          out: `已投递到 ${where}${gen ? '（第 ' + gen + ' 代）' : ''}${note}${archive}。`
            + '注意 queue 模式：目标忙时排队，不是立即读到；旧代还在跑长任务时，报告只进当前代、不要回头再投旧代。',
        }
      },
    })

    reg({
      name: 'n2v_handoff',
      description: '换代/交接：把会话切成下一代并投「接手指令」。两种落点：给 project=<n2v 项目名> → 走项目绑定表（更新 00-HANDOFF.md 后 run，带 expect_gen 幂等闸门）；'
        + '不给 project → **通用会话模式（任意会话可用）**：默认交接调用方自己（或 session= 指定），按同 cwd 建新会话、旧会话改名「·存档」、新会话立即开干。'
        + '⚠️ n2v 项目的绑定会话**只能用项目模式**（通用模式不改绑定表，会让看门狗/发送指错代）。'
        + 'run 会真的拉起新会话（花 token）并开始干活，先 preview 看会切成什么再 run；旧代还在跑长任务时不要交接。',
      parameters: {
        action: { type: 'string', required: true, description: 'preview（只回执，零副作用）| run（真切换）' },
        project: { type: 'string', description: 'n2v-projects 下的项目名（项目模式）；给绝对路径时按通用模式把它当新会话 cwd' },
        session: { type: 'string', description: '通用模式：要交接的会话 id（默认=调用方会话）；可用 n2v_send action=sessions 查' },
        cwd: { type: 'string', description: '通用模式：新会话的工作目录（默认继承旧会话 cwd）' },
        title: { type: 'string', description: '通用模式：新会话标题（默认 <旧标题去代号>·gen<N+1>）' },
        instruction: { type: 'string', description: '通用模式：自定义接手指令（默认按模板生成：工作目录 + 交接文件 + 纪律）' },
        note: { type: 'string', description: '通用模式：上一代交接说明，会写进默认接手指令' },
        reason: { type: 'string', description: '项目模式：交接原因，会写进接手指令' },
        pua: { type: 'string', description: 'PUA 接力：不传=按交接单里的 `PUA:` 标记自动判断；"off"=不注入；也可直接给状态行（如 "on · mode=pua · flavor=alibaba · level=L2 · failures=3"）' },
        experts: { type: 'boolean', description: '是否把「专家加载」块写进接手指令（默认写；名单读不出会如实说明）。' },
        expect_gen: { type: 'integer', description: '项目模式：幂等闸门，只在绑定仍是这一代时才切' },
        allow_repeat: { type: 'boolean', description: '项目模式：越过 1 小时换代冷却（人工确认要连切时才给）' },
      },
      timeoutMs: 180000,
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true }, out: { type: 'string' }, gen: { type: 'integer' }, sessionId: { type: 'string' }, skipped: { type: 'boolean' } } },
        render(args, value) { return [{ type: 'text', text: (value.ok ? '✅ ' : '❌ ') + (value.out || '') }] },
      },
      execute: async (args, exec) => {
        const action = String(args.action || '').trim()
        if (!['preview', 'run'].includes(action)) return { ok: false, out: 'action 必须是 preview|run' }
        const project = String(args.project || '').trim()
        const explicitPath = project && (path.isAbsolute(project) || /^[A-Za-z]:[\\/]/.test(project))

        /* ---- 项目模式：走工作台绑定表（n2v 项目） ---- */
        if (project && !explicitPath) {
          const body = { name: project, dry: action === 'preview' }
          if (args.reason) body.reason = String(args.reason)
          if (Number.isInteger(args.expect_gen)) body.expectGen = args.expect_gen
          if (args.allow_repeat === true) body.allowRepeat = true
          // PUA/专家开关随本次交接透传（工作台侧照样可按 .auto-handoff.json 保底）
          if (args.pua !== undefined) body.pua = String(args.pua)
          if (args.experts !== undefined) body.experts = !!args.experts
          // 目标接力：把旧代目标原样塞进接手指令（工作台读不到 goal，只有宿主里的我们知道）
          const goalNow = goalOfAgent(exec && exec.agent)
          if (goalNow) body.goal = goalLine(goalNow)
          // PUA：读**调用方真实状态**（不再依赖交接单标记）
          const puaCfg = puaStateOfSession(exec && exec.agent && exec.agent.session)
          if (puaCfg && !body.pua) body.pua = puaStateLine(puaCfg, false)
          const r = await wbFetch('/api/auto-handoff', { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(body) }, 170000)
          if (r.error) return { ok: false, out: '换代请求失败：' + r.error + '\n' + DOWN_HINT }
          if (!r.json) return { ok: false, out: '换代失败：HTTP ' + r.status + ' ' + trunc(r.text, 300) }
          if (!r.json.ok) return { ok: false, out: '换代失败：' + (r.json.error || JSON.stringify(r.json).slice(0, 300)) }
          if (r.json.dry) return { ok: true, out: `预览：会换成第 ${r.json.wouldGen} 代（标题 ${r.json.wouldTitle}），当前会话 ${r.json.oldSessionId || '(无)'} → 旧会话改名存档。没有产生任何副作用。` }
          if (r.json.skipped) return { ok: true, skipped: true, gen: r.json.gen, sessionId: r.json.sessionId, out: '本次未切换：' + (r.json.why || '(无原因)') }
          const goalNote = await pauseCallerGoalAfterHandoff(exec)
          // 新代里把 PUA 真正打开（事件级，与 /pua config 同源）
          let puaNote = ''
          if (puaCfg) {
            const newSess = (() => { try { return ctx.sessions.get(r.json.sessionId) } catch (e) { return null } })()
            const ap = armPua(newSess, puaCfg)
            puaNote = ap.ok
              ? '\nPUA 接力：新代已按同一套配置打开（mode=' + ap.patch.mode + ' · flavor=' + (ap.patch.flavor || 'auto') + '）—— 下一代第一次请求起 systemPrompt 里就是 PUA 原文。'
              : '\nPUA 接力：**没写进新代**（' + (ap.why || '') + '）⇒ 新代只拿到指令里的状态行，需要它自己按 pua_reference 读原文。'
          }
          return { ok: true, gen: r.json.gen, sessionId: r.json.sessionId, out: `已切到第 ${r.json.gen} 代（${r.json.title || r.json.sessionId}）；接手指令已投递，旧会话已改名存档。` + goalNote + puaNote }
        }

        /* ---- 通用会话模式：任意会话（默认调用方自己），不依赖绑定表 ---- */
        if (!ctx.sessionController || !ctx.sessions) return { ok: false, out: '通用交接不可用：host 没暴露 sessionController/sessions 服务（本部署异常）。' }
        let sid = String(args.session || '').trim()
        if (!sid) {
          try { const a = exec && exec.agent; if (a && a.session && a.session.id) sid = String(a.session.id) } catch { /* ignore */ }
        }
        if (!sid) return { ok: false, out: '通用模式：没给 session 且拿不到调用方会话 ⇒ 显式给 session=<会话 id>（n2v_send action=sessions 可查）。' }
        // 防误用：n2v 项目的绑定会话只能用项目模式（只有项目模式会更新 .project-sessions.json 绑定表）。
        // 通用模式只改会话名/建新会话、不改账 ⇒ 绑定仍指旧代，看门狗与 n2v_send 会全部指错。
        const boundName = Object.entries(readBinds()).find(([, b]) => b && b.sessionId === sid)?.[0]
        if (boundName) {
          return { ok: false, out: `这个会话是 n2v 项目「${boundName}」的绑定代 —— 请用项目模式交接：n2v_handoff {action:"run", project:"${boundName}"}（项目模式会更新绑定表；通用模式只改名/建会话、不改账，会留下"绑定还指旧代"的漂移）。` }
        }
        const sess = ctx.sessions.get(sid)
        if (!sess) return { ok: false, out: '找不到会话：' + sid + '（只能交接当前已载入内存的会话；一般就是调用方自己）' }
        const oldTitle = (() => { try { const t = ctx.sessionTitle && ctx.sessionTitle.get(sess); return String((t && (t.title || t.name)) || '') } catch { return '' } })()
        const cwd = String(explicitPath ? project : (args.cwd || '') || '').trim() || (sess.header && sess.header.cwd) || ''
        const baseName = oldTitle || (cwd ? path.basename(cwd) : '') || '会话'
        const parsed = splitGen(baseName)
        const base = parsed.base || baseName
        const gen = parsed.gen + 1
        const newTitle = String(args.title || '').trim() || `${base}·gen${gen}`
        const oldArchive = `${base}${parsed.gen > 1 ? `·gen${parsed.gen}` : ''}·存档`
        const docs = detectHandoffDocs(cwd)
        const note = String(args.note || '').trim()
        // 附加块：PUA 接力（按交接单 `PUA:` 标记自动判断）+ 专家加载（有原生就原生、没有就桥）
        const puaCfg = puaStateOfSession(exec && exec.agent && exec.agent.session)
        const puaArg = String(args.pua || '').trim() || (puaCfg ? puaStateLine(puaCfg, true) : '')
        const extras = buildHandoffExtras({
          dir: cwd,
          // ⚠️ 不能因为"有状态行"就把 puaMode 设 true：buildHandoffExtras(true+无标记) 会造一个占位块（raw='on'），
          //    把真实状态行丢掉 ⇒ 武装/未武装的措辞判定失效（2026-10-21 实测）。状态行统一走下面的 else-if 分支。
          puaMode: puaArg === 'off' ? false : 'auto',
          expertsMode: args.experts === false ? false : 'auto',
          enabledNames: enabledExpertNames,
        })
        const instrParts = [
          String(args.instruction || '').trim() || [
            `【交接】你是「${newTitle}」，接手上一代会话（已改名「${oldArchive}」，历史可回溯到那边）。`,
            `工作目录：${cwd || '(未指定)'}`,
            docs.length ? `先读：${docs.join('、')}（交接单/决策账本/项目说明）。` : '目录里没找到交接单/说明文件 —— 先自查工作区（git status、最近改动、计划文件）再从当前任务继续。',
            note ? `上一代交接说明：${note}` : '',
            '纪律：不要重复上一代已完成的步骤；需要旧代信息先读文件，别靠猜；长任务确认旧代已停再接手（避免双主人）。',
          ].filter(Boolean).join('\n'),
        ]
        if (extras.puaBlock) instrParts.push(extras.puaBlock)
        else if (puaArg && puaArg !== 'off') instrParts.push(buildPuaBlock({ found: true, doc: '调用方', raw: puaArg, on: true, values: {} }))
        if (extras.expertBlock) instrParts.push(extras.expertBlock)
        const goalNow = goalOfAgent(exec && exec.agent)
        if (goalNow) instrParts.push(goalLine(goalNow))
        const instruction = instrParts.filter(Boolean).join('\n')
        if (action === 'preview') {
          return { ok: true, gen, out: `预览：会新建会话「${newTitle}」（cwd=${cwd || '(继承/未设置)'}），旧会话「${oldTitle || sid}」改名「${oldArchive}」，并把接手指令投给新会话。没有产生任何副作用。`
            + `\n附加块：PUA 接力 ${extras.puaBlock ? '✓（' + extras.puaMarker.doc + '）' : '—'}｜专家加载 ${extras.expertBlock ? '✓' : '—'}`
            + `\nPUA 会话状态：${puaCfg ? '开（' + puaStateLine(puaCfg, false) + '）⇒ 运行时会写进新代' : '未开启'}｜PUA 服务：${puaSvc() ? '可用' : '不可用'}`
            + `\n接手指令预览：\n` + trunc(instruction, 1600) }
        }
        const created = await ctx.sessionController.create(cwd ? { cwd } : {})
        const newId = created && created.sessionId
        if (!newId) return { ok: false, out: 'session/create 没有返回 sessionId' }
        // ⚠️ 顺序有讲究：**先武装 PUA，再投递指令** —— 否则新代的第一轮请求 systemPrompt 里还没有 PUA 原文
        let puaArm = null
        if (puaCfg) {
          const newSess0 = (() => { try { return ctx.sessions.get(newId) } catch (e) { return null } })()
          puaArm = armPua(newSess0, puaCfg)
        }
        const signal = new AbortController().signal
        try {
          await ctx.sessionController.prompt({
            requestId: randomUUID(),
            sessionId: newId,
            mode: 'queue',
            content: [{ type: 'text', text: instruction }],
            clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          }, signal)
        } catch (e) {
          return { ok: false, out: `接手指令投递失败，**未改名存档**（旧会话保持原名；新会话 ${newId} 是空白壳，可直接忽略或删）：` + (e && e.message ? e.message : String(e)) }
        }
        const renames = []
        for (const [id, title] of [[sid, oldArchive], [newId, newTitle]]) {
          try { await ctx.sessionController.rename({ sessionId: id, title }); renames.push(title) } catch (e) { renames.push(title + '(改名失败)') }
        }
        return {
          ok: true, gen, sessionId: newId,
          out: [
            `已交接：新会话「${newTitle}」（${newId}），旧会话改名「${oldArchive}」。`,
            `cwd：${cwd || '(未设置)'}` + (docs.length ? `｜先读：${docs.join('、')}` : '｜无交接文件，已在指令里要求自查'),
            '接手指令已投递（queue）：新会话空闲即开干；旧会话里不要重复同一件事（双主人）。',
            puaArm ? (puaArm.ok
              ? 'PUA 接力：新代已按同一套配置打开（mode=' + puaArm.patch.mode + ' · flavor=' + (puaArm.patch.flavor || 'auto') + '）。'
              : 'PUA 接力：**没写进新代**（' + (puaArm.why || '') + '）⇒ 新代只拿到指令里的状态行。')
              : '',
          ].filter(Boolean).join('\n') + (await pauseCallerGoalAfterHandoff(exec)),
        }
      },
    })

    reg({
      name: 'n2v_ctx',
      description: '查上下文压力与运行态（换代判据）：pressureTokens / contextWindow 百分比、是否在跑、当前是第几代。阈值**读工作台真实配置**（.auto-handoff.json，默认 50%/75%；env N2V_AUTO_SOFT_AT / N2V_AUTO_FORCE_AT 可覆盖）—— 与上下文面板、看门狗同一份读数。到软阈值→任务/集边界主动交接；到硬阈值→尽快交接（看门狗约 25 分钟后空闲自动换）。',
      parameters: {
        target: { type: 'string', required: true, description: '项目名（按绑定表解析到当前代）或 session id' },
      },
      timeoutMs: 60000,
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true }, out: { type: 'string' }, sessionId: { type: 'string' }, gen: { type: 'integer' }, running: { type: 'boolean' }, pressureTokens: { type: 'integer' }, contextWindow: { type: 'integer' } } },
        render(args, value) { return [{ type: 'text', text: (value.ok ? '✅ ' : '❌ ') + (value.out || '') }] },
      },
      execute: async (args) => {
        const target = String(args.target || '').trim()
        if (!target) return { ok: false, out: '必须给 target（项目名或 session id）' }
        const r = await wbFetch('/api/session-stats?session=' + encodeURIComponent(target), { method: 'GET' }, 20000)
        if (r.error) return { ok: false, out: '读取失败：' + r.error + '\n' + DOWN_HINT }
        if (!r.json || r.json.ok === false) return { ok: false, out: '读取失败：' + ((r.json && r.json.error) || trunc(r.text, 300)) }
        const sid = r.json.sessionId
        const binds = readBinds()
        let gen; let proj
        for (const [name, b] of Object.entries(binds)) if (b && b.sessionId === sid) { gen = b.gen || 1; proj = name }
        const cp = r.json.contextPressure || {}
        const cb = r.json.contextBreakdown || {}
        let tokens = (typeof cp.pressureTokens === 'number' && cp.pressureTokens > 0)
          ? cp.pressureTokens
          : (cb.systemTokens || 0) + (cb.messageTokens || 0) + (cb.toolsTokens || 0)
        let win = (typeof cp.contextWindow === 'number' && cp.contextWindow > 0) ? cp.contextWindow : 1000000
        let pSrc = tokens > 0 ? (typeof cp.pressureTokens === 'number' ? 'contextPressure' : 'contextBreakdown') : 'unknown'
        /* v17 兜底：工作台旧版（或 DSH 又改投影）时自己向宿主要**精确投影**，而不是把 0 当正常 */
        if (tokens <= 0) {
          const ex = pressureFrom(await projValues(sid))
          if (ex.tokens != null) { tokens = ex.tokens; win = ex.window; pSrc = ex.src }
        }
        if (tokens <= 0) {
          return {
            ok: false,
            out: `读不到上下文压力（**不能当 0 处理**）：会话 ${sid}\n`
              + `· 工作台 /api/session-stats 与宿主 session/projections 都没给出 pressureTokens。\n`
              + `· 常见原因：工作台是旧版（2026-11-29 前的 sessionTokenSum 只读 session/list 轻量投影 ⇒ 恒 null）；或 DSH 升级后投影字段又变了。\n`
              + `· 处理：n2v_service action=restart name=workbench；仍为空就复查 DSH 的 session/projections 投影键。`,
          }
        }
        const pct = win > 0 ? (tokens / win) * 100 : 0
        const run = await wbFetch('/api/sessions', { method: 'GET' }, 20000)
        const me = run.json && Array.isArray(run.json.items) ? run.json.items.find((s) => s.sessionId === sid) : null
        const st = r.json.sessionStats || {}
        // 🔴 阈值必须读**工作台真实配置**（.auto-handoff.json）：面板/看门狗/这里三处各写死一套必然漂移
        //    （2026-10-20 默认已从 24%/48% 改成 50%/75%，本工具的描述与判据当时没跟着改）。
        const cfgR = await wbFetch('/api/auto-config', { method: 'GET' }, 8000)
        const cfg = (cfgR.json && !cfgR.error) ? cfgR.json : null
        const softAt = (cfg && Number.isFinite(cfg.softAt)) ? cfg.softAt : Math.round(win * 0.5)
        const hardAt = (cfg && Number.isFinite(cfg.hardAt)) ? cfg.hardAt : Math.round(win * 0.75)
        const sum = tokens
        const advice = cfg ? (sum >= hardAt ? '已过硬阈值：尽快交接（看门狗空闲约 25 分钟后会自动换）' : sum >= softAt ? '已过软阈值：任务/集边界建议主动交接' : '压力正常，可继续')
          : '工作台 8898 读不到阈值配置 ⇒ 判据仅供参考（默认按 50%/75%）'
        // ⚠️ `gen` 在"非绑定会话"下是 undefined；工具输出必须是 lossless JSON（undefined 会让整次调用报错）
        return {
          ok: true, sessionId: sid, ...(Number.isInteger(gen) ? { gen } : {}), running: !!(me && me.running), pressureTokens: tokens, contextWindow: win,
          out: [
            `会话 ${sid}${proj ? '（' + proj + '·gen' + gen + '）' : ''}${me && me.running ? ' ⏳运行中' : ' ·空闲'}`,
            `上下文 ≈ ${Math.round(tokens / 1000)}k / ${Math.round(win / 1000)}k（${pct.toFixed(1)}%，来源 ${pSrc}）`,
            `阈值（读 ${cfg ? '工作台配置' : '默认'}）：软 ${Math.round(softAt / 1000)}k（${Math.round(softAt / win * 100)}%）｜硬 ${Math.round(hardAt / 1000)}k（${Math.round(hardAt / win * 100)}%）｜档位 ${(cfg ? (sum >= hardAt ? 'hard' : sum >= softAt ? 'soft' : 'ok') : '?')}`,
            `回合/步：${st.turns != null ? st.turns : '?'} / ${st.steps != null ? st.steps : '?'}`,
            advice,
          ].join('\n'),
        }
      },
    })

    reg({
      name: 'n2v_goal',
      description: '查看/关闭目标（goal）：status=看本会话（或指定 session）当前目标；pause=暂停（停掉自动续跑）；complete=标记完成；clear=清掉（留墓碑）。换会话/交接前后用它，避免旧代按目标继续自动跑。默认作用于**调用方会话**；给 session= 时作用于那一代（只对活的会话有效——不活跃的会话本来就不续跑）。',
      parameters: {
        action: { type: 'string', required: true, description: 'status | pause | complete | clear' },
        session: { type: 'string', description: '作用于哪一代会话（默认=调用方自己）；n2v_send action=sessions 可查' },
      },
      timeoutMs: 30000,
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true }, out: { type: 'string' }, phase: { type: 'string' } } },
        render(args, value) { return [{ type: 'text', text: (value.ok ? '✅ ' : '❌ ') + (value.out || '') }] },
      },
      execute: async (args, exec) => {
        const action = String(args.action || '').trim()
        if (!['status', 'pause', 'complete', 'clear'].includes(action)) return { ok: false, out: 'action 必须是 status|pause|complete|clear' }
        const g = goalsSvc()
        if (!g) return { ok: false, out: '本部署没有 goals 服务（host 未提供）' }
        const sid = String(args.session || '').trim()
        let agent = null
        if (sid) {
          const live = (() => { try { return ctx.sessions.get(sid) } catch (e) { return null } })()
          if (!live) return { ok: true, out: '会话 ' + sid + ' 不活跃 ⇒ 目标续跑已停，无需处理（要看持久状态需先唤醒它）' }
          agent = await agentOfSession(sid)
        } else {
          agent = (exec && exec.agent) || null
        }
        if (!agent) return { ok: false, out: '拿不到目标所属的 agent' }
        const cur = goalOfAgent(agent)
        if (!cur) return { ok: true, out: '当前没有目标（goal）' }
        const head = '目标：' + String(cur.objective || '').slice(0, 160) + '\nphase=' + cur.phase + ' · rev=' + cur.revision + ' · rounds ' + (cur.roundsStarted || 0) + '/' + (cur.maxGoalRounds || '∞') + ' · ' + cur.activation
        if (action === 'status') return { ok: true, phase: cur.phase, out: head }
        const ref = { id: cur.id, revision: cur.revision }
        try {
          if (action === 'pause') { const v = g.pause(agent, ref); return { ok: true, phase: v.phase, out: head + '\n⇒ 已暂停（自动续跑已停）' } }
          if (action === 'complete') { const v = g.complete(agent, ref); return { ok: true, phase: v.phase, out: head + '\n⇒ 已标记完成' } }
          g.clear(agent, ref)
          return { ok: true, phase: 'cleared', out: head + '\n⇒ 已清掉（墓碑保留，可回溯）' }
        } catch (e) { return { ok: false, out: head + '\n⇒ 操作失败：' + String((e && e.message) || e) } }
      },
    })

    reg({
      name: 'n2v_expert',
      description: 'Agency 专家桥：本会话没有 summon_expert 时用它加载**同一份**专家人格。list=可用名单（默认只列已启用）；show=打印人格全文（把它当操作指南）；doctor=诊断（装没装/启用了几位/该走原生还是桥）。有原生 summon_expert 时优先用那个；桥不绕过 Agency 的启用选择（未启用要 any）。',
      parameters: {
        action: { type: 'string', required: true, description: 'list | show | doctor' },
        name: { type: 'string', description: 'show：专家 id 或名字（list 看名单）' },
        task: { type: 'string', description: 'show：本次要它解决的事（写在人格全文之后，一起交给模型）' },
        all: { type: 'boolean', description: 'list：连未启用的一起列（按部门分组，331 位）' },
        any: { type: 'boolean', description: 'show：越过启用名单（仅用户明确要求时）' },
        lang: { type: 'string', description: 'zh | en（默认中文版优先）' },
      },
      timeoutMs: 60000,
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true }, out: { type: 'string' }, native: { type: 'boolean' } } },
        render(args, value) { return [{ type: 'text', text: (value.ok ? '✅ ' : '❌ ') + (value.out || '') }] },
      },
      execute: async (args) => {
        const action = String(args.action || '').trim()
        if (!['list', 'show', 'doctor'].includes(action)) return { ok: false, out: 'action 必须是 list|show|doctor' }
        const argv = [action]
        if (action === 'show') {
          const name = String(args.name || '').trim()
          if (!name) return { ok: false, out: 'show 需要 name（先 action=list 看名单）' }
          argv.push(name)
          if (args.any === true) argv.push('--any')
          if (args.task) argv.push('--task', String(args.task))
        }
        if (action === 'list' && args.all === true) argv.push('--all')
        if (args.lang) argv.push('--lang', String(args.lang))
        const r = await runScript('tools/expert.mjs', argv, 30000)
        const native = !!ctx.tools.get('summon_expert')
        const prefix = native ? '（本会话有原生 summon_expert ⇒ 召唤专家优先用它；本桥用于预览人格/兜底）\n' : '（本会话没有 summon_expert ⇒ 用本桥加载人格）\n'
        return { ok: r.code === 0, native, out: trunc(prefix + r.out, 20000) }
      },
    })

    reg({
      name: 'n2v_comfy',
      description: 'ComfyUI（8188）常用操作：status=GPU/显存+队列；queue=运行/排队任务；interrupt=打断当前任务（显存打满空转时先 status 再 interrupt）；restart=重启（约 8 秒 READY）。8188 不可达时先 n2v_service action=start name=comfy。',
      parameters: {
        action: { type: 'string', required: true, description: 'status | queue | interrupt | restart' },
      },
      timeoutMs: 240000,
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true }, out: { type: 'string' }, down: { type: 'boolean' }, running: { type: 'integer' }, pending: { type: 'integer' } } },
        render(args, value) { return [{ type: 'text', text: (value.ok ? '✅ ' : '❌ ') + (value.out || '') }] },
      },
      execute: async (args) => {
        const action = String(args.action || '').trim()
        if (!['status', 'queue', 'interrupt', 'restart'].includes(action)) return { ok: false, out: 'action 必须是 status|queue|interrupt|restart' }
        if (action === 'restart') {
          const r = await run(['restart', 'comfy'], 180000)
          return { ok: r.code === 0, out: trunc(r.out, 3000) || ('restart comfy exit=' + r.code) }
        }
        const q = await callJson(COMFY + '/queue', { method: 'GET' }, 8000)
        if (q.error) return { ok: false, down: true, out: 'ComfyUI 8188 不可达：' + q.error + '\n先 n2v_service action=start name=comfy' }
        const running = Array.isArray(q.json && q.json.queue_running) ? q.json.queue_running.length : 0
        const pending = Array.isArray(q.json && q.json.queue_pending) ? q.json.queue_pending.length : 0
        if (action === 'interrupt') {
          const r = await callJson(COMFY + '/interrupt', { method: 'POST' }, 10000)
          return { ok: !r.error, running: 0, pending, out: r.error ? '打断失败：' + r.error : `已发送打断（原运行 ${running} 个、排队 ${pending} 个；若显存仍占满，用 n2v_service action=restart name=comfy 释放）` }
        }
        if (action === 'queue') {
          const ids = (q.json.queue_running || []).map((x) => String((x && x[1]) || '')).filter(Boolean).slice(0, 5)
          return { ok: true, running, pending, out: `运行 ${running} 个${ids.length ? '（' + ids.join(', ') + '）' : ''}｜排队 ${pending} 个` }
        }
        const s = await callJson(COMFY + '/system_stats', { method: 'GET' }, 8000)
        if (s.error || !s.json) return { ok: false, down: true, out: 'ComfyUI 8188 不可达：' + (s.error || 'HTTP ' + s.status) + '\n先 n2v_service action=start name=comfy' }
        const d = (s.json.devices && s.json.devices[0]) || {}
        const gb = (n) => (typeof n === 'number' ? (n / 1073741824).toFixed(1) : '?')
        return {
          ok: true, running, pending, down: false,
          out: [
            `ComfyUI UP｜运行 ${running} ｜排队 ${pending}`,
            `GPU: ${d.name || '?'}  显存 ${gb(d.vram_free)} / ${gb(d.vram_total)} GB 空闲`,
            (d.vram_total && d.vram_free / d.vram_total < 0.06 && running > 0) ? '⚠️ 显存接近打满且仍有任务：疑似"打满空转"，先 interrupt 再 restart 释放' : '',
          ].filter(Boolean).join('\n'),
        }
      },
    })

    reg({
      name: 'n2v_check',
      description: '跑项目门禁：默认执行 <项目>/_run-gates.ps1 全套（交付前必跑），返回每道门 PASS/FAIL 汇总与失败名单；action=list 只列项目里有哪些门禁脚本。门禁只读，但全套可能要几分钟。',
      parameters: {
        project: { type: 'string', required: true, description: 'n2v-projects 下的项目名，或绝对路径' },
        action: { type: 'string', description: 'gates（默认）| list' },
      },
      timeoutMs: 900000,
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true }, out: { type: 'string' }, total: { type: 'integer' }, failed: { type: 'array' }, palace: { type: 'boolean' } } },
        render(args, value) { return [{ type: 'text', text: (value.ok ? '✅ ' : '❌ ') + (value.out || '') }] },
      },
      execute: async (args) => {
        const dir = projectDir(args.project)
        if (!dir) return { ok: false, out: '必须给 project（项目名或绝对路径）' }
        if (!fs.existsSync(dir)) return { ok: false, out: '项目目录不存在：' + dir }
        const action = String(args.action || 'gates').trim()
        let gates = []
        try { gates = fs.readdirSync(dir).filter((f) => /^_chk-.*\.mjs$/.test(f)) } catch { gates = [] }
        const runner = path.join(dir, '_run-gates.ps1')
        if (action === 'list') {
          return { ok: true, total: gates.length, failed: [], out: [`门禁脚本 ${gates.length} 个：`, ...gates.map((g) => '· ' + g), fs.existsSync(runner) ? '\n有全套入口 _run-gates.ps1（推荐跑全套）' : '\n没有 _run-gates.ps1（只能点名单独跑）'].join('\n') }
        }
        if (action !== 'gates') return { ok: false, out: 'action 必须是 gates|list' }
        if (!fs.existsSync(runner)) return { ok: false, out: '该项目没有 _run-gates.ps1；可用 action=list 看有哪些门禁脚本，再单独跑。目录：' + dir }
        const r = await execFileP('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', runner, dir], { cwd: dir, timeout: 600000, maxBuffer: 16 * 1024 * 1024, windowsHide: true })
          .catch((e) => ({ code: typeof e.code === 'number' ? e.code : 1, stdout: String(e.stdout || ''), stderr: String(e.stderr || ''), killed: !!e.killed }))
        const txt = String(r.stdout || '') + String(r.stderr || '')
        const marks = []
        let cur = null
        for (const ln of txt.split(/\r?\n/)) {
          const m = ln.match(/^===\s+(.+?)\s+===\s*$/)
          if (m) { cur = m[1]; continue }
          const p = ln.match(/-->\s*(PASS|FAIL)\s*\(exit\s*(\d+)\)/)
          if (p && cur) { marks.push({ gate: cur, ok: p[1] === 'PASS', exit: Number(p[2]) }); cur = null }
        }
        const failed = marks.filter((m) => !m.ok)
        const tail = txt.split(/\r?\n/).filter(Boolean).slice(-6).join('\n')
        // 交付门禁顺手核「知识层双份漂移」：宫殿索引 vs 分册源文件、偏好注入 vs 真源。
        const palace = await callJson(MANAGER + '/api/palace/check', { method: 'GET' }, 120000)
        const palaceOk = !palace.error && palace.json ? !!palace.json.ok : null
        const pf = prefsInjectionFresh()
        const extra = [
          palaceOk === null
            ? '⚠️ 宫殿核验跳过：manager 8890 不可达（n2v_service action=start name=manager）'
            : palaceOk ? '宫殿索引：✅ 与分册源文件一致' : '宫殿索引：❌ 与源文件已漂移 → n2v_palace action=rebuild',
          pf === null ? '⚠️ 偏好注入检查跳过（prefs 目录不存在？）'
            : pf.fresh ? '偏好注入：✅ prefs-inject.md 不旧于源记录'
              : '偏好注入：❌ 有偏好记录比 prefs-inject.md 新 → n2v_prefs action=inject',
        ]
        return {
          ok: marks.length > 0 && failed.length === 0 && palaceOk !== false,
          total: marks.length, failed: failed.map((f) => f.gate), palace: palaceOk === true,
          out: [
            `门禁 ${marks.length} 道：PASS ${marks.length - failed.length}｜FAIL ${failed.length}${r.killed ? '（超时被中断）' : ''}`,
            failed.length ? '失败：' + failed.map((f) => `${f.gate}(exit ${f.exit})`).join('、') : '全部通过',
            ...extra,
            '', '尾部输出：', trunc(tail, 1200),
          ].join('\n'),
        }
      },
    })

    reg({
      name: 'n2v_palace',
      description: '技能宫殿（经验仓库索引）操作：status=概览；check=核验索引与分册源文件是否一致（专抓"改了分册没重建索引"）；rebuild=重建 index.json/REPORT；routes=列路线；play=按路线打印停靠桩+门禁；search=按门牌/正文检索。经 manager 8890（不可达先 n2v_service action=start name=manager）。改过 by-scene 正文后必须 rebuild。',
      parameters: {
        action: { type: 'string', required: true, description: 'status | check | rebuild | routes | play | search' },
        key: { type: 'string', description: 'play 的路线 id（action=routes 里列出的 id，如 n2v.n2v-handoff-ledger）' },
        q: { type: 'string', description: 'search 关键词（门牌/正文/坐标）' },
      },
      timeoutMs: 180000,
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true }, out: { type: 'string' }, generatedAt: { type: 'string' } } },
        render(args, value) { return [{ type: 'text', text: (value.ok ? '✅ ' : '❌ ') + (value.out || '') }] },
      },
      execute: async (args) => {
        const action = String(args.action || '').trim()
        if (!['status', 'check', 'rebuild', 'routes', 'play', 'search'].includes(action)) return { ok: false, out: 'action 必须是 status|check|rebuild|routes|play|search' }
        const mHint = 'manager 8890 不可达 ⇒ 先 n2v_service action=start name=manager'
        if (action === 'play') {
          const key = String(args.key || '').trim()
          if (!key) return { ok: false, out: 'play 需要 key=路线 id（先 action=routes 看 17 条路线）' }
          const r = await callJson(MANAGER + '/api/palace/route?key=' + encodeURIComponent(key), { method: 'GET' }, 120000)
          if (r.error) return { ok: false, out: mHint + '：' + r.error }
          const out = r.json && r.json.text
          return { ok: !!(r.json && r.json.ok), out: trunc(out || '（无输出）', 15000) }
        }
        if (action === 'search') {
          const q = String(args.q || '').trim()
          if (!q) return { ok: false, out: 'search 需要 q（关键词）' }
          const r = await callJson(MANAGER + '/api/palace/search?q=' + encodeURIComponent(q), { method: 'GET' }, 30000)
          if (r.error) return { ok: false, out: mHint + '：' + r.error }
          const rs = (r.json && r.json.results) || []
          return {
            ok: true,
            out: [`命中 ${rs.length} 桩：`, ...rs.slice(0, 20).map((x) => `· ${x.coord}｜${x.placard}｜${x.snippet}`)].join('\n'),
          }
        }
        if (action === 'check' || action === 'rebuild') {
          const r = await callJson(MANAGER + '/api/palace/' + action, { method: 'GET' }, 150000)
          if (r.error) return { ok: false, out: mHint + '：' + r.error }
          if (!r.json) return { ok: false, out: '失败：HTTP ' + r.status + ' ' + trunc(r.text, 300) }
          return { ok: !!r.json.ok, out: (action === 'rebuild' ? '已重建索引（index.json + REPORT.md）。\n' : '') + trunc(r.json.out || r.json.error || '', 4000) }
        }
        const r = await callJson(MANAGER + '/api/palace', { method: 'GET' }, 30000)
        if (r.error) return { ok: false, out: mHint + '：' + r.error }
        if (!r.json || !r.json.ok) return { ok: false, out: '读取失败：' + ((r.json && r.json.error) || trunc(r.text, 300)) }
        const j = r.json
        if (action === 'routes') {
          const rs = j.routes || []
          return {
            ok: true,
            out: [`路线 ${rs.length} 条（play 时用左列 id 作 key）：`, ...rs.map((x) => `· ${x.id}（${x.action}）停靠 ${x.stops}｜${x.gates ? '有门禁' : '无门禁'}${x.shared ? '｜共享' : ''}${x.lookup ? '｜查表' : ''}`)].join('\n'),
          }
        }
        const rooms = Object.values(j.domains || {}).reduce((n, d) => n + Object.keys(d.rooms || {}).length, 0)
        return {
          ok: true, generatedAt: j.generatedAt,
          out: [
            `宫殿：${Object.keys(j.domains || {}).length} 宫 / ${rooms} 房 / ${j.stats && j.stats.slots != null ? j.stats.slots : '?'} 桩｜路线 ${(j.routes || []).length} 条`,
            `索引生成时间：${j.generatedAt || '?'}`,
            `偏好：${j.preferences && j.preferences.count != null ? j.preferences.count : '?'} 条`,
            '一致性跑 action=check；分册正文改过就 action=rebuild。',
          ].join('\n'),
        }
      },
    })

    reg({
      name: 'n2v_prefs',
      description: '偏好真源（宫殿 prefs，Markdown 即存储）：status=条数/待复习/注入是否新鲜；list=列条目；add=新增（一次写全新真源 + 镜像 user-profile.md + 重建 prefs-inject.md，防三处只改一个）；inject=只重建注入文件；due=今日待复习。经 manager 8890。',
      parameters: {
        action: { type: 'string', required: true, description: 'status | list | add | inject | due' },
        text: { type: 'string', description: 'add 必填：偏好正文（用户原话，逐字保留）' },
        section: { type: 'string', description: 'add 可选：归到 user-profile 的哪一节（风格/声音节奏/流程习惯/雷区原则/账号授权）' },
        supersedes: { type: 'string', description: 'add 可选：被这条取代的旧偏好 id（旧记录标 superseded，正文不删）' },
      },
      timeoutMs: 120000,
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true }, out: { type: 'string' }, fresh: { type: 'boolean' }, count: { type: 'integer' }, due: { type: 'integer' } } },
        render(args, value) { return [{ type: 'text', text: (value.ok ? '✅ ' : '❌ ') + (value.out || '') }] },
      },
      execute: async (args) => {
        const action = String(args.action || '').trim()
        if (!['status', 'list', 'add', 'inject', 'due'].includes(action)) return { ok: false, out: 'action 必须是 status|list|add|inject|due' }
        const mHint = 'manager 8890 不可达 ⇒ 先 n2v_service action=start name=manager'
        const getPrefs = async () => {
          const r = await callJson(MANAGER + '/api/palace/preferences', { method: 'GET' }, 30000)
          if (r.error) return { error: mHint + '：' + r.error }
          if (!r.json || !r.json.ok) return { error: '读取失败：' + ((r.json && r.json.error) || trunc(r.text, 300)) }
          return { j: r.json }
        }
        if (action === 'add') {
          const text = String(args.text || '').trim()
          if (!text) return { ok: false, out: 'add 需要 text（用户原话，逐字）' }
          const body = { text, section: String(args.section || '').trim(), source: 'agent n2v_prefs' }
          if (args.supersedes) body.supersedes = String(args.supersedes)
          const r = await callJson(MANAGER + '/api/palace/preferences', { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(body) }, 30000)
          if (r.error) return { ok: false, out: mHint + '：' + r.error }
          if (!r.json || !r.json.ok) return { ok: false, out: '新增失败：' + ((r.json && r.json.error) || trunc(r.text, 300)) }
          const id = r.json.record && r.json.record.id
          if (r.json.duplicate) return { ok: true, out: `已存在同文偏好（${(r.json.record || {}).id || '?'}），未重复写入。` }
          const inj = await callJson(MANAGER + '/api/palace/preferences/inject', { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: '{}' }, 30000)
          const injOk = !inj.error && inj.json && inj.json.ok
          return {
            ok: true, count: r.json.stats && r.json.stats.total,
            out: `已新增 ${id}（新真源 + 镜像 user-profile.md）；注入重建：${injOk ? `✅ ${inj.json.tokens} token / ${inj.json.rows} 条候选` : '❌ 失败，请手动 n2v_prefs action=inject'}`,
          }
        }
        if (action === 'inject') {
          const r = await callJson(MANAGER + '/api/palace/preferences/inject', { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: '{}' }, 30000)
          if (r.error) return { ok: false, out: mHint + '：' + r.error }
          if (!r.json || !r.json.ok) return { ok: false, out: '重建失败：' + ((r.json && r.json.error) || trunc(r.text, 300)) }
          return { ok: true, out: `已重建 prefs-inject.md：${r.json.tokens} token / ${r.json.rows} 条候选（文件 ${r.json.file}）` }
        }
        const g = await getPrefs()
        if (g.error) return { ok: false, out: g.error }
        const j = g.j
        const items = j.items || []
        const pf = prefsInjectionFresh()
        if (action === 'due') {
          const due = j.due || []
          return { ok: true, due: due.length, out: [`今日待复习 ${due.length} 条：`, ...due.slice(0, 20).map((x) => `· ${x.id}｜${oneLine(x.body || '')}`)].join('\n') }
        }
        if (action === 'list') {
          return {
            ok: true, count: items.length,
            out: [`偏好 ${items.length} 条（status · id｜节｜正文）：`, ...items.slice(0, 40).map((x) => `· ${x.status} · ${x.id}｜${x.section || '-'}｜${oneLine(x.body || '')}`)].join('\n'),
          }
        }
        return {
          ok: true, count: items.length, due: (j.due || []).length, ...(pf === null ? {} : { fresh: pf.fresh }),
          out: [
            `偏好 ${items.length} 条｜待复习 ${(j.due || []).length} 条｜节 ${(j.sections || []).length} 个`,
            `注入新鲜度：${pf === null ? '⚠️ 读不到 prefs 目录' : pf.fresh ? '✅ prefs-inject.md 不旧于源记录' : '❌ 有记录比 prefs-inject.md 新 → action=inject'}`,
            'add 会一次性写全新真源 + 镜像 user-profile.md + 重建注入。',
          ].join('\n'),
        }
      },
    })

    /* ================= n2v_video：读视频（2026-10-21） =================
     * 用户原话：「n2v 曾有读视频的实践，我现在要求你将其包装成工具：1 先下载 2 转文字
     * 3 需要参考画面时抓帧，不要让 agent 看视频时只看简介了」。
     * 核心逻辑在 D:/dsh/n2v-kit/tools/video/videoread.py（下载/字幕/whisper/ffmpeg 抓帧都在那边），
     * 这里只做参数转译 + 给人/agent 看的排版。改逻辑改 py，改工具描述/排版改这里。
     */
    const VIDEO_PY = process.env.N2V_VIDEO_PY || n2vRoot('kit') + '/tools/video/videoread.py'
    const PYTHON_BIN = process.env.N2V_PYTHON || 'C:/Python314/python.exe'

    async function runVideoPy(argv, timeoutMs = 1800000) {
      const args = { windowsHide: true, timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024 }
      const r = await execFileP(PYTHON_BIN, [VIDEO_PY, ...argv], args)
        .catch((e) => ({ code: typeof e.code === 'number' ? e.code : 1, stdout: String(e.stdout || ''), stderr: String(e.stderr || ''), killed: !!e.killed }))
      const stdout = String(r.stdout || '')
      let json = null
      for (const line of stdout.split(/\r?\n/).reverse()) {
        const s = line.trim()
        if (!s.startsWith('{')) continue
        try { json = JSON.parse(s); break } catch { /* 继续找上一行 */ }
      }
      return { code: r.code, json, stdout, stderr: String(r.stderr || ''), killed: !!r.killed }
    }

    const frameList = (arr, n = 20) => (arr || []).slice(0, n).map((f) => `· ${f.label || ''}  ${f.path}`).join('\n') || '（无）'
    const fmtSec = (s) => {
      const x = Math.max(0, Number(s) || 0)
      const h = Math.floor(x / 3600)
      const m = Math.floor((x % 3600) / 60)
      const ss = Math.floor(x % 60)
      return h ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
    }

    reg({
      name: 'n2v_video',
      description: '读视频（下载 → 转写 → 抓帧）。凡是「看看这个视频讲了什么 / 视频教程 / 评测 / 按视频画面做参考」都先调本工具，禁止只看标题简介作答。'
        + 'action=read：下载视频 + 逐句转写（带时间戳）+ 自动抽 6 帧并拼网格图，返回转写全文摘录与全部产物路径；'
        + 'action=transcript：取全文 / 按关键词或时间段过滤；'
        + 'action=frames：抓指定时间点（times="1:20,3:45"）、按转写关键词（grep="VAE"）、镜头切换（scene=0.35）、每 N 秒（every=15）的帧，返回图片路径，用 read_image 看；'
        + 'action=probe 只看元数据；action=list 列已读视频。'
        + 'source 支持 B 站链接/BV号、本地视频路径、任意 http(s) 链接、已读过的 id。'
        + 'B 站走本机已登录 Edge（headless CDP）拿 1080p；转写优先可信字幕、否则本地 whisper（GPU）。',
      parameters: {
        action: { type: 'string', required: true, description: 'read | transcript | frames | probe | list' },
        source: { type: 'string', description: 'B 站链接/BV号/本地视频路径/任意 URL/已读过的 id（list 可省）' },
        times: { type: 'string', description: 'frames：抓帧时间点，如 "1:20,3:45.5"' },
        grep: { type: 'string', description: 'frames：按转写关键词定位后抓帧；transcript：过滤关键词' },
        scene: { type: 'number', description: 'frames：镜头切换阈值 0.2-0.5（越大越少）' },
        every: { type: 'number', description: 'frames：每 N 秒抓一帧' },
        max: { type: 'integer', description: '最多帧数（read 自动抽帧默认 6；scene 默认 24）' },
        start: { type: 'number', description: '时间窗起点（秒）' },
        end: { type: 'number', description: '时间窗终点（秒）' },
        quality: { type: 'string', description: 'B 站清晰度：best/1080/720/480（默认 best）' },
        page: { type: 'integer', description: 'B 站分 P 序号' },
        lang: { type: 'string', description: '转写语言，默认 zh（auto=自动检测）' },
        asr: { type: 'string', description: 'auto=字幕可信就用字幕、否则 whisper（默认）；whisper=强制本地转写；sub=只用字幕' },
        force: { type: 'boolean', description: '强制重下/重转写/重抓帧' },
        excerpt: { type: 'integer', description: 'read 内联转写字数上限（默认 4000）' },
      },
      timeoutMs: 1800000,
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true }, out: { type: 'string' }, id: { type: 'string' }, title: { type: 'string' }, dir: { type: 'string' }, transcript: { type: 'string' }, frameCount: { type: 'integer' }, grid: { type: 'string' } } },
        render(args, value) { return [{ type: 'text', text: value.ok ? String(value.out || '') : '❌ ' + String(value.out || '') }] },
      },
      execute: async (args) => {
        const action = String(args.action || 'read').trim().toLowerCase()
        const acts = ['read', 'transcript', 'frames', 'probe', 'list']
        if (!acts.includes(action)) return { ok: false, out: 'action 必须是 read|transcript|frames|probe|list' }
        if (action !== 'list' && !String(args.source || '').trim()) return { ok: false, out: '需要 source（B 站链接/BV号/本地路径/URL/已读 id）' }
        const cli = [action]
        const push = (k, v) => { if (v !== undefined && v !== null && String(v).trim() !== '') cli.push(k, String(v)) }
        if (action !== 'list') push('--source', args.source)
        push('--times', args.times); push('--grep', args.grep); push('--scene', args.scene)
        push('--every', args.every); push('--max', args.max); push('--start', args.start); push('--end', args.end)
        push('--quality', args.quality); push('--page', args.page); push('--lang', args.lang)
        push('--asr', args.asr); push('--excerpt', args.excerpt)
        if (args.force) cli.push('--force')
        const r = await runVideoPy(cli, 1800000)
        if (!r.json) {
          const hint = r.killed ? '（超时被中断）' : ''
          return { ok: false, out: `视频工具执行失败${hint}：` + trunc((r.stderr || r.stdout || '').slice(-1800), 1800) }
        }
        const j = r.json
        if (!j.ok) return { ok: false, out: '读取失败：' + (j.error || '未知错误') }
        const id = j.id || ''
        if (action === 'list') {
          const items = j.items || []
          return {
            ok: true, id: '', title: `已读视频 ${items.length} 个`, dir: j.root || '',
            out: [`已读视频 ${items.length} 个（缓存根目录 ${j.root || '-'}）：`,
              ...items.map((x) => `· ${x.id}｜${x.duration}｜${x.segments} 段｜${x.frames} 帧｜${x.title}`)].join('\n'),
          }
        }
        if (action === 'probe') {
          const pages = (j.pages || []).slice(0, 8).map((p) => `  · p${p.page} ${p.title || ''}（${p.duration || 0}s）`).join('\n')
          return {
            ok: true, id, title: j.title || '', dir: j.dir || '',
            out: [
              `视频：${j.title || id}${j.part_title && j.part_title !== j.title ? '（' + j.part_title + '）' : ''}`,
              `来源：${j.url || '-'}｜时长 ${j.duration_text || fmtSec(j.duration)}｜UP ${j.uploader || '-'}`,
              j.cached ? `已缓存：${j.dir}${j.has_transcript ? '（已有转写）' : '（还没转写）'}` : '未下载（action=read 开始读）',
              pages ? '分 P：\n' + pages : '',
              j.desc ? '简介（仅背景，不代替转写）：' + String(j.desc).replace(/\s+/g, ' ').slice(0, 300) : '',
              j.hint || '',
            ].filter(Boolean).join('\n'),
          }
        }
        if (action === 'frames') {
          const frames = j.frames || []
          return {
            ok: true, id, title: j.title || '', dir: j.dir || '', grid: j.grid || '', frameCount: frames.length,
            out: [
              `抓帧 ${frames.length} 张｜${j.title || id}（${j.duration_text || fmtSec(j.duration)}）`,
              `工作目录：${j.dir}`,
              frameList(frames),
              j.grid ? `网格图：${j.grid}` : '',
              '看画面：用 read_image 读上面的路径（网格图一次可看多帧）。要别的时间点再调 action=frames。',
            ].filter(Boolean).join('\n'),
          }
        }
        if (action === 'transcript') {
          return {
            ok: true, id, title: j.title || '', dir: j.dir || '', transcript: j.txt || '',
            out: [
              `${j.title || id}（${j.duration_text || fmtSec(j.duration)}）｜来源 ${j.url || '-'}`,
              `转写 ${j.segments} 段 / ${j.chars} 字｜全文 ${j.txt}`,
              '',
              j.text || '（无匹配内容）',
            ].join('\n'),
          }
        }
        // read
        const t = j.transcript || {}
        const frames = j.frames || []
        return {
          ok: true, id, title: j.title || '', dir: j.dir || '', transcript: t.txt || '',
          frameCount: frames.length, grid: j.grid || '',
          out: [
            `已读视频：${j.title || id}${j.part_title && j.part_title !== j.title ? '（' + j.part_title + '）' : ''}`,
            `来源：${j.url || '-'}｜时长 ${j.duration_text || fmtSec(j.duration)}｜UP ${j.uploader || '-'}`,
            `工作目录：${j.dir}`,
            `转写：${t.source || '?'}（${t.segments || 0} 段 / ${t.chars || 0} 字）｜全文 ${t.txt}`,
            '',
            `自动抽帧 ${frames.length} 张${j.grid ? '（网格图 ' + j.grid + '）' : ''}：`,
            frameList(frames),
            '',
            '【转写摘录】',
            t.text || '（无语音/无转写）',
            '',
            `按句子看画面 → action=frames source=${id} grep=关键词；指定时间 → times=03:12,05:40`,
          ].join('\n'),
        }
      },
    })

    /* ================= 聊天框命令：/handoff（2026-10-20） =================
     * 用户原话：「要不把自动交接做成聊天框一个按钮」。
     * 这里先给一个 composer 命令入口（打字 `/` 就能看到）：默认只预览，`/handoff run` 才真交接。
     * 复用工具定义本身（ctx.tools.get('n2v_handoff')）⇒ 不复制第二套交接逻辑（双份必漂移）。
     */
    if (ctx.commands && typeof ctx.commands.register === 'function') {
      try {
        const off = ctx.commands.register({
          name: 'handoff',
          description: '交接当前会话到下一代：默认只预览（零副作用）；输入「run」才执行',
          input: { hint: 'run = 执行交接；留空 = 预览' },
          handler: async (inv) => {
            const raw = String((inv && inv.rawInput) || '').trim()
            const run = /^(run|go|执行|确认)$/i.test(raw)
            const def = ctx.tools.get('n2v_handoff')
            if (!def || typeof def.execute !== 'function') return { kind: 'error', text: '找不到 n2v_handoff 工具（n2v-tools 插件未加载？）' }
            const sid = (() => { try { const a = inv && inv.agent; return a && a.session && a.session.id ? String(a.session.id) : '' } catch (e) { return '' } })()
            if (!sid) return { kind: 'error', text: '拿不到当前会话 id，无法交接。' }
            try {
              const r = await def.execute({ action: run ? 'run' : 'preview', session: sid }, { agent: inv.agent })
              return r && r.ok ? { kind: 'success', text: String(r.out || '') } : { kind: 'error', text: String((r && r.out) || '交接失败') }
            } catch (e) {
              return { kind: 'error', text: '交接失败：' + (e && e.message ? e.message : String(e)) }
            }
          },
        })
        if (off) disposers.push(off)
      } catch (e) {
        console.error('[n2v-tools] /handoff 命令注册失败：', e && e.message ? e.message : e)
      }
    }

    /* ================= 浏览器按钮入口：POST /n2v/handoff（2026-10-20） =================
     * 给「聊天框一个按钮」用（客户端插件 n2v-tools-ui 的 composer 按钮直接 POST 这里）。
     * 与 /handoff 命令、n2v_handoff 工具共用同一套执行（ctx.tools.get('n2v_handoff')）。
     * 同源页面调用，无需额外鉴权（DSH web 自身的会话信任已覆盖）。
     */
    try {
      const web = typeof ctx.get === 'function' ? ctx.get('webServer') : undefined
      if (web && typeof web.register === 'function') {
        const off = web.register({
          kind: 'exact',
          path: '/n2v/handoff',
          handler: async (req, res) => {
            const send = (code, obj) => {
              try {
                res.statusCode = code
                res.setHeader('content-type', 'application/json; charset=utf-8')
                res.setHeader('cache-control', 'no-store')
                res.end(JSON.stringify(obj))
              } catch (e) { /* client gone */ }
            }
            if (req.method !== 'POST') return send(405, { ok: false, error: 'POST only' })
            let raw = ''
            try {
              for await (const chunk of req) { raw += chunk; if (raw.length > 200000) break }
            } catch (e) { /* ignore */ }
            let body = {}
            try { body = JSON.parse(raw || '{}') || {} } catch (e) { body = {} }
            const action = body.action === 'run' ? 'run' : 'preview'
            const def = ctx.tools.get('n2v_handoff')
            if (!def || typeof def.execute !== 'function') return send(500, { ok: false, error: 'n2v_handoff 工具不可用' })
            try {
              // ⚠️ 不能带 `undefined` 值的键：工具参数校验要求 lossless JSON（undefined 不是）
              const handoffArgs = { action }
              const sid = String(body.sessionId || '').trim()
              // 按钮在 n2v 项目会话里也必须能用：**按绑定自动走项目模式**（通用模式会因"绑定代"被拦下，
              //   而且通用模式不改 .project-sessions.json ⇒ 绑定漂移）。非绑定会话才走通用模式。
              const bound = sid ? Object.entries(readBinds()).find(([, b]) => b && b.sessionId === sid) : null
              if (bound) {
                handoffArgs.project = bound[0]
                handoffArgs.reason = '聊天框「交接」按钮'
              } else if (sid) {
                handoffArgs.session = sid
              }
              for (const k of ['cwd', 'title', 'note', 'instruction']) {
                if (body[k]) handoffArgs[k] = String(body[k])
              }
              const r = await def.execute(handoffArgs, {})
              return send(200, { ok: !!(r && r.ok), mode: bound ? 'project' : 'session', out: (r && r.out) || '', gen: r && r.gen, sessionId: r && r.sessionId })
            } catch (e) {
              return send(500, { ok: false, error: String((e && e.message) || e) })
            }
          },
        })
        if (off) disposers.push(off)
        /* 交接状态（只读）：上下文面板里的交接块用它读「第几代/绑定项目/阈值/PUA·专家开关」。
         * 走 DSH 自身 webServer（3080 同源）⇒ 客户端 fetch 不需要 CORS，也不需要用户在别的端口放权限。 */
        /* 工具管理器自动拉起（同源，无需 CORS / 额外鉴权）：面板探测不到 8890 时调用。 */
        const offEnsure = web.register({
          kind: 'exact',
          path: '/n2v/manager/ensure',
          handler: async (req, res) => {
            const send = (code, obj) => {
              try {
                res.statusCode = code
                res.setHeader('content-type', 'application/json; charset=utf-8')
                res.setHeader('cache-control', 'no-store')
                res.end(JSON.stringify(obj))
              } catch (e) { /* client gone */ }
            }
            if (req.method !== 'POST' && req.method !== 'GET') return send(405, { ok: false, error: 'POST/GET only' })
            try { return send(200, await ensureManagerUp()) } catch (e) { return send(500, { ok: false, error: String((e && e.message) || e) }) }
          },
        })
        if (offEnsure) disposers.push(offEnsure)
        const off2 = web.register({
          kind: 'exact',
          path: '/n2v/handoff/state',
          handler: async (req, res) => {
            const send = (code, obj) => {
              try {
                res.statusCode = code
                res.setHeader('content-type', 'application/json; charset=utf-8')
                res.setHeader('cache-control', 'no-store')
                res.end(JSON.stringify(obj))
              } catch (e) { /* client gone */ }
            }
            if (req.method !== 'GET') return send(405, { ok: false, error: 'GET only' })
            let sid = ''
            try { sid = String(new URL(req.url, 'http://127.0.0.1').searchParams.get('session') || '') } catch (e) { /* ignore */ }
            const bound = sid ? Object.entries(readBinds()).find(([, b]) => b && b.sessionId === sid) : null
            const cr = await wbFetch('/api/auto-config', { method: 'GET' }, 8000)
            const cfg = (cr.json && !cr.error) ? cr.json : null
            const b = bound ? bound[1] : null
            return send(200, {
              ok: true, sessionId: sid || null,
              project: bound ? bound[0] : null,
              gen: b && Number.isInteger(b.gen) ? b.gen : null,
              binding: b ? { title: b.title || null, autoAt: b.autoAt || null, archivedOld: (b.history || []).slice(-1)[0] || null, historyCount: (b.history || []).length } : null,
              cfg: cfg ? { softAt: cfg.softAt, hardAt: cfg.hardAt, activeWithinH: cfg.activeWithinH, remindOnce: cfg.remindOnce, autoSwitch: cfg.autoSwitch, autoSwitchAfterMin: cfg.autoSwitchAfterMin, pua: cfg.pua == null ? 'auto' : cfg.pua, experts: cfg.experts == null ? 'auto' : cfg.experts } : null,
              workbench: !cr.error,
            })
          },
        })
        if (off2) disposers.push(off2)

        /* 会话 RPC 代理（同源、**不经过浏览器令牌墙**）：给工作台用（2026-10-21）。
         * 病因：工作台一直是"拿 dsh web 打印的带 token URL 换 cookie → 再调 /api/<method>"；
         *   而 token 只活在启动那一刻的日志里 ⇒ **工作台一重启就可能 401**，接着看门狗变瞎、
         *   /api/send 502、换代会话失败（本次实测就是：我重启工作台后所有 RPC 变 401）。
         * 这个插件跑在宿主进程里、直接有 sessionController ⇒ 做一层白名单代理，工作台不再依赖 token。
         * 只暴露会话域读/写必需的四件事：list / projections / create / rename / prompt。 */
        const off3 = web.register({
          kind: 'exact',
          path: '/n2v/session',
          handler: async (req, res) => {
            const send = (code, obj) => {
              try {
                res.statusCode = code
                res.setHeader('content-type', 'application/json; charset=utf-8')
                res.setHeader('cache-control', 'no-store')
                res.end(JSON.stringify(obj))
              } catch (e) { /* client gone */ }
            }
            if (req.method !== 'POST') return send(405, { ok: false, error: 'POST only' })
            let raw = ''
            try { for await (const chunk of req) { raw += chunk; if (raw.length > 2000000) break } } catch (e) { /* ignore */ }
            let body = {}
            try { body = JSON.parse(raw || '{}') || {} } catch (e) { body = {} }
            const op = String(body.op || '')
            const args = body.args && typeof body.args === 'object' ? body.args : {}
            const sc = ctx.sessionController
            if (!sc) return send(503, { ok: false, error: 'host 没有 sessionController（本部署不支持）' })
            const ac = new AbortController()
            const timer = setTimeout(() => ac.abort(), 90000)
            try {
              let value
              if (op === 'list') value = await sc.list({}, ac.signal)
              else if (op === 'projections') value = await sc.projections(args, ac.signal)
              else if (op === 'create') value = await sc.create(args)
              else if (op === 'rename') value = await sc.rename(args)
              else if (op === 'prompt') value = await sc.prompt(args, ac.signal)
              else if (op === 'goal-pause') {
                const sid2 = String(args.sessionId || '')
                if (!sid2) return send(400, { ok: false, error: 'goal-pause 需要 sessionId' })
                // 不活跃的会话：进程内的续跑授权本来就不存在 ⇒ 不动它（避免为关目标把旧会话重新拉起来）
                let live = null
                try { live = ctx.sessions.get(sid2) } catch (e) { live = null }
                if (!live) return send(200, { ok: true, skipped: '会话不活跃（目标续跑已停）' })
                const agent2 = await agentOfSession(sid2)
                if (!agent2) return send(200, { ok: false, error: 'resolveAgent 失败' })
                const p2 = await pauseAgentGoal(agent2)
                return send(200, p2)
              }
              else return send(400, { ok: false, error: 'op 必须是 list|projections|create|rename|prompt' })
              return send(200, { ok: true, value })
            } catch (e) {
              return send(500, { ok: false, error: String((e && e.message) || e) })
            } finally { clearTimeout(timer) }
          },
        })
        if (off3) disposers.push(off3)

        /* 换代决策（跨代上下文视图）：GET /n2v/generations?session=<sid>
         * 用户指出：「上下文面板可以辅助是否交接的判断,不同代会话肯定不用同一个上下文面板的啊」
         * ⇒ 每代会话的面板只看得到**自己**的上下文；判断"该不该换"必须把**同项目各代**摆在一起比。
         * 这里用宿主自己的 session.list 投影（不需要浏览器令牌、不依赖工作台），
         * 按 .project-sessions.json 的 history 把同一项目的旧代一起列出来；再附上"其它活跃项目的当前代"。
         * 只读，无副作用。 */
        const off4 = web.register({
          kind: 'exact',
          path: '/n2v/generations',
          handler: async (req, res) => {
            const send = (code, obj) => {
              try {
                res.statusCode = code
                res.setHeader('content-type', 'application/json; charset=utf-8')
                res.setHeader('cache-control', 'no-store')
                res.end(JSON.stringify(obj))
              } catch (e) { /* client gone */ }
            }
            if (req.method !== 'GET') return send(405, { ok: false, error: 'GET only' })
            let sid = ''
            try { sid = String(new URL(req.url, 'http://127.0.0.1').searchParams.get('session') || '') } catch (e) { /* ignore */ }
            const cfg = readAutoCfgFile()
            const binds = readBinds()
            const bound = sid ? Object.entries(binds).find(([, b]) => b && b.sessionId === sid) : null
            const project = bound ? bound[0] : null
            const b = bound ? bound[1] : null
            const win = (cp) => (cp && typeof cp.contextWindow === 'number' && cp.contextWindow > 0) ? cp.contextWindow : 1000000
            const levelOf = (tokens, w) => tokens == null ? '?' : (tokens >= cfg.hardAt ? 'hard' : tokens >= cfg.softAt ? 'soft' : 'ok')
            let items = []
            try {
              const ac = new AbortController()
              const v = await ctx.sessionController.list({}, ac.signal)
              items = (v && v.items) || []
            } catch (e) {
              return send(500, { ok: false, error: 'session.list 读取失败：' + String((e && e.message) || e) })
            }
            const byId = new Map(items.map((x) => [x.sessionId, x]))
            /* v17：list 快照拿不到压力时补一次**精确投影**（每代一次 RPC，面板打开才发生，可接受） */
            const rowP = async (id, gen, isCurrent) => {
              const s = byId.get(id)
              const p = await pressureOfSession(id, s)
              const tokens = p.tokens
              const w = p.window
              return {
                sessionId: id, gen, current: !!isCurrent, present: !!s,
                tokens, window: w,
                pct: tokens == null ? null : Math.round((tokens / w) * 1000) / 10,
                level: levelOf(tokens, w),
                running: !!(s && s.running), updatedAt: s ? s.updatedAt : null,
              }
            }
            const rows = []
            if (b) {
              const cur = b.gen || 1
              rows.push(await rowP(b.sessionId, cur, true))
              const hist = (b.history || []).slice().reverse()   // history 旧→新 ⇒ 反转成"最近的前一代"在前
              for (let i = 0; i < hist.length; i++) rows.push(await rowP(hist[i], Math.max(1, cur - 1 - i), false))
            } else if (sid) {
              rows.push(await rowP(sid, null, true))
            }
            const others = []
            for (const [name, bb] of Object.entries(binds)) {
              if (!bb || !bb.sessionId || name === project) continue
              const s = byId.get(bb.sessionId)
              if (!s) continue
              const recent = s.updatedAt && Date.now() - s.updatedAt < 12 * 3600 * 1000
              if (!s.running && !recent) continue
              const p = await pressureOfSession(bb.sessionId, s)
              others.push({ project: name, gen: bb.gen || 1, sessionId: bb.sessionId, pct: p.tokens == null ? null : Math.round((p.tokens / p.window) * 1000) / 10, level: levelOf(p.tokens, p.window), running: !!s.running })
              if (others.length >= 5) break
            }
            return send(200, {
              ok: true, sessionId: sid || null, project, gen: b ? (b.gen || 1) : null,
              cfg: { softAt: cfg.softAt, hardAt: cfg.hardAt, pua: cfg.pua, experts: cfg.experts },
              rows, others, autoAt: b ? (b.autoAt || null) : null, historyCount: b ? (b.history || []).length : 0,
            })
          },
        })
        if (off4) disposers.push(off4)
      }
    } catch (e) {
      console.error('[n2v-tools] /n2v/handoff 路由注册失败：', e && e.message ? e.message : e)
    }

    return () => { for (const d of disposers.splice(0)) d() }
  },
}

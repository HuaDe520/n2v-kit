// @dsh-local/n2v-tools —— 把 n2v/s2v 工具链暴露成 DSH 工具
// 目的：agent 不靠记忆猜 bash，直接调用：
//   n2v_service   服务状态/起停/打开
//   n2v_watchdog  看门狗状态/启动/确保
//   n2v_sync      同步体检/执行（dry-run 默认）
//   n2v_features  统一开关读取/设置
//   n2v_send      跨代会话投递（旧代在干活 → 报告发给新一代）
//   n2v_handoff   换代（preview 零副作用 / run 真拉起接手的下一代）
//   n2v_ctx       上下文压力与运行态（换代判据）
//   n2v_comfy     ComfyUI 状态/队列/打断/重启（卡死自救）
//   n2v_check     项目门禁全套（交付前跑；附带宫殿/偏好双份漂移核验）
//   n2v_palace    技能宫殿：status/check/rebuild/routes/play/search
//   n2v_prefs     偏好真源：status/list/add/inject/due（add 一次写全三处）
import { defineTool } from '@deepseek-ai/dsh-tools'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs'
import path from 'node:path'
import { readFeatures, writeFeatures, DEFAULTS as FEATURE_DEFAULTS } from 'file:///D:/dsh/n2v-kit/shared/features.mjs'

const execFileP = promisify(execFile)
const KIT = 'D:/dsh/n2v-kit'
const NODE = process.execPath
const SERVICES = ['workbench', 'workshop', 'comfy', 'monitor', 'watchdog', 'comfywatch', 'manager']
const WATCHDOGS = ['monitor', 'watchdog', 'comfywatch']
const WORKBENCH = process.env.N2V_WORKBENCH_URL || 'http://127.0.0.1:8898'
const BINDS = 'D:/dsh/n2v-projects/.project-sessions.json'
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
const PROJECTS_ROOT = process.env.N2V_PROJECTS_ROOT || 'D:/dsh/n2v-projects'
const COMFY = process.env.N2V_COMFY_URL || 'http://127.0.0.1:8188'
const MANAGER = process.env.N2V_MANAGER_URL || 'http://127.0.0.1:8890'
const PREFS_INJECT = process.env.N2V_INJECT_FILE || 'D:/dsh/output/experience/prefs-inject.md'
const PREFS_USER = process.env.N2V_PREFS_ROOT || 'D:/dsh/output/experience/prefs/user'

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

export default {
  inject: ['tools'],
  apply(ctx) {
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
      description: '换代（自动交接）：把项目切到下一代并把「接手指令」投进新会话——run 会真的拉起新会话开干（花 token）。先 preview 看会换成哪一代（零副作用）；更新完 00-HANDOFF.md 再 run。旧代还在跑长任务时不要换代（双主人）。',
      parameters: {
        action: { type: 'string', required: true, description: 'preview（只回执，不切）| run（真切换）' },
        project: { type: 'string', required: true, description: 'n2v-projects 下的项目名（交接按项目名，不是会话 id）' },
        reason: { type: 'string', description: '交接原因，会写进接手指令（run 用，例如「上下文达阈值/任务边界」）' },
        expect_gen: { type: 'integer', description: '幂等闸门：只在绑定仍是这一代时才切；不一致回 skipped（并发下是正常结果，不是失败）' },
        allow_repeat: { type: 'boolean', description: '越过 1 小时换代冷却（人工确认要连切时才给）' },
      },
      timeoutMs: 180000,
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true }, out: { type: 'string' }, gen: { type: 'integer' }, sessionId: { type: 'string' }, skipped: { type: 'boolean' } } },
        render(args, value) { return [{ type: 'text', text: (value.ok ? '✅ ' : '❌ ') + (value.out || '') }] },
      },
      execute: async (args) => {
        const action = String(args.action || '').trim()
        if (!['preview', 'run'].includes(action)) return { ok: false, out: 'action 必须是 preview|run' }
        const project = String(args.project || '').trim()
        if (!project) return { ok: false, out: '必须给 project（项目名）——不带名字的交接会建出 cwd=项目根、指令写着 undefined 的会话。' }
        const body = { name: project, dry: action === 'preview' }
        if (args.reason) body.reason = String(args.reason)
        if (Number.isInteger(args.expect_gen)) body.expectGen = args.expect_gen
        if (args.allow_repeat === true) body.allowRepeat = true
        const r = await wbFetch('/api/auto-handoff', { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(body) }, 170000)
        if (r.error) return { ok: false, out: '换代请求失败：' + r.error + '\n' + DOWN_HINT }
        if (!r.json) return { ok: false, out: '换代失败：HTTP ' + r.status + ' ' + trunc(r.text, 300) }
        if (!r.json.ok) return { ok: false, out: '换代失败：' + (r.json.error || JSON.stringify(r.json).slice(0, 300)) }
        if (r.json.dry) return { ok: true, out: `预览：会换成第 ${r.json.wouldGen} 代（标题 ${r.json.wouldTitle}），当前会话 ${r.json.oldSessionId || '(无)'} → 旧会话改名存档。没有产生任何副作用。` }
        if (r.json.skipped) return { ok: true, skipped: true, gen: r.json.gen, sessionId: r.json.sessionId, out: '本次未切换：' + (r.json.why || '(无原因)') }
        return { ok: true, gen: r.json.gen, sessionId: r.json.sessionId, out: `已切到第 ${r.json.gen} 代（${r.json.title || r.json.sessionId}）；接手指令已投递，旧会话已改名存档。` }
      },
    })

    reg({
      name: 'n2v_ctx',
      description: '查上下文压力与运行态（换代判据）：pressureTokens / contextWindow 百分比、是否在跑、当前是第几代。默认软阈值 24%、硬阈值 48%（以工作台 env N2V_AUTO_SOFT_AT / N2V_AUTO_FORCE_AT 为准）。到软阈值→任务/集边界主动交接；到硬阈值→尽快交接（看门狗约 25 分钟后空闲自动换）。',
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
        const tokens = typeof cp.pressureTokens === 'number' ? cp.pressureTokens : (cb.systemTokens || 0) + (cb.messageTokens || 0) + (cb.toolsTokens || 0)
        const win = typeof cp.contextWindow === 'number' ? cp.contextWindow : 1000000
        const pct = win > 0 ? (tokens / win) * 100 : 0
        const run = await wbFetch('/api/sessions', { method: 'GET' }, 20000)
        const me = run.json && Array.isArray(run.json.items) ? run.json.items.find((s) => s.sessionId === sid) : null
        const st = r.json.sessionStats || {}
        const advice = pct >= 48 ? '已过硬阈值：尽快交接（看门狗空闲约 25 分钟后会自动换）' : pct >= 24 ? '已过软阈值：任务/集边界建议主动交接' : '压力正常，可继续'
        return {
          ok: true, sessionId: sid, gen, running: !!(me && me.running), pressureTokens: tokens, contextWindow: win,
          out: [
            `会话 ${sid}${proj ? '（' + proj + '·gen' + gen + '）' : ''}${me && me.running ? ' ⏳运行中' : ' ·空闲'}`,
            `上下文 ≈ ${Math.round(tokens / 1000)}k / ${Math.round(win / 1000)}k（${pct.toFixed(1)}%）`,
            `默认阈值：软 ${Math.round(win * 0.24 / 1000)}k（24%）｜硬 ${Math.round(win * 0.48 / 1000)}k（48%）`,
            `回合/步：${st.turns != null ? st.turns : '?'} / ${st.steps != null ? st.steps : '?'}`,
            advice,
          ].join('\n'),
        }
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

    return () => { for (const d of disposers.splice(0)) d() }
  },
}

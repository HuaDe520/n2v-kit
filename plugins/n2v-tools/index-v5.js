// @dsh-local/n2v-tools —— 把 n2v/s2v 工具链暴露成 DSH 工具
// 目的：agent 不靠记忆猜 bash，直接调用：
//   n2v_service   服务状态/起停/打开
//   n2v_watchdog  看门狗状态/启动/确保
//   n2v_sync      同步体检/执行（dry-run 默认）
//   n2v_features  统一开关读取/设置
//   n2v_send      跨代会话投递（旧代在干活 → 报告发给新一代）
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

    return () => { for (const d of disposers.splice(0)) d() }
  },
}

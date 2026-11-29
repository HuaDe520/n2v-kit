// @dsh-local/n2v-tools —— 把 n2v/s2v 工具链暴露成 DSH 工具
// 目的：agent 不靠记忆猜 bash，直接调用：
//   n2v_service   服务状态/起停/打开
//   n2v_watchdog  看门狗状态/启动/确保
//   n2v_sync      同步体检/执行（dry-run 默认）
//   n2v_features  统一开关读取/设置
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

    return () => { for (const d of disposers.splice(0)) d() }
  },
}

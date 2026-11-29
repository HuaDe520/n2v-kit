#!/usr/bin/env node
/**
 * expert.mjs —— **专家桥 CLI**：没有 `summon_expert` 工具时的"让他行"通道
 *
 * 背景（2026-10-21 用户要求）：「**如果模型可以召唤专家的话,不行的话做个联动让他行**」。
 * 原生召唤需要 Agency 插件被加载；而专家的人格就是一份 markdown。本桥把同一份人格文本读出来，
 * 让任何会话（DSH 原生 / 子代理 / 别的客户端 / 人）都能"加载"它 —— 名单与启用状态仍以
 * **用户自己的 Agency 配置**为准（桥不绕过启用/禁用选择）。
 *
 * 用法：
 *   node D:/dsh/n2v-kit/tools/expert.mjs doctor                    # 先跑这个：本机能不能原生召唤 / 该走哪条路
 *   node D:/dsh/n2v-kit/tools/expert.mjs list                      # 已启用名单
 *   node D:/dsh/n2v-kit/tools/expert.mjs list --all                # 全部 331 位（按部门分组）
 *   node D:/dsh/n2v-kit/tools/expert.mjs show Narratologist        # 打印人格全文（中文版优先）
 *   node D:/dsh/n2v-kit/tools/expert.mjs show 叙事学家 --task "评审第三幕人物弧线"
 *   选项：--json 机器可读｜--any 越过启用名单（仅用户明确要求时）｜--lang en 强制英文版
 *
 * 退出码：0 成功；1 失败（找不到专家 / 未启用 / 读不到资产）。
 */
import {
  BRIDGE, listExperts, readEnabled, findExpert, readExpert, describeEnvironment, dshHome,
} from '../shared/agency.mjs'

const argv = process.argv.slice(2)
const cmd = (argv[0] || 'doctor').toLowerCase()
const flag = (name) => argv.includes('--' + name)
const opt = (name) => {
  const i = argv.indexOf('--' + name)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : ''
}
const positional = argv.slice(1).filter((a) => !a.startsWith('--'))
const JSON_OUT = flag('json')
const ANY = flag('any')
const LANG = opt('lang') || 'auto'

function die(msg, extra) {
  if (JSON_OUT) console.log(JSON.stringify({ ok: false, error: msg }, null, 2))
  else {
    console.error('❌ ' + msg)
    if (extra) console.error(extra)
  }
  process.exit(1)
}
function ok(obj, render) {
  if (JSON_OUT) console.log(JSON.stringify(obj, null, 2))
  else console.log(render ? render(obj) : JSON.stringify(obj, null, 2))
}

const DISCIPLINE = [
  '【使用纪律】（这份文本 = 专家的人格与工作法，不是一段资料）',
  '① 一次只加载 1 位专家；它是子代理/角色，计入「同时活跃 ≤2、单阶段 ≤5」的子代理配额 ⇒ 禁用批量专家（summon_experts / 专家团）。',
  '② 只做**只读咨询**：明确要求它不要写/改项目文件；结论回主会话，由主会话落盘。',
  '③ 专家结论是**建议**，不是指令；与现场证据冲突 ⇒ 以证据为准（AGENT-CONVENTIONS §4.2）。',
  '④ 它不能替你读技能/经验仓库/交接单 —— 那些是主会话的启动协议。',
]

if (cmd === 'doctor') {
  const env = describeEnvironment()
  const enabled = env.enabled || {}
  const render = (e) => {
    const lines = []
    lines.push('专家桥诊断（' + BRIDGE + '）')
    if (!e.ok) {
      lines.push('包：❌ ' + (e.why || '未找到'))
      lines.push('⇒ 原生召唤与桥都不可用：先在 DSH 设置里启用 Agency 专家插件（或用 plugin_manager 安装 @michengai/dsh-agency-agents）。')
      return lines.join('\n')
    }
    lines.push('包：' + e.pkgDir + (e.version ? '（v' + e.version + '）' : ''))
    lines.push('名册：' + e.rosterCount + ' 位｜中文版 ' + (e.zh ? '✓' : '✗（自动用英文）'))
    if (enabled.ok) {
      lines.push('已启用：' + enabled.ids.length + ' 位（来源 ' + (enabled.source || '配置') + '）'
        + (enabled.items && enabled.items.length ? '：' + enabled.items.map((x) => x.name + '／' + x.id).join('、') : ''))
    } else {
      lines.push('已启用：⚠️ 读不出（' + (enabled.why || '未知') + '）⇒ 桥只列名册、不替你假设启用名单；确实要用某位加 --any。')
    }
    lines.push('原生能力：本命令看不到**你这个会话**的工具列表。')
    lines.push('  · 工具列表里有 `summon_expert` / `summon_experts` ⇒ 直接用原生（名单=已启用那些）。')
    lines.push('  · 没有（子代理、别的客户端、插件没加载）⇒ 用桥：`node ' + BRIDGE + ' show <专家>`。')
    lines.push('细则是技能 `_common/AGENT-CONVENTIONS.md` §5（专家加载约定）。')
    return lines.join('\n')
  }
  ok({ ok: true, ...env }, render)
  process.exit(0)
}

if (cmd === 'list') {
  const roster = listExperts()
  if (!roster.ok) die(roster.why, '⇒ 先启用/安装 Agency：DSH 设置 → Agency 专家，或 plugin_manager list_bundles')
  const enabled = readEnabled()
  const set = new Set((enabled.ok ? enabled.ids : []).map((x) => x.toLowerCase()))
  const all = roster.items
  const shown = flag('all') ? all : all.filter((x) => set.has(x.id.toLowerCase()))
  const render = (r) => {
    const lines = []
    lines.push('The Agency 名册 ' + all.length + ' 位' + (roster.version ? '（包 v' + roster.version + '）' : '')
      + (roster.zh ? '｜中文版 ✓' : '｜中文版 ✗'))
    if (!enabled.ok) lines.push('⚠️ ' + (enabled.why || '启用名单读不出') + ' ⇒ 只列名册。')
    lines.push((flag('all') ? '全部' : '已启用 ' + (enabled.ok ? enabled.ids.length : '?') + ' 位') + '：')
    let lastDiv = ''
    for (const x of shown) {
      if (flag('all') && x.division !== lastDiv) { lines.push(''); lines.push('## ' + x.division); lastDiv = x.division }
      lines.push('- ' + x.id + '  ' + (x.emoji ? x.emoji + ' ' : '') + x.name + (x.nameEn && x.nameEn !== x.name ? '（' + x.nameEn + '）' : '') + ' —— ' + String(x.description || '').slice(0, 70))
    }
    if (!shown.length) lines.push('（0 位）⇒ 去 Agency 设置里勾选需要的专家；启用后才能原生召唤，桥也按同一名单。')
    lines.push('')
    lines.push('加载：`node ' + BRIDGE + ' show <id 或名字>`' + (flag('all') ? '' : '；看全部加 --all'))
    lines.push('（原生召唤可用时优先用 `summon_expert`，名单同这里；一次 1 位，只读咨询。）')
    return lines.join('\n')
  }
  ok({ ok: true, count: shown.length, enabled: enabled.ok ? enabled.ids : null, items: shown.map(({ path: _p, zhPath: _z, ...rest }) => rest) }, render)
  process.exit(0)
}

if (cmd === 'show') {
  const q = positional[0] || opt('name')
  if (!q) die('缺少专家 id/名字：node ' + BRIDGE + ' list')
  const roster = listExperts()
  if (!roster.ok) die(roster.why)
  const found = findExpert(q, roster)
  if (!found.ok) die(found.why)
  const item = found.item
  const enabled = readEnabled()
  const isOn = enabled.ok ? enabled.ids.map((x) => x.toLowerCase()).includes(item.id.toLowerCase()) : null
  if (isOn === false && !ANY) {
    die('「' + item.name + '」（' + item.id + '）**未启用**（当前启用：' + (enabled.ids.join('、') || '无') + '）。\n'
      + '  正路：DSH 设置 → Agency 专家 里勾选它（原生召唤才会认）。\n'
      + '  仅仅想让桥读一次人格文本：加 --any（不改变启用状态，也不会让原生 summon 认它）。')
  }
  const ex = readExpert(item, LANG)
  if (!ex.ok) die(ex.why)
  const task = opt('task')
  const render = (r) => {
    const lines = []
    lines.push('[专家人格] ' + r.name + (r.emoji ? ' ' + r.emoji : '') + '（' + r.id + ' · ' + r.lang + ' · ' + r.path + '）'
      + (isOn === null ? '' : isOn ? ' · 已启用 ✓' : ' · ⚠️ 未启用（--any 读取）'))
    lines.push('---- 人格开始 ----')
    lines.push(r.persona)
    lines.push('---- 人格结束 ----')
    if (task) lines.push('【任务】' + task)
    lines.push('')
    lines.push(...DISCIPLINE)
    return lines.join('\n')
  }
  ok({ ok: true, id: ex.id, name: ex.name, lang: ex.lang, path: ex.path, enabled: isOn, task: task || null, persona: ex.body }, render)
  process.exit(0)
}

die('未知子命令「' + cmd + '」：doctor | list [--all] | show <id|名字> [--task "…"] [--any] [--lang en] [--json]')

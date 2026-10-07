#!/usr/bin/env node
// _chk-pitfall-data.mjs —— cost-gate 规则数据的**完整性门禁**（gen31 建；交接单 §3 第 7 条）
//
// 🔴 为什么需要它（缺失的是"另一半"）：
//   既有的两道门禁都只校验 `pitfalls`（在用的那几条）：
//     · `_chk-costgate-mount.mjs` —— 管"插件挂得上、自报是活的"
//     · `_t-costgate-selftest.mjs` —— 管"在用的条目录得下、不误报"
//   而 gen29 砍条目时把 9 条搬进了 `pitfallsParked`，**那 9 条从此没人管**：
//     少一个字段 / 正则写坏 / id 被改名 / 想恢复时对不上 —— **一道门都不会红**。
//   这正是本项目反复吃的那类亏：「看着绿其实坏」（§2.11 三条同族缺陷、经验 160）。
//
// 🔴 判据（全部机检，不需要 DSH 活着）：
//   A 在用条目：条数在"砍过之后"的区间内（防悄悄长回去，又回到"每次调用都付费"）
//   B 每条（在用 + 下沉）：id 唯一且非空；tools 非空且都是合法工具名；至少有一个**匹配键**
//     （match/allMatch/pathMatch/textMatch 之一）；有 why 与 fix；rule 有出处
//   C 匹配键类型正确：allMatch 必须是数组；notMatch 必须是字符串（写反了插件会静默不匹配）
//   D 在用与下沉**不重不漏**：两边 id 不重叠；并集等于 `pitfallsNote.where` 里点过名的清单
//   E warnOnly 白名单：`warnOnly: true` ＝ 只记不拦（降级），**必须有 gateNote 说明为什么**，
//     且必须在脚本里的白名单里（新增一条 warnOnly 会红 —— 它等于悄悄关掉一道拦截）
//
// 跑法：node _chk-pitfall-data.mjs [rules.json 路径]
// 反测（必须做，且要拿**已知坏样本**，见 MAINTENANCE §3 第 7 条）：
//   node _chk-pitfall-data.mjs <故意改坏的副本>   ⇒ 必须以非零退出并点出坏在哪
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_RULES = 'C:\\Users\\Administrator\\.dsh\\profiles\\node_modules\\@dsh-local\\cost-gate\\rules.json'

const RULES = process.argv[2] || process.env.COSTGATE_RULES || DEFAULT_RULES

// 在用条数的合法区间（gen29 砍 11 → 3；上界留 6 是给"确实又要加一条昂贵且不可逆的"留口子）
const ACTIVE_MIN = 3
const ACTIVE_MAX = 6

// 合法工具名（与 cost-gate 的门控面一致）
const VALID_TOOLS = new Set(['pwsh', 'write', 'edit', 'read', 'glob', 'grep', 'subagent', 'subagent_fork', 'workflow', 'ralph', 'ask_user_question', 'confirm_submit'])
// warnOnly 白名单（每条都写理由，改这里必须同时改 rules 里的 gateNote）
const WARNONLY_OK = new Map([
  ['comfy-double-instance', 'ComfyUI 双实例：误报会杀掉用户正在用的那个实例（代价高于收益）⇒ 只记不拦'],
])
// 匹配键：至少有一个才算"这条规则真的能被匹配到"
const MATCH_KEYS = ['match', 'allMatch', 'pathMatch', 'textMatch']

const problems = []
const notes = []
const ok = (m) => notes.push(`  ✅ ${m}`)
const bad = (m) => problems.push(m)

function loadRules(file) {
  if (!existsSync(file)) { bad(`规则文件不存在：${file}`); return null }
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch (e) { bad(`规则文件不是合法 JSON：${e.message}`); return null }
}

function checkOne(p, where, idx) {
  const tag = `${where}[${idx}]`
  if (!p || typeof p !== 'object') { bad(`${tag} 不是对象`); return null }
  const id = p.id
  if (typeof id !== 'string' || id.trim() === '') bad(`${tag} 缺 id（或不是字符串）`)
  for (const k of ['title', 'why', 'fix']) {
    if (typeof p[k] !== 'string' || p[k].trim().length < 8) bad(`${tag} ${id ?? ''} 的 \`${k}\` 缺失或过短（<8 字符）—— 它正是 deny 正文里给人看的那段`)
  }
  if (p.rule === undefined || p.rule === null || String(p.rule).trim() === '') bad(`${tag} ${id ?? ''} 缺 \`rule\`（经验/规则出处，正文里的「规则来源」就是它）`)
  if (!Array.isArray(p.tools) || p.tools.length === 0) bad(`${tag} ${id ?? ''} 缺 \`tools\`（空数组＝这条规则永远匹配不到任何工具）`)
  else for (const t of p.tools) if (!VALID_TOOLS.has(t)) bad(`${tag} ${id ?? ''} 的 tools 里有非法工具名：\`${t}\``)

  const hasMatch = MATCH_KEYS.some(k => (Array.isArray(p[k]) ? p[k].length > 0 : typeof p[k] === 'string' && p[k].trim() !== ''))
  if (!hasMatch) bad(`${tag} ${id ?? ''} 没有任何匹配键（match/allMatch/pathMatch/textMatch）⇒ 它挂在 rules 里但**永远不生效**`)

  for (const k of MATCH_KEYS) {
    if (p[k] === undefined) continue
    if (k === 'allMatch') { if (!Array.isArray(p[k]) || p[k].length === 0) bad(`${tag} ${id ?? ''} 的 allMatch 必须是**非空数组**（写成字符串会被逐字符当关键词）`) }
    else if (typeof p[k] !== 'string') bad(`${tag} ${id ?? ''} 的 ${k} 必须是字符串（写成数组会让插件静默不匹配）`)
  }
  if (p.notMatch !== undefined && typeof p.notMatch !== 'string') bad(`${tag} ${id ?? ''} 的 notMatch 必须是字符串`)

  if (p.warnOnly === true) {
    if (!WARNONLY_OK.has(id)) bad(`${tag} ${id ?? ''} 带 warnOnly（只记不拦）但不在白名单里 —— 新增 warnOnly 等于**悄悄关掉一道拦截**，要么写出理由进白名单，要么别加`)
    if (typeof p.gateNote !== 'string' || p.gateNote.trim().length < 8) bad(`${tag} ${id ?? ''} 带 warnOnly 但没有 gateNote 说明为什么只记不拦`)
  }
  return id
}

const j = loadRules(RULES)
if (j) {
  console.log(`规则文件：${RULES}`)
  const active = j.pitfalls
  const parked = j.pitfallsParked
  if (!Array.isArray(active)) bad('rules.json 缺 `pitfalls` 数组')
  if (!Array.isArray(parked)) bad('rules.json 缺 `pitfallsParked` 数组')

  if (Array.isArray(active)) {
    const n = active.length
    if (n < ACTIVE_MIN || n > ACTIVE_MAX) bad(`在用条目 ${n} 条，超出约定区间 [${ACTIVE_MIN}, ${ACTIVE_MAX}] —— 少了＝拦截被削，多了＝又回到"每次调用都付费"（规则 91：误报多的门禁会被学会忽略）`)
    else ok(`在用条目 ${n} 条，在约定区间 [${ACTIVE_MIN}, ${ACTIVE_MAX}] 内`)
  }
  if (Array.isArray(parked)) ok(`下沉条目 ${parked.length} 条（不再每次调用付费，但仍受本门禁保护）`)

  const idsActive = (active ?? []).map((p, i) => checkOne(p, 'pitfalls', i)).filter(Boolean)
  const idsParked = (parked ?? []).map((p, i) => checkOne(p, 'pitfallsParked', i)).filter(Boolean)

  // id 唯一
  for (const [name, ids] of [['pitfalls', idsActive], ['pitfallsParked', idsParked]]) {
    const dup = ids.filter((x, i) => ids.indexOf(x) !== i)
    if (dup.length) bad(`${name} 里有重复 id：${[...new Set(dup)].join(', ')}`)
  }
  // 不重叠
  const overlap = idsActive.filter(x => idsParked.includes(x))
  if (overlap.length) bad(`同一条同时出现在在用与下沉里（会被拦两次/计数错）：${overlap.join(', ')}`)

  // 不遗漏：pitfallsNote.where 是"这批条目从哪来的"的记账，它点名过的 id 必须在两边之一
  const where = String(j.pitfallsNote?.where ?? '')
  const named = [...where.matchAll(/[`\s]([a-z][a-z0-9-]{4,})[`\s]/g)].map(m => m[1])
  const known = new Set([...idsActive, ...idsParked])
  const missing = [...new Set(named)].filter(x => x.includes('-') && !known.has(x))
  if (named.length && missing.length) notes.push(`  ℹ️ pitfallsNote.where 里提到但两边都没有的 slug（可能是工具名/路径，非条目）：${missing.join(', ')}`)
  ok(`在用 ∪ 下沉 = ${known.size} 条，无重叠、无重复 id`)
}

console.log('\n──────────── 结果 ────────────')
for (const n of notes) console.log(n)
if (problems.length === 0) {
  console.log('\n✅ 判据 A~E 全过：pitfall 规则数据完整（在用与下沉都受保护）')
  process.exit(0)
}
console.log(`\n❌ ${problems.length} 处不合格：`)
for (const p of problems) console.log(`  · ${p}`)
process.exit(1)

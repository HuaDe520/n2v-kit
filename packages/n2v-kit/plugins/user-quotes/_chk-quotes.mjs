#!/usr/bin/env node
/**
 * user-quotes / _chk-quotes.mjs —— 台账门禁（挂进项目 _run-gates.ps1 或手动跑）
 *
 *   node _chk-quotes.mjs --project "D:\dsh\n2v-projects\高武万族我在模拟中飞升未来"
 *
 * 六道检查（任一 FAIL ⇒ exit 1）：
 *   ① open 台账里不得出现 sealed 的原文（逐条子串比对）
 *   ② 条目 schema：id/digest 唯一、open 行 text 非空、tombstone text 必须为 null
 *   ③ AGENTS.md 块存在、marker 成对、≤ 预算
 *   ④ 块内不得含 sealed 原文（防手滑把封存内容贴进入口）
 *   ⑤ 口径卡可重复生成（两次 buildBlock 完全一致 ⇒ 幂等/无时间戳漂移）
 *   ⑥ 项目目录下的 md 里不出现 sealed 存储路径
 */
import fs from 'node:fs'
import path from 'node:path'
import { projectPaths, readOpen, readSealed, loadIndex } from './core.mjs'
import { buildBlock, readAgentsBlock, BEGIN, END } from './inject.mjs'

const MAX_CHARS = 1400
const args = process.argv.slice(2)
const pi = args.indexOf('--project')
const project = pi >= 0 ? args[pi + 1] : ''
if (!project) { console.error('用法: node _chk-quotes.mjs --project <项目目录>'); process.exit(2) }

const fails = []
const oks = []
const ok = (m) => oks.push(m)
const bad = (m) => fails.push(m)

const p = projectPaths(project)
const open = readOpen(project)
const sealed = readSealed(project)

/* ① sealed 文本泄漏到 open */
const sealedTexts = sealed.map((e) => String(e.text || '')).filter((t) => t.trim())
let leak1 = 0
for (const e of open) {
  if (!e.text) continue
  for (const t of sealedTexts) if (t.length > 8 && e.text.includes(t)) leak1++
}
leak1 ? bad(`① open 里有 ${leak1} 条包含 sealed 原文`) : ok('① open 无 sealed 原文')

/* ② schema：tombstone（open 里 text=null 的那行）与 sealed 是同一条目的两半，不算重复 */
const tombstones = open.filter((e) => e.visibility === 'sealed')
const realOpen = open.filter((e) => e.visibility !== 'sealed')
const byId = new Map()
for (const e of [...realOpen, ...sealed]) {
  if (!e.id || !e.digest) { byId.set('bad' + Math.random(), e); continue }
  const k = e.id
  if (byId.has(k)) byId.set(k + '#dup', e)
  else byId.set(k, e)
}
const dupI = [...byId.keys()].filter((k) => k.includes('#dup')).length
const badDigest = new Map()
for (const e of [...realOpen, ...sealed]) {
  if (!e.digest) continue
  badDigest.set(e.digest, (badDigest.get(e.digest) || 0) + 1)
}
const dupD = [...badDigest.values()].filter((n) => n > 1).length
const sealedIds = new Set(sealed.map((e) => e.id))
const orphanTomb = tombstones.filter((t) => !sealedIds.has(t.id)).length
const missingTomb = sealed.filter((s) => !tombstones.some((t) => t.id === s.id)).length
const badText = tombstones.filter((t) => t.text !== null).length
  + realOpen.filter((e) => typeof e.text !== 'string' || !e.text.trim()).length
;(dupD || dupI || orphanTomb || missingTomb || badText)
  ? bad(`② schema 异常：重复 digest=${dupD} 重复 id=${dupI} 孤立 tombstone=${orphanTomb} 缺 tombstone=${missingTomb} 坏文本=${badText}`)
  : ok(`② schema 干净（open ${realOpen.length} / tombstone ${tombstones.length} / sealed ${sealed.length}）`)

/* ③④ AGENTS.md 块 */
const blk = readAgentsBlock(project)
if (!blk) bad('③ AGENTS.md 里没有 USER-QUOTES 块（跑 node cli.mjs sync）')
else {
  if (!blk.block.startsWith(BEGIN) || !blk.block.endsWith(END)) bad('③ marker 不成对/被裁过')
  else ok('③ marker 成对')
  if (blk.block.length > MAX_CHARS + 200) bad(`③ 块超预算：${blk.block.length} 字 > ${MAX_CHARS + 200}`)
  else ok(`③ 块 ${blk.block.length} 字（预算 ${MAX_CHARS}）`)
  let leak2 = 0
  for (const t of sealedTexts) if (t.length > 8 && blk.block.includes(t)) leak2++
  leak2 ? bad(`④ 块内含 ${leak2} 条 sealed 原文`) : ok('④ 块内无 sealed 原文')
}

/* ⑤ 幂等 */
const a = buildBlock(project, { maxChars: MAX_CHARS }).block
const b = buildBlock(project, { maxChars: MAX_CHARS }).block
a === b ? ok('⑤ 口径卡可重复生成（无漂移）') : bad('⑤ 两次生成不一致（有随机/时间戳混入）')

/* ⑥ sealed 路径外泄 */
let leak3 = 0
try {
  const files = fs.readdirSync(p.projectDir).filter((f) => f.endsWith('.md'))
  for (const f of files) {
    const t = fs.readFileSync(path.join(p.projectDir, f), 'utf8')
    if (t.includes(p.sealed) || t.includes('user-quotes' + path.sep + p.slug)) leak3++
  }
} catch { /* ignore */ }
leak3 ? bad(`⑥ ${leak3} 个 md 里出现 sealed 路径`) : ok('⑥ 项目 md 里无 sealed 路径')

/* ⑦ 缓存守护：口径卡 24h 变更次数（每次变更 = system prompt 前缀断裂 = 整个上下文按未命中计费） */
try {
  const idx = loadIndex(p)
  const cut = Date.now() - 24 * 3600 * 1000
  const n = (idx.agentsHistory || []).filter((x) => Date.parse(x.at) > cut).length
  n > 3 ? bad(`⑦ 口径卡 24h 内变了 ${n} 次（>3）：每次变化都会让前缀缓存整体失效`) : ok(`⑦ 口径卡 24h 变更 ${n} 次（阈值 3）`)
} catch { ok('⑦ 无变更记录（首次）') }

for (const m of oks) console.log('PASS ' + m)
for (const m of fails) console.log('FAIL ' + m)
console.log(`\n-- open=${open.length} sealed=${sealed.length} ${fails.length ? `FAILED ${fails.length}` : 'ALL PASS'}`)
process.exit(fails.length ? 1 : 0)

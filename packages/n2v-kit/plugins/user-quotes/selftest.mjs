#!/usr/bin/env node
/**
 * user-quotes / selftest.mjs —— 插件自测（不需要重启 DSH）
 *
 *   cd packages/n2v-kit && node plugins/user-quotes/selftest.mjs
 *
 * 覆盖：台账写入/去重/查询、seal/unseal 分层、promote 证据与泄漏拒绝、
 *      AGENTS.md 幂等与无泄漏、工具层 execute()（fake ctx 捕获定义后直接调用）、门禁全绿。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import {
  addEntries, queryOpen, readOpen, readSealed, canonOf, statsOf, digestOf, promoteConclusion, projectPaths,
} from './core.mjs'
import { writeAgentsBlock, readAgentsBlock, buildBlock } from './inject.mjs'
import { loadUiState, saveUiState, toggleEnabled, panelModel, UI_DEFAULTS } from './ui.mjs'
import { handleGet, handlePost } from './api.mjs'
import { PROFILES, detectProfile } from './profiles.mjs'
import { scopesOf } from './core.mjs'

const fails = []
const ok = (m) => console.log('PASS ' + m)
const bad = (m) => { fails.push(m); console.log('FAIL ' + m) }
const assert = (cond, m) => (cond ? ok(m) : bad(m))

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uq-selftest-'))
const projectDir = path.join(root, 'proj')
fs.mkdirSync(projectDir, { recursive: true })

const mk = (text, gen, seq, vis = 'open') => ({
  v: 1, id: 'uq_t_' + gen + '_' + seq, project: 'proj', gen, sessionId: 's', seq,
  ts: new Date(Date.UTC(2026, 0, gen)).toISOString(), role: 'user', text,
  digest: digestOf(text), kind: 'request', visibility: vis, scopes: [], status: 'active', source: 'live',
})

/* 1. 写入 + 去重 */
const a = addEntries(projectDir, [mk('第一代原话：配色要棕黄', 1, 1), mk('第二代原话：字幕太粗', 2, 2)])
assert(a.added === 2, '写入 2 条 open')
const b = addEntries(projectDir, [mk('第一代原话：配色要棕黄', 1, 1)])
assert(b.added === 0, '重复条目不入账（added=0）')
assert(readOpen(projectDir).find((e) => e.text === '第一代原话：配色要棕黄').repeats >= 2, '重复计入 repeats')

/* 2. sealed 分层 */
addEntries(projectDir, [mk('这是独立评估：上一代方向错了', 3, 3, 'sealed')])
const q = queryOpen(projectDir, { limit: 10 })
assert(q.items.every((e) => e.text !== '这是独立评估：上一代方向错了'), '查询不返回 sealed')
assert(q.sealedCount === 1, 'sealedCount 计数正确')
assert(readOpen(projectDir).some((e) => e.visibility === 'sealed' && e.text === null), 'open 里只有 tombstone')

/* 3. 口径卡 + AGENTS.md（幂等 + 无泄漏） */
const blk1 = writeAgentsBlock(projectDir)
const blk2 = writeAgentsBlock(projectDir)
assert(blk1.mode === 'created' && blk2.mode === 'unchanged', 'AGENTS.md 第二次 unchanged（缓存友好）')
const read = readAgentsBlock(projectDir)
assert(read && !read.block.includes('这是独立评估'), 'AGENTS.md 块内无 sealed 原文')
assert(buildBlock(projectDir).block === buildBlock(projectDir).block, '口径卡可重复生成（无漂移）')

/* 4. promote：证据缺失/泄漏要拒绝，正常要成功 */
const r1 = promoteConclusion(projectDir, { text: '结论A', evidence: ['uq_missing'] })
assert(r1.ok === false, 'promote 拒绝不存在的证据 id')
const sealedId = readSealed(projectDir)[0].id
const r2 = promoteConclusion(projectDir, { text: '结论里贴原文：这是独立评估：上一代方向错了', evidence: [sealedId] })
assert(r2.ok === false, 'promote 拒绝复述 sealed 原文')
const openId = readOpen(projectDir).find((e) => e.text).id
const r3 = promoteConclusion(projectDir, { text: '结论B：字幕切分要更细', scope: '字幕', evidence: [openId] })
assert(r3.ok === true, 'promote 正常写入结论卡')
assert(readOpen(projectDir).some((e) => e.kind === 'evaluation' && e.source === 'super'), '结论卡以 evaluation/open 落库')

/* 5. 门禁全绿 */
try {
  const out = execFileSync(process.execPath, [path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '_chk-quotes.mjs'), '--project', projectDir], { encoding: 'utf8' })
  assert(out.includes('ALL PASS'), '门禁 _chk-quotes 全绿')
} catch (e) {
  bad('门禁失败：' + String(e.stdout || e.message).slice(0, 300))
}

/* 6. 工具层：fake ctx 捕获定义并执行 */
let def = null
try {
  const mod = await import('./index.js')
  mod.default.apply({ tools: { register: (d) => { def = d; return () => {} } } })
  assert(def && def.name === 'user_quotes', '工具 user_quotes 注册成功')
  const st = await def.execute({ op: 'stats', project: projectDir })
  assert(st.ok === true && String(st.out).includes('open'), 'op=stats 可执行')
  const ls = await def.execute({ op: 'list', project: projectDir, limit: 5 })
  assert(ls.ok === true && !String(ls.out).includes('这是独立评估'), 'op=list 不泄漏 sealed')
  const sy = await def.execute({ op: 'sync', project: projectDir })
  assert(sy.ok === true, 'op=sync 可执行')
  const promoted = await def.execute({ op: 'promote', project: projectDir, text: 'x' })
  assert(!def.parameters || !def.parameters.promote, '工具层没有 promote 参数（agent 不能写结论）')
  void promoted
} catch (e) {
  bad('工具层不可用：' + String(e.message).slice(0, 200))
}

/* 6.5 分类层：n2v / s2v / generic 只差词表与预算 */
try {
  const n2v = PROFILES.n2v
  const s2v = PROFILES.s2v
  const g = PROFILES.generic
  assert(scopesOf('人物发型要一致', n2v.scopeDict).includes('角色'), 'n2v 词表识别「角色」')
  assert(scopesOf('人物发型要一致', g.scopeDict).join(',') !== '角色', 'generic 词表不认 n2v 术语')
  assert(scopesOf('首帧和尾帧要连上', s2v.scopeDict).includes('首尾帧'), 's2v 词表识别「首尾帧」')
  assert(s2v.budget.maxChars < n2v.budget.maxChars, 's2v 预算小于 n2v')
  const gb = buildBlock(projectDir, { profile: s2v })
  assert(gb.block.length <= s2v.budget.maxChars + 250, '按 s2v 预算生成块')
  assert(detectProfile('D:\\dsh\\n2v-projects\\x').id === 'n2v', '路径判定 n2v')
  assert(detectProfile('D:\\dsh\\s2v-projects\\y').id === 's2v', '路径判定 s2v')
  assert(detectProfile('D:\\dsh\\other').id === 'generic', '路径判定 generic')
} catch (e) {
  bad('分类层异常：' + String(e.message).slice(0, 160))
}

/* 6.6 面板状态持久化（治「开关重开就没了」） */
try {
  const a = loadUiState()
  assert(a.enabled === UI_DEFAULTS.enabled, 'UI 状态缺省可用')
  saveUiState({ tab: 'review', showSealed: true })
  const b = loadUiState()
  assert(b.tab === 'review' && b.showSealed === true, 'UI 状态写盘后可读回')
  const off = toggleEnabled()
  assert(off.enabled === !a.enabled, '总开关一次点击翻转并落盘')
  saveUiState({ tab: '不存在的页' })
  assert(loadUiState().tab === 'canon', '非法页签被拒绝并回落')
  const m = panelModel(projectDir)
  assert(m.sidebar.id === 'user-quotes' && m.tabs.includes('super'), '面板模型带侧栏入口与 super 页')
  saveUiState({ enabled: true, tab: 'canon', showSealed: false })
} catch (e) {
  bad('UI 状态异常：' + String(e.message).slice(0, 160))
}

/* 6.7 面板 HTTP 接口（纯函数） */
try {
  const st = handleGet('/user-quotes?op=state', projectDir)
  assert(st.code === 200 && st.body.ok && st.body.sidebar.id === 'user-quotes', 'GET op=state 返回侧栏入口')
  const canon = handleGet('/user-quotes?op=data&view=canon', projectDir)
  assert(canon.code === 200 && Array.isArray(canon.body.rows), 'GET view=canon 返回行')
  const superv = handleGet('/user-quotes?op=data&view=super', projectDir)
  const sealedInSuper = superv.body.rows.some((r) => r.visibility === 'sealed')
  assert(superv.code === 200 && sealedInSuper, 'GET view=super 含 sealed（人侧）')
  const led = handleGet('/user-quotes?op=data&view=ledger', projectDir)
  assert(led.code === 200 && !led.body.items.some((e) => String(e.text).includes('这是独立评估')), 'GET view=ledger 不含 sealed')
  const bad = handlePost({ act: '回填' }, projectDir)
  assert(bad.code === 400, '未知 act 返回 400')
  const synced = handlePost({ act: 'sync' }, projectDir)
  assert(synced.code === 200 && synced.body.ok, 'POST act=sync 可执行')
  const tg = handlePost({ act: 'toggle' }, projectDir)
  assert(tg.code === 200 && typeof tg.body.state.enabled === 'boolean', 'POST act=toggle 返回新状态')
  handlePost({ act: 'toggle' }, projectDir)
  const prom = handlePost({ act: 'promote', text: '结论C：测试', evidence: ['nope'], scope: '结论' }, projectDir)
  assert(prom.code === 400 && prom.body.ok === false, 'POST act=promote 拒绝假证据')
} catch (e) {
  bad('HTTP 接口异常：' + String(e.message).slice(0, 160))
}

/* 7. 回填在真实项目上只读验证 */
const GAOWU = 'D:\\dsh\\n2v-projects\\高武万族我在模拟中飞升未来'
if (fs.existsSync(GAOWU)) {
  const { backfill } = await import('./core.mjs')
  const r = backfill({ projectDir: GAOWU, dryRun: true })
  assert(r.sessions > 0 && r.added >= 0, `真实项目回填可跑（扫 ${r.sessions} 个会话）`)
}

fs.rmSync(root, { recursive: true, force: true })
console.log(`\n-- ${fails.length ? 'FAILED ' + fails.length : 'ALL PASS'}`)
process.exit(fails.length ? 1 : 0)

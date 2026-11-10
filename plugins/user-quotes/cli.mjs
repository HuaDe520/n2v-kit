#!/usr/bin/env node
/**
 * user-quotes / cli.mjs —— 台账的人侧入口（agent 只有 user_quotes 工具，没有解封权限）
 *
 *   node cli.mjs backfill  [--project 高武万族…] [--dry-run]
 *   node cli.mjs stats     [--project …]
 *   node cli.mjs list      [--project …] [--limit 10] [--q 关键词]
 *   node cli.mjs seal      --id uq_g32_00142_xxx [--reason independent-eval]
 *   node cli.mjs unseal    --id uq_g32_00142_xxx
 *   node cli.mjs super     [--project …] [--since 30]   跨代全量视图（含 sealed）
 */
import fs from 'node:fs'
import path from 'node:path'
import { backfill, statsOf, queryOpen, projectPaths, readOpen, readSealed, loadIndex, saveIndex, normalizeText, canonOf, reviewOf, promoteConclusion } from './core.mjs'
import { writeAgentsBlock, readAgentsBlock, buildBlock } from './inject.mjs'
import { profileOf } from './profiles.mjs'

const N2V_PROJECTS = process.env.N2V_PROJECTS_DIR || 'D:\\dsh\\n2v-projects'

function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name)
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : dflt
}
function has(name) { return process.argv.includes('--' + name) }

function latestProject() {
  try {
    const f = path.join(N2V_PROJECTS, '.project-sessions.json')
    const obj = JSON.parse(fs.readFileSync(f, 'utf8'))
    let best = null
    for (const [name, v] of Object.entries(obj)) {
      if (!best || String(v.createdAt || '') > String(best[1].createdAt || '')) best = [name, v]
    }
    if (best) return path.join(N2V_PROJECTS, best[0])
  } catch { /* ignore */ }
  return null
}
function projectDir() {
  const p = arg('project', '')
  if (!p) {
    const l = latestProject()
    if (l) return l
    throw new Error('拿不到项目：传 --project <名|路径>（或设 N2V_PROJECTS_DIR）')
  }
  if (fs.existsSync(p)) return path.resolve(p)
  const joined = path.join(N2V_PROJECTS, p)
  if (fs.existsSync(joined)) return joined
  throw new Error('项目不存在：' + p)
}

function writeJsonl(file, rows) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''), 'utf8')
}

function seal(id, reason) {
  const dir = projectDir()
  const p = projectPaths(dir)
  const open = readOpen(dir)
  const i = open.findIndex((e) => e.id === id)
  if (i < 0) throw new Error('open 台账里没有这个 id：' + id)
  const e = open[i]
  if (e.visibility === 'sealed') throw new Error('已经是 sealed：' + id)
  const full = { ...e, v: e.v || 1, visibility: 'sealed', seal: reason || 'user-only', source: e.source || 'manual' }
  fs.mkdirSync(path.dirname(p.sealed), { recursive: true })
  fs.appendFileSync(p.sealed, JSON.stringify(full) + '\n', 'utf8')
  open[i] = { id: e.id, gen: e.gen, sessionId: e.sessionId, seq: e.seq, ts: e.ts, visibility: 'sealed', text: null, digest: e.digest }
  writeJsonl(p.open, open)
  return { ok: true, id, project: dir }
}

function unseal(id) {
  const dir = projectDir()
  const p = projectPaths(dir)
  const sealed = readSealed(dir)
  const i = sealed.findIndex((e) => e.id === id)
  if (i < 0) throw new Error('sealed 台账里没有这个 id：' + id)
  const e = sealed[i]
  const open = readOpen(dir)
  const j = open.findIndex((x) => x.id === id)
  const row = { ...e, visibility: 'open' }
  delete row.seal
  if (j >= 0) open[j] = row
  else open.push(row)
  writeJsonl(p.open, open)
  sealed.splice(i, 1)
  writeJsonl(p.sealed, sealed)
  return { ok: true, id, project: dir }
}

const cmd = process.argv[2]
const KNOWN = ['backfill', 'stats', 'list', 'seal', 'unseal', 'super', 'paths', 'canon', 'review', 'pin', 'sync', 'promote']
const dir = KNOWN.includes(cmd) ? projectDir() : null
const prof = dir ? profileOf(arg('kind', ''), dir) : null

if (cmd === 'backfill') {
  const r = backfill({ projectDir: dir, dryRun: has('dry-run'), profile: prof })
  const out = arg('out', '')
  if (out) { fs.writeFileSync(out, JSON.stringify(r, null, 2), 'utf8'); console.log(`written ${out}  added=${r.added} dup=${r.dup} sessions=${r.sessions}`) }
  else console.log(JSON.stringify(r, null, 2))
} else if (cmd === 'stats') {
  console.log(JSON.stringify({ ...statsOf(dir), profile: prof.id, label: prof.label }, null, 2))
} else if (cmd === 'list') {
  const r = queryOpen(dir, { q: arg('q', ''), limit: Number(arg('limit', 10)) || 10, gen: arg('gen', '') })
  for (const e of r.items) console.log(`[G${e.gen} ${e.ts || ''}] ${e.kind}  ${e.id}\n  ${normalizeText(e.text).replace(/\n/g, '\n  ')}`)
  console.log(`\n-- total=${r.total} sealedCount=${r.sealedCount}`)
} else if (cmd === 'seal') {
  const id = arg('id', '')
  if (!id) throw new Error('缺 --id')
  console.log(JSON.stringify(seal(id, arg('reason', 'user-only'))))
} else if (cmd === 'unseal') {
  const id = arg('id', '')
  if (!id) throw new Error('缺 --id')
  console.log(JSON.stringify(unseal(id)))
} else if (cmd === 'super') {
  // 跨代全量：open + sealed，给用户/评估会话看；不含任何 agent 结论
  const open = readOpen(dir).filter((e) => e.visibility === 'open' && e.text)
  const sealed = readSealed(dir)
  const since = Number(arg('since', 0)) || 0
  const rows = [...open, ...sealed].filter((e) => !since || Number(e.gen) >= since).sort((a, b) => (a.gen - b.gen) || (a.seq - b.seq))
  for (const e of rows) {
    console.log(`${e.visibility === 'sealed' ? '[SEALED]' : '[open]  '} G${e.gen} ${e.ts || ''} ${e.id}`)
    console.log('  ' + normalizeText(e.text).replace(/\n/g, '\n  '))
  }
  console.log(`\n-- open=${open.length} sealed=${sealed.length}`)
} else if (cmd === 'promote') {
  const r = promoteConclusion(dir, {
    text: arg('text', ''),
    scope: arg('scope', '结论'),
    evidence: String(arg('evidence', '') || '').split(',').map((s) => s.trim()).filter(Boolean),
  })
  console.log(JSON.stringify(r, null, 2))
} else if (cmd === 'sync') {
  const r = writeAgentsBlock(dir, { profile: prof, maxChars: Number(arg('max-chars', prof.budget.maxChars)) || prof.budget.maxChars })
  console.log(JSON.stringify(r, null, 2))
} else if (cmd === 'canon') {
  const rows = canonOf(dir, { limit: Number(arg('limit', 15)) || 15 })
  console.log('# 口径卡（每个作用域取最新原话；pinned 优先）')
  for (const r of rows) console.log(`- [${r.scope}]${r.pinned ? '📌' : ''} G${r.gen} ${r.id}${r.repeats > 1 ? ` ×${r.repeats}` : ''}\n  「${r.text.replace(/\n/g, ' ')}」`)
  console.log(`\n-- ${rows.length} 行`)
} else if (cmd === 'review') {
  const pending = reviewOf(dir)
  if (!pending.length) console.log('没有待裁决项')
  for (const x of pending) console.log(`[待裁决] ${x.scope}: G${x.oldGen} → G${x.newGen}  sim=${x.similarity}\n  旧 ${x.oldId}\n  新 ${x.newId}`)
} else if (cmd === 'pin') {
  const id = arg('id', '')
  if (!id) throw new Error('缺 --id')
  const p = projectPaths(dir); const idx = loadIndex(p)
  idx.pinned = Array.from(new Set([...(idx.pinned || []), id])); saveIndex(p, idx)
  console.log('pinned ' + id)
} else if (cmd === 'paths') {
  console.log(JSON.stringify(projectPaths(dir), null, 2))
} else {
  console.log('用法: node cli.mjs <backfill|stats|list|seal|unseal|super|paths> [--project 名] [--dry-run] [--q 词] [--id id]')
}

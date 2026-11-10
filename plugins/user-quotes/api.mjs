/**
 * user-quotes / api.mjs —— 面板用的 HTTP 接口（纯函数，可在无 DSH 环境下单测）
 *
 * GET  /user-quotes?op=state            → { state, project, tabs }
 * GET  /user-quotes?op=data&view=...    → canon | ledger | review | super
 * POST /user-quotes  {act: toggle|save|seal|unseal|pin|sync|promote|backfill}
 *
 * 边界：本接口只服务**人打开的面板**；agent 的工具表里没有它（工具走 user_quotes，永不含 sealed）。
 */
import fs from 'node:fs'
import path from 'node:path'
import {
  queryOpen, statsOf, canonOf, reviewOf, readOpen, readSealed,
  promoteConclusion, backfill, projectPaths, loadIndex, saveIndex,
} from './core.mjs'
import { writeAgentsBlock } from './inject.mjs'
import { saveUiState, toggleEnabled, panelModel } from './ui.mjs'

function writeJsonl(file, rows) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''), 'utf8')
}

export function handleGet(url, fallbackProject) {
  const u = new URL(url, 'http://local')
  const op = u.searchParams.get('op') || 'state'
  const project = u.searchParams.get('project') || fallbackProject
  if (!project) return { code: 400, body: { ok: false, error: '没有可用项目：传 project 或在设置里选一个' } }
  if (op === 'state') return { code: 200, body: { ok: true, ...panelModel(project), stats: statsOf(project) } }
  const view = u.searchParams.get('view') || 'canon'
  if (view === 'canon') {
    const rows = canonOf(project, { limit: Number(u.searchParams.get('limit')) || 20 })
    return { code: 200, body: { ok: true, view, rows, stats: statsOf(project) } }
  }
  if (view === 'ledger') {
    const r = queryOpen(project, {
      q: u.searchParams.get('q') || '',
      gen: u.searchParams.get('gen') || '',
      limit: Number(u.searchParams.get('limit')) || 40,
    })
    return { code: 200, body: { ok: true, view, ...r } }
  }
  if (view === 'review') return { code: 200, body: { ok: true, view, rows: reviewOf(project) } }
  if (view === 'super') {
    const rows = [...readOpen(project).filter((e) => e.text), ...readSealed(project)]
      .sort((a, b) => (a.gen - b.gen) || (a.seq - b.seq))
      .map((e) => ({ id: e.id, gen: e.gen, ts: e.ts, text: e.text, visibility: e.visibility, kind: e.kind }))
    return { code: 200, body: { ok: true, view, rows } }
  }
  return { code: 400, body: { ok: false, error: '未知 view：' + view } }
}

export function handlePost(body, fallbackProject) {
  const act = String(body.act || '')
  const project = body.project || fallbackProject
  if (act === 'toggle') return { code: 200, body: { ok: true, state: toggleEnabled() } }
  if (act === 'save') return { code: 200, body: { ok: true, state: saveUiState(body.patch || {}) } }
  if (!project) return { code: 400, body: { ok: false, error: '没有可用项目' } }
  if (act === 'sync') return { code: 200, body: { ok: true, ...writeAgentsBlock(project) } }
  if (act === 'backfill') {
    const r = backfill({ projectDir: project })
    return { code: 200, body: { ok: true, added: r.added, dup: r.dup, merged: r.merged, sessions: r.sessions } }
  }
  if (act === 'pin') {
    const p = projectPaths(project)
    const idx = loadIndex(p)
    idx.pinned = Array.from(new Set([...(idx.pinned || []), String(body.id || '')]))
    saveIndex(p, idx)
    return { code: 200, body: { ok: true, pinned: idx.pinned } }
  }
  if (act === 'seal') {
    const p = projectPaths(project)
    const open = readOpen(project)
    const i = open.findIndex((e) => e.id === body.id)
    if (i < 0) return { code: 404, body: { ok: false, error: '没有这个 id（不在 open 台账里）' } }
    const e = open[i]
    fs.mkdirSync(path.dirname(p.sealed), { recursive: true })
    fs.appendFileSync(p.sealed, JSON.stringify({ ...e, visibility: 'sealed', seal: body.reason || 'user-only' }) + '\n', 'utf8')
    open[i] = { id: e.id, gen: e.gen, sessionId: e.sessionId, seq: e.seq, ts: e.ts, visibility: 'sealed', text: null, digest: e.digest }
    writeJsonl(p.open, open)
    return { code: 200, body: { ok: true, id: e.id } }
  }
  if (act === 'unseal') {
    const p = projectPaths(project)
    const sealed = readSealed(project)
    const i = sealed.findIndex((e) => e.id === body.id)
    if (i < 0) return { code: 404, body: { ok: false, error: 'sealed 里没有这个 id' } }
    const row = { ...sealed[i], visibility: 'open' }
    delete row.seal
    const open = readOpen(project)
    const j = open.findIndex((e) => e.id === row.id)
    if (j >= 0) open[j] = row
    else open.push(row)
    writeJsonl(p.open, open)
    sealed.splice(i, 1)
    writeJsonl(p.sealed, sealed)
    return { code: 200, body: { ok: true, id: row.id } }
  }
  if (act === 'promote') {
    const r = promoteConclusion(project, { text: body.text, scope: body.scope || '结论', evidence: body.evidence || [] })
    return { code: r.ok ? 200 : 400, body: r }
  }
  return { code: 400, body: { ok: false, error: '未知 act：' + act } }
}

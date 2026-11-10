/**
 * user-quotes / inject.mjs —— 把口径卡写进项目的 AGENTS.md（唯一可靠的注入通道）
 *
 * 为什么是 AGENTS.md：DSH 的 `@deepseek-ai/dsh-agent-instructions` 的候选文件是
 *   ["AGENTS.md", "CLAUDE.md"] ⇒ 写在这里才是"下一代会自动读到"，
 *   写进别的 md 只会变成"要 agent 自己去读的文件"。
 *
 * 纪律：
 *   1. **只改 marker 之间**；marker 外一个字节都不动（手写内容归人）。
 *   2. 只写 open 原话，逐字，**不截断**；超预算就少列几条，绝不改字。
 *   3. 幂等：同样的台账重跑，文件内容不变（无时间戳写进正文）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { canonOf, readOpen, readSealed, statsOf, projectPaths, loadIndex, saveIndex } from './core.mjs'
import { detectProfile } from './profiles.mjs'

export const BEGIN = '<!-- USER-QUOTES:BEGIN'
export const END = '<!-- USER-QUOTES:END -->'
const DEFAULT_MAX_CHARS = 1400

export function buildBlock(projectDir, { maxChars, maxRows, profile } = {}) {
  const p0 = projectPaths(projectDir)
  const prof = profile || detectProfile(p0.projectDir)
  const budget = prof.budget || {}
  const limitChars = maxChars || budget.maxChars || DEFAULT_MAX_CHARS
  const limitRows = maxRows || budget.maxRows || 20
  const rows = canonOf(projectDir, { limit: limitRows })
  const st = statsOf(projectDir)
  const sealed = readSealed(projectDir).length
  const head = [
    BEGIN + '（机读生成，勿手改；要改口径说「改口径/以这条为准」或跑 node cli.mjs review） -->',
    '## 用户原话 · 口径卡（逐字；按主题取最新一条）',
    '',
  ].join('\n')
  const tail = [
    '',
    // 缓存纪律：这里绝不能出现动态数字（open 条数/sealed 条数/时间戳）。
    // 只要这一行变，AGENTS.md 就变 ⇒ system prompt 前缀断裂 ⇒ 整个上下文每轮按未命中计费。
    '> sealed 条目不注入、不要推测其内容；要更多原文用 `user_quotes(op=list|search)`。',
    END,
  ].join('\n')
  const lines = []
  let used = head.length + tail.length
  let dropped = 0
  for (const r of rows) {
    const body = r.text.replace(/\n+/g, ' ')
    // 也不放 ×N（重复次数）——它随回填变化，同样会打掉前缀缓存；重复信息留给 op=canon/list
    const line = `- **[${r.scope}]${r.pinned ? '📌' : ''}** 「${body}」（G${r.gen}）`
    if (used + line.length + 1 > limitChars) { dropped++; continue }
    lines.push(line)
    used += line.length + 1
  }
  if (!lines.length) lines.push('- （台账为空：先跑 `node cli.mjs backfill`）')
  if (dropped) lines.push(`- （预算内省去 ${dropped} 条；用 \`user_quotes(op=canon)\` 或 op=list 取全）`)
  return { block: head + lines.join('\n') + tail, chars: used, rows: lines.length, dropped, sealed, open: st.open }
}

/**
 * 把块写进 <project>/AGENTS.md 的 marker 之间。
 * @returns {{ok:boolean, file:string, mode:'created'|'inserted'|'replaced'|'unchanged', chars:number, rows:number, dropped:number}}
 */
export function writeAgentsBlock(projectDir, opts = {}) {
  const p = projectPaths(projectDir)
  const file = path.join(p.projectDir, 'AGENTS.md')
  const { block, chars, rows, dropped } = buildBlock(projectDir, opts)
  let text = ''
  let mode = 'created'
  if (fs.existsSync(file)) {
    text = fs.readFileSync(file, 'utf8')
    const b = text.indexOf(BEGIN)
    const e = text.indexOf(END)
    if (b >= 0 && e > b) {
      const next = text.slice(0, b) + block + text.slice(e + END.length)
      mode = next === text ? 'unchanged' : 'replaced'
      if (mode === 'replaced') fs.writeFileSync(file, next, 'utf8')
      recordChange(p.projectDir, mode)
      return { ok: true, file, mode, chars, rows, dropped }
    }
    mode = 'inserted'
    const sep = text.endsWith('\n') ? '\n' : '\n\n'
    text = text + sep + block + '\n'
  } else {
    text = '# AGENTS.md\n\n> 本文件由「用户原话台账」维护其中一段；段外内容请手写，插件不会动。\n\n' + block + '\n'
  }
  fs.writeFileSync(file, text, 'utf8')
  recordChange(projectDir, mode)
  return { ok: true, file, mode, chars, rows, dropped }
}

/** 记录"块真的变了"的时刻（缓存守护用）：unchanged 不计 */
function recordChange(projectDir, mode) {
  if (mode === 'unchanged') return
  try {
    const p = projectPaths(projectDir)
    const idx = loadIndex(p)
    const hist = Array.isArray(idx.agentsHistory) ? idx.agentsHistory : []
    hist.push({ at: new Date().toISOString(), mode })
    idx.agentsHistory = hist.slice(-20)
    saveIndex(p, idx)
  } catch { /* 记录失败不影响写入 */ }
}

/** 读回 marker 之间的块（门禁用：校验预算/无 sealed 文本） */
export function readAgentsBlock(projectDir) {
  const file = path.join(projectPaths(projectDir).projectDir, 'AGENTS.md')
  if (!fs.existsSync(file)) return null
  const text = fs.readFileSync(file, 'utf8')
  const b = text.indexOf(BEGIN)
  const e = text.indexOf(END)
  if (b < 0 || e < 0) return null
  return { file, block: text.slice(b, e + END.length), before: text.slice(0, b), after: text.slice(e + END.length) }
}

/** 把台账里"有原话"的 scope 概览给交接单用（一行摘要，不含原话） */
export function scopeSummary(projectDir) {
  const st = statsOf(projectDir)
  return { open: st.open, sealed: st.sealed, scopeCount: readOpen(projectDir).filter((e) => e.visibility === 'open' && e.text).length }
}

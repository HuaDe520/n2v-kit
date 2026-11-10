/**
 * user-quotes / core.mjs —— 用户历代原话台账的存储与回填
 *
 * 三层可见性的实现见 docs/USER-QUOTES-DESIGN.md：
 *   open    → <project>/.user-quotes/open.jsonl      （可给 agent、可 git）
 *   sealed  → %DSH_HOME%/user-quotes/<slug>/sealed.jsonl（项目外，路径不外泄）
 *   tombstone → open.jsonl 里只留 {id, visibility:"sealed", text:null}
 *
 * 真源不是 GUI 的会话列表，而是 %DSH_HOME%/sessions/<slug>/<dir>/session*.v4.jsonl.zstd：
 * 追加写 ⇒ 一个文件是**多段 zstd frame**，必须逐 frame 解，不能只解第一个。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import zlib from 'node:zlib'

export const SCHEMA_VERSION = 1
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

export function dshHome() {
  return process.env.DSH_HOME || process.env.DSH_HOME_DIR || path.join(os.homedir(), '.dsh')
}
export function sessionsRoot() {
  return path.join(dshHome(), 'sessions')
}

/* ---------------- 文本 / 分类 ---------------- */

/** 只做行尾归一，不动字词、标点、emoji、错别字（逐字是硬约束） */
export function normalizeText(t) {
  return String(t == null ? '' : t).replace(/\r\n?/g, '\n')
}
export function digestOf(t) {
  return 'sha256:' + crypto.createHash('sha256').update(normalizeText(t).trim()).digest('hex').slice(0, 32)
}

/** 用户消息里混进来的合成块（不是用户说的话） */
const NOISE_PREFIX = [
  '【自动交接】',
  '请接手 novel-to-video',
  'ℹ️ 上下文达',
  'Current runtime context',
  '<system-reminder>',
  '<untrusted-memory',
  '<engram_memory_context',
  '[genui-action]',
  'A skill is a reusable',
]
export function isSyntheticText(text) {
  const t = String(text || '').trimStart()
  return NOISE_PREFIX.some((p) => t.startsWith(p))
}

/** 会话事件是否"真人说的话"：source.kind === 'user' 且不是合成块/系统通知 */
export function isHumanUserEvent(ev) {
  if (!ev || ev.type !== 'user/message') return false
  const src = ev.data && ev.data.source ? ev.data.source : {}
  if (src.kind !== 'user') return false
  const text = textOfEvent(ev)
  if (!text.trim()) return false
  return !isSyntheticText(text)
}

export function textOfEvent(ev) {
  const content = (ev && ev.data && ev.data.content) || []
  return content.filter((c) => c && typeof c.text === 'string').map((c) => c.text).join('\n')
}

const KIND_RULES = [
  ['correction', /(不对|不是这样|不是让你|说错|理解错|你搞错|应该是|改成|重新|重来|别这样|搞反)/],
  ['preference', /(我喜欢|我偏好|我习惯|我希望|我更想|我倾向|以后都|以后|不要再|别再用|不要用|先睡|能做多少做多少|不用等我|直接用|就别)/],
  ['decision', /(定了|就这样|确定|采纳|用这个|按这个|不再讨论)/],
  ['evaluation', /(独立评估|复盘|对比一下|你觉得)/],
]
export function classify(text) {
  const t = String(text || '')
  for (const [kind, re] of KIND_RULES) if (re.test(t)) return kind
  return 'request'
}

/* ---------------- 作用域（治"说话散"：一条话挂多个主题，不用改写） ----------------
 * 词表是**分类层**的东西（profiles.mjs），内核不许写死 n2v/s2v 专有名词。
 */
import { PROFILES } from './profiles.mjs'

export const SCOPE_DICT = PROFILES.generic.scopeDict
export function scopesOf(text, dict = SCOPE_DICT) {
  const t = String(text || '')
  const out = []
  for (const [k, re] of Object.entries(dict || {})) if (re.test(t)) out.push(k)
  return out.length ? out : ['其他']
}

/** 负向/改口径信号：用于把"新旧两条同 scope"标成待裁决，不做自动覆盖 */
export const REVISE_RE = /(改口径|以这条为准|作废|不算了|刚才那条|改成|不再|反过来|推翻|更正)/

/** 归一化后的字符二元组 Jaccard，用于近重复（不改原文，只标 repeats） */
export function similarity(a, b) {
  const grams = (s) => {
    const t = String(s || '').replace(/\s+/g, '')
    const set = new Set()
    for (let i = 0; i < t.length - 1; i++) set.add(t.slice(i, i + 2))
    return set
  }
  const A = grams(a); const B = grams(b)
  if (!A.size || !B.size) return 0
  let inter = 0
  for (const x of A) if (B.has(x)) inter++
  return inter / (A.size + B.size - inter)
}

/* ---------------- 封存标记 ---------------- */

export const SEAL_MARKS = ['[独立评估]', '[SEAL]', '[仅存档]']
export const OPEN_MARKS = ['[解除]', '[OPEN]']

/** 返回 'seal' | 'open' | null（一条消息对状态的翻转指令） */
export function markOf(text) {
  const t = String(text || '')
  if (SEAL_MARKS.some((m) => t.includes(m))) return 'seal'
  if (OPEN_MARKS.some((m) => t.includes(m))) return 'open'
  return null
}

/* ---------------- 路径 ---------------- */

export function projectPaths(projectDir) {
  const dir = path.resolve(projectDir)
  const base = path.join(dir, '.user-quotes')
  const slug = crypto.createHash('sha1').update(dir.toLowerCase()).digest('hex').slice(0, 12)
  return {
    projectDir: dir,
    base,
    open: path.join(base, 'open.jsonl'),
    index: path.join(base, 'index.json'),
    config: path.join(base, 'config.json'),
    sealed: path.join(dshHome(), 'user-quotes', slug, 'sealed.jsonl'),
    slug,
  }
}

function ensureDir(p) { fs.mkdirSync(p, { recursive: true }) }

function readJsonl(file) {
  if (!fs.existsSync(file)) return []
  const out = []
  for (const ln of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!ln.trim()) continue
    try { out.push(JSON.parse(ln)) } catch { /* 跳过坏行，不整文件失败 */ }
  }
  return out
}

function appendJsonl(file, rows) {
  if (!rows.length) return
  ensureDir(path.dirname(file))
  fs.appendFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8')
}

export function loadIndex(p) {
  try { return JSON.parse(fs.readFileSync(p.index, 'utf8')) } catch { return {} }
}
export function saveIndex(p, idx) {
  ensureDir(p.base)
  fs.writeFileSync(p.index, JSON.stringify(idx, null, 2), 'utf8')
}

export function readOpen(projectDir) { return readJsonl(projectPaths(projectDir).open) }
export function readSealed(projectDir) { return readJsonl(projectPaths(projectDir).sealed) }

/* ---------------- 写入（去重 + 分层） ---------------- */

/**
 * @param {string} projectDir
 * @param {Array<object>} entries 完整条目（含 visibility）
 * @returns {{added:number, dup:number, sealed:number}}
 */
export function addEntries(projectDir, entries, opts = {}) {
  const scopeDict = opts.scopeDict || SCOPE_DICT
  const p = projectPaths(projectDir)
  const openRows = readOpen(projectDir)
  const sealedRows = readSealed(projectDir)
  const seen = new Set([...openRows, ...sealedRows].map((e) => e.digest))
  const seenId = new Set([...openRows, ...sealedRows].map((e) => e.id))
  const openAdd = []
  const sealedAdd = []
  let dup = 0
  let merged = 0
  let rewritten = false
  for (const raw of entries) {
    const e = raw
    if (!e || !e.digest) { dup++; continue }
    if (seen.has(e.digest)) {
      // 完全相同：不算新条目，但记一次"又说了一遍"——重复本身是重要度信号
      const prev = openRows.find((x) => x.digest === e.digest && x.text)
      if (prev) { prev.repeats = Number(prev.repeats || 1) + 1; prev.lastSaidAt = e.ts; rewritten = true; merged++ }
      else dup++
      continue
    }
    e.status = e.status || 'active'
    e.scopes = e.scopes && e.scopes.length ? e.scopes : scopesOf(e.text, scopeDict)
    e.repeats = Number(e.repeats || 1)
    // 近重复：同 scope + 高相似 ⇒ 不新增条目，只在旧条目上累计（治"原话太多"）
    const near = openRows.find((x) => x.visibility === 'open' && x.text && x.status === 'active'
      && (x.scopes || []).some((s) => e.scopes.includes(s))
      && similarity(x.text, e.text) >= 0.85)
    if (near) { near.repeats = Number(near.repeats || 1) + 1; near.lastSaidAt = e.ts; rewritten = true; merged++; seen.add(e.digest); continue }
    seen.add(e.digest)
    if (e.visibility === 'sealed') {
      sealedAdd.push(e)
      if (!seenId.has(e.id)) {
        openAdd.push({ id: e.id, gen: e.gen, sessionId: e.sessionId, seq: e.seq, ts: e.ts, visibility: 'sealed', text: null, digest: e.digest })
        seenId.add(e.id)
      }
    } else {
      openAdd.push(e)
      seenId.add(e.id)
    }
  }
  appendJsonl(p.open, openAdd)
  appendJsonl(p.sealed, sealedAdd)
  // 有 repeats/近重复合并 ⇒ 需要把累计字段落盘（追加 + 重写必须一起做，否则新条目会被覆盖掉）
  if (rewritten && (openRows.length || openAdd.length)) {
    const byId = new Map()
    for (const r of [...openRows, ...openAdd]) if (r && r.id) byId.set(r.id, r)
    writeJsonlAll(p.open, [...byId.values()])
  }
  return { added: openAdd.length + sealedAdd.length, dup, merged, sealed: sealedAdd.length }
}

function writeJsonlAll(file, rows) {
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''), 'utf8')
}

/* ---------------- 会话日志：多 frame zstd ---------------- */

function frameOffsets(buf) {
  const offs = []
  let i = 0
  while (i < buf.length) {
    const at = buf.indexOf(ZSTD_MAGIC, i)
    if (at < 0) break
    offs.push(at)
    i = at + 4
  }
  return offs
}

/** 解一个会话文件 → JSON 事件数组（坏 frame 跳过，不整体失败） */
export function readSessionEvents(file) {
  const buf = fs.readFileSync(file)
  const offs = frameOffsets(buf)
  const out = []
  for (let k = 0; k < offs.length; k++) {
    const s = offs[k]
    const e = k + 1 < offs.length ? offs[k + 1] : buf.length
    let text
    try { text = zlib.zstdDecompressSync(buf.subarray(s, e)).toString('utf8') } catch { continue }
    for (const ln of text.split('\n')) {
      if (!ln.trim()) continue
      try { out.push(JSON.parse(ln)) } catch { /* ignore */ }
    }
  }
  return out
}

/** 只解第一段 frame 拿 header（cwd/id/createdAt），用于列会话而不解全部 */
export function readSessionHeader(file) {
  const buf = fs.readFileSync(file)
  const offs = frameOffsets(buf)
  if (!offs.length) return null
  const e = offs.length > 1 ? offs[1] : buf.length
  try {
    const first = zlib.zstdDecompressSync(buf.subarray(0, e)).toString('utf8').split('\n')[0]
    return JSON.parse(first)
  } catch { return null }
}

/** 一个会话目录里选最新格式的日志文件 */
export function pickSessionFile(dir) {
  let names
  try { names = fs.readdirSync(dir) } catch { return null }
  const cands = names.filter((n) => /^session(\.[a-z0-9]+)?\.jsonl\.zstd$/.test(n) && !n.includes('cost-meter-backup'))
  if (!cands.length) return null
  const rank = (n) => (n.includes('.v4.') ? 4 : n.includes('.v3.') ? 3 : n.includes('.v2.') ? 2 : 1)
  cands.sort((a, b) => rank(b) - rank(a))
  return path.join(dir, cands[0])
}

/** 列出某 cwd 的全部会话（按 createdAt 升序，gen = 1..N） */
export function collectSessions(cwd) {
  const want = path.resolve(String(cwd || '')).toLowerCase()
  const root = sessionsRoot()
  let dirs = []
  try { dirs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(root, d.name)) } catch { return [] }
  const out = []
  for (const bucket of dirs) {
    let subs = []
    try { subs = fs.readdirSync(bucket, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(bucket, d.name)) } catch { continue }
    for (const sdir of subs) {
      const file = pickSessionFile(sdir)
      if (!file) continue
      let head = null
      try { head = readSessionHeader(file) } catch { continue }
      if (!head || !head.cwd) continue
      if (path.resolve(head.cwd).toLowerCase() !== want) continue
      // 子代理会话与种子会话也共享同一个 cwd —— 不排除会把 gen 算成 88 代
      if (Number(head.delegationDepth || 0) > 0) continue
      if (head.isSeeded === true) continue
      out.push({ dir: sdir, file, id: head.id || path.basename(sdir), createdAt: head.createdAt || 0, version: head.version || 0 })
    }
  }
  out.sort((a, b) => a.createdAt - b.createdAt)
  out.forEach((s, i) => { s.gen = i + 1 })
  return out
}

/**
 * 回填：把一个项目全部会话里的真人消息抽成台账条目。
 * @param {{projectDir:string, dryRun?:boolean, genFrom?:number}} opts
 */
export function backfill({ projectDir, dryRun = false, genFrom = 0, profile = null }) {
  const dir = path.resolve(projectDir)
  const p = projectPaths(dir)
  const idx = loadIndex(p)
  const sessions = collectSessions(dir)
  let sealMode = (idx.sealMode === 'sealed') ? 'sealed' : 'open'
  const entries = []
  const scanned = []
  for (const s of sessions) {
    if (genFrom && s.gen < genFrom) continue
    let events = []
    try { events = readSessionEvents(s.file) } catch { continue }
    let n = 0
    for (const ev of events) {
      if (!isHumanUserEvent(ev)) continue
      const text = normalizeText(textOfEvent(ev))
      const mark = markOf(text)
      if (mark === 'seal') sealMode = 'sealed'
      if (mark === 'open') { sealMode = 'open'; continue }
      entries.push({
        v: SCHEMA_VERSION,
        id: 'uq_g' + s.gen + '_' + String(ev.seq || 0).padStart(5, '0') + '_' + digestOf(text).slice(7, 15),
        project: path.basename(dir),
        profile: (profile && profile.id) || 'generic',
        gen: s.gen,
        sessionId: s.id,
        seq: ev.seq || 0,
        ts: ev.time ? new Date(ev.time).toISOString() : null,
        role: 'user',
        text,
        digest: digestOf(text),
        kind: classify(text),
        visibility: sealMode,
        tags: [],
        source: 'backfill',
      })
      n++
    }
    scanned.push({ sessionId: s.id, gen: s.gen, userMessages: n, version: s.version })
  }
  if (!dryRun) {
    const r = addEntries(dir, entries, { scopeDict: (profile && profile.scopeDict) || SCOPE_DICT })
    idx.sealMode = sealMode
    idx.lastBackfillAt = new Date().toISOString()
    idx.sessions = scanned
    saveIndex(p, idx)
    return { ...r, sessions: scanned.length, scanned, project: dir }
  }
  return { added: entries.length, dup: 0, sealed: entries.filter((e) => e.visibility === 'sealed').length, sessions: scanned.length, scanned, project: dir, dryRun: true }
}

/* ---------------- 查询（agent 侧只走 open） ---------------- */

export function queryOpen(projectDir, { q, kind, gen, since, limit = 20, afterId } = {}) {
  const rows = readOpen(projectDir).filter((e) => e.visibility === 'open' && typeof e.text === 'string'
    && e.status !== 'superseded' && e.status !== 'expired')
  let out = rows
  if (kind) out = out.filter((e) => e.kind === kind)
  if (gen) out = out.filter((e) => Number(e.gen) === Number(gen))
  if (since) out = out.filter((e) => String(e.ts || '') >= String(since))
  if (q) { const s = String(q); out = out.filter((e) => e.text.includes(s)) }
  if (afterId) { const i = out.findIndex((e) => e.id === afterId); if (i >= 0) out = out.slice(i + 1) }
  const total = out.length
  const items = out.slice(0, Math.min(Math.max(Number(limit) || 20, 1), 40))
  const sealedCount = readOpen(projectDir).filter((e) => e.visibility === 'sealed').length
  return { items, total, sealedCount, nextCursor: total > items.length ? items[items.length - 1].id : null }
}

export function statsOf(projectDir) {
  const p = projectPaths(projectDir)
  const open = readOpen(projectDir)
  const sealed = readSealed(projectDir)
  const real = open.filter((e) => e.visibility === 'open' && typeof e.text === 'string')
  const byGen = {}
  const byKind = {}
  for (const e of real) { byGen[e.gen] = (byGen[e.gen] || 0) + 1; byKind[e.kind] = (byKind[e.kind] || 0) + 1 }
  return {
    project: p.projectDir,
    open: real.length,
    tombstones: open.length - real.length,
    sealed: sealed.length,
    byGen,
    byKind,
    lastBackfillAt: loadIndex(p).lastBackfillAt || null,
    sealMode: loadIndex(p).sealMode || 'open',
  }
}

/* ---------------- 口径卡（治"原话太多"：注入只读这一小块） ---------------- */

const byGenSeq = (a, b) => (Number(a.gen) - Number(b.gen)) || (Number(a.seq) - Number(b.seq))

/** 每个 scope 取最新 active 一条；pinned 优先。返回 ≤limit 行。 */
export function canonOf(projectDir, { limit = 15 } = {}) {
  const p = projectPaths(projectDir)
  const idx = loadIndex(p)
  const pinned = new Set(idx.pinned || [])
  const rows = readOpen(projectDir).filter((e) => e.visibility === 'open' && e.text && (e.status || 'active') === 'active')
  const groups = new Map()
  for (const e of rows) {
    const key = (e.scopes && e.scopes[0]) || '其他'
    const cur = groups.get(key)
    if (!cur || byGenSeq(cur, e) < 0) groups.set(key, e)
  }
  const out = []
  for (const [scope, e] of groups) out.push({ scope, id: e.id, gen: e.gen, ts: e.ts, repeats: e.repeats || 1, pinned: pinned.has(e.id), text: normalizeText(e.text) })
  out.sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || (Number(b.gen) - Number(a.gen)) || (Number(b.seq) - Number(a.seq)) || String(a.id).localeCompare(String(b.id)))
  return out.slice(0, limit)
}

/** 待裁决：同 scope 里新条目带"改口径"信号 ⇒ 列出来让人拍板，不自动覆盖 */
export function reviewOf(projectDir) {
  const rows = readOpen(projectDir).filter((e) => e.visibility === 'open' && e.text)
  const groups = new Map()
  for (const e of rows) for (const s of e.scopes || ['其他']) {
    if (!groups.has(s)) groups.set(s, [])
    groups.get(s).push(e)
  }
  const pending = []
  for (const [scope, list] of groups) {
    list.sort(byGenSeq)
    for (let i = 1; i < list.length; i++) {
      const cur = list[i]
      if (!REVISE_RE.test(cur.text)) continue
      const prev = list[i - 1]
      if (prev.digest === cur.digest) continue
      // 只报"确实在说同一件事"的改口径：相似度过低的只是同一个粗作用域下的两条无关话，报了就是噪音
      const sim = similarity(prev.text, cur.text)
      if (sim < 0.1) continue
      pending.push({ scope, oldId: prev.id, newId: cur.id, oldGen: prev.gen, newGen: cur.gen, similarity: Number(sim.toFixed(2)) })
    }
  }
  // 一条话常挂多个 scope ⇒ 同一对 (旧,新) 只报一次
  const seen = new Map()
  for (const x of pending) {
    const k = x.oldId + '>' + x.newId
    const cur = seen.get(k)
    if (!cur || cur.similarity < x.similarity) seen.set(k, x)
  }
  return Array.from(seen.values()).sort((a, b) => b.similarity - a.similarity)
}

/* ---------------- super 层：结论卡（人确认后才进 open） ---------------- */

/**
 * 把 super 层的结论写成一条 open 条目（kind=evaluation）。
 * 纪律：①必须带证据 id 且 id 必须存在；②正文不得包含任何 sealed 原文（结论可以引用其存在，不能复述）；
 *      ③只有人（CLI）能调，插件不给 agent 对应工具。
 */
export function promoteConclusion(projectDir, { text, scope = '结论', evidence = [] } = {}) {
  const body = normalizeText(text || '').trim()
  if (!body) return { ok: false, why: '结论正文为空' }
  const open = readOpen(projectDir)
  const sealed = readSealed(projectDir)
  const ids = new Set([...open, ...sealed].map((e) => e.id))
  const missing = (evidence || []).filter((id) => !ids.has(id))
  if (missing.length) return { ok: false, why: '证据 id 不存在：' + missing.join(', ') }
  for (const s of sealed) {
    const t = String(s.text || '')
    if (t.length > 12 && body.includes(t)) return { ok: false, why: '结论里复述了 sealed 原文（禁止）：' + s.id }
  }
  const entry = {
    v: SCHEMA_VERSION,
    id: 'uq_c_' + crypto.createHash('sha1').update(body + '|' + Date.now()).digest('hex').slice(0, 10),
    project: path.basename(projectDir),
    gen: (open.concat(sealed).reduce((m, e) => Math.max(m, Number(e.gen) || 0), 0)) + 1,
    sessionId: 'super',
    seq: Date.now() % 1e6,
    ts: new Date().toISOString(),
    role: 'user',
    text: body,
    digest: digestOf(body),
    kind: 'evaluation',
    visibility: 'open',
    scopes: Array.isArray(scope) ? scope : [scope],
    status: 'active',
    source: 'super',
    evidence: evidence || [],
  }
  const r = addEntries(projectDir, [entry])
  return { ok: true, id: entry.id, ...r }
}

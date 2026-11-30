/**
 * agency.mjs —— The Agency（`@michengai/dsh-agency-agents`）专家名册的**唯一解析口**
 *
 * 谁用（三处，必须同源 —— AGENT-CONVENTIONS §4.7「凡双份必漂移」）：
 *   ① `tools/expert.mjs`     —— **桥 CLI**：本会话没有 `summon_expert` 工具时，用它把人格文本读出来
 *   ② `plugins/n2v-tools/index-v15.js` —— `n2v_expert` 工具（DSH 原生入口的桥）
 *   ③ `skills/novel-to-video/tools/serve-workbench.mjs` —— 自动交接指令里的「专家加载」块（要算启用名单）
 *
 * ## 为什么要桥（2026-10-21 用户要求）
 * 用户原话：「**如果模型可以召唤专家的话,不行的话做个联动让他行**」。
 * 原生 `summon_expert` 只在**装了 Agency 插件、且该插件被加载**的会话里存在；
 * 而专家的人格其实就是**一个 markdown 文件**（`assets/agency-agents/<division>/<id>.md`，
 * 中文版 `assets/agency-agents-zh/`）。⇒ 桥 = 把同一份人格文本读出来给模型自己按它干活。
 * **不虚构名单**：包不在、名单读不出，就如实返回 `ok:false` + 原因。
 *
 * ## 数据从哪来（都是本机既有事实，不新增状态）
 * - 包位置：`<DSH_HOME>/profiles/<名>/node_modules/@michengai/dsh-agency-agents`
 * - 启用名单：profile 的 `cordis.patch.yml`（后手覆盖）→ `cordis.yml` 里 `- id: agency-agents` 行的
 *   `config.enabled` 列表（与 Agency 设置页写的是同一份配置）。
 *   ⚠️ 解析失败一律返回 `{ ok:false }`，**不许**当成"全部启用" —— 那等于绕过用户的启用/禁用选择。
 */

/* --- 可移植根（2026-11-30）：所有本机绝对路径都可被环境变量覆盖 ---
 * N2V_KIT / N2V_PROJECTS / N2V_OUTPUT / N2V_UI；未设置时回退到本机默认值（行为与旧版完全一致）。
 * install.ps1 会写入这四个用户级环境变量 ⇒ clone 到任意路径都能跑。 */
function n2vRoot(kind) {
  const d = { kit: 'D:/dsh/n2v-kit', projects: 'D:/dsh/n2v-projects', output: 'D:/dsh/output', ui: 'D:/dsh/script-to-video-ui' }
  const v = process.env['N2V_' + String(kind).toUpperCase()]
  return (v && String(v).trim()) || d[kind]
}

import fs from 'node:fs'
import path from 'node:path'

export const PKG = '@michengai/dsh-agency-agents'
export const BRIDGE = n2vRoot('kit') + '/tools/expert.mjs'
const DEFAULT_HOME = 'C:/Users/Administrator/.dsh'

const exists = (p) => { try { return fs.existsSync(p) } catch { return false } }
const readText = (p) => { try { return fs.readFileSync(p, 'utf-8') } catch { return null } }

export function dshHome() {
  return process.env.DSH_HOME || process.env.N2V_DSH_HOME || DEFAULT_HOME
}

/** 候选包目录（按可信度排序；`N2V_AGENCY_PKG_ROOT` 可显式指定） */
export function agencyCandidates() {
  const out = []
  const add = (p) => { if (p && !out.includes(p)) out.push(p) }
  if (process.env.N2V_AGENCY_PKG_ROOT) add(process.env.N2V_AGENCY_PKG_ROOT)
  const home = dshHome()
  const profiles = path.join(home, 'profiles')
  let names = []
  try { names = fs.readdirSync(profiles, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) } catch { /* ignore */ }
  // 当前 profile 优先（DSH_PROFILE），再按目录名倒序（新装的在前）
  const current = process.env.DSH_PROFILE
  const ordered = [current, ...names.filter((n) => n !== current).sort().reverse()].filter(Boolean)
  for (const n of ordered) add(path.join(profiles, n, 'node_modules', '@michengai', 'dsh-agency-agents'))
  add(path.join(profiles, 'node_modules', '@michengai', 'dsh-agency-agents'))
  const appdata = process.env.APPDATA || ''
  if (appdata) add(path.join(appdata, 'npm', 'node_modules', '@deepseek-ai', 'dsh', 'node_modules', '@michengai', 'dsh-agency-agents'))
  return out
}

/** 找到第一个**真的有专家资产**的包目录 */
export function resolveAgency() {
  const tried = []
  for (const dir of agencyCandidates()) {
    tried.push(dir)
    if (!exists(path.join(dir, 'assets', 'agency-agents'))) continue
    let version = ''
    try { version = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf-8')).version || '' } catch { /* ignore */ }
    const zhRoot = path.join(dir, 'assets', 'agency-agents-zh')
    return { ok: true, pkgDir: dir, root: path.join(dir, 'assets', 'agency-agents'), zhRoot: exists(zhRoot) ? zhRoot : null, version }
  }
  return { ok: false, why: '没找到 @michengai/dsh-agency-agents 的专家资产目录（找过：' + tried.slice(0, 4).join('；') + '）', tried }
}

/** 从一段 cordis 配置文本里抽 `- id: agency-agents` 行的 config.enabled 列表；没有该行 → null */
export function enabledIdsFromConfigText(text) {
  if (!text) return null
  const lines = String(text).split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const row = lines[i].match(/^(\s*)-\s+id:\s*["']?agency-agents["']?\s*$/)
    if (!row) continue
    const rowIndent = row[1].length
    let inEnabled = false
    let enabledIndent = -1
    const ids = []
    for (let k = i + 1; k < lines.length; k++) {
      const ln = lines[k]
      if (!ln.trim()) continue
      const indent = (ln.match(/^(\s*)/) || ['', ''])[1].length
      // 同层的下一个插件行 ⇒ 本行结束
      if (indent <= rowIndent && /^\s*-\s+id:/.test(ln)) break
      const en = ln.match(/^(\s*)enabled:\s*(.*)$/)
      if (en) {
        inEnabled = true
        enabledIndent = en[1].length
        const inline = (en[2] || '').trim()
        // 行内写法：`enabled: []` / `enabled: [a, b]`
        if (inline) {
          const m = inline.match(/^\[([\s\S]*)\]$/)
          if (m) {
            const body = m[1].trim()
            if (body) for (const part of body.split(',')) { const v = part.trim().replace(/^["']|["']$/g, ''); if (v) ids.push(v) }
          }
          return ids
        }
        continue
      }
      if (inEnabled) {
        if (indent > enabledIndent) {
          const item = ln.match(/^\s*-\s+["']?([^"'\s#]+)["']?\s*$/)
          if (item) { ids.push(item[1]); continue }
        } else {
          // 缩进退回 ⇒ enabled 块结束
          return ids
        }
      }
    }
    return ids
  }
  return null
}

/** 读 profile 配置：patch（后手）优先，其次 cordis.yml；返回 { ok, ids, source, why } */
export function readEnabled(cfgDir) {
  const dir = cfgDir || path.join(dshHome(), 'profiles', process.env.DSH_PROFILE || 'web')
  const files = [path.join(dir, 'cordis.patch.yml'), path.join(dir, 'cordis.yml')]
  for (const f of files) {
    const text = readText(f)
    if (!text) continue
    const ids = enabledIdsFromConfigText(text)
    if (ids !== null) return { ok: true, ids, source: path.basename(f) }
  }
  return { ok: false, ids: [], why: '配置里没有 agency-agents 行（或格式认不出）：' + files.join('、') }
}

function parseFrontmatter(text) {
  const t = String(text || '')
  if (!t.startsWith('---')) return { fm: {}, body: t }
  const end = t.indexOf('\n---', 3)
  if (end < 0) return { fm: {}, body: t }
  const raw = t.slice(3, end)
  const body = t.slice(t.indexOf('\n', end + 1) + 1)
  const fm = {}
  for (const ln of raw.split(/\r?\n/)) {
    const m = ln.match(/^([A-Za-z_][\w-]*):\s*(.*)$/)
    if (!m) continue
    let v = m[2].trim()
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1)
    fm[m[1]] = v
  }
  return { fm, body }
}

function walkExperts(root) {
  const out = []
  let divisions = []
  try { divisions = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) } catch { return out }
  for (const division of divisions) {
    let files = []
    try { files = fs.readdirSync(path.join(root, division)).filter((f) => f.endsWith('.md')) } catch { continue }
    for (const f of files) {
      const id = f.replace(/\.md$/, '')
      out.push({ id, division, path: path.join(root, division, f) })
    }
  }
  return out
}

/**
 * 名册：以**英文资产树**为 id 权威（与配置里的 id 一一对应），中文树只补显示名/描述。
 * 返回 [{ id, division, name, nameEn, emoji, description, path, zhPath, zh }]
 */
export function listExperts() {
  const env = resolveAgency()
  if (!env.ok) return { ok: false, why: env.why, items: [] }
  const zhMap = new Map()
  if (env.zhRoot) {
    for (const e of walkExperts(env.zhRoot)) zhMap.set(e.id, e.path)
  }
  const items = walkExperts(env.root).map((e) => {
    const en = parseFrontmatter(readText(e.path) || '')
    const zhPath = zhMap.get(e.id) || null
    const zh = zhPath ? parseFrontmatter(readText(zhPath) || '') : { fm: {} }
    return {
      id: e.id, division: e.division,
      name: (zh.fm && zh.fm.name) || en.fm.name || e.id,
      nameEn: en.fm.name || e.id,
      emoji: (zh.fm && zh.fm.emoji) || en.fm.emoji || '',
      description: (zh.fm && zh.fm.description) || en.fm.description || '',
      path: e.path, zhPath,
    }
  })
  return { ok: true, pkgDir: env.pkgDir, version: env.version, zh: !!env.zhRoot, items }
}

/** 按 id / 英文名 / 中文名 找专家（大小写不敏感；允许唯一前缀） */
export function findExpert(query, roster) {
  const list = (roster && roster.items) || []
  const q = String(query || '').trim()
  if (!q) return { ok: false, why: '要给专家 id 或名字（node ' + BRIDGE + ' list 看名单）' }
  const lc = q.toLowerCase()
  const exact = list.find((x) => x.id.toLowerCase() === lc)
    || list.find((x) => String(x.nameEn || '').toLowerCase() === lc)
    || list.find((x) => String(x.name || '').toLowerCase() === lc)
  if (exact) return { ok: true, item: exact }
  const hits = list.filter((x) => x.id.toLowerCase().includes(lc) || String(x.nameEn || '').toLowerCase().includes(lc) || String(x.name || '').includes(q))
  if (hits.length === 1) return { ok: true, item: hits[0] }
  if (hits.length > 1) return { ok: false, why: '「' + q + '」不唯一，候选：' + hits.slice(0, 8).map((x) => x.id + '（' + x.name + '）').join('、'), hits: hits.slice(0, 8) }
  return { ok: false, why: '名册里没有「' + q + '」；用 list 看全部（共 ' + list.length + ' 位）' }
}

/** 读出人格全文：{ ok, id, name, emoji, path, lang, text, body } */
export function readExpert(item, lang = 'auto') {
  if (!item) return { ok: false, why: '没有专家条目' }
  const wantZh = lang === 'zh' || (lang === 'auto' && !!item.zhPath)
  const p = wantZh && item.zhPath ? item.zhPath : item.path
  const text = readText(p)
  if (text == null) return { ok: false, why: '人格文件读不到：' + p }
  const { fm, body } = parseFrontmatter(text)
  return {
    ok: true, id: item.id, name: fm.name || item.name, emoji: fm.emoji || item.emoji || '',
    path: p, lang: p === item.zhPath ? 'zh' : 'en', frontmatter: fm, body: String(body || '').trim(), text,
  }
}

/** 环境总览（doctor 用）：包/版本/名册数/启用名单；不做"能否原生召唤"的判断（那要看会话的工具列表） */
export function describeEnvironment(cfgDir) {
  const roster = listExperts()
  const enabled = readEnabled(cfgDir)
  let enabledItems = []
  if (roster.ok && enabled.ok) {
    const set = new Set(enabled.ids.map((x) => x.toLowerCase()))
    enabledItems = roster.items.filter((x) => set.has(x.id.toLowerCase()))
  }
  return {
    ok: roster.ok,
    why: roster.ok ? undefined : roster.why,
    pkgDir: roster.pkgDir, version: roster.version, zh: roster.zh,
    rosterCount: (roster.items || []).length,
    enabled: { ok: enabled.ok, ids: enabled.ids, source: enabled.source, why: enabled.why, items: enabledItems },
    bridge: BRIDGE,
  }
}

/**
 * prefs-store.mjs —— 技能宫殿的偏好记录（per-record Markdown）
 *
 * 存储：D:/dsh/output/experience/prefs/user/pref-<hash>.md
 *   每条 = YAML frontmatter（元数据）+ 正文（逐字原话，永不改写）
 * 索引：运行时扫描目录（量小），不另存 JSON 真源
 * 兼容：user-profile.md 仍是技能启动读的旧入口；新增偏好会同时追加到旧文件，
 *      迁移只读取旧文件、不改旧文件。
 *
 * 研究依据见 docs/PREFERENCE-RESEARCH.md：Markdown 即存储、quote 逐字、
 * supersede 不改旧正文、复习排期保护、注入预算。
 */

/* --- 可移植根（2026-11-30）：所有本机绝对路径都可被环境变量覆盖 ---
 * N2V_KIT / N2V_PROJECTS / N2V_OUTPUT / N2V_UI；未设置时回退到本机默认值（行为与旧版完全一致）。
 * install.ps1 会写入这四个用户级环境变量 ⇒ clone 到任意路径都能跑。 */
function n2vRoot(kind) {
  const d = { kit: 'D:/dsh/n2v-kit', projects: 'D:/dsh/n2v-projects', output: 'D:/dsh/output', ui: 'D:/dsh/script-to-video-ui' }
  const v = process.env['N2V_' + String(kind).toUpperCase()]
  return (v && String(v).trim()) || d[kind]
}

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parsePreferences, appendPreference, PROFILE } from './preferences.mjs';

export const PREFS_ROOT = process.env.N2V_PREFS_ROOT || n2vRoot('output') + '/experience/prefs';
export const PREFS_USER = path.join(PREFS_ROOT, 'user');
export const INJECT_FILE = process.env.N2V_INJECT_FILE || n2vRoot('output') + '/experience/prefs-inject.md';
const LOCK = path.join(PREFS_ROOT, '.lock');
const sha = (s) => crypto.createHash('sha256').update(String(s || '')).digest('hex');
const hash8 = (s) => sha(s).slice(0, 8);
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (date, n) => { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').trim();

function inferKind(section) {
  if (/风格|画面/.test(section)) return 'style';
  if (/声音|节奏|音频/.test(section)) return 'audio';
  if (/流程|确认|习惯/.test(section)) return 'workflow';
  if (/雷区|原则/.test(section)) return 'redline';
  if (/账号|授权/.test(section)) return 'account';
  return 'general';
}
function inferStatus(body) { return /(未定|待填)/.test(body) ? 'provisional' : 'confirmed'; }

function parseRecord(raw, file) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return null;
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if (/^".*"$/.test(v)) v = v.slice(1, -1);
    meta[k] = v;
  }
  const body = m[2].replace(/^\s+|\s+$/g, '');
  return {
    id: meta.id || 'pref-' + hash8(body),
    coord: meta.coord || ('pref.user#' + hash8(body)),
    section: meta.section || '未分区',
    date: meta.date || '',
    status: meta.status || 'confirmed',
    kind: meta.kind || 'general',
    importance: Number(meta.importance || 0.5),
    confidence: Number(meta.confidence || 0.6),
    source: meta.source || file,
    supersedes: (meta.supersedes || '').split(',').map((s) => s.trim()).filter(Boolean),
    superseded_by: meta.superseded_by || '',
    review_next: meta.review_next || '',
    review_ease: Number(meta.review_ease || 2.5),
    review_reps: Number(meta.review_reps || 0),
    legacy: meta.legacy === '1',
    mirror: meta.mirror === '1',
    anchor: sha(body),
    body,
    file,
  };
}

function serialize(rec) {
  const q = (s) => '"' + String(s || '').replace(/"/g, '\\"') + '"';
  return [
    '---',
    `id: ${rec.id}`,
    `coord: ${rec.coord}`,
    `section: ${q(rec.section)}`,
    `date: ${rec.date || ''}`,
    `status: ${rec.status}`,
    `kind: ${rec.kind}`,
    `importance: ${rec.importance}`,
    `confidence: ${rec.confidence}`,
    `source: ${q(rec.source)}`,
    `supersedes: ${(rec.supersedes || []).join(',')}`,
    `superseded_by: ${rec.superseded_by || ''}`,
    `review_next: ${rec.review_next || ''}`,
    `review_ease: ${rec.review_ease || 2.5}`,
    `review_reps: ${rec.review_reps || 0}`,
    `legacy: ${rec.legacy ? '1' : '0'}`,
    `mirror: ${rec.mirror ? '1' : '0'}`,
    '---',
    '',
    rec.body,
    '',
  ].join('\n');
}

function writeRecord(rec) {
  fs.mkdirSync(path.dirname(rec.file), { recursive: true });
  const tmp = `${rec.file}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, serialize(rec), 'utf8');
  fs.renameSync(tmp, rec.file);
}

export function listRecords() {
  try {
    return fs.readdirSync(PREFS_USER).filter((f) => f.endsWith('.md')).map((f) => {
      const file = path.join(PREFS_USER, f);
      return parseRecord(fs.readFileSync(file, 'utf8'), file);
    }).filter(Boolean);
  } catch { return []; }
}

/** 首次调用：把 user-profile.md 的条目导入 prefs/user（按正文 hash 去重，不改旧文件） */
export function ensureMigrated() {
  fs.mkdirSync(PREFS_USER, { recursive: true });
  const existing = listRecords();
  const seen = new Set(existing.map((r) => r.anchor));
  const legacy = parsePreferences(PROFILE);
  let added = 0;
  for (const item of legacy) {
    const anchor = sha(item.text);
    if (seen.has(anchor)) continue;
    const normItem = oneLine(item.text);
    const already = existing.some((r) => {
      const rb = oneLine(r.body);
      return rb === normItem || normItem.includes(rb) || rb.includes(normItem);
    });
    if (already) continue;
    const rec = {
      id: 'pref-' + hash8(item.text),
      coord: 'pref.user#' + hash8(item.text),
      section: item.section,
      date: item.date || '',
      status: inferStatus(item.text),
      kind: inferKind(item.section),
      importance: item.status === 'open' ? 0.4 : 0.6,
      confidence: item.status === 'open' ? 0.4 : 0.6,
      source: 'user-profile.md:' + item.line,
      supersedes: [],
      superseded_by: '',
      review_next: '',
      review_ease: 2.5,
      review_reps: 0,
      legacy: true,
      mirror: false,
      body: item.text,
      file: path.join(PREFS_USER, `pref-${item.date || 'undated'}-${hash8(item.text)}.md`),
    };
    writeRecord(rec);
    seen.add(anchor);
    added += 1;
  }
  return { added, total: existing.length + added };
}

export function dueRecords(date = today()) {
  return listRecords().filter((r) => r.status !== 'superseded' && r.status !== 'refuted' && r.review_next && r.review_next <= date);
}

export function addRecord({ text, section = '', source = '技能宫殿 UI', supersedes = [] }) {
  const body = String(text || '').trim();
  if (!body) throw new Error('偏好内容为空');
  if (body.length > 2000) throw new Error('偏好内容过长（>2000 字）');
  fs.mkdirSync(PREFS_USER, { recursive: true });
  const anchor = sha(body);
  const existing = listRecords();
  if (existing.some((r) => r.anchor === anchor)) {
    const dup = existing.find((r) => r.anchor === anchor);
    return { ok: true, duplicate: true, record: dup };
  }
  const id = 'pref-' + hash8(body);
  const rec = {
    id, coord: 'pref.user#' + hash8(body),
    section: section || '六、技能宫殿新增偏好（自动维护）',
    date: today(), status: 'confirmed', kind: inferKind(section),
    importance: 0.7, confidence: 0.8, source,
    supersedes: supersedes.slice(), superseded_by: '',
    review_next: '', review_ease: 2.5, review_reps: 0,
    legacy: false, mirror: true,
    body, file: path.join(PREFS_USER, `pref-${today()}-${hash8(body)}.md`),
  };
  // 旧入口同步：技能启动仍读 user-profile.md
  try { appendPreference({ text: body, section: rec.section, source }); } catch { }
  for (const oldId of supersedes) {
    const old = listRecords().find((r) => r.id === oldId);
    if (old) { old.status = 'superseded'; old.superseded_by = id; writeRecord(old); }
  }
  writeRecord(rec);
  return { ok: true, duplicate: false, record: rec };
}

export function reviewRecord(id, grade) {
  const g = Math.max(0, Math.min(5, Number(grade)));
  const rec = listRecords().find((r) => r.id === id);
  if (!rec) throw new Error('未找到偏好记录：' + id);
  let ease = rec.review_ease || 2.5;
  ease = Math.max(1.3, ease + (0.1 - (5 - g) * (0.08 + (5 - g) * 0.02)));
  let reps = rec.review_reps || 0;
  let interval = 1;
  if (g < 3) { reps = 0; interval = 1; } else { reps += 1; interval = reps === 1 ? 1 : reps === 2 ? 6 : Math.round((rec.review_next ? 6 : 6) * ease); }
  const next = addDays(today(), interval);
  rec.review_ease = Math.round(ease * 100) / 100;
  rec.review_reps = reps;
  rec.review_next = next;
  rec.confidence = Math.max(0.1, Math.min(1, Math.round(((rec.confidence || 0.5) + (g >= 4 ? 0.05 : -0.05)) * 100) / 100));
  if (g < 3) rec.status = 'provisional';
  writeRecord(rec);
  return { ok: true, record: rec };
}

export function confirmRecord(id) {
  const rec = listRecords().find((r) => r.id === id);
  if (!rec) throw new Error('未找到偏好记录：' + id);
  rec.status = 'confirmed';
  rec.confidence = Math.max(rec.confidence || 0.5, 0.8);
  rec.review_next = addDays(today(), 7);
  rec.review_reps = rec.review_reps || 0;
  writeRecord(rec);
  return { ok: true, record: rec };
}

/** 按 importance×confidence 排序，160×0.9^i 截断，1024 token（CJK 1.5 tok/字）预算 */
export function buildInjection() {
  const rows = listRecords().filter((r) => r.status === 'confirmed' && r.kind !== 'account');
  rows.sort((a, b) => (b.importance * b.confidence) - (a.importance * a.confidence));
  const lines = [];
  let used = 0;
  const budget = 1024 * 0.75; // 约 768 字；按 CJK 1.5 tok/字
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const cap = Math.max(24, Math.round(160 * Math.pow(0.9, i)));
    const text = oneLine(r.body).slice(0, cap);
    const tokens = Math.ceil(text.length * 1.5);
    if (used + tokens > budget) { lines.push(`+${rows.length - i} 条（预算外）`); break; }
    lines.push(`- [${r.coord}] ${text}`);
    used += tokens;
  }
  const out = [
    '# 偏好注入（生成文件，勿手改）',
    '',
    `> 由 palace/prefs-store.mjs 生成；源 = prefs/user/*.md；预算 1024 token；排序 importance×confidence。`,
    `> 生成时间：${new Date().toISOString()}；已用约 ${Math.round(used)} token；候选 ${rows.length} 条。`,
    '',
    ...lines,
    '',
  ].join('\n');
  fs.mkdirSync(path.dirname(INJECT_FILE), { recursive: true });
  fs.writeFileSync(INJECT_FILE, out, 'utf8');
  return { ok: true, file: INJECT_FILE, tokens: Math.round(used), rows: rows.length, text: out };
}

export function stats() {
  const all = listRecords();
  return {
    total: all.length,
    confirmed: all.filter((r) => r.status === 'confirmed').length,
    provisional: all.filter((r) => r.status === 'provisional').length,
    superseded: all.filter((r) => r.status === 'superseded').length,
    due: dueRecords().length,
    legacy: all.filter((r) => r.legacy).length,
    updatedAt: all.length ? new Date(Math.max(...all.map((r) => { try { return fs.statSync(r.file).mtimeMs; } catch { return 0; } }))).toISOString() : '',
  };
}

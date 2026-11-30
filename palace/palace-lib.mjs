#!/usr/bin/env node
/**
 * palace-lib.mjs —— 技能宫殿索引库（P1）
 *
 * 只读 `D:/dsh/output/experience`（真相侧），生成 / 校验「宫.房#桩位 + 门牌 + 路线」。
 * 不写 by-scene 正文；索引只存坐标、门牌、日期精度、行号与内容哈希。
 *
 * 结构约定（见 n2v-kit/docs/PALACE-REFACTOR.md）：
 *   domains  = stv / n2v / shared（共享房放 shared，路线仍由请求宫发起）
 *   type     = numbered（数字规则，两种写法）| scenes（## 场景）| lookup（查表房，无桩）
 *   shared   = true 的房可被任意宫的路线停靠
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
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

export const EXP = n2vRoot('output') + '/experience';
export const SCENE = `${EXP}/by-scene`;
export const PALACE = n2vRoot('kit') + '/palace';
export const CONFIG = {
  domains: {
    stv: { label: 'script-to-video', hall: 'stv-experience.md' },
    n2v: { label: 'novel-to-video', hall: 'n2v-experience.md' },
    shared: { label: '跨技能共享', hall: null },
  },
  sharedRooms: ['script-adapt'],
  lookupRooms: ['_reference'],
};

export const sha = (s) => crypto.createHash('sha1').update(s.replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 12);
export const shaFile = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
export const clean = (s) => s.replace(/[*_`>]/g, '').replace(/\s+/g, ' ').trim();
const stripEmoji = (s) => s.replace(/^[\s🔴⚠️✅❌📌🚩🧯🔁]+/u, '').trim();

export function readHeader(lines) {
  const head = lines.slice(0, 16).join('\n');
  const pick = (re) => (head.match(re) || [])[1]?.trim() || '';
  return {
    trigger: pick(/🚩[^\n]*?读我[：:]\s*\**([^\n*]+)/u),
    gates: pick(/本场景相关门禁[：:]\s*([^\n]+)/u),
    source: pick(/规则来源[：:]\s*([^\n]+)/u),
  };
}

export function findDate(text) {
  let m = text.match(/20\d{2}-\d{2}-\d{2}/);
  if (m) return { date: m[0], precision: 'day' };
  m = text.match(/20\d{2}-\d{2}(?!\d)/);
  if (m) return { date: m[0], precision: 'month' };
  m = text.match(/20\d{2}(?!\d)/);
  if (m) return { date: m[0], precision: 'year' };
  return { date: '', precision: 'unknown' };
}

const _fileDateCache = new Map();
/** 文件级日期兜底：优先 git 最后一次提交日期（与仓库同款口径），失败回退 mtime */
export function fileDateOf(stem) {
  if (_fileDateCache.has(stem)) return _fileDateCache.get(stem);
  let d = '';
  try {
    d = execFileSync('git', ['-C', n2vRoot('kit'), 'log', '-1', '--format=%as', '--', `experience/by-scene/${stem}.md`], { encoding: 'utf8' }).trim();
  } catch { /* ignore */ }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    try { d = fs.statSync(`${SCENE}/${stem}.md`).mtime.toISOString().slice(0, 10); } catch { d = ''; }
  }
  _fileDateCache.set(stem, d);
  return d;
}

export function placardOf(head, room) {
  let t = clean(head);
  const bold = t.match(/\*\*(.+?)\*\*/);
  if (bold) t = bold[1];
  t = stripEmoji(t);
  t = t.replace(/[（(][^）)]*[）)]/g, '');
  t = t.split(/——|：|:|，|,|。|；|;/)[0].trim();
  t = t.replace(/["'“”‘’]/g, '').trim();
  if (t.length > 24) t = t.slice(0, 24);
  return t || room;
}

/** 数字规则：`12. **…**` 与 `## 12. **…**`；支持 66-b；列 0 才认 */
export function parseNumbered(lines) {
  const out = [];
  let cur = null;
  const isRule = (l) => l.match(/^(\d{1,3}(?:-[a-z])?)\.\s+(.*)$/) || l.match(/^##\s+(\d{1,3}(?:-[a-z])?)\.\s+(.*)$/);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const m = isRule(l);
    if (m) {
      if (cur) out.push({ ...cur, bodyText: cur.body.join('\n') });
      cur = { slot: m[1], line: i + 1, head: m[2], body: [m[2]] };
      continue;
    }
    if (cur) {
      if (/^##\s+/.test(l) && !isRule(l)) { out.push({ ...cur, bodyText: cur.body.join('\n') }); cur = null; continue; }
      cur.body.push(l);
    }
  }
  if (cur) out.push({ ...cur, bodyText: cur.body.join('\n') });
  return out;
}

/** 叙事场景：`## 场景：…`（无编号，按出现顺序排桩） */
export function parseScenes(lines) {
  const out = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const m = l.match(/^##\s+场景[：:]\s*(.+)$/u);
    if (m) {
      if (cur) out.push({ ...cur, bodyText: cur.body.join('\n') });
      cur = { slot: null, line: i + 1, head: m[1], body: [m[1]] };
      continue;
    }
    if (cur && /^##\s+/.test(l)) { out.push({ ...cur, bodyText: cur.body.join('\n') }); cur = null; continue; }
    if (cur) cur.body.push(l);
  }
  if (cur) out.push({ ...cur, bodyText: cur.body.join('\n') });
  out.forEach((o, i) => { o.slot = String(i + 1); });
  return out;
}

export function domainOf(stem) {
  if (CONFIG.lookupRooms.includes(stem)) return 'shared';
  if (CONFIG.sharedRooms.includes(stem)) return 'shared';
  if (/^n2v-/.test(stem)) return 'n2v';
  return 'stv';
}

export function typeOf(stem) {
  if (CONFIG.lookupRooms.includes(stem)) return 'lookup';
  return 'auto';
}

/** 解析一册：自动在 numbered / scenes 之间选择（mixed adapter） */
export function parseRoom(stem, withBody = false) {
  const file = `${SCENE}/${stem}.md`;
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split('\n');
  const hdr = readHeader(lines);
  const type0 = typeOf(stem);
  if (type0 === 'lookup') {
    return { file, text, lines: lines.length - 1, type: 'lookup', ...hdr, slots: [] };
  }
  let raw = parseNumbered(lines);
  let type = 'numbered';
  if (raw.length === 0) { raw = parseScenes(lines); type = 'scenes'; }
  const slots = raw.map((r) => {
    const body = r.bodyText || '';
    const d = findDate(body);
    const base = placardOf(r.head, stem);
    let date = d.date;
    let datePrecision = d.precision;
    let dateSource = d.precision === 'unknown' ? 'unknown' : 'inline';
    if (datePrecision === 'unknown') {
      const fd = fileDateOf(stem);
      if (fd) { date = fd; datePrecision = 'file'; dateSource = 'git-file'; }
    }
    const suffix = datePrecision === 'day' ? date.replaceAll('-', '')
      : datePrecision === 'month' ? date.replaceAll('-', '')
        : datePrecision === 'year' ? date : '';
    return {
      slot: r.slot, coord: `${domainOf(stem)}.${stem}#${r.slot}`,
      placard: suffix ? `${base}-${suffix}` : base,
      date, datePrecision, dateSource,
      line: r.line, anchor: sha(body.slice(0, 400)),
      chars: body.length,
      ...(withBody ? { bodyText: body } : {}),
    };
  });
  return { file, text, lines: lines.length - 1, type, ...hdr, slots };
}

/** 从必读层 §二 表格抽路线：动作 → 分册 → 命令 */
export function parseRoutes(domainKey, hallFile, index) {
  if (!hallFile) return [];
  const lines = fs.readFileSync(`${EXP}/${hallFile}`, 'utf8').split('\n');
  const out = [];
  for (const l of lines) {
    if (!/^\|/.test(l)) continue;
    const cells = l.split('|').map((x) => x.trim()).filter(Boolean);
    if (cells.length < 3) continue;
    const roomM = cells[1]?.match(/`by-scene\/([^`]+)\.md`/);
    if (!roomM) continue;
    const room = roomM[1];
    const shared = !!index.domains.shared?.rooms?.[room];
    const target = shared ? index.domains.shared.rooms[room] : index.domains[domainKey]?.rooms?.[room];
    const stops = target?.slots.map((s) => s.coord) || [];
    out.push({
      id: `${domainKey}.${room}`, domain: domainKey, room, shared,
      lookup: target?.type === 'lookup',
      action: clean(cells[0]).slice(0, 70), cmd: cells[2] || '',
      gates: target?.gates || '', stops,
    });
  }
  return out;
}

export function buildIndex() {
  const index = { version: 2, generatedAt: new Date().toISOString(), domains: {}, routes: [], problems: [], stats: {} };
  for (const [dk, d] of Object.entries(CONFIG.domains)) {
    index.domains[dk] = { label: d.label, hallFile: d.hall, rooms: {} };
  }
  const files = fs.readdirSync(SCENE).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, ''));
  for (const stem of files.sort()) {
    const dk = domainOf(stem);
    const room = parseRoom(stem);
    room.shared = CONFIG.sharedRooms.includes(stem);
    room.sourceHash = shaFile(room.text);
    room.stem = stem;
    delete room.text;
    index.domains[dk].rooms[stem] = room;
  }
  index.routes = [
    ...parseRoutes('stv', CONFIG.domains.stv.hall, index),
    ...parseRoutes('n2v', CONFIG.domains.n2v.hall, index),
  ];
  const coords = new Map(), placards = new Map();
  const stats = {
    domains: Object.keys(index.domains).length,
    rooms: 0, slots: 0, sharedRooms: 0, lookupRooms: 0,
    datePrecision: { day: 0, month: 0, year: 0, file: 0, unknown: 0 },
    triggered: 0, gated: 0, chars: 0,
  };
  for (const [dk, dom] of Object.entries(index.domains)) {
    for (const [room, r] of Object.entries(dom.rooms)) {
      stats.rooms++;
      if (r.shared) stats.sharedRooms++;
      if (r.type === 'lookup') stats.lookupRooms++;
      if (r.trigger) stats.triggered++;
      if (r.gates) stats.gated++;
      for (const s of r.slots) {
        stats.slots++; stats.chars += s.chars;
        stats.datePrecision[s.datePrecision] = (stats.datePrecision[s.datePrecision] || 0) + 1;
        if (coords.has(s.coord)) index.problems.push(`坐标撞位：${s.coord}`);
        coords.set(s.coord, true);
        if (!placards.has(s.placard)) placards.set(s.placard, []);
        placards.get(s.placard).push(s.coord);
      }
      if (r.type !== 'lookup' && r.slots.length === 0) index.problems.push(`空房（非查表房）：${dk}.${room}`);
      if (r.type === 'lookup' && r.slots.length > 0) index.problems.push(`查表房不应有桩：${dk}.${room}`);
    }
  }
  for (const [p, list] of placards) if (list.length > 1) index.problems.push(`门牌重复：「${p}」${list.join(', ')}`);
  for (const rt of index.routes) {
    const target = rt.shared ? index.domains.shared.rooms[rt.room] : index.domains[rt.domain]?.rooms?.[rt.room];
    if (!target) { index.problems.push(`路线指向不存在的房：${rt.id}`); continue; }
    if (!rt.lookup && rt.stops.length === 0) index.problems.push(`路线无停靠：${rt.id}`);
  }
  const routed = new Set(index.routes.map((r) => `${r.shared ? 'shared' : r.domain}.${r.room}`));
  for (const [dk, dom] of Object.entries(index.domains)) {
    for (const room of Object.keys(dom.rooms)) {
      if (!routed.has(`${dk}.${room}`)) index.problems.push(`房间没有路线：${dk}.${room}`);
    }
  }
  index.stats = { ...stats, placardUnique: placards.size, problems: index.problems.length };
  return index;
}

/** 校验：重建索引并与磁盘 index.json 比对（锚点/源文件哈希），同时报结构问题
 *  ⚠️ 2026-10-19：补三类此前会静默漏掉的漂移：
 *    ① 源文件在、索引里没有（新增房）——原逻辑已报；
 *    ② **索引里有、源文件已删**（删册后旧索引残留）——原逻辑不查 old→fresh，会假绿；
 *    ③ **路线表变了**（必读层 §二 / 房集合变化）——原逻辑只比房间哈希+桩数，路线变了不报。
 *  判据：重建后的 fresh 与磁盘 old 双向比房集合，并比路线签名（id/action/room/shared/lookup/stops/gates）。 */
export function checkIndex(indexFile = `${PALACE}/index.json`) {
  const fresh = buildIndex();
  const problems = [...fresh.problems];
  if (!fs.existsSync(indexFile)) {
    problems.push(`index.json 不存在：${indexFile}`);
    return { fresh, problems };
  }
  const old = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  const routeSig = (rs) => JSON.stringify((rs || []).map((r) => [r.id, r.action, r.room, !!r.shared, !!r.lookup, (r.stops || []).length, r.gates || '']));
  for (const [dk, dom] of Object.entries(fresh.domains)) {
    for (const [room, r] of Object.entries(dom.rooms)) {
      const o = old.domains?.[dk]?.rooms?.[room];
      if (!o) { problems.push(`索引缺房：${dk}.${room}`); continue; }
      if (o.sourceHash !== r.sourceHash) problems.push(`源文件已变，需重建索引：${dk}.${room}`);
      if (o.slots.length !== r.slots.length) problems.push(`桩位数不符：${dk}.${room}`);
    }
  }
  // ② 反向：索引里有、磁盘源文件已删（删册后必须重建，否则旧房/旧桩永远留在索引里）
  for (const [dk, dom] of Object.entries(old.domains || {})) {
    for (const room of Object.keys(dom.rooms || {})) {
      if (!fresh.domains?.[dk]?.rooms?.[room]) problems.push(`索引多出房（源文件已删？）：${dk}.${room}`);
    }
  }
  // ③ 路线表：必读层 §二 或房集合变化都会改 routes；不比就等于"改了路线没人知道"
  if (routeSig(old.routes) !== routeSig(fresh.routes)) problems.push('路线表已变（必读层 §二 / 房集合变化），需重建索引');
  return { fresh, problems };
}

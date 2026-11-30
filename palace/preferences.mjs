/**
 * preferences.mjs —— 技能宫殿的「用户偏好」维护
 *
 * 真相仍是 `D:/dsh/output/experience/user-profile.md`（技能启动协议必读的那份）。
 * 本模块只做：解析成结构化条目（给 UI/检索）+ 受控追加（UI 新增偏好）。
 * 不做 LLM 改写、不搬正文；追加前备份，写入带跨进程锁。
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
import { withLock } from '../shared/state-store.mjs';

export const PROFILE = process.env.N2V_USER_PROFILE || n2vRoot('output') + '/experience/user-profile.md';
const PROFILE_LOCK = PROFILE + '.lock';

const clean = (s) => String(s || '').replace(/[*_`>]/g, '').replace(/\s+/g, ' ').trim();
const today = () => new Date().toISOString().slice(0, 10);

function titleOf(body) {
  const first = String(body || '').split('\n')[0] || '';
  const bold = first.match(/\*\*(.+?)\*\*/);
  let t = bold ? bold[1] : first.replace(/^[-*\d.\s]+/, '');
  t = clean(t).split(/[：:，,。]/)[0];
  if (t.length > 30) t = t.slice(0, 30);
  return t || '（未命名偏好）';
}

/** 解析 user-profile.md 的顶层 bullet 为偏好条目 */
export function parsePreferences(file = PROFILE) {
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split('\n');
  const items = [];
  let section = '';
  let sectionIndex = 0;
  let cur = null;

  const flush = () => {
    if (!cur) return;
    const body = cur.body.join('\n').trim();
    if (!body) { cur = null; return; }
    // 跳过"待填/未定"占位
    if (/^_?（?(未定|待填)/.test(body) && body.length < 80) { cur = null; return; }
    const dateM = body.match(/20\d{2}-\d{2}-\d{2}/);
    const id = crypto.createHash('sha1').update(section + '|' + body).digest('hex').slice(0, 8);
    items.push({
      id,
      coord: `pref.user#${id}`,
      section,
      sectionIndex,
      title: titleOf(body),
      text: body,
      date: dateM ? dateM[0] : '',
      line: cur.line,
      status: /(未定|待填)/.test(body) ? 'open' : 'active',
      source: 'user-profile.md',
    });
    cur = null;
  };

  lines.forEach((line, i) => {
    const h = line.match(/^##\s+(.+)$/);
    if (h) { flush(); section = h[1].trim(); sectionIndex += 1; return; }
    if (/^#\s+/.test(line)) { flush(); return; }
    const b = line.match(/^-\s+(.*)$/);
    if (b) { flush(); cur = { line: i + 1, body: [b[1]] }; return; }
    if (cur) {
      if (/^(---|\s*$)/.test(line)) return;
      cur.body.push(line);
    }
  });
  flush();
  return items.filter((x) => x.section && !/账号|授权清单/.test(x.section));
}

export function sections(file = PROFILE) {
  return [...new Set(parsePreferences(file).map((x) => x.section))];
}

/** 追加一条偏好到 user-profile.md（带日期/来源；先备份；同文去重） */
export function appendPreference({ text, section = '', source = '技能宫殿 UI' }, file = PROFILE) {
  const body = String(text || '').trim();
  if (!body) throw new Error('偏好内容为空');
  if (body.length > 1200) throw new Error('偏好内容过长（>1200 字），请拆成多条');
  const sec = String(section || '').trim() || '六、技能宫殿新增偏好（自动维护）';
  const date = today();

  return withLock(PROFILE_LOCK, () => {
    const raw = fs.readFileSync(file, 'utf8');
    const norm = clean(body);
    const existing = parsePreferences(file);
    if (existing.some((x) => clean(x.text).includes(norm) || norm.includes(clean(x.text)))) return { ok: true, duplicate: true, file, date, section: sec };

    const title = titleOf(body).slice(0, 24);
    const entryLines = [
      `- **${title}**（${date} · 来源：${source}）`,
      ...body.split('\n').map((l, i) => (i === 0 ? `  - ${l}` : `    ${l}`)),
    ];
    const lines = raw.split('\n');
    let insertAt = -1;
    const hIdx = lines.findIndex((l) => l.trim() === `## ${sec}`);
    if (hIdx >= 0) {
      let j = hIdx + 1;
      while (j < lines.length && !/^##\s+/.test(lines[j]) && !/^---\s*$/.test(lines[j])) j++;
      insertAt = j;
    } else {
      const end = lines.findIndex((l) => /^---\s*$/.test(l));
      insertAt = end >= 0 ? end : lines.length;
      lines.splice(insertAt, 0, '', `## ${sec}`, '');
      insertAt += 3;
    }
    lines.splice(insertAt, 0, ...entryLines, '');
    const next = lines.join('\n');

    const backup = `${file}.bak-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`;
    fs.copyFileSync(file, backup);
    const tmp = `${file}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, next, 'utf8');
    fs.renameSync(tmp, file);
    return { ok: true, duplicate: false, file, date, section: sec, backup, line: insertAt + 1 };
  });
}

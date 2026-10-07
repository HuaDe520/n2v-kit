#!/usr/bin/env node
// build-workbench.mjs — 从 project.json + 目录扫描重建 IDE 式项目工作台 workbench.html
// 用法: node build-workbench.mjs <项目目录>
// 依赖: 同目录 workbench.template.html（init 时已拷入 _workbench/）；缺失时回退技能模板目录。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IMG_RE = /\.(png|jpe?g|webp|gif)$/i;
const VID_RE = /\.(mp4|webm|mov)$/i;
const AUD_RE = /\.(mp3|m4a|wav)$/i;
const CAP = 60000; // 单个 md 文本最大嵌入字符

function walk(dir, out = [], depth = 0) {
  if (!fs.existsSync(dir) || depth > 8) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out, depth + 1);
    else out.push(p);
  }
  return out;
}
function rel(p, root) { return p.replace(/\\/g, '/').replace(root.replace(/\\/g, '/') + '/', ''); }
function readClean(file) {
  let t = fs.readFileSync(file, 'utf-8');
  if (t.charCodeAt(0) === 0xfeff) t = t.slice(1); // 去 BOM（PS 等工具写的文件可能带）
  return t;
}
function readMd(root, file) {
  if (!fs.existsSync(file)) return null;
  let text = readClean(file);
  if (text.length > CAP) text = text.slice(0, CAP) + '\n…(截断)';
  return { rel: rel(file, root), name: path.basename(file), text };
}
function scanAssetDirs(root, dir) {
  const base = path.join(root, dir);
  const out = [];
  if (!fs.existsSync(base)) return out;
  for (const d of fs.readdirSync(base, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const ad = path.join(base, d.name);
    const card = readMd(root, path.join(ad, 'card.md'));
    let name = '';
    if (card) {
      const m = card.text.match(/^#\s*[^#\n]*[：:]\s*([^\n<]+)/m);
      if (m) name = m[1].trim();
    }
    if (!name) name = d.name;
    const imgs = [];
    for (const f of walk(path.join(ad, 'refs'))) {
      if (IMG_RE.test(f)) {
        const r = rel(f, root);
        imgs.push({ rel: r, name: path.basename(f) });
      }
    }
    // 定妆图管理制度：读 manifest.json（可选）→ 矩阵表格数据
    let matrix = null;
    try {
      const mj = JSON.parse(readClean(path.join(ad, 'manifest.json')));
      const outs = [];
      for (const [oid, ov] of Object.entries((mj && mj.outfits) || {})) {
        const cells = [];
        for (const [ck, cv] of Object.entries((ov && ov.cells) || {})) {
          const file = cv && cv.file;
          // file 语义：相对 refs/ 的路径（`daily-front-full.png` 或 `_candidates/xxx__c1.png`）；
          // 兼容旧写法（显式带 refs/ 前缀）。_candidates/_archive 都在 refs/ 之下。
          const absFile = file ? (file.startsWith('refs/') ? path.join(ad, file) : path.join(ad, 'refs', file)) : '';
          cells.push({
            key: ck, status: (cv && cv.status) || 'todo', note: (cv && cv.note) || '',
            label: (cv && cv.label) || '', source: (cv && cv.source) || '',
            seed: (cv && cv.seed) || '', channel: (cv && cv.channel) || '',
            reviewNote: (cv && cv.reviewNote) || '', confirmedAt: (cv && cv.confirmedAt) || '',
            rejected: (cv && cv.rejected) || null,
            file: file || '', rel: absFile ? rel(absFile, root) : '',
            exists: !!file && fs.existsSync(absFile),
          });
        }
        outs.push({ id: oid, name: (ov && ov.name) || oid, outfitStr: (ov && ov.outfitStr) || '', cells });
      }
      if (outs.length) matrix = { style: (mj && mj.style) || '', outfits: outs, updated: (mj && mj.updated) || '' };
    } catch (e) { matrix = null; }
    out.push({ id: d.name, name, dir: dir + '/' + d.name, card: card ? card.text : '', imgs, matrix });
  }
  return out;
}
function scanEpisodes(root) {
  const base = path.join(root, 'episodes');
  const dirs = [];
  if (fs.existsSync(base)) {
    for (const d of fs.readdirSync(base, { withFileTypes: true })) {
      if (d.isDirectory() && /^ep/i.test(d.name)) dirs.push(d.name);
    }
  }
  dirs.sort();
  return dirs.map((dir) => {
    const files = [];
    const mdFiles = walk(path.join(base, dir)).filter((f) => f.endsWith('.md')).sort();
    // 段落级就地确认状态：episodes/<ep>/review.json → { "<file>": { "<paraId>": {ok,comment,at} } }
    let review = {};
    try { review = JSON.parse(readClean(path.join(base, dir, 'review.json'))); } catch (e) { review = {}; }
    for (const f of mdFiles) {
      const md = readMd(root, f);
      if (!md) continue;
      if (/draft|正文|稿/.test(md.name)) {
        const n = (md.text.match(/^>\s*\[P\d+\]/gm) || []).length;
        if (n > 0) md.paras = n;
      }
      md.review = review[md.name] || {};
      files.push(md);
    }
    return { id: String(dir).replace(/^ep/i, 'EP'), dir: 'episodes/' + dir, files };
  });
}
function scanMedia(root) {
  const labels = { frames: '出片帧', videos: '成片视频', audio: '配音音频', subtitles: '字幕', dist: '交付件' };
  const out = [];
  for (const [dir, label] of Object.entries(labels)) {
    const b = path.join(root, dir);
    if (!fs.existsSync(b)) continue;
    const files = [];
    for (const f of walk(b, [], 3)) {
      const n = path.basename(f);
      if (IMG_RE.test(f) || VID_RE.test(f) || AUD_RE.test(f) || f.endsWith('.srt') || f.endsWith('.jsonl') || f.endsWith('.json')) {
        files.push(rel(f, root));
      }
    }
    if (files.length) out.push({ dir, label, files });
  }
  return out;
}
function safe(s, d) { return s == null ? d : s; }

/* 首尾帧（就地确认用）：扫 frames/ 下所有图片，按「集 / 镜头」分组；读 frames/review.json 带回确认状态 */
function scanFrames(root) {
  const base = path.join(root, 'frames');
  if (!fs.existsSync(base)) return [];
  let review = {};
  try { review = JSON.parse(readClean(path.join(base, 'review.json'))) || {}; } catch (e) { review = {}; }
  const files = walk(base, [], 4)
    .filter((f) => IMG_RE.test(f))
    .map((f) => {
      const r = rel(f, base).replace(/\\/g, '/');
      const st = fs.statSync(f);
      const rv = review[r] || {};
      const parts = r.split('/');
      const ep = parts.length > 1 ? String(parts[0]).replace(/^ep/i, 'EP') : '未分集';
      const nm = parts[parts.length - 1];
      const kind = /last|尾/i.test(nm) ? '尾帧' : (/first|首/i.test(nm) ? '首帧' : '帧');
      return {
        rel: r, ep, name: nm, kind, size: st.size,
        mtime: st.mtime.toISOString().slice(0, 16).replace('T', ' '),
        url: '/p/' + encodeURIComponent(path.basename(root)) + '/frames/' + r.split('/').map(encodeURIComponent).join('/'),
        ok: rv.ok === true ? true : (rv.ok === false ? false : null),
        comment: rv.comment || '', at: rv.at || '',
      };
    })
    .sort((a, b) => (a.ep === b.ep ? a.name.localeCompare(b.name) : a.ep.localeCompare(b.ep)));
  return files;
}

export function build(projectDir, opts = {}) {
  const root = path.resolve(projectDir);
  if (!fs.existsSync(path.join(root, 'project.json'))) {
    throw new Error('缺少 project.json：' + root + '（请用 init-project.mjs 建项目）');
  }
  const proj = JSON.parse(readClean(path.join(root, 'project.json')));
  const P = proj.project || {};
  const B = proj.book || {};
  const book = {
    novelTitle: safe(P.novelTitle, safe(B.novelTitle, '')),
    author: safe(P.author, ''),
    status: safe(P.status, '完结'),
    updateFreq: safe(P.updateFreq, ''),
    sentinelChapter: safe(P.sentinelChapter, safe(B.sentinelChapter, 0)),
    planBuffer: safe(P.planBuffer, 5),
    chapters: safe(B.chapters, 0),
    license: safe(B.license, ''),
    source: safe(B.source, ''),
    targetForm: safe(B.targetForm, '漫剧'),
    aspect: safe(B.aspect, '9:16'),
    styleNote: safe(B.styleNote, ''),
    updated: safe(P.updated, ''),
  };

  const chars = scanAssetDirs(root, 'assets/characters');
  const scenes = scanAssetDirs(root, 'assets/scenes');
  const props = scanAssetDirs(root, 'assets/props');
  const epDirs = scanEpisodes(root);

  // 合并 project.json 里的分集状态/钩子（大小写不敏感匹配）
  const up = (s) => String(s || '').toUpperCase();
  const planIndex = {};
  for (const e of proj.episodes || []) planIndex[up(String(e.id))] = e;
  const episodes = epDirs.map((d) => {
    const p = planIndex[up(d.id)] || {};
    return {
      id: d.id,
      chapters: safe(p.chapters, ''),
      hook: safe(p.hook, ''),
      endHook: safe(p.endHook, ''),
      duration: safe(p.duration, ''),
      assets: safe(p.assets, ''),
      status: safe(p.status, '规划'),
      files: d.files,
    };
  });
  // project.json 里有但目录还没建的集
  for (const e of proj.episodes || []) {
    if (!episodes.find((x) => up(x.id) === up(e.id))) {
      episodes.push({ id: e.id, chapters: safe(e.chapters, ''), hook: safe(e.hook, ''), endHook: safe(e.endHook, ''), duration: safe(e.duration, ''), assets: safe(e.assets, ''), status: safe(e.status, '规划'), files: [] });
    }
  }
  episodes.sort((a, b) => a.id.localeCompare(b.id));

  const books = [];
  if (fs.existsSync(path.join(root, 'bookshelf'))) {
    for (const f of walk(path.join(root, 'bookshelf')).filter((x) => x.endsWith('.md'))) {
      if (/\/raw\//.test(f.replace(/\\/g, '/'))) continue;
      const md = readMd(root, f);
      if (md) books.push(md);
    }
  }
  const oneMd = (relp) => readMd(root, path.join(root, relp));
  const glossary = oneMd('assets/glossary.md') ? [oneMd('assets/glossary.md')] : [];
  const style = oneMd('assets/style-anchor.md') ? [oneMd('assets/style-anchor.md')] : [];
  const publishFile = oneMd('feedback/publish.md');
  const ledger = oneMd('feedback/ledger.md');
  const expFiles = [];
  if (fs.existsSync(path.join(root, 'experience'))) {
    for (const f of walk(path.join(root, 'experience')).filter((x) => x.endsWith('.md'))) {
      const md = readMd(root, f);
      if (md) expFiles.push(md);
    }
  }
  const handoff = oneMd('00-HANDOFF.md');

  // ★ 本项目绑定的会话 id（2026-09-13 gen16 新增）
  // 为什么必须注入：工作台的「确认面板」浮层原先**拉全局 /confirm3/api 的全部会话**，
  // 于是**别的项目的历史确认项（连图片）会混进本项目工作台**（用户实测：苏心之恋的少女基准脸）。
  // 有了它，浮层只认本项目会话；查不到时才退回全局并明确提示。
  let boundSessionId = '';
  try {
    const bindFile = path.join(path.dirname(root), '.project-sessions.json');
    if (fs.existsSync(bindFile)) {
      const b = JSON.parse(fs.readFileSync(bindFile, 'utf-8').replace(/^\uFEFF/, ''));
      const rec = b[path.basename(root)];
      if (rec && rec.sessionId) boundSessionId = String(rec.sessionId);
    }
  } catch (e) { /* 绑定表不可读就不注入，浮层会退回全局+提示 */ }

  const data = {
    projectTitle: P.name || book.novelTitle || path.basename(root),
    projectName: path.basename(root),
    projectDir: root,
    confirmUrl: 'http://127.0.0.1:3080/confirm3',
    boundSessionId,
    book,
    chars, scenes, props,
    glossary, style,
    episodes,
    frames: scanFrames(root),
    media: scanMedia(root),
    books,
    publishFile: publishFile || { rel: 'feedback/publish.md', name: 'publish.md', text: '' },
    publishText: publishFile ? publishFile.text : '',
    ledger: ledger || { rel: 'feedback/ledger.md', name: 'ledger.md', text: '' },
    ledgerText: ledger ? ledger.text : '',
    projectExp: expFiles[0] || { rel: 'experience/', name: '经验目录', text: '' },
    handoff: handoff || null,
    updated: new Date().toISOString().slice(0, 16).replace('T', ' '),
    error: null,
  };

  // 模板定位：项目 _workbench/ → 本脚本同目录 → 技能 templates/
  const cands = [
    path.join(root, '_workbench', 'workbench.template.html'),
    path.join(__dirname, 'workbench.template.html'),
    path.join(__dirname, '..', 'templates', 'workbench.template.html'),
  ];
  const tplPath = cands.find((p) => fs.existsSync(p));
  if (!tplPath) throw new Error('找不到 workbench.template.html（候选：' + cands.join(' | ') + '）');
  let html = fs.readFileSync(tplPath, 'utf-8');

  const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const rebuildCmd = 'node "' + path.join(root, '_workbench', 'build-workbench.mjs') + '" "' + root + '"';
  html = html.split('__N2V_DATA__').join(json);
  html = html.split('__N2V_TITLE__').join(escHtml(data.projectTitle));
  html = html.split('__WORKBENCH_REBUILD__').join(escHtml(rebuildCmd));
  html = html.split('__DATA_SRC__').join(escHtml(root));

  const out = path.join(root, 'workbench.html');
  fs.writeFileSync(out, html, 'utf-8');
  return out;
}
function escHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// CLI
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] || process.cwd();
  try {
    const out = build(dir);
    console.log('workbench rebuilt -> ' + out);
  } catch (e) {
    console.error('ERROR: ' + e.message);
    process.exit(1);
  }
}

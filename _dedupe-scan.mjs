// n2v-kit redundancy scan. Judge-only: writes _dedupe-plan.txt, deletes nothing.
// Rule order: (1) live sibling exists?  (2) body verbatim contained in a *-full-*.md archive?
//             (3) MAINTENANCE-style rule files -> section 8 change record covers it?
//             (4) plugins/ -> report only.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'D:/dsh/n2v-kit';
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const norm = (t) => t.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (['.git', 'node_modules'].includes(e.name)) continue; walk(p, out); }
    else out.push(p);
  }
  return out;
}

const allFiles = walk(ROOT);
const bakRe = /\.(bak|v1-bak|v2-bak)[^/\\]*$/;
const candidates = allFiles.filter((f) => bakRe.test(path.basename(f)));
const archives = allFiles.filter((f) => /-full-[^/\\]*\.md$/.test(path.basename(f)));

// read + normalise every archive once
const archiveData = archives.map((f) => {
  const text = norm(fs.readFileSync(f, 'utf8'));
  return { path: f, rel: rel(f), text, lines: text.split('\n') };
});

function stripFrontMatter(text) {
  const lines = text.split('\n');
  if (lines[0] !== '---') return text;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === '---') return lines.slice(i + 1).join('\n');
    if (i > 60) break;
  }
  return text;
}

const trimBlank = (t) => t.replace(/^\n+/, '').replace(/\n+$/, '\n');

// longest run of consecutive source lines occurring as one contiguous substring of target
function longestRun(srcLines, tgtText) {
  let best = { len: 0, srcFrom: -1, srcTo: -1, tgtAt: -1 };
  const check = (len) => {
    for (let i = 0; i + len <= srcLines.length; i++) {
      const probe = srcLines.slice(i, i + len).join('\n');
      if (probe.trim() === '') continue;
      const at = tgtText.indexOf(probe);
      if (at >= 0) return { len, srcFrom: i + 1, srcTo: i + len, at };
    }
    return null;
  };
  let lo = 1, hi = srcLines.length;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = check(mid);
    if (r) { best = { len: r.len, srcFrom: r.srcFrom, srcTo: r.srcTo, tgtAt: r.at }; lo = mid + 1; }
    else hi = mid - 1;
  }
  return best;
}

function analyse(srcRaw, arch) {
  const src = trimBlank(norm(srcRaw));
  const body = trimBlank(stripFrontMatter(src));
  const S = src.split('\n');
  const T = arch.lines;
  const tgtText = arch.text;
  const idx = new Map();
  T.forEach((l, i) => { if (!idx.has(l)) idx.set(l, []); idx.get(l).push(i); });

  let total = 0, found = 0;
  const missing = [];
  for (let i = 0; i < S.length; i++) {
    if (S[i].trim() === '') continue;
    total++;
    if (idx.has(S[i])) found++; else missing.push(i + 1);
  }
  const run = longestRun(S, tgtText);
  const tgtLineAt = run.at >= 0 ? tgtText.slice(0, run.at).split('\n').length : -1;

  const fullContained = tgtText.includes(src);
  const bodyContained = body !== src && tgtText.includes(body);
  return {
    lines: S.length, bytes: Buffer.byteLength(srcRaw),
    contentLines: total, foundLines: found, coverage: total ? found / total : 1,
    missingCount: missing.length, firstMissing: missing.length ? missing.slice(0, 8) : [],
    fullContained, bodyContained,
    run: { ...run, tgtLineFrom: tgtLineAt, tgtLineTo: tgtLineAt >= 0 ? tgtLineAt + run.len - 1 : -1 },
  };
}

const out = [];
const P = (s = '') => out.push(s);
const stamp = new Date().toISOString();

P('n2v-kit 冗余备份判据扫描（judge only，未删除任何文件）');
P('scan time: ' + stamp);
P('root: ' + ROOT);
P('candidate backups: ' + candidates.length);
P('archives (*-full-*.md): ' + archiveData.map((a) => a.rel).join(' | '));
P('machine line/byte counting: node (fs.readFileSync + split) — PowerShell Get-Content not used');
P('');

const records = [];
for (const f of candidates.sort()) {
  const r = rel(f);
  const srcRaw = fs.readFileSync(f, 'utf8');
  const dir = path.dirname(f);
  const base = path.basename(f);

  // rule 1: live sibling = strip the backup suffix family
  let liveName = null;
  let m;
  if ((m = base.match(/^(.*)\.v[0-9]+-bak-[^/\\]*$/))) liveName = m[1];
  else if ((m = base.match(/^(.*)\.bak-[^/\\]*$/))) liveName = m[1];
  else if ((m = base.match(/^(.*)\.bak$/))) liveName = m[1];
  const livePath = liveName ? path.join(dir, liveName) : null;
  const liveExists = !!(livePath && fs.existsSync(livePath) && fs.statSync(livePath).isFile());

  const inPlugins = r.startsWith('plugins/');
  const inSkills = r.startsWith('skills/');
  const inExperience = r.startsWith('experience/');

  // rule 2: archives
  const hits = [];
  for (const a of archiveData) {
    const an = analyse(srcRaw, a);
    hits.push({ arch: a, an });
  }
  hits.sort((x, y) => (y.an.fullContained || y.an.bodyContained ? 1 : 0) - (x.an.fullContained || x.an.bodyContained ? 1 : 0)
    || y.an.run.len - x.an.run.len || y.an.coverage - x.an.coverage);
  const best = hits[0];

  let rule, verdict, evidence;
  if (inPlugins) {
    rule = '4 (plugins/ 本次不动)';
    verdict = 'KEEP (out of scope)';
    evidence = 'plugins/ 目录整体排除；仅登记，不评估、不删除';
  } else if (r === 'experience/MAINTENANCE.md.bak-gen25') {
    rule = '3 (维护规则文件 → 查 §8 变更记录)';
    verdict = 'PENDING §8 CHECK';
    evidence = '见下方 §8 对照区';
  } else if (!liveExists) {
    rule = '1 (无同名活文件)';
    verdict = 'KEEP';
    evidence = '同目录无活文件 ' + (liveName || '(未能推导)') + ' ⇒ 仅此一份';
  } else if (best.an.fullContained || best.an.bodyContained) {
    rule = '1+2 (旧版本 + 正文逐字归档)';
    verdict = 'DELETE';
    evidence = `正文逐字包含于 ${best.arch.rel} 第 ${best.an.run.tgtLineFrom}-${best.an.run.tgtLineTo} 行`
      + (best.an.fullContained ? '（整文件连续命中）' : '（去 YAML front-matter 后连续命中）');
  } else {
    rule = '1+2 (旧版本但归档未覆盖)';
    verdict = 'KEEP (仅此一份)';
    evidence = `未在 ${best.arch.rel} 中找到连续正文：最长连续命中仅 ${best.an.run.len}/${best.an.lines} 行`
      + `，行覆盖 ${best.an.foundLines}/${best.an.contentLines}`
      + (best.an.firstMissing.length ? `，首个未命中行 ${best.an.firstMissing.join(',')}` : '');
  }

  const rec = { r, bytes: Buffer.byteLength(srcRaw), lines: norm(srcRaw).split('\n').length, liveName, liveExists, rule, verdict, evidence, hits };
  records.push(rec);

  P('='.repeat(100));
  P(`FILE      : ${r}`);
  P(`SIZE      : ${rec.bytes} bytes (${(rec.bytes / 1024).toFixed(1)} KB), ${rec.lines} lines  [node-counted]`);
  P(`LIVE SIB  : ${liveName || '(none derivable)'} -> ${liveExists ? 'EXISTS' : 'MISSING'}`
    + (liveExists ? ` (${fs.statSync(livePath).size} bytes)` : ''));
  P(`RULE      : ${rule}`);
  P(`VERDICT   : ${verdict}`);
  P(`EVIDENCE  : ${evidence}`);
  P('ARCHIVE MATCH DETAIL:');
  for (const h of hits) {
    P(`   - ${h.arch.rel}`);
    P(`       fullContained=${h.an.fullContained} bodyContained=${h.an.bodyContained}`
      + ` lines=${h.an.contentLines} matched=${h.an.foundLines} (${(h.an.coverage * 100).toFixed(1)}%)`);
    P(`       longestContiguousRun=${h.an.run.len}/${h.an.lines} lines`
      + (h.an.run.tgtLineFrom >= 0 ? ` (src ${h.an.run.srcFrom}-${h.an.run.srcTo} == archive ${h.an.run.tgtLineFrom}-${h.an.run.tgtLineTo})` : ''));
    if (h.an.firstMissing.length) P(`       firstSourceLinesMissingInArchive=${h.an.firstMissing.join(',')}`);
  }
}

P('');
P('#'.repeat(100));
P('# SUMMARY TABLE');
P('#'.repeat(100));
P(['VERDICT', 'RULE', 'BYTES', 'KB', 'PATH'].join('\t'));
for (const rec of records) P([rec.verdict, rec.rule, rec.bytes, (rec.bytes / 1024).toFixed(1), rec.r].join('\t'));

const del = records.filter((r) => r.verdict === 'DELETE');
const keep = records.filter((r) => r.verdict.startsWith('KEEP'));
const outScope = records.filter((r) => r.verdict === 'KEEP (out of scope)');
const pend = records.filter((r) => r.verdict.startsWith('PENDING'));
const delBytes = del.reduce((a, r) => a + r.bytes, 0);
P('');
P(`DELETE  : n=${del.length} bytes=${delBytes} KB=${(delBytes / 1024).toFixed(1)}`);
P(`KEEP    : n=${keep.length} bytes=${keep.reduce((a, r) => a + r.bytes, 0)}`);
P(`  of which out-of-scope plugins/: n=${outScope.length}`);
P(`PENDING : n=${pend.length}`);
P('');
P('DELETE LIST (planned):');
for (const r of del) P('   D ' + r.r + '  (' + r.bytes + ' bytes)');
P('KEEP LIST (planned):');
for (const r of keep) P('   K ' + r.r + '  (' + r.bytes + ' bytes)  <- ' + r.rule);

// ---- section 8 dump for the MAINTENANCE decision (rule 3) ----
P('');
P('#'.repeat(100));
P('# RULE 3 EVIDENCE DUMP: MAINTENANCE §8 change records');
P('#'.repeat(100));
function dumpSection8(file) {
  const t = norm(fs.readFileSync(file, 'utf8'));
  const lines = t.split('\n');
  const start = lines.findIndex((l) => /^#{1,6}\s*§?8|^#{1,6}\s*8[.、)]\s|^#{1,6}\s*八/.test(l));
  P(`--- ${rel(file)} : ${lines.length} lines, section-8 heading at line ${start + 1}`);
  if (start < 0) { P('  (no §8 heading matched)'); return { lines, start }; }
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^#{1,6}\s/.test(lines[i])) { end = i; break; }
  }
  P(`  section 8 spans lines ${start + 1}-${end}`);
  for (let i = start; i < Math.min(end, start + 200); i++) P(`  ${i + 1}: ${lines[i]}`);
  return { lines, start, end };
}
dumpSection8(path.join(ROOT, 'experience/MAINTENANCE.md'));
P('');
dumpSection8(path.join(ROOT, 'experience/MAINTENANCE.md.bak-gen25'));

// what is unique to the .bak (lines present there but absent from the live file)?
{
  const live = new Set(norm(fs.readFileSync(path.join(ROOT, 'experience/MAINTENANCE.md'), 'utf8')).split('\n'));
  const bakL = norm(fs.readFileSync(path.join(ROOT, 'experience/MAINTENANCE.md.bak-gen25'), 'utf8')).split('\n');
  const uniq = [];
  bakL.forEach((l, i) => { if (l.trim() !== '' && !live.has(l)) uniq.push((i + 1) + ': ' + l); });
  P('');
  P(`--- lines NON-BLANK present in MAINTENANCE.md.bak-gen25 but ABSENT from MAINTENANCE.md: ${uniq.length}`);
  for (const u of uniq.slice(0, 120)) P('  ' + u);
}

fs.writeFileSync(path.join(ROOT, '_dedupe-plan.txt'), out.join('\n'), 'utf8');
console.log('wrote _dedupe-plan.txt');
console.log('DELETE n=' + del.length + ' bytes=' + delBytes + ' KB=' + (delBytes / 1024).toFixed(1));
console.log('KEEP n=' + keep.length + '  PENDING n=' + pend.length);
console.log(del.map((r) => 'D ' + r.r).join('\n'));
console.log(keep.map((r) => 'K ' + r.r + ' | ' + r.rule).join('\n'));

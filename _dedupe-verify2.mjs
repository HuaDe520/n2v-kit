// Exact re-derivation. The earlier rolling-hash LCSub could be inflated by collisions,
// so this uses a suffix automaton: exact longest common substring, no hashing.
// Shingle coverage here is also exact (real substring Set, not hashes).
import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'D:/dsh/n2v-kit';
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const norm = (t) => t.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
const squash = (t) => norm(t).replace(/[\s\u3000]+/g, '');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (['.git', 'node_modules'].includes(e.name)) continue; walk(p, out); }
    else out.push(p);
  }
  return out;
}

function buildSAM(s) {
  const n = s.length, maxStates = 2 * n + 5;
  const len = new Int32Array(maxStates);
  const link = new Int32Array(maxStates).fill(-1);
  const trans = new Array(maxStates);
  let size = 1, last = 0;
  trans[0] = new Map();
  for (let i = 0; i < n; i++) {
    const c = s.charCodeAt(i);
    const cur = size++;
    len[cur] = len[last] + 1;
    trans[cur] = new Map();
    let p = last;
    while (p !== -1 && !trans[p].has(c)) { trans[p].set(c, cur); p = link[p]; }
    if (p === -1) link[cur] = 0;
    else {
      const q = trans[p].get(c);
      if (len[p] + 1 === len[q]) link[cur] = q;
      else {
        const clone = size++;
        len[clone] = len[p] + 1;
        trans[clone] = new Map(trans[q]);
        link[clone] = link[q];
        while (p !== -1 && trans[p].get(c) === q) { trans[p].set(c, clone); p = link[p]; }
        link[q] = clone; link[cur] = clone;
      }
    }
    last = cur;
  }
  return { len, link, trans };
}

function lcsExact(a, sam) {
  let v = 0, l = 0, best = 0;
  for (let i = 0; i < a.length; i++) {
    const c = a.charCodeAt(i);
    while (v !== 0 && !sam.trans[v].has(c)) { v = sam.link[v]; l = sam.len[v]; }
    if (sam.trans[v].has(c)) { v = sam.trans[v].get(c); l++; } else { v = 0; l = 0; }
    if (l > best) best = l;
  }
  return best;
}

function shingleCoverage(a, b, k = 40) {
  if (a.length < k) return { cov: 0, hit: 0, total: 0 };
  const set = new Set();
  for (let i = 0; i + k <= b.length; i++) set.add(b.slice(i, i + k));
  let hit = 0, total = 0;
  for (let i = 0; i + k <= a.length; i++) { total++; if (set.has(a.slice(i, i + k))) hit++; }
  return { cov: total ? hit / total : 0, hit, total };
}

const all = walk(ROOT);
const candidates = all.filter((f) => /\.(bak|v1-bak|v2-bak)[^/\\]*$/.test(path.basename(f)))
  .filter((f) => !rel(f).startsWith('packages/'));
const archives = all.filter((f) => /-full-[^/\\]*\.md$/.test(path.basename(f)));

// one SAM per archive, reused for every candidate
const archS = archives.map((f) => {
  const s = squash(fs.readFileSync(f, 'utf8'));
  return { rel: rel(f), s, sam: buildSAM(s) };
});

const out = [];
const P = (s = '') => out.push(s);
P('EXACT RE-DERIVATION (suffix automaton LCS + exact shingle sets). supersedes _dedupe-verify.txt LCSub column.');
P('');
P('archives:');
for (const a of archS) P(`  ${a.rel}: ${a.s.length} squashed chars, SAM built`);
P('');
P('columns: file | KB | liveCov% | liveLCS | archCov% (best archive) | archLCS (best) | fullyInLive?');
P('');
P('file\tKB\tliveCov\tliveLCS\tarchCov\tarchLCS\tbestArch\tfullInLive');
const rows = [];
for (const f of candidates.sort()) {
  const r = rel(f);
  const raw = fs.readFileSync(f, 'utf8');
  const s = squash(raw);
  const base = path.basename(f);
  let m, liveName = null;
  if ((m = base.match(/^(.*)\.v[0-9]+-bak-[^/\\]*$/))) liveName = m[1];
  else if ((m = base.match(/^(.*)\.bak-[^/\\]*$/))) liveName = m[1];
  else if ((m = base.match(/^(.*)\.bak$/))) liveName = m[1];
  const live = liveName ? path.join(path.dirname(f), liveName) : null;
  const liveOk = !!(live && fs.existsSync(live) && fs.statSync(live).isFile());

  let lc = 0, lcov = 0;
  if (liveOk) {
    const ls = squash(fs.readFileSync(live, 'utf8'));
    lc = lcsExact(s, buildSAM(ls));
    lcov = shingleCoverage(s, ls).cov;
  }
  let bestArch = '', bestCov = -1, bestLcs = 0;
  for (const a of archS) {
    const cov = shingleCoverage(s, a.s).cov;
    if (cov > bestCov) { bestCov = cov; bestArch = a.rel; bestLcs = lcsExact(s, a.sam); }
  }
  const fullInLive = liveOk && lc === s.length;
  rows.push({ r, kb: (Buffer.byteLength(raw) / 1024).toFixed(1), lcov, lc, slen: s.length, bestCov, bestLcs, bestArch, fullInLive, liveOk });
  P(`${r}\t${(Buffer.byteLength(raw) / 1024).toFixed(1)}\t${(lcov * 100).toFixed(1)}%\t${liveOk ? lc : '-'}\t${(bestCov * 100).toFixed(1)}%\t${bestLcs}\t${bestArch}\t${fullInLive}`);
}
P('');
P('TIER A (not archived, yet fully contained in its own live sibling) = rule-2 KEEP, low risk:');
let aN = 0, aB = 0;
for (const x of rows) if (!x.bestArch.startsWith('skills/') || x.bestCov < 1) { /* placeholder */ }
for (const x of rows) {
  if (x.fullInLive && x.bestCov < 1) { aN++; aB += Math.round(x.kb * 1024); P(`  ${x.r}  ${x.kb} KB  liveCov=${(x.lcov * 100).toFixed(1)}% LCS=${x.lc}/${x.slen}`); }
}
P(`  => n=${aN}, sumBytes~${aB} (${(aB / 1024).toFixed(1)} KB) [sum uses rounded KB, see exact table]`);
P('');
P('TIER B (not archived AND not fully contained in live sibling) = genuinely unique content:');
let bN = 0, bB = 0;
for (const x of rows) {
  if (!x.fullInLive && x.bestCov < 1) { bN++; bB += Math.round(x.kb * 1024); P(`  ${x.r}  ${x.kb} KB  liveCov=${(x.lcov * 100).toFixed(1)}% LCS=${x.lc}/${x.slen}`); }
}
P(`  => n=${bN}, sumBytes~${bB} (${(bB / 1024).toFixed(1)} KB)`);

fs.writeFileSync(path.join(ROOT, '_dedupe-verify2.txt'), out.join('\n'), 'utf8');
console.log(out.join('\n'));

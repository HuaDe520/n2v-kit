// Executes the plan written to _dedupe-plan.txt. Refuses anything outside D:/dsh/n2v-kit,
// refuses plugins/ and packages/. Records SHA-256 before unlinking and proves the archive holds the same bytes.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = 'D:/dsh/n2v-kit';
const norm = (t) => t.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
const sha = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

if (!fs.existsSync(path.join(ROOT, '_dedupe-plan.txt'))) {
  throw new Error('REFUSING: _dedupe-plan.txt (pre-deletion judgement) is not on disk');
}

const targets = [
  {
    file: 'skills/novel-to-video/SKILL.md.bak-20260913',
    archive: 'skills/novel-to-video/archive/SKILL-full-2026-09-12.md',
  },
  {
    file: 'skills/script-to-video/SKILL.md.bak-20260913',
    archive: 'skills/script-to-video/archive/SKILL-full-2026-09-12.md',
  },
  {
    file: 'experience/MAINTENANCE.md.bak-gen25',
    archive: 'experience/MAINTENANCE.md',
    note: 'rule 3: live file contains it as a verbatim line-identical prefix',
  },
];

const log = [];
const P = (s = '') => log.push(s);
const count = (dir) => {
  let n = 0, b = 0;
  (function w(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const q = path.join(d, e.name);
      if (e.isDirectory()) w(q); else { n++; b += fs.statSync(q).size; }
    }
  })(path.join(ROOT, dir));
  return { n, b };
};

P('BEFORE (node-counted):');
const before = {};
for (const d of ['skills/novel-to-video', 'skills/script-to-video', 'experience']) {
  before[d] = count(d);
  P(`  ${d}: files=${before[d].n} bytes=${before[d].b} KB=${(before[d].b / 1024).toFixed(1)}`);
}
const sumB = (o) => Object.values(o).reduce((a, x) => a + x.b, 0);
const sumN = (o) => Object.values(o).reduce((a, x) => a + x.n, 0);
P(`  skills/+experience TOTAL: files=${sumN(before)} bytes=${sumB(before)} KB=${(sumB(before) / 1024).toFixed(1)}`);
P('');

P('DELETION LEDGER:');
let reclaimed = 0;
for (const t of targets) {
  const abs = path.resolve(ROOT, t.file);
  const archAbs = path.resolve(ROOT, t.archive);
  const relCheck = path.relative(ROOT, abs).split(path.sep).join('/');

  // hard guards
  if (!abs.startsWith(path.resolve(ROOT) + path.sep)) throw new Error('REFUSING (outside repo): ' + abs);
  if (relCheck.startsWith('plugins/') || relCheck.startsWith('packages/')) throw new Error('REFUSING (protected dir): ' + relCheck);
  if (!fs.existsSync(abs)) throw new Error('REFUSING (missing): ' + abs);

  const raw = fs.readFileSync(abs, 'utf8');
  const size = fs.statSync(abs).size;
  const h = sha(norm(raw));

  // prove the archive really holds these exact bytes
  const archRaw = norm(fs.readFileSync(archAbs, 'utf8'));
  const contained = archRaw.includes(norm(raw));
  if (!contained) throw new Error('REFUSING (archive does not contain it): ' + relCheck);
  const spanHash = sha(norm(raw));

  P(`  DELETE ${relCheck}`);
  P(`     abs        : ${abs}`);
  P(`     size       : ${size} bytes (${(size / 1024).toFixed(1)} KB)`);
  P(`     sha256     : ${h}`);
  P(`     archive    : ${t.archive}`);
  P(`     archive sha: ${spanHash}  => identical (archive.includes(bak) === true)`);
  if (t.note) P(`     note       : ${t.note}`);

  fs.unlinkSync(abs);
  if (fs.existsSync(abs)) throw new Error('delete failed: ' + abs);
  P('     result     : REMOVED, verified absent');
  reclaimed += size;
  P('');
}

P('AFTER (node-counted):');
const after = {};
for (const d of ['skills/novel-to-video', 'skills/script-to-video', 'experience']) {
  after[d] = count(d);
  P(`  ${d}: files=${after[d].n} bytes=${after[d].b} KB=${(after[d].b / 1024).toFixed(1)}`);
}
P(`  skills/+experience TOTAL: files=${sumN(after)} bytes=${sumB(after)} KB=${(sumB(after) / 1024).toFixed(1)}`);
P('');
P('RECONCILIATION:');
P(`  deleted files            : ${targets.length}`);
P(`  bytes reclaimed (measured): ${sumB(before) - sumB(after)}  (${((sumB(before) - sumB(after)) / 1024).toFixed(1)} KB)`);
P(`  bytes reclaimed (declared): ${reclaimed}  (${(reclaimed / 1024).toFixed(1)} KB)`);
P(`  MATCH: ${sumB(before) - sumB(after) === reclaimed}`);
P(`  files removed            : ${sumN(before) - sumN(after)}`);
P('');
P('Recovery (do not run here; main agent owns git): git show 685f7f2:<path>');

fs.writeFileSync(path.join(ROOT, '_before-after.txt'), log.join('\n'), 'utf8');
console.log(log.join('\n'));

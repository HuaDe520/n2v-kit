// Refresh the backup census repo-wide (escaping-safe) to validate DEDUPE.md's counts.
import fs from 'node:fs';
import path from 'node:path';
const R = 'D:/dsh/n2v-kit';
const rel = (p) => path.relative(R, p).split(path.sep).join('/');
function walk(d, o) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (['.git', 'node_modules'].includes(e.name)) continue; walk(p, o); }
    else o.push(p);
  }
  return o;
}
const isBak = (name) => name.includes('.bak') || name.includes('.v1-bak') || name.includes('.v2-bak');
const all = walk(R, []);
const baks = all.filter((f) => isBak(path.basename(f)));
console.log('repo files total: ' + all.length);
console.log('backup-like files: ' + baks.length);
const byTop = {};
for (const f of baks) {
  const t = rel(f).split('/')[0];
  byTop[t] = byTop[t] || { n: 0, b: 0 };
  byTop[t].n++;
  byTop[t].b += fs.statSync(f).size;
}
for (const k of Object.keys(byTop).sort()) {
  console.log(`  ${k}: n=${byTop[k].n} bytes=${byTop[k].b} KB=${(byTop[k].b / 1024).toFixed(1)}`);
}
console.log('--- remaining backups under skills/ or experience/ (should be 0):');
for (const f of baks) {
  const r = rel(f);
  if (r.startsWith('skills/') || r.startsWith('experience/')) console.log('  ' + r);
}
console.log('--- plugin-tree backups (out of scope, untouched):');
for (const f of baks) {
  const r = rel(f);
  if (r.startsWith('plugins/') || r.startsWith('packages/')) console.log('  ' + r + '  ' + fs.statSync(f).size);
}

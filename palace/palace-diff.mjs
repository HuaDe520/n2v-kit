#!/usr/bin/env node
/**
 * palace-diff.mjs —— P2 等价性验证：新播放器 --compat 与旧 _exp-for.mjs 逐字节比对
 *
 * 用法：node palace-diff.mjs
 * 退出码：0 全部等价；1 有差异（差异写入 DIFF-REPORT.md）。
 */
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const PROJECT = 'D:/dsh/n2v-projects/聊斋志异';
const OLD = `${PROJECT}/_exp-for.mjs`;
const NEW = 'D:/dsh/n2v-kit/palace/_exp-for2.mjs';
const SCENE = 'D:/dsh/output/experience/by-scene';

const stems = fs.readdirSync(SCENE).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, '')).sort();
const rows = [];
let fail = 0;

for (const stem of stems) {
  const o = spawnSync('node', [OLD, stem], { cwd: PROJECT, encoding: 'utf8' });
  const n = spawnSync('node', [NEW, '--compat', stem], { cwd: 'D:/dsh/n2v-kit/palace', encoding: 'utf8' });
  const same = o.status === 0 && n.status === 0 && o.stdout === n.stdout;
  if (!same) fail++;
  rows.push({ stem, same, oldStatus: o.status, newStatus: n.status, oldLen: o.stdout.length, newLen: n.stdout.length, oldErr: (o.stderr || '').slice(0, 120), newErr: (n.stderr || '').slice(0, 120) });
  console.log(`${same ? '✅' : '❌'} ${stem.padEnd(26)} old ${o.stdout.length}B/new ${n.stdout.length}B`);
}

const rep = ['# P2 等价性报告（旧 _exp-for.mjs vs 新 --compat）', '', `生成时间：${new Date().toISOString()}`, '', `- 房数：${stems.length}`, `- 等价：${stems.length - fail}`, `- 不等价：${fail}`, '', '| 房 | 等价 | old 退出 | new 退出 | old 字节 | new 字节 |', '|---|---|---|---|---|---|'];
for (const r of rows) rep.push(`| ${r.stem} | ${r.same ? '✅' : '❌'} | ${r.oldStatus} | ${r.newStatus} | ${r.oldLen} | ${r.newLen} |`);
if (fail) {
  rep.push('', '## 差异明细', '');
  for (const r of rows.filter((x) => !x.same)) rep.push(`- ${r.stem}: oldErr=${r.oldErr} newErr=${r.newErr}`);
}
fs.writeFileSync('D:/dsh/n2v-kit/palace/DIFF-REPORT.md', rep.join('\n'));
console.log(`\n=== ${stems.length - fail}/${stems.length} 等价 ===`);
process.exit(fail ? 1 : 0);

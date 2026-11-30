#!/usr/bin/env node
/**
 * palace-diff.mjs —— P2 等价性验证：新播放器 --compat 与旧 _exp-for.mjs 逐字节比对
 *
 * 用法：node palace-diff.mjs
 * 退出码：0 全部等价；1 有差异（差异写入 DIFF-REPORT.md）。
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
import { spawnSync } from 'node:child_process';

const PROJECT = n2vRoot('projects') + '/聊斋志异';
const OLD = `${PROJECT}/_exp-for.mjs`;
const NEW = n2vRoot('kit') + '/palace/_exp-for2.mjs';
const SCENE = n2vRoot('output') + '/experience/by-scene';

const stems = fs.readdirSync(SCENE).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, '')).sort();
const rows = [];
let fail = 0;

for (const stem of stems) {
  const o = spawnSync('node', [OLD, stem], { cwd: PROJECT, encoding: 'utf8' });
  const n = spawnSync('node', [NEW, '--compat', stem], { cwd: n2vRoot('kit') + '/palace', encoding: 'utf8' });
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
fs.writeFileSync(n2vRoot('kit') + '/palace/DIFF-REPORT.md', rep.join('\n'));
console.log(`\n=== ${stems.length - fail}/${stems.length} 等价 ===`);
process.exit(fail ? 1 : 0);

#!/usr/bin/env node
/**
 * _skill-archive.mjs —— 技能大改造前的**逐字归档**（2026-09-13 gen16 建）
 *
 * ## 为什么必须先做这一步
 * 两个 `SKILL.md` 是**操作手册**，且**不在 git 里**（技能目录在部署侧）。
 * 接下来要做的「按动作拆 6 册」会**重写 SKILL.md**（主文件只留核心）。
 * 一旦拆坏或漏搬内容，**没有备份就等于永久丢失** ——
 * 这正是本项目经验仓库当初那条：**「先归档 → 回读校验 → 才允许改写」**（`_exp-snapshot.mjs` 同款纪律）。
 *
 * ## 做法（与 `_exp-snapshot.mjs` 一致）
 * 把当前 SKILL.md **逐字**追加进同目录 `archive/SKILL-full-<日期>.md`，带分隔头与行数/字节数；
 * 写完**回读校验**（标题在、正文首段在、行数对得上）。幂等：同一份已归档则跳过（`--force` 可强制再存一份）。
 *
 * 用法：node _skill-archive.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const SKILLS = [
  'C:/Users/Administrator/.agents/skills/novel-to-video',
  'C:/Users/Administrator/.agents/skills/script-to-video',
];

const FORCE = process.argv.includes('--force');
const stamp = new Date().toISOString().slice(0, 10);
let bad = 0;

for (const dir of SKILLS) {
  const src = path.join(dir, 'SKILL.md');
  const name = path.basename(dir);
  if (!fs.existsSync(src)) { console.log(`  ❌ ${name}: 找不到 SKILL.md`); bad++; continue; }

  const raw = fs.readFileSync(src, 'utf8');
  const text = raw.replace(/^\uFEFF/, '');
  const lines = text.split('\n').length;
  const bytes = Buffer.byteLength(text, 'utf8');

  const adir = path.join(dir, 'archive');
  fs.mkdirSync(adir, { recursive: true });
  const dst = path.join(adir, `SKILL-full-${stamp}.md`);
  const MARK = `## 【归档】SKILL.md 原文快照 ${stamp}（${lines} 行 / ${(bytes / 1024).toFixed(1)}KB）`;

  const prev = fs.existsSync(dst) ? fs.readFileSync(dst, 'utf8') : '';
  if (prev.includes(MARK.split('（')[0]) && !FORCE) {
    console.log(`  ⏭  ${name}: 今日已归档（${path.basename(dst)}），跳过（--force 可再存一份）`);
    continue;
  }

  const header = `\n\n---\n\n${MARK}\n\n`
    + `> 由 \`_skill-archive.mjs\` 在「按动作拆册」改造前**逐字追加**：主文件只留核心，全文留在这里可回溯。\n`
    + `> ⚠️ 技能目录不在 git 里，**本归档不要删**（删 = 永久丢失手册原文）。\n\n`;
  fs.appendFileSync(dst, header + text.replace(/\n+$/, '') + '\n', 'utf8');

  // 回读校验（三道：标题在、首段在、行数能对上）
  const after = fs.readFileSync(dst, 'utf8');
  const okMark = after.includes(MARK);
  const firstPara = text.trim().slice(0, 60);
  const okBody = after.includes(firstPara);
  const okLines = after.split('\n').length >= lines;
  console.log(`  ${okMark && okBody && okLines ? '✅' : '❌'} ${name}: 归档 → ${path.relative(dir, dst)}`);
  console.log(`       源 ${lines} 行 / ${(bytes / 1024).toFixed(1)}KB ｜ 归档后 ${(Buffer.byteLength(after, 'utf8') / 1024).toFixed(1)}KB ｜ 回读：标题${okMark ? '✅' : '❌'} 正文${okBody ? '✅' : '❌'} 行数${okLines ? '✅' : '❌'}`);
  if (!(okMark && okBody && okLines)) bad++;
}

console.log(bad ? `\n❌ ${bad} 项失败 —— 不要继续改造，先修归档` : '\n✅ 归档完成，现在才允许改写 SKILL.md');
process.exit(bad ? 1 : 0);

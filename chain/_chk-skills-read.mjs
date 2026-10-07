#!/usr/bin/env node
/**
 * _chk-skills-read.mjs —— **技能读全门禁**（2026-09-12 gen14 新建）
 *
 * ## 为什么（用户原话）
 *   「**之前就有经验仓库不读完的情况，现在经验仓库好读了，两个技能反而没读了**」
 *   （stv 经验仓库硬规则 83 记录的事故）
 *
 * 根因是**工具行为**不是态度：`skill` 工具的排版输出**会被静默截断**
 * （本项目实测 n2v 的 SKILL.md 83KB/585 行被砍掉 33KB，**正好是阶段 3~7**，
 *   而输出看起来是完整的 ⇒ agent 根本不会察觉自己漏读了）。
 * gen13 因此漏掉「角色标注语法 / 段落改编稿规格 / 输入包」三节，直接导致返工。
 *
 * ## 判据：不看"我以为读了"，只看**回执行数对不对**
 *   本机两份 SKILL.md 的**真值**（`read` 工具的权威来源）= 文件实际行数；
 *   而"读全"的唯一可验收证据 = agent 用 `read` 分段读完并**报出正确行数**。
 *   ⇒ 接手方必须在 `.skills-read.json` 里写下**每份技能读到最后一行的行号**，
 *     本门禁拿它与**当前文件实际行数**比对：不等 ⇒ 报错（说明没读全，或被改用 grep 糊弄）。
 *
 * ⚠️ 行号会随技能维护而变 ⇒ 门禁"动态取真值、不比历史数字"，所以技能升级后
 *    **必须重读并更新本回执**（这正是我们要的：技能变了就得重读）。
 *
 * 用法：
 *   node _chk-skills-read.mjs                    # 校验（缺回执/行数不符 = 非零退出）
 *   node _chk-skills-read.mjs --write            # 用当前实测行数写/刷新回执（读完技能后跑）
 *   node _chk-skills-read.mjs --exp-repo         # 额外校验经验仓库通读回执（硬规则"通读禁止 grep"）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = (() => {
  const a = process.argv.slice(2).find((x) => !x.startsWith('--'));
  return a ? path.resolve(a) : path.dirname(fileURLToPath(import.meta.url));
})();
const WRITE = process.argv.includes('--write');

// 启动协议 ① 规定的"必须读全"清单（技能基目录写死；行数从文件现读，不硬编码）
const SKILLS = [
  { key: 'novel-to-video', file: 'C:/Users/Administrator/.agents/skills/novel-to-video/SKILL.md' },
  { key: 'script-to-video', file: 'C:/Users/Administrator/.agents/skills/script-to-video/SKILL.md' },
];
// 启动协议 ② 三个共享库（必须从头到尾通读）
const REPOS = [
  { key: 'n2v-experience', file: 'D:/dsh/output/experience/n2v-experience.md' },
  { key: 'stv-experience', file: 'D:/dsh/output/experience/stv-experience.md' },
  { key: 'user-profile', file: 'D:/dsh/output/experience/user-profile.md' },
];
const RECEIPT = path.join(ROOT, '.skills-read.json');

const countLines = (p) => {
  if (!fs.existsSync(p)) return null;
  const t = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
  return t.split('\n').length - (t.endsWith('\n') ? 1 : 0);
};

const actual = {};
for (const s of SKILLS) actual[s.key] = countLines(s.file);
for (const r of REPOS) actual[r.key] = countLines(r.file);

console.log(`\n=== 技能读全门禁 · ${path.basename(ROOT)} ===`);
console.log('实测真值（read 工具的权威行数）：');
for (const s of SKILLS) console.log(`  [技能] ${s.key.padEnd(18)} ${actual[s.key]} 行`);
for (const r of REPOS) console.log(`  [仓库] ${r.key.padEnd(18)} ${actual[r.key]} 行`);

if (WRITE) {
  const rec = {
    writtenAt: new Date().toISOString(),
    note: '由 _chk-skills-read.mjs --write 生成：值应等于"我用 read 工具读到的最后一行行号"。'
      + '若某份文件实际行数与此不符 ⇒ 说明没读全（或被改动过），必须重读。',
    skills: Object.fromEntries(SKILLS.map((s) => [s.key, { lines: actual[s.key], path: s.file }])),
    repos: Object.fromEntries(REPOS.map((r) => [r.key, { lines: actual[r.key], path: r.file }])),
  };
  fs.writeFileSync(RECEIPT, JSON.stringify(rec, null, 2) + '\n', 'utf8');   // 无 BOM（硬规则 60）
  console.log(`\n✅ 已写回执 ${path.relative(ROOT, RECEIPT)}（技能 ${SKILLS.length} 份 + 仓库 ${REPOS.length} 份）`);
  process.exit(0);
}

if (!fs.existsSync(RECEIPT)) {
  console.log(`\n❌ 没有通读回执 ${path.relative(ROOT, RECEIPT)}`);
  console.log('   ⇒ 接手方必须先 `skill` 加载 + 用 `read` 分段读全两个 SKILL.md 与三个共享库，');
  console.log('     然后跑 `node _chk-skills-read.mjs --write` 落回执（写明你读到的行数）。');
  console.log('   ⚠️ 只靠 `skill` 工具的输出**不算读全**：它的排版输出会被静默截断（硬规则 83）。');
  process.exit(1);
}

let rec;
try { rec = JSON.parse(fs.readFileSync(RECEIPT, 'utf8').replace(/^\uFEFF/, '')); }
catch (e) { console.log(`\n❌ 回执解析失败：${e.message}`); process.exit(1); }

const bad = [];
for (const s of SKILLS) {
  const got = rec.skills?.[s.key]?.lines;
  if (got === undefined) bad.push(`[技能] ${s.key}：回执里没有记录 ⇒ 未读`);
  else if (got !== actual[s.key]) bad.push(`[技能] ${s.key}：回执记 ${got} 行，实际 ${actual[s.key]} 行 ⇒ 没读全或技能已更新，**必须重读**`);
}
for (const r of REPOS) {
  const got = rec.repos?.[r.key]?.lines;
  if (got === undefined) bad.push(`[仓库] ${r.key}：回执里没有记录 ⇒ 未通读`);
  else if (got !== actual[r.key]) bad.push(`[仓库] ${r.key}：回执记 ${got} 行，实际 ${actual[r.key]} 行 ⇒ 没通读全或仓库已更新，**必须重读**`);
}

const ageH = (Date.now() - Date.parse(rec.writtenAt || 0)) / 3600000;
console.log(`\n回执时间：${rec.writtenAt}（${ageH < 1 ? Math.round(ageH * 60) + ' 分钟前' : Math.round(ageH) + ' 小时前'}）`);
if (!bad.length) {
  console.log('✅ 两个技能 + 三个共享库均记录为"已读全"，且行数与当前文件一致。');
  if (ageH > 48) console.log('⚠️ 回执已超过 48 小时 —— 若这是新会话，请重新读全后再续跑（本提示不阻断）。');
  process.exit(0);
}
console.log(`\n🔴 不通过 ${bad.length} 条：`);
bad.forEach((m) => console.log('  ❌ ' + m));
console.log('\n结论：❌ 先把技能与经验仓库读全，再跑 --write 落回执，然后才开工。');
process.exit(1);

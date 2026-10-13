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
import crypto from 'node:crypto';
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
// 启动协议 ② **四个**共享库（必须从头到尾通读）—— 2026-10 gen33 订正：
//   本行与下面两处提示原写「三个」，而 REPOS 实际是 4 份（gen32 把 AGENT-CONVENTIONS 加进来时漏改文案）。
// 🔴 2026-10 gen32 新增第 4 份：**跨技能通用约定**（两技能横切约定的单一事实源）。
//   为什么它必须被通读：gen32 把「省 token 硬锚点 / 三级读法 / 不靠记性」三块
//   从两个 SKILL.md **搬进**了它 ⇒ 核心里的那些指针/承诺**只有在它被读到时才成立**。
//   不把它列进来，「核心里写着必读」就只是一句空话（审计 P0-1 的同族病：接口只有单侧定义）。
const REPOS = [
  { key: 'agent-conventions', file: 'C:/Users/Administrator/.agents/skills/_common/AGENT-CONVENTIONS.md' },
  { key: 'n2v-experience', file: 'D:/dsh/output/experience/n2v-experience.md' },
  { key: 'stv-experience', file: 'D:/dsh/output/experience/stv-experience.md' },
  { key: 'user-profile', file: 'D:/dsh/output/experience/user-profile.md' },
];
const RECEIPT = path.join(ROOT, '.skills-read.json');

/** 分册归属的技能根（`--write` 升级分册回执时也要用 ⇒ 提到前面定义） */
const CH_ROOT = {
  n2v: 'C:/Users/Administrator/.agents/skills/novel-to-video',
  'novel-to-video': 'C:/Users/Administrator/.agents/skills/novel-to-video',
  stv: 'C:/Users/Administrator/.agents/skills/script-to-video',
  'script-to-video': 'C:/Users/Administrator/.agents/skills/script-to-video',
};

const countLines = (p) => {
  if (!fs.existsSync(p)) return null;
  const t = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
  return t.split('\n').length - (t.endsWith('\n') ? 1 : 0);
};

/**
 * 🔴 2026-10 gen33（P0-3）：回执的判据从**只有行数**升级为**内容指纹（sha256）+ 行数**。
 *
 * ## 为什么必须加（审计实测的两类错，行数判据两类都接不住）
 *   · **假绿**：等长内容替换（把一段换掉、行数不变）⇒ 行数一致 ⇒ 门禁判"已读全"，而内容已变；
 *   · **假红**：修一个错别字 / 加一个标点 ⇒ 行数变了 ⇒ 门禁报"技能已更新，必须重读"
 *     （**红灯教人忽略红灯**，本仓经验 91 —— 这条假红正是回执被当成噪音绕过的原因）。
 *   · 同仓的 `_chk-gate-rules.mjs` 早就在用 sha256 校验门控规则数据 ⇒ 本文件属"同一件事两套判据"。
 *
 * ## 判据取"逐字节 sha256"（先剥 BOM、统一换行，见下）
 *   `read` 工具读到的就是文件内容本身 ⇒ **内容指纹相同 ⇔ 你手上那份与磁盘那份逐字节一致**，
 *   这比行数强得多，且与"技能升级就必须重读"的意图完全一致（内容一变指纹就变）。
 *
 * ## ⚠️ 诚实划界：它仍**不能证明**你真的读了
 *   本门禁是**自报**式（`--write` 由 agent 自己跑）⇒ 一个从没读过的会话仍可跑 `--write` 拿到全绿。
 *   指纹能保证的是：**回执不可能与磁盘内容不一致**，且**内容一改就自动作废**。
 *   真正的强制在别处（cost-gate 的 branch 门按路径拦），见 `AUDIT-ENFORCEMENT-2026-10.md` 发现 1。
 *   本机没有 session-start hook（4 个插件只挂 `tools/pre-execute`）⇒ 做不到"没读就拦不住开工"。
 */
const fingerprint = (p) => {
  if (!fs.existsSync(p)) return { sha: null, lines: null };
  const raw = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
  const norm = raw.replace(/\r\n/g, '\n');   // 换行归一：CRLF/LF 不算内容差异（假红过 1 次）
  return {
    sha: crypto.createHash('sha256').update(norm, 'utf8').digest('hex'),
    lines: norm.split('\n').length - (norm.endsWith('\n') ? 1 : 0),
  };
};

const actual = {};
for (const s of SKILLS) actual[s.key] = fingerprint(s.file);
for (const r of REPOS) actual[r.key] = fingerprint(r.file);

console.log(`\n=== 技能读全门禁 · ${path.basename(ROOT)} ===`);
console.log('实测真值（内容指纹 sha256 前 12 位 / 行数）：');
for (const s of SKILLS) console.log(`  [技能] ${s.key.padEnd(18)} ${String(actual[s.key].sha).slice(0, 12)}  ${actual[s.key].lines} 行`);
for (const r of REPOS) console.log(`  [仓库] ${r.key.padEnd(18)} ${String(actual[r.key].sha).slice(0, 12)}  ${actual[r.key].lines} 行`);

if (WRITE) {
  const rec = {
    writtenAt: new Date().toISOString(),
    // 🔴 2026-10 gen33（P0-3）：判据从"行数"升级为"内容指纹 sha256 + 行数"。
    //   `sha` 是你读到的**那份内容**的指纹 ⇒ 内容被改（哪怕行数不变）⇒ 旧回执立刻作废。
    //   ⚠️ 本门禁是自报式：`--write` 由你跑 ⇒ 它证明的是"回执与磁盘一致"，不是"你真读了"。
    note: '由 _chk-skills-read.mjs --write 生成。sha = 该文件内容（剥 BOM、换行归一）的 sha256；'
      + 'lines 仅作人读参考。判据是 sha：内容一变（哪怕行数不变）⇒ 旧回执即失效、必须重读。'
      + '⚠️ 本门禁为自报式，不能证明"你真读了"，只能保证"回执不可能与磁盘不一致"。',
    skills: Object.fromEntries(SKILLS.map((s) => [s.key, { sha: actual[s.key].sha, lines: actual[s.key].lines, path: s.file }])),
    repos: Object.fromEntries(REPOS.map((r) => [r.key, { sha: actual[r.key].sha, lines: actual[r.key].lines, path: r.file }])),
    // 🔴 2026-10 gen32：**保留已有的分册回执**。
    //   `--write` 只知道"核心与共享库读全了"，**不知道你读过哪几册** ⇒
    //   若直接重建对象，会把 `chapters` **静默抹掉** ＝ "登记过的分册回执被工具吃掉"。
    //   🔴 2026-10 gen33：**分册回执同样升级为指纹**（旧的行数形态会在校验时报"请重登"）。
    ...(() => {
      try {
        const old = JSON.parse(fs.readFileSync(RECEIPT, 'utf8').replace(/^\uFEFF/, ''));
        if (!old || !old.chapters) return {};
        const up = {};
        for (const [skill, map] of Object.entries(old.chapters)) {
          up[skill] = {};
          const root = CH_ROOT[skill] || CH_ROOT[skill === 'n2v' ? 'novel-to-video' : 'script-to-video'];
          for (const key of Object.keys(map || {})) {
            const dir = root ? path.join(root, 'stages') : null;
            const hit = dir && fs.existsSync(dir)
              ? fs.readdirSync(dir).filter((f) => f.endsWith('.md') && f.replace(/^\d+-/, '').replace(/\.md$/, '') === key)
              : [];
            up[skill][key] = hit.length ? fingerprint(path.join(dir, hit[0])) : map[key];
          }
        }
        return { chapters: up };
      } catch { return {} }
    })(),
  };
  fs.writeFileSync(RECEIPT, JSON.stringify(rec, null, 2) + '\n', 'utf8');   // 无 BOM（硬规则 60）
  console.log(`\n✅ 已写回执 ${path.relative(ROOT, RECEIPT)}（技能 ${SKILLS.length} 份 + 仓库 ${REPOS.length} 份，均记内容指纹）`);
  process.exit(0);
}

if (!fs.existsSync(RECEIPT)) {
  console.log(`\n❌ 没有通读回执 ${path.relative(ROOT, RECEIPT)}`);
  console.log('   ⇒ 接手方必须先 `skill` 加载 + 用 `read` 分段读全两个 SKILL.md 与四个共享库，');
  console.log('     然后跑 `node _chk-skills-read.mjs --write` 落回执（写明你读到的行数）。');
  console.log('   ⚠️ 只靠 `skill` 工具的输出**不算读全**：它的排版输出会被静默截断（硬规则 83）。');
  process.exit(1);
}

let rec;
try { rec = JSON.parse(fs.readFileSync(RECEIPT, 'utf8').replace(/^\uFEFF/, '')); }
catch (e) { console.log(`\n❌ 回执解析失败：${e.message}`); process.exit(1); }

const bad = [];
const checkOne = (label, key, got) => {
  const fp = actual[key];
  if (got === undefined) { bad.push(`${label} ${key}：回执里没有记录 ⇒ 未读`); return }
  if (typeof got === 'number') {
    bad.push(`${label} ${key}：回执是**旧的行数形态**（${got} 行）⇒ 按新版重跑 \`--write\` 登记内容指纹`);
    return;
  }
  if (!got.sha) { bad.push(`${label} ${key}：回执没有内容指纹 ⇒ 旧版回执，必须重读后重跑 \`--write\``); return }
  if (got.sha !== fp.sha) {
    bad.push(`${label} ${key}：**内容已变**（回执 ${String(got.sha).slice(0, 12)} / 实际 ${String(fp.sha).slice(0, 12)}，`
      + `行数 ${got.lines}→${fp.lines}）⇒ 必须重读`);
  }
};
for (const s of SKILLS) checkOne('[技能]', s.key, rec.skills?.[s.key]);
for (const r of REPOS) checkOne('[仓库]', r.key, rec.repos?.[r.key]);

// 🔴 2026-10 gen32 追加：**分册回执**（可选登记；但写了就必须对）。
//   为什么：SKILL.md 的承诺原文是「记『核心已读 + **用到的分册已读**』」，
//   而本门禁此前**只校验 2 份 SKILL.md + 共享库**，分册**不受任何约束** —— 承诺与实现不符（审计 P2-2）。
//   补齐原则是"不过度要求"：分册按动作取用 ⇒ **不强制登记**；
//   但只要你在回执里写了 `chapters`，就拿它的行数与文件实际行数比对 ——
//   **技能升级后旧回执会立刻报红**（这正是我们要的：技能变了就得重读）。
//   结构：{ "chapters": { "n2v": { "assets": 214 }, "stv": { "frames": 120 } } }
const chapters = rec.chapters || {};
let chChecked = 0;
for (const [skill, map] of Object.entries(chapters)) {
  const root = CH_ROOT[skill];
  if (!root) { bad.push(`[分册] 未知技能键「${skill}」（只认 n2v / stv）`); continue }
  const dir = path.join(root, 'stages');
  for (const [key, val] of Object.entries(map || {})) {
    const hit = fs.existsSync(dir)
      ? fs.readdirSync(dir).filter((f) => f.endsWith('.md') && f.replace(/^\d+-/, '').replace(/\.md$/, '') === key)
      : [];
    if (!hit.length) { bad.push(`[分册] ${skill}/${key}：回执里有它，但磁盘上找不到该分册`); continue }
    const fp = fingerprint(path.join(dir, hit[0]));
    chChecked++;
    if (typeof val === 'number') {
      bad.push(`[分册] ${skill}/${key}：回执是**旧的行数形态**（${val}）⇒ 按新版重跑 \`--write\` 登记内容指纹`);
    } else if (!val || val.sha !== fp.sha) {
      bad.push(`[分册] ${skill}/${key}：内容指纹不符（回执 ${String(val && val.sha).slice(0, 12)} / 实际 ${String(fp.sha).slice(0, 12)}）⇒ 该册已更新，**必须重读**`);
    }
  }
}
if (chChecked) console.log(`分册回执：已校验 ${chChecked} 册（可选登记；写了就必须与内容指纹一致）`);

const ageH = (Date.now() - Date.parse(rec.writtenAt || 0)) / 3600000;
console.log(`\n回执时间：${rec.writtenAt}（${ageH < 1 ? Math.round(ageH * 60) + ' 分钟前' : Math.round(ageH) + ' 小时前'}）`);
if (!bad.length) {
  console.log('✅ 两个技能 + 四个共享库均记录为"已读全"，且内容指纹与当前文件一致。');
  if (ageH > 48) console.log('⚠️ 回执已超过 48 小时 —— 若这是新会话，请重新读全后再续跑（本提示不阻断）。');
  process.exit(0);
}
console.log(`\n🔴 不通过 ${bad.length} 条：`);
bad.forEach((m) => console.log('  ❌ ' + m));
console.log('\n结论：❌ 先把技能与经验仓库读全，再跑 --write 落回执，然后才开工。');
process.exit(1);

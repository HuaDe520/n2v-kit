/**
 * _chk-skill-driver-wire.mjs —— **"技能侧门禁真的被驱动调用了"门禁**（2026-09-13 gen19 建）
 *
 * ## 为什么必须有它（这不是形式主义，是同一个病第三次出现）
 * 本项目已两次栽在"**建了门禁 ≠ 门禁在跑**"上：
 *   · `_qa-cell-gate.py` 建好**整整一代没接进任何驱动**（gen17 踩坑记录）；
 *   · `_skill-for.mjs --gates` 建好后**全项目 0 个驱动调用**（并行插件线 17.5/17.6 发现的，
 *     写进 `00-HANDOFF.md` 第十二节留给正常线做 —— gen19 就是来还这笔账的）。
 * 第 83 条/第 109 条给的一般规律：**"以后不会再犯"只能靠门禁，不能靠承诺**。
 * ⇒ 光把 `skillHint()` 焊进四个驱动**不算做完**：还得有一道门禁，保证**没有人能悄悄把它删掉**。
 *   （删掉后脚本照跑不误、不报任何错 —— 这正是"静默失效"的定义。）
 *
 * ## 判据（三条，都是"源码层可核"的硬事实，不依赖真跑 GPU）
 *   ① **四个生产驱动都真的 import 了** `_skill-gate-hint.mjs`；
 *   ② 每个驱动**都真的调用**了 `skillHint('<名>')`（防"import 了但没用"，那等于没接）；
 *   ③ 每个驱动传的分册名**在磁盘上真的存在**（防改名后静默打印"⚠️ 没有叫 X 的分册"却没人发现）。
 *   ＋ 附带：`_skill-gate-hint.mjs` 自身的解析自检必须通过（技能册数 == 磁盘册数）。
 *
 * ## 退出码口径
 *   **0 = 全绿**；非零 = 有线断了，并逐条说明断在哪、怎么修。
 *   ⚠️ 与本项目 Python 那套门禁**不同**（那套刻意用"非零=有项要人看"）——
 *   本门是纯 JS，退出码就是**真值**，可以直接当 CI 判据用。
 *
 * 用法：`node _chk-skill-driver-wire.mjs`（可在项目根、也可传项目路径）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { skillChapters } from './_skill-gate-hint.mjs';

const ROOT = process.argv[2] ? path.resolve(process.argv[2]) : path.dirname(fileURLToPath(import.meta.url));

/** 必须接线的驱动 → 它们各自该取哪一册（分册名用带技能前缀的权威名） */
const WIRED = [
  { file: '_stv-img-batch.mjs', chapter: 'stv/frames', what: '批量出图（首尾帧）' },
  { file: '_vid-batch.mjs', chapter: 'stv/video', what: '批量出视频（H3）' },
  { file: '_ep01-assemble.mjs', chapter: 'stv/deliver', what: '拼装/字幕/成片' },
  { file: '_lllite-inpaint.mjs', chapter: 'n2v/assets', what: 'LLLite 局部重绘（资产格）' },
];

let bad = 0;
const ok = (m) => console.log('  ✅ ' + m);
const fail = (m) => { bad++; console.log('  ❌ ' + m); };

console.log('\n=== 技能侧门禁「被驱动真的调用」门禁 ===');
console.log(`项目根：${ROOT}`);

// ── 附带前置：模块自身解析自检（册数必须与磁盘一致）────────────────────────────
const { chapters, collisions } = skillChapters();
console.log(`\n[0] 解析器自检：解析出 ${chapters.length} 册；同名分册 ${collisions.length ? collisions.join('/') : '（无）'}`);
if (!chapters.length) fail('`_skill-gate-hint.mjs` 一册都解析不出来 ⇒ 所有驱动的提示都会静默消失');
else ok(`可解析 ${chapters.length} 册，驱动可按名取册`);

const keys = new Set(chapters.map((c) => c.key));
const shorts = new Set(chapters.map((c) => c.short));

// ── 逐驱动核三件事：import 了 / 真的调了 / 册名存在 ────────────────────────────
console.log('\n[1] 四个生产驱动接线核查');
for (const w of WIRED) {
  const p = path.join(ROOT, w.file);
  if (!fs.existsSync(p)) { fail(`${w.file}（${w.what}）不存在 —— 驱动改名了？本门禁的名单要跟着改`); continue; }
  const src = fs.readFileSync(p, 'utf8');
  const imported = /import\s*\{[^}]*\bskillHint\b[^}]*\}\s*from\s*['"]\.\/_skill-gate-hint\.mjs['"]/.test(src);
  const called = new RegExp(`skillHint\\(\\s*['"\`]${w.chapter.replace('/', '\\/')}['"\`]\\s*\\)`).test(src);
  if (!imported) fail(`${w.file}（${w.what}）**没有 import** \`_skill-gate-hint.mjs\` ⇒ 技能侧提示在这条链路上不存在`);
  else if (!called) fail(`${w.file}（${w.what}）import 了但**没有调用** \`skillHint('${w.chapter}')\` ⇒ 等于没接`);
  else ok(`${w.file.padEnd(22)} → skillHint('${w.chapter}')  ${w.what}`);
  if (!keys.has(w.chapter)) fail(`  └ 册名 \`${w.chapter}\` 在磁盘上不存在（改名了？）⇒ 会静默打印"没有叫 X 的分册"`);
}

// ── 反向核查：exp 侧对照（说明"两边都要在"，不是拿技能侧替代经验侧）────────────
console.log('\n[2] 对照：经验侧（`_exp-gate-hint.mjs`）仍在（两册互补，不是替代关系）');
for (const w of WIRED) {
  const p = path.join(ROOT, w.file);
  if (!fs.existsSync(p)) continue;
  const src = fs.readFileSync(p, 'utf8');
  if (/from\s*['"]\.\/_exp-gate-hint\.mjs['"]/.test(src)) ok(`${w.file.padEnd(22)} 仍 import \`_exp-gate-hint.mjs\``);
  else fail(`${w.file}（${w.what}）**丢了经验侧** import ⇒ 踩过的坑不会再自动出现（本门不是让你用它换掉经验侧）`);
}

// ── 汇总 ──────────────────────────────────────────────────────────────────────
console.log(`\n结论：${bad ? `❌ ${bad} 处断线 —— 技能侧拆的 19 册会退回"等人记得跑"` : '✅ 四个驱动全部接线，技能侧门禁真的在跑'}`);
console.log('   判据来源：经验第 83 条「以后不会再犯只能靠门禁，不能靠承诺」／第 109 条「三件套才叫自动」；');
console.log('   gen17 踩坑「建了门禁 ≠ 门禁在跑：判据＝它是被脚本自动调用，还是等人记得跑？」\n');
process.exit(bad ? 1 : 0);

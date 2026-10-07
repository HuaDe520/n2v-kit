/**
 * _t-skill-wire-smoke.mjs —— 「驱动接线」端到端冒烟（2026-09-13 gen19 建）
 *
 * ## 它验什么（为什么不直接跑驱动）
 * 四个驱动都是"直接执行型"脚本：一跑就**真的去提交 GPU 任务**。要验证"接线后驱动没坏、
 * 且新提示真的打出来了"，正确做法不是真跑一遍（白烧 GPU），而是**给一个不存在的批次文件**：
 * 驱动会先打印两段提示 → 再在读文件那一步抛 ENOENT 停下，**永远走不到提交 GPU 那一步**。
 *
 * ## 🔴 本脚本第一次跑就抓出一个真 bug（记下来，别再犯）
 * 我最初给"无参"让它打用法退出 —— 结果 `_stv-img-batch.mjs` / `_vid-batch.mjs` **两段提示一个字都没打印**。
 * 根因：**Node 的 ESM 语句是按源码顺序求值的**（`import` 也要执行到那一行才求值），
 * 而我当时把提示块写在了 `if (!arg) … process.exit(1)` **后面** ⇒ 参数校验一提前退出，提示永远不打印。
 * ⇒ 判据固化成下面第 ③ 条：**提示块必须在参数校验之前**（源码层可核，不用真跑）。
 *
 * ## 判据（四条，任一不过即红）
 *   ① 顶层没有抛未捕获异常（`SyntaxError`/`MODULE_NOT_FOUND` 会在这里现形）；
 *   ② 输出里**同时**出现**经验侧**（`── 🧠 经验（按动作触发）`）与**技能侧**（`── 📘 技能（按动作触发）`）两段；
 *   ③ **源码里提示块的位置在参数校验之前**（防第 ① 次那个 bug 复发）；
 *   ④ 技能侧打印出的册名与预期一致（防改名后两边各说一套）。
 *
 * ⚠️ 本脚本**只读**，不写项目文件、不碰 ComfyUI。
 * 用法：`node _t-skill-wire-smoke.mjs`
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
/** 故意不存在的批次文件 —— 让驱动"打完提示就自己停下"，绝不提交 GPU 任务 */
const FAKE_BATCH = path.join(ROOT, '__no_such_batch__.json');

/** 驱动 → 喂给它的参数（一律选"让它自己停下来且不提交任务"的那种） */
const CASES = [
  { file: '_stv-img-batch.mjs', args: [FAKE_BATCH], expectChapter: '首尾帧生成', what: '批量出图' },
  { file: '_vid-batch.mjs', args: [FAKE_BATCH], expectChapter: '视频生成', what: '批量出视频' },
  { file: '_ep01-assemble.mjs', args: ['__no_such_action__'], expectChapter: '交付与成本报告', what: '拼装成片' },
  { file: '_lllite-inpaint.mjs', args: [FAKE_BATCH], expectChapter: '资产库与描述规范', what: 'LLLite 重绘' },
];

const EXP_MARK = '经验（按动作触发）';
const SKILL_MARK = '技能（按动作触发）';

let bad = 0;
console.log('\n=== 驱动接线端到端冒烟（不提交任何 GPU 任务）===');
console.log(`项目根：${ROOT}`);
console.log(`喂给驱动的批次文件：__no_such_batch__.json（不存在 ⇒ 打完提示即停）\n`);

for (const c of CASES) {
  const p = path.join(ROOT, c.file);
  const src = fs.readFileSync(p, 'utf8');
  const r = spawnSync(process.execPath, [p, ...c.args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60_000,
    // 即便日志走到提交那一步，1 秒超时也只会快速失败，不会真的占 GPU
    env: { ...process.env, VID_TIMEOUT_S: '1', IMG_TIMEOUT_S: '1' },
  });
  const out = (r.stdout || '') + (r.stderr || '');
  const hasExp = out.includes(EXP_MARK);
  const hasSkill = out.includes(SKILL_MARK);
  const hasChapter = out.includes(c.expectChapter);
  const crashed = /SyntaxError|Cannot find module|ERR_MODULE_NOT_FOUND|ReferenceError/.test(out);
  // ③ 源码层判据：提示块必须在参数校验之前（"用法:" 那行）
  const posHint = src.indexOf("skillHint('");
  const posUsage = src.indexOf("用法: node");
  const ordered = posHint >= 0 && (posUsage < 0 || posHint < posUsage);

  const line = `${c.file.padEnd(22)} ${c.what.padEnd(10)}`;
  if (crashed) { bad++; console.log(`  ❌ ${line} 顶层抛异常（接线把驱动弄坏了）`); }
  else if (!hasSkill) { bad++; console.log(`  ❌ ${line} 没打出**技能侧**提示（接了但没生效）`); }
  else if (!hasExp) { bad++; console.log(`  ❌ ${line} 丢了**经验侧**提示（两册是互补，不许替代）`); }
  else if (!hasChapter) { bad++; console.log(`  ❌ ${line} 技能侧册名不符（应为「${c.expectChapter}」）`); }
  else if (!ordered) { bad++; console.log(`  ❌ ${line} 提示块写在参数校验**之后** ⇒ 提前退出时一个字都不打印（gen19 踩过）`); }
  else console.log(`  ✅ ${line} 经验侧 ✅ 技能侧 ✅ 位置 ✅（册：${c.expectChapter}）`);

  if (crashed || (!hasExp && !hasSkill)) {
    console.log('     —— 实际输出（前 6 行）——');
    for (const l of out.split(/\r?\n/).filter((x) => x.trim()).slice(0, 6)) console.log('     ' + l);
  }
}

console.log(`\n结论：${bad ? `❌ ${bad} 个驱动接线有问题` : '✅ 四个驱动都同时打出了经验侧与技能侧提示（两册互补，接线未破坏驱动）'}`);
console.log('   为什么喂"不存在的批次"而不真跑：驱动走到读文件那步就 ENOENT 停下，');
console.log('   但**提示块在它前面**，所以"接线在不在、有没有报错"全都能验到，且零 GPU 消耗。\n');
process.exit(bad ? 1 : 0);

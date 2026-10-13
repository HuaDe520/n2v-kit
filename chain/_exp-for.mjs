#!/usr/bin/env node
/**
 * _exp-for.mjs —— **按动作取经验**（2026-09-12 gen15 建，用户 T43 的命门就在这一件）
 *
 * ## 它解决的是用户那句追问
 *   「**但是不是必须读的经验怎么保证犯过的错不再踩呢？**」
 * 答案不是"我会记得去读分册"，而是：**到了动作，命令把规则和门禁一起怼到眼前**。
 * 本脚本 = 那个入口。用法：**任何流程开工前跑一句**。
 *
 * ## 用法
 *   node _exp-for.mjs                      # 列出所有场景
 *   node _exp-for.mjs h3-video             # 打印该场景的规则全文 + 本场景必须跑的门禁
 *   node _exp-for.mjs anima-image --gates  # 只打印门禁命令（便于直接贴进脚本预检）
 *   node _exp-for.mjs --scan               # 自检：分册是否齐全、规则号是否有洞
 *
 * ## 与门禁的关系（三层保证的第三层）
 *   分册头部写死了"本场景相关门禁"；`--gates` 就是给**驱动脚本的预检**用的：
 *   把 `node _exp-for.mjs <场景> --gates` 接进开工预检，就等于"**每次做这件事，机器都替你记着该查什么**"。
 */
import fs from 'node:fs';
import path from 'node:path';

const EXP = 'D:/dsh/output/experience';
const SCENE = path.join(EXP, 'by-scene');
const ARGS = process.argv.slice(2);
const WANT_GATES = ARGS.includes('--gates');
const SCAN = ARGS.includes('--scan');
const key = ARGS.find((a) => !a.startsWith('--'));

const list = fs.existsSync(SCENE)
  ? fs.readdirSync(SCENE).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, ''))
  : [];

/**
 * 🔴 2026-10 统一（P0-1）：规则号有两种写法，**必须都认**。
 *   ① 列表式：`34. **…`
 *   ② 标题式：`## 128. **…`   ← 后期追加的规则多为这一种
 * 本文件原来只认 ①（`^\d{1,3}\.\s`）⇒ 标题式条目**完全不可见**：--scan 报
 * 「覆盖 106 条｜缺失 0」而真实去重号是 166、最大号 168（**少报 60 条**，且 5 处真撞号一处没报）。
 * 同族：`_chk-exp-rules.mjs` 的 R1/R1b 与 `MAINTENANCE.md` §3.5 的取号命令，
 * **三处必须同时认两种形态**，否则「按最大号 +1 取号」必然撞号（2026-10-13 第二次撞号即此因）。
 *
 * ⚠️ **另一种假阳性也要防**（本条是建门禁时按"已知坏样本反测"补的）：
 *   正文里的**缩进编号子项**（`   1. **时长判据只容正向**…`）形态与规则条首一模一样。
 *   若允许行首空白，`ffmpeg-assemble:237` / `gpu-coordination:50` / `handwritten-data:70`
 *   这些子项会被当成"规则 1/2/3/4 的定义"，与 `h3-video:14` 的真规则 1 撞号 ⇒ **4 处假红**。
 *   ⇒ 判据收紧为**列 0**：真规则在实测 16 册里**全部从第 0 列开始**，子项一定带缩进。
 */
const RE_RULE = /(?:^|\n)(?:#{1,4} )?(\d{1,3})\.\s/g;

/** 取一段文本里的全部规则号（两种形态都算，仅列 0 —— 见上面为什么不要允许缩进） */
const ruleNums = (t) => [...t.matchAll(RE_RULE)].map((m) => Number(m[1]));

if (!key && !SCAN) {
  console.log('\n=== 按动作取经验（_exp-for.mjs）===');
  console.log('用法：node _exp-for.mjs <场景>  ｜ 加 --gates 只打门禁 ｜ --scan 自检\n');
  console.log('可用场景：');
  for (const k of list) {
    const t = fs.readFileSync(path.join(SCENE, k + '.md'), 'utf8');
    const when = (t.match(/🚩 什么时候\*\*?必须\*\*?读我：(.+)/) || [])[1] || '';
    const n = ruleNums(t).length;
    console.log(`  ${k.padEnd(20)} ${String(n).padStart(2)} 条   ${when.slice(0, 60)}`);
  }
  console.log('\n提示：分册头部都写了"什么时候必须读我"；跑具体场景会连**门禁命令**一起打印。');
  process.exit(0);
}

if (SCAN) {
  console.log('\n=== 分册自检（含维护规则 §6/§7 要求的头部要素）===');
  const allRules = new Set();
  const owner = new Map();     // 规则号 → Set(册名)，用于撞号检测
  let bad = 0;
  for (const k of list) {
    const t = fs.readFileSync(path.join(SCENE, k + '.md'), 'utf8');
    const ns = ruleNums(t);
    ns.forEach((n) => {
      allRules.add(n);
      if (!owner.has(n)) owner.set(n, new Set());
      owner.get(n).add(k);
    });
    const hasWhen = /🚩 什么时候/.test(t);
    const hasGates = /本场景相关门禁|什么时候读我|参考分册/.test(t) || k.startsWith('_');
    if (!hasWhen || !hasGates) { bad++; console.log(`  ❌ ${k}：${!hasWhen ? '缺"什么时候读我"' : ''}${!hasGates ? ' 缺"相关门禁"' : ''}`); }
    else console.log(`  ✅ ${k.padEnd(20)} ${ns.length} 条（${ns[0]}~${ns[ns.length - 1]}）`);
  }
  const expect = [];
  for (let i = 1; i <= 92; i++) if (i !== 57) expect.push(i);
  const miss = expect.filter((n) => !allRules.has(n));
  console.log(`\n规则号覆盖：${allRules.size} 条 ｜ 缺失 ${miss.length} 条${miss.length ? '：' + miss.join(', ') : ''}`);

  // 🔴 撞号检测（2026-10 新增）：以前**没有任何工具查这个**，而规则号是引用主键 ——
  //    撞号 ⇒ 写「同族：经验 137」时指到别人的规则，且不会有任何报错。
  const MAX = allRules.size ? Math.max(...allRules) : 0;
  const dup = [...owner.entries()].filter(([, s]) => s.size > 1).sort((a, b) => a[0] - b[0]);
  if (dup.length) {
    bad++;
    console.log(`\n❌ 跨册撞号 ${dup.length} 处（同一号在多册被定义 ⇒ 按号取规则会取到别人）：`);
    for (const [n, s] of dup) console.log(`   号 ${n} → ${[...s].join(' + ')}`);
    console.log('   ⇒ 按 MAINTENANCE.md §3.5「谁后写谁让号」处理；取号必须认两种写法（本文件已修）。');
  } else {
    console.log(`✅ 无跨册撞号（全库最大号 ${MAX}，取号应从 ${MAX + 1} 起）`);
  }

  // 维护规则 §1/§7：预算与"维护规则文件在位"（把规范本身也变成机检项）
  const readLines = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8').split('\n').length - 1 : -1);
  const mainLines = readLines(path.join(EXP, 'stv-experience.md'));
  const maint = path.join(EXP, 'MAINTENANCE.md');
  console.log(`\n维护规则 §1/§7 检查：`);
  console.log(`  必读层行数 ${mainLines}（预算 ≤60）${mainLines > 60 ? '  ❌ 超预算' : '  ✅'}`);
  console.log(`  维护规则 MAINTENANCE.md：${fs.existsSync(maint) ? '✅ 在位' : '❌ 缺失（用户 2026-09-12 明确要求）'}`);
  const over = list.filter((k) => readLines(path.join(SCENE, k + '.md')) > 300);
  console.log(`  分册行数（预算 ≤300/册）：${over.length ? '❌ 超预算：' + over.join(', ') : '✅ 全部在预算内'}`);
  if (mainLines > 60 || !fs.existsSync(maint) || over.length) bad++;
  process.exit(bad || miss.length ? 1 : 0);
}

if (!list.includes(key)) {
  console.log(`❌ 没有场景「${key}」。可用：${list.join(', ')}`);
  process.exit(1);
}
const t = fs.readFileSync(path.join(SCENE, key + '.md'), 'utf8');
const gates = (t.match(/本场景相关门禁：(.+)/) || [])[1] || '（本册未写门禁）';
if (WANT_GATES) { console.log(gates); process.exit(0); }
console.log(t);
console.log('\n' + '─'.repeat(60));
console.log('🔴 本场景必须跑的门禁：' + gates);
console.log('   （做完再跑一遍；红的就是还没做完）');

#!/usr/bin/env node
/**
 * _chk-costgate-mount.mjs —— **门控上线验收**（2026-09-13 gen18 建）
 *
 * ## 为什么要有它（本项目第 83 条）
 * 「**建了门禁 ≠ 门禁在跑**」。省 token 门控插件是静态插件 —— **改完它的代码必须重启 DSH 才上线**
 * （实测：本 profile 的 `patchReload=live` 只热重组**组合行**，**不会重新 import 本地包代码**）。
 * 所以"我改完了"和"它真的在跑"是两件事，本脚本就是分辨这两件事的那把尺子。
 *
 * 用法：node _chk-costgate-mount.mjs          # 验收（没上线 = 非零退出，并告诉你下一步做什么）
 *       node _chk-costgate-mount.mjs --json   # 机器可读（warns 也在里面）
 *
 * ## 🔴 2026-10-07 修一处**假红**（依据本项目**元规则 4**）
 * 元规则 4 原话：**「门禁报错先确认它比的是不是同一个东西」**；
 * 同一条还写着：**「假红与假绿同样有害」** —— 假红会让人去修一个不存在的问题，
 * 或者干脆学会忽略这道门（经验 91：误报多的门禁等于没有）。
 *
 * 这里就有一处假红：`last-mount.json` **按设计冻结在挂载那一刻**
 * （插件只在 `apply()` 写一次，见 cost-gate/gate-v5.js:825），
 * 而 `rules.json` **按设计 15 秒热重读**（`COST_GATE_RULES_TTL_MS`）。
 * ⇒ 两者**本来就该不一致**。于是「挂载快照条数 !== 当前 rules.json 条数」
 * 是一个**必然会发生**的正常状态，却被写成了硬断言：
 * 只要改过 rules.json 且没重启，这道门就恒红，**红得没有信息量**。
 *
 * **改法**：把这一条**降级为可见 warn** —— 照旧打印、照旧进 --json，但不再影响退出码。
 * 判据的边界很清楚：
 *   · **「插件到底有没有挂上、有没有活着」= 硬事实** ⇒ 错了必须红（exit 1）；
 *   · **「挂载时的规则」和「现在的规则」不同 = 只是时间差** ⇒ 说清即可，不该红。
 *
 * ⚠️ 降级的**只有**上面那一条。下面这些**仍然是硬断言**（任一不过 = exit 1），别顺手也降了：
 *   ① 自报存在、非空、可解析  ② 写自报的进程还活着（不是单测留下的死自报）
 *   ③ 挂载版本号一致  ④ 四道门都开  ⑤ 挂载时 pitfalls 非空（= 那一刻规则真的读到了）
 *
 * ## 🔴 2026-10-07 [gen30] 目录不再写死：改走 `_lib/_resolve-plugin-dir.mjs`
 * 4 个插件从 `profiles\node_modules\@dsh-local\` 切成了 bundle。本脚本原来**写死旧路径**，
 * 重启后新自报会写进 bundle 目录、旧文件 pid 变死 ⇒ 这道门会**假红**（说"没挂上"，其实挂上了）。
 * 现在：目录由共享解析器判"**哪一份是当前在用的**"（判据＝自报里的 pid 还活着），
 * 并把「事实源」连同两侧状态一起打印出来 —— 读的是哪一份，**看得见**，不靠推断。
 */
import fs from 'node:fs';
import path from 'node:path';
import { resolvePluginDir, describeDir, failFast, fileFacts } from './_lib/_resolve-plugin-dir.mjs';

const JSON_ONLY = process.argv.includes('--json');
let R;
try {
  // ⚠️ need 里**只放 rules.json**：last-mount.json 缺了不许在这里抛 ——
  //    那是本脚本自己的硬断言①要报的"还没挂载过"，报错文案比"解析失败"有用得多。
  R = resolvePluginDir('cost-gate', { need: ['rules.json'] });
} catch (error) {
  failFast(error, '省 token 门控**目录解析失败**（本脚本拒绝猜）');
}
const DIR = R.dir;
const MOUNT = path.join(DIR, 'last-mount.json');
const RULES = path.join(DIR, 'rules.json');
const EXPECT_VERSION = 4;
const expectGates = ['dispatch', 'context', 'pitfall', 'branch'];
const out = { ok: false, checks: [], warns: [], next: '' };
const check = (name, ok, extra) => { out.checks.push({ name, ok, extra }); };
// warn ＝ **必须让人看见、但不影响退出码**的一项。它只用于一类事：
// 说清「这不是失败，是设计上本来就会这样」—— 免得下一个人去修一个不存在的问题（元规则 4）。
const warn = (name, extra) => { out.warns.push({ name, extra }); };

// 事实源（读的是哪一份：bundle 还是旧位置）—— 必须**可见**，否则"读对了"没法核
const facts = fileFacts(RULES);
out.source = { dir: DIR, which: R.source, reason: R.reason, warn: R.warn, rules: { sha256: facts.sha256, mtime: facts.mtime, size: facts.size } };
if (!JSON_ONLY) {
  console.log('\n=== 省 token 门控 · 上线验收 ===');
  console.log(describeDir(R));
  console.log(`  · rules.json：sha256=${String(facts.sha256).slice(0, 12)} mtime=${facts.mtime}`);
}

// ① 磁盘上的规则数据本身是否自洽（不依赖重启）
let rulesDoc = null;
try {
  rulesDoc = JSON.parse(fs.readFileSync(RULES, 'utf8').replace(/^\uFEFF/, ''));
  check('rules.json 可解析', true);
  check(`pitfalls 条数 > 0`, rulesDoc.pitfalls.length > 0, `${rulesDoc.pitfalls.length} 条`);
  const branchDeclared = rulesDoc === null ? 0 : (rulesDoc.branches?.coverage?.items ?? []).filter(i => i.s === 'branch').length;
  check('branch 映射数与"声明为 branch 的手册数"对得上（覆盖面自洽）',
    rulesDoc !== null && rulesDoc.branches.maps.length === branchDeclared,
    `maps ${rulesDoc?.branches?.maps?.length} ／ 声明 ${branchDeclared}`);
  check('notGateable 清单在位（哪些坑故意不机检）', Array.isArray(rulesDoc.notGateable?.items), String(rulesDoc.notGateable?.items?.length));
  check('dispatch 节在位（门① 的工具集是数据）', Array.isArray(rulesDoc.dispatch?.tools), JSON.stringify(rulesDoc.dispatch?.tools));
} catch (error) {
  check('rules.json 可解析', false, String(error.message));
}

// ② 本进程里到底挂了哪一版（这是"真在跑"的唯一硬证据）
let mount = null;
let mountWhy = '';
if (!fs.existsSync(MOUNT)) {
  mountWhy = '文件不存在';
} else {
  const raw = fs.readFileSync(MOUNT, 'utf8');
  if (raw.trim() === '') mountWhy = '文件是空的（0 字节或只有空白）';
  else {
    try { mount = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch (error) { mountWhy = `解析失败：${String(error && error.message)}`; }
    if (mount !== null && (typeof mount !== 'object' || Array.isArray(mount))) { mount = null; mountWhy = '内容不是对象'; }
  }
}
if (mount === null) {
  // 🔴 硬断言（**保留**）：自报存在、非空、可解析 —— 缺一个都说明"本进程没挂上过这一版"。
  check('挂载自报 last-mount.json 存在且非空、可解析', false, `${mountWhy} ⇒ DSH 自本插件装好后**还没挂载过**`);
  out.next = '重启一次 DSH，然后重跑本脚本。';
} else {
  check('挂载自报 last-mount.json 存在且非空、可解析', true, mount.at);
  // ⚠️ 必须验"写它的进程还活着"：单测进程也会往这个机制里写自报，跑完就退出
  //   ⇒ 一份**死 pid 的假自报**能把"已上线"伪造出来（本机制真被这一手骗过一次）。
  let pidAlive = false;
  if (Number.isInteger(mount.pid)) {
    try { process.kill(mount.pid, 0); pidAlive = true } catch { pidAlive = false }
  }
  check('写自报的进程还活着（不是单测留下的死自报）', pidAlive, `pid=${mount.pid}`);
  check(`挂载的是 v${EXPECT_VERSION}（四道门那一版）`, mount.version === EXPECT_VERSION, `实际 v${mount.version}`);
  check('四道门都开', expectGates.every(g => (mount.gates ?? []).includes(g)), (mount.gates ?? []).join(','));
  const dt = mount.dispatchTools;
  check('门① 的工具集里含 workflow（锚点 4 的扇出路径已纳入）',
    Array.isArray(dt) && dt.includes('workflow'), Array.isArray(dt) ? dt.join(',') : String(dt));
  // 条数不写死：拿"当前 rules.json 的条数"当期望值（加规则不必改本脚本）；
  // 不一致只说明"挂载时的规则与现在不同"，15 秒 TTL 会自动跟上，不算硬失败但要说清。
  // ⚠️ 这里以前是**假红**（2026-10-07 修，见文件头·元规则 4）：
  //   它拿"挂载时的快照条数"去比"当前 rules.json 的条数"，而这两者按设计就会不同
  //   （自报冻结在挂载那一刻 ／ rules.json 每 15 秒热重读）⇒ 改过规则又没重启就恒红。
  //   现在拆成两件事：**"当初读到规则了吗"是硬事实**（空 = 当时这道门是关的 ⇒ 必须红）；
  //   **"条数变了"只是时间差 ⇒ 可见 warn，不影响退出码**。
  const expectPit = rulesDoc === null ? null : rulesDoc.pitfalls.length;
  const snapPit = Array.isArray(mount.pitfalls) ? mount.pitfalls.length : null;
  if (!Array.isArray(mount.pitfalls) || mount.pitfalls.length === 0) {
    check('挂载时真的读到了规则（pitfalls 非空）', false, `挂载时 ${JSON.stringify(mount.pitfalls)} ⇒ 那一刻这道门是关着的`);
  } else if (expectPit === null) {
    check('挂载时真的读到了规则（pitfalls 非空）', true, `${snapPit} 条（当前 rules.json 读不到，无法比对条数）`);
  } else if (snapPit === expectPit) {
    check(`挂载快照与当前 rules.json 条数一致（${snapPit} 条）`, true, `两者都是 ${expectPit} 条`);
  } else {
    check('挂载时真的读到了规则（pitfalls 非空）', true, `挂载时 ${snapPit} 条`);
    warn('挂载快照条数 vs 当前 rules.json 条数不一致（**按设计如此，不是失败**）',
      `挂载快照 ${snapPit} 条 vs 当前 rules.json ${expectPit} 条 —— 若刚改过 rules.json 且进程没重启，这是**预期的**：`
      + `rules.json 每 15 秒热重读、自报只在挂载那一刻写一次。`
      + `**不要为这一行去重启 DSH**（重启会打断正在跑的会话）：门控行为 15 秒内就已经跟上了。`);
  }
  const liveMode = rulesDoc === null ? undefined : rulesDoc.branches?.mode;
  check('branch 门在位（映射数用挂载时快照；mode 以 rules.json 为准）',
    mount.branch !== null && mount.branch !== undefined,
    mount.branch === null || mount.branch === undefined
      ? 'null'
      : `挂载时快照 ${mount.branch.mode} / ${mount.branch.maps.length} 条 ⇒ 当前 rules.json 的 mode = ${liveMode}`);
  if (Array.isArray(mount.branch?.droppedMissingManual) && mount.branch.droppedMissingManual.length > 0) {
    check('没有被停用的映射（指向的册都在磁盘上）', false, mount.branch.droppedMissingManual.join(','));
  } else {
    check('没有被停用的映射（指向的册都在磁盘上）', true);
  }
  if (mount.version !== EXPECT_VERSION) out.next = '插件代码改过但**还没重启** ⇒ 重启一次 DSH（改本插件代码必须重启，热重组不会重新 import 本地包代码）。';
  else if (!pidAlive) out.next = '这份自报是**别的进程（多半是单测进程）**留下的 ⇒ 重启一次 DSH，让 DSH 本体重新写一份。';
  else if ((mount.gates ?? []).length < 4) out.next = '重启后 COST_GATE_GATES 少了门 ⇒ 检查环境变量或 rules.json 里的 enabled。';
}

out.ok = out.checks.every(c => c.ok);
if (JSON_ONLY) {
  console.log(JSON.stringify(out, null, 2));
} else {
  for (const c of out.checks) console.log(`  ${c.ok ? '✅' : '❌'} ${c.name}${c.extra === undefined ? '' : ' — ' + c.extra}`);
  // ⚠️ warn 必须**可见**（不许静默跳过）：它记的正是"看着像失败、其实是设计"的那类事实。
  if (out.warns.length > 0) {
    console.log('\n⚠️ 提醒（**不影响结论**，但必须让人看见 —— 记的是"看着像失败、其实是设计"的事）：');
    for (const w of out.warns) console.log(`  ⚠️ ${w.name}${w.extra === undefined ? '' : ' — ' + w.extra}`);
  }
  console.log(out.ok
    ? `\n✅ 四道门已上线并在跑。${out.warns.length > 0 ? `（另有 ${out.warns.length} 条提醒，见上）` : ''}`
    : `\n❌ 还没全部上线。下一步：${out.next || '看上面 ❌ 项'}`);
  if (mount !== null) console.log(`（挂载自报：${MOUNT}）`);
}
process.exit(out.ok ? 0 : 1);

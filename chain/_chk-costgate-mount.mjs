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
 *       node _chk-costgate-mount.mjs --json   # 机器可读
 */
import fs from 'node:fs';

const DIR = 'C:\\Users\\Administrator\\.dsh\\profiles\\node_modules\\@dsh-local\\cost-gate';
const MOUNT = DIR + '\\last-mount.json';
const RULES = DIR + '\\rules.json';
const EXPECT_VERSION = 4;
const JSON_ONLY = process.argv.includes('--json');
const expectGates = ['dispatch', 'context', 'pitfall', 'branch'];
const out = { ok: false, checks: [], next: '' };
const check = (name, ok, extra) => { out.checks.push({ name, ok, extra }); };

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
if (fs.existsSync(MOUNT)) {
  try { mount = JSON.parse(fs.readFileSync(MOUNT, 'utf8').replace(/^\uFEFF/, '')); } catch { mount = null; }
}
if (mount === null) {
  check('挂载自报 last-mount.json 存在', false, '还没生成 ⇒ DSH 自本插件装好后**还没重启过**');
  out.next = '重启一次 DSH，然后重跑本脚本。';
} else {
  check('挂载自报 last-mount.json 存在', true, mount.at);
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
  const expectPit = rulesDoc === null ? null : rulesDoc.pitfalls.length;
  check(`规则真的读到了（pitfalls = ${expectPit ?? '?'}，与当前 rules.json 一致）`,
    Array.isArray(mount.pitfalls) && mount.pitfalls.length > 0 && (expectPit === null || mount.pitfalls.length === expectPit),
    `挂载时 ${mount.pitfalls?.length} 条 ／ 当前 rules.json ${expectPit} 条`);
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
  console.log('\n=== 省 token 门控 · 上线验收 ===');
  for (const c of out.checks) console.log(`  ${c.ok ? '✅' : '❌'} ${c.name}${c.extra === undefined ? '' : ' — ' + c.extra}`);
  console.log(out.ok
    ? '\n✅ 四道门已上线并在跑。'
    : `\n❌ 还没全部上线。下一步：${out.next || '看上面 ❌ 项'}`);
  if (mount !== null) console.log(`（挂载自报：${MOUNT}）`);
}
process.exit(out.ok ? 0 : 1);

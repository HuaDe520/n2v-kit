#!/usr/bin/env node
/**
 * _verify-t40.mjs —— T40「面板逾期未决自动归档」验证（2026-09-12 gen16 建，**2026-09-13 gen19 重写**）
 *
 * ## gen19 为什么重写（旧版的三个错，每一个都会让它给出错的结论）
 * ① **读错了真值来源**：旧版读 `D:\dsh\output\confirm-state.json` 的 `j.sessions`（**对象**）——
 *    而 host 写的是一个**对象键为 sessionId 的映射**；旧版 `Object.entries(j.sessions||{})` 恰好能用，
 *    但同一脚本的**另一处**（本节 ④-b）把桶数当成"全库 pending 共 N 项"打印 ⇒ **口径混用**。
 *    ⇒ 本版**统一从 live API `/confirm3/api` 取**（那才是"用户看到的"），文件只作兜底。
 * ② **合成用例在边界上是错的（假红）**：`mk('7天整', 7)` 用 `now - 7*DAY`，而判据用 `Date.now()` 现算
 *    ⇒ 两者差着构造用例到判定的**几毫秒** ⇒ `>7天` 恒成立 ⇒ **永远报红**，而线上代码其实是对的。
 *    **修法**：构造用例必须**钉死一个虚拟 now**，让构造与判定同源（本版 `isOdAt(c, OD, NOW)`）。
 * ③ **最要命的一条：它从没验过"这机制到底有没有输入"**。旧版只在 `totOd === 0` 时轻飘飘打了句
 *    "ℹ️ 当前没有 >7 天的 pending 项"，就 `ok(true)` 放过了 —— 而**真实情况是那门判据的输入集永远是空的**（见 §2）。
 *
 * ## gen19 实测出来的真结论（这条才是本代 T40 的真正产出）
 * 🔴 **`isOd()` 一次都不会生效 —— 它的输入集恒为空**：
 *   · host 的逾期判据是 `(s.confirms||[]).filter(c => c.status === "pending")`（源码 331/346/381 行）
 *   · 而真实账本 **209 个 confirm 里 status 只有 `approve`(66) / `reject`(143)，`pending` = 0 个**
 *   · 为什么全被标成 done ⇒ host 第 **185** 行：`respond` 接口带 `decision` 时**直接给整组**写
 *     `c.status = 'approve'|'reject'`，**不检查组内是否还有未勾选项**。
 *   ⇒ 于是 T40 的"降噪"**一次都没跑过**（不是"暂时没有陈旧项"，是**永远没有**）。
 *   ⇒ 真正挂在面板上的是另一类：**组已 done、但组里还有没勾的项**（gen16 的 T40 记事里叫"孤儿未决项"，
 *     当时只找到 4 个）。**本版把它的真实量级量出来** —— 这才是能拿去和用户对账的数。
 *
 * 判据：①②③ 全部通过才算绿。**§2 会明确区分**"机制坏了"与"机制没输入"（这种区分正是元规则 5 要的）。
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { resolvePluginDir, describeDir, failFast } from './_lib/_resolve-plugin-dir.mjs';

// 🔴 2026-10-07 [gen30] 面板两半边的路径不再写死旧位置：改走共享解析器。
//    旧写法写死 `profiles\node_modules\@dsh-local\confirm-panel*`；插件切成 bundle 之后，
//    重启后真正在跑的是 bundle 那份 ⇒ 不修就变成"校验旧拷贝"（假绿）。
//    ⚠️ 这两个插件**不写 last-mount.json** ⇒ 解析器走"无活自报 ⇒ 默认 bundle"那一支
//       （bundle 就是重启后会生效的那份，正是该校验的对象）。事实源会打印出来，可核。
let RH; let RC;
try {
  RH = resolvePluginDir('confirm-panel', { need: ['index.js'] });
  RC = resolvePluginDir('confirm-panel-client', { need: ['lib/client.js'] });
} catch (error) {
  failFast(error, '确认面板**目录解析失败**（拒绝拿旧拷贝校验）');
}
const HOST = path.join(RH.dir, 'index.js');
const CLIENT = path.join(RC.dir, 'lib', 'client.js');
const STATE = 'D:/dsh/output/confirm-state.json';
const API = 'http://127.0.0.1:3080/confirm3/api';
const OVERDUE_DAYS = 7;
let bad = 0;
const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) bad++; };
const info = (m) => console.log('  ℹ️  ' + m);

console.log('=== 事实源（读的是哪一份，看得见）===');
console.log(describeDir(RH));
console.log(describeDir(RC));

// ── 与 host **逐字同源**的判据（改这里必须同时改 host，否则本脚本会自欺）────────────
const DAY = 86400000;
const ovLastAct = (c) => (!c ? 0 : Math.max(Number(c.createdAt) || 0, Number(c.updatedAt) || 0));
/** host: `(Date.now() - t) > days*86400000`；本版允许注入 now ⇒ 构造用例与判定同源，不会差几毫秒 */
const isOdAt = (c, days = OVERDUE_DAYS, now = Date.now()) => { const t = ovLastAct(c); return !!t && (now - t) > days * DAY; };

console.log('=== ① host 模块语法 ===');
try {
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, ['--check', '--input-type=module'], { input: fs.readFileSync(HOST, 'utf8') });
  ok(true, 'host index.js 可编译（ESM）');
} catch (e) { ok(false, 'host 编译失败: ' + String(e.stderr || e.message).slice(0, 300)); }

console.log('\n=== ② client 模块语法 ===');
try { new vm.Script(fs.readFileSync(CLIENT, 'utf8'), { filename: 'confirm-panel-client/lib/client.js' }); ok(true, 'client.js 可编译'); }
catch (e) { ok(false, 'client 编译失败: ' + e.message); }

console.log('\n=== ③ PAGE_HTML 求值后的内嵌 JS（历史坑：转义引号/反斜杠） ===');
const src = fs.readFileSync(HOST, 'utf8');
const m = src.match(/PAGE_HTML\s*=\s*`([\s\S]*?)`\s*;?\s*\n/);
if (!m) { ok(false, '没找到 PAGE_HTML 模板字符串（正则需更新）'); }
else {
  const raw = m[1];
  let evaluated;
  try { evaluated = eval('`' + raw.replace(/`/g, '\\`') + '`'); }
  catch (e) { evaluated = raw; console.log('  ⚠️ 求值失败，退回字面量: ' + e.message); }
  const scripts = [...evaluated.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((x) => x[1]);
  ok(scripts.length > 0, `提取到 ${scripts.length} 段 <script>`);
  scripts.forEach((s, i) => {
    try { new vm.Script(s, { filename: `page-script-${i}` }); ok(true, `第 ${i + 1} 段内嵌 JS 可编译（${s.length} 字节）`); }
    catch (e) { ok(false, `第 ${i + 1} 段内嵌 JS 编译失败: ${e.message}`); }
  });
  ok(evaluated.includes('逾期未决'), '页面含「逾期未决」区');
  ok(evaluated.includes('function isOd('), '页面含 isOd 判据');
  ok(evaluated.includes('data-act="ov"'), '页面含逾期区折叠开关');
}

// ── 取真值：优先 live API（"用户看到的"），失败才回落文件 ─────────────────────
let sessions = [], srcName = '';
try {
  const r = await fetch(API, { signal: AbortSignal.timeout(15000) });
  const j = await r.json();
  sessions = Array.isArray(j.sessions) ? j.sessions : Object.entries(j.sessions || {}).map(([k, v]) => ({ sessionId: k, ...v }));
  srcName = `live API ${API}`;
} catch (e) {
  const j = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  sessions = Object.entries(j.sessions || {}).map(([k, v]) => ({ sessionId: k, ...v }));
  srcName = `${STATE}（API 不可达：${e.message}）`;
}

const allConfirms = sessions.flatMap((s) => (s.confirms || []).map((c) => ({ sid: s.sessionId, c })));
const stDist = allConfirms.reduce((m, { c }) => ((m[String(c.status)] = (m[String(c.status)] || 0) + 1), m), {});
const grpPending = allConfirms.filter((x) => x.c.status === 'pending');
const odGroups = grpPending.filter((x) => isOdAt(x.c));

console.log('\n=== ④ 真实账本：T40 判据的**输入集**有多大（gen19 新增，旧版缺这一步） ===');
console.log(`  真值来源：${srcName}`);
console.log(`  会话桶 ${sessions.length} 个 ｜ confirm 组 ${allConfirms.length} 个 ｜ status 分布 ${JSON.stringify(stDist)}`);
console.log(`  T40 判据的输入（status==="pending"）= ${grpPending.length} 组 ｜ 其中逾期 ${odGroups.length} 组`);
if (grpPending.length === 0) {
  info('🔴 **输入集为空** ⇒ T40 的 isOd() 一次都不会生效。这不是"暂时没有陈旧项"，是**永远没有**。');
  info('   根因（host 第 185 行）：respond 接口带 decision 时**直接给整组**写 approve/reject，');
  info('   **不检查组内是否还有未勾选项** ⇒ 组一被"整组响应"就永久离开 pending ⇒ 再也不会被判逾期。');
  info('   ⇒ 结论：**T40 的降噪机制是死代码**。要它生效，判据得改成"组内还有未勾项 + 超期无活动"。');
} else {
  info(`有 ${grpPending.length} 组仍 pending，其中 ${odGroups.length} 组会被收起（降噪在这些组上生效）。`);
}
ok(true, 'T40 判据已对真实账本跑通（输入集大小见上）');

// ── 真正挂在面板上的那类：组已 done，组内却有没勾的项（"孤儿未决项"）──────────
console.log('\n=== ⑤ 用户真正看到的"陈旧未决"：组已 done 但组内还有未勾项 ===');
const orphanItems = [];
for (const { sid, c } of allConfirms) {
  if (c.status === 'pending') continue;
  const undecided = (c.items || []).filter((i) => !i.decided);
  if (undecided.length) orphanItems.push({ sid, id: c.id, status: c.status, n: undecided.length, total: (c.items || []).length, ageD: Math.floor((Date.now() - (Number(c.createdAt) || Date.now())) / DAY), title: String(c.title || '').slice(0, 46) });
}
orphanItems.sort((a, b) => b.ageD - a.ageD);
console.log(`  孤儿未决项所在组：**${orphanItems.length}** 组（占全部 ${allConfirms.length} 组的 ${(orphanItems.length / Math.max(allConfirms.length, 1) * 100).toFixed(0)}%）`);
for (const x of orphanItems.slice(0, 12)) console.log(`     ${x.id.padEnd(6)} ${String(x.ageD).padStart(3)}d  [${x.status}] ${x.n}/${x.total} 项未勾  ${x.title}`);
if (orphanItems.length > 12) console.log(`     … 另有 ${orphanItems.length - 12} 组`);
const totalOrphan = orphanItems.reduce((a, x) => a + x.n, 0);
console.log(`  未勾项合计：**${totalOrphan}** 项`);
info('gen16 的 T40 记事里只找到 4 个（`session-4c26` 一组）—— 本次全量量出的是上面的数。');
info('这**不是** T40 要治的病（T40 治"整组陈旧 pending"），是另一类，须分开处置。');

// ── 合成用例：钉死虚拟 now，构造与判定同源（修掉旧版的假红）────────────────────
console.log('\n=== ⑥ 逾期判据的合成用例（注入固定 now ⇒ 边界可判，不再差几毫秒）===');
{
  const NOW = 1_789_000_000_000;                       // 固定虚拟"现在"
  const mk = (id, ageDays, opts = {}) => ({
    id, title: id, status: 'pending', items: [],
    createdAt: opts.noStamp ? undefined : NOW - ageDays * DAY - (opts.plusMs || 0),
    updatedAt: opts.updDays === undefined ? undefined : NOW - opts.updDays * DAY,
  });
  const cases = [
    { c: mk('新项(0天)', 0), want: false },
    { c: mk('6天', 6), want: false },
    { c: mk('7天整', 7), want: false },                                  // 判据是 >7天 ⇒ 恰好 7 天不收起
    { c: mk('7天零1ms', 7, { plusMs: 1 }), want: true },                  // 刚越过 ⇒ 收起（边界另一侧）
    { c: mk('8天', 8), want: true },
    { c: mk('数月(120天)', 120), want: true },
    { c: mk('无时间戳', 999, { noStamp: true }), want: false },           // 保护 1：无戳不收起
    { c: mk('24天前建但今天刚回过', 24, { updDays: 0 }), want: false },   // 保护 2：按最后活动算
    { c: mk('24天前建但3天前动过', 24, { updDays: 3 }), want: false },
    { c: mk('24天前建且一直没动', 24), want: true },
  ];
  let pass = true;
  for (const t of cases) {
    const got = isOdAt(t.c, OVERDUE_DAYS, NOW);      // ← 与构造同源
    const good = got === t.want;
    if (!good) pass = false;
    console.log(`     ${good ? '✅' : '❌'} ${t.c.title.padEnd(22)} 判为逾期=${String(got).padEnd(5)} 期望=${t.want}`);
  }
  ok(pass, '逾期判据在边界上行为正确（>7天且期间无活动才收起）');
  const kept = cases.filter((t) => !isOdAt(t.c, OVERDUE_DAYS, NOW)).map((t) => t.c.title);
  ok(kept.includes('无时间戳') && kept.includes('7天整') && kept.includes('24天前建但今天刚回过'),
    '保护项仍留在主列表: ' + kept.join('、'));
}

console.log('\n' + (bad ? `❌ ${bad} 项失败` : '✅ 全部通过')
  + '\n   ⚠️ 注意读 §④：**判据本身对，但它的输入集恒为空** —— 本脚本"通过"不代表 T40 在降噪。');
process.exit(bad ? 1 : 0);

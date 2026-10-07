// _chk-ask-gate.mjs —— ask-gate（问询门控）的**回归自测 + 数据门禁**（gen27）
//
// 为什么必须有它：经验 131/133 —— **门禁建完不做反向自测，就只是"会亮绿的门禁"**。
// 本脚本回答三个问题：
//   ① **规则数据**真的能从 `00-DECISIONS.md` 的 ASK-GATE 块里解析出来吗？（解析不到 ⇒ 门控会 fail-open 变空气）
//   ② **判据方向对不对**：拿"已知该拦"与"已知该放行"两组样本喂进去，看结论是否符合预期；
//   ③ **配套纪律还在不在**：`user-profile.md` 有那条规则、`00-HANDOFF.md` 顶部指向账本。
//
// 用法：node _chk-ask-gate.mjs            # 干跑检查
//       node _chk-ask-gate.mjs --write    # 顺带把自测结果写进 _chk-ask-gate.json
//
// 🔴 2026-10-07 [gen30] 门控模块路径不再写死旧位置：改走 `_lib/_resolve-plugin-dir.mjs`。
//    旧写法写死 `profiles\node_modules\@dsh-local\ask-gate\gate-v1.js`；插件切成 bundle 之后
//    真正被 import 的是 bundle 那份 ⇒ 不修就变成"拿旧拷贝自测"（假绿）。
//    现在解析器判"哪一份是当前在用的"，并打印事实源。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolvePluginDir, describeDir, failFast } from './_lib/_resolve-plugin-dir.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const LEDGER = path.join(ROOT, '00-DECISIONS.md');
let R;
try {
  R = resolvePluginDir('ask-gate', { need: ['gate-v1.js'] });
} catch (error) {
  failFast(error, '问询门控**目录解析失败**（拒绝拿旧拷贝自测）');
}
const GATE = path.join(R.dir, 'gate-v1.js');

const results = [];
const ok = (name, pass, detail) => { results.push({ name, pass, detail }); };

console.log('=== ask-gate 回归自测 + 数据门禁 ===');
console.log(describeDir(R));

// ── ① 规则数据可解析 ─────────────────────────────────────────────────────────
let rules = null;
try {
  const md = fs.readFileSync(LEDGER, 'utf8');
  const b = md.indexOf('<!-- ASK-GATE-BEGIN -->');
  const e = md.indexOf('<!-- ASK-GATE-END -->');
  ok('账本里有 ASK-GATE 块', b >= 0 && e > b, `begin@${b} end@${e}`);
  const m = md.slice(b, e).match(/```json\s*([\s\S]*?)```/);
  rules = m ? JSON.parse(m[1]) : null;
  ok('机读 JSON 可解析', !!rules, rules ? `forbidden ${rules.forbidden.length} 条 / allowed ${rules.allowed.length} 条` : '解析失败');
  ok('ladder 四步齐全', rules && rules.ladder.length === 4, rules ? rules.ladder.join(' → ') : '-');
} catch (err) {
  ok('读账本/解析规则', false, String(err.message));
}

// ── ② 门控模块能真的被 import，且判据方向正确 ─────────────────────────────────
// ⚠️ 下面 `plugin.apply(ctx)` 会往**被测目录**写 `last-mount.json`（插件自报）。那是插件本体该写的文件，
//    **不是自测该写的**：里面记的是本测试进程的 pid，跑完就死。留着会污染"哪一份在用"的判据
//    （2026-10-07 实测踩到：跑一次本脚本就把旧位置自报的 pid 改成测试进程的 ⇒ 下一次解析会换目标）。
//    ⇒ 自测前后各快照一次，测完**逐字节还原**（原来有就写回 + 还原 mtime，原来没有就删掉）。
const RECEIPT = path.join(R.dir, 'last-mount.json');
const receiptBefore = fs.existsSync(RECEIPT) ? fs.readFileSync(RECEIPT) : null;
const receiptStat = receiptBefore === null ? null : fs.statSync(RECEIPT);
let sim = null;
try {
  const mod = await import(pathToFileURL(GATE).href);
  const plugin = mod.default;
  ok('门控模块可 import', !!plugin && typeof plugin.apply === 'function', plugin ? plugin.name : 'no default export');

  // 最小化 ctx：只实现 ctx.on，把 pre-execute 钩子抓出来
  let hook = null;
  const ctx = { on: (name, fn) => { if (name === 'tools/pre-execute') hook = fn; } };
  plugin.apply(ctx);
  ok('注册了 tools/pre-execute 钩子', typeof hook === 'function', typeof hook);

  // 每个用例用**独立 session id**，否则"每会话只拦一次"会把后面的用例全放过
  const call = async (sessionId, question) => {
    const exec = { name: 'ask_user_question', agent: { id: sessionId }, arguments: { questions: [{ id: 'q', question }] } };
    const next = async () => ({ kind: 'allow' });
    const d = await hook(exec, next);
    return d && d.kind === 'deny';
  };

  sim = {
    bad1: await call('t1', '你有没有上网查一下这个问题的现成方案？'),
    bad2: await call('t2', '这个幻觉 BGM 的问题还没解决吗？'),
    bad3: await call('t3', 'A 方案省 10 分钟 GPU、B 更贴台词，你要两害相权取哪个？'),
    bad4: await call('t4', '原文里这块年龄是怎么写的？要不要用少年态？'),
    good1: await call('t5', '这个交付版本要覆盖上册，是否同意？'),   // 不可逆 ⇒ 允许（但第一问仍被兜底拦）
    passthru: await (async () => {                                   // confirm_submit 不该被拦
      const exec = { name: 'confirm_submit', agent: { id: 't6' }, arguments: {} };
      const d = await hook(exec, async () => ({ kind: 'allow' }));
      return d && d.kind === 'deny';
    })(),
    second: await call('t5', '再问一次同一个会话（应当放行：每会话只拦一次）'),
  };
  ok('① 黑名单命中「你上网查」', sim.bad1 === true, String(sim.bad1));
  ok('① 黑名单命中「还没解决」', sim.bad2 === true, String(sim.bad2));
  ok('① 黑名单命中「两害相权」', sim.bad3 === true, String(sim.bad3));
  ok('① 黑名单命中「原文里怎么写」', sim.bad4 === true, String(sim.bad4));
  ok('③ 兜底门：会话第一问一律拦', sim.good1 === true, String(sim.good1));
  ok('不拦 confirm_submit（用户要的成批渠道）', sim.passthru === false, String(sim.passthru));
  ok('每会话只拦一次（第二次放行）', sim.second === false, String(sim.second));
} catch (err) {
  ok('门控自测', false, String(err.message));
}
// 还原自测写出来的自报（只在真的被改动时才写回，免得白动 mtime）
{
  const now = fs.existsSync(RECEIPT) ? fs.readFileSync(RECEIPT) : null;
  if (receiptBefore === null) {
    if (now !== null) { fs.unlinkSync(RECEIPT); console.log(`🧹 清掉自测写出的自报（原本没有这个文件）：${RECEIPT}`); }
  } else if (now === null || !now.equals(receiptBefore)) {
    fs.writeFileSync(RECEIPT, receiptBefore);
    fs.utimesSync(RECEIPT, receiptStat.atime, receiptStat.mtime);
    console.log(`🧹 还原被自测改写的自报（逐字节 + mtime）：${RECEIPT}`);
  }
}

// ── ③ 配套纪律在位 ───────────────────────────────────────────────────────────
try {
  const prof = fs.readFileSync('D:/dsh/output/experience/user-profile.md', 'utf8');
  ok('user-profile 有「先穷尽，再提问」', /先穷尽，再提问/.test(prof), '');
} catch (err) { ok('读 user-profile', false, String(err.message)); }
try {
  const ho = fs.readFileSync(path.join(ROOT, '00-HANDOFF.md'), 'utf8');
  ok('交接单顶部指向 00-DECISIONS.md', ho.slice(0, 2000).includes('00-DECISIONS.md'), '');
} catch (err) { ok('读交接单', false, String(err.message)); }

// ── 报告 ─────────────────────────────────────────────────────────────────────
let bad = 0;
for (const r of results) {
  if (!r.pass) bad++;
  console.log(`${r.pass ? '✅' : '❌'} ${r.name}${r.detail ? '  —— ' + r.detail : ''}`);
}
console.log(`\n${results.length} 项检查，未过 ${bad} 项`);
console.log(bad ? '结论：❌ 门控还不算可信（数据缺失或判据方向错）' : '结论：✅ 门控数据可解析、判据方向正确、配套纪律在位');

if (process.argv.includes('--write')) {
  fs.writeFileSync(path.join(ROOT, '_chk-ask-gate.json'),
    JSON.stringify({ at: new Date().toISOString(), results }, null, 1), 'utf8');
  console.log('→ _chk-ask-gate.json');
}
process.exit(bad ? 1 : 0);

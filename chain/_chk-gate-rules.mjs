#!/usr/bin/env node
/**
 * _chk-gate-rules.mjs —— **门控规则数据的完整性门禁**（2026-09-13 gen18 建）
 *
 * ## 为什么要有它（本项目教训，第 91 / 99 条）
 * 「**建了门禁 ≠ 门禁在跑**」，同理「**写了规则 ≠ 规则还对着东西**」：
 *   · `rules.json` 里若某册被改名/搬走，branch 门会静默失效（插件是 fail-open 的，不会报错）；
 *   · 规则里若少写 `verified`（没实证），它就变成一条"凭印象的判据"，早晚误报；
 *   · 引用的经验规则号若在册子里不存在，溯源就断了（改册子的人不会知道门控在引用它）。
 * 这三件事**都不报错**，只能靠机器查。本脚本就是那把尺子。
 *
 * 用法：node _chk-gate-rules.mjs            # 校验（任一不过 = 非零退出）
 *       node _chk-gate-rules.mjs --json     # 只输出机器可读结论
 *
 * ## 🔴 2026-10-07 [gen30] rules.json 不再写死旧路径（这里原来在**假绿**）
 * 旧写法把 `rules.json` 写死成 `profiles\node_modules\@dsh-local\cost-gate\rules.json`。
 * 插件切成 bundle 之后，**真正被读的是 bundle 那份**，而本脚本还在校验旧拷贝 ——
 * 这是最贵的一种病：**看着绿，其实没在校验真的那份**（本项目元规则 4：假红与假绿同样有害）。
 * 现在：目录由 `_lib/_resolve-plugin-dir.mjs` 判"哪一份是当前在用的"，
 * 并把「事实源 + sha256」打出来 —— 谁都能核"它读的到底是哪一份"。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolvePluginDir, describeDir, failFast, fileFacts, SELF_REL } from './_lib/_resolve-plugin-dir.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const JSON_ONLY = process.argv.includes('--json');
let R;
try {
  R = resolvePluginDir('cost-gate', { need: ['rules.json'] });
} catch (error) {
  failFast(error, '门控规则门禁**目录解析失败**（拒绝拿旧拷贝冒充校验对象）');
}
const RULES = path.join(R.dir, 'rules.json');
const RECEIPT = path.join(ROOT, '.skills-read.json');
const rows = [];
const ok = (name, extra) => rows.push({ ok: true, name, extra });
const bad = (name, extra) => rows.push({ ok: false, name, extra });
const say = (s) => { if (!JSON_ONLY) console.log(s); };

const RULES_FACTS = fileFacts(RULES);
say(`\n=== 门控规则数据门禁 · ${RULES} ===`);
say(describeDir(R));
say(`  · 事实源 sha256=${String(RULES_FACTS.sha256).slice(0, 12)} mtime=${RULES_FACTS.mtime} size=${RULES_FACTS.size}`);

/**
 * ── ⓪ 🔴 2026-10 gen33（P0-4）：**同族副本一致性**（本条治的是一类假绿）
 *
 * ## 病（审计实测）
 * 全库有 **3 份** `cost-gate/rules.json`：① live（正在被插件读的那份，`_resolve-plugin-dir` 解析出来的）
 * ② `kit/plugins/cost-gate/rules.json` ③ `kit/packages/n2v-kit/plugins/cost-gate/rules.json`。
 * 本脚本**只校验 ①**（这是 gen30 修对的部分），**从不比对三者是否同源** ⇒
 * 实测 ① 比 ②③ 多一条 `exp:script-adapt` 映射（54,371 B vs 50,735 B）而门禁照绿：
 * **谁从 ②③ 拷回去，就会把 live 上的修复覆盖掉**，而且没有任何东西会报错。
 * 这与 `sync.mjs` 记的那次事故同源（"同一套东西存在两份 ⇒ 改动静默失效"）。
 *
 * ⚠️ 判据只做"**逐字节相同**"，**不说哪边对**：方向要人判（本仓纪律：`"哪边新" ≠ "哪边对"`，
 *   同步器默认只报不改）。要同步就显式跑 `sync.mjs --go --dir <方向> --only plugins`。
 */
const RULE_COPIES = [];
/**
 * kit 仓根（含 `plugins/cost-gate/rules.json` 与 `skills/` 的那一级）。
 * 🔴 **不能按脚本位置猜**：本脚本同时存在于仓内 `chain/` 与项目根（由 `sync.mjs` 铺下来），
 *   从项目里跑时 `ROOT/..` 是**项目目录**，`plugins/` 根本不在那儿 ⇒
 *   第一版就是"路径不存在 ⇒ 跳过 ⇒ 报绿"（反测当场抓到，属本仓最贵的一类假绿）。
 * 顺序：env `N2V_KIT_DIR`（沿用 `sync.mjs` 的 `N2V_KIT_DIR` 约定）→ 从 ROOT 上溯找标记 → 找不到就**明说测不到**。
 */
const findKitRoot = () => {
  const marks = ['kit.ps1', 'sync.mjs', path.join('plugins', 'cost-gate', 'rules.json'), 'experience'];
  const tried = [];
  const cands = [];
  if (process.env.N2V_KIT_DIR) cands.push(path.resolve(process.env.N2V_KIT_DIR));
  let d = ROOT;
  for (let i = 0; i < 8; i++) { cands.push(d); const up = path.dirname(d); if (up === d) break; d = up }
  for (const c of cands) {
    tried.push(c);
    if (marks.every((m) => fs.existsSync(path.join(c, m)))) return { root: c, tried };
  }
  return { root: null, tried };
};
const KITQ = findKitRoot();
const KIT_ROOT = KITQ.root;
// 判据分层（本仓纪律：**假红与假绿同样有害**，元规则 4）：
//   「找不到 kit 仓根」这件事，在本脚本的两种宿主里含义不同 ——
//   · **仓内 `kit/chain/`**：链就长在仓里 ⇒ 找不到副本 = **真坏事** ⇒ 硬红；
//   · **项目侧的 `chain/`**（由 `sync.mjs` 铺下来）：项目与仓相隔 `D:\dsh` 两级、结构上就上溯不到
//     ⇒ **环境事实** ⇒ 只报"⏭ 未测"并给出"到仓内跑"的命令，**不硬红**（否则就是造新假红）。
//   ⚠️ 第一版这里写成 `path.resolve(KIT_ROOT || '')` —— `path.resolve('')` 会解析成 **cwd**，
//     于是在项目里跑时被误判成"仓内"、报了假红（反测当场抓到）。⇒ 必须用**明确的宿主标记**，不要靠路径算术。
const HOST_IN_KIT = fs.existsSync(path.join(ROOT, 'MANIFEST.txt')) && fs.existsSync(path.join(ROOT, '_lib'));
if (KIT_ROOT) {
  RULE_COPIES.push(path.join(KIT_ROOT, 'plugins', 'cost-gate', 'rules.json'));
  RULE_COPIES.push(path.join(KIT_ROOT, 'packages', 'n2v-kit', 'plugins', 'cost-gate', 'rules.json'));
} else if (HOST_IN_KIT) {
  bad('同族副本一致性可比对', `本脚本在仓内跑（${ROOT}）却找不到仓根（已试 ${KITQ.tried.slice(0, 3).join(' ; ')} …）⇒ 仓结构坏了`);
} else {
  say(`  ⏭ 同族副本一致性：**未测**（${ROOT} 是项目侧宿主，上溯不到仓根 —— 属环境事实，不是失败）`);
  say(`     要测请到仓内跑：\`cd D:/dsh/n2v-kit/chain && node _chk-gate-rules.mjs\`，或设 env N2V_KIT_DIR=<仓根>`);
}
{
  const mine = String(RULES_FACTS.sha256);
  let compared = 0;
  for (const copy of RULE_COPIES) {
    if (path.resolve(copy) === path.resolve(RULES)) continue;   // 正好就是事实源那份
    if (!fs.existsSync(copy)) {
      bad(`副本存在 · ${path.relative(KIT_ROOT || ROOT, copy)}`, '声明要比对但文件不存在 ⇒ 不许静默跳过（判据取不到事实就是错）');
      continue;
    }
    const f = fileFacts(copy);
    compared++;
    if (String(f.sha256) === mine) ok(`副本与事实源逐字节相同 · ${path.relative(KIT_ROOT, copy)}（${f.size} B）`);
    else bad(`副本与事实源**不同源** · ${path.relative(KIT_ROOT, copy)}`,
      `事实源 ${mine.slice(0, 12)}/${RULES_FACTS.size} B ≠ 副本 ${String(f.sha256).slice(0, 12)}/${f.size} B`
      + ' ⇒ 谁把它拷回 live 就会覆盖掉事实源上的改动（本仓有过同族事故）');
  }
  if (compared) say(`  · 已比对 ${compared} 份同族副本（kit 根 ${KIT_ROOT}；逐字节，方向需人判，本门禁只报不改）`);
}

let doc;
try {
  doc = JSON.parse(fs.readFileSync(RULES, 'utf8').replace(/^\uFEFF/, ''));
  ok('rules.json 严格解析通过（含 BOM 容忍）');
} catch (error) {
  bad('rules.json 严格解析通过', String(error.message));
  report();
}

// ── ① dispatch：门① 的工具集与旋钮（都是数据 ⇒ 改它不必重启）──────────────
const dsp = doc.dispatch;
if (dsp === undefined || dsp === null || typeof dsp !== 'object') {
  bad('dispatch 段存在（门① 的工具集/窗口/上限/内存阈值都是数据）');
} else {
  const tl = Array.isArray(dsp.tools) ? dsp.tools.filter((t) => typeof t === 'string' && t !== '') : [];
  if (tl.length > 0) ok(`dispatch.tools 是非空字符串数组（${tl.length} 个：${tl.join(',')}）`);
  else bad('dispatch.tools 是非空字符串数组', JSON.stringify(dsp.tools));
  for (const k of ['quietMs', 'maxDenies']) {
    if (Number(dsp[k]) > 0) ok(`dispatch.${k} 是正数`, String(dsp[k]));
    else bad(`dispatch.${k} 是正数`, String(dsp[k]));
  }
  if (Number(dsp.minFreeGb) >= 0) ok('dispatch.minFreeGb ≥ 0', String(dsp.minFreeGb));
  else bad('dispatch.minFreeGb ≥ 0', String(dsp.minFreeGb));
  // 把 workflow/ralph（锚点 4 明禁的扇出路径）纳进来时，必须写明理由 —— 否则将来没人知道为什么
  const hasFanout = tl.includes('workflow') || tl.includes('ralph');
  if (hasFanout && (typeof dsp.toolsWhy !== 'string' || dsp.toolsWhy === '')) bad('dispatch.tools 含 workflow/ralph 时必须写 toolsWhy（说明为什么算扇出路径）');
  else ok('dispatch.tools 的纳入理由已写（toolsWhy）');
}

// ── ② contextBomb ────────────────────────────────────────────────────────────
const bomb = doc.contextBomb;
if (bomb === undefined || bomb === null || typeof bomb !== 'object') {
  bad('contextBomb 段存在');
} else {
  ok('contextBomb 段存在');
  const n = Number(bomb.minBytes);
  if (Number.isFinite(n) && n > 0) ok('contextBomb.minBytes 是正数', `${n} B`);
  else bad('contextBomb.minBytes 是正数', String(bomb.minBytes));
  const pats = Array.isArray(bomb.namePatterns) ? bomb.namePatterns : [];
  let allRe = true;
  for (const p of pats) { try { new RegExp(String(p)); } catch { allRe = false; bad('namePatterns 正则可编译', String(p)); } }
  if (allRe) ok(`namePatterns 全部可编译（${pats.length} 条）`);
  // heavyNames：重型账本名（能测到大小按 minBytes 判；测不到就拦）
  const heavy = bomb.heavyNames;
  if (heavy !== undefined && heavy !== null) {
    const hp = Array.isArray(heavy.patterns) ? heavy.patterns : [];
    let okH = true;
    for (const p of hp) { try { new RegExp(String(p)); } catch { okH = false; bad('heavyNames 正则可编译', String(p)); } }
    if (okH) ok(`heavyNames 全部可编译（${hp.length} 条，阈值 ${heavy.minBytes} B）`);
    if (!(Number(heavy.minBytes) > 0)) bad('heavyNames.minBytes 是正数', String(heavy.minBytes));
    if (typeof heavy.why !== 'string' || heavy.why === '') bad('heavyNames 带"为什么是这些名字"的说明');
  }
  if (typeof bomb.minBytesWhy !== 'string' || bomb.minBytesWhy === '') bad('阈值带"为什么是这个数"的说明（校准依据）');
  else ok('阈值带"为什么是这个数"的说明（校准依据）');
}

// ── ② pitfalls：每条都必须能被机器匹配、且有实证 ──────────────────────────────
const pitfalls = Array.isArray(doc.pitfalls) ? doc.pitfalls : [];
const ids = new Set();
for (const p of pitfalls) {
  const id = String(p?.id ?? '(无 id)');
  if (ids.has(id)) bad(`pitfall id 唯一：${id}`, '重复');
  ids.add(id);
  const matchers = ['match', 'pathMatch', 'textMatch', 'allMatch'].filter((k) => p?.[k] !== undefined);
  if (matchers.length === 0) bad(`pitfall ${id} 至少有一个匹配条件`);
  let re = true;
  for (const k of ['match', 'pathMatch', 'textMatch', 'notMatch']) {
    if (p?.[k] === undefined) continue;
    try { new RegExp(String(p[k])); } catch { re = false; bad(`pitfall ${id} 的 ${k} 正则可编译`, String(p[k])); }
  }
  if (Array.isArray(p?.allMatch)) for (const s of p.allMatch) { try { new RegExp(String(s)); } catch { re = false; bad(`pitfall ${id} 的 allMatch 正则可编译`, String(s)); } }
  if (re && matchers.length > 0) ok(`pitfall ${id} 可匹配（${matchers.join(' + ')}）`);
  for (const field of ['title', 'why', 'fix', 'rule', 'source', 'verified']) {
    if (typeof p?.[field] !== 'string' || p[field] === '') bad(`pitfall ${id} 有 ${field}（没实证/没修法的规则不许进）`);
  }
  // 引用的经验规则号，必须真的在来源册里（溯源不许断）
  const num = /^\d+$/.test(String(p?.rule ?? '')) ? String(p.rule) : null;
  const srcFile = String(p?.source ?? '').match(/by-scene\/([a-z-]+\.md)/);
  if (num !== null && srcFile !== null) {
    const f = path.join('D:/dsh/output/experience/by-scene', srcFile[1]);
    if (!fs.existsSync(f)) bad(`pitfall ${id} 的来源册存在`, f);
    else {
      const t = fs.readFileSync(f, 'utf8');
      // ⚠️ 规则号在册子里有两种写法：列表式 `39. **…` 与标题式 `## 101. **…`（后期追加的规则多为标题式）
      //    —— 判据必须容两种，否则会假红（本项目第 99 条教训）。
      if (new RegExp(`^(?:#{1,6}\\s*)?${num}\\.\\s`, 'm').test(t)) ok(`pitfall ${id} 引用的规则 ${num} 在 ${srcFile[1]} 里确实存在`);
      else bad(`pitfall ${id} 引用的规则 ${num} 在 ${srcFile[1]} 里存在`, '册子里找不到该规则号（列表式或标题式都没找到）');
    }
  }
}

// ── ③ branches：每个映射指向的那一册必须真的在磁盘上 ─────────────────────────
const br = doc.branches;
if (br === undefined || br === null || typeof br !== 'object') {
  bad('branches 段存在');
} else {
  ok('branches 段存在', `mode=${br.mode}`);
  if (br.mode !== 'warn' && br.mode !== 'deny') bad('branches.mode 只能是 warn / deny', String(br.mode));
  else ok(`branches.mode 合法（${br.mode}）`);
  const roots = br.roots ?? {};
  const maps = Array.isArray(br.maps) ? br.maps : [];
  const seen = new Set();
  for (const m of maps) {
    const id = `${m?.where}:${m?.key}`;
    if (seen.has(id)) bad(`branch ${id} 唯一`, '重复');
    seen.add(id);
    const root = roots[m?.where];
    if (typeof root !== 'string' || root === '') { bad(`branch ${id} 的 where 在 roots 里有定义`, String(m?.where)); continue; }
    const manual = path.join(root, String(m?.manual ?? ''));
    if (fs.existsSync(manual)) ok(`branch ${id} → ${m.manual} 在位`);
    else bad(`branch ${id} → ${m.manual} **不在磁盘上**`, manual);
    try { new RegExp(String(m?.pathMatch ?? '')); } catch { bad(`branch ${id} 的 pathMatch 可编译`, String(m?.pathMatch)); }
    if (m?.pathMatch === '$^' || m?.pathMatch === undefined) bad(`branch ${id} 有 pathMatch`);
  }
  ok(`branch 映射共 ${maps.length} 条（n2v ${maps.filter(x => x.where === 'n2v').length} ／ stv ${maps.filter(x => x.where === 'stv').length} ／ exp ${maps.filter(x => x.where === 'exp').length}）`);
  // 两个技能都要有 _skill-for.mjs（branch 的读册命令靠它）
  // 两个技能都要有 _skill-for.mjs（branch 的读册命令靠它）；非技能根（exp/proj）不查
  for (const [k, r] of Object.entries(roots)) {
    if (!fs.existsSync(path.join(String(r), 'stages'))) continue;
    const tool = path.join(String(r), 'tools', '_skill-for.mjs');
    if (fs.existsSync(tool)) ok(`技能 ${k} 的 _skill-for.mjs 在位`);
    else bad(`技能 ${k} 的 _skill-for.mjs 在位`, tool);
  }
}

// ── ④ notGateable：故意不机检的清单（防止误以为全覆盖）────────────────────────
const ng = doc.notGateable;
if (ng === undefined || ng === null || typeof ng !== 'object' || !Array.isArray(ng.items)) {
  bad('notGateable 段存在且是清单（写清"哪些坑故意不机检"）');
} else {
  let okShape = true;
  for (const it of ng.items) {
    if (typeof it?.rule !== 'string' || typeof it?.what !== 'string' || typeof it?.why !== 'string') {
      okShape = false; bad('notGateable 每项都有 rule/what/why', JSON.stringify(it));
    }
  }
  if (okShape) ok(`notGateable 清单完整（${ng.items.length} 条故意不机检）`);
  if (typeof ng.note !== 'string' || ng.note === '') bad('notGateable 带说明（为什么不做成门控）');
  else ok('notGateable 带说明（为什么不做成门控）');
}

// ── ⑤ coverage：磁盘上每一本手册都必须声明它归哪道门（防止"悄悄裸奔"）──────────
{
  const cov = br?.coverage;
  const roots = (br !== null && typeof br === 'object' && br.roots !== null && typeof br.roots === 'object') ? br.roots : {};
  if (cov === undefined || !Array.isArray(cov.items)) {
    bad('coverage 覆盖面声明存在（每本手册都要声明归哪道门）');
  } else {
    ok(`coverage 声明存在（${cov.items.length} 条）`);
    // 磁盘真相：两个技能的 stages + 经验 by-scene + 经验根层
    const disk = new Set();
    for (const [k, r] of Object.entries(roots)) {
      const dir = k === 'exp' ? String(r) : path.join(String(r), 'stages');
      if (!fs.existsSync(dir)) continue;
      for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.md'))) {
        disk.add(k === 'exp' ? `exp/${f}` : `${k}/${f}`);
      }
    }
    const bsDir = path.join(String(roots.exp ?? ''), 'by-scene');
    if (fs.existsSync(bsDir)) for (const f of fs.readdirSync(bsDir).filter((x) => x.endsWith('.md'))) disk.add(`exp/by-scene/${f}`);
    // 项目自己的经验仓库（旁支 C）：也要逐本声明
    const projExp = path.join(String(roots.proj ?? ''), 'experience');
    if (fs.existsSync(projExp)) for (const f of fs.readdirSync(projExp).filter((x) => x.endsWith('.md'))) disk.add(`proj/experience/${f}`);
    const declared = new Set(cov.items.map((i) => String(i.f)));
    const missing = [...disk].filter((f) => !declared.has(f));
    if (missing.length === 0) ok(`磁盘上 ${disk.size} 本手册**全部**已声明（无裸奔）`);
    else bad('每本手册都已声明', `未声明：${missing.join(', ')}`);
    const stale = [...declared].filter((f) => !disk.has(f));
    if (stale.length > 0) bad('声明里没有已不存在的旧手册', stale.join(', '));
    // 逐条验证"声明的方式确实有依据"
    const maps = Array.isArray(br.maps) ? br.maps : [];
    const mapKeys = new Set(maps.map((m) => `${m.where}/${String(m.manual ?? '').replace(/^stages\//, '')}`));
    const readPats = [...(bomb?.namePatterns ?? []), ...((bomb?.heavyNames?.patterns) ?? [])];
    let receipt = null;
    try { receipt = JSON.parse(fs.readFileSync(RECEIPT, 'utf8').replace(/^\uFEFF/, '')); } catch { receipt = null; }
    const receiptPaths = receipt === null ? [] : [...Object.values(receipt.skills ?? {}), ...Object.values(receipt.repos ?? {})].map((x) => String(x?.path ?? '').toLowerCase());
    let backBad = 0;
    for (const it of cov.items) {
      const f = String(it.f); const s = String(it.s);
      if (s === 'branch') {
        if (!mapKeys.has(f)) { bad(`coverage: ${f} 声明为 branch，但 maps 里没有对应条目`); backBad++; }
      } else if (s === 'read') {
        const base = f.split('/').pop();
        if (!readPats.some((p) => { try { return new RegExp(String(p)).test(base); } catch { return false; } })) { bad(`coverage: ${f} 声明为 read，但没命中 namePatterns/heavyNames`); backBad++; }
      } else if (s === 'receipt') {
        if (!receiptPaths.some((p) => p.endsWith(f.replace(/^exp\//, '').toLowerCase()))) { bad(`coverage: ${f} 声明为 receipt，但 .skills-read.json 里没有它`); backBad++; }
      } else if (s === 'noTrigger' || s === 'other') {
        if (typeof it.why !== 'string' || it.why === '') { bad(`coverage: ${f} 声明为 ${s}，必须写清 why`); backBad++; }
      } else bad(`coverage: ${f} 的 s 非法（${s}）`);
    }
    if (backBad === 0) ok('每条声明的依据都成立（branch↔maps ／ read↔名单 ／ receipt↔回执 ／ noTrigger・other↔有理由）');
    const byS = {};
    for (const it of cov.items) byS[it.s] = (byS[it.s] ?? 0) + 1;
    ok('覆盖面按门分布', JSON.stringify(byS));
  }
}

// ── ⑥ kit/chain 镜像：同族脚本**不许两套**（本项目刚踩过 _stop-watchers.ps1 ↔ kit.ps1 的漂移）──
//   范围＝"引用了共享解析器的那些脚本"＋解析器本身（**机械可推**，不手维护名单 —— 手维护的名单必然漂移）。
//   判据分两档，故意不一样（免得变成"误报多的门禁"，经验 91）：
//     · **两边都有** ⇒ 必须**逐字节相同**（硬）。这才是真事故：chain 里躺着旧版，
//       谁"从 chain 拷回去"就把假红/假绿带回来了（本次任务就是这么来的）。
//     · **只有项目有** ⇒ 只提示，不报红。chain 的成员是**人工按类别筛过**的（`_t30-chain.mjs` / MANIFEST.txt），
//       一次性工具（`_t29-audit.mjs` / `_rules-json-add-volumes.mjs`）本来就不进 chain —— 它们**不在**没关系。
//     · 解析器本身**必须两边都有**（硬）：5 个 chain 副本都要 import 它，缺了 chain 拷回去直接跑不起来。
{
  const CHAIN = process.env.N2V_CHAIN_DIR || 'D:\\dsh\\n2v-kit\\chain';
  const SELF_REL_NATIVE = SELF_REL.replace(/\//g, path.sep);
  if (!fs.existsSync(CHAIN)) {
    ok('kit/chain 镜像一致性（跳过：chain 不在本机）', CHAIN);
  } else {
    const family = fs.readdirSync(ROOT, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.mjs'))
      .map((e) => e.name)
      .filter((n) => {
        try { return fs.readFileSync(path.join(ROOT, n), 'utf8').includes(SELF_REL) } catch { return false }
      });
    const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
    const shared = [];      // 两边都有 ⇒ 必须一致
    const onlyProj = [];    // 只有项目有 ⇒ 只提示
    const drifted = [];
    for (const f of family) {
      const b = path.join(CHAIN, f);
      if (!fs.existsSync(b)) { onlyProj.push(f); continue }
      shared.push(f);
      if (sha(path.join(ROOT, f)) !== sha(b)) drifted.push(f);
    }
    const selfChain = path.join(CHAIN, SELF_REL_NATIVE);
    const selfOk = fs.existsSync(path.join(ROOT, SELF_REL_NATIVE)) && fs.existsSync(selfChain)
      && sha(path.join(ROOT, SELF_REL_NATIVE)) === sha(selfChain);
    if (!selfOk) {
      bad('共享解析器两处都在且逐字节相同', `${SELF_REL} ⇒ chain 那份缺失或不同：chain 里的 5 个门禁副本 import 它，缺了从 chain 拷回去直接跑不起来`);
    } else if (drifted.length > 0) {
      bad('kit/chain 镜像逐字节一致（两套逻辑已漂移）',
        `两边不同：${drifted.join(', ')} ⇒ 改了项目那份就必须同步 chain（否则"从 chain 拷回去"会把旧版带回来）`);
    } else {
      ok(`kit/chain 镜像一致（${shared.length} 个同族脚本 + 解析器，逐字节相同）`,
        onlyProj.length > 0 ? `不在 chain（一次性工具，正常）：${onlyProj.join(', ')}` : shared.join(', '));
    }
  }
}

report();

function report() {
  if (JSON_ONLY) {
    console.log(JSON.stringify({ pass: rows.filter(r => r.ok).length, fail: rows.filter(r => !r.ok).length, rows }, null, 2));
  } else {
    for (const r of rows) console.log(`  ${r.ok ? '✅' : '❌'} ${r.name}${r.extra === undefined ? '' : ' — ' + r.extra}`);
    const f = rows.filter(r => !r.ok);
    console.log(`\n结果：${rows.length - f.length}/${rows.length} 通过`);
    if (f.length > 0) console.log('失败项：' + f.map(r => r.name).join(' ｜ '));
  }
  process.exit(rows.some(r => !r.ok) ? 1 : 0);
}

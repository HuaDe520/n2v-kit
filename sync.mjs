#!/usr/bin/env node
/**
 * sync.mjs —— **一套源码 → 多处部署**的同步器（方向感知 · 默认只报不改）
 *
 * ## 为什么必须有它（2026-10-07 gen30 实测查实的"双份漂移"）
 * 本机这套工具链有**三对同源文件**，而**没有任何同步机制或门禁**：
 * | 源 | 副本 | 实测 |
 * |---|---|---|
 * | `kit/skills/*` | `%USERPROFILE%\.agents\skills\*` | 修了仓里的 `novel-to-video/SKILL.md`，**部署那份还是 09-13 的**（17815 B vs 16587 B）⇒ **agent 读到的仍是错的** |
 * | `kit/chain/*` | `<项目>\_*` | 见下：**这次差点被"盲同步"毁掉一个修复** |
 * | `kit/experience/*` | `D:\dsh\output\experience\*` | 当前逐字节相同，但没有东西保证它一直相同 |
 *
 * ## 🔴🔴 最重要的一条：**"仓是真相"这个假设是错的**
 * 第一版写成"单向 kit → 项目，源永远对"。第一次 `--check` 就抓到反例：
 *   · `chain/_vid-batch.mjs` 10380 B / mtime **09-14**
 *   · 项目 `_vid-batch.mjs`  18011 B / mtime **10-07**（含 gen29 新加的"帧数/字段契约预检"，治 ComfyUI 挂起）
 * ⇒ **项目那份才是新的**。若按第一版跑 `--go`，会把**治挂起的那段代码直接覆盖掉**，
 *   而且覆盖完打印"✅ 已同步 N 个"—— 又一个"看起来成功其实变坏"。
 * ⇒ 修正后的纪律（与 SYSTEM-REVIEW §8.2「上游指令与现场证据冲突 ⇒ 以证据为准」同源）：
 *   ① **默认只报不改**；
 *   ② 报的时候**必须说清哪边新**（按 mtime，并提示"新"不等于"对"）；
 *   ③ 真要改，**必须显式给方向** `--dir kit2proj|proj2kit`；
 *   ④ 目标比源**新**时，除非 `--force`，**拒绝覆盖**（这是唯一会毁掉修复的方向）。
 *
 * ## 用法
 *   node sync.mjs --check                                   # 只报漂移 + 哪边新（门禁用的就是它）
 *   node sync.mjs --go --dir kit2proj  --only skills        # 技能仓 → 部署
 *   node sync.mjs --go --dir proj2kit  --only chain         # 项目修好的机器 → 收回仓里
 *   node sync.mjs --check --json
 * 环境变量：N2V_KIT_DIR / N2V_SKILLS_DIR / N2V_EXP_DIR
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const KIT = process.env.N2V_KIT_DIR || path.dirname(fileURLToPath(import.meta.url));
const GO = process.argv.includes('--go');
const JSON_OUT = process.argv.includes('--json');
const FORCE = process.argv.includes('--force');
const oi = process.argv.indexOf('--only');
const ONLY = oi >= 0 ? process.argv[oi + 1] : null;
const di = process.argv.indexOf('--dir');
const DIR = di >= 0 ? process.argv[di + 1] : null;
const pi = process.argv.indexOf('--project');
const PROJECT = pi >= 0 ? process.argv[pi + 1] : 'D:\\dsh\\n2v-projects\\高武万族我在模拟中飞升未来';
const SKILLS_DST = process.env.N2V_SKILLS_DIR || path.join(process.env.USERPROFILE || 'C:\\Users\\Administrator', '.agents', 'skills');
const EXP_DST = process.env.N2V_EXP_DIR || 'D:\\dsh\\output\\experience';

if (GO && !DIR) {
  console.error('❌ --go 必须显式给方向：--dir kit2proj 或 --dir proj2kit');
  console.error('   理由：这两边**都可能是新的**（实测链上就有一例：项目里的 _vid-batch.mjs 比仓里新）。');
  process.exit(2);
}

const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
// 只在仓里、不下发到项目的（附理由）：
//   MANIFEST.txt  = chain 自己的清单/索引（项目不需要）
//   _watchdog.mjs = 看门狗从 kit 跑（kit.ps1 管它），项目根不需要副本
//   ⚠️ 2026-10-07 实测教训：`_mk-batch-ep01-v7.mjs` **原本也在排除表里，但它其实是项目侧机器**
//      —— 排除它会让项目少一个文件，而 `git status` 只显示"删除"，看起来像有人手滑。
//      ⇒ 排除表只放**真的不该下发**的；"不确定"就不排除（多下发一个文件不会坏事，少一个会）。
const KIT_ONLY = /^(MANIFEST\.txt|_watchdog\.mjs|_t30b-rules-declare\.mjs)$/;
// 🔴 运行态文件**两边都不该镜像**：
//   `last-mount.json` 是插件在 `apply()` 时**自写**的（里面是**当时那个进程的 pid**）。
//   实测：gen29 的 bootstrap 把它当普通文件抄进了 `kit/plugins/*`，
//   于是"仓里那份"带着**早就死掉的 pid** —— 镜像它等于把死自报传播到每个副本。
//   ⇒ 判据永远排除它（谁需要它谁自己挂载时写）。
const RUNTIME_SKIP = /(^|\/)(last-mount\.json|rules\.json\.bak|.*\.bak-.*)$/;

function walkFiles(dir, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'archive'].includes(e.name)) continue;
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) out.push(...walkFiles(path.join(dir, e.name), r));
    else out.push(r);
  }
  return out;
}

function compare(srcRoot, dstRoot, label, skip) {
  const rows = [];
  if (!fs.existsSync(srcRoot)) return { label, srcRoot, dstRoot, err: '源目录不存在', rows };
  for (const rel of walkFiles(srcRoot)) {
    if (skip && skip.test(rel)) continue;
    const a = path.join(srcRoot, rel), b = path.join(dstRoot, rel);
    const hasA = fs.existsSync(a), hasB = fs.existsSync(b);
    if (!hasB) { rows.push({ rel, state: hasA ? 'dst-missing' : 'both-missing', srcM: hasA ? fs.statSync(a).mtimeMs : null, dstM: null }); continue }
    const same = hasA && sha(a) === sha(b);
    rows.push({
      rel, state: same ? 'same' : 'diff',
      srcM: hasA ? fs.statSync(a).mtimeMs : null,
      dstM: fs.statSync(b).mtimeMs,
    });
  }
  return { label, srcRoot, dstRoot, err: null, rows };
}

const targets = [];
if (!ONLY || ONLY === 'skills') {
  for (const sk of fs.readdirSync(path.join(KIT, 'skills'), { withFileTypes: true })) {
    if (sk.isDirectory()) targets.push({ src: path.join(KIT, 'skills', sk.name), dst: path.join(SKILLS_DST, sk.name), label: 'skills/' + sk.name });
  }
}
if (!ONLY || ONLY === 'chain') targets.push({ src: path.join(KIT, 'chain'), dst: PROJECT, label: 'chain~' + path.basename(PROJECT), skip: KIT_ONLY });
if (!ONLY || ONLY === 'plugins') {
  // 🔴 第四对同源（2026-10-07 gen30 补）：`kit/plugins/*` ↔ ① profile 里的**活插件目录**
  //    ② bundle 内的拷贝。实测发现 kit 那份 `rules.json` **落后活的那份 9 KB**
  //    （活的那份含 gen29 下沉 9 条 pitfalls 时加的 `parked.to/why` 注解）。
  //    ⚠️ 副本目录里还有**运行态文件**（`last-mount.json` / `rules.json.bak-*`），
  //       它们只存在于副本侧 ⇒ 本工具只报"源有而副本缺/不同"，**不管副本多出来的**（那是正常的）。
  const LEGACY = process.env.N2V_PLUGIN_LEGACY_ROOT
    || path.join(process.env.DSH_HOME || 'C:\\Users\\Administrator\\.dsh', 'profiles', 'node_modules', '@dsh-local');
  const BUNDLE = path.join(process.env.DSH_HOME || 'C:\\Users\\Administrator\\.dsh',
    'profiles', 'web', 'node_modules', '@dsh-local', 'n2v-kit', 'plugins');
  for (const pl of fs.readdirSync(path.join(KIT, 'plugins'), { withFileTypes: true })) {
    if (!pl.isDirectory()) continue;
    targets.push({ src: path.join(KIT, 'plugins', pl.name), dst: path.join(LEGACY, pl.name), label: 'plugins~活目录/' + pl.name, skip: RUNTIME_SKIP });
    targets.push({ src: path.join(KIT, 'plugins', pl.name), dst: path.join(BUNDLE, pl.name), label: 'plugins~bundle/' + pl.name, skip: RUNTIME_SKIP });
  }
}
if (!ONLY || ONLY === 'experience') {
  // 🔴 **经验仓库的方向是反的**：agent 按技能规范把经验写进 `output/experience/*.md`，
  //    仓里那份是**镜像**。第一版把仓当"源"，方向就反了 —— 那会让"同步"把 agent 刚写的经验
  //    用旧镜像覆盖掉（同 §8.2 那类"看起来成功其实变坏"）。
  //    ⇒ 这里显式交换：src＝**工作副本**（output），dst＝**仓里的镜像**。
  //   ⚠️ 但 **`.bak-*` 不镜像**：经验仓库的 `.bak` 是**压缩前的孤本快照**
  //      （SYSTEM-REVIEW §2.0 更正：那批里 20/21 必须留，11 个是"孤本"）。
  //      它们只属于**工作副本**，而仓里那份由 `.gitignore` 的默认拒绝挡住、本来也不会进库
  //      ⇒ 拿它们报"漂移"就是噪声（第一版实测：13 条全是 `.bak`，全是假的）。
  targets.push({ src: EXP_DST, dst: path.join(KIT, 'experience'), label: 'experience(工作副本→仓)', skip: /\.bak/ });
}

const report = [];
let drift = 0;
console.log(`KIT=${KIT}\n模式=${GO ? 'GO（同步·方向 ' + DIR + '）' : 'CHECK（只报不改）'}`);
for (const t of targets) {
  const r = compare(t.src, t.dst, t.label, t.skip);
  if (r.err) { console.log(`\n❌ ${r.label}: ${r.err}`); drift++; continue }
  const same = r.rows.filter((x) => x.state === 'same').length;
  const bad = r.rows.filter((x) => x.state !== 'same');
  console.log(`\n=== ${r.label} ===  一致 ${same} ｜ 漂移 ${bad.length}`);
  for (const x of bad) {
    if (x.state === 'dst-missing') { console.log(`  · ${x.rel}：副本不存在（源 ${(x.srcM / 1000 | 0)}）`); continue }
    const newer = (x.srcM > x.dstM) ? '源较新' : '**副本较新**';
    const d = Math.abs(x.srcM - x.dstM) / 3600000;
    console.log(`  · ${x.rel}：内容不同｜${newer}（差 ${d.toFixed(1)} h）`);
  }
  report.push({ label: r.label, same, bad });
  drift += bad.length;
  if (bad.length === 0 || !GO) continue;

  // ── 执行同步 ────────────────────────────────────────────────────────────
  let ok = 0, skipped = 0, failed = 0;
  for (const x of bad) {
    const from = DIR === 'kit2proj' ? path.join(t.src, x.rel) : path.join(t.dst, x.rel);
    const to = DIR === 'kit2proj' ? path.join(t.dst, x.rel) : path.join(t.src, x.rel);
    if (!fs.existsSync(from)) { console.log(`  ⏭ ${x.rel}：来源不存在，跳过`); skipped++; continue }
    const toM = fs.existsSync(to) ? fs.statSync(to).mtimeMs : 0;
    if (toM > fs.statSync(from).mtimeMs && !FORCE) {
      console.log(`  ⛔ ${x.rel}：目标比源**新**（差 ${((toM - fs.statSync(from).mtimeMs) / 3600000).toFixed(1)} h）⇒ 拒绝覆盖（要覆盖加 --force）`);
      skipped++; continue;
    }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    if (sha(from) === sha(to)) ok++; else { console.log(`  ❌ ${x.rel}：写完回读校验不一致`); failed++ }
  }
  console.log(`  ${failed ? '❌' : '✅'} 同步 ${ok}｜跳过 ${skipped}｜校验失败 ${failed}`);
  if (failed) { drift = 999; break }
}
if (JSON_OUT) {
  fs.writeFileSync(path.join(KIT, '_sync-report.json'), JSON.stringify({ at: new Date().toISOString(), report }, null, 1), 'utf8');
}
console.log(drift === 0 ? '\n✅ 三处部署一致' : `\n${GO ? '（本轮同步后仍有未处理项，重跑 --check 复核）' : '❌ 有 ' + drift + ' 处漂移 —— 用 --go --dir <kit2proj|proj2kit> 处理，并先看清哪边新'}`);
process.exit(drift === 0 ? 0 : 1);

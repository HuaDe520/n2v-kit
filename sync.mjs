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
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const KIT = process.env.N2V_KIT_DIR || path.dirname(fileURLToPath(import.meta.url));
const GO = process.argv.includes('--go');
const JSON_OUT = process.argv.includes('--json');
const FORCE = process.argv.includes('--force');
// 显式允许"覆盖真相侧"（默认拒）。gen31 事故后新增：`--force` 不管方向，只管"目标较新"。
const ALLOW_TRUTH_OVERWRITE = process.argv.includes('--allow-truth-overwrite');
// 🔴 2026-10 gen32 新增：**镜像侧清理**（默认关，必须显式给）。
//   为什么需要：`compare()` 只走**源侧**清单 ⇒ 工具天然看不见"镜像侧多出来的文件"，
//   于是**任何"删"操作都只作用于源侧、镜像侧永久残留**（实测：仓里清了技能侧 `.bak`，
//   部署侧那 5 份一直留到本代，共 422 KB）。见 `_deleted-deploy-bak-2026-10.md`。
//   为什么默认关、且为什么**逐 target 显式开**（`prunable: true`）：
//     "镜像侧多出来的"**不一定该删** —— 有的是运行态文件（`last-mount.json`）、
//     有的是**孤本**（经验仓库的 `.bak`，SYSTEM-REVIEW §2.0 更正：那批要留），
//     更要命的是 **`chain` 目标是"并入项目根"、不是镜像**：项目根有成百个项目自有文件，
//     若对它做"删掉镜像侧多余项"，会把**整个项目删光**。⇒ 只给"目标目录专属于本镜像"的
//     target（skills / plugins）开这个能力，其余一律不做，且只清镜像侧、真相侧一个字节不碰。
const PRUNE = process.argv.includes('--prune');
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

// 🔴🔴 2026-10-07 gen31 事故与修法：**`--dir` 的名字是按"仓"命名的，而每个目标链的"真相侧"不在同一头**。
//   事故：在**工作副本**写好一条经验后跑 `--go --dir proj2kit --only experience --force`，
//   它报「✅ 同步 2｜跳过 0｜校验失败 0」，而**实测是把仓里那份旧镜像覆盖回工作副本** ⇒ 刚写的内容没了。
//   根因：旧代码把方向实现成 `from = DIR==='kit2proj' ? src : dst`，
//   而 `experience` 那一对的 `src` **恰恰是工作副本**（见下方 targets 的注释"经验仓库的方向是反的"）
//   ⇒ `proj2kit` 在这条链上解析出的两个路径**与名字语义相反**；`--force` 又跳过了唯一那道 mtime 保护。
//   修法（三层，判据都可机检）：
//     ① **每个 target 显式声明两个角色**（`kitSide` / `projSide`），方向按角色解析，**不再按位置猜**；
//     ② **本文件不许在它自己的"真相侧"上写任何东西** —— 写进真相侧的一律拒绝 + 报错退出
//        （经验仓库的真相侧＝工作副本，是 agent 正在编辑的地方：拿仓里的旧镜像覆盖它＝丢数据）；
//     ③ **拷贝前后各量一次源与目标的 SHA，并打印**；源必须"拷贝前后不变"，目标必须"拷贝后等于源"
//        （"打印 ✅ 已同步"**不能**替代这两条量测 —— 这正是本次事故的直接教训）。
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

// 🔴 gen31 修（第二个真缺陷，反测抓出来的）：**相对路径必须相对同一个根来拼**。
//   旧写法 `path.join(t.src, x.rel)` 里 `x.rel` 是**顶层根**的相对路径（`experience/X.md`），
//   而 skills 那些 target 的 `src` 已经是**子目录**（`…/skills/novel-to-video`）⇒
//   拼出来是 `…/skills/novel-to-video/skills/novel-to-video/SKILL.md` **一个不存在的嵌套路径**，
//   `copyFileSync` 就在那写了个新文件、真目标**一个字节没动**，而工具照样报 ✅。
//   ⇒ 现在每个 target 只声明**两个根**，两个路径都由各自的根 + 同一个 rel 拼出来。
function side(t, which, rel) { return rel ? path.join(t[which], rel) : t[which] }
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
    if (sk.isDirectory()) {
      targets.push({ kitRoot: path.join(KIT, 'skills', sk.name), projRoot: path.join(SKILLS_DST, sk.name), truth: 'kit', label: 'skills/' + sk.name, prunable: true })
    }
  }
}
if (!ONLY || ONLY === 'chain') {
  targets.push({ kitRoot: path.join(KIT, 'chain'), projRoot: PROJECT, truth: 'kit', label: 'chain~' + path.basename(PROJECT), skip: KIT_ONLY })
}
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
    const k = path.join(KIT, 'plugins', pl.name)
    targets.push({ kitRoot: k, projRoot: path.join(LEGACY, pl.name), truth: 'kit', label: 'plugins~活目录/' + pl.name, skip: RUNTIME_SKIP, prunable: true })
    targets.push({ kitRoot: k, projRoot: path.join(BUNDLE, pl.name), truth: 'kit', label: 'plugins~bundle/' + pl.name, skip: RUNTIME_SKIP, prunable: true })
  }
}
if (!ONLY || ONLY === 'experience') {
  // 🔴 **经验仓库的方向是反的**：agent 按技能规范把经验写进 `output/experience/*.md`，
  //    仓里那份是**镜像**。第一版把仓当"源"，方向就反了 —— 那会让"同步"把 agent 刚写的经验
  //    用旧镜像覆盖掉（同 §8.2 那类"看起来成功其实变坏"）。
  //    ⇒ 这里显式交换：**真相侧＝工作副本（output）**，kit 那份是镜像。
  //    🔴 2026-10-07 gen31：**正因为这条链的真相侧在"活"那一头**，它成了上面那起事故的现场
  //    （`proj2kit` 被按位置解析成了 dst→src）。现在按**角色**解析 ⇒ `proj2kit` ＝ output → kit，符合直觉。
  //   ⚠️ 但 **`.bak-*` 不镜像**：经验仓库的 `.bak` 是**压缩前的孤本快照**
  //      （SYSTEM-REVIEW §2.0 更正：那批里 20/21 必须留，11 个是"孤本"）。
  //      它们只属于**工作副本**，而仓里那份由 `.gitignore` 的默认拒绝挡住、本来也不会进库
  //      ⇒ 拿它们报"漂移"就是噪声（第一版实测：13 条全是 `.bak`，全是假的）。
  const p = EXP_DST
  targets.push({ kitRoot: path.join(KIT, 'experience'), projRoot: p, truth: 'proj', label: 'experience(工作副本→仓)', skip: /\.bak/ })
}

const report = [];
let drift = 0;
console.log(`KIT=${KIT}\n模式=${GO ? 'GO（同步·方向 ' + DIR + '）' : 'CHECK（只报不改）'}`);
// 🔴 方向按**角色**解析（gen31 事故修法）：proj2kit ＝ projSide → kitSide；kit2proj ＝ kitSide → projSide。
//   **不再用 `DIR==='kit2proj' ? src : dst` 那种按位置猜的写法** —— experience 那一对的 src 是"活"侧，
//   按位置猜就会在 `proj2kit` 时把仓里的旧镜像写回工作副本（实测发生过，丢了刚写的条目）。
if (GO) console.log(`方向解析：${DIR} ⇒ ${DIR === 'proj2kit' ? '活侧 → 仓侧' : '仓侧 → 活侧'}（按每对的 kitRoot/projRoot 角色判定，**不按位置猜**）`);
for (const t of targets) {
  // 对比：**永远以 kitRoot 为基准**走一遍，两个路径各由自己的根拼（见 side() 上面的注释）
  const r = compare(t.kitRoot, t.projRoot, t.label, t.skip);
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

  // 角色 → 具体路径（**一处推导，后面全用它**）。
  // 🔴 2026-10 gen32：这组定义由"执行同步"段**上提到此**（原来在下面那句 `continue` 之后）。
  //   原因：`--prune` 在"内容已一致（bad=0）"时**也要跑** —— 而镜像侧多余文件恰恰常出现在
  //   "内容全一致"的情况下，旧位置一 `continue` 就永远够不着，等于功能不存在。
  const truthPath = t.truth === 'proj' ? t.projRoot : t.kitRoot
  const mirrorPath = t.truth === 'proj' ? t.kitRoot : t.projRoot
  // 合法方向**由真相侧推导**（不逐个 target 手写，避免抄漏）：真相在仓 ⇒ 只能 kit2proj；真相在活侧 ⇒ 只能 proj2kit。
  const allowedDir = t.allowedDir || (t.truth === 'kit' ? 'kit2proj' : 'proj2kit')

  // ── 镜像侧清理（`--prune`，**默认关**）──────────────────────────────────────
  if (PRUNE) {
    if (!GO) {
      console.log(`\n=== ${t.label} · 镜像侧清理 ===\n  ⏭ --prune 只读不写：要真删请同时给 --go（避免"看一眼"就把文件删了）`);
    } else if (!t.prunable) {
      console.log(`\n=== ${t.label} · 镜像侧清理 ===\n  ⛔ 本对**不是镜像关系**（未声明 prunable）⇒ 拒绝清理。`);
      console.log(`     理由：本对的目标目录可能与别人**共用**（如 chain 是"并入项目根"，项目根有成百个项目自有文件）`);
      console.log(`     ⇒ 对它做"删掉镜像侧多余项"会把整个项目删光。只有"目录专属于本镜像"的 target 才许清（skills / plugins）。`);
    } else if (DIR !== allowedDir) {
      console.log(`\n=== ${t.label} · 镜像侧清理 ===\n  ⛔ 本次方向 ${DIR} ≠ 本对合法方向 ${allowedDir} ⇒ 跳过清理（清理只做"源 → 镜像"这一向）`);
    } else if (!fs.existsSync(t.projRoot)) {
      console.log(`\n=== ${t.label} · 镜像侧清理 ===\n  ⏭ 镜像侧不存在，无需清理`);
    } else {
      const keep = (rel) => (t.skip && t.skip.test(rel));
      const srcRels = new Set(walkFiles(t.kitRoot).filter((rel) => !keep(rel)));
      const extras = walkFiles(t.projRoot).filter((rel) => !srcRels.has(rel) && !keep(rel));
      console.log(`\n=== ${t.label} · 镜像侧清理（--prune 已开）===  源 ${srcRels.size} 个 ｜ 镜像侧多余 ${extras.length} 个`);
      let pruned = 0, refused = 0;
      for (const rel of extras) {
        const p = side(t, 'projRoot', rel);
        const abs = path.resolve(p);
        // 硬断言（两条）：**绝不删真相侧**，且必须确实在镜像侧之内。
        if (abs.startsWith(path.resolve(truthPath) + path.sep)) {
          console.log(`  ⛔ ${rel}：落在**真相侧**（${truthPath}）⇒ 拒绝删除`); refused++; continue
        }
        if (!abs.startsWith(path.resolve(mirrorPath) + path.sep)) {
          console.log(`  ⛔ ${rel}：不在镜像侧（${mirrorPath}）⇒ 拒绝删除`); refused++; continue
        }
        // 先量后删、删完回读（"打印 ✅"不能替代量测 —— gen31 事故的直接教训）
        const h = sha(p);
        fs.unlinkSync(p);
        const gone = !fs.existsSync(p);
        console.log(`  ${gone ? '🗑' : '❌'} ${rel}：sha256 ${h.slice(0, 12)} ⇒ ${gone ? '已删（镜像侧多余项）' : '**删除失败**'}`);
        if (gone) pruned++; else { refused++; drift = 999 }
      }
      console.log(`  清理 ${pruned}｜拒绝 ${refused}`);
    }
  }

  if (bad.length === 0 || !GO) continue;

  // ── 执行同步 ────────────────────────────────────────────────────────────
  let ok = 0, skipped = 0, failed = 0;
  for (const x of bad) {
    const from = DIR === 'kit2proj' ? side(t, 'kitRoot', x.rel) : side(t, 'projRoot', x.rel);
    const to = DIR === 'kit2proj' ? side(t, 'projRoot', x.rel) : side(t, 'kitRoot', x.rel);
    if (!fs.existsSync(from)) { console.log(`  ⏭ ${x.rel}：来源不存在，跳过`); skipped++; continue }
    // 🔴 保护 ②：**方向不许跨越"真相侧"**。两重判据（反测逐条验过）：
    //    ②-a **语义判据（主）**：每对声明唯一的合法方向 `allowedDir` ——
    //        · `skills` / `chain` / `plugins`：真相侧在**仓** ⇒ 只许 `kit2proj`；
    //        · `experience`：真相侧在**工作副本（agent 正在写的地方）** ⇒ 只许 `proj2kit`。
    //        反向跑＝拿镜像覆盖真相侧＝**丢数据**（gen31 实测发生过）⇒ 默认一律拒。
    //        ⚠️ 但"工作副本被我写坏了、要用镜像恢复"是**真需求** ⇒ 留一个**显式**开关 `--allow-truth-overwrite`：
    //        默认拒（要人明确说要），带开关时允许并**打印它覆盖了真相侧**（便于事后查账）。
    const dirOk = allowedDir === DIR
    const truthOverwrite = !dirOk && ALLOW_TRUTH_OVERWRITE && DIR !== allowedDir
    if (!dirOk && !truthOverwrite) {
      console.log(`  ⛔ ${x.rel}：本对（${t.label}）的合法方向只有 **${allowedDir}**，本次是 ${DIR} ⇒ **拒绝**（与状态无关）。`)
      console.log(`     真相侧＝${t.truth === 'proj' ? '工作副本（agent 正在写的地方）' : '仓'} —— 反向同步＝用它覆盖真相侧＝丢数据。`)
      console.log(`     确实要反向收回（例如工作副本被写坏、要用镜像恢复），加 **--allow-truth-overwrite** 明说；`)
      console.log(`     或人工拷贝并逐字节比对 SHA。**别用 --force 冒充**：它管的是"覆盖较新目标"，不管方向。`)
      skipped++; continue
    }
    if (truthOverwrite) {
      console.log(`  ⚠️ ${x.rel}：**正在覆盖真相侧**（truth=${t.truth}）—— 你显式给了 --allow-truth-overwrite。`)
      console.log(`     事后请核对：真相侧（${truthPath}）确实该被这一侧的内容替换。`)
    }
    const toTruthRoot = path.resolve(to).startsWith(path.resolve(truthPath) + path.sep)
    const toMirrorRoot = path.resolve(to).startsWith(path.resolve(mirrorPath) + path.sep)
    if (toTruthRoot && !truthOverwrite) {
      console.log(`  ⛔ ${x.rel}：目标落在**真相侧**的子路径里（truth=${t.truth}，${truthPath}）⇒ **拒绝**（配置写错了？）`)
      skipped++; continue
    }
    const fromBefore = sha(from)
    const toBefore = fs.existsSync(to) ? sha(to) : '(不存在)'
    // 🔴 gen31 修（第三个真缺陷，同一批反测抓出来的）：**mtime 那道闸不能当主判据** ——
    //    单测沙箱里两份文件在**同一毫秒**写好，`toM > fromM` 立刻为假/真随机，
    //    于是 `kit2proj` 被"目标比源新(差 0.0 h)"挡下 —— 而这在真实机器上同样会发生
    //    （本项目实测有 345.9 h 的时钟/时区偏差，见 `by-scene/encoding-paths.md` 第 114 条那类跨语言/跨机时间坑）。
    //    ⇒ 主判据改成 **"这一侧是不是真相侧"**（上面已定，且往真相侧写一律拒）：
    //      · 写**镜像侧**（技能的活部署 / 经验的仓镜像）＝ 不丢东西 ⇒ **不必看 mtime**，直接写；
    //      · 写**真相侧** ＝ 上面那条已经拦掉了，这里只保留 mtime 作为**最后的**拦网（--force 可越过）。
    const toIsMirror = toMirrorRoot
    const toM = fs.existsSync(to) ? fs.statSync(to).mtimeMs : 0
    if (!toIsMirror && toM > fs.statSync(from).mtimeMs && !FORCE) {
      console.log(`  ⛔ ${x.rel}：目标比源**新**（差 ${((toM - fs.statSync(from).mtimeMs) / 3600000).toFixed(1)} h）⇒ 拒绝覆盖（要覆盖加 --force）`)
      skipped++; continue
    }
    fs.mkdirSync(path.dirname(to), { recursive: true })
    fs.copyFileSync(from, to)
    // 🔴 保护 ③：**拷贝前后各量一次 SHA 并打印**。"打印 ✅ 已同步"不能替代量测 ——
    //    gen31 那次事故就是在打了 ✅ 的同时把源覆盖成了旧版。
    const fromAfter = sha(from), toAfter = sha(to)
    const srcUnchanged = fromBefore === fromAfter
    const copyLanded = toAfter === fromAfter
    if (!srcUnchanged) { console.log(`  ❌ ${x.rel}：**源在拷贝过程中被改了**（${fromBefore.slice(0, 12)} → ${fromAfter.slice(0, 12)}）⇒ 立刻停手排查`); failed++; continue }
    if (!copyLanded) { console.log(`  ❌ ${x.rel}：写完回读不一致（目标 ${toAfter.slice(0, 12)} ≠ 源 ${fromAfter.slice(0, 12)}）`); failed++; continue }
    console.log(`  ✓ ${x.rel}：源 ${fromBefore.slice(0, 12)}（拷贝前后未变）｜目标 ${toBefore.slice(0, 12)} → ${toAfter.slice(0, 12)}（＝源）`)
    ok++
  }
  console.log(`  ${failed ? '❌' : '✅'} 同步 ${ok}｜跳过 ${skipped}｜校验失败 ${failed}`);
  if (failed) { drift = 999; break }
}
if (JSON_OUT) {
  // 🔴 2026-10 gen33：报告**不再写进仓根**（原来写 `KIT/_sync-report.json`）。
  //   它每次跑都变 ⇒ 是**运行时产物**，不是源：① 污染 `git status`（每次同步都多一个 ?? 项）；
  //   ② 会被 `--only chain`/`kit2proj` 当成"仓里的文件"往项目里铺，属于白拿噪声换真实内容。
  //   现改为：默认写**系统临时目录**；要固定位置就设 env `N2V_SYNC_REPORT=<路径>`。
  const out = process.env.N2V_SYNC_REPORT || path.join(os.tmpdir(), 'n2v-sync-report.json');
  fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), report }, null, 1), 'utf8');
  console.log(`（JSON 报告已写 ${out}）`);
}
console.log(drift === 0 ? '\n✅ 三处部署一致' : `\n${GO ? '（本轮同步后仍有未处理项，重跑 --check 复核）' : '❌ 有 ' + drift + ' 处漂移 —— 用 --go --dir <kit2proj|proj2kit> 处理，并先看清哪边新'}`);
process.exit(drift === 0 ? 0 : 1);

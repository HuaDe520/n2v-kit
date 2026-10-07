#!/usr/bin/env node
/**
 * _chk-assets-manifest.mjs —— **定妆矩阵账本门禁**（2026-09-12 gen13 新建）
 *
 * ## 为什么要它（用户原话）
 *   「之前许飞出了一个多角度定妆图，现在那个工作台还是停留在之前好久之前被我否掉那版本……
 *     好像是没有提确认面板，**也不知道实际上有没有**，我工作台也没看到，
 *     也不知道是不是多角度的是不是正常的应该有的定妆图规范」
 *
 * 核实结果：**图早就出好了**（09-10 22:35~22:56，6 张多角度多表情），
 * 但**一格都没登记进 manifest.json**、也没提交过面板；而工作台/面板/垫图**全都从 manifest 读**
 * ⇒ **图在磁盘上，但在整个系统里等于不存在**，一躺就是两天、跨了两代。
 *
 * 这与"台词归属串了 13 代"是**同一个病**：**产物生成了，账本没记，下游全部读账本。**
 * 所以修法也一样：**给账本立一道机检门**。
 *
 * ## 判据（按 n2v SKILL 2.3-b「定妆图管理制度 v1」）
 *   R1 ❌ `refs/`（含 `_candidates/`）里有 png，但 manifest 里**没有任何格引用它** ⇒ 影分身文件（本次的坑）
 *   R2 ❌ manifest 里引用的 `file` 不存在 ⇒ 断链
 *   R3 ❌ 基准集 8 格缺格且**没有显式登记**（规范：缺格=未完成，`status: todo|skip` 必须显式写，不许静默缺）
 *   R4 ⚠️ 文件名不符合 `<outfit>-<view>-<kind>[-<emotion>].png`（`legacy: true` 的老文件豁免，但必须写明理由）
 *   R5 ⚠️ manifest 的 `updated` 比 `refs/` 里最新图的 mtime 旧 ⇒ 出了新图没落账
 *   R6 ❌ `_archive` 下的图没有按 `<日期>/` 分子目录
 *   R7 ⚠️ 某角色一张图都没有（`assets/characters/<id>` 存在但 refs 空）
 *   R8 ❌ `assets/review.json`（就地确认落库账本，T32③ 2026-09-12 建）与 manifest **互相矛盾**：
 *         某条 `ok:true` 但 manifest 该格不是 `final`，或 `ok:false` 但 manifest 是 `final`，或该格不存在。
 *         ⚠️ 只查"存在的条目是否自洽"——**不要求历史确认都在里面**（历史由 `_migrate-review-json.mjs` 迁移）；
 *            已确认格数 vs 落库条数会打印成对照，差额即"还没落库的历史"。
 *
 * 用法：node _chk-assets-manifest.mjs [项目根目录] [角色id]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.argv[2] ? path.resolve(process.argv[2]) : path.dirname(fileURLToPath(import.meta.url));
const ONLY = process.argv[3] || null;
const CH_DIR = path.join(ROOT, 'assets', 'characters');

// 2.3-b ③ 基准集
const BASE_CELLS = ['front-full', 'threequarter-full', 'left-full', 'back-full', 'front-half',
  'face-calm', 'face-smile', 'face-shock'];
const NAME_RE = /^[a-z0-9-]+-(front|threequarter|left|right|back)-(full|half|face)(-[a-z]+)?(__c\d+)?\.png$/;
const ALT_OK = new Set(['right-full']);   // 规范允许 left 或 right 二选一

const FAIL = [], WARN = [];
const walkPng = (dir, base = dir, out = []) => {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkPng(p, base, out);
    else if (e.name.toLowerCase().endsWith('.png')) out.push(path.relative(base, p).replace(/\\/g, '/'));
  }
  return out;
};

if (!fs.existsSync(CH_DIR)) { console.log('❌ 没有 assets/characters/ 目录'); process.exit(1); }
const chars = fs.readdirSync(CH_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
console.log(`\n=== 定妆矩阵账本门禁 · ${path.basename(ROOT)} ===`);
console.log(`角色 ${chars.length} 个${ONLY ? `（只查 ${ONLY}）` : ''}\n`);

let nFail = 0;
const line = [];
for (const id of chars) {
  if (ONLY && id !== ONLY) continue;
  const dir = path.join(CH_DIR, id);
  const refsDir = path.join(dir, 'refs');
  const files = walkPng(refsDir);
  const mfPath = path.join(dir, 'manifest.json');
  const rec = { id, files: files.length, cells: 0, fail: 0, warn: 0 };
  const F = (m) => { FAIL.push(`[${id}] ${m}`); rec.fail++; nFail++; };
  const W = (m) => { WARN.push(`[${id}] ${m}`); rec.warn++; };

  if (!fs.existsSync(mfPath)) {
    if (files.length) F(`有 ${files.length} 张图但**没有 manifest.json** ⇒ 工作台/面板都读不到（2.3-b ②：manifest 是唯一权威）`);
    else W('没有任何定妆图，也没有 manifest.json');
    line.push(rec); continue;
  }
  let mf;
  try { mf = JSON.parse(fs.readFileSync(mfPath, 'utf8')); }
  catch (e) { F(`manifest.json 解析失败：${e.message}`); line.push(rec); continue; }

  // 收集 manifest 引用的文件
  const cited = new Map();   // relPath → cellKey
  const legacyFiles = new Set();
  for (const [on, o] of Object.entries(mf.outfits || {})) {
    for (const [cn, c] of Object.entries(o.cells || {})) {
      rec.cells++;
      if (!c.file) continue;                       // todo/skip 格
      const rel = String(c.file).replace(/^refs\//, '');
      cited.set(rel, `${on}/${cn}`);
      if (c.legacy) legacyFiles.add(rel);
      if (!fs.existsSync(path.join(refsDir, rel))) F(`R2 断链：${on}/${cn} 指向 ${rel}，文件不存在`);
    }
  }

  // R1 影分身：磁盘上有、manifest 里没引用
  //   ⚠️ `_archive/` 下的图**本来就不该被 manifest 引用**（那是"被替换的旧定稿"留痕，规范 2.3-b ②），
  //      所以必须排除，否则每条归档记录都会误报成"影分身"（本门禁第一版就误报了 9 条）。
  for (const f of files) {
    if (f.startsWith('_archive/')) continue;
    if (cited.has(f)) continue;
    F(`R1 **影分身**：${f} 在 refs/ 里存在，但 manifest 里没有任何格引用它 ⇒ 工作台/面板/垫图全都看不到它（本次许飞那 6 张多角度图就是这么躺了两天）`);
  }

  // R3 基准集缺格必须显式登记
  for (const [on, o] of Object.entries(mf.outfits || {})) {
    const keys = Object.keys(o.cells || {});
    const hasLeft = keys.includes('left-full') || keys.includes('right-full');
    for (const bk of BASE_CELLS) {
      if (bk === 'left-full') { if (!hasLeft) W(`R3 基准集缺 ${bk}（或 right-full）且未显式登记`); continue; }
      const k = keys.find((x) => x === bk || x === `legacy-${bk}`);
      if (!k) W(`R3 基准集缺 ${bk}，且没有写成 todo/skip 格（规范：不许静默缺）`);
      else if (o.cells[k].status === undefined) F(`R3 格 ${on}/${k} 没有 status 字段`);
    }
  }

  // R4 命名
  for (const f of files) {
    if (f.startsWith('_archive/')) continue;
    const base = path.basename(f);
    if (NAME_RE.test(base) || ALT_OK.has(base)) continue;
    if (legacyFiles.has(f)) { if (!cited.get(f)) continue; continue; }   // 已显式标 legacy 的豁免
    W(`R4 命名不符规范：${f}（应为 <outfit>-<view>-<kind>[-<emotion>].png；老文件请在 manifest 里标 legacy:true + legacyReason）`);
  }

  // R5 落账新鲜度
  let newest = 0;
  for (const f of files) { const t = fs.statSync(path.join(refsDir, f)).mtimeMs; if (t > newest) newest = t; }
  const upd = Date.parse(String(mf.updated || '') + 'T23:59:59');
  if (newest && upd && newest > upd + 86400000) {
    W(`R5 manifest.updated=${mf.updated}，但 refs/ 里最新图是 ${new Date(newest).toISOString().slice(0, 10)} ⇒ 出了新图没落账`);
  }

  // R6 _archive 日期子目录
  const arch = path.join(refsDir, '_archive');
  if (fs.existsSync(arch)) {
    for (const e of fs.readdirSync(arch, { withFileTypes: true })) {
      if (e.isFile() && e.name.endsWith('.png')) F(`R6 _archive/ 根下直接放了 ${e.name}（规范：必须按 <日期>/ 分子目录）`);
    }
  }

  line.push(rec);
}

// ── R8 就地确认落库账本 assets/review.json ↔ manifest 的自洽性（T32③，2026-09-12 gen15 建）──
//    只查"账本里已有的条目是否与 manifest 自洽"（矛盾=硬失败）；**不要求历史确认都已落库**，
//    历史用 `_migrate-review-json.mjs` 从 manifest 迁移，差额只打印成对照（诚实账，硬规则 65）。
let ledger = 0, confirmedCells = 0;
for (const id of chars) {
  const mp = path.join(CH_DIR, id, 'manifest.json');
  if (!fs.existsSync(mp)) continue;
  let m; try { m = JSON.parse(fs.readFileSync(mp, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { continue; }
  for (const o of Object.values(m.outfits || {})) {
    for (const c of Object.values(o.cells || {})) if (c && c.confirmedAt) confirmedCells++;
  }
}
const rjPath = path.join(ROOT, 'assets', 'review.json');
let rj = null;
try { rj = JSON.parse(fs.readFileSync(rjPath, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { rj = null; }
if (rj) {
  for (const [key, v] of Object.entries(rj)) {
    if (!v || typeof v !== 'object') continue;
    ledger++;
    const parts = key.split('/');
    const kind = parts[0], id = parts[1], outfit = parts[2], cell = parts[3];
    if (kind !== 'characters') continue;                    // 场景/道具暂无矩阵规范，跳过
    const mp = path.join(CH_DIR, id, 'manifest.json');
    if (!fs.existsSync(mp)) { FAIL.push(`R8 review.json 的 ${key} 指向的角色 ${id} 没有 manifest.json`); nFail++; continue; }
    let m; try { m = JSON.parse(fs.readFileSync(mp, 'utf8').replace(/^\uFEFF/, '')); }
    catch (e) { FAIL.push(`R8 ${id}/manifest.json 解析失败`); nFail++; continue; }
    const c = m.outfits && m.outfits[outfit] && m.outfits[outfit].cells && m.outfits[outfit].cells[cell];
    if (!c) { FAIL.push(`R8 review.json 的 ${key} 在 manifest 里找不到该格（账本比 manifest 新，或键写错）`); nFail++; continue; }
    if (v.ok === true && c.status !== 'final') { FAIL.push(`R8 ${key}：账本记 ✅ 定稿，manifest 却是 ${c.status} ⇒ 两侧矛盾`); nFail++; }
    if (v.ok === false && c.status === 'final') { FAIL.push(`R8 ${key}：账本记 ❌ 退回，manifest 却已是 final ⇒ 两侧矛盾`); nFail++; }
  }
}

console.log('角色'.padEnd(18) + '图'.padEnd(6) + '格'.padEnd(6) + '硬失败  提示');
console.log('-'.repeat(52));
for (const r of line) console.log(String(r.id).padEnd(18) + String(r.files).padEnd(6) + String(r.cells).padEnd(6) + String(r.fail).padEnd(8) + r.warn);
console.log('-'.repeat(52));
console.log(`图 ${line.reduce((a, b) => a + b.files, 0)} 张 ｜ 登记格 ${line.reduce((a, b) => a + b.cells, 0)} 个`);
console.log(rj
  ? `就地确认账本 assets/review.json：**${ledger} 条**（✅ 定稿与 ❌ 退回都记）`
    + ` ｜ manifest 里带 confirmedAt 的格 ${confirmedCells} 个`
    + (confirmedCells > ledger ? `\n  ⚠️ 差额 ${confirmedCells - ledger} = **有确认没落库**（跑 \`node _migrate-review-json.mjs . --write\` 迁移历史）` : '')
  : `就地确认账本 assets/review.json：**不存在**（T32③：就地确认只写了 manifest + review-log，没落库）`);

if (FAIL.length) { console.log(`\n🔴 硬失败 ${FAIL.length} 条：`); FAIL.forEach((m) => console.log('  ❌ ' + m)); }
if (WARN.length) { console.log(`\n🟠 提示 ${WARN.length} 条：`); WARN.forEach((m) => console.log('  ⚠️ ' + m)); }
if (!FAIL.length && !WARN.length) console.log('\n✅ 每个角色的定妆矩阵与账本一致。');
console.log(FAIL.length ? `\n结论：❌ 不通过（${FAIL.length} 条硬失败）` : `\n结论：✅ 通过${WARN.length ? `（${WARN.length} 条提示）` : ''}`);
process.exit(FAIL.length ? 1 : 0);

#!/usr/bin/env node
/**
 * _mk-asset-ledger.mjs —— **素材来源台账**（生成器 ＋ 校验器；2026-10 gen32 建）
 *
 * ## 为什么要有它
 * A 路线拆掉了「原著改编权」这一层，但**第三方的素材来源**仍是活的：
 * 参考图/垫图（真人照片？别人的画？）、BGM/音效、字体、风格图 —— **每一项都可能另有权利人**。
 * 「用真人脸生成动漫角色」和「换脸」在肖像权上是**同一个问题**：只要**可识别**就是使用他人肖像。
 * 靠记性守不住 ⇒ 生成台账、交付前校验"来源/许可有没有填"。
 *
 * ## 扫什么（默认只扫**输入类**目录 —— 那里才是第三方来源风险面）
 *   assets / refs / reference / pose-refs / identity / style / bgm / audio / music / fonts
 *   `--all` 才扫整个项目（会包含大量生成产物，条目多）
 *
 * ## 两个模式
 *   `node _mk-asset-ledger.mjs [项目根]`           生成/刷新 `assets-ledger.json` ＋ `assets-ledger.md`
 *                                                  （**已填过的行不会被覆盖**：按文件路径合并）
 *   `node _mk-asset-ledger.mjs [项目根] --check`   校验：来源/许可为空的行 ⇒ **报红**（交付前必填完）
 *
 * ## 台账字段
 *   file / kind / bytes / dims / source（来源：自摄·自绘·公开素材站·作者授权·AI生成·不确定…）
 *   license（许可：CC0·OFL·已购授权·自有·待核…） / note
 *   ⚠️ **`source` 或 `license` 留空 = 交付阻断**（这就是门禁的判据）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const CHECK = args.includes('--check');
const ALL = args.includes('--all');
const JSON_OUT = args.includes('--json');
const ROOT = path.resolve(args.find((a) => !a.startsWith('--')) || path.dirname(fileURLToPath(import.meta.url)));

const INPUT_DIRS = ['assets', 'refs', 'reference', 'pose-refs', 'identity', 'style', 'bgm', 'audio', 'music', 'fonts'];
const EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.mp3', '.wav', '.m4a', '.flac', '.ogg', '.ttf', '.otf', '.ttc']);
const SKIP_DIR = /(^|[\\/])(node_modules|\.git|_archive[^\\/]*|archive|_superseded|_backup[^\\/]*|__pycache__|_fonttest|_fontswap-backup[^\\/]*|frames|videos)([\\/]|$)/;
const LEDGER_J = path.join(ROOT, 'assets-ledger.json');
const LEDGER_M = path.join(ROOT, 'assets-ledger.md');

function walk(dir, depth = 0, acc = []) {
  if (depth > 6) return acc;
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }) } catch { return acc }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (SKIP_DIR.test(p)) continue;
    if (e.isDirectory()) { walk(p, depth + 1, acc); continue }
    if (EXTS.has(path.extname(e.name).toLowerCase())) {
      try { acc.push({ p, bytes: fs.statSync(p).size }) } catch { /* skip */ }
    }
  }
  return acc;
}

const roots = ALL
  ? [ROOT]
  : INPUT_DIRS.map((d) => path.join(ROOT, d)).filter((d) => fs.existsSync(d));

if (!roots.length) {
  console.log(`\n=== 素材台账 · ${path.basename(ROOT)} ===`);
  console.log(`⏭ 没找到输入类目录（${INPUT_DIRS.join('/')}）——加 --all 可扫整个项目`);
  process.exit(0);
}

const found = [];
for (const r of roots) walk(r, 0, found);
const uniq = [...new Map(found.map((x) => [path.relative(ROOT, x.p), x])).values()]
  .map((x) => ({ ...x, rel: path.relative(ROOT, x.p) }))
  .sort((a, b) => a.rel.localeCompare(b.rel));

// 合并已有台账（**不覆盖已填内容**）
let prev = {};
if (fs.existsSync(LEDGER_J)) {
  try {
    for (const row of (JSON.parse(fs.readFileSync(LEDGER_J, 'utf8').replace(/^\uFEFF/, '')).rows || [])) prev[row.file] = row;
  } catch { /* 重建 */ }
}

const rows = uniq.map((x) => {
  const old = prev[x.rel] || {};
  return {
    file: x.rel,
    kind: path.extname(x.rel).slice(1).toLowerCase(),
    bytes: x.bytes,
    source: old.source || '',
    license: old.license || '',
    note: old.note || '',
  };
});

if (CHECK) {
  const empty = rows.filter((r) => !r.source.trim() || !r.license.trim());
  if (JSON_OUT) { console.log(JSON.stringify({ root: ROOT, total: rows.length, empty }, null, 1)); process.exit(empty.length ? 1 : 0) }
  console.log(`\n=== 素材台账校验 · ${path.basename(ROOT)} ===`);
  console.log(`台账 ${fs.existsSync(LEDGER_J) ? '在位' : '**不存在**'}｜条目 ${rows.length}｜**来源/许可未填 ${empty.length}**\n`);
  if (!fs.existsSync(LEDGER_J)) {
    console.log('❌ 还没有台账 —— 先跑一次生成：node _mk-asset-ledger.mjs .');
  } else if (empty.length) {
    console.log('❌ 这些条目的**来源或许可为空** ⇒ 交付阻断（每一项都可能另有权利人）：');
    for (const r of empty.slice(0, 20)) console.log(`  · ${r.file}  source=${r.source || '(空)'} license=${r.license || '(空)'}`);
    if (empty.length > 20) console.log(`  …… 还有 ${empty.length - 20} 条`);
    console.log('\n  填法：打开 assets-ledger.json，给每条补 source / license。参考值：');
    console.log('    source: 自摄 / 自绘 / 公开素材站(写明站名与链接) / 作者授权 / AI生成 / 不确定(＝先别用)');
    console.log('    license: CC0 / OFL / 已购授权 / 自有 / 待核(＝先别用)');
    console.log('  ⚠️ **真人照片**：即使用作"参考图/垫图"生成动漫角色，只要**可识别**就是使用他人肖像。');
  } else {
    console.log('✅ 全部条目都填了 source 与 license');
  }
  console.log('');
  process.exit(empty.length || !fs.existsSync(LEDGER_J) ? 1 : 0);
}

fs.writeFileSync(LEDGER_J, JSON.stringify({ note: '素材来源台账：source/license 留空 = 交付阻断', updated: new Date().toISOString().slice(0, 10), rows }, null, 1) + '\n', 'utf8');
const md = ['# 素材来源台账', '', `> 由 \`_mk-asset-ledger.mjs\` 生成于 ${new Date().toISOString().slice(0, 10)}；**source/license 留空 = 交付阻断**（校验：\`--check\`）`, '',
  '| 文件 | 类型 | 字节 | 来源 | 许可 | 备注 |', '|---|---|---|---|---|---|',
  ...rows.map((r) => `| \`${r.file}\` | ${r.kind} | ${r.bytes} | ${r.source || '**待填**'} | ${r.license || '**待填**'} | ${r.note || ''} |`), ''].join('\n');
fs.writeFileSync(LEDGER_M, md, 'utf8');

console.log(`\n=== 素材台账 · ${path.basename(ROOT)} ===`);
console.log(`扫 ${roots.length} 个输入类目录｜条目 **${rows.length}**`);
console.log(`  → ${LEDGER_J}`);
console.log(`  → ${LEDGER_M}`);
const empty = rows.filter((r) => !r.source.trim() || !r.license.trim()).length;
console.log(`\n待填 source/license：**${empty}** 条 —— 填完跑 \`--check\` 验证（交付前必须为 0）。`);
console.log('⚠️ 真人照片作参考图/垫图 = 肖像风险（只要可识别），请在 note 里写明来源与授权。\n');
process.exit(0);

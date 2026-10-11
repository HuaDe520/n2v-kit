#!/usr/bin/env node
/**
 * _chk-ai-label.mjs —— **AI 生成内容标识门禁**（2026-10 gen32 建）
 *
 * ## 为什么要有它（两重依据，都是硬要求）
 * ① **平台合同层**：B站用户协议 **5.7 条**：「您在发布或传播利用基于深度学习、虚拟现实等的
 *    新技术新应用制作的**非真实音视频信息时，应当以显著方式予以标识**，否则哔哩哔哩有权
 *    对相关内容和账户采取包括但不限于**增加标识、限制、封禁**等措施。」
 *    （逐字取自 `D:\dsh\research\bili\平台协议要点-2026-10.md`；原文 agreement-licence.txt）
 *    🔴 而且 **B站社区公约给出了确切写法**（2026-10-11 抓取，`convention-sections.txt`）：
 *       「如发布含有可能导致他人被误导的 AI生成内容时，请添加 **【含AI生成内容】**」
 *       ⇒ 本门禁把这个确切文本列为首选标记。
 * ② **行政法规层**：《人工智能生成合成内容标识办法》**2025-09-01 施行** —— 显式 ＋ 隐式标识。
 * ⇒ 未标识的后果：平台侧增标/限流/封禁，行政侧另有处罚。
 *
 * ## 判据（三条；第 ③ 条**明说不可机检**）
 *   ① **隐式标识**（可机检）：每个交付视频的文件元数据里必须有 AI 标记。
 *      判据：`ffprobe` 读 `format.tags`，`comment` / `description` / `title` 任一含
 *      `AI生成` / `AIGC` / `人工智能生成` ⇒ 通过。
 *   ② **显式标识登记**（可机检）：项目根必须有 `ai-label.json`，声明画面上的显著标识怎么写。
 *   ③ ⚠️ **标识是否真的画进了画面**：机器判不了（要 OCR 或人眼）⇒ 本门禁**只报告"不可机检"**，
 *      要求交付前**人工打开看**。照本仓 `notGateable` 的做法写清"为什么做不成门控"，
 *      防止后人误以为"门禁绿了 = 标识做全了"。
 *
 * ## 用法
 *   node _chk-ai-label.mjs               # 扫脚本所在目录（部署后在项目根）
 *   node _chk-ai-label.mjs <项目根> [--json]
 *   node _chk-ai-label.mjs --fix-hint    # 只打印"怎么给现有视频补隐式标识"的命令
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const JSON_OUT = args.includes('--json');
const ROOT = path.resolve(args.find((a) => !a.startsWith('--')) || path.dirname(fileURLToPath(import.meta.url)));

const FFPROBE_CANDS = [
  'D:/dsh/ffmpeg/ffmpeg-9.0.1-essentials_build/bin/ffprobe.exe',
  'ffprobe',
];
const AI_MARKERS = ['含AI生成内容', 'AI生成', 'AI 生成', 'AIGC', '人工智能生成', 'AI-generated'];
const VIDEO_EXT = new Set(['.mp4', '.mov', '.mkv', '.webm']);
//   并把 `_superseded/`（被取代的旧版）、`archive/`（归档版）也算"非当前交付物"排除 ——
//   它们**故意保留旧状态**，拿它们报红等于"把历史当现状"。
const SKIP_DIR = /(^|[\\/])(node_modules|\.git|_archive[^\\/]*|archive|_superseded|_backup[^\\/]*|__pycache__|_fonttest|_fontswap-backup[^\\/]*)([\\/]|$)/;

function ffprobe() {
  for (const c of FFPROBE_CANDS) {
    try { execFileSync(c, ['-version'], { stdio: 'ignore' }); return c } catch { /* next */ }
  }
  return null;
}

function walk(dir, depth = 0, acc = []) {
  if (depth > 5) return acc;
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }) } catch { return acc }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (SKIP_DIR.test(p)) continue;
    if (e.isDirectory()) { walk(p, depth + 1, acc); continue }
    if (VIDEO_EXT.has(path.extname(e.name).toLowerCase())) acc.push(p);
  }
  return acc;
}

/** 读一个视频的 format.tags；返回 {hasAi, tags, err} */
function tagsOf(bin, file) {
  try {
    const out = execFileSync(bin, ['-v', 'quiet', '-print_format', 'json', '-show_format', file],
      { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
    const tags = (JSON.parse(out).format || {}).tags || {};
    const blob = Object.values(tags).join(' ');
    const hit = AI_MARKERS.find((m) => blob.includes(m));
    return { hasAi: !!hit, hit: hit || null, tags };
  } catch (e) {
    return { hasAi: false, err: String(e.message || e).slice(0, 120) };
  }
}

const LABEL_FILE = path.join(ROOT, 'ai-label.json');
const videos = walk(ROOT);
// 🔴 2026-10 gen32 收窄（第一次跑就发现的假阳性源）：
//   实测项目里 `videos/**` 有 **202 个 mp4**，但其中 200 个是**逐镜中间产物**
//   （`EP01-P001b-v2-loud.mp4` 这种）—— 它们**不进发行**，逐个写 AI 元数据是浪费，
//   而且会把这个门禁变成"每天都红 200 行" ⇒ 正是本仓规则 91 说的
//   「**误报多的门禁会被学会忽略 ＝ 等于没有**」。
//   ⇒ 只对**交付成片**报红；其余只统计不判红。判据用**命名约定**（这是行业惯例，
//      也是他们项目里真实存在的约定：`EP01-full.mp4`），并在输出里明说"只查了成片"。
const DELIVER_RE = /(full|final|成片|deliver|preview)/i;
const isDeliver = (p) => DELIVER_RE.test(path.basename(p));
const bin = ffprobe();
const bad = [], ok = [], mid = [];

if (!videos.length) {
  console.log(`\n=== AI 标识门禁 · ${path.basename(ROOT)} ===\n⏭ 没找到交付视频（${[...VIDEO_EXT].join('/')}）⇒ 跳过隐式标识检查`);
} else if (!bin) {
  console.log(`\n=== AI 标识门禁 · ${path.basename(ROOT)} ===\n❌ 找不到 ffprobe，无法读元数据 ⇒ 判据① 未执行（**这是 fail-closed，不算通过**）`);
  bad.push({ kind: 'ffprobe-missing' });
} else {
  for (const v of videos) {
    const r = tagsOf(bin, v);
    const rec = { file: path.relative(ROOT, v), hit: r.hit, err: r.err };
    if (!isDeliver(v)) { mid.push(rec); continue }   // 逐镜中间产物：只统计，不判红
    if (r.hasAi) ok.push(rec); else bad.push({ kind: 'no-ai-tag', ...rec });
  }
}

// 判据②：显式标识登记
let label = null, labelErr = null;
if (fs.existsSync(LABEL_FILE)) {
  try { label = JSON.parse(fs.readFileSync(LABEL_FILE, 'utf8').replace(/^\uFEFF/, '')) } catch (e) { labelErr = e.message }
}

if (JSON_OUT) {
  console.log(JSON.stringify({ root: ROOT, videos: videos.length, deliverable: ok.length + bad.length, labeled: ok.length, bad, midCount: mid.length, label, labelErr }, null, 1));
  process.exit(bad.length || !label ? 1 : 0);
}

console.log(`\n=== AI 标识门禁 · ${path.basename(ROOT)} ===`);
console.log(`扫到视频 ${videos.length} 个：**交付成片 ${ok.length + bad.length} 个**（判据用命名约定 full/final/成片/deliver/preview）`);
console.log(`另有 ${mid.length} 个**逐镜中间产物**——不进发行，只统计不判红（避免门禁每天红 200 行被学会忽略）\n`);
console.log(`成片里：隐式标识已带 ${ok.length} 个｜**缺标识 ${bad.length} 个**\n`);

if (ok.length) {
  for (const r of ok.slice(0, 8)) console.log(`  ✅ ${r.file}（元数据含「${r.hit}」）`);
  if (ok.length > 8) console.log(`  …… 另有 ${ok.length - 8} 个同样合规`);
}

if (bad.length && bad[0].kind === 'no-ai-tag') {
  console.log('\n❌ 这些交付视频**没有隐式 AI 标识**（平台协议 5.7 ＋ 标识办法都要求）：');
  for (const r of bad) console.log(`  · ${r.file}${r.err ? '  (ffprobe: ' + r.err + ')' : ''}`);
  console.log('\n  补法（不重编码、只写元数据）。**B站社区公约要求的确切文本是「含AI生成内容」**：');
  console.log('    ffmpeg -i in.mp4 -c copy -metadata comment="含AI生成内容" -metadata description="本片含AI生成内容" out.mp4');
  console.log('  ⚠️ 交付时请**用 out.mp4**；只标注在文案里**不等于**隐式标识。');
  console.log('  📌 依据：B站社区公约「如发布含有可能导致他人被误导的 AI生成内容时，请添加【含AI生成内容】」');
  console.log('     （2026-10-11 抓取存证 D:\\dsh\\research\\bili\\convention-sections.txt）');
}

if (!label) {
  console.log(`\n❌ 缺 ${path.basename(LABEL_FILE)}（**显式标识的登记**）${labelErr ? '：' + labelErr : ''}`);
  console.log('   最少要写清：画面上的显著标识写什么字、放哪个角、从哪版起生效、投哪些平台。示例：');
  console.log('   {');
  console.log('     "explicit": { "enabled": true, "text": "含AI生成内容", "corner": "upper-right", "since": "2026-10" },');
  console.log('     "implicit": { "metadata_fields": ["comment", "description"] },');
  console.log('     "platforms": ["bilibili"],');
  console.log('     "note": "B站社区公约要求的确切文本=【含AI生成内容】；协议 5.7 要求显著方式标识；标识办法 2025-09-01 施行（显式＋隐式）"');
  console.log('   }');
} else {
  console.log(`\n✅ ${path.basename(LABEL_FILE)} 在位（显式标识已登记：${label?.explicit?.text || '（未写 text）'}）`);
}

console.log('\n⚠️ **不可机检、必须人工核的一条**：');
console.log('   标识**是否真的画进了画面**（显著、可读、不遮挡剧情）—— 机器判不了（要 OCR 或人眼）。');
console.log('   ⇒ 交付前**打开成片看一眼**。本门禁绿了**不等于**标识做全了（照本仓 notGateable 的做法写明，');
console.log('     防止后人误以为"门禁绿 = 全覆盖"）。');

process.exit(bad.length || !label ? 1 : 0);

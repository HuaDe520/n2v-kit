#!/usr/bin/env node
/**
 * _qa-batch-check.mjs —— **出图交付前自检门的驱动封装**（T49 落地件，2026-09-13 gen17）
 *
 * ## 它解决什么（用户点名，最高优先）
 * 用户原话：「**有些明显不一样，明显很丑的你不应该直接看出来吗**」「你不是又有视觉插件…吗」
 * ⇒ 出图驱动必须在**落账/交用户之前**自己跑一遍自检，有 ❌ 就不许安静落账。
 *   （旧状：`_qa-cell-gate.py` 存在但**没接进任何驱动**，等于"写在注释里的规则"。）
 *
 * ## 它做什么
 * 输入一个批次文件 +（可选）result 文件，输出每个 job 的产物路径与原图，逐个跑 `_qa-cell-gate.py`：
 *   · **原图（ref）**：job.refImages[0]（native 锁脸用的那张）> job.refImage > 角色已定稿 front-full
 *   · **角色**：从 job.name 里匹配 `assets/characters/<id>` 的 id（如 `kf3-song-zhenhua-left-full`）
 *   · **景别**：`--expect-kind` 由格位名推断（face > half > full，同 `_qa-cell-gate.py` 的 guess_kind）
 *   · **产物**：result JSON 里的 `file`；没有 result 时按 `D:\dsh\output\comfy\<name>_*.png` 里**最新**一张
 *
 * 输出：`<batch>-gate.json` + 控制台表格；有 ❌ 时 `process.exitCode = 1`。
 *
 * 用法：
 *   node _qa-batch-check.mjs <batch.json> [--result <batch>-result.json] [--json out.json] [--quiet]
 *   node _qa-batch-check.mjs --images "a.png,b.png" --ref "<基准图>" [--kinds "full,half"]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PY = 'D:\\dsh\\ComfyUI\\venv\\Scripts\\python.exe';
const COMFY_OUT = 'D:\\dsh\\output\\comfy';
const CHARS = path.join(ROOT, 'assets', 'characters');

function argval(name, dflt = null) {
  const i = process.argv.indexOf(name);
  if (i >= 0 && i + 1 < process.argv.length) return process.argv[i + 1];
  const hit = process.argv.find((a) => a.startsWith(name + '='));
  return hit ? hit.split('=').slice(1).join('=') : dflt;
}
const QUIET = process.argv.includes('--quiet');

function guessKind(key) {
  const k = String(key || '').toLowerCase();
  if (/face|head|头像|特写/.test(k)) return 'face';
  if (/half|bust|半身/.test(k)) return 'half';
  return 'full';
}

/** 从批次 job 名或文件名里找角色 id（assets/characters/<id> 存在才算） */
function detectChar(name) {
  const s = String(name || '');
  const ids = fs.existsSync(CHARS) ? fs.readdirSync(CHARS) : [];
  // 长 id 优先（避免 `xu-fei` 命中 `xu-fei-2` 之类的短前缀误配）
  for (const id of ids.sort((a, b) => b.length - a.length)) {
    if (s.includes(id)) return id;
  }
  return null;
}

/** 角色已定稿的 front-full（与 _qa-cell-gate.py 的 find_ref 同口径） */
function findRef(charId) {
  const mf = path.join(CHARS, charId, 'manifest.json');
  if (fs.existsSync(mf)) {
    try {
      const m = JSON.parse(fs.readFileSync(mf, 'utf-8'));
      for (const o of Object.values(m.outfits || {})) {
        const c = (o.cells || {})['front-full'] || {};
        if (c.status === 'final' && c.file) {
          const p = path.isAbsolute(c.file) ? c.file : path.join(CHARS, charId, 'refs', c.file.replace(/^[/\\]+/, ''));
          if (fs.existsSync(p)) return p;
        }
      }
    } catch { /* 落到兜底 */ }
  }
  const p = path.join(CHARS, charId, 'refs', 'daily-front-full.png');
  return fs.existsSync(p) ? p : null;
}

/** 产物解析：result.file 优先；否则找 comfy 输出目录里该 prefix 最新的一张 */
function newestOutput(name) {
  if (!fs.existsSync(COMFY_OUT)) return null;
  const pref = String(name).toLowerCase();
  const hit = fs.readdirSync(COMFY_OUT)
    .filter((f) => /\.(png|jpg|jpeg|webp)$/i.test(f) && f.toLowerCase().startsWith(pref))
    .map((f) => ({ f, t: fs.statSync(path.join(COMFY_OUT, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)[0];
  return hit ? path.join(COMFY_OUT, hit.f) : null;
}

function runGate({ ref, cells, keys, kinds, jsonOut }) {
  const args = [path.join(ROOT, '_qa-cell-gate.py'), '--ref', ref, '--cells', cells.join(','),
    '--keys', keys.join(','), '--expect-kind', kinds.join(','), '--json', jsonOut];
  let out = '';
  let code = 0;
  // ⚠️ 必须显式给 UTF-8（gen17 踩过）：Windows 下 Python 的 stdout 默认走 **GBK 代码页**，
  //    脚本里的 ❌/⚠️ 一类字符会直接抛 `UnicodeEncodeError: 'gbk' codec can't encode character '\u274c'`
  //    ⇒ 子进程整个崩掉，而外层只看到"门禁失败"，**真正的原因被自己的输出编码吃掉**。
  const env = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', ORT_LOG_SEVERITY_LEVEL: '3' };
  try {
    // ⚠️ stdio 必须显式接管道：默认 `execFileSync` 会把子进程 stderr **直通到父进程控制台**，
    //    而 onnxruntime 在加载 CUDA provider 失败时会刷十几行十几行的 ANSI 噪声
    //    （实测每次要淹没 60+ 行，把门禁结论埋掉）⇒ 用 `stdio:['ignore','pipe','pipe']` 收走。
    out = execFileSync(PY, args, { encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024, env, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    code = e.status ?? 1;
    out = (e.stdout || '') + (e.stderr || '');
  }
  // onnxruntime 的 provider 告警与结论无关（本机 cuDNN/CUDA 版本不匹配，恒定出现），过滤掉再打印
  out = out.replace(/\r/g, '').split('\n')
    .filter((l) => !/onnxruntime|ProviderLibrary|provider_bridge|cublasLt|MSVC runtime|LoadLibrary|^\s*\[\s*[0-9;]*m/.test(l))
    .join('\n');
  return { code, out };
}

const imagesArg = argval('--images');
let items = [];

if (imagesArg) {
  const cells = imagesArg.split(',').map((s) => s.trim()).filter(Boolean);
  const ref = argval('--ref');
  if (!ref) { console.error('❌ --images 模式必须给 --ref'); process.exit(2); }
  const kinds = (argval('--kinds') || '').split(',').map((s) => s.trim()).filter(Boolean);
  items = cells.map((c, i) => ({ name: path.basename(c), file: path.resolve(c), ref, kind: kinds[i] || guessKind(c) }));
} else {
  const batchPath = process.argv[2];
  if (!batchPath) {
    console.log('用法: node _qa-batch-check.mjs <batch.json> [--result <...-result.json>] [--json out.json] [--quiet]');
    console.log('      node _qa-batch-check.mjs --images "a.png,b.png" --ref "<基准图>" [--kinds "full,half"]');
    process.exit(2);
  }
  const batch = JSON.parse(fs.readFileSync(batchPath, 'utf-8'));
  let resultPath = argval('--result');
  if (!resultPath) {
    const guess = batchPath.replace(/\.json$/i, '-result.json');
    if (fs.existsSync(guess)) resultPath = guess;
  }
  const results = resultPath && fs.existsSync(resultPath) ? JSON.parse(fs.readFileSync(resultPath, 'utf-8')) : [];
  const byName = new Map((Array.isArray(results) ? results : []).map((r) => [r.name, r]));
  for (const job of (batch.jobs || [])) {
    const merged = { ...(batch._common || {}), ...job };
    const charId = detectChar(job.name);
    const rec = byName.get(job.name) || {};
    const file = rec.file || merged.outPath || newestOutput(job.name);
    if (!file || !fs.existsSync(file)) { items.push({ name: job.name, file: null, charId, kind: guessKind(job.name) }); continue; }
    // 基准图优先用 job 自带的参考图；⚠️ 它可能已被归档/清理（历史批次实测：`refs/_clean/fig1.png`
    // 早就没了）⇒ **必须回落到该角色已定稿的 front-full**，否则整批都会因为"基准图不存在"而无法自检
    //（那等于门禁又一次静默失效 —— 正是本代要修的病）。回落情况在汇总里明确打印，不静默。
    let ref = (merged.refImages || [])[0] || merged.refImage || null;
    let refFallback = false;
    if (!ref || !fs.existsSync(ref)) {
      if (charId) { const f = findRef(charId); if (f) { ref = f; refFallback = true; } }
    }
    items.push({ name: job.name, file, ref, refFallback, charId, kind: guessKind(job.name), ok: rec.ok });
  }
}

// 分组：同 ref 的一起送（省一次模型加载）
const groups = new Map();
for (const it of items) {
  if (!it.file || !it.ref) continue;
  const k = `${it.ref}||${it.kind}`;
  if (!groups.has(k)) groups.set(k, { ref: it.ref, kind: it.kind, list: [] });
  groups.get(k).list.push(it);
}

const jsonOut = argval('--json') || (process.argv[2] && !imagesArg ? process.argv[2].replace(/\.json$/i, '-gate.json') : null);
const allRows = [];
let hardFail = 0;
const skipped = items.filter((i) => !i.file || !i.ref);

for (const g of groups.values()) {
  const tmp = path.join(ROOT, `_tmp-gate-${Date.now()}-${allRows.length}.json`);
  const { code, out } = runGate({
    ref: g.ref,
    cells: g.list.map((x) => x.file),
    keys: g.list.map((x) => x.name),
    kinds: g.list.map((x) => x.kind),
    jsonOut: tmp,
  });
  if (!QUIET) console.log(out.replace(/\r/g, '').split('\n').filter((l) => l.trim() && !/onnxruntime|Provider|cublas|MSVC|CUDA/.test(l)).join('\n'));
  if (code !== 0) hardFail++;
  if (fs.existsSync(tmp)) {
    try { allRows.push(...JSON.parse(fs.readFileSync(tmp, 'utf-8'))); } catch { /* ignore */ }
    fs.unlinkSync(tmp);
  }
}

const nBad = allRows.filter((r) => String(r.verdict).startsWith('❌')).length;
console.log(`\n=== 批次自检汇总 ===`);
console.log(`参与自检 ${allRows.length} 张 ｜ ❌ 打回 ${nBad} ｜ ⚠️ 复查 ${allRows.filter((r) => String(r.verdict).startsWith('⚠️')).length} ｜ 👁 待人工确认 ${allRows.filter((r) => String(r.verdict).startsWith('👁')).length}`);
if (allRows.length) {
  console.log('⚠️ **本门不发"通过"**：CCIP 只筛极低分、构图律只判合不合律；"像不像"必须并排看（规则 84）。');
}
if (skipped.length) {
  console.log(`ℹ️ ${skipped.length} 个 job 未参与自检（缺产物或缺原图）：`);
  for (const s of skipped.slice(0, 12)) console.log(`   · ${s.name} 产物=${s.file ? '有' : '缺'} 原图=${s.ref ? '有' : '缺'} 角色=${s.charId || '未识别'}`);
  if (skipped.length > 12) console.log(`   …另有 ${skipped.length - 12} 个`);
}
const fellBack = items.filter((i) => i.refFallback);
if (fellBack.length) {
  console.log(`ℹ️ ${fellBack.length} 个 job 的原参考图已不在盘上 ⇒ 已回落到该角色**已定稿 front-full** 作基准（不静默）：`);
  for (const s of fellBack.slice(0, 8)) console.log(`   · ${s.name}`);
  if (fellBack.length > 8) console.log(`   …另有 ${fellBack.length - 8} 个`);
}
if (jsonOut) {
  fs.writeFileSync(jsonOut, JSON.stringify({ rows: allRows, skipped }, null, 1), 'utf-8');
  console.log(`明细已落盘: ${path.relative(ROOT, jsonOut)}`);
}
process.exitCode = nBad ? 1 : 0;

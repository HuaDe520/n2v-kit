#!/usr/bin/env node
/**
 * _verify-batches.mjs —— 批次表自检（gen7 立规，硬规则 50/54 的机器化）
 *
 * 为什么必须要它：`_batches.json` 里的 `copyTo.match` 是**正则字符串**，写错一个反斜杠就
 * **静默失效**（产物在产物目录里、项目里永远收不到，且零报错）。本项目实测同一个人写的
 * 16 条规则里有过 5 条双重转义（JSON 里 4 个反斜杠 → 解析成 `\\d` → `new RegExp()` 读作"字面反斜杠+d"）。
 * **眼睛看不出来，只能拿真实产物名反测。**
 *
 * 检查四件事：
 *   ① JSON 能解析
 *   ② 每条 copyTo.match 能被 `new RegExp()` 编译
 *   ③ 每条规则能被**至少一个"该批次可能产出的真实文件名"**匹配（按 nameField 造样本名）
 *   ④ 每个 task 的 batch 文件存在、runner 存在、nameField 在 job 里真的存在（否则总管算不出产物名）
 *
 * 用法: node _verify-batches.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const CFG = path.join(ROOT, '_batches.json');

let fail = 0;
const bad = (m) => { console.log('  ❌ ' + m); fail++; };
const ok = (m) => console.log('  ✅ ' + m);
const warn = (m) => console.log('  ⚠️ ' + m);

let cfg;
try { cfg = JSON.parse(fs.readFileSync(CFG, 'utf8')); ok('_batches.json 解析通过'); }
catch (e) { bad('_batches.json 解析失败：' + e.message); process.exit(1); }

// 各驱动实际产出的文件名形如 <name>_00001_<ext>（ComfyUI 的 SaveImage/SaveVideo 编号后缀）
const sampleNames = (name, exts) => exts.map((e) => `${name}_00001_${e}`);

console.log(`\n共 ${cfg.tasks.length} 条批次：`);
for (const t of cfg.tasks) {
  console.log(`\n[${t.key}] ${t.desc ? t.desc.slice(0, 70) : '(无 desc)'}`);
  // ④ 文件与字段
  const batchPath = path.join(ROOT, t.batch);
  if (!fs.existsSync(batchPath)) { bad(`批次文件不存在：${t.batch}`); continue; }
  if (!fs.existsSync(path.join(ROOT, t.runner))) bad(`驱动不存在：${t.runner}`);
  let jobs = [];
  try { jobs = JSON.parse(fs.readFileSync(batchPath, 'utf8')).jobs || []; }
  catch (e) { bad(`${t.batch} 解析失败：${e.message}`); continue; }
  if (!jobs.length) { bad(`${t.batch} 里没有 jobs`); continue; }
  const nf = t.nameField || 'prefix';
  const missingField = jobs.filter((j) => !(j[nf] || j.name || j.prefix));
  if (missingField.length) bad(`${missingField.length}/${jobs.length} 个 job 里找不到 nameField="${nf}" → 总管算不出产物名`);
  else ok(`${jobs.length} 个 job 都有 nameField="${nf}"`);

  // ②③ copyTo 反测
  const exts = t.artifactExt || ['.png', '.mp4'];
  const allSamples = jobs.flatMap((j) => sampleNames(j[nf] || j.name || j.prefix, exts));
  for (const rule of t.copyTo || []) {
    let re;
    try { re = new RegExp(rule.match); }
    catch (e) { bad(`copyTo 正则编译失败：${rule.match} → ${e.message}`); continue; }
    const hit = allSamples.find((n) => re.test(n));
    if (hit) ok(`copyTo 命中：${rule.match}  →  ${hit}  ⇒ ${rule.dest}`);
    else {
      bad(`copyTo **匹配不到任何本批产物名**：${rule.match}`);
      console.log(`      本批可能的产物名样本：${allSamples.slice(0, 3).join(' , ')}${allSamples.length > 3 ? ' …' : ''}`);
      console.log(`      ⚠️ 常见原因：JSON 里写成了 4 个反斜杠（\\\\d）→ 解析成 \\\\d → 读作"字面反斜杠+d"。正解＝JSON 里写 **2 个**（\\d）`);
    }
  }
  if (!(t.copyTo || []).length) warn('没有 copyTo（产物只会被收进 STV_OUT，不会进项目目录——确认这是有意为之）');
}

console.log(`\n${fail ? '❌ 发现 ' + fail + ' 个问题' : '✅ 全部通过'}`);
process.exit(fail ? 1 : 0);

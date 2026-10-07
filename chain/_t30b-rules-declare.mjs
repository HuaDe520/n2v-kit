#!/usr/bin/env node
/**
 * _t30b-rules-declare.mjs -- 往 cost-gate 的 `rules.json` 的 `coverage` 里**追加一条手册声明**。
 *
 * 为什么要有它：`_chk-gate-rules.mjs` 的判据之一是「**每本手册都已声明**」——
 * 往经验目录里**新加一个 .md** 而不在 `coverage` 里声明，门禁就报红（本次实测：
 * 归档 `n2v-experience-full-20261007.md` 后立刻红了一条「未声明」）。
 * 这条规矩本身是对的（**没声明的裸奔手册**正是这个项目最怕的东西），
 * 但手工往 46 KB 的 JSON 里插一条**极易插坏**（本项目被 ASCII 双引号坑过一次，硬规则 41）。
 * ⇒ 用脚本做：**JSON 解析 → 去重检查 → 插入 → 严格 JSON 回读校验 → 原子写（无 BOM）**。
 *
 * 用法：node _t30b-rules-declare.mjs <rules.json> <f> <s> [why]
 *   例：node _t30b-rules-declare.mjs <path> exp/n2v-experience-full-20261007.md noTrigger "历史快照……"
 */
import fs from 'node:fs';
import path from 'node:path';

const [file, f, s, why] = process.argv.slice(2);
if (!file || !f || !s) {
  console.error('usage: node _t30b-rules-declare.mjs <rules.json> <f> <s> [why]');
  process.exit(2);
}
if (!fs.existsSync(file)) { console.error('❌ 找不到 ' + file); process.exit(2) }

const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
let doc;
try { doc = JSON.parse(raw) } catch (e) { console.error('❌ 源文件不是合法 JSON：' + e.message); process.exit(2) }

// ⚠️ `coverage` 不是数组而是**对象** `{note, statusMeaning, items[]}`（实测踩到：
//    第一版直接 `Array.isArray(doc.branches.coverage)` ⇒ 报"找不到 coverage 数组"而**真相是形状不同**）。
//    所以这里同时兼容两种形状，并把实际形状打出来。
const covBox = doc.branches && doc.branches.coverage;
const cov = Array.isArray(covBox) ? covBox : (covBox && Array.isArray(covBox.items) ? covBox.items : null);
if (!Array.isArray(cov)) {
  console.error('❌ 找不到手册声明清单（branches.coverage 既不是数组，也没有 .items 数组）');
  console.error('   实际形状：' + (covBox === undefined ? 'undefined' : Object.keys(covBox).join(',')));
  process.exit(2);
}
if (cov.some((x) => x && x.f === f)) { console.log('✅ 已声明过（幂等跳过）：' + f); process.exit(0) }

const entry = { f, s };
if (why) entry.why = why;
cov.push(entry);

const out = JSON.stringify(doc, null, 1);
// 原子写（临时文件 + rename），**无 BOM** —— host 用 JSON.parse 读，BOM 会让它读空
const tmp = file + '.tmp-declare';
fs.writeFileSync(tmp, out, 'utf8');
fs.renameSync(tmp, file);

// 回读校验：必须是合法 JSON、条目在、且**原有条目数只增**
const BACK_ITEMS=(d)=>{const c=d.branches&&d.branches.coverage;return Array.isArray(c)?c:(c&&Array.isArray(c.items)?c.items:[])};
const back = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const ok = BACK_ITEMS(back).some((x) => x && x.f === f)
  && BACK_ITEMS(back).length === cov.length
  && back.pitfalls.length === doc.pitfalls.length;
console.log(`coverage：${cov.length - 1} → ${BACK_ITEMS(back).length} 条`)
console.log(ok ? `✅ 已声明 ${f}（s=${s}），严格 JSON 回读通过` : '❌ 回读校验失败');
process.exit(ok ? 0 : 1);

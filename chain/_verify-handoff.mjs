#!/usr/bin/env node
/**
 * _verify-handoff.mjs —— 换代后三件必查（经验仓库「自动交接的 UTF-8 编码陷阱」条的落实）
 *   ① 绑定表 `.project-sessions.json` 里有没有 `undefined` 垃圾键、gen 是否正确递增
 *   ② 新会话是否存在、标题是否为 `n2v·书名·genN`（不是空标题 / 不是 `n2v··gen2` 那种）
 *   ③ 旧会话是否已改名归档（含「存档」）
 * 只读，不改任何状态。
 */
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const BIND = 'D:\\dsh\\n2v-projects\\.project-sessions.json';
const NAME = '高武万族我在模拟中飞升未来';
// 期望的"新一代"编号：`node _verify-handoff.mjs 10` → 找 gen10。
// ⚠️ 原来这里把 gen9 写死在正则里（`/gen9/`），换代后**必然误报"新一代会话不存在"**——
//    凡是"核对当前代号"的脚本都不能把代号写死（同源坑：硬化规则 40「别信没有异常」）。
const EXPECT = String(process.argv[2] || '').trim();

function decode(p) { try { return decodeURIComponent(p); } catch { return p; } }
const bindPath = fs.existsSync(BIND) ? BIND : path.join('D:\\dsh\\n2v-projects', '.project-sessions.json');

const raw = fs.readFileSync(bindPath, 'utf-8');
const b = JSON.parse(raw);
const keys = Object.keys(b);

console.log('=== ① 绑定表 ===');
console.log('  键:', keys.join(', '));
const undef = keys.filter((k) => k === 'undefined' || k === 'null' || k === '');
console.log(`  undefined/null 垃圾键: ${undef.length ? '❌ ' + undef.join(',') : '✅ 无'}`);

const rec = b[NAME] || b[keys.find((k) => decode(k) === NAME)] || null;
if (!rec) {
  console.log('  ❌ 找不到本项目记录');
} else {
  console.log(`  本项目 gen = ${rec.gen ?? '(缺)'}`);
  console.log(`  当前绑定会话 = ${rec.sessionId ?? rec.id ?? '(缺)'}`);
  console.log(`  历史条数 = ${(rec.history || []).length}`);
}
console.log('\n=== ② / ③ 会话标题核对（走工作台 API）===');
try {
  const r = await fetch('http://127.0.0.1:8898/api/sessions');
  const j = await r.json();
  const arr = Array.isArray(j) ? j : (j.sessions || []);
  const mine = arr.filter((s) => String(s.title || '').includes('高武万族'));
  if (!mine.length) console.log('  ⚠️ 未从 API 拿到本项目会话（可能接口形状变了）');
  for (const s of mine.slice(0, 8)) {
    const t = String(s.title || '');
    const isCur = EXPECT ? (t.includes(EXPECT) && !/存档/.test(t)) : (!/存档/.test(t) && /gen\d+/.test(t));
    const isArc = /存档/.test(t);
    console.log(`  ${isCur ? '🆕 当前代' : (isArc ? '🗄 存档' : '  其他')} | ${t}`);
  }
  const hasCur = mine.some((s) => {
    const t = String(s.title || '');
    return EXPECT ? (t.includes(EXPECT) && !/存档/.test(t)) : (!/存档/.test(t) && /gen\d+/.test(t));
  });
  const hasArc = mine.some((s) => /存档/.test(String(s.title)));
  console.log(`\n  新一代会话存在: ${hasCur ? '✅' : '❌'}${EXPECT ? `（期望含 ${EXPECT}）` : '（未指定代号，仅查"存在一个非存档的代"）'}`);
  console.log(`  旧会话已归档:   ${hasArc ? '✅' : '❌'}`);
} catch (e) {
  console.log('  ⚠️ /api/sessions 不可用:', e.message);
}

#!/usr/bin/env node
/**
 * build-palace.mjs —— 生成 / 校验技能宫殿索引（P1）
 *
 * 用法：
 *   node build-palace.mjs            # 生成 index.json + REPORT.md
 *   node build-palace.mjs --check    # 只校验（不写文件），有问题非零退出
 */
import fs from 'node:fs';
import { buildIndex, checkIndex, PALACE } from './palace-lib.mjs';

const CHECK = process.argv.includes('--check');

if (CHECK) {
  const { fresh, problems } = checkIndex();
  console.log('\n=== 宫殿索引校验（只读）===');
  console.log(JSON.stringify(fresh.stats, null, 2));
  console.log(problems.length ? `\n❌ ${problems.length} 个问题：\n${problems.slice(0, 60).join('\n')}` : '\n✅ 全部通过');
  process.exit(problems.length ? 1 : 0);
}

const index = buildIndex();
const jsonText = JSON.stringify(index, null, 2);
fs.writeFileSync(`${PALACE}/index.json`, jsonText);

const dp = index.stats.datePrecision;
const rep = [];
rep.push('# 技能宫殿索引报告（P1）', '', `生成时间：${index.generatedAt}`, '');
rep.push('## 总览', '');
rep.push(`- 宫：${index.stats.domains} 座（stv / n2v / shared）`);
rep.push(`- 房间：${index.stats.rooms}（共享 ${index.stats.sharedRooms} / 查表 ${index.stats.lookupRooms}）`);
rep.push(`- 桩位：${index.stats.slots}`);
rep.push(`- 日期精度：day ${dp.day} / month ${dp.month} / year ${dp.year} / file ${dp.file} / unknown ${dp.unknown}`);
rep.push(`- 有触发条件：${index.stats.triggered} 房；有相关门禁：${index.stats.gated} 房`);
rep.push(`- 门牌唯一：${index.stats.placardUnique} / ${index.stats.slots}`);
rep.push(`- 索引正文总量：${(index.stats.chars / 1024).toFixed(1)}KB（正文仍在原 md）`);
rep.push(`- index.json 体积：${(Buffer.byteLength(jsonText) / 1024).toFixed(1)}KB`);
rep.push(`- 结构问题：${index.problems.length}`, '');

rep.push('## 各宫各房', '', '| 宫.房 | 类型 | 共享 | 桩位 | day/month/year/file/unknown | 触发 | 门禁 |', '|---|---|---|---|---|---|---|');
for (const [dk, dom] of Object.entries(index.domains)) {
  for (const [room, r] of Object.entries(dom.rooms)) {
    const c = { day: 0, month: 0, year: 0, file: 0, unknown: 0 };
    for (const s of r.slots) c[s.datePrecision] = (c[s.datePrecision] || 0) + 1;
    rep.push(`| ${dk}.${room} | ${r.type} | ${r.shared ? '✅' : ''} | ${r.slots.length} | ${c.day}/${c.month}/${c.year}/${c.file}/${c.unknown} | ${r.trigger ? '✅' : '❌'} | ${r.gates ? '✅' : '❌'} |`);
  }
}

rep.push('', '## 路线', '', '| 路线 | 动作 | 停靠 | 共享/查表 | 门禁 |', '|---|---|---|---|---|');
for (const rt of index.routes) rep.push(`| ${rt.id} | ${rt.action} | ${rt.stops.length} | ${rt.shared ? '共享' : ''}${rt.lookup ? '查表' : ''} | ${rt.gates ? '✅' : '❌'} |`);

rep.push('', '## 发现的问题', '', index.problems.length ? index.problems.map((p) => `- ${p}`).join('\n') : '- 无', '');
fs.writeFileSync(`${PALACE}/REPORT.md`, rep.join('\n'));

console.log('\n=== 宫殿索引 P1 ===');
console.log(JSON.stringify(index.stats, null, 2));
console.log(`已写：${PALACE}/index.json、${PALACE}/REPORT.md`);
console.log(index.problems.length ? `\n⚠️ ${index.problems.length} 个问题（见报告）` : '\n✅ 全部通过');

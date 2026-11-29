#!/usr/bin/env node
/**
 * _chk-palace.mjs —— 宫殿门禁（P1/P2）
 *
 * 校验：
 *   ① 坐标唯一、门牌唯一；
 *   ② 每桩锚点可定位（源文件未变：sourceHash 一致）；
 *   ③ 路线覆盖：每条路线都能解析到房；非查表房停靠数 >0；每房至少被一条路线停靠；
 *   ④ 日期：不允许 unknown（无内联日期时已用 git-file 兜底）；
 *   ⑤ 共享房/查表房语义：shared 可被多宫停靠，lookup 允许 0 桩。
 *
 * 用法：node _chk-palace.mjs [--json]
 * 退出码：0 全绿；1 有问题。
 */
import { checkIndex } from './palace-lib.mjs';

const JSON_OUT = process.argv.includes('--json');
const { fresh, problems } = checkIndex();

const unknown = Object.values(fresh.domains).flatMap((d) => Object.values(d.rooms))
  .flatMap((r) => r.slots).filter((s) => s.datePrecision === 'unknown').length;
if (unknown > 0) problems.push(`仍有 ${unknown} 桩无日期（应回填为 git-file）`);

const result = {
  stats: fresh.stats,
  routes: fresh.routes.length,
  problems,
};
if (JSON_OUT) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log('\n=== 宫殿门禁 _chk-palace ===');
  console.log(JSON.stringify(fresh.stats, null, 2));
  console.log(`路线：${fresh.routes.length} 条（共享 ${fresh.routes.filter((r) => r.shared).length} / 查表 ${fresh.routes.filter((r) => r.lookup).length}）`);
  console.log(problems.length ? `\n❌ ${problems.length} 个问题：\n${problems.slice(0, 80).join('\n')}` : '\n✅ 全部通过');
}
process.exit(problems.length ? 1 : 0);

#!/usr/bin/env node
/**
 * _exp-for2.mjs —— 路线播放器（P2）
 *
 * 用法：
 *   node _exp-for2.mjs --list                  # 列出全部路线
 *   node _exp-for2.mjs stv.h3-video            # 按路线打印停靠桩（正文 + 门禁）
 *   node _exp-for2.mjs h3-video                # 按房名打印（等价于该房全部桩）
 *   node _exp-for2.mjs --compat h3-video       # 兼容模式：逐字节复刻旧 _exp-for.mjs 输出
 *   node _exp-for2.mjs --json stv.h3-video     # 路线 JSON（给门禁/脚本用）
 */
import fs from 'node:fs';
import { buildIndex, parseRoom, SCENE } from './palace-lib.mjs';

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const key = args.find((a) => !a.startsWith('--'));
const index = buildIndex();

function allRooms() {
  const out = [];
  for (const [dk, dom] of Object.entries(index.domains)) {
    for (const [room, r] of Object.entries(dom.rooms)) out.push({ dk, room, r });
  }
  return out;
}

function findRoom(stem) {
  return allRooms().find((x) => x.room === stem);
}

function findRoute(k) {
  return index.routes.find((r) => r.id === k)
    || index.routes.find((r) => r.room === k)
    || (findRoom(k) ? { id: `${findRoom(k).dk}.${k}`, domain: findRoom(k).dk, room: k, shared: findRoom(k).r.shared, lookup: findRoom(k).r.type === 'lookup', action: '（按房名直接打印）', gates: findRoom(k).r.gates, stops: findRoom(k).r.slots.map((s) => s.coord) } : null);
}

function bodyOf(roomStem) {
  const parsed = parseRoom(roomStem, true);
  const map = new Map(parsed.slots.map((s) => [s.coord, s.bodyText]));
  return map;
}

function compat(stem) {
  const found = findRoom(stem);
  if (!found) { console.log(`❌ 没有场景「${stem}」`); process.exit(1); }
  const text = fs.readFileSync(found.r.file, 'utf8');
  const gates = (text.match(/本场景相关门禁：(.+)/) || [])[1] || '（本册未写门禁）';
  console.log(text);
  console.log('\n' + '─'.repeat(60));
  console.log('🔴 本场景必须跑的门禁：' + gates);
  console.log('   （做完再跑一遍；红的就是还没做完）');
}

function printRoute(route) {
  const room = findRoom(route.room);
  if (!room) { console.log(`❌ 路线指向不存在的房：${route.id}`); process.exit(1); }
  const bodies = bodyOf(route.room);
  console.log(`\n=== 路线 ${route.id} ===`);
  console.log(`动作：${route.action}`);
  console.log(`宫：${room.dk} ｜ 房：${room.room} ｜ 类型：${room.r.type} ｜ 停靠：${route.stops.length}`);
  console.log(`门禁：${route.gates || '（未写）'}`);
  console.log('---');
  route.stops.forEach((coord, i) => {
    const slot = room.r.slots.find((s) => s.coord === coord);
    if (!slot) return;
    const dateLabel = slot.datePrecision === 'file' ? `文件日期 ${slot.date}（兜底）` : `${slot.date || '无日期'}（${slot.datePrecision}）`;
    console.log(`\n[${String(i + 1).padStart(2, '0')}/${route.stops.length}] ${coord} ｜ ${slot.placard} ｜ ${dateLabel}`);
    console.log((bodies.get(coord) || '').trimEnd());
  });
  console.log('\n' + '─'.repeat(60));
  console.log(`🔴 本路线必须跑的门禁：${route.gates || '（未写）'}`);
  console.log('   （做完再跑一遍；红的就是还没做完）');
}

if (flags.has('--list')) {
  console.log(`\n=== 宫殿路线（${index.routes.length} 条）===`);
  for (const r of index.routes) {
    console.log(`${r.id.padEnd(28)} 停靠 ${String(r.stops.length).padStart(3)} ${r.shared ? '[共享]' : ''}${r.lookup ? '[查表]' : ''}  ${r.action}`);
  }
  process.exit(0);
}

if (!key) {
  console.log('用法：node _exp-for2.mjs <路线id|房名> ｜ --list ｜ --compat <房名> ｜ --json <路线id>');
  process.exit(1);
}

const route = findRoute(key);
if (!route) { console.log(`❌ 没有路线/房「${key}」。可用：\n${index.routes.map((r) => r.id).join('\n')}`); process.exit(1); }

if (flags.has('--compat')) { compat(key); process.exit(0); }
if (flags.has('--json')) { console.log(JSON.stringify(route, null, 2)); process.exit(0); }

if (route.stops.length === 0 && !route.lookup) {
  console.log(`⚠️ 路线 ${route.id} 没有停靠（房类型 ${findRoom(route.room)?.r.type}）`);
}
printRoute(route);

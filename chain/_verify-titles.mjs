#!/usr/bin/env node
/**
 * _verify-titles.mjs —— 用 DSH RPC 直接查会话标题（换代后核对标题的**权威路径**）
 *
 * 为什么需要（2026-09-12 gen9，一条**假警报**换来的）：
 *   `_verify-handoff.mjs` 走工作台 `/api/sessions` 核对标题，但该接口**对所有会话都返回空 title**
 *   （实测 56 个会话的 `"title":""` 全是空串）→ 于是它报「新一代会话存在 ❌ / 旧会话已归档 ❌」，
 *   而实际换代完全成功（`_do-handoff.mjs --go` 回执 `ok:true, gen:10, archivedOld:…`）。
 *   **教训：核对"当前状态"不要只信一个接口的一种形状** —— 换个权威源再问一次，别把假警报当故障。
 *
 * 认证方式（照抄本机既有的可用样例 `D:\dsh\script-to-video-ui\_test-tokens.mjs`）：
 *   直接打 3080 需要 token（否则 **401 unauthorized**）；token 在 `dsh-web.log` 里，
 *   形如 `dsh web: http://127.0.0.1:3080/?token=…` → 用它换 cookie，再用 cookie 调 RPC。
 *   RPC 形状（硬规则 36）：`POST /api/session/list`，body `{type:'client-request', rpcId, method, payload:{args:{_request:{}}}}`。
 *
 * 用法: node _verify-titles.mjs [关键词=高武万族]
 */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
const KEY = process.argv[2] || '高武万族';
const BASE = 'http://127.0.0.1:3080';
const LOG = 'D:\\dsh\\script-to-video-ui\\dsh-web.log';

let cookie = '';
try {
  const txt = fs.readFileSync(LOG, 'utf8');
  const hits = [...txt.matchAll(/dsh web:\s*(http:\/\/127\.0\.0\.1:\d+\/\?token=\S+)/g)];
  if (!hits.length) throw new Error('日志里没找到 dsh web: …?token= 行');
  const r1 = await fetch(hits[hits.length - 1][1], { redirect: 'manual' });
  const sc = r1.headers.getSetCookie ? r1.headers.getSetCookie() : [];
  cookie = sc.map((c) => c.split(';')[0]).join('; ');
  if (!cookie) throw new Error('换 cookie 失败（Set-Cookie 为空）');
} catch (e) {
  console.log(`⚠️ 取 token 失败：${e.message}`);
  console.log('   → 若 DSH 是热启动（没写日志），此脚本拿不到 token；这不代表换代失败。');
  console.log('   → 备用判据：看 `D:\\dsh\\n2v-projects\\.project-sessions.json`（绑定表由服务端写，含它认可的标题）。');
  process.exit(2);
}

async function call(method, args) {
  const r = await fetch(`${BASE}/api/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ type: 'client-request', rpcId: randomUUID(), method, payload: { args } }),
  });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, result: j?.result, raw: j };
}

const L = await call('session/list', { _request: {} });
const items = L?.result?.value?.items || L?.result?.items || [];
if (!items.length) {
  console.log(`HTTP ${L.status} —— 拿不到会话列表`);
  console.log(JSON.stringify(L.raw).slice(0, 500));
  console.log('\n⚠️ 401=token 失效 / 404=方法名不对 / 200 而 ok:false=载荷形状不对（硬规则 36）');
  process.exit(1);
}

const titleOf = (s) => String(s?.projections?.values?.title ?? s?.title ?? '');
const mine = items.filter((x) => titleOf(x).includes(KEY));
console.log(`会话总数 ${items.length}，匹配「${KEY}」的 ${mine.length} 个：\n`);
for (const s of mine.sort((a, b) => titleOf(b).localeCompare(titleOf(a)))) {
  const t = titleOf(s);
  const tag = /存档/.test(t) ? '🗄 存档' : (/gen\d+/.test(t) ? '🆕 当前代' : '  其他');
  console.log(`  ${tag} | gen=${(t.match(/gen(\d+)/) || [])[1] || '-'} | ${s.sessionId}`);
}
const cur = mine.filter((s) => /gen\d+/.test(titleOf(s)) && !/存档/.test(titleOf(s)));
const arc = mine.filter((s) => /存档/.test(titleOf(s)));
// ⚠️ 只列"非存档"会有假阳性：gen3（session-8ca01b68）是**早期手工建的项目会话**，
//    从没走过换代改名流程 → 标题里既没有「存档」也没有被归档。真正的"当前代"判据是
//    **绑定表 `.project-sessions.json` 里那个 sessionId**，不是"标题里带 gen 且不带存档"。
let bound = null;
try {
  const BINDP = 'D:\\dsh\\n2v-projects\\.project-sessions.json';
  if (!fs.existsSync(BINDP)) throw new Error('绑定表不存在: ' + BINDP);
  const b = JSON.parse(fs.readFileSync(BINDP, 'utf8'));
  const rec = b[KEY] || b[Object.keys(b).find((k) => k.includes(KEY))];
  bound = rec?.sessionId || null;
  if (!bound) throw new Error(`绑定表里 ${KEY} 的 sessionId 为空（键: ${Object.keys(b).join(',')}）`);
} catch (e) {
  console.log(`  ⚠️ 读绑定表失败：${e.message}`);
}
const isCur = (s) => (bound ? s.sessionId === bound : (/gen\d+/.test(titleOf(s)) && !/存档/.test(titleOf(s))));
console.log(`\n  绑定表指向的当前会话: ${bound || '(读不到)'}`);
console.log(`  它是本列表里的:       ${cur.concat(arc).some(isCur) ? '✅' + titleOf(cur.concat(arc).find(isCur)) : '❌'}`);
console.log(`  已归档会话:           ${arc.length ? '✅ ' + arc.length + ' 个' : '❌'}`);
const now = cur.concat(arc).find(isCur);
if (now) {
  const v = now.projections?.values || {};
  const cp = v.contextPressure || {};
  console.log(`\n  当前代用量：pressureTokens=${cp.pressureTokens ?? '?'} / window=${cp.contextWindow ?? '?'}`
    + `（${cp.pressureTokens && cp.contextWindow ? (cp.pressureTokens / cp.contextWindow * 100).toFixed(1) + '%' : '?'}）`);
}

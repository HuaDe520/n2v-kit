#!/usr/bin/env node
// serve-workbench.mjs — novel-to-video 工作台服务（Launcher：搜书建项目 / 新建项目 / 项目文件 HTTP）
// 用法: node serve-workbench.mjs [项目根目录] [端口]
//   项目根默认 D:\dsh\n2v-projects；端口默认 8898 → http://127.0.0.1:8898/
// 页面: http://127.0.0.1:<端口>/         总览 + 🔍搜书一键建项目 + 新建项目
//       http://127.0.0.1:<端口>/p/<项目>/workbench.html
// API:  GET  /api/projects         项目列表
//       GET  /api/search?platform=fanqie&q=关键词     搜书（封面/简介/状态）
//       POST /api/new-project      新建 {name,title,author,status,form,sourceUrl,crawlMax}
//       GET  /api/crawl-status?name=   某项目爬取状态
// 番茄搜索机制（2026-09-10 实测）：搜索/正文接口均带 a_bogus 签名 →
//   内部懒启动一个隐身 Edge（CDP），先暖首页种 cookie 再导航搜索页，捕获页面自己发起的
//   签名搜索响应；书名/简介是 PUA 密文，用 tools/deobfuscate-fanqie.mjs 码表还原。

/* --- 可移植根（2026-11-30）：本机绝对路径一律可被环境变量覆盖 ---
 * N2V_KIT / N2V_PROJECTS / N2V_OUTPUT / N2V_UI；未设置时回退本机默认（行为与旧版一致）。
 * install.ps1 写这四个用户级变量 ⇒ clone 到任意路径都能跑。 */
function n2vRoot(kind) {
  const d = { kit: 'D:/dsh/n2v-kit', projects: 'D:/dsh/n2v-projects', output: 'D:/dsh/output', ui: 'D:/dsh/script-to-video-ui' }
  const v = process.env['N2V_' + String(kind).toUpperCase()]
  return (v && String(v).trim()) || d[kind]
}
function n2vUrl(kind, rest) { return 'file://' + (n2vRoot(kind) + rest).replace(/\\/g, '/') }

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { pickMode, decodeWithMode } from './deobfuscate-fanqie.mjs';
const { readJson: readStateJson, writeJsonAtomic, withLock } = await import(n2vUrl('kit', '/shared/state-store.mjs'));

const DSH_WEB = process.env.DSH_WEB_URL || 'http://127.0.0.1:3080';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(__dirname, '..');
const INIT_MJS = path.join(__dirname, 'init-project.mjs');
const CRAWL_MJS = path.join(__dirname, 'crawl-novel.mjs');
const ROOT = path.resolve(process.argv[2] || 'D:\\dsh\\n2v-projects');
const ROOT_FWD = ROOT.replace(/\\/g, '/');
let PORT = parseInt(process.argv[3] || '8898', 10);
fs.mkdirSync(ROOT, { recursive: true });

const NAME_RE = /^[A-Za-z0-9_\-\u4e00-\u9fa5]{1,60}$/;
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.jsonl': 'application/json; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.srt': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav',
};
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function readJson(p) {
  try {
    let t = fs.readFileSync(p, 'utf-8');
    if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
    return JSON.parse(t);
  } catch (e) { return null; }
}
function isCrawlingNow(idx) {
  // 正在爬 = 服务内任务在跑；或崩溃后孤儿爬虫仍在写心跳（90s 内活跃且没到 total）
  const fresh = idx.lastActiveAt && Date.now() - idx.lastActiveAt < 90000;
  if (!fresh) return false;
  const done = (idx.chapters || []).filter((c) => c.ok).length;
  return !(idx.total && done >= idx.total);
}
function listProjects() {
  const out = [];
  const binds = readBinds();
  if (!fs.existsSync(ROOT)) return out;
  for (const d of fs.readdirSync(ROOT, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const jf = path.join(ROOT, d.name, 'project.json');
    if (!fs.existsSync(jf)) continue;
    const j = readJson(jf) || {};
    const P = j.project || {};
    const idx = readJson(path.join(ROOT, d.name, 'bookshelf/raw/_index.json')) || {};
    const ok = (idx.chapters || []).filter((c) => c.ok).length;
    const last = [...(idx.chapters || [])].reverse().find((c) => c.ok);
    out.push({
      name: d.name,
      novelTitle: P.novelTitle || '',
      status: P.status || '',
      sentinel: P.sentinelChapter || 0,
      updated: P.updated || '',
      hasWb: fs.existsSync(path.join(ROOT, d.name, 'workbench.html')),
      crawled: ok,
      totalCrawl: idx.total || 0,
      lastTitle: last ? last.title : '',
      crawling: isCrawlingNow(idx),
      hasSource: !!(j.book && j.book.source),
      boundSession: (binds[d.name] && binds[d.name].sessionId) || '',
      boundGen: (binds[d.name] && binds[d.name].gen) || 0,
      boundHistory: (binds[d.name] && binds[d.name].history) || [],
    });
  }
  return out.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
}

/* ================= 番茄搜索（懒启动 CDP 会话） ================= */
let fqSession = null;
async function getFqSession() {
  if (fqSession) return fqSession;
  const prof = path.join(ROOT, '.fq-search-prof');
  fs.rmSync(prof, { recursive: true, force: true });
  fs.mkdirSync(prof, { recursive: true });
  const port = 9270 + Math.floor(Math.random() * 25);
  const child = spawn(EDGE, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--disable-blink-features=AutomationControlled',
    '--lang=zh-CN', '--window-size=1366,900', '--user-agent=' + UA,
    '--user-data-dir=' + prof, '--remote-debugging-port=' + port, 'about:blank',
  ], { stdio: 'ignore' });
  let ws = null;
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch('http://127.0.0.1:' + port + '/json');
      const list = await r.json();
      const p = list.find((t) => t.type === 'page');
      if (p) { ws = new WebSocket(p.webSocketDebuggerUrl); break; }
    } catch (e) { /* up? */ }
    await new Promise((r2) => setTimeout(r2, 250));
  }
  if (!ws) { child.kill(); throw new Error('搜索浏览器启动失败'); }
  await new Promise((r) => { ws.onopen = r; });
  let msgId = 0; const pending = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  const send = (method, params) => new Promise((res) => { const id = ++msgId; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); });
  const evl = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, timeout: 60000 });
    if (r.result && r.result.exceptionDetails) throw new Error(String((r.result.exceptionDetails.exception || {}).description || '').slice(0, 200));
    return r.result && r.result.result ? r.result.result.value : undefined;
  };
  await send('Network.enable');
  await send('Page.enable');
  // 暖 cookie：先访问一次首页
  await send('Page.navigate', { url: 'https://fanqienovel.com/' });
  await new Promise((r) => setTimeout(r, 5000));
  fqSession = { child, ws, send, evl, busy: false };
  return fqSession;
}

async function searchFanqie(kw, timeoutMs = 20000) {
  const s = await getFqSession();
  if (s.busy) throw new Error('搜索正在处理上一次请求，请稍候');
  s.busy = true;
  try {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const hits = new Map();
      const onMsg = (ev) => {
        const m = JSON.parse(ev.data);
        if (m.method === 'Network.requestWillBeSent' && m.params.request.url.includes('/api/author/search/search_book')) {
          hits.set(m.params.requestId, { url: m.params.request.url, body: null, done: false });
        }
        if (m.method === 'Network.loadingFinished' && hits.has(m.params.requestId)) hits.get(m.params.requestId).done = true;
      };
      s.ws.addEventListener('message', onMsg);
      await s.send('Page.navigate', { url: 'https://fanqienovel.com/search/' + encodeURIComponent(kw) });
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        for (const [rid, h] of hits) {
          if (h.done && h.body === null) {
            try {
              const r = await s.send('Network.getResponseBody', { requestId: rid });
              h.body = (r.result && r.result.body) || '';
            } catch (e) { h.body = ''; }
          }
        }
        if ([...hits.values()].some((h) => h.body && h.body.length > 10)) break;
        await new Promise((r) => setTimeout(r, 800));
      }
      s.ws.removeEventListener('message', onMsg);
      for (const h of hits.values()) {
        if (h.body && h.body.length > 10) {
          return mapSearchResult(JSON.parse(h.body));
        }
      }
    }
    throw new Error('搜索暂无结果（可能触发风控验证，稍后再试，或直接把书页链接贴到「新建项目」）');
  } finally {
    s.busy = false;
  }
}

function mapSearchResult(j) {
  const dec = (mode, t) => decodeWithMode(String(t || ''), mode);
  const list = (j.data && j.data.search_book_data_list) || [];
  const out = [];
  for (const it of list) {
    // 用全部文本决定 mode（书名可能过短导致两 mode 都零残留）
    const blob = [it.book_name, it.book_abstract, it.author, it.category].join('\u0001');
    const mode = pickMode(blob);
    const cover = String(it.thumb_url || '').startsWith('http')
      ? it.thumb_url
      : 'https://p3-novel.byteimg.com/origin/' + (it.thumb_uri || '');
    out.push({
      platform: 'fanqie',
      bookId: String(it.book_id),
      title: dec(mode, it.book_name),
      author: dec(mode, it.author),
      abstract: dec(mode, it.book_abstract).replace(/\n+/g, ' '),
      category: (it.category || '').split(',').filter(Boolean).slice(0, 3),
      wordCount: it.word_count || 0,
      readCount: it.read_count || 0,
      creationStatus: it.creation_status,
      lastChapterTitle: String(it.last_chapter_title || ''),
      lastUpdate: it.last_chapter_time ? new Date(it.last_chapter_time * 1000).toISOString().slice(0, 10) : '',
      firstChapterId: String(it.first_chapter_id || ''),
      lastChapterId: String(it.last_chapter_id || ''),
      cover,
      pageUrl: 'https://fanqienovel.com/page/' + it.book_id,
    });
  }
  return out;
}

/* ---- DSH 0.1.5 认证栅栏：/api/* 要"本次激活"的 browser-trust cookie ----
   为什么：0.1.5 起 `POST /api/<method>` 要求 per-activation 签名 cookie，没有就 401 →
   工作台的会话列表 / 上下文统计 / 🚀一键开工 / 🔁换新会话 / 自动交接看门狗会连锁失效（对外 502）。
   怎么拿：启动脚本 `启动Harness.cmd` 把 `dsh web: http://127.0.0.1:3080/?token=…` 追加进 dsh-web.log
   （**只有冷启动才写**）→ 读最后一行 → GET 一次收 set-cookie → 之后所有 RPC 都带上它。
   ⚠️ token 属于"那一次激活"：DSH 重启后日志会追加新行、旧 token 失效 → 401 时重读日志换 cookie 再试一次。
   ⚠️ 若日志里只有更早那次（已死的）激活的 token，仍会 401 —— 这是"没走启动脚本冷启动"的信号，
      不是本函数的 bug（2026-09-11 gen4 实测：02:18 那次挂掉的启动留下的 token 对 02:23 的进程无效）。 */
const DSH_LOG = process.env.DSH_WEB_LOG || 'D:\\dsh\\script-to-video-ui\\dsh-web.log';
let dshCookie = null;
async function dshCookieGet(force = false) {
  if (dshCookie && !force) return dshCookie;
  dshCookie = null;
  let url = null;
  try {
    const txt = fs.readFileSync(DSH_LOG, 'utf8');
    const hits = [...txt.matchAll(/dsh web:\s*(http:\/\/127\.0\.0\.1:\d+\/\?token=\S+)/g)];
    if (hits.length) url = hits[hits.length - 1][1]; // 冷启动是追加写 → 取最后一条 = 当前激活
  } catch { /* 日志还不存在（还没冷启动过）*/ }
  if (!url) return null;
  try {
    const r = await fetch(url, { redirect: 'manual' });
    const sc = (r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie')]).filter(Boolean);
    if (!sc.length) { console.error(`[dsh-rpc] token URL 没给 cookie（HTTP ${r.status}）——多为"日志里的 token 属于已死的那次激活"`); return null; }
    dshCookie = sc.map((c) => c.split(';')[0]).join('; ');
    console.error('[dsh-rpc] 已取得 browser-trust cookie');
    return dshCookie;
  } catch (e) { console.error('[dsh-rpc] 取 cookie 失败: ' + e.message); return null; }
}

/* ================= DSH 一键开工（注入 Harness 会话，同 script-to-video 工坊机制） ================= */
/* ---- DSH 0.1.5 的第二个破坏性改动：RPC 方法名与载荷形状（2026-09-11 源码+实测确认）----
   ① 方法名从**点号**改成**斜杠**：session.list → session/list、session.create → session/create、
      session.rename → session/rename、session.prompt → session/prompt（typert id 实证）。
      旧名字会被 interceptor.matches() 拒掉，表现为 **HTTP 404 "not found"**（不是 401！）。
   ② 载荷从"直接放参数"改成**必须包一层 args**，且字段名由各方法的描述符决定：
      session/list 用 `_request`，其余用 `request`。少了就报
      "Remote payload must contain exactly one plain-object args field"。
   ③ `session.history` 在 0.1.5 里**已被移除**（清单里只有 session/page）→ 这里用 session/list
      取该会话的 projections 再伪装回老形状，使 14 个老调用点无需改动。
   ⚠️ 排查提示：先看 HTTP 码区分病因 —— **401=token 失效 / 404=方法名不对 / 200 但 ok:false=载荷形状不对**。 */
const DSH_METHOD_MAP = {
  'session.list': 'session/list',
  'session.create': 'session/create',
  'session.rename': 'session/rename',
  'session.prompt': 'session/prompt',
};
let _sessListCache = { at: 0, v: null };
async function sessionListCached(timeoutMs = 20000) {
  if (_sessListCache.v && Date.now() - _sessListCache.at < 3000) return _sessListCache.v;
  const v = await dshCall('session.list', {}, timeoutMs);
  _sessListCache = { at: Date.now(), v };
  return v;
}

/* ================= 上下文压力的**唯一可信来源**：session/projections（2026-11-29） =================
 * 症状（用户报障「n2v 自动换代上下文监测有问题」）：
 *   · `session/list` 的 `projections.values` 现在只回**轻量投影** —— 实测 keys =
 *     contextHeaders / contextActivity / userTokens / tokenUsage / title / goal / sessionListMetadata…
 *     **没有** contextPressure / contextBreakdown / sessionStats（这三个全是 null）。
 *   · 于是 `sessionTokenSum()` 的兜底「tokenUsage 四项求和」把 **cacheRead 累计量**当成"当前上下文占用"
 *     （实测某代：93k + 19k + 2690k ≈ 2.8M ⇒ 远超 hardAt 750k）⇒ **任何跑过几轮的会话都被判 hard**
 *     ⇒ 提醒 + 等 25 分钟 + 空闲就**自动换代**（真实压力只有 13.5%）。
 *   · 同时 n2v_ctx 读同一份空投影 ⇒ 全 0 ⇒ 面板显示「0%，压力正常」——两处读数互相矛盾。
 * 正解：`session/projections`（参数 `{ sessionId }`，DSH 0.1.x 方法名 `session/projections`；
 *   优先走 `/n2v/session` op=projections 的无令牌代理）返回**全量**投影：
 *   contextPressure { pressureTokens, projectedTokens, contextWindow }、contextBreakdown、sessionStats、tokenUsage。
 * ⚠️ 纪律：**永远不要用 tokenUsage 求和当上下文压力**（累计流量 ≠ 当前占用）。取不到就报"未知"，
 *   让看门狗跳过（不提醒、不换代），而不是拿一个虚高的数去驱动换代。
 * 缓存 20s：一个 tick 里绑定循环 + watchAll 会对同一会话反复要读数。 */
const _projCache = new Map();
async function sessionProjFull(sid, timeoutMs = 30000) {
  const c = _projCache.get(sid);
  if (c && Date.now() - c.at < (c.ttl || 20000)) return c.v;
  let v = null;
  try {
    const r = await dshCall('session.projections', { sessionId: sid }, timeoutMs);
    /* ⚠️ 形状：`session/projections` 的返回值是 `{ values: {...}, asOfSeq, ... }`（SessionProjectionsValue），
     *    不是扁平投影集 —— 直接拿 r.contextPressure 会永远 undefined（实测：pressureSource=unknown、无报错）。
     *    这里统一**归一化成 values**，调用方按扁平字段用。 */
    const vals = (r && typeof r === 'object' && r.values && typeof r.values === 'object') ? r.values : (r && typeof r === 'object' ? r : null);
    v = vals;
    if (!v) console.error('[proj] ' + sid + ' 返回空（' + typeof r + '）');
  } catch (e) {
    v = null;
    console.error('[proj] ' + sid + ' 失败：' + ((e && e.message) || e));
  }
  _projCache.set(sid, { at: Date.now(), v, ttl: v ? 20000 : 60000 }); // 失败/不存在：60s 内不重试（别每个 tick 都去撞 30s 超时）
  return v;
}
/* 从任意投影集合里取压力读数：{ tokens, win, src }；tokens = -1 表示**未知**（不是 0） */
function pressureOf(vals) {
  const cp = (vals && vals.contextPressure) || {};
  const win = (typeof cp.contextWindow === 'number' && cp.contextWindow > 0)
    ? cp.contextWindow
    : (CTX_ASSUME > 0 ? CTX_ASSUME : 0);
  if (typeof cp.pressureTokens === 'number' && cp.pressureTokens > 0) {
    return { tokens: cp.pressureTokens, win, src: 'contextPressure' };
  }
  const cb = (vals && vals.contextBreakdown) || {};
  const s = (cb.systemTokens || 0) + (cb.messageTokens || 0) + (cb.toolsTokens || 0);
  if (s > 0) return { tokens: s, win, src: 'contextBreakdown' };
  return { tokens: -1, win, src: 'unknown' };
}

/* ================= 无令牌通道（2026-10-21） =================
 * 优先走宿主插件的 POST /n2v/session 代理（同源、不需要浏览器 cookie），
 * 拿不到（插件旧版/没加载）再退回下面的 token-RPC。
 * 为什么：token 只活在 "dsh web 打印的那条 URL" 里，工作台一重启就可能 401
 *   （实测：重启工作台后 session-stats 401 → 看门狗变瞎、/api/send 502、换代会话失败）。
 */
const N2V_OP = { 'session.list': 'list', 'session.create': 'create', 'session.rename': 'rename', 'session.prompt': 'prompt', 'session.projections': 'projections' };
async function n2vRpc(op, args, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(DSH_WEB + '/n2v/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ op, args }),
      signal: ctrl.signal,
    });
    if (!res.ok) return { used: false, status: res.status };
    const j = await res.json().catch(() => null);
    if (!j || j.ok !== true) return { used: true, error: (j && j.error) || 'proxy failed' };
    return { used: true, value: j.value };
  } catch (e) {
    return { used: false, error: e && e.name === 'AbortError' ? 'timeout' : String((e && e.message) || e) };
  } finally { clearTimeout(timer); }
}

async function dshCall(method, payload, timeoutMs = 20000) {
  if (method === 'session.projections') {
    /* 2026-11-29：**专用分支，且绝不回落到 token-RPC**。
     * DSH 没有 `/api/session/projections` 这条 HTTP 路由（实测 404）——
     * 旧流程在代理不可达时会落到那里，白等一整轮再抛 "DSH HTTP 404"，把真正原因（代理超时）盖掉。
     * 投影要读会话历史，慢会话可能几十秒 ⇒ 这里给更宽的超时，并只在**代理通道**上取。 */
    const via = await n2vRpc('projections', payload, Math.max(timeoutMs, 30000));
    if (via.used && !via.error && via.value !== undefined) return via.value;
    throw new Error(via.used ? ('n2v/session 代理失败：' + (via.error || '?')) : ('n2v/session 代理不可达（status=' + (via.status || 'fetch-error') + '，插件 v15+ 才提供）'));
  }
  if (method === 'session.history') {
    // ⚠️ 必须缓存：listSessions() 会对每个会话各调一次 history（本机 117 个）→
    // 不做缓存就是 117 次「拉全量列表」，直接超时并把 /api/send 打成 502（实测）。
    const v = await sessionListCached(timeoutMs);
    const it = ((v && v.items) || []).find((x) => x.sessionId === payload.sessionId);
    // ⚠️ 不能多包一层：it.projections 本身就已经是 {asOfSeq, values}（实测 2026-09-11）。
    //    旧写法 { values: it.projections } 会让工作台读 h.projections.values.tokenUsage → undefined
    //    → /api/session-stats 全 null → **自动交接看门狗变成瞎子、永远不触发**。
    return { projections: (it && it.projections) || {} };
  }
  // 无令牌通道优先（插件 v15+ 才有；没有就静默回落）
  const proxyOp = N2V_OP[method];
  if (proxyOp) {
    const via = await n2vRpc(proxyOp, payload, timeoutMs);
    if (via.used && via.value !== undefined) return via.value;
    if (via.used && via.error) throw new Error('n2v/session 代理失败：' + via.error);
  }
  const wireMethod = DSH_METHOD_MAP[method] || method;
  const argsField = wireMethod === 'session/list' ? '_request' : 'request';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    // session/prompt 的请求描述符**要求 requestId**（官方客户端实证：requestId ?? randomUUID()）
    // 少了它 → "wire field \"request\" failed boundary validation"（实测 2026-09-11 /api/send 502 的真因）
    const args = { ...payload };
    if (wireMethod === 'session/prompt' && !args.requestId) args.requestId = randomUUID();
    const body = JSON.stringify({ type: 'client-request', rpcId: randomUUID(), method: wireMethod, payload: { args: { [argsField]: args } } });
    const send = async () => {
      const cookie = await dshCookieGet();
      // 🔴 2026-09-13 gen19 修：**必须带 charset=utf-8**。
      //    原来只写 'application/json' ⇒ fetch 按 **ASCII** 编码 body ⇒ **中文项目名整段变 `?`**
      //    ⇒ session/create 报 ENOENT mkdir '...\?????????????' ⇒ **自动交接 502**（本项目名含中文，必踩）。
      const headers = { 'content-type': 'application/json; charset=utf-8' };
      if (cookie) headers.cookie = cookie;
      return fetch(`${DSH_WEB}/api/${wireMethod}`, { method: 'POST', headers, body, signal: ctrl.signal });
    };
    let res = await send();
    if (res.status === 401) { res = await (async () => { await dshCookieGet(true); return send(); })(); }
    if (!res.ok) throw new Error('DSH HTTP ' + res.status);
    const data = await res.json();
    if (!data || data.type !== 'server-response') throw new Error('envelope 异常');
    if (!data.result || data.result.ok !== true) {
      const err = data.result && data.result.error;
      throw new Error((err && (err.message || err.code)) || 'rpc failed');
    }
    return data.result.value;
  } finally {
    clearTimeout(timer);
  }
}
async function listSessions() {
  const { items } = await dshCall('session.list', {});
  const sessions = (items || []).map((s) => ({
    sessionId: s.sessionId, updatedAt: s.updatedAt, blank: !!s.blank, running: !!s.running, cwd: s.cwd || '', title: '',
  }));
  const withTitle = await Promise.all(sessions.map(async (s) => {
    // 空白会话也可能有 rename 事件（如"项目专属会话"自动命名），一律查 history 标题
    try {
      const h = await dshCall('session.history', { sessionId: s.sessionId }, 6000);
      const vals = (h && h.projections && h.projections.values) || {};
      s.title = (vals.title && String(vals.title).trim()) || '';
      if (s.title) s.cwd = '';
    } catch (e) { /* 保留 cwd */ }
    return s;
  }));
  return withTitle;
}
async function sendToHarness(instruction, sessionId, projectName) {
  let sid = sessionId;
  let created = false;
  let boundTitle = '';
  let boundGen = 0;
  let archivedOld = null;
  if (!sid && projectName) {
    const r = await ensureProjectSession(projectName);
    sid = r.sessionId;
    created = r.created;
    boundTitle = r.title;
    boundGen = r.gen;
    archivedOld = r.archivedOld;
  }
  if (!sid) {
    const items = await listSessions();
    const pick = items.find((s) => !s.blank) || items[0];
    if (!pick) throw new Error('没有可用会话：请先在 DeepSeek Harness 新建/打开一个会话');
    sid = pick.sessionId;
  }
  if (!instruction || !String(instruction).trim()) throw new Error('任务指令为空');
  await dshCall('session.prompt', {
    sessionId: sid,
    mode: 'queue',
    content: [{ type: 'text', text: String(instruction) }],
    clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  return { sessionId: sid, created, boundTitle, gen: boundGen, archivedOld };
}

/* ================= 项目 ↔ 专属会话绑定 ================= */
const BIND_FILE = path.join(ROOT, '.project-sessions.json');
function readBinds() { try { return JSON.parse(fs.readFileSync(BIND_FILE, 'utf-8')); } catch (e) { return {}; } }
function saveBinds(b) { fs.writeFileSync(BIND_FILE, JSON.stringify(b, null, 1), 'utf-8'); }
async function ensureProjectSession(name, force = false) {
  const dir = path.join(ROOT, String(name || ''));
  if (!fs.existsSync(path.join(dir, 'project.json'))) throw new Error('项目不存在：' + name);
  const binds = readBinds();
  const novelTitle = (() => { const j = readJson(path.join(dir, 'project.json')); return (j && j.project && j.project.novelTitle) || name; })();
  const book = String(novelTitle).slice(0, 30);
  const old = binds[name];
  if (!force && old && old.sessionId) {
    return { sessionId: old.sessionId, created: false, gen: old.gen || 1, title: old.title || book };
  }
  // 换代会话命名约定：所有代都带代号——当前代 `n2v·书名·genN`，旧代 `n2v·书名·genN·存档`
  const prevGen = (old && old.gen) || 1;
  const gen = prevGen + (force && old && old.sessionId ? 1 : 0);
  const archivedGen = force && old && old.sessionId ? prevGen : 0;
  if (archivedGen) {
    try { await dshCall('session.rename', { sessionId: old.sessionId, title: 'n2v·' + book + '·gen' + archivedGen + '·存档' }); } catch (e) { /* 归档名非关键 */ }
  }
  const created = await dshCall('session.create', { cwd: dir });
  const sid = created && created.sessionId;
  if (!sid) throw new Error('session.create 未返回 sessionId');
  const mainTitle = 'n2v·' + book + '·gen' + gen; // 主名带代号，最大号=最新代
  try { await dshCall('session.rename', { sessionId: sid, title: mainTitle }); } catch (e) { /* 标题非关键 */ }
  binds[name] = {
    sessionId: sid, title: mainTitle, gen,
    history: old ? [...(old.history || []), old.sessionId].slice(-8) : [],
    createdAt: new Date().toISOString(),
  };
  saveBinds(binds);
  return { sessionId: sid, created: true, gen, title: novelTitle, archivedOld: archivedGen ? old.sessionId : null };
}

// 绑定会话的上下文/token 统计（agent 用于"上下文接近上限→自动交接"判断）
async function projectSessionStats(nameOrSid) {
  let sid = nameOrSid;
  if (!/^session-/.test(String(sid || ''))) {
    const b = readBinds()[String(sid)];
    sid = b && b.sessionId;
  }
  if (!sid) throw new Error('未绑定会话（先点一次一键开工或换新会话）');
  // 2026-11-29：**取全量投影**（session/list 只有轻量投影 ⇒ 这里三件全是 null，面板/工具双双瞎掉）
  const full = await sessionProjFull(sid);
  const vals = full || {};
  const p = pressureOf(vals);
  return {
    sessionId: sid,
    tokenUsage: vals.tokenUsage || null,
    contextBreakdown: vals.contextBreakdown || null,
    // 压力缺失时显式给 null（不要编 0）；调用方按"未知"处理
    contextPressure: (p.tokens >= 0)
      ? { pressureTokens: p.tokens, contextWindow: p.win, source: p.src }
      : null,
    sessionStats: vals.sessionStats || null,
    pressureSource: p.src,
  };
}

/* ================= 自动交接（看门狗） =================
 * 依据（2026-09-10 调研）：
 *  - 本机模型为 1M 上下文（用户确认；harness compaction 在 0.8×上限≈800k 自动触发，故"防截断"硬阈值无意义，
 *    真正的截断防线是 harness 的 compaction）。
 *  - DeepSeek 缓存定价（9-10 降价，空闲价）：命中输入 ¥0.02/M vs 未命中 ¥1/M vs 输出 ¥4/M（高峰×2）。
 *    价差 50 倍 → 干净且被复用的前缀很便宜；但 1M 全上下文每次请求都要为整段前缀付"命中读取费"，
 *    且 WaveSpeed 1M 实测：上下文越大延迟越高、模型越倾向"泛化而非引用具体"（注意力稀释）。
 *  - 结论：不是"用满 1M 才不亏"，而是按【阶段与工作集】管理：
 *     试错/探索期（前期踩坑多，历史多为垃圾）→ 小工作集快迭代、频繁换代清理；
 *     流水线稳定期（前缀干净且逐轮复用，如逐段确认）→ 可带较大干净前缀吃到缓存红利；
 *     单轮有效工作集参考 ≤60–80k（WaveSpeed 建议 40k 上下），正文/资产库/经验一律外置文件按需读。
 *   2026-10-20 修正：软/硬阈值改为 **50% / 75%**（1M → 500k/750k）。旧值 24%/48% 过低：
 *     - 提醒/换代太频繁（缓存前缀刚焐热就重开）；且提醒会**叫醒空闲会话**、每 25 分钟重复一次；
 *     - 实测事故：把两个休眠项目叫醒并各自换代开跑。
 *   现在：只对"活跃项目"生效（12h 内有活动 / 正在跑 / 有在跑批次）；提醒默认**每会话一次**；
 *   `autoSwitch` 默认关（只提醒，不自动换）；配置在 `<项目根>/.auto-handoff.json`（字段见 AUTO_DEFAULTS）。
 *   env：N2V_AUTO_SOFT_AT / N2V_AUTO_FORCE_AT 仍可覆盖；模型上限不同按 0.5/0.75 换算。
 */
const AUTO_CFG_FILE = path.join(ROOT, '.auto-handoff.json');
const CTX_ASSUME = parseInt(process.env.N2V_CTX_LIMIT || '1000000', 10);
const WATCH_MS = 240000;                // 轮询周期
const SWITCH_COOLDOWN_MS = 60 * 60000;  // 换代冷却（1h）
/* 🔴 2026-10-20：看门狗**配置化** + 只盯"活跃项目" + 提醒默认只发一次。
 * 起因（实测事故）：24%/48% 阈值且没有"活跃度"闸门 ⇒ 修好取值后第一跳就把两个**休眠项目**叫醒；
 *   而提醒文案让 agent 自己调 /api/auto-handoff ⇒ 两个项目各自换代并开跑（用户当天就发现"没在跑的项目也开起来了"）。
 * 新默认（均在 .auto-handoff.json 里可覆盖）：
 *   softAt / hardAt        上下文 **50% / 75%**（1M → 500k/750k；env N2V_AUTO_SOFT_AT / N2V_AUTO_FORCE_AT 仍可覆盖）
 *   activeWithinH = 12     12 小时内有活动（updatedAt）、或正在跑、或该项目有在跑批次 ⇒ 才算"活跃"；休眠项目**静默跳过**
 *   remindOnce = true      同一会话只提醒一次（上下文档位降到软阈值以下 / 换代后重置），**不再每 25 分钟重复叫醒**
 *   autoSwitch = true       **自动换代**（用户要求：项目里监测到该交接就自动换，不要只剩手动）；
 *                          仍要求"活跃 + 硬阈值 + 空闲 + 提醒后等够时间"，休眠项目不会被叫醒
 *   projects.<名>.enabled=false  单项目静音
 *   pua: 'auto'           交接指令里的「PUA 接力」块：auto=只有交接单写了 `PUA: on` 才注入；true=总是；false=从不
 *                         （PUA 的状态存在各会话自己的命令日志里、**不跨会话传递** ⇒ 不落进交接单，换代就丢）
 *   experts: 'auto'       交接指令里的「专家加载」块：auto/true=写（名单读不出会如实说明）；false=不写
 *   watchAll: true        **未绑定 n2v 项目的会话也提醒**（2026-10-21 用户问「mcbrain 到阈值了没收到提醒」）：
 *                         只提醒、**不自动换**（自动换只对绑定的 n2v 项目），每会话每档一次，状态在 `.watch-sessions.json`
 *   goalPause: true      交接（含看门狗自动换）后**暂停旧代的活动目标**：否则旧代会按 goal 继续自动续跑＝双主人烧 token
 * 兼容：旧文件只有 `{"enabled":true}` ⇒ 其余取默认。
 */
const AUTO_DEFAULTS = {
  enabled: true,
  softAt: parseInt(process.env.N2V_AUTO_SOFT_AT || String(Math.round(CTX_ASSUME * 0.5)), 10),
  hardAt: parseInt(process.env.N2V_AUTO_FORCE_AT || String(Math.round(CTX_ASSUME * 0.75)), 10),
  activeWithinH: 12,
  remindOnce: true,
  autoSwitch: true,
  autoSwitchAfterMin: 25,
  pua: 'auto',
  experts: 'auto',
  watchAll: true,
  goalPause: true,
  projects: {},
};
function readAutoCfg() {
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(AUTO_CFG_FILE, 'utf-8')) || {}; } catch (e) { raw = {}; }
  const cfg = { ...AUTO_DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) };
  if (typeof cfg.enabled !== 'boolean') cfg.enabled = true;
  cfg.softAt = Math.max(1000, parseInt(cfg.softAt, 10) || AUTO_DEFAULTS.softAt);
  cfg.hardAt = Math.max(cfg.softAt + 1000, parseInt(cfg.hardAt, 10) || AUTO_DEFAULTS.hardAt);
  cfg.activeWithinH = Math.max(0, Number(cfg.activeWithinH) || 0);
  cfg.remindOnce = cfg.remindOnce !== false;
  cfg.autoSwitch = cfg.autoSwitch === true;
  cfg.autoSwitchAfterMin = Math.max(1, Number(cfg.autoSwitchAfterMin) || 25);
  // PUA / 专家块开关：只接受 true|false|'auto' 三种（别把乱写的值当开关）
  cfg.pua = (cfg.pua === true || cfg.pua === false) ? cfg.pua : 'auto';
  cfg.experts = (cfg.experts === true || cfg.experts === false) ? cfg.experts : 'auto';
  cfg.watchAll = cfg.watchAll !== false;
  cfg.goalPause = cfg.goalPause !== false;
  if (!cfg.projects || typeof cfg.projects !== 'object') cfg.projects = {};
  return cfg;
}
function saveAutoCfg(c) { fs.writeFileSync(AUTO_CFG_FILE, JSON.stringify(c, null, 1), 'utf-8'); }
// 有在跑批次的项目（`_watch-batches-status.json` 里 remaining 非空）——长渲染时会话可能空闲，不能只凭 updatedAt 判活跃
function activeBatchProjects() {
  const out = new Set();
  try {
    const st = JSON.parse(fs.readFileSync(path.join(ROOT, '_watch-batches-status.json'), 'utf-8'));
    for (const [name, per] of Object.entries((st && st.projects) || {})) {
      for (const arr of Object.values((per && per.remaining) || {})) {
        if (Array.isArray(arr) && arr.length) { out.add(name); break; }
      }
    }
  } catch (e) { /* 没有状态文件 = 没有批次 */ }
  return out;
}
// 一次 tick 只拉一次会话列表，供活跃度/运行态判断（每个绑定各拉一次会把 RPC 打爆）
async function sessionSnapshotMap() {
  try {
    const { items } = await dshCall('session.list', {});
    return new Map((items || []).map((s) => [s.sessionId, s]));
  } catch (e) { return new Map(); }
}

async function sessionPressure(sessionId) {
  /* 🔴 2026-11-29（用户第二次报障：「假读数,现在才21%」）：
   * 看门狗算出的 sum 与面板读数必须**同源同分母**，否则提醒就是噪音。
   * 这里返回 { tokens, win, src }：tokens 来自精确投影的 contextPressure.pressureTokens，
   * win 来自同一个投影的 contextWindow（实测本机是 **960000**，不是 1M！）。
   * 旧代码 pct 一律除以 CTX_ASSUME(1e6)，窗口 960k 时会算小 4%；更重要的是——
   * 一旦 tokens 走错通道（例如拿到窗口值或累计流量），pct 就会离谱。所以这里把 win 一起带出去。 */
  try {
    const v = await sessionListCached(8000);
    const it = ((v && v.items) || []).find((x) => x.sessionId === sessionId);
    const vals = (it && it.projections && it.projections.values) || null;
    const quick = pressureOf(vals);
    if (quick.tokens >= 0) return quick;
  } catch (e) { /* 落到精确通道 */ }
  const full = await sessionProjFull(sessionId);
  if (full) {
    const p = pressureOf(full);
    if (p.tokens >= 0) return p;
  }
  return { tokens: -1, win: CTX_ASSUME, src: 'unknown' };
}
/* 兼容壳：老调用点只要数字（未知返回 -1） */
async function sessionTokenSum(sessionId) {
  const p = await sessionPressure(sessionId);
  return p.tokens;
}
/* list 快照里的压力（只认真压力字段，不做 tokenUsage 兜底） */
function valuesPressure(vals) {
  if (!vals) return -1;
  const cp = vals.contextPressure || {};
  if (typeof cp.pressureTokens === 'number' && cp.pressureTokens > 0) return cp.pressureTokens;
  const cb = vals.contextBreakdown || {};
  const s = (cb.systemTokens || 0) + (cb.messageTokens || 0) + (cb.toolsTokens || 0);
  return s > 0 ? s : -1;
}
async function sessionRunning(sessionId) {
  try {
    const { items } = await dshCall('session.list', {});
    const s = (items || []).find((x) => x.sessionId === sessionId);
    return !!(s && s.running);
  } catch (e) { return false; }
}
async function injectPrompt(sessionId, text) {
  await dshCall('session.prompt', {
    sessionId, mode: 'queue',
    content: [{ type: 'text', text }],
    clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
}
/* 交接后暂停「旧代」的活动目标（2026-10-21 用户：「交接后也不知道关目标」）。
 * 为什么必须做：goal 是**自动续跑**的授权 —— 换代只改会话名，旧代照样会按目标一轮轮跑下去（双主人、烧 token）。
 * 通道用插件 v15 的无令牌代理 POST /n2v/session {op:'goal-pause'}：工作台自己的 RPC 可能因令牌失效而 401。 */
async function goalPauseSession(sessionId) {
  if (!sessionId) return { ok: false, why: 'no sessionId' };
  try {
    const r = await fetch(DSH_WEB + '/n2v/session', {
      method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ op: 'goal-pause', args: { sessionId } }),
    });
    if (!r.ok) return { ok: false, why: 'HTTP ' + r.status + '（插件 v15 未加载？重启 DSH 后可用）' };
    const j = await r.json().catch(() => null);
    return j || { ok: false, why: 'bad json' };
  } catch (e) { return { ok: false, why: String((e && e.message) || e) }; }
}

async function autoSwitchProject(name, reason, dry = false, expectGen = null, expectSessionId = null, force = false, opts = {}) {
  /* 顺序是有讲究的（2026-09-11 第 4 代修正）：
   *   旧实现 = 归档旧会话 → 建新会话 → 改绑定 → **最后**才投递接手指令。
   *   一旦投递失败（今天就是这么坏的：DSH 0.1.5 改了 RPC 契约 → session/prompt 报 502），
   *   就留下"已换代但没交接"的半切换状态：新会话是空的、旧的已改名存档、绑定已指向新会话
   *   → 用户被迫手工复制接手指令。**所以改成：先建新会话、投递成功后才动旧会话与绑定。**
   *   dry=true 时只回执"会怎么做"，不产生任何副作用（用于自检，勿拿真接口试）。
   */
  /* 🔴 2026-09-23（pipa gen5 实测）：**项目名必须先验再用，不能直接插进指令里**。
   * 旧实现：路径用 `String(name || '')`（空名 ⇒ dir 落到 ROOT），而接手指令里插的是**原始的 name**
   * ⇒ 调用方不带 name 时同时踩两个坑：
   *   ① 指令里出现**字面量 `undefined`**：接手方被告知"目录 D:/dsh/pipadance/undefined"（**实测就是这个**，
   *      接手 agent 第一步就得先找一个不存在的目录）；
   *   ② `session.create({cwd: dir})` 落成 **ROOT（项目根）**而不是项目目录 ⇒ 新会话读不到
   *      `<项目>/00-HANDOFF.md` 与 `project.json`（本项目的正本在 `pipa/` 子目录里）。
   * 正解：**名字必须指向 ROOT 下一个真实含 project.json 的目录**，否则拒绝（不建会话、不改绑定），
   * 并把可用项目列出来让人一眼改对。失败要**早、要响**，不要造出一个"半对"的会话。
   */
  const proj = String(name || '').trim();
  const isProj = (d) => { try { return fs.existsSync(path.join(ROOT, d, 'project.json')) } catch (e) { return false } };
  if (!proj || proj === 'undefined' || proj === 'null' || !isProj(proj)) {
    let avail = [];
    try { avail = fs.readdirSync(ROOT).filter(isProj) } catch (e) { /* ignore */ }
    throw new Error('项目名无效（收到 ' + JSON.stringify(name) + '）⇒ 拒绝交接：'
      + '否则会建出一个 cwd=项目根、接手指令里写着 undefined 的会话。'
      + '可用项目：' + (avail.join('、') || '(无)') + '。请带 {"name":"<项目名>"} 重发。');
  }
  const dir = path.join(ROOT, proj);
  const j = readJson(path.join(dir, 'project.json')) || {};
  const book = ((j.project && j.project.novelTitle) || proj || '').slice(0, 30);
  const binds = readBinds();
  const old = binds[proj];
  const prevGen = (old && old.gen) || 1;
  /* 🔴 2026-09-12（gen10）幂等闸门：**同一代只允许切换一次**。
   * 为什么必须加（用户实测到"看门狗排队发送、消息滞后"）：
   *   `watchdogTick()` 每个 tick **只读一次 `binds`**，而切换是 **async** 的（建会话 + 投递指令）。
   *   ⇒ 排队中/正在跑的旧 tick 手里握着**过期的 binds 快照**；等它执行到这里时，
   *     绑定可能**已经被另一次切换改过了**，而旧代码会在过期快照上再 `prevGen + 1`
   *     ⇒ **凭空多出一代**（多建一个会话，并把刚建好的新会话当成"旧的"归档掉）。
   *   原有的 1h 冷却挡不住这种情况：`autoAt` 是在**切换成功后**才写的，两次切换若几乎同时发起就都读不到它。
   * 判据：**以磁盘上的最新绑定为准**（不是调用方手里的快照）——
   *   · `expectGen`/`expectSessionId` 与磁盘不符 ⇒ 已被别人抢先切过 ⇒ 放弃本次；
   *   · 磁盘 `autoAt` 仍在冷却窗口内 ⇒ 刚切过 ⇒ 放弃本次。
   * ⚠️ 三者都是"放弃并如实回报 skipped"，**不是报错**（并发下这是正常结果，不该让调用方以为失败了）。
   */
  if (!dry) {
    // `force=true`（HTTP 侧 `allowRepeat`）⇒ 显式越过冷却，但**仍然**做"代/会话不一致"的抢占检查
    //   （抢占检查是防重复建会话的底线，不该被 force 绕过）。
    if (expectGen !== null && (old && old.gen) !== expectGen) {
      return { ok: true, skipped: true, why: 'gen 已由 ' + expectGen + ' 变为 ' + ((old && old.gen) || 1) + '（被另一次切换抢先），本次不切换', gen: (old && old.gen) || 1, sessionId: (old && old.sessionId) || null };
    }
    if (expectSessionId && old && old.sessionId && old.sessionId !== expectSessionId) {
      return { ok: true, skipped: true, why: '绑定会话已变更（被另一次切换抢先），本次不切换', gen: (old && old.gen) || 1, sessionId: old.sessionId };
    }
    if (!force && old && old.autoAt && Date.now() - old.autoAt < SWITCH_COOLDOWN_MS) {
      return { ok: true, skipped: true, why: '距上次换代仅 ' + Math.round((Date.now() - old.autoAt) / 1000) + 's（冷却 ' + (SWITCH_COOLDOWN_MS / 60000) + ' 分钟），本次不切换', gen: (old && old.gen) || 1, sessionId: (old && old.sessionId) || null };
    }
  }
  const mainTitle = 'n2v·' + book + '·gen' + (prevGen + 1);
  const baseInst = '【自动交接】请接手 novel-to-video 项目：《' + book + '》（目录 ' + ROOT_FWD + '/' + proj + '，第 ' + (prevGen + 1) + ' 代会话' + (reason ? '；原因：' + reason : '') + '）。先读 00-HANDOFF.md 与三个共享库；**再读 00-DECISIONS.md（项目级已决事项与用户原话，只增不删 —— 已定过的事别再问）**；若交接单缺失或陈旧，先核对 project.json 与 bookshelf/raw/_index.json 实际进度再按原计划继续。原第 ' + prevGen + ' 代会话已改名 [#存档] 可回溯。';
  /* ---- 交接附加块（2026-10-21）：PUA 接力 + 专家加载 ----
   * PUA 状态存在各会话自己的命令日志里、不跨会话传递 ⇒ 只有写进交接单（`PUA: on · mode=… · level=…`）才带得走。
   * 专家块不猜会话工具列表："有 summon_expert 就用原生、没有就用桥" 两种路都写明，由接手方自己看。
   * 共享实现见 n2v-kit/shared/handoff.mjs（插件侧 n2v_handoff 通用模式用的是同一份）；读不到就少一段话，不阻塞换代。
   */
  const cfgNow = readAutoCfg();
  const puaOpt = opts.pua === undefined ? cfgNow.pua : (opts.pua === 'off' ? false : opts.pua);
  const expertsOpt = opts.experts === undefined ? cfgNow.experts : (opts.experts === false ? false : true);
  let mod = null;
  // ?t= 缓存穿透：handoff.mjs 是**热改**的（PUA/专家块措辞会变），Node 默认按 URL 缓存 ⇒ 改完不重启也不生效。
  try { mod = await import(n2vUrl('kit', '/shared/handoff.mjs?t=') + Date.now()); } catch (e) { mod = null; }
  const parts = [baseInst];
  if (mod && puaOpt !== false) {
    try {
      const ex = mod.buildHandoffExtras({ dir, puaMode: puaOpt === true ? true : 'auto', expertsMode: false });
      let puaBlock = ex.puaBlock;
      // 调用方直接给了状态行（而不是 true/auto）⇒ 当成"外部记录"展开，不必等交接单
      if (!puaBlock && typeof puaOpt === 'string' && puaOpt !== 'auto') {
        puaBlock = mod.buildPuaBlock({ found: true, doc: '调用方', raw: puaOpt, on: true, values: {} });
      }
      if (puaBlock) parts.push(puaBlock);
    } catch (e) { console.error('[handoff] PUA 块生成失败（不影响换代）：', e.message); }
  }
  if (mod && expertsOpt !== false) {
    try {
      let names = [];
      try {
        const ag = await import(n2vUrl('kit', '/shared/agency.mjs?t=') + Date.now());
        const env2 = ag.describeEnvironment();
        names = ((env2.enabled && env2.enabled.items) || []).map((x) => x.name);
      } catch (e) { names = []; }
      parts.push(mod.buildExpertBlock(names));
    } catch (e) { console.error('[handoff] 专家块生成失败（不影响换代）：', e.message); }
  }
  parts.push('【目标（goal）】换代只改会话名，**不会停掉旧代的自动续跑**：上一代若有活动目标，它可能还在按目标一轮轮跑。\n'
    + '· 接手前先确认旧代目标已暂停/完成（本工作台在自动换代后会调 n2v_goal 的同一通道去 pause；失败会在结果里写明）；\n'
    + '· 要接着推进就由新代续建同一目标（update_goal），**别两代同时跑**；不想推进就 complete/clear 掉。');
  if (opts.goal) parts.push(String(opts.goal));
  const inst = parts.filter(Boolean).join('\n');
  if (dry) {
    // 预览把**最终指令**也回显：交接测试不必真拉会话就能核验指令内容（成本纪律见 §6.5）
    return { dry: true, wouldGen: prevGen + 1, wouldTitle: mainTitle, oldSessionId: (old && old.sessionId) || null, wouldInstruction: inst, extras: { pua: parts.length > 1 && /【PUA 接力】/.test(inst), experts: /【专家加载】/.test(inst) } };
  }
  const created = await dshCall('session.create', { cwd: dir });
  const sid = created && created.sessionId;
  if (!sid) throw new Error('自动交接失败：session.create 无返回');
  try {
    await injectPrompt(sid, inst);
  } catch (e) {
    // 投递失败 → 旧会话与绑定一律不动（新会话留成空白壳，不影响使用），并明确说清没切
    throw new Error('自动交接中止：接手指令投递失败，**未切换**（旧会话与绑定保持原样）→ ' + e.message);
  }
  if (old && old.sessionId) {
    try { await dshCall('session.rename', { sessionId: old.sessionId, title: 'n2v·' + book + '·gen' + prevGen + '·存档' }); } catch (e) { /* ignore */ }
  }
  try { await dshCall('session.rename', { sessionId: sid, title: mainTitle }); } catch (e) { /* ignore */ }
  binds[proj] = {
    sessionId: sid, title: mainTitle, gen: prevGen + 1,
    history: old ? [...(old.history || []), old.sessionId].slice(-8) : [],
    autoAt: Date.now(),
    createdAt: new Date().toISOString(),
  };
  saveBinds(binds);
  return { sessionId: sid, gen: prevGen + 1, title: mainTitle, archivedOld: old ? old.sessionId : null };
}
async function watchdogTick() {
  const cfg = readAutoCfg();
  if (!cfg.enabled) return;
  const binds = readBinds();
  const now = Date.now();
  const snaps = await sessionSnapshotMap();
  const batchActive = activeBatchProjects();
  for (const [name, b] of Object.entries(binds)) {
    if (!b || !b.sessionId) continue;
    if (cfg.projects[name] && cfg.projects[name].enabled === false) continue; // 单项目静音
    if (b.autoAt && now - b.autoAt < SWITCH_COOLDOWN_MS) continue; // 刚切过，冷却
    const snap = snaps.get(b.sessionId);
    const running = !!(snap && snap.running);
    const updatedAt = (snap && snap.updatedAt) || 0;
    const recent = cfg.activeWithinH > 0 && updatedAt > 0 && (now - updatedAt) < cfg.activeWithinH * 3600 * 1000;
    const active = running || recent || batchActive.has(name);
    // 🔴 休眠项目静默跳过：不写账、不提醒、不叫醒（"没在跑的项目被开起来"就是这个闸门缺失导致的）
    if (!active) continue;
    const pr = await sessionPressure(b.sessionId);
    if (pr.tokens < 0) continue;
    const sum = pr.tokens;
    const win = pr.win || CTX_ASSUME;
    if (sum < cfg.softAt) {
      if (b.remindAt || b.autoAt || b.remindLevel) { b.remindAt = 0; b.autoAt = 0; b.remindLevel = ''; saveBinds(binds); }
      continue;
    }
    const hard = sum >= cfg.hardAt;
    const level = hard ? 'hard' : 'soft';
    const pct = Math.round((sum / win) * 100);
    console.log('[watch] bind ' + name + ' ' + sum + '/' + win + ' = ' + pct + '% (' + pr.src + ') prev=' + (b.lastSum || 0));
    /* 🔴 抗瞬时尖峰（2026-11-29 用户第二次报障"假读数"）：单次 tick 的读数可能是**瞬时峰值**——
     * 上一轮灌进来的大工具输出（几百行清单/目录枚举）会在下一次请求前被 spill 落盘，
     * 于是 4 分钟后同一会话就掉回 20%。只凭一个点就提醒/换代 = 噪音。
     * 判据：**上一次观测也过半阈值**才认（提醒最多延后一个 tick）。 */
    const prevSum = Number(b.lastSum || 0);
    if (prevSum !== sum) { b.lastSum = sum; saveBinds(binds); }
    if (prevSum < cfg.softAt) continue;   // 首次/上次未过阈值 ⇒ 只记录，不发提醒（防单点尖峰）
    // 提醒去重：默认**同一会话同一档只提醒一次**；soft→hard 升档允许再提醒一次（不再每 25 分钟重复叫醒）
    const shouldRemind = !b.remindAt
      || (cfg.remindOnce === false && now - b.remindAt > cfg.autoSwitchAfterMin * 60000)
      || (level === 'hard' && b.remindLevel !== 'hard');
    if (shouldRemind) {
      b.remindAt = now;
      b.remindLevel = level;
      saveBinds(binds);
      const tip = hard
        ? `⚠️ 上下文已达硬阈值（约 ${Math.round(sum / 1000)}k，${pct}%）。请在本任务边界收尾：更新 00-HANDOFF.md，再用 n2v_handoff（或让用户在聊天框点「交接」）切换；**不要在本代再开新的长任务**。本提醒每会话只发一次，不会重复叫醒。`
        : `ℹ️ 上下文达软阈值（约 ${Math.round(sum / 1000)}k，${pct}%）。若正处任务/集边界，建议更新 00-HANDOFF.md 后用 n2v_handoff 主动交接；若仍在推进同一件事可忽略本提醒（每会话只提醒一次，不会重复）。`;
      try { await injectPrompt(b.sessionId, tip); } catch (e) { /* next tick */ }
      continue;
    }
    // 自动换代：默认关；开启后仍要求"活跃 + 硬阈值 + 空闲 + 提醒后等够时间"
    if (cfg.autoSwitch && hard && b.remindAt && now - b.remindAt > cfg.autoSwitchAfterMin * 60000 && !running) {
      try {
        // ⚠️ 把"本 tick 看到的代/会话"作为期望值传下去（幂等闸门）：
        //   `await` 之间绑定可能已被另一次切换改掉，传期望值才能让重复的 tick 自己放弃，
        //   而不是在过期快照上再 +1 代（用户实测到的"排队滞后 → 多切一代"就是这么来的）。
        const r = await autoSwitchProject(name, '看门狗：硬阈值+空闲+autoSwitch', false, b.gen, b.sessionId);
        console.log('[watchdog] auto-handoff', name, r && r.skipped ? ('SKIP: ' + r.why) : ('gen=' + r.gen));
        if (cfg.goalPause && r && r.archivedOld) {
          const gp = await goalPauseSession(r.archivedOld);
          console.log('[watchdog] goal-pause', r.archivedOld, gp && gp.ok ? (gp.skipped ? ('SKIP: ' + gp.skipped) : 'paused') : ('FAIL: ' + (gp && (gp.error || gp.why))));
        }
      } catch (e) { console.error('[watchdog] 切换失败', name, e.message); }
    }
  }
  /* ---- watchAll：未绑定 n2v 项目的会话也提醒（2026-10-21） ----
   * 用户实测：「mcbrain 到阈值了没收到提醒」——根因是看门狗只遍历 `.project-sessions.json` 里的绑定会话。
   * 纪律：**只提醒、不自动换**（自动换只对绑定项目）；每会话每档一次；跳过空白会话与项目根下的会话。 */
  if (cfg.watchAll) {
    const watchFile = path.join(ROOT, '.watch-sessions.json');
    let store = {};
    try { store = JSON.parse(fs.readFileSync(watchFile, 'utf-8')) || {}; } catch (e) { store = {}; }
    const boundIds = new Set(Object.values(binds).map((x) => x && x.sessionId).filter(Boolean));
    let dirty = false;
    for (const [id, snap] of snaps) {
      if (boundIds.has(id) || !snap || snap.blank) continue;
      if (snap.origin === 'subagent') continue;           // 子代理会话不提醒（它没有对话、也没人会看）
      if (!snap.cwd) continue;                             // 没 cwd 的会话不提醒
      const cwd = String(snap.cwd || '');
      if (cwd.startsWith(ROOT)) continue;              // 项目根下的会话交给绑定逻辑
      const running = !!snap.running;
      const updatedAt = snap.updatedAt || 0;
      const recent = cfg.activeWithinH > 0 && updatedAt > 0 && (now - updatedAt) < cfg.activeWithinH * 3600 * 1000;
      if (!running && !recent) continue;
      const rec = store[id] || {};
      const pr = await sessionPressure(id);
      if (pr.tokens < 0) continue;
      const sum = pr.tokens;
      const win = pr.win || CTX_ASSUME;
      /* 现场日志（诊断用，只打"有量"的会话）：哪个会话、多少 token、哪个窗口、哪条通道。
       * 用户报「假读数」时，先看这几行就能分清是"读数错"还是"看的人换了口径"（压缩/裁剪后变小）。 */
      if (sum > 100000) console.log('[watch] session ' + id + ' ' + sum + '/' + win + ' = ' + Math.round((sum / win) * 100) + '% (' + pr.src + ') prev=' + (rec.lastSum || 0) + ' cwd=' + cwd);
      if (sum < cfg.softAt) continue;
      /* 抗瞬时尖峰：上次观测也要超过半阈值才认（同绑定分支的理由） */
      const prevSum = Number(rec.lastSum || 0);
      if (prevSum !== sum) { store[id] = { ...rec, lastSum: sum }; dirty = true; }
      if (prevSum < cfg.softAt) continue;   // 同绑定分支：单点尖峰不发提醒
      const level = sum >= cfg.hardAt ? 'hard' : 'soft';
      const rec2 = store[id] || {};
      if (rec2.remindAt && rec2.level === level) continue;
      const pct = Math.round((sum / win) * 100);
      const tip = '【n2v 上下文提醒】本会话上下文 ≈ ' + Math.round(sum / 1000) + 'k（' + pct + '%，窗口 ' + Math.round(win / 1000) + 'k · 来源 ' + pr.src + '），已过' + (level === 'hard' ? '硬' : '软') + '阈值。\n'
        + '· 换会话/交接前先处理**目标（goal）**：有活动目标就先 update_goal pause/complete —— 否则旧会话会继续自动续跑（双主人、烧 token）。\n'
        + '· 换会话可选通用交接：n2v_handoff（先 preview，零副作用）；或收尾后由用户开新会话。\n'
        + '· 本提醒每个会话每档只发一次；非 n2v 项目会话只提醒、不自动换。';
      try { await injectPrompt(id, tip); store[id] = { ...rec2, remindAt: now, level, cwd, lastSum: sum, at: new Date().toISOString() }; dirty = true; }
      catch (e) { store[id] = { ...rec2, remindAt: 0, level: '', cwd, lastSum: sum, error: String((e && e.message) || e) }; dirty = true; }
    }
    // 清掉 7 天前的记录（文件别无限长）
    for (const k of Object.keys(store)) { const at = store[k] && store[k].remindAt; if (at && (now - at) > 7 * 24 * 3600 * 1000) { delete store[k]; dirty = true; } }
    if (dirty) { try { fs.writeFileSync(watchFile, JSON.stringify(store, null, 1), 'utf-8'); } catch (e) { console.error('[watchdog] 写 .watch-sessions.json 失败', e.message); } }
  }
}

/* ================= 一键建项目 + 后台爬取 ================= */
const crawls = new Map(); // name -> {child, startedAt, log}

function slugify(title) {
  const s = String(title || '').replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '').slice(0, 30);
  return s || 'proj-' + Date.now().toString().slice(-6);
}
function uniqueName(base) {
  if (!fs.existsSync(path.join(ROOT, base))) return base;
  for (let i = 2; i < 200; i++) {
    const n = base + '-' + i;
    if (!fs.existsSync(path.join(ROOT, n))) return n;
  }
  return base + '-' + Date.now().toString().slice(-6);
}

function startCrawl(name, crawlMax) {
  const dir = path.join(ROOT, String(name || ''));
  const pj = readJson(path.join(dir, 'project.json')) || {};
  const src = (pj.book && pj.book.source) || '';
  const bookId = (String(src).match(/\d{15,}/) || [])[0];
  if (!bookId) return { ok: false, error: '项目里没有可爬的书页来源（project.json book.source），先手工补链接' };
  if (crawls.has(String(name))) return { ok: false, error: '该项目已在爬取中' };
  const logFd = fs.openSync(path.join(dir, '_crawl.log'), 'a');
  const outRaw = path.join(dir, 'bookshelf', 'raw');
  const mx = parseInt(crawlMax || 999999, 10);
  const args = [CRAWL_MJS, 'fanqie', bookId, '--out', outRaw];
  if (mx < 999999) args.push('--max', String(mx));
  // detached：爬虫独立于工作台服务进程，服务重启不打断；心跳(_index.lastActiveAt)供状态识别
  const child = spawn(process.execPath, args, { stdio: ['ignore', logFd, logFd], detached: true });
  child.unref();
  crawls.set(String(name), { child, startedAt: new Date(), log: path.join(dir, '_crawl.log') });
  child.on('exit', () => crawls.delete(String(name)));
  return { ok: true, crawlStarted: true, name: String(name) };
}

async function apiNewProject(body) {
  let req = {};
  try { req = JSON.parse(body || '{}'); } catch (e) { req = {}; }
  const title = String(req.title || '').trim();
  const sourceUrl = String(req.sourceUrl || '').trim();
  const crawlMax = req.crawlMax === undefined ? 0 : parseInt(req.crawlMax, 10);
  let name = String(req.name || '').trim();
  if (!name) name = uniqueName(slugify(title || 'novel'));
  if (!NAME_RE.test(name)) return { code: 400, ok: false, error: '项目名含非法字符（中英文/数字/_/-，≤60）' };
  const dir = path.join(ROOT, name);
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) return { code: 409, ok: false, error: '同名项目已存在：' + name };
  const args = [INIT_MJS, dir];
  if (title) args.push('--title', title);
  args.push('--status', String(req.status || '') === '连载' ? '连载' : '完结');
  args.push('--form', String(req.form || '') === '电影式' ? '电影式' : '漫剧');
  const r = spawnSync(process.execPath, args, { encoding: 'utf-8', timeout: 60000 });
  if (r.status !== 0) return { code: 500, ok: false, error: '创建失败：' + String(r.stderr || r.stdout || '').slice(0, 300) };

  // 回填书目卡：来源/授权状态待确认由 agent 阶段 0 处理；先写 sourceUrl 与书页链接到 project.json
  try {
    const pj = readJson(path.join(dir, 'project.json')) || {};
    pj.book.source = sourceUrl || pj.book.source;
    pj.book.author = String(req.author || '');
    pj.project.updated = new Date().toISOString().slice(0, 10);
    fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify(pj, null, 2), 'utf-8');
  } catch (e) { /* ignore */ }

  let crawlStarted = false;
  if (crawlMax > 0 && sourceUrl) {
    const s = startCrawl(name, crawlMax);
    crawlStarted = !!(s && s.ok);
  }
  // 🔴 2026-10 gen32：**GUI 建项目也要拿到决策账本 ＋ 门禁**（与命令行那条路对齐）。
  //    以前这里只跑 init-project.mjs ⇒ **点「新建项目」建出来的项目缺 `00-DECISIONS.md` 与 chain 门禁**，
  //    于是"一条命令"和"点一下"产出不一致（同一件事两套实现 = 必然漂移）。
  //    现在两边都走同一支 `_new-project.mjs --existing`（单一事实源）。
  //    ⚠️ 传 `--services none`：本服务**就是**那个配套（GUI 建项目时它已经在跑），不必自我启动。
  let kitNote = '';
  try {
    const KIT = process.env.N2V_KIT_DIR || 'D:\\dsh\\n2v-kit';
    const mk = path.join(KIT, 'chain', '_new-project.mjs');
    if (!fs.existsSync(mk)) kitNote = '未找到 _new-project.mjs（跳过账本/门禁）';
    else {
      const mkArgs = [mk, dir, '--existing', '--title', title || name,
        '--status', String(req.status || '') === '连载' ? '连载' : '完结',
        '--form', String(req.form || '') === '电影式' ? '电影式' : '漫剧', '--services', 'none'];
      const mr = spawnSync(process.execPath, mkArgs, { encoding: 'utf-8', timeout: 180000 });
      kitNote = mr.status === 0 ? '已建决策账本＋门禁' : ('部件补齐失败：' + String(mr.stderr || mr.stdout || '').slice(0, 160));
    }
  } catch (e) { kitNote = '部件补齐异常：' + e.message; }
  return { code: 200, ok: true, name, crawlStarted, kitNote, url: '/p/' + encodeURIComponent(name) + '/workbench.html' };
}
/* ================= 就地确认（工作台内直接 ✅/❌，写回 manifest 权威状态） ================= */
let titleCache = { at: 0, map: {}, refreshing: false };
async function dshTitles() {
  if (Date.now() - titleCache.at < 600000) return titleCache.map; // 10 分钟内直接用缓存
  if (!titleCache.refreshing) { // 后台刷新，绝不阻塞请求
    titleCache.refreshing = true;
    listSessions()
      .then((list) => {
        const m = {};
        for (const s of list) m[s.sessionId] = { title: s.title || '', updatedAt: s.updatedAt || 0 };
        titleCache = { at: Date.now(), map: m, refreshing: false };
      })
      .catch(() => { titleCache.refreshing = false; });
  }
  return titleCache.map; // 冷启动时先返回空，前端回退显示会话短码
}
function safeProjectDir(name) {
  const n = String(name || '');
  if (!NAME_RE.test(n)) throw new Error('非法项目名');
  const dir = path.join(ROOT, n);
  if (!fs.existsSync(path.join(dir, 'project.json'))) throw new Error('项目不存在：' + n);
  return dir;
}
function appendReviewLog(dir, line) {
  try { fs.appendFileSync(path.join(dir, 'assets', 'review-log.md'), line + '\n', 'utf-8'); } catch (e) { /* ignore */ }
}
// 资产单元格确认：ok=true → final（候选文件移入 refs 根）；ok=false → todo（保留候选并把意见写回 manifest）
/* ===== 工作台「就地确认」→ 同步进确认面板（与 DSH 面板同一份 confirm-state.json） =====
   目的：用户在工作台资产矩阵里点 ✅/❌ 并写意见时，确认面板的「我的意见 / 已确认历史」也要能看到，
   两个界面永远同一份数据，不会"我在资产里提了意见，面板没反应"。 */
const CONFIRM_STATE_FILE = process.env.N2V_CONFIRM_STATE || 'D:\\dsh\\output\\confirm-state.json';
const CONFIRM_LOCK = CONFIRM_STATE_FILE + '.lock';
function readConfirmState() {
  return readStateJson(CONFIRM_STATE_FILE, { seq: 0, sessions: {} });
}
function writeConfirmStateAtomic(st) {
  writeJsonAtomic(CONFIRM_STATE_FILE, st);
}
function projectNovelTitle(name) {
  try { const j = readJson(path.join(safeProjectDir(name), 'project.json')); return (j && j.project && j.project.novelTitle) || name; }
  catch (e) { return name; }
}
function syncReviewToConfirm({ name, label, text, ok, comment, stage, image, groupId, groupTitle, question }) {
  try {
    return withLock(CONFIRM_LOCK, () => {
    const binds = readBinds();
    const b = binds[name];
    const sid = (b && b.sessionId) || ('workbench:' + name); // 没绑会话也要留痕（面板按会话分桶）
    const st = readConfirmState();
    st.sessions = st.sessions || {};
    const s = st.sessions[sid] || (st.sessions[sid] = { presence: { mode: 'active', note: '', hidden: false }, confirms: [] });
    s.confirms = s.confirms || [];
    const gid = groupId || ('wb-' + String(name).replace(/[^\w\u4e00-\u9fa5-]/g, '').slice(0, 24));
    let c = s.confirms.find((x) => x.id === gid);
    if (!c) {
      c = {
        id: gid, sessionId: sid,
        title: groupTitle || ('🖥 工作台就地确认 · ' + projectNovelTitle(name)),
        question: question || '这些是你在项目工作台里直接点选的结果（✅ 定稿 / ❌ 退回 + 意见）。agent 按这里的意见修改，无需再确认一遍。',
        stage: stage || '其他', status: 'pending', items: [], comment: '', createdAt: Date.now(),
      };
      s.confirms.push(c);
    }
    const at = Date.now();
    c.items.push({
      id: 'wb' + at.toString(36) + Math.random().toString(36).slice(2, 5),
      label: String(label || ''), text: text ? String(text) : '', image: image ? String(image) : '',
      ok: !!ok, decided: true, comment: String(comment || ''), at,
    });
    if (c.items.length > 400) c.items = c.items.slice(-400);
    const all = c.items.every((x) => !!x.decided);
    c.status = all ? (c.items.every((x) => !!x.ok) ? 'approve' : 'reject') : 'pending';
    c.updatedAt = at;
    st.seq = (Number(st.seq) || 0) + 1;
    writeConfirmStateAtomic(st);
    return true;
    });
  } catch (e) { return false; } // 同步失败不影响工作台本身的确认写入
}
function reviewAssetCell({ name, charKind, charId, outfit, cellKey, ok, comment }) {
  const dir = safeProjectDir(name);
  const kind = ['characters', 'scenes', 'props'].includes(charKind) ? charKind : 'characters';
  if (!/^[\w\u4e00-\u9fa5-]{1,60}$/.test(String(charId || ''))) throw new Error('非法资产 id');
  const ad = path.join(dir, 'assets', kind, charId);
  const mf = path.join(ad, 'manifest.json');
  if (!fs.existsSync(mf)) throw new Error('该资产没有 manifest.json（先建矩阵登记）');
  const m = JSON.parse(fs.readFileSync(mf, 'utf-8').replace(/^\uFEFF/, ''));
  const o = m.outfits && m.outfits[outfit];
  if (!o) throw new Error('找不到服装/组：' + outfit);
  const cell = o.cells && o.cells[cellKey];
  if (!cell) throw new Error('找不到格：' + cellKey);
  const at = new Date().toISOString().slice(0, 16).replace('T', ' ');
  if (ok) {
    let file = cell.file || '';
    if (file && file.startsWith('_candidates/')) {
      // 候选位于 refs/_candidates/ 下；确认后移入 refs/ 根并去掉 __cN 后缀
      const src = path.join(ad, 'refs', file);
      let base = path.basename(file).replace(/__c\d+/i, '');
      let dstRel = base;
      let dst = path.join(ad, 'refs', dstRel);
      if (fs.existsSync(dst)) {
        const ext = path.extname(base);
        dstRel = base.slice(0, -ext.length) + '-v2' + ext;
        dst = path.join(ad, 'refs', dstRel);
      }
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      if (fs.existsSync(src)) fs.renameSync(src, dst);
      file = dstRel;
    }
    cell.status = 'final';
    cell.file = file;
    cell.confirmedAt = at;
    cell.reviewNote = comment || '';
  } else {
    cell.status = 'todo';
    cell.reviewNote = comment || '';
    cell.rejected = [...(cell.rejected || []), { file: cell.file || '', comment: comment || '', at }];
  }
  m.updated = at.slice(0, 10);
  fs.writeFileSync(mf, JSON.stringify(m, null, 2), 'utf-8');
  appendReviewLog(dir, `- ${at} | ${kind}/${charId} ${outfit}/${cellKey} | ${ok ? '✅ 定稿' : '❌ 退回'} | ${comment || ''}`);
  // T32③ 就地确认落库：写 assets/review.json（与 episodes/<ep>/review.json、frames/review.json 同构的独立账本）。
  // 历史缺口：本行代码之前只写 manifest + review-log ⇒ 三个 review.json 里唯独"资产"这份一直不存在。
  // 键格式 <kind>/<charId>/<outfit>/<cellKey>；由 _chk-assets-manifest.mjs 的 R8 反测（只写不读 = 没实现，硬规则 65）。
  try {
    const rj = path.join(dir, 'assets', 'review.json');
    let r = {};
    try { r = JSON.parse(fs.readFileSync(rj, 'utf-8').replace(/^\uFEFF/, '')); } catch (e) { r = {}; }
    r[`${kind}/${charId}/${outfit}/${cellKey}`] = {
      ok: !!ok, comment: comment || '', at, file: cell.file || '', status: cell.status,
      asset: charId, outfit, cell: cellKey, source: 'workbench-inplace',
    };
    fs.writeFileSync(rj, JSON.stringify(r, null, 2), 'utf-8');   // 无 BOM（硬规则 60）
  } catch (e) { /* 落库失败不影响 manifest 权威状态 */ }
  // 同步进确认面板：面板的「我的意见」里能查到这条（含退回理由）
  const relFile = String(cell.file || '');
  const absImg = relFile && !path.isAbsolute(relFile) ? path.join(ad, 'refs', relFile) : relFile;
  syncReviewToConfirm({
    name,
    label: `${charId} · ${outfit}/${cellKey}` + (cell.label ? ` · ${cell.label}` : ''),
    text: (ok ? '已定稿：' : '已退回：') + (cell.file || '(无图)'),
    ok: !!ok, comment: comment || '', stage: '角色', image: absImg,
  });
  return { ok: true, status: cell.status, file: cell.file || '' };
}
// 段落级确认（改编稿）：写 episodes/<ep>/review.json
function reviewParagraph({ name, epId, file, paraId, ok, comment }) {
  const dir = safeProjectDir(name);
  if (!/^[\w-]{1,20}$/.test(String(epId || '')) || !/^[\w.\-\u4e00-\u9fa5]{1,80}$/.test(String(file || ''))) throw new Error('非法集/文件名');
  if (!/^[A-Za-z0-9_-]{1,30}$/.test(String(paraId || ''))) throw new Error('非法段落 id');
  const epDir = path.join(dir, 'episodes', epId);
  if (!fs.existsSync(epDir)) throw new Error('找不到分集目录：' + epId);
  const rf = path.join(epDir, 'review.json');
  let r = {};
  try { r = JSON.parse(fs.readFileSync(rf, 'utf-8').replace(/^\uFEFF/, '')); } catch (e) { r = {}; }
  r[file] = r[file] || {};
  r[file][paraId] = { ok: !!ok, comment: comment || '', at: new Date().toISOString().slice(0, 16).replace('T', ' ') };
  fs.writeFileSync(rf, JSON.stringify(r, null, 2), 'utf-8');
  appendReviewLog(dir, `- ${r[file][paraId].at} | ${epId}/${file} ${paraId} | ${ok ? '✅' : '❌'} | ${comment || ''}`);
  // 同步进确认面板：段落级的 ✅/❌ 也进「我的意见」，与资产就地确认同源
  syncReviewToConfirm({
    name, groupId: 'wb-' + String(epId).replace(/[^\w-]/g, '') + '-para',
    groupTitle: '🖥 工作台段落确认 · ' + epId + '（' + projectNovelTitle(name) + '）',
    question: '你在工作台分集稿里逐段点的 ✅/❌ 与意见（意见即改稿依据）。',
    label: `${epId}/${file} · ${paraId}`, text: '', ok: !!ok, comment: comment || '', stage: '剧本',
  });
  return { ok: true };
}
// 首尾帧就地确认：写 frames/review.json
function reviewFrame({ name, file, ok, comment }) {
  const dir = safeProjectDir(name);
  const rel = String(file || '').replace(/\\/g, '/');
  if (!rel || rel.indexOf('..') >= 0 || !/^[\w.\-\u4e00-\u9fa5/ ]{1,160}$/.test(rel)) throw new Error('非法帧路径');
  const abs = path.join(dir, 'frames', rel);
  if (!abs.startsWith(path.join(dir, 'frames'))) throw new Error('路径越界');
  if (!fs.existsSync(abs)) throw new Error('找不到帧文件：' + rel);
  const rf = path.join(dir, 'frames', 'review.json');
  let r = {};
  try { r = JSON.parse(fs.readFileSync(rf, 'utf-8').replace(/^\uFEFF/, '')); } catch (e) { r = {}; }
  const at = new Date().toISOString().slice(0, 16).replace('T', ' ');
  r[rel] = { ok: !!ok, comment: comment || '', at };
  fs.writeFileSync(rf, JSON.stringify(r, null, 2), 'utf-8');
  appendReviewLog(dir, `- ${at} | frames/${rel} | ${ok ? '✅ 定稿' : '❌ 退回'} | ${comment || ''}`);
  // 同步进确认面板（阶段=首尾帧），面板「我的意见」能查到
  syncReviewToConfirm({
    name, label: rel, text: ok ? '首尾帧已定稿' : '首尾帧已退回（需重出）',
    ok: !!ok, comment: comment || '', stage: '首尾帧', image: abs,
    groupId: 'wb-' + String(name).replace(/[^\w\u4e00-\u9fa5-]/g, '').slice(0, 24) + '-frames',
    groupTitle: '🖥 工作台首尾帧确认 · ' + projectNovelTitle(name),
    question: '你在工作台「首尾帧」页逐张点的 ✅/❌ 与意见（意见即重出依据）。',
  });
  return { ok: true, file: rel };
}
function rebuildWorkbench(name) {
  try {
    const dir = safeProjectDir(name);
    spawnSync(process.execPath, [path.join(dir, '_workbench', 'build-workbench.mjs'), dir], { encoding: 'utf-8', timeout: 60000 });
    return true;
  } catch (e) { return false; }
}

function crawlStatus(name) {
  const dir = path.join(ROOT, String(name || ''));
  const idx = readJson(path.join(dir, 'bookshelf/raw/_index.json')) || {};
  const run = crawls.get(String(name || ''));
  const ok = (idx.chapters || []).filter((c) => c.ok).length;
  const last = [...(idx.chapters || [])].reverse().find((c) => c.ok);
  return {
    running: !!run || isCrawlingNow(idx),
    startedAt: run ? run.startedAt : null,
    log: run ? run.log : (fs.existsSync(path.join(dir, '_crawl.log')) ? path.join(dir, '_crawl.log') : null),
    done: ok,
    total: idx.total || 0,
    percent: idx.total ? Math.round((ok / idx.total) * 100) : 0,
    gaps: (idx.gaps || []).length,
    lastTitle: last ? last.title : '',
    hasIndex: !!idx.chapters,
  };
}

/* ================= 页面 ================= */
const PAGE = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>novel-to-video · 项目工作台</title>
<style>
  :root{ --bg:#0f1117; --bg2:#171a23; --panel:#1c202b; --panel2:#232838; --line:#2c3142;
    --line2:#3a4157; --tx:#d7dbe6; --tx2:#8b93a7; --tx3:#5c6478; --acc:#e8b34b; --acc2:#6ea8ff; --ok:#4cc38a; --bad:#e56b6b; }
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:var(--bg);color:var(--tx);font-family:"Segoe UI","Microsoft YaHei",sans-serif;font-size:14px;min-height:100vh}
  header{display:flex;align-items:center;gap:12px;padding:14px 22px;background:var(--bg2);border-bottom:1px solid var(--line);position:sticky;top:0;z-index:5;flex-wrap:wrap}
  header h1{font-size:17px}
  header .sub{color:var(--tx2);font-size:12px}
  .wrap{max-width:1200px;margin:0 auto;padding:22px}
  h2{font-size:15px;color:var(--acc);margin:16px 0 10px}
  .card{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:16px 18px;margin-bottom:14px}
  label{display:inline-block;color:var(--tx2);font-size:12px;margin:8px 0 4px}
  input,select{display:block;width:100%;max-width:420px;padding:7px 10px;border:1px solid var(--line2);background:var(--bg);color:var(--tx);border-radius:6px;font-size:13px;outline:none}
  input:focus,select:focus{border-color:var(--acc)}
  .row{display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end}
  .row > div{flex:1;min-width:150px}
  button{cursor:pointer;border:1px solid var(--line2);background:var(--panel2);color:var(--tx);padding:8px 18px;border-radius:7px;font-size:13px;margin-top:12px}
  button:hover{border-color:var(--acc);color:var(--acc)}
  button.pri{background:rgba(232,179,75,.14);border-color:var(--acc);color:var(--acc)}
  button:disabled{opacity:.5;cursor:wait}
  .err{color:var(--bad);font-size:13px;margin-top:8px;white-space:pre-wrap}
  .okc{color:var(--ok);font-size:13px;margin-top:8px}
  .pill{display:inline-block;padding:2px 9px;border-radius:10px;font-size:11px;border:1px solid var(--line2);color:var(--tx2);margin-right:6px}
  .pill.warn{color:#d9a13b;border-color:#d9a13b}
  .pill.ok{color:var(--ok);border-color:var(--ok)}
  .none{color:var(--tx3);padding:20px 4px}
  #tip{color:var(--tx3);font-size:12px;margin-top:14px;line-height:1.9}
  .mini-btn{cursor:pointer;border:1px solid var(--line2);background:var(--panel2);color:var(--tx);padding:5px 10px;border-radius:6px;font-size:12px;flex:0 0 auto}
  .mini-btn:hover{border-color:var(--acc);color:var(--acc)}
  .mini-btn.pri{background:rgba(232,179,75,.14);border-color:var(--acc);color:var(--acc)}
  .srow{display:grid;grid-template-columns:auto 1fr;gap:14px;margin-bottom:12px}
  .srow .cols{display:flex;gap:10px;flex-wrap:wrap}
  .res{display:flex;gap:14px;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin-bottom:10px}
  .res img{width:86px;height:116px;object-fit:cover;border-radius:6px;background:var(--bg2);flex:0 0 auto}
  .res .tt{font-size:15px;font-weight:600}
  .res .au{color:var(--tx2);font-size:12px;margin:2px 0 6px}
  .res .abs{color:var(--tx2);font-size:12.5px;line-height:1.6;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin-bottom:6px}
  .res .meta{color:var(--tx3);font-size:11.5px;margin-bottom:8px}
  .res .acts{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
  .res .acts select{width:auto;display:inline-block;margin-top:0;padding:5px 8px;font-size:12px}
  .res .acts button{margin-top:0;padding:6px 14px;font-size:12.5px}
  .proj{display:flex;align-items:center;gap:14px;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:14px 18px;margin-bottom:10px;cursor:pointer;transition:border-color .15s}
  .proj:hover{border-color:var(--acc)}
  .proj .tt{font-size:15px;font-weight:600}
  .proj .nm{font-family:Consolas,monospace;color:var(--acc2);font-size:12px;margin:2px 0}
  .proj .meta{color:var(--tx3);font-size:12px}
  #list .none{text-align:center}
  .mini{font-size:11px;color:var(--tx3)}
</style>
</head>
<body>
<header>
  <span style="font-size:20px">🎬</span>
  <h1>novel-to-video 项目工作台</h1>
  <span class="sub">小说→AI漫剧 IDE · 项目根：<span id="rootdir"></span></span>
  <span style="flex:1"></span>
  <button id="btn-gui" title="回到 DSH 对话页（建档/改编在这里进行）">💬 对话页</button>
  <a href="http://127.0.0.1:8890/" target="_blank" rel="noopener" title="统一服务管理器（起停/同步/日志/快捷方式）" style="color:var(--tx);text-decoration:none;border:1px solid var(--line);border-radius:8px;padding:5px 10px;font-size:12.5px">🧰 管理器</a>
</header>
<div class="wrap">
  <div class="card">
    <h2 style="margin-top:0">🔍 搜书 · 一键建项目</h2>
    <div class="row">
      <div style="max-width:200px"><label>平台</label><select id="s-platform"><option value="fanqie">番茄小说</option></select></div>
      <div><label>书名 / 作者 / 关键词</label><input id="s-kw" placeholder="如：部族荣光 或 作者名"></div>
      <div style="max-width:120px"><button id="btn-search" class="pri">搜索</button></div>
    </div>
    <div class="err" id="serr"></div>
    <div id="sres"><div class="mini" style="padding:8px 0">结果会显示封面/书名/作者/简介/更新信息；搜到后选「爬取范围」点「一键创建并爬取」即可建项目+自动抓正文。</div></div>
  </div>

  <div class="card">
    <h2 style="margin-top:0">🆕 直接新建（已有书页链接 / 本地书）</h2>
    <div class="row">
      <div><label>项目短名（可留空自动生成）</label><input id="f-name" placeholder="qingluan"></div>
      <div><label>书名</label><input id="f-title" placeholder="青鸾传"></div>
      <div><label>书页/来源链接（可留空）</label><input id="f-src" placeholder="https://fanqienovel.com/page/…"></div>
      <div><label>连载状态</label><select id="f-status"><option value="完结">完结</option><option value="连载">连载中</option></select></div>
      <div><label>成品形态</label><select id="f-form"><option value="漫剧">漫剧式</option><option value="电影式">电影式</option></select></div>
    </div>
    <button class="pri" id="btn-new">新建项目</button>
    <div class="err" id="ferr"></div>
  </div>

  <div class="card">
    <h2 style="margin-top:0">✅ 确认面板 <span class="mini" style="margin-left:8px">原生渲染 · 与 DSH 同一份数据 · 逐项 ✅/❌ + 留言</span></h2>
    <div class="row" style="align-items:center">
      <div style="max-width:150px"><button class="mini-btn" id="cfReload" style="margin-top:0">🔄 刷新</button></div>
      <div class="mini" id="cfHint" style="flex:2">等待逐项确认（资产矩阵图/改编稿/成片都在这里）；决定后自动记录给 agent。</div>
    </div>
    <div class="row" style="margin-top:8px">
      <div><input id="cfNoteSearch" placeholder="🔎 搜索我的意见（角色名/关键词，如 许飞、发型、画风）——跨会话全量查" style="max-width:none;width:100%"></div>
      <div style="max-width:190px"><button class="mini-btn" id="cfScope" style="margin-top:0">📁 只看最近会话</button></div>
      <div style="max-width:150px"><button class="mini-btn" id="cfPendingOnly" style="margin-top:0" title="只显示还有未决项的会话，隐藏已确认完的会话">📌 只看未决</button></div>
    </div>
    <div id="cfMyNotes" style="margin-top:10px"></div>
    <div id="cfRecent" style="margin-top:10px"></div>
    <div id="cfList" style="margin-top:10px"><div class="none">加载中…</div></div>
  </div>

  <h2>📂 项目列表 <span id="crawlbar"></span></h2>
  <div class="row" style="margin:2px 0 12px;align-items:center">
    <div style="max-width:360px"><label>🚀 开工时发送到 Harness 会话（agent 自动接单）</label><select id="sesSel"><option value="">（自动：项目专属会话，无则自动新建）</option></select></div>
    <div><button class="mini-btn" id="sesRefresh" style="margin-top:16px">↻ 刷新会话</button></div>
    <div><button class="mini-btn" id="autoChip" style="margin-top:16px" title="上下文占用达阈值时：提醒 agent 交接 → 未响应则自动换专属会话并注入接手指令">🤖 自动交接：…</button></div>
    <div id="sendState" class="mini" style="flex:2;margin-top:16px">一键开工默认发到项目专属会话（无则自动新建）；自动交接默认开启。</div>
  </div>
  <div id="list"><div class="none">加载中…</div></div>
  <div id="tip">提示：点项目卡片打开 IDE 工作台；「搜书」结果里点「一键创建并爬取」会在后台自动抓正文（bookshelf/raw），抓多少章会在项目列表的哨兵数上体现。新建/创建后仍要回对话让 agent 做阶段 0 确认与速读卡。<br>
  命令行等价：新建 = <code>node 技能目录/tools/init-project.mjs 项目目录</code>；爬取 = <code>node 技能目录/tools/crawl-novel.mjs fanqie &lt;书页URL&gt; --out 项目/bookshelf/raw</code>。</div>
</div>
<script>
(function(){
  'use strict';
  var $=function(s){return document.querySelector(s)};
  function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
  function pill(t,c){return '<span class="pill '+(c||'')+'">'+esc(t)+'</span>'}
  $('#rootdir').textContent='__ROOTDIR__';
  var rootfwd='__ROOTDIR_FWD__';
  function copyTxt(t, btn){
    var done=function(){ var old=btn.textContent; btn.textContent='✓ 已复制'; setTimeout(function(){ btn.textContent=old; },1500); };
    try{
      if(navigator.clipboard&&navigator.clipboard.writeText){ navigator.clipboard.writeText(t).then(done,function(){ fallbackCopy(t); done(); }); return; }
    }catch(e){}
    fallbackCopy(t); done();
  }
  function fallbackCopy(t){
    var ta=document.createElement('textarea'); ta.value=t; document.body.appendChild(ta); ta.select();
    try{ document.execCommand('copy'); }catch(e){}
    document.body.removeChild(ta);
  }
  function cmdText(p){
    var s='请接手 novel-to-video 项目：《'+(p.novelTitle||p.name)+'》（项目目录 '+rootfwd+'/'+p.name+'）。';
    if(p.crawling){ s+='正文抓取中（已 '+p.crawled+(p.totalCrawl?'/'+p.totalCrawl:'')+' 章），可先对已落盘章节建档。'; }
    else if(p.crawled){ s+='正文已抓 '+p.crawled+(p.totalCrawl?'/'+p.totalCrawl:'')+' 章。'; }
    else { s+='正文未抓取。'; }
    s+='请加载 novel-to-video 技能，从阶段 0 开始：确认书目/授权/连载状态与风格 → 对已抓章节做速读卡建档。';
    // 🔴 2026-10 gen32：**三条"开场"指令必须指向同一套东西**（GUI 一键开工 / 自动交接 / 命令行粘贴）。
    //    以前这里只提"加载 novel-to-video 技能"，**没提交接单、也没提决策账本** ⇒
    //    结果接手方会把已定过的事再问一遍（用户最烦的那件事），且要投稿时不知道还有 aigc-publish。
    s+='先读 00-HANDOFF.md（启动协议）与 00-DECISIONS.md（项目级已决事项，别再问）；'
      + '要投稿/上架/签约时再加载 aigc-publish 技能（素材授权链、合规四件套、平台核实、投稿包）。';
    return s;
  }
  $('#btn-gui').onclick=function(){ window.open('http://127.0.0.1:3080','_blank'); };
  function load(){
    fetch('/api/projects').then(function(r){return r.json()}).then(function(list){
      renderList(list);
    }).catch(function(){ $('#list').innerHTML='<div class="none">列表加载失败</div>'; });
  }
  var lastKey='';
  function keyOf(list){ return list.map(function(p){return [p.name,p.crawled,p.totalCrawl,p.crawling,p.lastTitle,p.status,p.boundSession,p.boundGen].join('|')}).join(';'); }
  function renderList(list){
    var h='';
    if(!list.length){ h='<div class="none">还没有项目 —— 搜书一键建，或用手工表单。</div>'; }
    var anyCrawling=false;
    list.forEach(function(p){
      var meta=[];
      if(p.novelTitle) meta.push(p.novelTitle);
      meta.push(p.status||'?');
      var line='';
      if(p.crawling){ anyCrawling=true; meta.push('⏳ 爬取中'); }
      if(p.crawled){ line = p.totalCrawl?('已爬 '+p.crawled+'/'+p.totalCrawl+' 章 ('+Math.round(p.crawled/p.totalCrawl*100)+'%)'):('已爬 '+p.crawled+' 章'); meta.push(line); }
      if(p.boundSession) meta.push('🔗 专属会话 #'+(p.boundGen||1)+(p.boundHistory&&p.boundHistory.length?'（'+p.boundHistory.length+' 代历史）':''));
      if(p.lastTitle&&p.crawling) meta.push('最新 '+esc(p.lastTitle));
      if(p.sentinel) meta.push('哨兵 ch-'+p.sentinel);
      if(p.updated) meta.push('更新 '+p.updated);
      var miss = p.hasWb ? '' : '  <span style="color:var(--bad)">(workbench.html 缺失)</span>';
      var btn = '';
      if (p.hasSource && !p.crawling) {
        btn = ' <button class="mini-btn" data-crawl="'+esc(p.name)+'">'+(p.crawled>0?'⏯ 续爬全文':'▶ 抓正文')+'</button>';
      }
      h += '<div class="proj" data-name="'+esc(p.name)+'"><div style="flex:1">'
        + '<div class="tt">'+esc(p.novelTitle||p.name)+'</div>'
        + '<div class="nm">'+esc(p.name)+'</div>'
        + '<div class="meta">'+meta.map(function(x){return pill(x, p.crawling?(x.indexOf('⏳')>=0?'ok':(p.status==='连载'?'warn':'')):(p.status==='连载'?'warn':''))}).join(' ')+miss+'</div>'
        + '</div>'
        + '<button class="mini-btn pri" data-send="'+esc(p.name)+'" data-inst="'+esc(cmdText(p))+'" style="margin-left:10px">🚀 一键开工</button>'
        + (p.boundSession?'<button class="mini-btn" data-rotate="'+esc(p.name)+'" title="给项目换一个新专属会话（上下文长了交接用）">🔁 换新会话</button>':'')
        + '<button class="mini-btn" data-cmd="'+esc(cmdText(p))+'" title="复制开工指令（备用）">📋</button>'
        + btn
        + '<span style="color:var(--tx3);margin-left:10px">打开 →</span></div>';
    });
    if(!list.length) h='<div class="none">还没有项目 —— 搜书一键建，或用手工表单。</div>';
    $('#list').innerHTML=h;
    var bar=$('#crawlbar');
    if(anyCrawling){
      var txts=list.filter(function(p){return p.crawling}).map(function(p){
        var t=p.novelTitle||p.name;
        if(p.totalCrawl) return t+'：'+p.crawled+'/'+p.totalCrawl+' 章 ('+Math.round(p.crawled/p.totalCrawl*100)+'%)';
        return t+'：已抓 '+p.crawled+' 章';
      });
      bar.innerHTML='<span class="pill ok">⏳ 后台爬取中：'+txts.join('；')+'（页面每 5 秒自动刷新）</span>';
    } else {
      var full=list.filter(function(p){return !p.crawling&&p.crawled&&p.totalCrawl&&p.crawled>=p.totalCrawl});
      if(full.length){
        bar.innerHTML='<span class="pill ok">✅ '+full.map(function(p){return '《'+(p.novelTitle||p.name)+'》正文已抓完 '+p.crawled+' 章'}).join('；')+' —— 点卡片「🚀 一键开工」直接把项目发给 agent 建档</span>';
      } else { bar.innerHTML=''; }
    }
    document.querySelectorAll('#list .proj').forEach(function(el){
      el.onclick=function(ev){
        if(ev.target.closest('[data-crawl]')) return; // 让给爬取按钮
        if(ev.target.closest('[data-cmd]')) return;   // 让给开工指令按钮
        if(ev.target.closest('[data-send]')) return;  // 让给一键开工
        if(ev.target.closest('[data-rotate]')) return; // 让给换会话按钮
        location.href='/p/'+encodeURIComponent(el.getAttribute('data-name'))+'/workbench.html';
      };
    });
    document.querySelectorAll('#list [data-send]').forEach(function(b){
      b.onclick=function(ev){
        ev.stopPropagation();
        var inst=b.getAttribute('data-inst');
        var name=b.getAttribute('data-send');
        var manual=$('#sesSel').value;
        var sid=(manual && manual.length)?manual:undefined;
        b.disabled=true; var old=b.textContent; b.textContent='发送中…';
        var st=$('#sendState');
        fetch('/api/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({instruction:inst,projectName:name,sessionId:sid})})
          .then(function(r){return r.json()})
          .then(function(j){
            if(j.ok){
              var which=j.created?'已为项目新建专属会话并注入指令':'已注入项目专属会话';
              st.innerHTML='<span style="color:var(--ok)">✅ '+esc(which)+'（n2v·书名 · 第 '+(j.gen||1)+' 代）'+(j.archivedOld?'，旧会话已改名为 [#存档]：可回溯':'')+'。打开对话页在左侧找 n2v·书名 会话。</span>';
              setTimeout(function(){ window.open('http://127.0.0.1:3080','_blank'); }, 900);
              setTimeout(tick, 1500);
            } else {
              st.innerHTML='<span style="color:var(--bad)">发送失败：'+esc(j.error||'未知')+' —— 已改为复制指令，请到对话页粘贴</span>';
              copyTxt(inst,b);
              setTimeout(function(){ window.open('http://127.0.0.1:3080','_blank'); }, 600);
            }
            b.disabled=false; b.textContent=old;
          })
          .catch(function(e){ st.innerHTML='<span style="color:var(--bad)">请求失败：'+esc(String(e))+'</span>'; b.disabled=false; b.textContent=old; });
      };
    });
    document.querySelectorAll('#list [data-rotate]').forEach(function(b){
      b.onclick=function(ev){
        ev.stopPropagation();
        var name=b.getAttribute('data-rotate');
        b.disabled=true; var old=b.textContent; b.textContent='创建中…';
        fetch('/api/ensure-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:name,force:true})})
          .then(function(r){return r.json()})
          .then(function(j){
            var st=$('#sendState');
            if(j.ok){ st.innerHTML='<span style="color:var(--ok)">✅ 已换新专属会话（第 '+(j.gen||1)+' 代，标题仍为 n2v·书名 置顶）；旧会话已改名「[#第'+(j.gen-1)+'代 存档]」保留全部历史。</span>'; }
            else { st.innerHTML='<span style="color:var(--bad)">换会话失败：'+esc(j.error||'')+'</span>'; }
            b.disabled=false; b.textContent=old;
            setTimeout(tick, 1200);
          })
          .catch(function(e){ $('#sendState').innerHTML='<span style="color:var(--bad)">请求失败：'+esc(String(e))+'</span>'; b.disabled=false; b.textContent=old; });
      };
    });
    document.querySelectorAll('#list [data-cmd]').forEach(function(b){
      b.onclick=function(ev){
        ev.stopPropagation();
        copyTxt(b.getAttribute('data-cmd'), b);
      };
    });
    document.querySelectorAll('#list [data-crawl]').forEach(function(b){
      b.onclick=function(ev){
        ev.stopPropagation();
        var name=b.getAttribute('data-crawl');
        b.disabled=true; var old=b.textContent; b.textContent='启动中…';
        fetch('/api/crawl',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:name,max:999999})})
          .then(function(r){return r.json()})
          .then(function(j){
            if(j.ok){ b.textContent='⏳ 已启动'; tick(); }
            else { b.textContent=old; b.disabled=false; alert(j.error||'启动失败'); }
          })
          .catch(function(e){ b.textContent=old; b.disabled=false; alert('请求失败：'+e); });
      };
    });
  }
  function tick(){
    fetch('/api/projects').then(function(r){return r.json()}).then(function(list){
      var k=keyOf(list);
      if(k!==lastKey){ lastKey=k; renderList(list); }
    }).catch(function(){});
  }
  setInterval(tick, 5000);
  /* 搜书 */
  $('#btn-search').onclick=function(){
    var kw=$('#s-kw').value.trim();
    var serr=$('#serr');
    if(!kw){ serr.textContent='请输入关键词'; return; }
    serr.textContent='';
    $('#btn-search').disabled=true; $('#btn-search').textContent='搜索中…（约10秒）';
    $('#sres').innerHTML='<div class="none">搜索中…</div>';
    fetch('/api/search?platform=fanqie&q='+encodeURIComponent(kw))
      .then(function(r){return r.json()})
      .then(function(j){
        $('#btn-search').disabled=false; $('#btn-search').textContent='搜索';
        if(j.error){ $('#sres').innerHTML=''; serr.textContent=j.error; return; }
        var items=j.items||[];
        if(!items.length){ $('#sres').innerHTML='<div class="none">没有搜到。试试更短的关键词或直接贴书页链接到「直接新建」。</div>'; return; }
        var h='<div class="mini" style="padding-bottom:8px">共 '+items.length+' 条：</div>';
        items.forEach(function(it){
          var meta=[];
          if(it.author) meta.push('作者 '+esc(it.author));
          if(it.wordCount) meta.push((it.wordCount/10000).toFixed(1)+'万字');
          if(it.readCount) meta.push('在读 '+(it.readCount>=10000?(it.readCount/10000).toFixed(1)+'万':it.readCount));
          if(it.lastChapterTitle) meta.push('最新 '+esc(it.lastChapterTitle));
          if(it.lastUpdate) meta.push('更新 '+it.lastUpdate);
          h += '<div class="res" data-id="'+esc(it.bookId)+'">'
            + '<img src="'+esc(it.cover)+'" referrerpolicy="no-referrer" loading="lazy" alt="cover" onerror="this.remove()">'
            + '<div style="flex:1;min-width:0">'
            + '<div class="tt">'+esc(it.title)+'</div>'
            + '<div class="au">'+(it.category||[]).map(function(c){return pill(c,'acc')}).join('')+pill('番茄','')+'</div>'
            + (it.abstract?'<div class="abs">'+esc(it.abstract)+'</div>':'')
            + '<div class="meta">'+meta.join(' · ')+'</div>'
            + '<div class="acts">'
            + '<select class="cr-' + esc(it.bookId) + '"><option value="0">不爬正文</option><option value="10" selected>爬前 10 章（试读）</option><option value="50">爬前 50 章</option><option value="999999">爬整本（较久）</option></select>'
            + '<button data-act="mk" data-id="'+esc(it.bookId)+'" data-title="'+esc(it.title)+'" data-author="'+esc(it.author)+'" data-src="'+esc(it.pageUrl)+'">一键创建项目</button>'
            + '<button data-act="openpg" data-src="'+esc(it.pageUrl)+'">站内打开</button>'
            + '</div></div></div>';
        });
        $('#sres').innerHTML=h;
        document.querySelectorAll('#sres [data-act="mk"]').forEach(function(b){
          b.onclick=function(){ createFromBook(b, false); };
        });
        document.querySelectorAll('#sres [data-act="openpg"]').forEach(function(b){
          b.onclick=function(){ window.open(b.getAttribute('data-src'),'_blank'); };
        });
      })
      .catch(function(e){ $('#btn-search').disabled=false; $('#btn-search').textContent='搜索'; serr.textContent='请求失败：'+e; });
  };
  function createFromBook(btn, _manual){
    var id=btn.getAttribute('data-id');
    var sel=document.querySelector('.cr-'+id);
    var max=sel?parseInt(sel.value,10):0;
    btn.disabled=true; var old=btn.textContent; btn.textContent=max>0?'创建并爬取中…':'创建中…';
    $('#serr').textContent='';
    fetch('/api/new-project',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      title: btn.getAttribute('data-title'),
      author: btn.getAttribute('data-author'),
      sourceUrl: btn.getAttribute('data-src'),
      crawlMax: max,
      status:'连载', form:'漫剧'
    })}).then(function(r){return r.json()}).then(function(j){
      if(j.ok){
        $('#serr').textContent='';
        $('#serr').className='okc';
        $('#serr').textContent='✅ 已创建项目「'+j.name+'」'+(j.crawlStarted?'，正文爬取已在后台开始（可在项目列表看到已爬章数）':'，可在里面登记书目/开始建档');
        load();
      } else {
        $('#serr').textContent=j.error||'创建失败';
        btn.disabled=false; btn.textContent=old;
      }
    }).catch(function(e){ $('#serr').textContent='请求失败：'+e; btn.disabled=false; btn.textContent=old; });
  }
  /* 手工新建 */
  $('#btn-new').onclick=function(){
    var title=$('#f-title').value.trim();
    var name=$('#f-name').value.trim();
    var src=$('#f-src').value.trim();
    $('#ferr').textContent='';
    if(!name&&!title){ $('#ferr').textContent='至少填书名或项目短名'; return; }
    var btn=$('#btn-new'); btn.disabled=true; btn.textContent='创建中…';
    fetch('/api/new-project',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      name:name, title:title, sourceUrl:src,
      status:$('#f-status').value, form:$('#f-form').value, crawlMax:0
    })}).then(function(r){return r.json()}).then(function(j){
      if(j.ok){ $('#ferr').textContent='✅ 已创建：'+j.name+'（书目/授权请在对话里和 agent 确认）'; $('#ferr').className='okc'; load(); }
      else { $('#ferr').textContent=j.error||'创建失败'; btn.disabled=false; btn.textContent='新建项目'; }
    }).catch(function(e){ $('#ferr').textContent='请求失败：'+e; btn.disabled=false; btn.textContent='新建项目'; });
  };
  function loadSessions(){
    fetch('/api/sessions').then(function(r){return r.json()}).then(function(j){
      var sel=$('#sesSel'); var cur=sel.value;
      sel.innerHTML='<option value="">（自动：最近活跃会话）</option>';
      (j.items||[]).forEach(function(s){
        if(s.blank) return;
        var label=s.title||s.cwd||s.sessionId;
        var o=document.createElement('option');
        o.value=s.sessionId;
        o.textContent=label+(s.running?' ⏳运行中':'')+' · '+(s.sessionId.slice(0,8));
        sel.appendChild(o);
      });
      if(cur) sel.value=cur;
      $('#sendState').textContent='';
    }).catch(function(){ $('#sendState').textContent='⚠️ 读不到 Harness 会话（DSH 未运行？）——一键开工会自动退回复制模式'; });
  }
  /* 确认面板：原生渲染（读 /confirm3/api，决策写回 /confirm3/api，与 DSH 面板同一份数据） */
  /* 🆕 刚提交标记：提交后该组仍留在最上面并保持展开，用户能立刻看到"我的意见已经记上了"，不再有"点了不通过意见就没了"的观感 */
  function cfJustAll(){
    try{ return JSON.parse(localStorage.getItem('n2v-just')||'{}')||{}; }catch(e){ return {}; }
  }
  function cfJustMark(sid,cid,iid,ok,comment){
    try{
      var m=cfJustAll(); var now=Date.now();
      Object.keys(m).forEach(function(k){ if(now-(m[k].t||0) > 30*60000) delete m[k]; }); // 只保留 30 分钟
      m[sid+'|'+cid+'|'+iid]={ok:!!ok,comment:String(comment||'').slice(0,200),t:now};
      localStorage.setItem('n2v-just',JSON.stringify(m));
    }catch(e){}
  }
  function cfJustHas(sid,cid,iid){
    var m=cfJustAll(); var x=m[sid+'|'+cid+'|'+iid];
    return !!(x && (Date.now()-(x.t||0) < 30*60000));
  }
  function cfEsc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  /* 会话归一化：DSH host 可能返回数组或对象，统一成 {真实sessionId: 会话}。
     修掉的真实 bug：按数组下标当 sessionId 提交 → 服务端找不到项、静默无操作（"点了不通过意见就没了"）。 */
  function cfSessMap(raw){
    var map={};
    if(Array.isArray(raw)){ raw.forEach(function(x){ if(x&&x.sessionId) map[String(x.sessionId)]=x; }); }
    else if(raw&&typeof raw==='object'){ Object.keys(raw).forEach(function(k){ var x=raw[k]||{}; map[String(x.sessionId||k)]=x; }); }
    return map;
  }
  function cfWarn(msg){
    var box=document.getElementById('cfWarn');
    if(!box){ box=document.createElement('div'); box.id='cfWarn';
      box.style.cssText='border:1px solid var(--bad);background:rgba(255,80,80,.08);color:var(--bad);border-radius:8px;padding:8px 10px;margin-bottom:8px;font-size:12.5px';
      var host=document.getElementById('cfList'); if(host&&host.parentNode) host.parentNode.insertBefore(box,host); }
    box.textContent=msg; box.style.display='block';
  }
  function cfVerifySaved(sid,cid,iid,cm,kind){
    // 提交后回读服务端：确认真的写进去了（不再"看起来成功、其实被丢"）
    setTimeout(function(){
      fetch('/confirm3/api?t='+Date.now()).then(function(r){return r.json()}).then(function(j){
        var s=cfSessMap(j.sessions)[sid]; if(!s) throw new Error('服务端没有这个会话 '+String(sid).slice(-10));
        var c=(s.confirms||[]).find(function(x){return x.id===cid}); if(!c) throw new Error('服务端没有这个确认组');
        var it=(c.items||[]).find(function(x){return x.id===iid}); if(!it) throw new Error('服务端没有这一项');
        if(kind!=='cm'){
          if(!it.decided) throw new Error('服务端仍未记为已确认');
          if(String(it.comment||'')!==String(cm||'')) throw new Error('服务端保存的意见与提交的不一致');
        }
      }).catch(function(e){
        cfWarn('⚠️ 这次提交可能没落到服务端（'+e.message+'）。请点右上「🔄 刷新」核对，若这一项还是未确认，请再点一次。');
      });
    },1500);
  }
  function cfImgSrc(p){ return '/confirm3/img?path='+encodeURIComponent(p); }
  function cfItemHtml(sid,c,it){
    var just = it.decided && cfJustHas(sid,c.id,it.id); // 刚提交（30 分钟内）→ 高亮且不灰
    var decided = it.decided ? (it.ok?'<span class="pill ok">✅ 已通过</span>':'<span class="pill bad">❌ 已退回</span>') : '<span class="pill wait">⏳ 未确认</span>';
    if(just) decided += ' <span class="pill wait">🆕 刚提交</span>';
    var h='<div style="border:1px solid '+(just?'var(--acc)':(it.decided?'var(--line)':'var(--line2)'))+';border-radius:8px;padding:8px;margin:6px 0;background:var(--bg)'+((it.decided&&!just)?';opacity:.72':'')+'">';
    h+='<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="font-size:13px">'+cfEsc(it.label)+'</b>'+decided+'</div>';
    if(it.image) h+='<div style="margin-top:6px"><img src="'+cfEsc(cfImgSrc(it.image))+'" style="max-width:100%;max-height:300px;border-radius:6px;border:1px solid var(--line)" loading="lazy" onerror="this.remove()"></div>';
    if(it.text) h+='<details'+(it.decided?'':' open')+' style="margin-top:6px"><summary class="mini" style="cursor:pointer">▸ 说明/正文（'+cfEsc(String(it.text).length)+' 字'+(it.decided?'':'，已展开')+'）</summary><pre class="txt" style="max-height:240px;white-space:pre-wrap;font-size:12px">'+cfEsc(it.text)+'</pre></details>';
    if(it.decided){
      if(just) h+='<div class="mini" style="margin-top:4px;color:'+(it.ok?'var(--ok)':'var(--bad)')+'">✅ 已记录，agent 会照此处理（这条 30 分钟内固定留在最上面，不会被折叠走）</div>';
      h+='<div class="mini" style="margin-top:4px">你的意见：'+cfEsc(it.comment||'（未留意见）')+'</div>';
      var dk2='n2v-draft:'+sid+':'+c.id+':'+it.id;
      h+='<div style="display:flex;gap:6px;margin-top:4px;align-items:center">'
        +'<input class="cf-note" data-dk="'+cfEsc(dk2)+'" data-sid="'+cfEsc(sid)+'" data-cid="'+cfEsc(c.id)+'" data-iid="'+cfEsc(it.id)+'" placeholder="补充/修正意见（回车提交）" style="flex:1;min-width:120px;padding:3px 6px;font-size:12px">'
        +'<button class="mini-btn" data-cf="cm" data-sid="'+cfEsc(sid)+'" data-cid="'+cfEsc(c.id)+'" data-iid="'+cfEsc(it.id)+'">💬 更新意见</button>'
        +'</div>';
    } else {
      var dk='n2v-draft:'+sid+':'+c.id+':'+it.id;
      h+='<div style="display:flex;gap:6px;margin-top:6px;align-items:center">'
        +'<input class="cf-note" data-dk="'+cfEsc(dk)+'" data-sid="'+cfEsc(sid)+'" data-cid="'+cfEsc(c.id)+'" data-iid="'+cfEsc(it.id)+'" placeholder="意见（❌ 必填；输入自动存草稿，刷新不丢）" style="flex:1;min-width:120px;padding:3px 6px;font-size:12px">'
        +'<button class="mini-btn" data-cf="ok" data-sid="'+cfEsc(sid)+'" data-cid="'+cfEsc(c.id)+'" data-iid="'+cfEsc(it.id)+'">✅ 通过</button>'
        +'<button class="mini-btn" data-cf="no" data-sid="'+cfEsc(sid)+'" data-cid="'+cfEsc(c.id)+'" data-iid="'+cfEsc(it.id)+'">❌ 不通过</button>'
        +'<button class="mini-btn" data-cf="cm" data-sid="'+cfEsc(sid)+'" data-cid="'+cfEsc(c.id)+'" data-iid="'+cfEsc(it.id)+'">💬 只存意见</button>'
        +'</div>';
    }
    h+='</div>';
    return h;
  }
  function cfApplyDecided(b, kind, cm){
    // 就地改写该行：保留"你的意见"，不让整块面板重绘（用户反馈：点了不通过之后意见像没了）
    try{
      var row=b.parentNode; if(!row) return;
      var box=row.parentNode;
      if(kind!=='cm'){
        try{
          var hdr=box&&box.querySelector('div');
          var pill=hdr&&hdr.querySelector('.pill');
          if(pill){ pill.className='pill '+(kind==='ok'?'ok':'bad'); pill.textContent=(kind==='ok'?'✅ 已通过':'❌ 已退回'); }
          if(hdr && !hdr.querySelector('.cf-just')){
            var sp=document.createElement('span');
            sp.className='pill wait cf-just'; sp.textContent='🆕 刚提交';
            hdr.appendChild(sp);
          }
        }catch(e){}
        row.innerHTML='<span class="mini" style="color:'+(kind==='ok'?'var(--ok)':'var(--bad)')+';font-weight:600">'
          +(kind==='ok'?'✅ 已通过':'❌ 已退回')+'</span>'
          +'<span class="mini" style="margin-left:6px">你的意见：'+cfEsc(cm||'（未留意见）')+'</span>'
          +'<span class="mini" style="color:var(--tx3);margin-left:6px">已记录，agent 会照此改</span>';
      } else {
        row.innerHTML='<span class="mini" style="color:var(--acc)">💬 意见已更新：'+cfEsc(cm||'')+'（已记录）</span>';
      }
      try{ if(box) box.style.borderColor='var(--acc)'; }catch(e){}
    }catch(e){}
  }
  function cfPost(action,sid,cid,iid,ok,comment){
    return fetch('/confirm3/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:action,sessionId:sid,id:cid,itemId:iid,ok:ok,comment:comment||''})}).then(function(r){return r.json();});
  }
  function cfRecentAdd(label, ok, comment){
    try{
      var arr = JSON.parse(localStorage.getItem('n2v-recent')||'[]');
      arr.unshift({label:String(label||'').slice(0,60), ok:!!ok, comment:String(comment||'').slice(0,120), t:Date.now()});
      localStorage.setItem('n2v-recent', JSON.stringify(arr.slice(0,20)));
    }catch(e){}
  }
  function cfRecentHtml(){
    var arr=[]; try{ arr=JSON.parse(localStorage.getItem('n2v-recent')||'[]'); }catch(e){}
    var now=Date.now(); arr=arr.filter(function(x){ return now-(x.t||0) < 30*60000; });
    if(!arr.length) return '';
    var h='<div style="border:1px dashed var(--line2);border-radius:10px;padding:8px 10px;margin-bottom:10px">'
      +'<div class="mini" style="margin-bottom:4px">✅ 最近提交（本浏览器，30 分钟内 '+arr.length+' 条）——提交成功的项会留在这里，供你核对</div>';
    arr.forEach(function(x){
      h+='<div class="mini" style="margin:2px 0"><span class="pill '+(x.ok?'ok':'bad')+'">'+(x.ok?'通过':'退回')+'</span> '
        +cfEsc(x.label)+(x.comment?(' · 意见：'+cfEsc(x.comment)):'')+' <span style="color:var(--tx3)">'+new Date(x.t).toLocaleTimeString('zh-CN')+'</span></div>';
    });
    return h+'</div>';
  }
  var cfLastKey=''; var cfSessions=null; var cfNoteQuery=''; var cfNotesOpen=false;
  var cfShowAll = (function(){ try{ return localStorage.getItem('n2v-cfscope')==='all'; }catch(e){ return false; } })();
  var cfPendingOnly = (function(){ try{ return localStorage.getItem('n2v-cf-pending-only')==='1'; }catch(e){ return false; } })();
  function cfPendingBtn(){
    var b=document.getElementById('cfPendingOnly'); if(!b) return;
    b.textContent = cfPendingOnly ? '📌 只看未决（开）' : '📌 只看未决';
    b.style.borderColor = cfPendingOnly ? 'var(--acc)' : '';
    b.style.color = cfPendingOnly ? 'var(--acc)' : '';
  }
  var cfArchOpen = false, cfSessionCollapsed = {}, cfMoreShown = {}, cfItemsMore = {};
  function cfArchive(sid, hidden){
    fetch('/confirm3/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'hidden',sessionId:sid,hidden:hidden})})
      .then(function(r){return r.json()}).then(function(){ cfLastKey=''; loadConfirms(true); })
      .catch(function(e){ cfWarn('归档失败：'+e); });
  }
  function cfScopeBtn(){
    var b=document.getElementById('cfScope'); if(!b) return;
    b.textContent = cfShowAll ? '📁 显示全部会话' : '📁 只看最近会话';
  }
  function cfHasDrafting(){ // 有未提交内容 → 暂停自动刷新（用户正在填）
    try{
      var ins=document.querySelectorAll('#cfList .cf-note');
      for(var i=0;i<ins.length;i++){ if((ins[i].value||'').trim()) return true; }
    }catch(e){}
    return false;
  }
  function cfMyNotesHtml(sessions){
    // 汇总"我提过的所有意见"（服务端权威数据，跨会话；可按关键词搜索）——防止以为丢了
    var arr=[];
    Object.keys(sessions||{}).forEach(function(sid){
      var s=sessions[sid]||{};
      (s.confirms||[]).forEach(function(c){
        (c.items||[]).forEach(function(it){
          var cm=(it.comment||'').trim();
          if(!it.decided || !cm) return;
          arr.push({proj:(s.title||('会话 '+String(sid).slice(-10))), group:c.title||'', label:it.label||'', ok:it.ok, comment:cm, stage:c.stage||''});
        });
      });
    });
    var q=(cfNoteQuery||'').trim().toLowerCase();
    var total=arr.length;
    if(q) arr=arr.filter(function(x){ return (x.proj+' '+x.group+' '+x.label+' '+x.comment).toLowerCase().indexOf(q)>=0; });
    var shown=arr.slice(-50).reverse();
    var openAttr=(cfNotesOpen||q)?' open':'';
    var h='<details'+openAttr+' style="border:1px solid var(--acc);border-radius:10px;padding:10px;background:var(--panel)">'
      +'<summary style="cursor:pointer;font-weight:600;color:var(--acc);font-size:13px">📝 我的意见（'+(q?(shown.length+'/'+total+' 匹配'):(total+' 条'))+'）'+(openAttr?'':' ▸ 点开查看')+'</summary>'
      +'<div class="mini" style="margin:6px 0">已保存在服务端，不会消失；agent 就是照这些改的</div>';
    if(!shown.length){ h+='<div class="mini">'+(q?'没有匹配"'+cfEsc(cfNoteQuery)+'"的意见':'暂无已提交的意见')+'</div>'; }
    shown.forEach(function(x){
      h+='<div style="border-left:3px solid '+(x.ok?'var(--ok)':'var(--bad)')+';padding:4px 8px;margin:5px 0;background:var(--bg);border-radius:0 6px 6px 0">'
        +'<div class="mini">'+(x.ok?'✅ 通过':'❌ 退回')+' · '+cfEsc(x.proj.slice(0,20))+' · '+cfEsc(x.group.slice(0,24))+' · '+cfEsc(x.label.slice(0,28))+'</div>'
        +'<div style="font-size:12.5px;margin-top:2px;white-space:pre-wrap">'+cfEsc(x.comment)+'</div></div>';
    });
    return h+'</details>';
  }
  function cfSnapshotDrafts(){ // 把当前输入框的值快照进草稿（空值不删——只有提交成功才删该键，避免误清）
    try{
      document.querySelectorAll('#cfList .cf-note').forEach(function(inp){
        var dk=inp.getAttribute('data-dk'); if(!dk) return;
        var v=inp.value||'';
        if(v) localStorage.setItem(dk, v);
      });
    }catch(e){}
  }
  function cfGroupHtml(sid,c,isPend,sNotes){
    var open=(c.items||[]).filter(function(x){return !x.decided});
    var justN=(c.items||[]).filter(function(x){return x.decided && cfJustHas(sid,c.id,x.id)}).length;
    var h='<div style="border:1px solid '+(isPend||justN?'var(--acc)':'var(--line)')+';border-radius:10px;padding:10px;margin:8px 0;background:var(--bg)">';
    h+='<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="color:'+(isPend||justN?'var(--acc)':'var(--tx2)')+'">'+cfEsc(c.title)+'</b>'
      +(c.stage?'<span class="pill">'+cfEsc(c.stage)+'</span>':'')
      +(isPend?('<span class="pill wait">待确认 '+open.length+'/'+((c.items||[]).length)+'</span>'):(justN?'':'<span class="pill ok">✅ 本组已确认完（'+((c.items||[]).length)+' 项）</span>'))
      +(justN?('<span class="pill wait">🆕 你刚提交 '+justN+' 项（意见见下）</span>'):'')+'</div>';
    if(c.question) h+='<div class="mini" style="margin:4px 0 2px">'+cfEsc(c.question)+'</div>';
    if(sNotes) h+='<div class="mini" style="margin:2px 0 2px;color:var(--acc)">📝 本会话你已提过 '+sNotes+' 条意见（顶部「我的意见」可搜索对照，含上一个会话的）</div>';
    var its=(c.items||[]).slice().sort(function(a,b){return (a.decided?1:0)-(b.decided?1:0)});
    var lim = cfItemsMore[c.id] ? its.length : 6;
    its.slice(0,lim).forEach(function(it){ h+=cfItemHtml(sid,c,it); });
    if(its.length>lim) h+='<button class="mini" data-cf-items="'+cfEsc(c.id)+'" style="margin:4px 0">显示其余 '+(its.length-lim)+' 项（本组共 '+its.length+' 项）</button>';
    var undecided=its.filter(function(x){return !x.decided}).length;
    if(undecided>0) h+='<button class="mini" data-cf-bulk="'+cfEsc(sid)+'|'+cfEsc(c.id)+'" style="margin:4px 0 4px 8px">✅ 本组剩余 '+undecided+' 项全部通过</button>';
    return h+'</div>';
  }
  function loadConfirms(force){
    // 正在输入 / 有未提交内容 → 本轮跳过（用户点「🔄 刷新」或提交后才重绘）
    if(!force){
      if(document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('cf-note')) return;
      if(cfHasDrafting()) return;
    }
    cfSnapshotDrafts();
    fetch('/confirm3/api?t='+Date.now()).then(function(r){return r.json()}).then(function(j){
      cfSnapshotDrafts(); // 关键：请求返回后再快照一次，兜住"请求往返期间用户输入的内容"
      var box=$('#cfList'); var sessions=cfSessMap(j.sessions); var pend=0, done=0; var h=''; var keyParts=[];
      // 会话范围：有未决项的会话必显示；其余默认只显示最近 3 个（可切换全部）
      // 已归档（presence.hidden）单独进"已归档会话"折叠区，不参与主列表。
      var sids = Object.keys(sessions);
      var withPend=[], others=[], archived=[];
      sids.forEach(function(sid){
        var s0=sessions[sid]||{};
        if(s0.presence && s0.presence.hidden){ archived.push(sid); return; }
        var cs=s0.confirms||[];
        var hasP = cs.some(function(c){ return c.status==='pending' || (c.items||[]).some(function(x){return !x.decided}) });
        // 刚提交过（30 分钟内）的会话：必须留在可见区，否则"最后一项提交完 → 整会话被折叠 → 意见像丢了"
        var hasJustSession = cs.some(function(c){ return (c.items||[]).some(function(x){ return x.decided && cfJustHas(sid,c.id,x.id) }); });
        (hasP||hasJustSession?withPend:others).push(sid);
      });
      others.sort(function(a,b){ return ((sessions[b]||{}).updatedAt||0) - ((sessions[a]||{}).updatedAt||0); });
      var shown = withPend.concat(cfShowAll ? others : others.slice(0,3));
      var hidden = cfShowAll ? [] : others.slice(3);
      if(cfPendingOnly){ shown = withPend; hidden = []; }
      window.__cfHidden = hidden;
      sids = shown;
      sids.forEach(function(sid){
        var s=sessions[sid]||{}; var cs=(s.confirms||[]).slice().reverse(); // 新的在上
        var sNotes=0; (s.confirms||[]).forEach(function(cc){ (cc.items||[]).forEach(function(ii){ if(ii.decided && (ii.comment||'').trim()) sNotes++; }); });
        var justS=0; (s.confirms||[]).forEach(function(cc){ (cc.items||[]).forEach(function(ii){ if(ii.decided && cfJustHas(sid,cc.id,ii.id)) justS++; }); });
        var pendG=[], histG=[];
        cs.forEach(function(c){
          var open=(c.items||[]).filter(function(x){return !x.decided});
          var hasJust=(c.items||[]).some(function(x){ return x.decided && cfJustHas(sid,c.id,x.id) });
          keyParts.push(c.id+':'+c.status+':'+(c.items||[]).map(function(x){return (x.decided?'1':'0')+((x.comment||'').length)}).join(''));
          // 刚提交的组即使已确认完也留在最上面展开显示（30 分钟内），避免"意见像丢了"
          if(c.status==='pending'||open.length>0||hasJust){ pend+=open.length; pendG.push(c); } else { done++; histG.push(c); }
        });
        if(!pendG.length && !histG.length) return;
        var sTitle = cfEsc(s.title)||('会话 '+cfEsc(String(sid).slice(-12)));
        h+='<div style="border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-bottom:14px;background:var(--panel2)">';
        h+='<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="font-size:13.5px">'+sTitle+'</b>'
          +(pendG.length?('<span class="pill wait">待确认 '+pendG.length+' 组</span>'):'')
          +(justS?('<span class="pill wait">🆕 你刚提交 '+justS+' 项（意见在下面，30 分钟内固定在这）</span>'):'')
          +(histG.length?('<span class="pill ok">已确认 '+histG.length+' 组</span>'):'')
          +'<span style="flex:1"></span>'
          +'<button class="mini" data-cf-collapse="'+cfEsc(sid)+'" title="收起/展开本会话">'+(cfSessionCollapsed[sid]?'▸ 展开':'▾ 收起')+'</button>'
          +'<button class="mini" data-cf-arch="'+cfEsc(sid)+'" title="移入「已归档会话」，可随时恢复">🗄 归档</button>'
          +'</div>';
        if(cfSessionCollapsed[sid]){
          h+='<div class="mini" style="margin-top:6px">已收起（'+(pendG.length+histG.length)+' 组；点「▸ 展开」查看）</div>';
        } else {
          var lim = cfMoreShown[sid] ? pendG.length : 3;
          pendG.slice(0,lim).forEach(function(c){ h+=cfGroupHtml(sid,c,true,sNotes); });
          if(!cfMoreShown[sid] && pendG.length>3) h+='<button class="mini" data-cf-more="'+cfEsc(sid)+'" style="margin:6px 0">显示其余 '+(pendG.length-3)+' 组待确认</button>';
          if(histG.length){
            h+='<details style="margin-top:6px"><summary class="mini" style="cursor:pointer">📚 已确认历史 '+histG.length+' 组（点开可回看每项结果与你的意见，不会消失）</summary>';
            histG.slice(0,10).forEach(function(c){ h+=cfGroupHtml(sid,c,false,sNotes); });
            if(histG.length>10) h+='<div class="mini">…更早的 '+(histG.length-10)+' 组已归档（可用右上「☑ 确认大面板」在 DSH 页查看全量）</div>';
            h+='</details>';
          }
        }
        h+='</div>';
      });
      // 已归档会话：单独折叠区，可恢复；不参与主列表，避免"一堆待确认一直往下拉"
      if(archived.length){
        var aPend=0, aGroups=0;
        archived.forEach(function(sid){ (sessions[sid].confirms||[]).forEach(function(c){ aGroups++; if((c.items||[]).some(function(x){return !x.decided})) aPend++; }); });
        h+='<details style="margin-top:8px"><summary class="mini" style="cursor:pointer">📦 已归档会话（'+archived.length+' 个会话 / '+aGroups+' 组确认'+(aPend?(' · 含 '+aPend+' 组未决'):'')+'）—— 点开可恢复</summary>';
        archived.forEach(function(sid){
          var s=sessions[sid]||{}; var cs=s.confirms||[];
          var pg=cs.filter(function(c){ return (c.items||[]).some(function(x){return !x.decided}); }).length;
          var dg=cs.length-pg;
          h+='<div style="display:flex;gap:8px;align-items:center;padding:6px 0;border-bottom:1px solid var(--line)"><span>'+ (cfEsc(s.title)||('会话 '+cfEsc(String(sid).slice(-12)))) +'</span>'
            +'<span class="pill wait">待确认 '+pg+' 组</span><span class="pill ok">已确认 '+dg+' 组</span>'
            +'<span style="flex:1"></span><button class="mini" data-cf-restore="'+cfEsc(sid)+'">↩ 恢复</button></div>';
        });
        h+='</details>';
      }
      // 更早的会话：折叠显示（默认收起），避免历史堆积干扰
      if(hidden.length){
        var hiddenPend=0, hiddenGroups=0;
        hidden.forEach(function(sid){ (sessions[sid].confirms||[]).forEach(function(c){ hiddenGroups++; if((c.items||[]).some(function(x){return !x.decided})) hiddenPend++; }); });
        h+='<details style="margin-top:8px"><summary class="mini" style="cursor:pointer">📁 更早的会话（'+hidden.length+' 个会话 / '+hiddenGroups+' 组确认'+(hiddenPend?(' · 含 '+hiddenPend+' 组未决'):'')+'）—— 点右上「显示全部会话」可展开</summary>';
        if(hiddenPend) h+='<div class="mini" style="color:var(--bad);margin:4px 0">⚠️ 其中还有未决项，建议点「显示全部会话」处理</div>';
        h+='<div class="mini">（已折叠，避免干扰；数据都在，随时可展开）</div></details>';
      }
      var key=keyParts.join('|')+'#'+pend+'#'+done+'#'+hidden.length+'#'+archived.length+'#'+JSON.stringify(cfSessionCollapsed)+'#'+Object.keys(cfMoreShown).join(',')+'#'+Object.keys(cfItemsMore).join(',')+'#'+(cfPendingOnly?'1':'0');
      cfSessions=sessions; // 缓存供搜索用
      var mn=document.getElementById('cfMyNotes'); if(mn) mn.innerHTML = cfMyNotesHtml(sessions); // 我的意见：每轮刷新
      var rec=document.getElementById('cfRecent'); if(rec) rec.innerHTML = cfRecentHtml(); // 每轮独立刷新，提交后立刻可见
      if(key===cfLastKey){ $('#cfHint').textContent = pend? ('共 '+pend+' 项待确认 · 历史已完成 '+done+' 组') : ('暂无待确认（历史 '+done+' 组）'); return; }
      cfLastKey=key;
      box.innerHTML = (h||'<div class="none">暂无待确认项。agent 提交确认后会出现在这里（每 8 秒自动刷新）。</div>');
      box.querySelectorAll('[data-cf-arch]').forEach(function(b){ b.onclick=function(){ cfArchive(b.getAttribute('data-cf-arch'),true); }; });
      box.querySelectorAll('[data-cf-restore]').forEach(function(b){ b.onclick=function(){ cfArchive(b.getAttribute('data-cf-restore'),false); }; });
      box.querySelectorAll('[data-cf-collapse]').forEach(function(b){ b.onclick=function(){ var sid=b.getAttribute('data-cf-collapse'); cfSessionCollapsed[sid]=!cfSessionCollapsed[sid]; loadConfirms(true); }; });
      box.querySelectorAll('[data-cf-more]').forEach(function(b){ b.onclick=function(){ cfMoreShown[b.getAttribute('data-cf-more')]=true; loadConfirms(true); }; });
      box.querySelectorAll('[data-cf-items]').forEach(function(b){ b.onclick=function(){ cfItemsMore[b.getAttribute('data-cf-items')]=true; loadConfirms(true); }; });
      box.querySelectorAll('[data-cf-bulk]').forEach(function(b){ b.onclick=function(){
        var raw=b.getAttribute('data-cf-bulk')||''; var ix=raw.indexOf('|'); if(ix<0) return;
        var sid=raw.slice(0,ix), cid=raw.slice(ix+1);
        var s=(cfSessions||{})[sid]; var c=s&&(s.confirms||[]).find(function(x){return x.id===cid});
        var items=((c&&c.items)||[]).filter(function(x){return !x.decided}).map(function(x){return {id:x.id,ok:true}});
        if(!items.length) return;
        if(!confirm('本组剩余 '+items.length+' 项全部标记为通过？')) return;
        b.disabled=true;
        fetch('/confirm3/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'respond',sessionId:sid,id:cid,items:items,decision:'approve'})})
          .then(function(r){return r.json()}).then(function(){ cfLastKey=''; loadConfirms(true); })
          .catch(function(e){ b.disabled=false; cfWarn('批量提交失败：'+e); });
      }; });
      $('#cfHint').textContent = pend? ('共 '+pend+' 项待确认 · 历史已完成 '+done+' 组') : ('暂无待确认（历史 '+done+' 组）');
      // 草稿：输入即存 localStorage（刷新/重绘不丢），渲染时回填
      box.querySelectorAll('.cf-note').forEach(function(inp){
        var dk=inp.getAttribute('data-dk');
        if(dk){ try{ var v=localStorage.getItem(dk); if(v) inp.value=v; }catch(e){} }
        var mark=function(){ try{ inp.style.borderColor = inp.value ? 'var(--acc)' : 'var(--line2)'; inp.title = inp.value ? '已记录草稿（未提交前不会丢）' : ''; }catch(e){} };
        mark();
        inp.addEventListener('input',function(){ try{ if(dk) localStorage.setItem(dk,inp.value); }catch(e){} mark(); });
        inp.addEventListener('blur',function(){ try{ if(dk&&inp.value) localStorage.setItem(dk,inp.value); }catch(e){} });
        inp.addEventListener('keydown',function(ev){
          if(ev.key==='Enter'){
            var btn=box.querySelector('[data-cf][data-sid="'+inp.getAttribute('data-sid')+'"][data-cid="'+inp.getAttribute('data-cid')+'"][data-iid="'+inp.getAttribute('data-iid')+'"]');
            if(btn) btn.click();
          }
        });
      });
      box.querySelectorAll('[data-cf]').forEach(function(b){
        b.onclick=function(){
          var sid=b.getAttribute('data-sid'), cid=b.getAttribute('data-cid'), iid=b.getAttribute('data-iid');
          var inp=box.querySelector('.cf-note[data-sid="'+sid+'"][data-cid="'+cid+'"][data-iid="'+iid+'"]');
          var cm=inp?inp.value.trim():'';
          var kind=b.getAttribute('data-cf');
          if(kind==='no' && !cm){ alert('❌ 不通过请先写意见'); if(inp) inp.focus(); return; }
          b.disabled=true;
          var p = kind==='cm' ? cfPost('comment',sid,cid,iid,undefined,cm)
                              : cfPost('item',sid,cid,iid,(kind==='ok'),cm);
          p.then(function(res){
            if(res&&res.ok){
              var okFlag = (kind==='ok');
              if(kind!=='cm') cfJustMark(sid,cid,iid,okFlag,cm);
              var card=b.closest('div[style*="border:1px solid"]');
              var lbl='';
              try{ var t=card&&card.querySelector('b'); if(t) lbl=t.textContent; }catch(e){}
              if(kind!=='cm') cfRecentAdd(lbl, okFlag, cm);
              try{ if(inp&&inp.getAttribute('data-dk')) localStorage.removeItem(inp.getAttribute('data-dk')); }catch(e){}
              cfApplyDecided(b, kind, cm);   // 就地改成"已提交 + 你的意见"，这一行不消失
              cfLastKey='';                  // 下一轮刷新会把 🆕 标记状态画出来（该组仍在最上面展开）
              cfVerifySaved(sid,cid,iid,cm,kind); // 回读服务端核对，防止"看起来成功其实被丢"
            } else { b.disabled=false; alert('提交失败：'+JSON.stringify(res).slice(0,140)); }
          }).catch(function(e){ b.disabled=false; alert('请求失败：'+e); });
        };
      });
    }).catch(function(e){ $('#cfList').innerHTML='<div class="none">读取确认数据失败（DSH 3080 未运行？）：'+cfEsc(String(e))+'</div>'; });
  }
  $('#cfReload').onclick=function(){ loadConfirms(true); };
  var csb=document.getElementById('cfScope');
  if(csb){ csb.onclick=function(){ cfShowAll=!cfShowAll; try{ localStorage.setItem('n2v-cfscope', cfShowAll?'all':'recent'); }catch(e){} cfScopeBtn(); cfLastKey=''; loadConfirms(true); }; cfScopeBtn(); }
  var cpo=document.getElementById('cfPendingOnly');
  if(cpo){ cpo.onclick=function(){ cfPendingOnly=!cfPendingOnly; try{ localStorage.setItem('n2v-cf-pending-only', cfPendingOnly?'1':'0'); }catch(e){} cfPendingBtn(); cfLastKey=''; loadConfirms(true); }; cfPendingBtn(); }
  var cns=document.getElementById('cfNoteSearch');
  if(cns){ cns.addEventListener('input',function(){ cfNoteQuery=cns.value||''; cfNotesOpen=true; var mn=document.getElementById('cfMyNotes'); if(mn&&cfSessions) mn.innerHTML=cfMyNotesHtml(cfSessions); }); }
  setInterval(loadConfirms, 8000);
  function loadAutoChip(){    fetch('/api/auto-config').then(function(r){return r.json()}).then(function(cfg){
      var chip=$('#autoChip');
      chip.textContent='🤖 自动交接：'+(cfg.enabled?'开':'关');
      chip.style.borderColor=cfg.enabled?'var(--ok)':'var(--bad)';
      chip.style.color=cfg.enabled?'var(--ok)':'var(--bad)';
      chip.onclick=function(){
        fetch('/api/auto-config',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({enabled:!cfg.enabled})})
          .then(function(r){return r.json()}).then(function(c2){ cfg.enabled=c2.enabled; loadAutoChip(); });
      };
    }).catch(function(){ $('#autoChip').textContent='🤖 自动交接：未知'; });
  }
  $('#sesRefresh').addEventListener('click',loadSessions);
  $('#s-kw').addEventListener('keydown',function(ev){ if(ev.key==='Enter'){ $('#btn-search').click(); } });
  loadAutoChip();
  loadConfirms();
  loadSessions();
  load();
})();
</script>
</body>
</html>`;

function send(res, code, body, type) {
  res.writeHead(code, {
    'Content-Type': type || 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    'Pragma': 'no-cache',
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const p = u.pathname;
  const j = (code, obj) => send(res, code, JSON.stringify(obj), 'application/json; charset=utf-8');
  try {
    if (p === '/') { send(res, 200, PAGE.split('__ROOTDIR__').join(ROOT).split('__ROOTDIR_FWD__').join(ROOT_FWD), 'text/html; charset=utf-8'); return; }
    if (p === '/api/projects') { j(200, listProjects()); return; }
    if (p === '/api/search') {
      const q = (u.searchParams.get('q') || '').trim();
      const platform = u.searchParams.get('platform') || 'fanqie';
      if (!q) { j(400, { error: '缺少关键词 q' }); return; }
      searchFanqie(q)
        .then((items) => j(200, { items, platform }))
        .catch((e) => j(502, { error: e.message }));
      return;
    }
    if (p === '/api/new-project' && req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => { raw += c; if (raw.length > 200000) req.destroy(); });
      req.on('end', () => {
        apiNewProject(raw).then((r) => j(r.code || 200, r)).catch((e) => j(500, { ok: false, error: e.message }));
      });
      return;
    }
    if (p === '/api/crawl-status') {
      j(200, crawlStatus(u.searchParams.get('name') || ''));
      return;
    }
    // 确认面板反代：8898/confirm3* → DSH 3080/confirm3*（同源内嵌用）
    // GET /confirm3/api 额外「增强」：给每个会话补上标题，便于区分哪条确认属于哪本书
    if (p === '/confirm3/api' && req.method === 'GET') {
      (async () => {
        try {
          const r = await fetch(DSH_WEB + '/confirm3/api', { headers: { accept: 'application/json' } });
          const data = await r.json();
          const titles = await dshTitles();
          // ⚠️ DSH host 返回的是「数组」[{sessionId,presence,confirms}]；前端按对象遍历会把"数组下标"当成 sessionId，
          // 提交时 sessionId=下标 → 服务端找不到该确认项、静默无操作（表现：点了不通过，意见没了）。
          // 这里统一归一化成 {真实sessionId: 会话} 映射，前端与 POST 都用真 id。
          const raw = data.sessions;
          const map = {};
          if (Array.isArray(raw)) {
            for (const x of raw) { if (x && x.sessionId) map[String(x.sessionId)] = x; }
          } else if (raw && typeof raw === 'object') {
            for (const k of Object.keys(raw)) { const x = raw[k] || {}; map[String(x.sessionId || k)] = x; }
          }
          for (const sid of Object.keys(map)) {
            const meta = titles[sid] || {};
            map[sid].title = (typeof meta === 'string' ? meta : meta.title) || map[sid].title || '';
            map[sid].updatedAt = (meta && meta.updatedAt) || map[sid].updatedAt || 0;
          }
          data.sessions = map;
          data.sessionKeys = Object.keys(map); // 兼容旧前端
          j(200, data);
        } catch (e) { j(502, { ok: false, error: 'confirm3 api proxy: ' + e.message }); }
      })();
      return;
    }
    if (p === '/confirm3' || p.startsWith('/confirm3/')) {
      const target = DSH_WEB + p + (u.search || '');
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', async () => {
        try {
          const r = await fetch(target, {
            method: req.method,
            headers: {
              'content-type': req.headers['content-type'] || 'application/json',
              'accept': req.headers['accept'] || '*/*',
            },
            body: (req.method === 'GET' || req.method === 'HEAD') ? undefined : Buffer.concat(chunks),
          });
          const buf = Buffer.from(await r.arrayBuffer());
          res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') || 'application/octet-stream', 'Cache-Control': 'no-store' });
          res.end(buf);
        } catch (e) {
          res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('confirm3 proxy error: ' + e.message);
        }
      });
      return;
    }
    if (p === '/api/sessions') {
      listSessions().then((s) => j(200, { ok: true, items: s })).catch((e) => j(502, { ok: false, error: e.message }));
      return;
    }
    if (p === '/api/session-stats') {
      const q = u.searchParams.get('session') || u.searchParams.get('name') || '';
      projectSessionStats(q).then((s) => j(200, { ok: true, ...s })).catch((e) => j(502, { ok: false, error: e.message }));
      return;
    }
    if (p === '/api/auto-config') {
      const cfg = readAutoCfg();
      if (req.method === 'POST') {
        let raw = '';
        req.on('data', (c) => { raw += c; });
        req.on('end', () => {
          let b = {};
          try { b = JSON.parse(raw); } catch (e) { /* ignore */ }
          const next = { ...cfg };
          if (typeof b.enabled === 'boolean') next.enabled = b.enabled;
          if (typeof b.softAt === 'number') next.softAt = b.softAt;
          if (typeof b.hardAt === 'number') next.hardAt = b.hardAt;
          if (typeof b.activeWithinH === 'number') next.activeWithinH = b.activeWithinH;
          if (typeof b.remindOnce === 'boolean') next.remindOnce = b.remindOnce;
          if (typeof b.autoSwitch === 'boolean') next.autoSwitch = b.autoSwitch;
          if (typeof b.autoSwitchAfterMin === 'number') next.autoSwitchAfterMin = b.autoSwitchAfterMin;
          if (b.pua === true || b.pua === false || b.pua === 'auto') next.pua = b.pua;
          if (b.experts === true || b.experts === false || b.experts === 'auto') next.experts = b.experts;
          if (b.projects && typeof b.projects === 'object') next.projects = { ...(next.projects || {}), ...b.projects };
          saveAutoCfg(next);
          j(200, readAutoCfg());
        });
        return;
      }
      j(200, cfg);
      return;
    }
    if (p === '/api/auto-handoff' && req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => { raw += c; if (raw.length > 10000) req.destroy(); });
      req.on('end', () => {
        let b = {};
        try { b = JSON.parse(raw); } catch (e) { /* ignore */ }
        // ⚠️ 幂等闸门参数：调用方可带 `expectGen`/`expectSessionId`（不一致就放弃本次切换）。
        //   `allowRepeat: true` ⇒ `force`（显式越过冷却，供人工"确认要连切"用，别默认开）。
        const eg = typeof b.expectGen === 'number' ? b.expectGen : null;
        const es = typeof b.expectSessionId === 'string' ? b.expectSessionId : null;
        // ⚠️ 参数错误**在这里就挡住并回 400**（别让它走到 502）：不带 name 的交接会建出一个
        //    cwd=项目根、指令里写着 undefined 的会话（2026-09-23 pipa gen5 实测踩到）。
        if (!String(b.name || '').trim()) {
          let avail = [];
          try { avail = fs.readdirSync(ROOT).filter((d) => fs.existsSync(path.join(ROOT, d, 'project.json'))) } catch (e) { /* ignore */ }
          j(400, { ok: false, error: '缺少 name：请在 body 里带 {"name":"<项目名>"}。可用项目：' + (avail.join('、') || '(无)') });
          return;
        }
        autoSwitchProject(b.name, b.reason || 'agent 主动交接', !!b.dry, eg, es, !!b.allowRepeat, { pua: b.pua, experts: b.experts, goal: b.goal })
          .then((r) => j(200, { ok: true, ...r }))
          .catch((e) => j(502, { ok: false, error: e.message }));
      });
      return;
    }
    if (p === '/api/ensure-session' && req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => { raw += c; if (raw.length > 10000) req.destroy(); });
      req.on('end', () => {
        let b = {};
        try { b = JSON.parse(raw); } catch (e) { /* ignore */ }
        ensureProjectSession(b.name, !!b.force)
          .then((r) => j(200, { ok: true, ...r }))
          .catch((e) => j(502, { ok: false, error: e.message }));
      });
      return;
    }
    if (p === '/api/review' && req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => { raw += c; if (raw.length > 20000) req.destroy(); });
      req.on('end', () => {
        let b = {};
        try { b = JSON.parse(raw); } catch (e) { /* ignore */ }
        try {
          const r = reviewAssetCell(b);
          rebuildWorkbench(b.name);
          j(200, r);
        } catch (e) { j(400, { ok: false, error: e.message }); }
      });
      return;
    }
    if (p === '/api/review-episode' && req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => { raw += c; if (raw.length > 20000) req.destroy(); });
      req.on('end', () => {
        let b = {};
        try { b = JSON.parse(raw); } catch (e) { /* ignore */ }
        try {
          const r = reviewParagraph(b);
          rebuildWorkbench(b.name);
          j(200, r);
        } catch (e) { j(400, { ok: false, error: e.message }); }
      });
      return;
    }
    if (p === '/api/review-frame' && req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => { raw += c; if (raw.length > 20000) req.destroy(); });
      req.on('end', () => {
        let b = {};
        try { b = JSON.parse(raw); } catch (e) { /* ignore */ }
        try {
          const r = reviewFrame(b);
          rebuildWorkbench(b.name); // 就地确认不刷新页面，这里只是让别处打开的工作台也同步
          j(200, r);
        } catch (e) { j(400, { ok: false, error: e.message }); }
      });
      return;
    }
    if (p === '/api/send' && req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => { raw += c; if (raw.length > 200000) req.destroy(); });
      req.on('end', () => {
        let b = {};
        try { b = JSON.parse(raw); } catch (e) { /* ignore */ }
        sendToHarness(b.instruction, b.sessionId, b.projectName)
          .then((r) => j(200, { ok: true, ...r }))
          .catch((e) => j(502, { ok: false, error: e.message }));
      });
      return;
    }
    if (p === '/api/crawl' && req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => { raw += c; if (raw.length > 10000) req.destroy(); });
      req.on('end', () => {
        let b = {};
        try { b = JSON.parse(raw); } catch (e) { /* ignore */ }
        j(200, startCrawl(b.name, b.max));
      });
      return;
    }
    if (p.startsWith('/p/')) {
      const rest = decodeURIComponent(p.slice(3));
      const seg = rest.split('/');
      const name = seg[0];
      if (!NAME_RE.test(name)) { j(400, { error: 'bad project name' }); return; }
      const rel = seg.slice(1).join('/');
      const base = path.join(ROOT, name);
      const fp = path.normalize(path.join(base, rel || ''));
      if (!fp.startsWith(base)) { send(res, 403, 'forbidden'); return; }
      if (!fs.existsSync(fp) || !fs.statSync(fp).isFile()) { send(res, 404, 'not found: /p/' + name + '/' + rel); return; }
      const ext = path.extname(fp).toLowerCase();
      // workbench.html 等 HTML 一律不缓存（避免用户刷新仍跑旧版 JS）
      if (ext === '.html' || ext === '.htm') { send(res, 200, fs.readFileSync(fp), MIME[ext] || 'text/html; charset=utf-8'); return; }
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(fp));
      return;
    }
    send(res, 404, 'not found');
  } catch (e) {
    j(500, { error: 'server error: ' + e.message });
  }
});

function listen(port) {
  server.once('error', (e) => {
    if (e.code === 'EADDRINUSE' && port < PORT + 20) listen(port + 1);
    else { console.error('启动失败：' + e.message); process.exit(1); }
  });
  server.listen(port, '127.0.0.1', () => {
    console.log('novel-to-video 工作台服务：http://127.0.0.1:' + port + '/  （项目根：' + ROOT + '）');
    console.log('自动交接看门狗：上下文假设 ' + Math.round(CTX_ASSUME / 1000) + 'k，软阈值 ' + readAutoCfg().softAt + ' / 硬阈值 ' + readAutoCfg().hardAt + ' tokens（周期 ' + Math.round(WATCH_MS / 60000) + ' 分钟；activeWithinH=' + readAutoCfg().activeWithinH + '，remindOnce=' + (readAutoCfg().remindOnce ? 'on' : 'off') + '，autoSwitch=' + (readAutoCfg().autoSwitch ? 'on' : 'off') + '）' + (readAutoCfg().enabled ? '（开）' : '（关）') + '；harness compaction 在 ' + Math.round(CTX_ASSUME * 0.8 / 1000) + 'k 兜底');
    setTimeout(watchdogTick, 60000);        // 首轮延后 60s
    setInterval(watchdogTick, WATCH_MS);
  });
}
listen(PORT);

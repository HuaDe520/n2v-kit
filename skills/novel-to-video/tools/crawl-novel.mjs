#!/usr/bin/env node
// crawl-novel.mjs — 小说正文自动爬取（novel-to-video 阶段 1.1 用；v2 目录驱动）
// 当前实现：番茄小说（fanqienovel.com）。原则：只爬"你有权阅读"的内容（免费章/已购/作者本人），
// 不绕过付费与登录限制；频率克制；断点续爬（已落盘章自动跳过）。
//
// 用法:
//   node crawl-novel.mjs fanqie <书页URL或bookId> --out <项目>/bookshelf/raw [--max N] [--from N]
//     [--profile <Edge用户目录>] [--skip-paid] [--force] [--startId <章id>]
// 例:
//   node crawl-novel.mjs fanqie https://fanqienovel.com/page/7069948840148732967 --out "...\bookshelf\raw" --max 3
//
// 输出: <out>/ch-<4位序号>.txt（头部：书名/章名/章节ID/来源/抓取日期/字数）
//      + <out>/_index.json（清单/断点，重跑自动续爬）
//
// 机制（2026-09-10 实测）:
//   ① 打开任一阅读页，页面自动请求 /api/reader/directory/detail?bookId=…（带 a_bogus 签名）
//      → 捕获响应拿 allItemIds（全书章序）
//   ② 逐章导航 /reader/<章id>，页面自动带签名请求 /api/reader/full?itemId=<章id>
//      → 捕获 JSON chapterData：title/content(html)/nextItemId/needPay/isChapterLock…
//   ③ 无捕获或 needPay 时 DOM 兜底（.muye-reader-content）；付费锁定章记跳过
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { hasPua, decodeFanqie } from './deobfuscate-fanqie.mjs';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- args ---------- */
function arg(name, def) { const i = process.argv.indexOf('--' + name); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def; }
const has = (name) => process.argv.includes('--' + name);
const mode = process.argv[2];
const source = process.argv[3];
const outDir = path.resolve(arg('out') || 'bookshelf/raw');
const maxCh = parseInt(arg('max') || '999999', 10);
const fromN = Math.max(1, parseInt(arg('from') || '1', 10));
const profileArg = arg('profile', '');
const skipPaid = has('skip-paid');
const force = has('force');
const startIdArg = arg('startId', '');
const attachPort = arg('attach', '');
const port = 9260 + Math.floor(Math.random() * 40);

if (mode !== 'fanqie' || !source) {
  console.log('用法: node crawl-novel.mjs fanqie <书页URL或bookId> --out <目录> [--max N] [--from N] [--startId 章id] [--profile <Edge用户目录>] [--skip-paid] [--force]');
  process.exit(1);
}
const bookId = (String(source).match(/\d{15,}/) || [String(source)])[0];

/* ---------- CDP ---------- */
async function openBrowser() {
  const tmpProf = path.join(outDir, '.crawl-prof-' + process.pid);
  const prof = profileArg || tmpProf;
  if (!profileArg) fs.mkdirSync(prof, { recursive: true });
  const child = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--user-data-dir=' + prof, '--remote-debugging-port=' + port, '--window-size=1280,1600', 'about:blank'], { stdio: 'ignore' });
  let ws = null;
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch('http://127.0.0.1:' + port + '/json');
      const list = await r.json();
      const p = list.find((t) => t.type === 'page');
      if (p) { ws = new WebSocket(p.webSocketDebuggerUrl); break; }
    } catch (e) { /* up? */ }
    await sleep(250);
  }
  if (!ws) { child.kill(); throw new Error('Edge CDP 启动失败'); }
  await new Promise((r) => { ws.onopen = r; });
  let msgId = 0; const pending = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  // 2026-10-22 修：CDP 请求必须带超时 —— 导航把 requestId 打断时 getResponseBody 的 Promise 会永远不 resolve，整个抓取静默卡死（实测卡 10 分钟无输出）。
  const send = (method, params) => new Promise((res) => { const id = ++msgId; const to = setTimeout(() => { if (pending.has(id)) { pending.delete(id); res({ timeout: true }); } }, 20000); pending.set(id, (m) => { clearTimeout(to); res(m); }); ws.send(JSON.stringify({ id, method, params: params || {} })); });
  const evl = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, timeout: 60000 });
    if (r.result && r.result.exceptionDetails) throw new Error('页面执行错误: ' + String((r.result.exceptionDetails.exception || {}).description || '').slice(0, 300));
    return r.result && r.result.result ? r.result.result.value : undefined;
  };
  return { child, ws, send, evl };
}

/* ---------- attach 模式：复用已开调试端口的浏览器（2026-10-22 新增） ----------
 * 为什么需要：冷 profile 起的 headless 实例常被番茄风控（页面只回 5KB 空壳、ready 永远 loading），
 * 而「已经暖过/登录过」的浏览器实例能正常渲染。用 --attach <端口> 直接借用那个实例（不新建 profile）。 */
async function attachBrowser(p) {
  const r = await fetch('http://127.0.0.1:' + p + '/json');
  const list = await r.json();
  const t = list.find((x) => x.type === 'page');
  if (!t) throw new Error('attach 端口 ' + p + ' 上找不到 page');
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res) => { ws.onopen = res; });
  let msgId = 0; const pending = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  // 2026-10-22 修：CDP 请求必须带超时 —— 导航把 requestId 打断时 getResponseBody 的 Promise 会永远不 resolve，整个抓取静默卡死（实测卡 10 分钟无输出）。
  const send = (method, params) => new Promise((res) => { const id = ++msgId; const to = setTimeout(() => { if (pending.has(id)) { pending.delete(id); res({ timeout: true }); } }, 20000); pending.set(id, (m) => { clearTimeout(to); res(m); }); ws.send(JSON.stringify({ id, method, params: params || {} })); });
  const evl = async (expression) => {
    const r2 = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, timeout: 60000 });
    if (r2.result && r2.result.exceptionDetails) throw new Error('页面执行错误: ' + String((r2.result.exceptionDetails.exception || {}).description || '').slice(0, 300));
    return r2.result && r2.result.result ? r2.result.result.value : undefined;
  };
  return { child: { kill() { /* attach 模式不关别人的浏览器 */ } }, ws, send, evl, attached: true };
}

/* ---------- index ---------- */
function loadIndex() {
  try { return JSON.parse(fs.readFileSync(path.join(outDir, '_index.json'), 'utf-8')); } catch (e) { return { bookId, chapters: [], gaps: [] }; }
}
const saveIndex = (idx) => fs.writeFileSync(path.join(outDir, '_index.json'), JSON.stringify(idx, null, 1), 'utf-8');
const okSet = (idx) => new Set(idx.chapters.filter((c) => c.ok).map((c) => c.itemId));

/* ---------- 互斥锁（防止双开并行写同一 outDir） ---------- */
const LOCK = path.join(outDir, '_crawl.lock');
function pidAlive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return false; } }
function acquireLock() {
  try {
    if (fs.existsSync(LOCK)) {
      const l = JSON.parse(fs.readFileSync(LOCK, 'utf-8'));
      if (l.pid && pidAlive(l.pid) && Date.now() - (l.ts || 0) < 6 * 3600e3) {
        console.error('已有爬虫实例在跑（pid ' + l.pid + '，锁 ' + LOCK + '）。如需强杀请删锁文件后重试。');
        process.exit(3);
      }
    }
    fs.writeFileSync(LOCK, JSON.stringify({ pid: process.pid, ts: Date.now() }), 'utf-8');
  } catch (e) { /* 锁写入失败不阻塞（只警告） */ console.error('⚠️ 锁文件写入失败：' + e.message); }
}
function releaseLock() {
  try {
    const l = JSON.parse(fs.readFileSync(LOCK, 'utf-8'));
    if (l.pid === process.pid) fs.rmSync(LOCK, { force: true });
  } catch (e) { /* ignore */ }
}
const numOf = (idx, itemId) => { const c = idx.chapters.find((x) => x.itemId === itemId); return c ? c.num : 0; };

function htmlToText(h) {
  return String(h || '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* ---------- main ---------- */
fs.mkdirSync(outDir, { recursive: true });
acquireLock();
try {
const idx = loadIndex();
if (!(idx.chapters && idx.chapters.length)) {
  // 恢复：_index 丢失/未写但 ch-*.txt 已在 → 从文件头重建（崩溃/中断续爬用）
  try {
    const files = fs.readdirSync(outDir).filter((f) => /^ch-\d+\.txt$/.test(f)).sort();
    for (const f of files) {
      const head = fs.readFileSync(path.join(outDir, f), 'utf-8').split('\n').slice(0, 7).join('\n');
      const g = (re) => { const m = head.match(re); return m ? m[1].trim() : ''; };
      idx.chapters.push({
        num: parseInt((f.match(/ch-(\d+)/) || [0, 0])[1], 10),
        itemId: g(/章节ID：(\d+)/),
        title: g(/章名：(.*)/),
        file: f, ok: true, paid: false,
        fetchedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      });
    }
    if (files.length) { idx.total = idx.total || 0; console.log('从已有文件恢复 ' + files.length + ' 章进度'); }
  } catch (e) { /* ignore */ }
}
const captured = okSet(idx);
let paidStop = idx.paidStop;
console.log('书ID: ' + bookId + ' → ' + outDir + (profileArg ? '（复用登录profile）' : '（临时无痕profile，免费章可直读）'));
console.log('已抓 ' + captured.size + ' 章（force=' + force + '）');

const b = attachPort ? await attachBrowser(attachPort) : await openBrowser();
try {
  await b.send('Network.enable');
  await b.send('Page.enable');
  // 2026-10-22 修：headless 默认 UA 会被番茄判成移动端并跳 ?force_mobile=1（正文/目录都靠 JS 后加载 ⇒ 抓空）。
  // 统一伪装成桌面 Edge，避免移动页 + 触发 SSR 输出完整目录 DOM。
  if (process.argv.includes('--ua')) await b.send('Network.setUserAgentOverride', {
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/155.0.0.0',
    acceptLanguage: 'zh-CN,zh;q=0.9',
    platform: 'Win32',
  });

  /* ① 章目录：捕获 directory/detail 响应 */
  let allIds = [];
  const dirReq = [];
  const onDir = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Network.requestWillBeSent' && m.params.request.url.includes('/api/reader/directory/detail')) dirReq.push(m.params.requestId);
  };
  b.ws.addEventListener('message', onDir);
  let seedUrl;
  if (startIdArg) {
    seedUrl = 'https://fanqienovel.com/reader/' + startIdArg;
  } else {
    // 静态取书页首个章链接作种子（无需签名）
    let hrefId = null;
    try {
      const r = await fetch('https://fanqienovel.com/page/' + bookId, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126 Safari/537.36' } });
      const t = await r.text();
      const m = t.match(/href="\/reader\/(\d{15,})"/);
      hrefId = m && m[1];
    } catch (e) { /* ignore */ }
    seedUrl = 'https://fanqienovel.com/reader/' + (hrefId || bookId);
  }
  // 暖首页种 cookie（2026-10-22 修：冷 profile 直接进 reader 页，番茄常回空 body/风控页 ⇒ 目录与正文都拿不到）
  await b.send('Page.navigate', { url: 'https://fanqienovel.com/' });
  await sleep(2500);
  await b.send('Page.navigate', { url: seedUrl });
  await sleep(7000);
  for (const rid of [...dirReq]) {
    try {
      const rr = await b.send('Network.getResponseBody', { requestId: rid });
      const j = JSON.parse(rr.result.body);
      const d = j && j.data;
      if (d && Array.isArray(d.allItemIds)) allIds = d.allItemIds;
    } catch (e) { /* skip */ }
  }
  b.ws.removeEventListener('message', onDir);
  if (!allIds.length) {
    // 兜底：书页 href
    await b.send('Page.navigate', { url: 'https://fanqienovel.com/page/' + bookId });
    await sleep(60000); // 2026-10-22：本机实测该书页水合常 >35s（6s/12s 都还 ready=loading、DOM 仅 ~5KB 空壳）
    const hrefs = await b.evl(`(()=>[...new Set([...(document.querySelector('.page-directory-content')||document).querySelectorAll('a[href^="/reader/"]')].map(a=>(a.getAttribute('href').match(/\\d{15,}/)||[])[0]).filter(Boolean))])()`).catch(() => []);
    allIds = hrefs || [];
  }
  if (!allIds.length) {
    // 2026-10-22 修：失败原因原来被吞掉（只报"拿不到章目录"），现打印现场诊断，便于判断是风控/慢加载/结构变化
    const diag = await b.evl(`(()=>({url:location.href,t:document.title,ready:document.readyState,len:document.documentElement.outerHTML.length,dir:!!document.querySelector('.page-directory-content'),links:document.querySelectorAll('a[href^="/reader/"]').length,body:(document.body?document.body.innerText:'').slice(0,120)}))()`).catch((e) => ({ evlError: String(e).slice(0, 200) }));
    console.error('诊断：' + JSON.stringify(diag));
    console.error('拿不到章目录（书可能需登录或页面结构变化），试试 --profile 复用已登录浏览器或改天再跑');
    process.exit(2);
  }
  if (startIdArg) {
    const i = allIds.indexOf(startIdArg);
    if (i >= 0) allIds = allIds.slice(i);
  }
  idx.total = allIds.length;       // 供进度显示（done/total）
  idx.lastActiveAt = Date.now();   // 心跳：服务端据此判断"是否在爬"
  saveIndex(idx);
  console.log('章目录: ' + allIds.length + ' 章（首=' + allIds[0] + ' … 末=' + allIds[allIds.length - 1] + '）');

  /* ② 逐章抓取 */
  let written = idx.chapters.filter((c) => c.ok).length;
  const decodeText = (rawHtmlText) => {
    if (!hasPua(rawHtmlText)) return rawHtmlText;
    const d = decodeFanqie(rawHtmlText);
    if (d.residual > 0) console.log('  ⚠️ 码表残留 PUA ' + d.residual + ' 个（番茄码表可能已更新，见 deobfuscate-fanqie.mjs 头注）');
    return d.text;
  };
  const headerMeta = (cd, paid) =>
    '书名：' + (cd.bookName || '') + '\n章名：' + (cd.title || '') + '\n章节ID：' + (cd.itemId || '') + '\n序号：' + (cd.realChapterOrder ?? '') + '\n字数：' + (cd.chapterWordNumber ?? '') + '\n来源：https://fanqienovel.com/reader/' + (cd.itemId || '') + '\n抓取：' + new Date().toISOString().slice(0, 10) + (paid ? '\n状态：付费/锁定（未抓正文，仅占位）' : '') + '\n\n';
  let targetMax = Math.min(allIds.length, maxCh);
  if (!force) { /* 续爬：从第一个未抓的序号开始 */ }
  let n = written; // 新章序号从已抓数量后开始（若 force 则从1重写）
  if (force) { idx.chapters = []; n = 0; }

  let lastReport = 0;
  let nextForceNav = true; // 首章必须整页导航（页面当前停在哪一章是未知的，直接点"下一章"会点错章）
  for (let pos = 0; pos < targetMax; pos++) {
    const itemId = allIds[pos];
    if (!force && captured.has(itemId)) continue;
    if (paidStop && !skipPaid) { console.log('遇付费章停止（--skip-paid 继续）。当前进度 pos=' + pos); break; }

    const fullReqs = [];
    const onFull = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Network.requestWillBeSent' && m.params.request.url.includes('/api/reader/full')) fullReqs.push({ url: m.params.request.url, reqId: m.params.requestId });
    };
    b.ws.addEventListener('message', onFull);
    // 2026-10-22：整页导航在本机约 35s/章（SPA 水合慢）⇒ 章节序连续时改点页面自己的「下一章」做 SPA 换章
    // （~1s，仍由页面自己发签名请求）。为防止点错章，SPA 路径**只认 API 回包里 itemId 相符的章**，
    // 拿不到就记 gap 并让下一章强制整页导航（nextForceNav）重新对齐，绝不用 DOM 兜底写"可能串章"的正文。
    const spaUsed = !nextForceNav && pos > 0 && await b.evl(`(()=>{const btn=[...document.querySelectorAll('button')].find(x=>/下一章/.test(x.textContent||''));if(!btn)return false;btn.click();return true})()`).catch(() => false);
    if (!spaUsed) await b.send('Page.navigate', { url: 'https://fanqienovel.com/reader/' + itemId });
    let got = null;
    for (let w = 0; w < 9 && !got; w++) {
      await sleep(1100);
      for (const q of [...fullReqs]) {
        if (!q.url.includes('itemId=' + itemId)) continue;
        try {
          const rr = await b.send('Network.getResponseBody', { requestId: q.reqId });
          const j = JSON.parse(rr.result.body);
          const cd = j && j.data && j.data.chapterData;
          if (cd && String(cd.itemId) === String(itemId)) { got = cd; break; }
        } catch (e) { /* body 未就绪 */ }
      }
    }
    b.ws.removeEventListener('message', onFull);

    let cd = got;
    let paid = false;
    if (cd) paid = !!(cd.needPay || cd.isChapterLock || cd.isPaidPublication || cd.isPaidStory);
    // SPA 路径的"内容归属"硬证据：地址栏已切到该 itemId（SPA 换章会改 URL）；整页导航本来就是该章
    const spaOnTarget = !spaUsed || await (async () => {
      for (let w = 0; w < 8; w++) {
        const u = await b.evl('location.pathname').catch(() => '');
        if (String(u).includes(itemId)) return true;
        await sleep(500);
      }
      return false;
    })();
    if (!cd && !skipPaid && spaOnTarget) {
      // DOM 兜底
      // DOM 兜底（2026-10-22 修：本机 DNS 间歇故障 + SPA 水合常 >35s ⇒ 原来只读一次常拿到空壳，
      // 于是被判"无权限"记 gaps；改为轮询等正文出现，最多 ~40s）
      let domTxt = '';
      for (let w = 0; w < 40 && (!domTxt || domTxt.length < 150); w++) {
        await sleep(1000);
        domTxt = await b.evl(`(()=>{const c=document.querySelector('.muye-reader-content,[class*=read-content],article');if(!c)return '';return (c.innerText||'').trim()})()`).catch(() => '');
      }
      if (domTxt && domTxt.length > 150) {
        const t = await b.evl(`document.title.replace(/在线免费阅读_番茄小说官网\\s*$/,'').trim()`).catch(() => '');
        cd = { itemId, title: t || '第' + (pos + 1) + '章', content: domTxt.split('\n').map((x) => '<p>' + x + '</p>').join(''), chapterWordNumber: domTxt.length, bookName: '', nextItemId: null, realChapterOrder: pos + 1 };
      }
    }
    if (cd) {
      const order = (Number(cd.realChapterOrder) > 0) ? Number(cd.realChapterOrder) : pos + 1; // 书内真实章序（并发安全的主键）
      const f = 'ch-' + String(order).padStart(4, '0') + '.txt';
      const bodyTxt = paid ? '' : decodeText(htmlToText(cd.content));
      fs.writeFileSync(path.join(outDir, f), headerMeta(cd, paid) + bodyTxt + '\n', 'utf-8');
      idx.chapters = idx.chapters.filter((x) => x.itemId !== String(itemId));
      idx.chapters.push({ num: order, itemId: String(itemId), title: cd.title, file: f, ok: !paid, paid, wordNum: cd.chapterWordNumber, nextItemId: cd.nextItemId || null, fetchedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') });
      captured.add(String(itemId));
      console.log('  [第' + (pos + 1) + '/' + allIds.length + '] ch-' + String(order).padStart(4, '0') + ' ' + String(cd.title).slice(0, 34) + (paid ? ' [付费/锁定]' : ' (' + (cd.chapterWordNumber || '?') + '字)'));
      if (paid && !skipPaid) { idx.paidStop = paidStop = true; saveIndex(idx); }
    } else {
      idx.gaps = idx.gaps || [];
      idx.gaps.push({ itemId, pos: pos + 1, at: new Date().toISOString() });
      console.log('  [第' + (pos + 1) + '章] 抓取失败（无权限/需登录/页面变化）→ 记入 gaps 继续');
    }
    nextForceNav = spaUsed && !cd;
    if (!spaUsed) await sleep(400 + Math.floor(Math.random() * 600)); else await sleep(350);
    idx.lastActiveAt = Date.now();   // 心跳：每章落盘一次，供进度/存活判断
    saveIndex(idx);
  }
  saveIndex(idx);
  const okN = idx.chapters.filter((c) => c.ok).length;
  console.log('\n完成：共 ' + okN + ' 章文本 → ' + outDir + '；失败 ' + ((idx.gaps || []).length) + ' 条在 _index.json.gaps；重跑同命令即续爬补漏。');
  console.log('下一步（novel-to-video 阶段 1）：书目卡登记来源与哨兵 → 逐章做速读卡 → 更新 project.json 的 sentinelChapter=' + okN);
} finally {
  b.child.kill();
  if (!profileArg) {
    try { fs.rmSync(path.join(outDir, '.crawl-prof-' + process.pid), { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}
} finally {
  releaseLock();
}

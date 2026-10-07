#!/usr/bin/env node
// 一次性验证脚本：打开番茄阅读页，检查某章真实正文长度与付费标志（独立 profile/端口，不干扰后台爬虫）
// 用法: node _verify-chapter.mjs <章id> [章id...]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ids = process.argv.slice(2);
if (!ids.length) { console.log('用法: node _verify-chapter.mjs <章id>'); process.exit(1); }
const port = 9301;
const prof = path.join(process.cwd(), '_verify-prof');
fs.mkdirSync(prof, { recursive: true });
const child = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--user-data-dir=' + prof, '--remote-debugging-port=' + port, '--window-size=1280,1600', 'about:blank'], { stdio: 'ignore' });

let ws = null;
for (let i = 0; i < 60; i++) {
  try { const r = await fetch('http://127.0.0.1:' + port + '/json'); const list = await r.json(); const p = list.find((t) => t.type === 'page'); if (p) { ws = new WebSocket(p.webSocketDebuggerUrl); break; } } catch (e) { }
  await sleep(250);
}
if (!ws) { child.kill(); console.log('CDP 启动失败'); process.exit(2); }
await new Promise((r) => { ws.onopen = r; });
let msgId = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params) => new Promise((res) => { const id = ++msgId; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); });
const evl = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, timeout: 60000 });
  if (r.result && r.result.exceptionDetails) throw new Error('JS err: ' + String((r.result.exceptionDetails.exception || {}).description || '').slice(0, 200));
  return r.result && r.result.result ? r.result.result.value : undefined;
};

try {
  await send('Network.enable');
  await send('Page.enable');
  const fullReqs = [];
  const onFull = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Network.requestWillBeSent' && m.params.request.url.includes('/api/reader/full')) fullReqs.push(m.params.requestId);
  };
  ws.addEventListener('message', onFull);
  for (const itemId of ids) {
    fullReqs.length = 0;
    await send('Page.navigate', { url: 'https://fanqienovel.com/reader/' + itemId });
    await sleep(9000);
    let api = null;
    for (const rid of fullReqs) {
      try { const rr = await send('Network.getResponseBody', { requestId: rid }); const j = JSON.parse(rr.result.body); const cd = j && j.data && j.data.chapterData; if (cd) api = cd; } catch (e) { }
    }
    const dom = await evl(`(()=>{const c=document.querySelector('.muye-reader-content,[class*="read-content"],article');if(!c)return {len:0,tail:'',flags:''};const t=(c.innerText||'').trim();return {len:t.length,tail:t.slice(-90),flags:(c.parentElement?c.parentElement.innerText.slice(0,200):'')}})()`).catch(() => null);
    const info = api ? { title: api.title, apiContentLen: (api.content || '').length, chapterWordNumber: api.chapterWordNumber, needPay: api.needPay, isChapterLock: api.isChapterLock, isPaidPublication: api.isPaidPublication, isPaidStory: api.isPaidStory, itemId: api.itemId } : null;
    console.log('\n===== 章 ' + itemId + ' =====');
    console.log('API:', JSON.stringify(info));
    console.log('DOM: len=' + (dom ? dom.len : '?') + ' tail=[' + (dom ? dom.tail : '?') + ']');
    console.log('DOM 头200字: [' + (dom ? dom.flags : '?') + ']');
  }
} finally {
  try { ws.close(); } catch (e) { }
  child.kill();
  try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) { }
}

#!/usr/bin/env node
// 通过工坊桥（8899）出视频（默认本地 MiniMax H3，原生音画同步）：
//   node _stv-vid.mjs <job.json> [超时秒数，默认 1200]
// JSON 字段：model(h3|minimax...), firstImage, lastImage?, positive(含对白块), width, height, length(帧) 或 autoLen/dialogue, fps, seed?, steps?, cfg?, prefix?
//
// ⚠️ 为什么不用 fetch：undici 的 **headersTimeout 默认 300s**，而 H3 一条 4s 视频要 **266s+**
//    → 客户端先超时放弃（但服务端其实还在跑，产物照样会落盘）。这里改用 node:http 直连，
//    超时放到 20 分钟，并在客户端失败时提示"服务端可能仍在生成、去输出目录看产物"。
import fs from 'node:fs';
import http from 'node:http';

const arg = process.argv[2];
if (!arg) { console.log('用法: node _stv-vid.mjs <job.json> [超时秒数]'); process.exit(1); }
const TIMEOUT_MS = (Number(process.argv[3]) || 1200) * 1000;
const body = JSON.parse(fs.readFileSync(arg, 'utf-8'));
const PREFIX = body.prefix || '(未指定)';

function postJson(url, payload, timeoutMs) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const data = JSON.stringify(payload);
    const req = http.request({
      hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
    }, (res) => {
      let s = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { s += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(s)); }
        catch { reject(new Error(`非 JSON 响应（HTTP ${res.statusCode}）: ${s.slice(0, 300)}`)); }
      });
    });
    req.setTimeout(timeoutMs, () => { req.destroy(new Error(`客户端等待超过 ${timeoutMs / 1000}s 已放弃`)); });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

const t0 = Date.now();
try {
  const j = await postJson('http://127.0.0.1:8899/api/comfy/video', body, TIMEOUT_MS);
  console.log(JSON.stringify({ ok: j.ok, error: j.error, seed: j.seed, model: j.model, audio: j.audio, length: j.length, files: j.files, first: j.first, sec: Math.round((Date.now() - t0) / 1000) }, null, 1));
} catch (e) {
  console.error(`[失败] ${e.message}`);
  console.error(`[提示] 服务端可能仍在生成（H3 单条 4s 约 266s+）。产物会落在 D:\\dsh\\output\\comfy\\${PREFIX}_*.mp4，`);
  console.error(`       用「Get-ChildItem D:\\dsh\\output\\comfy -Filter '${PREFIX}*.mp4'」查；或看 http://127.0.0.1:8188/queue。`);
  process.exit(2);
}

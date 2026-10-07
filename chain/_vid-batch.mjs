#!/usr/bin/env node
// 视频批量串行出片（H3 原生音画同步）：node _vid-batch.mjs <batch.json>
// 为什么串行：H3 是 33B/16GB 卡上的一次只能跑一条，并发会 OOM；串行还能让每条的产物立刻可查。
// 为什么不用 fetch：undici headersTimeout 默认 300s < H3 单条耗时（1216×672 约 9 分钟/4s）→ 用 node:http 直连、超时 30 分钟。
// 进度写 _vid-batch.log（不刷屏）；每完成一条打印一行；失败不中断，继续下一条。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
// 🧠📘 动作触发（**必须留在顶部**）：出视频这件事的硬规则在哪、该跑哪些门禁 —— 开工即显示，不靠"记得去读"
// ⚠️ 2026-09-13 gen19 实测踩到过一次：提示块若放在 `if (!batchPath) … process.exit(1)` **后面**，
//    Node 的 ESM 语句按源码顺序求值 ⇒ 参数校验提前退出时提示**一次都不打印**。**永远放最前面。**
import { hint } from './_exp-gate-hint.mjs';
import { skillHint } from './_skill-gate-hint.mjs';
hint('h3-video');
skillHint('stv/video');

const batchPath = process.argv[2];
if (!batchPath) { console.log('用法: node _vid-batch.mjs <batch.json>'); process.exit(1); }
const batch = JSON.parse(fs.readFileSync(batchPath, 'utf8'));
const C = batch._common || {};
const LOG = path.join(process.cwd(), '_vid-batch.log');
const TIMEOUT_MS = (Number(process.env.VID_TIMEOUT_S) || 1800) * 1000;

// —— 断点续跑（2026-09-11 第 4 代加）——
// 为什么：一批 7 镜要跑近 3 小时，中途任何中断（DSH 重启 / 工具超时 / 机器重启）都会让"已完成的镜"白跑一遍。
// 判据 = 工坊产物目录里已有 <prefix>_*.mp4；要强制重跑设 VID_FORCE=1，
// **或在批次 JSON 顶层写 `"force": true`**（🔴 2026-09-13 gen22 补：单镜重渲批次靠它——
//   否则"改了 length 想重渲"会被判成"已完成"而静默 SKIP，等半天等到的其实是没提交）。
const OUT_DIR = path.join(process.env.STV_OUTPUT_ROOT || 'D:\\dsh\\output', 'comfy');
const FORCE = !!process.env.VID_FORCE || batch.force === true;
function alreadyDone(prefix) {
  try { return fs.readdirSync(OUT_DIR).some((f) => f.startsWith(prefix + '_') && f.toLowerCase().endsWith('.mp4')); }
  catch { return false; }
}
function saveResults(rs) {
  try { fs.writeFileSync(path.join(process.cwd(), '_vid-batch-result.json'), JSON.stringify(rs, null, 1), 'utf8'); } catch { /* ignore */ }
}

function log(msg) {
  const line = `[${new Date().toLocaleString('sv-SE')}] ${msg}`;
  try { fs.appendFileSync(LOG, line + '\r\n'); } catch { /* ignore */ }
  console.log(line);
}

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
      res.on('end', () => { try { resolve(JSON.parse(s)); } catch { reject(new Error(`非 JSON 响应(HTTP ${res.statusCode}): ${s.slice(0, 200)}`)); } });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`客户端等待超过 ${timeoutMs / 1000}s`)));
    req.on('error', reject);
    req.write(data); req.end();
  });
}

const results = [];
log(`=== 批量出片开始：${batch.jobs.length} 条（串行） ===`);

// —— 开工前预检（2026-09-11 加：把经验仓库的硬规则做成机器检查，不靠记性）——
// 依据 _STV-CHECKLIST.md：L122 必须带尾帧 / L154 必须写"无背景音乐" / L36 固定 seed / 对白块格式
// 🔴 2026-09-12 gen9 修正：**硬规则级的缺失必须"阻断"，不能只提示**
//   实测事故：尾帧因 PowerShell 的 BOM 没生成 → 预检只记了一条提示 → H3 照样跑了一条**无尾帧**的片子
//   （违反硬规则 1，且产物看起来"成功"，只有肉眼看画面才发现）。提示项只适合"风格建议"级问题；
//   凡是会导致产物必须返工的（缺首帧/缺尾帧/缺对白块），一律**不提交**。
let preflightBad = 0;
const HARD_BLOCK = new Set(['firstImage 缺失', 'lastImage 文件不存在', '⚠️ 无尾帧（仓库 L122：H3 应带 last_frame）',
  // 🔴 2026-09-13 gen21 新增（第 3 条硬阻断）
  '对白块缺「说话人（音色串）：「台词」」（清单 一·4）']);
for (const job of batch.jobs) {
  const body = { ...C, ...job };
  const issues = [];
  if (!body.firstImage || !fs.existsSync(body.firstImage)) issues.push('firstImage 缺失');
  if (!body.lastImage) issues.push('⚠️ 无尾帧（仓库 L122：H3 应带 last_frame）');
  else if (!fs.existsSync(body.lastImage)) issues.push('lastImage 文件不存在');
  if (!/无背景音乐/.test(body.positive || '')) issues.push('⚠️ 未写「无背景音乐」（L154）');
  if (!body.dialogue && !/无对白/.test(body.positive || '')) issues.push('⚠️ 无对白镜未显式声明「无对白」');
  if (!/对白（|无对白/.test(body.positive || '')) issues.push('⚠️ 缺对白块（L296）');
  // 🔴 2026-09-13 gen21：**对白块必须写全「说话人（音色串）：「台词」」**（`_STV-CHECKLIST` 一·4），并且
  //   必须与 job.dialogue **逐字一致**。为什么升级成硬阻断：gen20 的拆镜批次漏了说话人与音色串，
  //   **照样渲了 182 帧**（`OK … 1265s`）——产物看着完全正常，但
  //   ① H3 拿不到任何音色指引（服务端 `h3Workflow()` 只把 `positive` 喂模型，`dialogue` 只用于 autoLen）；
  //   ② 台词没有 「」 边界，与紧随其后的「镜头语言：」连成一片（规则 5 记过 H3 会把提示词原样念出来）；
  //   ③ 归属门禁 R6 取不到说话人 ⇒ **静默空转**（那条判据正是为"同一句台词两个说话人"建的）。
  //   判据是 0 GPU 的字段断言 —— 这类"看起来成功其实全错"必须在**提交前**拦，不能等看产物。
  if (body.dialogue) {
    const dm = String(body.positive || '').match(/对白（中文）：[^（(「：]{1,10}（[^）)]{4,}）：「([^」]+)」/);
    if (!dm) issues.push('对白块缺「说话人（音色串）：「台词」」（清单 一·4）');
    else if (dm[1] !== body.dialogue) issues.push('⚠️ 「」里的台词与 dialogue 字段不一致（台词被改过）');
  }
  if (body.seed === undefined && C.seed === undefined) issues.push('⚠️ 无 seed（L36 同角色固定 seed）');
  if (issues.length) {
    preflightBad++;
    const blocked = issues.some((i) => HARD_BLOCK.has(i));
    log(`预检 ${job.prefix}: ${issues.join(' | ')}${blocked ? '  🔴 阻断（缺首/尾帧＝必然返工，不提交）' : ''}`);
    if (blocked) job.__blocked = true;
  }
}
log(preflightBad ? `预检：${preflightBad} 条有提示项（硬规则级已阻断，其余不阻断）` : '预检：全部通过 ✅');

for (const job of batch.jobs) {
  const body = { ...C, ...job };
  delete body._len;
  delete body.__blocked;
  if (job.__blocked) {
    log(`BLOCK ${job.prefix}  预检未过（缺首帧/尾帧）—— 已跳过提交，请先补文件再重跑`);
    results.push({ prefix: job.prefix, ok: false, blocked: true, error: 'preflight blocked: 缺首帧/尾帧' });
    saveResults(results);
    continue;
  }
  if (!FORCE && alreadyDone(job.prefix)) {
    log(`SKIP ${job.prefix}  产物已存在（断点续跑，不重跑；要重跑设 VID_FORCE=1）`);
    results.push({ prefix: job.prefix, ok: true, skipped: true });
    saveResults(results);
    continue;
  }
  const t0 = Date.now();
  // 🆕 2026-09-14 gen28：**被中断自动重试**。
  //   为什么加：本机 ComfyUI 是**多会话共用**的。实测（gen28 19:08）我的 P012A 跑满 982s 后在
  //   `SamplerCustomAdvanced` 上收到 `execution_interrupted` —— 不是模型错、不是提示词错，
  //   是**别的会话把队里正在跑的任务打断**去抢 GPU（随后队列里就出现了别人的 job）。
  //   没有重试 ⇒ 一整批 20 分钟的活白烧，而且下一环只看到"缺产物"，会误判成别的原因。
  //   默认重试 1 次；`VID_RETRY=N` 可调（重试前等 20s，让抢 GPU 的那个任务先过去）。
  const tries = 1 + Math.max(0, Number(process.env.VID_RETRY) || 1);
  let finished = false;
  for (let attempt = 1; attempt <= tries && !finished; attempt++) {
    if (attempt > 1) {
      log(`RETRY ${job.prefix}  第 ${attempt}/${tries} 次（上次失败；等 20s 让抢 GPU 的任务先过）`);
      await new Promise((r) => setTimeout(r, 20000));
    }
    const tA = Date.now();
    try {
      const j = await postJson('http://127.0.0.1:8899/api/comfy/video', body, TIMEOUT_MS);
      const sec = Math.round((Date.now() - tA) / 1000);
      if (j.ok) {
        const f = (j.files && j.files[0]) || j.first || {};
        log(`OK   ${job.prefix}  ${sec}s  len=${j.length}帧  audio=${j.audio}  -> ${f.path || '(无路径)'}`);
        results.push({ prefix: job.prefix, ok: true, sec, length: j.length, audio: !!j.audio, path: f.path || null });
        finished = true;
      } else if (/interrupt/i.test(String(j.error)) && attempt < tries) {
        log(`⚡ ${job.prefix} 被中断（${sec}s）—— 判为**外部抢占**，将重试`);
      } else {
        log(`FAIL ${job.prefix}  ${sec}s  error=${j.error}`);
        results.push({ prefix: job.prefix, ok: false, sec, error: j.error });
        finished = true;
      }
    } catch (e) {
      if (attempt < tries) log(`⚡ ${job.prefix} 客户端异常，将重试：${e.message}`);
      else {
        log(`FAIL ${job.prefix}  客户端异常：${e.message}（服务端可能仍在跑，产物可能已落盘）`);
        results.push({ prefix: job.prefix, ok: false, error: e.message });
        finished = true;
      }
    }
  }
  void t0;
  saveResults(results);
}
const okN = results.filter((r) => r.ok).length;
const skipN = results.filter((r) => r.skipped).length;
log(`=== 批量结束：成功 ${okN}/${results.length}（其中跳过已完成 ${skipN}） ===`);
saveResults(results);

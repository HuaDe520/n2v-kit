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
//
// ═══ 🔴 2026-10-07 新增：提交前的「帧数 / 字段契约」预检（治 ComfyUI 反复挂起）═══════════
// 依据 by-scene/h3-video.md 的**规则 34** 与**规则 116** —— 真因早写在册子里，这一节把它落成机器判据。
//   规则 34：`autoLen` 回退会去数**整段提示词** ⇒ 65 秒 ⇒ 截到 20 秒 ⇒ **480 帧**（期望 96）
//            ⇒ 显存打满后空转。症状是「**GPU 100% 但功耗只有 37W**、显存接近满、连 /interrupt 都不响应」
//            —— 日志里**没有 OOM、没有 Traceback**，所以过去一直被当成"玄学挂起"。
//            同册规则 35 的实测边界：480 帧(20s) 显存爆；**266 帧(11.1s) ✅** ⇒ 单镜 **≤12s**（保守 ≤10s）。
//   规则 116：批次 `_common` 缺关键字段 ＋ 每 job 缺 `length` ⇒ 每镜只出 2.33 秒，
//            **而日志显示"跑成功了"**。⇒ `_common` 的字段集合本身就是一份**可机检的契约**，不全即阻断。
// 为什么必须是硬阻断而不是警告：这两种错的产物**看起来都是"成功"**（前者挂起烧掉整晚 GPU，后者帧数不对
//   却报 OK），等看到产物再回头，代价已经付掉了。而本节的判据全是 **0 GPU 的字段断言** ⇒ 提交前拦最便宜。
const CONTRACT_COMMON = ['model', 'width', 'height', 'fps', 'autoLen', 'seed', 'negative'];
const FRAME_FPS = 24;                             // 时长判据固定按 24fps 折算（H3 原生帧率）
const MIN_FRAMES = Math.round(2.5 * FRAME_FPS);   // 60 帧 = 2.5s（下限：再短就是"每镜只出 2.33 秒"那一类）
const MAX_FRAMES = Math.round(12 * FRAME_FPS);    // 288 帧 = 12s（上限：规则 35 实测 266 帧 ✅ / 480 帧 ❌）
const missingCommon = CONTRACT_COMMON.filter((k) => C[k] === undefined);
const extraCommon = Object.keys(C).filter((k) => !CONTRACT_COMMON.includes(k));
// 只要 length 落在整数帧的闭区间 [60, 288] 内就放行 —— 边界（正好 60 / 正好 288）**不算违规**。
let hardBlocked = 0;
// 🧪 `VID_PRECHECK_ONLY=1` ⇒ 只跑预检、**不提交任何 GPU 任务**，退出码 0=可提交 / 2=有阻断项。
//   为什么要有它：一个"必须真烧 GPU 才能测"的门禁没人会去测 ⇒ 反测就只能靠嘴说。有了它，坏样本能真喂进来。
const PRECHECK_ONLY = /^(1|true|yes)$/i.test(String(process.env.VID_PRECHECK_ONLY || ''));
if (missingCommon.length > 0) {
  log(`🔴 _common 字段契约不完整（规则 116）：缺 [${missingCommon.join(', ')}]`);
  log(`   期望字段集合（成功批次契约，7 个）：{ ${CONTRACT_COMMON.join(', ')} }`);
  log(`   本批实际：{ ${Object.keys(C).join(', ')} }${extraCommon.length > 0 ? `（多出的 [${extraCommon.join(', ')}] 是无害字段，不拦）` : ''}`);
  log(`   ⇒ 怎么改：在 ${path.basename(batchPath)} 的 "_common" 里补上 ${missingCommon.map((k) => `"${k}": …`).join(' / ')}，照成功批次 _batch-ep02-video-split.json 抄。`);
  log(`   ⇒ 后果：本批 ${batch.jobs.length} 条**全部不提交**（缺这些字段时每镜只会出 2.33 秒，而日志会显示"跑成功"）。`);
}
if (C.fps !== undefined && Number(C.fps) !== FRAME_FPS) {
  log(`⚠️ _common.fps = ${C.fps} ≠ ${FRAME_FPS}：本预检的时长判据固定按 ${FRAME_FPS}fps 折算，请自行确认 length 的口径与 fps 一致。`);
}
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
  // ② 帧数断言（规则 34 / 35）：每个 job 都必须有 length，且 2.5s ≤ length/24 ≤ 12s
  //    判据用**合并后的 body**（= 真正提交的 payload）：length 可以来自 job、也可以来自 _common，
  //    两处都没有才算"缺" —— 否则会误拦"整批同一个长度写在 _common 里"这种合法批次。
  const hardIssues = [];
  if (missingCommon.length > 0) hardIssues.push(`_common 缺 [${missingCommon.join(', ')}]（规则 116）`);
  const L = body.length;
  if (L === undefined || L === null) {
    hardIssues.push('缺 length（job 与 _common 两处都没有）');
  } else if (!Number.isInteger(L) || L <= 0) {
    hardIssues.push(`length=${JSON.stringify(L)} 不是正整数`);
  } else if (L < MIN_FRAMES) {
    hardIssues.push(`length=${L} 帧 = ${(L / FRAME_FPS).toFixed(2)}s < 下限 2.5s（${MIN_FRAMES} 帧）`);
  } else if (L > MAX_FRAMES) {
    hardIssues.push(`length=${L} 帧 = ${(L / FRAME_FPS).toFixed(2)}s > 上限 12s（${MAX_FRAMES} 帧）${L >= 400 ? ' ← 这就是规则 34 的 480 帧形态：显存打满后空转、GPU 100% 但功耗只有 37W、/interrupt 不响应' : ''}`);
  }
  if (issues.length || hardIssues.length) {
    preflightBad++;
    const blocked = hardIssues.length > 0 || issues.some((i) => HARD_BLOCK.has(i));
    log(`预检 ${job.prefix}: ${[...hardIssues, ...issues].join(' | ')}${blocked ? '  🔴 阻断（必然返工/必然挂起，不提交）' : ''}`);
    if (blocked) {
      job.__blocked = true;
      // 🆕 2026-10-07：把**阻断原因**留在 job 上，供提交循环按原因分述日志。
      //   为什么必须分述：`__blocked` 这个名字被**两种来源**共用 ——
      //     ① 本次预检判它不合格（缺首/尾帧、对白块、length、_common 契约…）；
      //     ② **批次文件里作者预先标好的跳过项**（如 `_outOfPart`：这镜不在本次 --part 范围）。
      //   旧日志对两者都写「预检未过（缺首帧/尾帧）」⇒ 对 ② 是**陈述事实错误**
      //   （2026-10-07 实测：那 18 条 `--part` 裁剪镜的首/尾帧逐条验过**全都在**），
      //   会把下一个人引去补一个根本不缺的帧。判据必须诚实：不知道原因，就别替它编一个。
      job.__hardReason = [...hardIssues, ...issues.filter((i) => HARD_BLOCK.has(i))].join(' | ');
      hardBlocked++;
      const advice = [];
      if (hardIssues.some((s) => s.startsWith('缺 length') || s.startsWith('length='))) advice.push(`把该 job 的 "length" 改成 ${MIN_FRAMES}~${MAX_FRAMES} 之间的整数帧（= 2.5s~12s @${FRAME_FPS}fps；按本镜实际时长 × ${FRAME_FPS} 算）`);
      if (missingCommon.length > 0) advice.push(`在 "_common" 里补齐 ${missingCommon.join(' / ')}`);
      if (advice.length > 0) log(`   ↳ 怎么改：${advice.join('；')}。改 ${path.basename(batchPath)} 后直接重跑本驱动，不必改代码。`);
    }
  }
}
log(preflightBad ? `预检：${preflightBad} 条有提示项（硬规则级已阻断，其余不阻断）` : '预检：全部通过 ✅');
if (PRECHECK_ONLY) {
  log(`VID_PRECHECK_ONLY=1 ⇒ 只跑了预检，**未提交任何任务**（0 GPU）。退出码 0=全部可提交 / 2=有阻断项。`);
  log(`预检结论：${batch.jobs.length} 条中阻断 ${hardBlocked} 条。`);
  process.exit(hardBlocked > 0 ? 2 : 0);
}

for (const job of batch.jobs) {
  const body = { ...C, ...job };
  delete body._len;
  delete body.__blocked;
  delete body.__hardReason;
  if (job.__blocked) {
    // 🆕 2026-10-07：按**真实原因**分述（旧版对两种来源复用同一句话，对②是事实错误 —— 见上面 __hardReason）。
    const blockWhy = job.__hardReason !== undefined
      ? `本次预检未过：${job.__hardReason} —— 已跳过提交，请先按上面的「怎么改」修好再重跑`
      : (job._outOfPart === true
        ? '不在本次 --part 范围（批次文件里已预先标 __blocked，作者有意跳过）—— **不是预检失败**，别去补首/尾帧'
        : '批次文件里已预先标 __blocked（作者有意跳过）—— **不是预检失败**');
    log(`BLOCK ${job.prefix}  ${blockWhy}`);
    results.push({ prefix: job.prefix, ok: false, blocked: true, error: `blocked: ${job.__hardReason !== undefined ? job.__hardReason : 'batch-file __blocked'}` });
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
const blockedN = results.filter((r) => r.blocked).length;
log(`=== 批量结束：成功 ${okN}/${results.length}（其中跳过已完成 ${skipN}，预检阻断 ${blockedN}） ===`);
saveResults(results);
// 🆕 2026-10-07：预检阻断时**非零退出**（2），让调用方（人与机器）都能一眼看出"这批没提交完"——
//   以前恒为 0，于是「全部被预检拦下」和「全部成功」在退出码上长得一模一样（正是规则 116 的教训：
//   "日志显示跑成功了"）。
if (blockedN > 0) {
  log(`退出码 2：有 ${blockedN} 条被预检阻断（**未提交**）。按上面的「怎么改」补 length / _common 后重跑。`);
  process.exit(2);
}

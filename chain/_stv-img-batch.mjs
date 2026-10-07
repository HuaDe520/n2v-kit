#!/usr/bin/env node
// 批量出图：node _stv-img-batch.mjs <batch.json>
// batch.json: { jobs: [ {name, positive, negative?, width, height, ckpt, steps, cfg, seed,
//   可选多图垫图（2026-09-10 新增）: refImages[], sceneImage, refMode(native|scene-latent|inpaint),
//                               maskBox{x,y,w,h,feather}, denoise, refImage } ] }
//
// ⚠️ 2026-09-11 gen7 修（硬规则 9 的落实）：
//   旧版用 `fetch` 打工坊 —— undici 的 headersTimeout 是 **300 秒**，而 Anima 出图只要排在某条 H3 视频
//   后面，单张实测要 **800~2000+ 秒** → **必然误报 `ok=false 超时`**，但任务其实还在 ComfyUI 队列里、
//   产物照样会出来。本项目已被这个坑咬过两次：
//     · gen5 `_batch-licheng` / `_batch-pov-plate`
//     · gen7 `_batch-904-window-drone`：drone-a 报超时（其实出来了）、drone-c 报超时（**这次真的没有产物**，
//       连 /history 里都没有记录）→ 总管看到 c 永远不齐，每 30 分钟报一次闹钟、队列一空就重启该批。
//   修法：改 `node:http` 直连（同 `_stv-vid.mjs` / `_vid-batch.mjs`），超时上限用 `IMG_TIMEOUT_S` 覆盖，
//   默认 7200s（2 小时）。这样"排很久"就只是慢，不会再被误判成失败。
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
// 🧠📘 动作触发（**必须留在顶部**）：出图这件事的硬规则在哪、该跑哪些门禁 —— 开工即显示，不靠"记得去读"
// ⚠️ 2026-09-13 gen19 实测踩到过一次：我原先把这两段放在 `if (!arg) … process.exit(1)` **后面**，
//    Node 的 ESM 语句是**按源码顺序求值**的（import 也要走到那一行才求值）⇒ 参数校验一旦提前退出，
//    提示就**一次都不会打印**（`_t-skill-wire-smoke.mjs` 当场抓出来）。⇒ **提示块永远放脚本最前面。**
// 经验侧讲"踩过的坑"，技能侧讲"这一步该怎么做"，**两册互补，不要删任何一边**（第 109 条）。
import { hint } from './_exp-gate-hint.mjs';
import { skillHint } from './_skill-gate-hint.mjs';
hint('anima-image');
skillHint('stv/frames');

const arg = process.argv[2];
if (!arg) { console.log('用法: node _stv-img-batch.mjs <batch.json>'); process.exit(1); }
const batch = JSON.parse(fs.readFileSync(arg, 'utf-8'));
const outDir = 'D:\\dsh\\output\\comfy';
const TIMEOUT_MS = (Number(process.env.IMG_TIMEOUT_S) || 7200) * 1000;
const results = [];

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
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`客户端等待超过 ${Math.round(timeoutMs / 1000)}s`)));
    req.on('error', reject);
    req.write(data); req.end();
  });
}

// ── 预检（2026-09-12 gen14 新增；口径照 `_vid-batch.mjs` 的两级制）────────────
// 🔴 为什么必须补：本脚本原先**没有任何预检**。gen14 实测踩到后果——
//    某条 job 的 3 张 `refImages` 里有 1 张（被我归档走了）已不存在，
//    **脚本照跑不误**，只是服务端静默少用了一张参考图 ⇒ 产物看起来"成功"，
//    而实际用的是**降级后的参考集**（锁脸强度变弱、且与别的格不同源）。
// 依据 `_STV-CHECKLIST.md` 与硬规则 59：**会造成产物必须返工的缺失＝阻断**，
//    只影响风格/可选项的才提示。
let preflightBad = 0;
const HARD_BLOCK = new Set([
  'refImages 引用文件不存在（锁脸会静默降级）',
  'refImage 引用文件不存在',
  'sceneImage 引用文件不存在',
]);
for (const job of batch.jobs) {
  const merged = { ...(batch._common || {}), ...job };
  const issues = [];
  const chk = (p, label) => { if (p && !fs.existsSync(p)) issues.push(label); };
  for (const r of (merged.refImages || [])) chk(r, 'refImages 引用文件不存在（锁脸会静默降级）');
  chk(merged.refImage, 'refImage 引用文件不存在');
  chk(merged.sceneImage, 'sceneImage 引用文件不存在');
  if (!merged.positive) issues.push('⚠️ 缺 positive');
  if (merged.refImages && merged.refImage) issues.push('⚠️ 同时给了 refImages 与 refImage（会走多图分支，refImage 被忽略）');
  if (issues.length) {
    preflightBad++;
    const blocked = issues.some((i) => HARD_BLOCK.has(i));
    console.log(`预检 ${job.name}: ${issues.join(' | ')}${blocked ? '  🔴 阻断（缺关键输入＝产物必然降级/返工，不提交）' : ''}`);
    if (blocked) job.__blocked = true;
  }
}
console.log(preflightBad ? `预检：${preflightBad} 条有提示项（硬规则级已阻断，其余不阻断）` : '预检：全部通过 ✅');

for (const job of batch.jobs) {
  if (job.__blocked) { console.log(`[${job.name}] SKIP（预检阻断）`); results.push({ name: job.name, ok: false, error: '预检阻断', sec: 0 }); continue; }
  const t0 = Date.now();
  // ⚠️ 多图垫图字段必须透传：prefix 由 name 指定，其余 job 字段原样上送（含 refImages/sceneImage/refMode/maskBox/denoise）
  // batch._common 里的公共字段（如 refImages/sceneImage/refMode/negative）会先展开，job 内同名字段覆盖之
  const merged = { ...(batch._common || {}), ...job };
  const body = { ...merged, ckpt: merged.ckpt || 'anima', steps: merged.steps || 45, cfg: merged.cfg || 5.0, prefix: job.name };
  delete body.name;
  try {
    const j = await postJson('http://127.0.0.1:8899/api/comfy/img', body, TIMEOUT_MS);
    const sec = Math.round((Date.now() - t0) / 1000);
    results.push({ name: job.name, ok: j.ok, file: j.first ? j.first.path : null, error: j.error, sec });
    console.log(`[${job.name}] ok=${j.ok} ${sec}s ${j.first ? j.first.path : (j.error || '')}`);
  } catch (e) {
    // 客户端异常≠任务失败：服务端可能仍在跑、产物可能已落盘（见文件头注释）。明确写出来，避免下一个人误判。
    const sec = Math.round((Date.now() - t0) / 1000);
    results.push({ name: job.name, ok: false, error: e.message, sec });
    console.log(`[${job.name}] FAIL ${sec}s ${e.message} —— ⚠️ 服务端可能仍在跑，先查产物目录再决定要不要重提交`);
  }
}
fs.writeFileSync(path.join(path.dirname(arg), path.basename(arg, '.json') + '-result.json'), JSON.stringify(results, null, 1), 'utf-8');
console.log('DONE ' + results.filter(r => r.ok).length + '/' + results.length);

// ── T49：出图后**自动跑视觉自检门**（2026-09-13 gen17 焊进来；用户已回「开工」）────────
// 🔴 为什么要焊进驱动：`_qa-cell-gate.py` 早已存在，但**没接进任何驱动** —— 等于"写在注释里的规则"。
//    用户原话：「有些明显不一样，明显很丑的你不应该直接看出来吗」⇒ 交付前必须机器先看一遍。
// 判据来源：经验仓库 §3「同一个坑第二次出现 ⇒ 能机检就补门禁」，以及元规则 2「不靠记性，靠动作触发」。
// ⚠️ 门禁**不修改** result JSON 里的 ok（出图确实成功了），只**新增** `<batch>-gate.json` 并让退出码非零，
//    这样"产物出来了"与"产物能不能用"两件事分开记，下游（归位/落账脚本）可以据此拒绝落账。
// ⚠️ 退出码口径：**Python 门禁恒返回非零**（它刻意用"非零=有项需要人看"表达"我没发通过"），
//    所以**不能拿它的退出码当"有打回"的判据**（那会把 0 个 ❌ 也报成红）。
//    真正的判据是它落盘的 JSON 里 **verdict 以 ❌ 开头的行数**。
let gateBad = 0, gateRows = 0, gateSkip = 0;
try {
  const { execFileSync } = await import('node:child_process');
  const gateJson = path.join(path.dirname(arg), path.basename(arg, '.json') + '-gate.json');
  const out = execFileSync(process.execPath, [path.join(import.meta.dirname, '_qa-batch-check.mjs'), arg, '--json', gateJson], {
    encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024,
  });
  console.log(out);
  if (fs.existsSync(gateJson)) {
    const g = JSON.parse(fs.readFileSync(gateJson, 'utf-8'));
    gateRows = (g.rows || []).length;
    gateSkip = (g.skipped || []).length;
    gateBad = (g.rows || []).filter((r) => String(r.verdict).startsWith('❌')).length;
  }
} catch (e) {
  console.log((e.stdout || '') + (e.stderr || ''));
  try {
    const gateJson = path.join(path.dirname(arg), path.basename(arg, '.json') + '-gate.json');
    if (fs.existsSync(gateJson)) {
      const g = JSON.parse(fs.readFileSync(gateJson, 'utf-8'));
      gateRows = (g.rows || []).length;
      gateBad = (g.rows || []).filter((r) => String(r.verdict).startsWith('❌')).length;
    } else {
      console.log('⚠️ 视觉自检门没有产出明细文件（工具本身可能坏了）—— **不许当通过**，请人工确认。');
      gateBad = -1;
    }
  } catch { gateBad = -1; }
}
if (gateBad > 0) {
  console.log(`🔴 视觉自检门：${gateRows} 张里 **${gateBad} 张打回**（明细见 <batch>-gate.json）`);
  console.log('   这些产物「出来了但不该落账」：要么重出该格，要么在归位脚本里显式排除它（**不许静默落账**=假绿灯）。');
  process.exitCode = 1;
} else if (gateBad < 0) {
  console.log('🔴 视觉自检门**未能运行**（工具异常）—— 按"红"处理，不要当通过。');
  process.exitCode = 1;
} else if (gateRows) {
  console.log(`🟡 视觉自检门：${gateRows} 张无打回项，但**本门从不发"通过"** —— 👁/⚠️ 项仍需并排看图确认（规则 84）。`);
} else {
  console.log('ℹ️ 视觉自检门：本批没有可自检的图（缺产物或缺基准图）—— 请人工确认产物。');
}

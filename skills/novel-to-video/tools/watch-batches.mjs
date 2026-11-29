#!/usr/bin/env node
// watch-batches.mjs —— n2v 工作台级「批次总管」：无人值守地保证「服务在、该跑的都在跑、跑完的都收好」。
//
// 定位（2026-09-11 第 4 代立）：这不是某个项目的脚本，而是**工作台的守护进程**。
//   项目侧只声明"我有哪几个批次"（<项目>/_batches.json），总管负责监督与自愈。
//
// 为什么必须存在：批次用 detached 方式起（为了扛 DSH 重启），代价是**没有完成通知**；
//   而失败模式是**静默**的 —— 驱动一超时/被杀，ComfyUI 把队列跑空后就静静待着，不报错、不提醒。
//
// 2026-10-19 拆分：本进程默认只续跑（kit.mjs 用 --no-heal 启动），不拉 ComfyUI/工坊；
//   服务自愈由 watch-services.mjs（kit.mjs 的 comfywatch）单独负责。
// 每 CHECK_S 秒一轮，做四件事：
//   ② 扫所有项目（D:\dsh\n2v-projects\*\），读 _batches.json（paused=true 跳过）
//   ③ 判"驱动是不是死了"：**进程表里没有该批次驱动** + 队列空 + 有镜无产物 + 连续 IDLE_MIN 分钟
//      （进程检查 fail-open；驱动在等 /history 或做 8899 预提交时不会被误重启）
//   ④ 死了才重启，且受预算/冷却限制（3 次/6h，5/15/45 分钟退避）；超预算通知人工
//   ⑤ 每轮收产物：ComfyUI/output → STV_OUTPUT_ROOT/comfy + 项目产物目录
// 全部项目的批次都齐 → 写状态后退出；完成通知失败时保留 pending 下轮重试，不静默退出。
//
// 用法: node watch-batches.mjs [--no-heal]（CHECK_S/IDLE_MIN/MAX_H/RESUME=0/MAX_RESTARTS 可覆盖）
//       WATCH_ROOT 可覆盖项目根，默认 D:\dsh\n2v-projects

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';

const ROOT = process.env.WATCH_ROOT || 'D:\\dsh\\n2v-projects';
const CHECK_S = Number(process.env.CHECK_S) || 60;
const IDLE_MIN = Number(process.env.IDLE_MIN) || 3;
const MAX_MS = (Number(process.env.MAX_H) || 12) * 3600 * 1000;
const COMFY_OUT = 'D:\\dsh\\ComfyUI\\output';
const STV_OUT = process.env.STV_OUTPUT_ROOT ? path.join(process.env.STV_OUTPUT_ROOT, 'comfy') : 'D:\\dsh\\output\\comfy';
const LOG = process.env.WATCH_LOG || path.join(ROOT, '_watch-batches.log');
const STATUS = process.env.WATCH_STATUS || path.join(ROOT, '_watch-batches-status.json');
const LOCK = path.join(ROOT, '_watch-batches.lock');
const NODE = process.execPath; // ⚠️ 用绝对路径：计划任务/服务上下文里裸 'node' 不一定在 PATH 上
// 2026-10-19：续跑与 ComfyUI 自愈拆开。默认 --no-heal 由 kit.mjs 的 watchdog 行传入；
// 单独运行本脚本时不带 --no-heal 仍保留旧行为（兼容旧快捷方式）。
const HEAL = process.env.WATCH_HEAL !== '0' && !process.argv.includes('--no-heal');
const RESUME = process.env.RESUME !== '0';                 // 0 = 只观察，不重启驱动
const RESTART_FILE = path.join(ROOT, '_watch-batches-restarts.json');
const RESTART_WINDOW_MS = 6 * 3600 * 1000;
const MAX_RESTARTS = Number(process.env.MAX_RESTARTS) || 3;
const BACKOFF_MIN = [5, 15, 45];

// —— 单实例锁 ——（让计划任务/快捷方式可以"无脑重复触发"，重复实例自己退出）
try {
  const old = Number(String(fs.readFileSync(LOCK, 'utf8')).trim());
  if (old && old !== process.pid) {
    try {
      process.kill(old, 0);
      console.log(`[watch] 已有实例在跑（PID ${old}）→ 本实例退出`);
      process.exit(0);
    } catch (e) {
      // ⚠️ Windows 上"进程存在但无权访问"会抛 EPERM —— 那也算活着。
      // 早期版本没区分 EPERM，把活着的实例当成死的接管了 → 起了两个总管（会重复提交批次）。
      if (e && e.code === 'EPERM') { console.log(`[watch] 已有实例在跑（PID ${old}，EPERM）→ 本实例退出`); process.exit(0); }
      /* ESRCH = 确实死了 → 接管 */
    }
  }
} catch { /* 首次运行，无锁 */ }
fs.writeFileSync(LOCK, String(process.pid), 'utf8');
const dropLock = () => { try { if (String(fs.readFileSync(LOCK, 'utf8')).trim() === String(process.pid)) fs.unlinkSync(LOCK); } catch { /* ignore */ } };
process.on('exit', dropLock);
process.on('SIGINT', () => { dropLock(); process.exit(0); });

function log(m) {
  const line = `[${new Date().toLocaleString('sv-SE')}] ${m}`;
  try { fs.appendFileSync(LOG, line + '\r\n'); } catch { /* ignore */ }
  console.log(line);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const listDir = (d) => { try { return fs.readdirSync(d); } catch { return []; } };

function httpJson(url, timeoutMs = 10000) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: 'GET' }, (res) => {
      let s = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { s += c; });
      res.on('end', () => { try { resolve(JSON.parse(s)); } catch { resolve(null); } });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
    req.on('error', () => resolve(null));
    req.end();
  });
}
const portAlive = (p) => httpJson(`http://127.0.0.1:${p}/`, 4000).then(() => true).catch(() => false);

const WORKBENCH = process.env.N2V_WORKBENCH_URL || 'http://127.0.0.1:8898';
function httpPostJson(url, obj, timeoutMs = 25000) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const data = JSON.stringify(obj);
    const req = http.request({
      hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
    }, (res) => {
      let s = ''; res.setEncoding('utf8');
      res.on('data', (c) => { s += c; });
      res.on('end', () => { try { resolve(JSON.parse(s)); } catch { resolve({ ok: false, raw: s.slice(0, 200) }); } });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve({ ok: false, error: e.message }));
    req.write(data); req.end();
  });
}

/* 完成通知 —— 这是"闭环"的关键一环（2026-09-11 用户点出的设计漏洞）：
   守夜人(_wait-batch.mjs)是 **DSH 后台任务**，而那种任务只能由 agent 会话创建 →
   重启后没有任何东西会去重建它 → 批次跑完时**没人通知 agent**。
   本进程不同：它由 WMI 创建（逃出 DSH job）、由快捷方式自动拉起、扛得住重启 →
   所以"叫醒 agent"这件事必须由它来做：产物全齐 → POST 工作台 /api/send → 注入会话 → agent 拿到回合。
   幂等：每个项目只在"从有剩余变为全齐"时通知一次（标记文件 _batch-complete.notified）。 */
async function notifyAgent(p, per) {
  const done = Object.keys(per.remaining || {}).join(' / ');
  const inst = [
    `【批次看门狗 · 自动通知】《${p.name}》的批次产物已全部完成。`,
    `完成任务：${done}`,
    `状态文件：${STATUS}`,
    ``,
    `请按 00-HANDOFF.md 收尾：`,
    `① node _qa-clips.mjs 跑机械门禁（音轨/时长/静音段=无BGM/冻帧/首帧比对）`,
    `② _whisper-check.py 抽检对白完整性、有无泄漏标记词`,
    `③ 把首尾帧拼一张联络表，自己看一遍（重点查"一镜两个人"）`,
    `④ 提交确认面板给用户`,
    `⑤ 启动 D:\\dsh\\video-tools\\compress-recordings.ps1 压缩录像省磁盘`,
    `⑥ 更新 00-HANDOFF.md。`,
  ].join('\n');
  const r = await httpPostJson(`${WORKBENCH}/api/send`, { instruction: inst, projectName: p.name });
  log(r && r.ok ? `📣 已注入会话唤醒 agent（gen=${r.gen || '?'}）` : `⚠️ 唤醒失败：${JSON.stringify(r).slice(0, 160)}（批次产物已齐，需人工喊一声）`);
  return !!(r && r.ok);
}

/* ⏰ 闹钟：长时间没有新产物 = 疑似卡住，主动叫醒 agent。
   为什么需要（实测 P017，2026-09-11）：4 秒的镜头跑了 52 分钟没出，
   而 GPU 显示 100% 占用却只有 37W 功耗、显存 15.9/16.3GB —— 是"显存打满后空转"，
   不是"慢"。这种状态不会报错、不会退出，只会永远挂着 → 没有闹钟就只能靠人发现。
   判据只看"多久没有新产物"，不猜具体原因（原因让 agent 去查）。 */
async function notifyStall(p, rem, mins) {
  const pending = Object.entries(rem).map(([k, v]) => `${k}: ${v.join(', ')}`).join('\n');
  const inst = [
    `【批次看门狗 · ⏰闹钟】《${p.name}》已经 **${mins} 分钟没有新产物**，但还有任务没完成。`,
    `未完成：\n${pending}`,
    `看门狗状态：${STATUS}`,
    ``,
    `请立刻排查（不要干等）：`,
    `① nvidia-smi 看"占用 100% 但功耗很低 + 显存接近满" → 这是显存打满后空转，不是慢`,
    `② 若是：POST /interrupt 打断卡住的任务 → 重启 ComfyUI 释放显存 → 让看门狗自动补跑`,
    `③ 查 ComfyUI 日志与 /history 有没有 OOM 或异常`,
    `④ 处理完把结论写进 00-HANDOFF.md。`,
  ].join('\n');
  const r = await httpPostJson(`${WORKBENCH}/api/send`, { instruction: inst, projectName: p.name });
  log(r && r.ok ? `⏰ 闹钟已响：已注入会话唤醒 agent（${mins} 分钟无新产物）` : `⚠️ 闹钟注入失败：${JSON.stringify(r).slice(0, 140)}`);
  return !!(r && r.ok);
}

// —— 服务自愈 ——
const COMFY_START_LOCK = path.join(ROOT, '_comfy-start.lock');
function canStartComfy() {
  try {
    const last = Number(String(fs.readFileSync(COMFY_START_LOCK, 'utf8')).trim()) || 0;
    if (Date.now() - last < 180000) return false;
  } catch { /* no lock */ }
  try { fs.writeFileSync(COMFY_START_LOCK, String(Date.now()), 'utf8'); } catch { /* ignore */ }
  return true;
}
function ensureComfy() {
  if (!canStartComfy()) { log('⏳ ComfyUI 启动冷却中（3 分钟内已触发过）'); return false; }
  log('🔧 ComfyUI 不可达 → 按既定动作拉起（comfy-restart-accel.ps1）');
  try { spawn('powershell', ['-NoProfile', '-File', 'D:\\dsh\\comfy-restart-accel.ps1'], { detached: true, stdio: 'ignore' }).unref(); return true; }
  catch (e) { log('   ❌ ' + e.message); return false; }
}
function ensureStv() {
  log('🔧 工坊 8899 不可达 → 拉起 stv-server.mjs（带 STV_OUTPUT_ROOT）');
  try {
    spawn(NODE, ['D:\\dsh\\script-to-video-ui\\stv-server.mjs'], {
      detached: true, stdio: 'ignore',
      env: { ...process.env, STV_OUTPUT_ROOT: process.env.STV_OUTPUT_ROOT || 'D:\\dsh\\output' },
    }).unref();
    return true;
  } catch (e) { log('   ❌ ' + e.message); return false; }
}

// —— 项目侧声明 ——
function loadProjects() {
  const out = [];
  for (const name of listDir(ROOT)) {
    const dir = path.join(ROOT, name);
    const cfgPath = path.join(dir, '_batches.json');
    if (!fs.existsSync(cfgPath)) continue;
    let cfg;
    try { cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch (e) { log(`⚠️ ${name}/_batches.json 解析失败: ${e.message}`); continue; }
    if (cfg.paused) { log(`⏸ ${name}: _batches.json paused=true → 本轮不续跑`); continue; }
    if (!cfg.tasks || !cfg.tasks.length) continue;
    out.push({ name, dir, cfg });
  }
  return out;
}
function jobName(t, j) { return j[t.nameField || 'prefix'] || j.name || j.prefix; }

// —— 驱动存活 / 重启预算（2026-10-19 加）——
// 不能只看"队列空 3 分钟"：驱动可能在等 /history（最长 2h）或做 8899 预提交。
// 先查 node 进程命令行里有没有该批次文件；有就视为活着，绝不重启。
let _driverCache = { at: 0, procs: [] };
function driverProcs() {
  if (Date.now() - _driverCache.at < 15000) return _driverCache.procs;
  try {
    const cmd = 'Get-CimInstance Win32_Process -Filter "Name=\'node.exe\'" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress';
    const out = execFileSync('powershell', ['-NoProfile', '-Command', cmd], { encoding: 'utf8', timeout: 20000 });
    const j = JSON.parse(String(out || '[]').trim() || '[]');
    const arr = Array.isArray(j) ? j : [j];
    _driverCache = { at: Date.now(), procs: arr.map((x) => String(x && x.CommandLine || '')) };
    return _driverCache.procs;
  } catch (e) {
    log(`⚠️ 驱动存活检查失败（fail-open，按活着处理）：${e.message}`);
    _driverCache = { at: Date.now(), procs: [] };
    throw e;
  }
}
function driverAlive(t) {
  const base = path.basename(String(t.batch || ''));
  if (!base) return true;
  try { return driverProcs().some((c) => c.includes(base)); }
  catch { return true; } // fail-open：宁可少重启一次，也不要重复烧 GPU
}
function restartKey(p, t) { return `${p.name}/${t.key}`; }
function loadRestartState() { try { return JSON.parse(fs.readFileSync(RESTART_FILE, 'utf8')); } catch { return {}; } }
function saveRestartState(s) { try { fs.writeFileSync(RESTART_FILE, JSON.stringify(s, null, 1), 'utf8'); } catch { /* ignore */ } }
function restartDecision(key) {
  const now = Date.now();
  const st = loadRestartState();
  const arr = ((st[key] && st[key].times) || []).filter((x) => now - x < RESTART_WINDOW_MS);
  if (arr.length >= MAX_RESTARTS) return { allow: false, reason: `预算用尽（${MAX_RESTARTS} 次/6h）` };
  const nextAt = Number((st[key] && st[key].nextAt) || 0);
  if (nextAt > now) return { allow: false, reason: `冷却到 ${new Date(nextAt).toISOString()}` };
  return { allow: true, attempt: arr.length + 1 };
}
function markRestart(key) {
  const now = Date.now();
  const st = loadRestartState();
  const arr = ((st[key] && st[key].times) || []).filter((x) => now - x < RESTART_WINDOW_MS);
  arr.push(now);
  const backoff = BACKOFF_MIN[Math.min(arr.length - 1, BACKOFF_MIN.length - 1)] || 45;
  st[key] = { times: arr, nextAt: now + backoff * 60000 };
  saveRestartState(st);
  return { attempt: arr.length, nextAt: st[key].nextAt };
}
const _humanNotify = new Map();
async function notifyNeedHuman(p, t, reason) {
  const key = restartKey(p, t);
  const now = Date.now();
  if (now - (_humanNotify.get(key) || 0) < 30 * 60000) return;
  _humanNotify.set(key, now);
  const inst = [
    `【批次看门狗 · 需人工】《${p.name}》/ ${t.key} 不再自动续跑：${reason}`,
    `批次：${t.batch}`,
    `看门狗状态：${STATUS}`,
    `请检查驱动是否还活着、是否被 preflight 阻挡、或是否需要人工重新排队；确认后清掉 ${RESTART_FILE} 里对应记录可重置预算。`,
  ].join('\n');
  const r = await httpPostJson(`${WORKBENCH}/api/send`, { instruction: inst, projectName: p.name });
  log(r && r.ok ? '📣 已通知 agent 介入（需人工）' : '⚠️ 需人工通知失败（批次仍未续跑）');
}

// ⚠️ 产物必须先校验体积再用：ComfyUI 的 SaveVideo 写文件**不是原子的**，看门狗若在
// "文件刚创建、还没写完"那一瞬间去看，会看到 0~48 字节的残缺文件 → 误判"这镜已出完" →
// 永远不再补跑（实测 2026-09-11 EP01-P016 被拷成 48 字节）。
const MIN_ARTIFACT_BYTES = 10 * 1024;
function artifactFiles(t, j) {
  const name = jobName(t, j);
  const exts = t.artifactExt || ['.png', '.mp4'];
  const out = [];
  for (const d of [STV_OUT, COMFY_OUT]) {
    for (const f of listDir(d)) {
      if (!f.startsWith(name + '_') || !exts.some((e) => e.toLowerCase().endsWith(e))) continue;
      try { if (fs.statSync(path.join(d, f)).size >= MIN_ARTIFACT_BYTES) out.push(path.join(d, f)); } catch { /* ignore */ }
    }
  }
  return out;
}
function artifactsOf(t, j) { return artifactFiles(t, j).length; }

// 竞态安全复制：源太小 / 刚写完 3 秒内 → 本轮不拷；目标尺寸不符 → 删掉重拷；拷完复核尺寸。
// 为什么不能只写 `if (!fs.existsSync(dst)) copy` —— 那正是 P016 拷成 48 字节后永远修不回来的原因。
function safeCopy(src, dst) {
  try {
    const st = fs.statSync(src);
    if (st.size < MIN_ARTIFACT_BYTES) return false;
    if (Date.now() - st.mtimeMs < 3000) return false;
    if (fs.existsSync(dst)) {
      if (fs.statSync(dst).size === st.size) return false;
      fs.unlinkSync(dst);
    }
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    return fs.statSync(dst).size === st.size;
  } catch { return false; }
}
function collect(t, j, projDir) {
  const moved = [];
  const name = jobName(t, j);
  const exts = t.artifactExt || ['.png', '.mp4'];
  for (const f of listDir(COMFY_OUT)) {
    if (!f.startsWith(name + '_') || !exts.some((e) => f.toLowerCase().endsWith(e))) continue;
    const dst = path.join(STV_OUT, f);
    if (safeCopy(path.join(COMFY_OUT, f), path.join(STV_OUT, f))) moved.push(f);
  }
  // 项目自定义落盘（如 videos/ep01/EP01-P004-v3.mp4）：dest 是**项目内相对路径**，$0..$9 取正则捕获组
  for (const rule of t.copyTo || []) {
    const re = new RegExp(rule.match);
    for (const f of listDir(COMFY_OUT)) {
      const mm = re.exec(f);
      if (!mm) continue;
      const rel = rule.dest.replace(/\$(\d)/g, (_, i) => mm[Number(i)] || '');
      const target = path.join(projDir, rel);
      if (safeCopy(path.join(COMFY_OUT, f), target)) moved.push(rel);
    }
  }
  return moved;
}
function queuePrefixes(q) {
  const out = new Set();
  for (const list of [q && q.queue_running, q && q.queue_pending]) {
    for (const it of list || []) {
      for (const node of Object.values(it[2] || {})) {
        if (node && (node.class_type === 'SaveVideo' || node.class_type === 'SaveImage')) {
          const pfx = node.inputs && node.inputs.filename_prefix;
          if (pfx) out.add(pfx);
        }
      }
    }
  }
  return out;
}

let idleRounds = 0, comfyFails = 0, stvFails = 0, relaunched = 0;
// ⏰ 闹钟状态（用户 2026-09-11 要求："别让我当你闹钟"）
const STALL_MIN = Number(process.env.STALL_MIN) || 30;
// ⚠️ 必须用"最新产物的 mtime"初始化，不能用 Date.now()：
// 否则看门狗每次重启，闹钟计时就归零 → 已经卡了半小时的状态还得再等满 STALL_MIN 才被发现（实测踩过）。
let lastProgressAt = (() => {
  let newest = 0;
  for (const d of [STV_OUT, COMFY_OUT]) {
    for (const fn of listDir(d)) { try { const m = fs.statSync(path.join(d, fn)).mtimeMs; if (m > newest) newest = m; } catch { /* ignore */ } }
  }
  return newest || Date.now();
})();
let lastStallAt = 0;               // 上次闹钟时间（冷却用）
let lastDoneCount = 0;
const t0 = Date.now();
log(`=== 批次总管启动：根=${ROOT} 每 ${CHECK_S}s 一轮；连续静默 ${IDLE_MIN} 分钟判定驱动已死；上限 ${MAX_MS / 3600000}h；服务自愈=${HEAL ? '开' : '关（只续跑）'} ===`);

while (Date.now() - t0 < MAX_MS) {
  // ① 服务自愈（可关闭：续跑 watchdog 不再拉起 ComfyUI/工坊，交给 comfywatch）
  if (HEAL) {
    const qh = await httpJson('http://127.0.0.1:8188/queue');
    if (!qh) {
      comfyFails++;
      if (comfyFails >= 5) { ensureComfy(); comfyFails = 0; await sleep(25000); }
    } else comfyFails = 0;
    const stvPing = await httpJson('http://127.0.0.1:8899/api/ping', 5000);
    if (!stvPing) {
      stvFails++;
      if (stvFails >= 3) { ensureStv(); stvFails = 0; await sleep(8000); }
    } else stvFails = 0;
  }

  const q = await httpJson('http://127.0.0.1:8188/queue');
  const stvPing = await httpJson('http://127.0.0.1:8899/api/ping', 5000);

  const busy = q ? (q.queue_running || []).length + (q.queue_pending || []).length : 0;
  const qpfx = queuePrefixes(q);
  const projects = loadProjects();
  const status = { ts: new Date().toISOString(), mode: { heal: HEAL, resume: RESUME }, services: { comfy: !!q, stv: !!stvPing }, queue: { running: q ? (q.queue_running || []).length : null, pending: q ? (q.queue_pending || []).length : null }, relaunches: relaunched, projects: {} };

  let anyRemaining = false, anyInFlight = false, allMoved = [];
  for (const p of projects) {
    const per = { remaining: {}, inQueue: {}, tasks: {}, collected: [] };
    for (const t of p.cfg.tasks) {
      let jobs = [];
      try { jobs = JSON.parse(fs.readFileSync(path.join(p.dir, t.batch), 'utf8')).jobs || []; }
      catch { per.remaining[t.key] = ['(批次文件读不到)']; continue; }
      const rem = jobs.filter((j) => !artifactsOf(t, j));
      per.remaining[t.key] = rem.map((j) => jobName(t, j));
      per.inQueue[t.key] = rem.filter((j) => qpfx.has(jobName(t, j))).map((j) => jobName(t, j));
      const rs = loadRestartState()[restartKey(p, t)] || {};
      per.tasks[t.key] = { remaining: rem.length, inQueue: per.inQueue[t.key].length, driverAlive: rem.length ? driverAlive(t) : null, attempts: (rs.times || []).length, nextAt: rs.nextAt || null };
      if (rem.length) anyRemaining = true;
      if (per.inQueue[t.key].length) anyInFlight = true;
      for (const j of jobs) { const mv = collect(t, j, p.dir); if (mv.length) per.collected.push(...mv); }
    }
    status.projects[p.name] = per;
    allMoved.push(...per.collected.map((f) => `${p.name}/${f}`));
  }
  status.collected = allMoved;
  if (allMoved.length) log(`⑤ 收产物：${allMoved.join(', ')}`);
  try { fs.writeFileSync(STATUS, JSON.stringify(status, null, 1), 'utf8'); } catch { /* ignore */ }

  if (!projects.length) { log('（没有声明 _batches.json 的项目）'); await sleep(CHECK_S * 1000); continue; }
  if (!anyRemaining) {
    let allNotified = true;
    for (const p of projects) {
      const marker = path.join(p.dir, '_batch-complete.notified');
      if (fs.existsSync(marker)) continue;
      const okN = await notifyAgent(p, status.projects[p.name] || { remaining: {} });
      if (okN) { try { fs.writeFileSync(marker, new Date().toISOString(), 'utf8'); } catch { /* ignore */ } }
      else allNotified = false;
    }
    if (allNotified) {
      log('🎉 所有项目的批次产物都齐了 → 总管退出');
      break;
    }
    log('⚠️ 完成通知未全部送达：保留完成标记为 pending，下轮重试（不退出）');
  }
  // 又有新任务了 → 清掉"已通知"标记，这样下次再齐时会重新通知
  for (const p of projects) {
    const marker = path.join(p.dir, '_batch-complete.notified');
    if (!fs.existsSync(marker)) continue;
    const rem = status.projects[p.name] && status.projects[p.name].remaining;
    const has = rem && Object.values(rem).some((a) => a.length);
    if (has) { try { fs.unlinkSync(marker); log(`（${p.name} 又有新任务 → 重置完成通知标记）`); } catch { /* ignore */ } }
  }

  // ③ 静默判定
  if (busy === 0 && !anyInFlight) idleRounds++; else idleRounds = 0;
  log(`队列 running=${status.queue.running} pending=${status.queue.pending} | ${projects.map((p) => p.name + ':' + Object.entries(status.projects[p.name].remaining).map(([k, v]) => k + '=' + v.length).join(',')).join(' | ')} | 静默 ${idleRounds}/${IDLE_MIN}`);

  // ⏰ 闹钟：统计完成数，长时间不动就主动叫醒 agent（而不是等人来问）
  let doneNow = 0, totalNow = 0;
  for (const p of projects) {
    const rem = status.projects[p.name] && status.projects[p.name].remaining;
    if (!rem) continue;
    for (const [k, arr] of Object.entries(rem)) {
      totalNow += arr.length;
      let tj = 0;
      try {
        const task = (p.cfg.tasks || []).find((x) => x.key === k) || {};
        tj = (JSON.parse(fs.readFileSync(path.join(p.dir, task.batch), 'utf8')).jobs || []).length;
      } catch { /* ignore */ }
      doneNow += Math.max(0, tj - arr.length);
    }
  }
  if (doneNow > lastDoneCount) { lastDoneCount = doneNow; lastProgressAt = Date.now(); }
  if (totalNow > 0 && Date.now() - lastProgressAt > STALL_MIN * 60000 && Date.now() - lastStallAt > STALL_MIN * 60000) {
    lastStallAt = Date.now();
    const mins = Math.round((Date.now() - lastProgressAt) / 60000);
    log(`⏰ 闹钟：已 ${mins} 分钟没有新产物，但还有 ${totalNow} 件未完成 → 通知 agent 排查`);
    for (const p of projects) {
      const rem = status.projects[p.name] && status.projects[p.name].remaining;
      if (!rem || !Object.values(rem).some((a) => a.length)) continue;
      await notifyStall(p, rem, mins);
    }
  }

  if (idleRounds >= IDLE_MIN) {
    idleRounds = 0;
    if (!RESUME) {
      log('⏸ RESUME=0：观察模式，不重启驱动');
    } else if (!q) {
      log('⏸ ComfyUI 不在：跳过本轮续跑（由 comfywatch/用户负责服务；本进程只负责续跑）');
    } else {
      for (const p of projects) {
        for (const t of p.cfg.tasks) {
          if (t.collectOnly || t.noRestart) continue;
          let jobs = [];
          try { jobs = JSON.parse(fs.readFileSync(path.join(p.dir, t.batch), 'utf8')).jobs || []; } catch { continue; }
          const rem = jobs.filter((j) => !artifactsOf(t, j));
          if (!rem.length) continue;
          // 不能只凭“队列空 3 分钟”就重启：驱动可能正在等 /history 或做 8899 预提交。
          if (driverAlive(t)) { log(`⏭ [${p.name}] ${t.key} 驱动仍活着（进程在）→ 不重启`); continue; }
          const key = restartKey(p, t);
          const decision = restartDecision(key);
          if (!decision.allow) {
            log(`⛔ [${p.name}] ${t.key} 不重启：${decision.reason}（仍有 ${rem.length} 镜未完成）`);
            if (/预算/.test(decision.reason)) await notifyNeedHuman(p, t, decision.reason);
            continue;
          }
          log(`🚑 [${p.name}] ${t.key} 驱动已死（进程不在 + 队列空 ${IDLE_MIN} 分钟 + ${rem.length} 镜无产物）→ 第 ${decision.attempt} 次重启 ${t.batch}`);
          try {
            const child = spawn(NODE, [t.runner, t.batch], {
              cwd: p.dir, detached: true, stdio: 'ignore',
              env: { ...process.env, STV_OUTPUT_ROOT: process.env.STV_OUTPUT_ROOT || 'D:\\dsh\\output', ...(t.env || {}) },
            });
            child.unref();
            relaunched++;
            const m = markRestart(key);
            log(`   已启动 PID ${child.pid}；下次最早 ${new Date(m.nextAt).toISOString()}（${decision.attempt}/${MAX_RESTARTS}）`);
          } catch (e) { log(`   ❌ 重启失败: ${e.message}`); }
        }
      }
      await sleep(20000);
    }
  }
  await sleep(CHECK_S * 1000);
}
log(`=== 批次总管结束（重启驱动 ${relaunched} 次）===`);

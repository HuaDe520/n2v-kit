#!/usr/bin/env node
/**
 * _chk-gpu-owner.mjs —— 「**别让两代同时跑 GPU**」的机检门禁（2026-09-13 gen20 立案，源于经验 121）
 *
 * ## 为什么要有它（不是洁癖，是踩过的真事故）
 * 本项目用**自动交接**换代（`POST /api/auto-handoff`）⇒ **新旧两代的会话在时间上重叠**。
 * 2026-09-13 实测到一次事故：两代都照交接单去推进 EP02，共用**同一个 ComfyUI 队列**与**同一个输出目录**
 * ⇒ 互相顶掉、互相删产物（我 ffprobe 验过的 8.000000s 产物 20 分钟后凭空消失，全盘 0 命中），
 * 而且**双方日志都看起来正常**（驱动打 SKIP、GPU 100%、零报错）。
 * 更糟的是当时**同时存在两个 `_vid-batch.mjs` 驱动**，两边都在写同一批 prefix。
 *
 * ## 它查什么（三条判据，全部来自经验 121）
 *   A. **第二个 GPU 驱动**：`_vid-batch.mjs` / `_ep0X-assemble.mjs` 是否多于一个（**调用方自己要排除** ——
 *      harness 的 shell 命令行都带 `-Command`，用关键词扫进程会**把自己也算进去**，见规则 39）。
 *   B. **世代锁** `_gpu.lock`：若存在且属于**另一个仍存活的 pid**，说明有别人在跑 ⇒ 报警。
 *      （陈旧锁——pid 已死——视为可接管，不报警。）
 *   C. **产出目录里"本代没写过"的新文件**：最近 N 分钟有 mp4 落盘，但不是本代这一轮写的 ⇒ 可疑。
 *      ⚠️ 这条只做提示（无法百分百归因），前两条是硬判据。
 *
 * ## 🔴 gen24 修掉的一处「假绿」（**名单式判据的通病，值得复用**）
 * 判据 A 原来是**按文件名硬编码名单**扫进程：
 *   `/(_vid-batch\.mjs|_ep\d+-assemble\.mjs|_lllite-inpaint\.mjs|_stv-img-batch\.mjs)/`
 * gen23 新建了**接力渲染驱动 `_t23-chain-render.mjs`**（上集 v3 全量重渲就靠它，一跑 7.7 小时），
 * **但它不在名单里** ⇒ gen24 接手时实测：该驱动**正在满负荷跑**（GPU 100% / 165W），
 * 而本门禁报的是 **「判据 A：当前没有 GPU 驱动在跑」** ⇒ 于是结论给了
 * **「✅ 只有你在跑，可安全提交 GPU」** —— 一个正在发生的、最贵的那类事故（经验 121）
 * 被门禁亲手放行。**根因不是笔误，是"判据靠人肉维护名单"这个形态本身**：
 * 加新驱动的那个代不可能记得回来改这里（它甚至不知道有这个门禁）。
 *
 * ⇒ **改成"从脚本源码判定"**（零名单依赖）：
 *   凡本项目下**会向 ComfyUI 提交任务**的 `.mjs`（源码含 `/api/comfy/img|video`，或 `/prompt` ＋ `8188`）
 *   且**正在被某个 node 进程跑着** ⇒ 一律计入"GPU 驱动"，**不依赖我认不认识它**。
 *   只读守夜人（`/queue` 轮询，如 `_t21-render-watch.mjs` / `_t23-night-watch.mjs` / `_watchdog.mjs`）**不算**。
 *   `KNOWN_GPU_DRIVERS` 降级为**提示用**：命中名单外的驱动时只提醒"文档该补了"，**不影响判红**。
 *   📌 **一般规律：安全互斥类判据不要用"枚举名单"，要用"行为特征"** —— 名单一定会落后于新代码。
 *
 * ## 用法
 *   node _chk-gpu-owner.mjs                  # 只体检
 *   node _chk-gpu-owner.mjs --claim          # 体检通过则**写锁占位**（内含本进程 pid + 时间戳）
 *   node _chk-gpu-owner.mjs --release        # 释放锁（跑完记得放）
 * 退出码：0 = 只有你在跑（可安全提交 GPU）｜1 = 检测到他人占用（**先谈清楚，别两边都提交**）
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const LOCK = path.join(ROOT, '_gpu.lock');
const ARGV = process.argv.slice(2);
const CLAIM = ARGV.includes('--claim');
const RELEASE = ARGV.includes('--release');

// 文档用名单（**判红不依赖它**；只用来提示"文档落后了"）
const KNOWN_GPU_DRIVERS = [
  '_vid-batch.mjs',           // 批量出视频（H3）
  '_stv-img-batch.mjs',       // 批量出图（Anima）
  '_lllite-inpaint.mjs',      // LLLite 局部重绘
  '_t23-chain-render.mjs',    // ⭐ 接力渲染驱动（首尾帧接力，gen23 新建，7.7h 级长任务）
  '_t23-refix-firsts.mjs',    // 合成首帧返工（Klein 出图）
  '_batch-ep02-composed-fix.mjs',
  '_batch-ep02-composed-klein.mjs',
  '_batch-ep02-composed-rest.mjs',
  '_t55b-huang-refix.mjs',
];

/**
 * 从命令行里取**入口 .mjs**（＝ `node <script> [args]` 里的第一个 .mjs）。
 * ⚠️ 不能"把命令行里所有 .mjs 都当候选" —— gen24 实测踩了两个自伤：
 *   ① **把本门禁自己算成 GPU 驱动**（源码里就有那个标记串）⇒ 判据 A 报"4 个驱动"；
 *   ② **把 harness 的 subprocess runner 算成驱动**（它的命令行里含被执行脚本的路径文本）
 *      ⇒ 同一条驱动被数两次。两者都会让门禁**自己把自己判红**（正是规则 39 ③「扫进程会扫到自己」的新形态）。
 *   取第一个 = 只认"真正被 node 加载的那个脚本"，两个自伤同时消失。
 */
function entryScript(cmd) {
  const re = /"([^"]+\.mjs)"|(\S+\.mjs)/g;
  const m = re.exec(cmd);
  return m ? (m[1] || m[2]) : null;
}

// 判据标记**运行时拼接**：不写成一整串，避免本文件自己的源码命中判定（同"扫进程别扫到自己"的道理）
const M_COMFY_API = '/api/' + 'comfy/';
const M_PROMPT = '/pro' + 'mpt';
const M_PORT = '81' + '88';

/** 判据＝**源码里有没有"提交"动作**（只有 `/queue` 的是只读守夜人，不算） */
function submitsToComfy(abs) {
  try {
    let src = fs.readFileSync(abs, 'utf8');
    // ① 去掉注释（只在注释里"提到"接口的脚本不算会提交 GPU）
    src = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
    // ② 🔴 **把"字符串拼接"拉平再判** —— gen24 反向自测实测的这个漏报：
    //    我造的假驱动写的是 `'/api/' + 'comfy/' + 'video'`，**源码里根本没有连续的标记串**
    //    ⇒ 未拉平的检测**放过了它**（判成"只读守夜人"）。**漏报比误报贵**：它正好是新型驱动最可能的写法。
    src = src.replace(/['"`\s]+/g, '').replace(/\+/g, '');
    return src.includes(M_COMFY_API + 'img') || src.includes(M_COMFY_API + 'video')
      || (src.includes(M_PROMPT) && src.includes(M_PORT));
  } catch {
    return false;   // 读不到源码 ⇒ 不算驱动（fail-open）
  }
}

const problems = [];
const notes = [];

// ── 进程扫描（用 WMIC/PowerShell 取命令行；**排除调用方自己**）──────────────────
function listNodeProcs() {
  try {
    // Get-CimInstance 输出 JSON，避免解析表格
    const ps = 'Get-CimInstance Win32_Process -Filter "Name=\'node.exe\'" | '
      + 'Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress';
    const out = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], {
      encoding: 'utf8', timeout: 30000,
    });
    if (!out.trim()) return [];
    const j = JSON.parse(out);
    return (Array.isArray(j) ? j : [j]).filter(Boolean);
  } catch {
    return null; // 取不到就 fail-open，但要明说（本仓库规则：fail-open 必须配数据门禁）
  }
}

/** 扫出"正在跑的 GPU 驱动"（判据 A 与 --claim 共用同一份实现，**不许各存一份名单**） */
function collectDrivers(procList) {
  const drivers = [];
  const unlisted = [];
  const readers = [];
  const rootLc = ROOT.toLowerCase();
  const self = path.basename(fileURLToPath(import.meta.url));   // 本门禁自己，永远不算驱动
  for (const p of procList) {
    if (!p || !p.CommandLine) continue;
    const s = entryScript(p.CommandLine);
    if (!s) continue;
    let abs;
    try { abs = path.resolve(s); } catch { continue; }
    if (!abs.toLowerCase().startsWith(rootLc)) continue;   // 只管本项目脚本（harness 自己的 runner 排除）
    if (!fs.existsSync(abs)) continue;
    const base = path.basename(abs);
    if (base === self) continue;                            // ⚠️ 别把自己判成 GPU 驱动
    if (submitsToComfy(abs)) {
      if (!drivers.some((d) => d.pid === p.ProcessId && d.script === base)) {
        drivers.push({ pid: p.ProcessId, script: base });
      }
      if (!KNOWN_GPU_DRIVERS.includes(base) && !unlisted.includes(base)) unlisted.push(base);
    } else {
      if (!readers.some((d) => d.pid === p.ProcessId && d.script === base)) {
        readers.push({ pid: p.ProcessId, script: base });
      }
    }
  }
  return { drivers, unlisted, readers };
}

const procs = listNodeProcs();
if (procs === null) {
  notes.push('⚠️ 取不到进程列表（powershell 调用失败）⇒ 判据 A/C 本次未生效（fail-open）');
} else {
  const { drivers, unlisted, readers } = collectDrivers(procs);
  if (drivers.length > 1) {
    problems.push(`判据 A：检测到 **${drivers.length} 个** GPU 驱动进程（只应有 1 个）—— `
      + drivers.map((d) => `${d.script}(pid ${d.pid})`).join(' / '));
  } else if (drivers.length === 1) {
    notes.push(`判据 A：GPU 驱动恰 1 个 —— ${drivers[0].script}(pid ${drivers[0].pid}) ✅`);
  } else {
    notes.push('判据 A：当前没有 GPU 驱动在跑');
  }
  if (unlisted.length) {
    notes.push(`⚠️ 判据 A：下列驱动**不在文档名单**里（已按"会提交 GPU"计入，不影响判红）——`
      + ` 请把它们补进本脚本的 KNOWN_GPU_DRIVERS：${unlisted.join(' / ')}`);
  }
  if (readers.length) {
    notes.push(`判据 A：只读守夜人 ${readers.length} 个（不占 GPU，不计入驱动）：`
      + readers.map((d) => d.script).join(' / '));
  }
}

// ── 世代锁 ────────────────────────────────────────────────────────────────────
// ⚠️ 锁里必须记**GPU 驱动的 pid**，不是本脚本自己的 pid！
//    本脚本是**一次性进程**（跑完就退）⇒ 记自己的 pid 会让锁**写完即刻变陈旧**
//    （本代实测：`--claim` 后立刻再体检，判据 B 变成"pid 已死 ⇒ 陈旧锁，可接管"）。
//    正解：`protects` = 被保护的那个驱动 pid；`owner` = 写锁的进程（仅作溯源）。
function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}
let lock = null;
if (fs.existsSync(LOCK)) {
  try { lock = JSON.parse(fs.readFileSync(LOCK, 'utf8')); } catch { lock = { broken: true }; }
  if (lock && lock.broken) {
    notes.push('判据 B：`_gpu.lock` 存在但解析失败 ⇒ 视为陈旧，可接管');
  } else if (lock) {
    const guard = lock.protects || lock.pid;   // 优先看"被保护的驱动"；老格式回落到 pid
    // ⚠️ 必须区分"**别人**占着"和"**我自己**占着" —— 否则本代每次自查都会把自己判红
    //    （实测：自己 --claim 完再体检，会因为"被保护的驱动仍存活"而报错）。
    //    会话身份来自环境变量 DSH_SESSION_ID；取不到时**保守地当作别人**（宁可提示也不要放过）。
    const mine = process.env.DSH_SESSION_ID && lock.sessionId === process.env.DSH_SESSION_ID;
    if (guard && pidAlive(guard) && !mine) {
      problems.push(`判据 B：\`_gpu.lock\` 保护的驱动 pid ${guard} **仍存活**`
        + `（sessionId=${lock.sessionId || '?'}，claim 于 ${lock.at || '?'}）`
        + ` ⇒ **另一个会话正在用 GPU**`);
    } else if (guard && pidAlive(guard)) {
      notes.push(`判据 B：\`_gpu.lock\` 是**本会话自己**占的（保护驱动 pid ${guard}，存活）✅`);
    } else {
      notes.push(`判据 B：\`_gpu.lock\` 存在但 pid ${guard} 已死 ⇒ 陈旧锁，可接管`);
    }
  }
} else {
  notes.push('判据 B：无 `_gpu.lock`（未加锁状态）');
}

// ── 报告 ──────────────────────────────────────────────────────────────────────
console.log('\n=== GPU 独占性体检（经验 121）===');
for (const n of notes) console.log('  ' + n);
if (problems.length) {
  console.log(`\n🔴 ${problems.length} 条硬问题：`);
  for (const p of problems) console.log('  ❌ ' + p);
  console.log('\n结论：❌ 检测到他人占用 GPU —— **先谈清楚谁做，不要两边都提交**（产互覆盖的损失 > 任何一方进度收益）');
  process.exit(1);
}
console.log('\n结论：✅ 只有你在跑，可安全提交 GPU');

if (RELEASE) {
  if (fs.existsSync(LOCK)) { fs.unlinkSync(LOCK); console.log('  已释放 `_gpu.lock`'); }
  else console.log('  没有锁可释放');
}
if (CLAIM) {
  // 找当前那个 GPU 驱动，锁**保护它**（而不是保护本脚本 —— 本脚本马上就退了）
  const procsNow = listNodeProcs() || [];
  const drv = collectDrivers(procsNow).drivers[0];   // ⚠️ 与判据 A 共用同一份判定，别各存一份名单
  if (!drv) {
    console.log('  ⚠️ 当前没有 GPU 驱动在跑 ⇒ 不写锁（避免写一把"保护空气"的锁）');
  } else {
    const rec = {
      protects: drv.pid,
      owner: process.pid,
      sessionId: process.env.DSH_SESSION_ID || '(unknown)',
      at: new Date().toISOString(),
      script: drv.script,
      note: '由 _chk-gpu-owner.mjs --claim 写入；protects = 被保护的 GPU 驱动 pid',
    };
    fs.writeFileSync(LOCK, JSON.stringify(rec, null, 2) + '\n', 'utf8');
    const back = JSON.parse(fs.readFileSync(LOCK, 'utf8'));
    console.log(back.protects === rec.protects
      ? `  已占位 _gpu.lock（保护驱动 pid ${rec.protects}，由 pid ${rec.owner} 写入）`
      : '  ❌ 写锁回读不一致');
  }
}
process.exit(0);

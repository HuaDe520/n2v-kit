#!/usr/bin/env node
/**
 * kit.mjs —— n2v/s2v 工具层统一入口（服务 / 同步 / 体检 / 快捷方式）
 *
 * 取代散落的 run-*.cmd、start-*-escaped.ps1、ensure-*.cmd：
 *   node kit.mjs status
 *   node kit.mjs start  [workbench|workshop|comfy|monitor|all]
 *   node kit.mjs stop   [workbench|workshop|comfy|monitor|all]
 *   node kit.mjs restart[name|all]
 *   node kit.mjs open   [workbench|workshop|manager]
 *   node kit.mjs logs   [name] [lines]
 *   node kit.mjs sync   [--check|--go --dir ... --only ...]   # 透传 sync.mjs
 *   node kit.mjs doctor
 *   node kit.mjs shortcuts [--check]
 *   node kit.mjs watch [--loop] [--restart]
 *
 * 设计约束：
 *  - 服务用 detached + windowsHide 启动，stdio 直接进日志文件 → 不再弹控制台、不再需要 cmd /c start。
 *  - stop 只认 PID 文件 + 命令行里的入口脚本名；PID 被复用时拒绝杀。
 *  - 状态 = TCP 真连接 + 进程命令行，两个分开报（UP / HUNG / DOWN）。
 */

/* --- 可移植根（2026-11-30）：所有本机绝对路径都可被环境变量覆盖 ---
 * N2V_KIT / N2V_PROJECTS / N2V_OUTPUT / N2V_UI；未设置时回退到本机默认值（行为与旧版完全一致）。
 * install.ps1 会写入这四个用户级环境变量 ⇒ clone 到任意路径都能跑。 */
function n2vRoot(kind) {
  const d = { kit: 'D:/dsh/n2v-kit', projects: 'D:/dsh/n2v-projects', output: 'D:/dsh/output', ui: 'D:/dsh/script-to-video-ui' }
  const v = process.env['N2V_' + String(kind).toUpperCase()]
  return (v && String(v).trim()) || d[kind]
}

import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';

const KIT = n2vRoot('kit');
const RUN = `${KIT}/.run`;
const NODE = process.execPath;
const HOME = process.env.USERPROFILE || 'C:/Users/Administrator';
const STATE = `${RUN}/services.json`;
const LOGDIR = n2vRoot('ui');

const SERVICES = {
  workbench: {
    name: 'workbench', port: 8898, kind: 'node',
    desc: 'novel-to-video workbench (8898)',
    script: 'C:/Users/Administrator/.agents/skills/novel-to-video/tools/serve-workbench.mjs',
    args: [n2vRoot('projects'), '8898'],
    log: `${LOGDIR}/n2v-workbench.log`,
    match: 'serve-workbench.mjs',
    health: '/api/projects',
    url: 'http://127.0.0.1:8898/',
  },
  workshop: {
    name: 'workshop', port: 8899, kind: 'node',
    desc: 'script-to-video workshop (8899)',
    script: n2vRoot('ui') + '/stv-server.mjs',
    args: [],
    env: { STV_OUTPUT_ROOT: n2vRoot('output') },
    log: `${LOGDIR}/stv-server.log`,
    match: 'stv-server.mjs',
    health: '/api/ping',
    url: 'http://127.0.0.1:8899/',
  },
  comfy: {
    name: 'comfy', port: 8188, kind: 'ps1',
    desc: 'ComfyUI (8188, via comfy-restart-accel.ps1)',
    script: 'D:/dsh/comfy-restart-accel.ps1',
    log: 'D:/dsh/comfy-out.log',
    match: 'ComfyUI',
    health: '/system_stats',
    url: 'http://127.0.0.1:8188/',
  },
  monitor: {
    name: 'monitor', port: 0, kind: 'self',
    desc: 'health monitor (kit.mjs watch --loop)',
    script: process.argv[1],
    args: ['watch', '--loop'],
    log: `${RUN}/monitor.log`,
    match: 'kit.mjs',
    health: null,
    url: null,
  },
  watchdog: {
    name: 'watchdog', port: 0, kind: 'node',
    desc: 'batch watchdog (watch-batches.mjs --no-heal；只续跑，不拉 ComfyUI)',
    script: 'C:/Users/Administrator/.agents/skills/novel-to-video/tools/watch-batches.mjs',
    args: ['--no-heal'],
    log: `${LOGDIR}/watch-batches.log`,
    match: 'watch-batches.mjs',
    health: null,
    url: null,
  },
  comfywatch: {
    name: 'comfywatch', port: 0, kind: 'node',
    desc: 'service watch (watch-services.mjs；ComfyUI/工坊自愈，不续跑)',
    script: 'C:/Users/Administrator/.agents/skills/novel-to-video/tools/watch-services.mjs',
    args: [],
    log: `${LOGDIR}/watch-services.log`,
    match: 'watch-services.mjs',
    health: null,
    url: null,
  },
  manager: {
    name: 'manager', port: 8890, kind: 'node',
    desc: 'tool manager dashboard (8890)',
    script: `${KIT}/manager/server.mjs`,
    args: [],
    log: `${RUN}/manager.log`,
    match: 'manager/server.mjs',
    health: '/api/ping',
    url: 'http://127.0.0.1:8890/',
  },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shaFile = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 16);
const ensureRun = () => fs.mkdirSync(RUN, { recursive: true });

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return {}; }
}
function saveState(st) { ensureRun(); fs.writeFileSync(STATE, JSON.stringify(st, null, 2)); }
function isAlive(pid) { try { process.kill(pid, 0); return true; } catch { return false; } }

function portOpen(port, timeout = 900) {
  return new Promise((resolve) => {
    const s = net.connect({ host: '127.0.0.1', port });
    let done = false;
    const finish = (v) => { if (done) return; done = true; try { s.destroy(); } catch { } resolve(v); };
    s.setTimeout(timeout);
    s.once('connect', () => finish(true));
    s.once('timeout', () => finish(false));
    s.once('error', () => finish(false));
  });
}

async function httpOk(port, p) {
  if (!p) return false;
  try {
    const r = await fetch(`http://127.0.0.1:${port}${p}`, { signal: AbortSignal.timeout(1500) });
    return r.status < 500;
  } catch { return false; }
}

function cmdlineOf(pid) {
  try {
    return execFileSync('powershell', ['-NoProfile', '-Command',
      `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" -ErrorAction SilentlyContinue).CommandLine`],
      { encoding: 'utf8', windowsHide: true, timeout: 8000 }).trim();
  } catch { return ''; }
}

function portOwner(port) {
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-Command',
      `(Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess`],
      { encoding: 'utf8', windowsHide: true, timeout: 8000 }).trim();
    return out ? Number(out) : 0;
  } catch { return 0; }
}

function killTree(pid) {
  try { execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 15000 }); return true; } catch { return false; }
}

async function waitPort(port, sec) {
  const deadline = Date.now() + sec * 1000;
  while (Date.now() < deadline) { if (await portOpen(port)) return true; await sleep(500); }
  return await portOpen(port);
}

async function waitDead(pid, sec) {
  const deadline = Date.now() + sec * 1000;
  while (Date.now() < deadline) { if (!isAlive(pid)) return true; await sleep(300); }
  return !isAlive(pid);
}

function svcNames() { return Object.keys(SERVICES); }

async function statusOne(svc) {
  const st = readState()[svc.name] || {};
  const pid = Number(st.pid || 0);
  const alive = pid > 0 && isAlive(pid);
  let open = false, healthy = false;
  if (svc.port > 0) {
    open = await portOpen(svc.port);
    healthy = open && (await httpOk(svc.port, svc.health));
  }
  let verdict;
  if (svc.name === 'monitor' || svc.name === 'watchdog' || svc.name === 'comfywatch') verdict = alive ? 'RUNNING' : 'DOWN';
  else if (open && healthy) verdict = 'UP';
  else if (open || alive) verdict = 'HUNG';
  else verdict = 'DOWN';
  return { name: svc.name, port: svc.port, pid: alive ? pid : 0, open, healthy, verdict, log: svc.log, desc: svc.desc };
}

async function status(names = svcNames()) {
  const rows = [];
  for (const n of names) rows.push(await statusOne(SERVICES[n]));
  if (process.argv.includes('--json')) { console.log(JSON.stringify(rows)); return rows; }
  console.log(`\n=== n2v kit status  ${new Date().toLocaleString('sv-SE')} ===`);
  console.log('NAME      PORT  PID     LISTEN  HEALTH  VERDICT');
  console.log('-'.repeat(62));
  for (const r of rows) {
    console.log(`${r.name.padEnd(9)} ${String(r.port || '-').padEnd(5)} ${String(r.pid || '-').padEnd(7)} ${String(r.open ? 'yes' : 'no').padEnd(7)} ${String(r.healthy ? 'ok' : '-').padEnd(7)} ${r.verdict}`);
  }
  console.log('-'.repeat(62));
  console.log('UP=port+healthy  HUNG=open/alive but not healthy  DOWN=nothing');
  return rows;
}

function startCmd(svc) {
  if (svc.kind === 'ps1') {
    return { exe: 'powershell.exe', args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', svc.script] };
  }
  return { exe: NODE, args: [svc.script, ...(svc.args || [])] };
}

/** 用 WMI Create 启动（脱离 DSH job object，ShowWindow=0 隐藏控制台）；返回 pid */
function wmiStart(cmdline) {
  const ps = [
    '$si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }',
    '$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $env:KIT_WMI_CMDLINE; ProcessStartupInformation = $si }',
    'if ($r.ReturnValue -ne 0) { Write-Output ("ERR " + $r.ReturnValue); exit 1 }',
    'Write-Output $r.ProcessId',
  ].join('; ');
  const out = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], {
    encoding: 'utf8', windowsHide: true, timeout: 20000,
    env: { ...process.env, KIT_WMI_CMDLINE: cmdline },
  }).trim();
  if (!/^\d+$/.test(out)) throw new Error(`WMI start failed: ${out}`);
  return Number(out);
}

function cmdLineFor(svc) {
  const { exe, args } = startCmd(svc);
  const parts = [exe, ...args].map((s) => `"${String(s)}"`).join(' ');
  return `cmd /c "${parts} >> "${svc.log}" 2>&1"`;
}

async function startOne(name) {
  const svc = SERVICES[name];
  if (!svc) throw new Error(`unknown service: ${name}`);
  const st = readState();
  if (svc.port > 0 && (await portOpen(svc.port))) {
    console.log(`  ${name}: already listening on ${svc.port} (skip)`);
    return true;
  }
  if (svc.name === 'monitor' && st.monitor?.pid && isAlive(st.monitor.pid)) {
    console.log(`  monitor: already running pid ${st.monitor.pid} (skip)`);
    return true;
  }
  ensureRun();
  let pid = 0;
  try {
    pid = wmiStart(cmdLineFor(svc));
  } catch (e) {
    // fallback: spawn detached（可能随 DSH 重启被 job object 带走，但至少能用）
    const { exe, args } = startCmd(svc);
    const logFd = fs.openSync(svc.log, 'a');
    const child = spawn(exe, args, {
      cwd: svc.kind === 'node' ? path.dirname(svc.script) : undefined,
      env: { ...process.env, ...(svc.env || {}) },
      detached: true,
      windowsHide: true,
      stdio: ['ignore', logFd, logFd],
    });
    child.unref();
    pid = child.pid;
    console.log(`  ${name}: WMI failed (${e.message}), fallback spawn pid ${pid}`);
  }
  st[name] = { pid, startedAt: new Date().toISOString(), log: svc.log };
  saveState(st);
  if (!svc.port) { console.log(`  ${name}: started pid ${pid} (no port)`); return true; }
  const ok = await waitPort(svc.port, name === 'comfy' ? 90 : 25);
  console.log(`  ${name}: launched pid ${pid} → ${ok ? 'UP' : 'not listening yet (check log)'}  log=${svc.log}`);
  return ok;
}

async function stopOne(name) {
  const svc = SERVICES[name];
  if (!svc) throw new Error(`unknown service: ${name}`);
  const st = readState();
  let pid = Number(st[name]?.pid || 0);
  let how = 'state';
  if (!pid || !isAlive(pid)) {
    pid = svc.port > 0 ? portOwner(svc.port) : 0;
    how = 'port-owner';
  }
  if (!pid) { console.log(`  ${name}: not running`); delete st[name]; saveState(st); return true; }
  const cmd = cmdlineOf(pid);
  if (cmd && svc.match && !cmd.includes(svc.match)) {
    console.log(`  ${name}: REFUSE — pid ${pid} is not ${svc.match}\n    ${cmd.slice(0, 160)}`);
    return false;
  }
  const killed = killTree(pid);
  if (svc.port > 0) await waitPort(svc.port, 8);
  let portClosed = svc.port > 0 ? !(await portOpen(svc.port)) : true;
  if (!portClosed && svc.port > 0) {
    const owner = portOwner(svc.port);
    if (owner && owner !== pid) killTree(owner);
    await waitPort(svc.port, 5);
    portClosed = !(await portOpen(svc.port));
  }
  await waitDead(pid, 4);
  const dead = !isAlive(pid);
  const closed = svc.port > 0 ? portClosed : dead;
  console.log(`  ${name}: ${killed ? 'killed' : 'kill failed'} pid ${pid} (${how}) → ${closed ? 'stopped' : 'STILL OPEN'}${dead ? '' : ' (process still alive)'}`);
  if (closed) { delete st[name]; saveState(st); }
  return closed;
}

async function openService(name) {
  const svc = SERVICES[name];
  if (!svc) throw new Error(`unknown service: ${name}`);
  if (svc.port > 0 && !(await portOpen(svc.port))) await startOne(name);
  await waitPort(svc.port, 25);
  console.log(`  open ${svc.url}`);
  try { spawn('rundll32.exe', ['url.dll,FileProtocolHandler', svc.url], { detached: true, windowsHide: true, stdio: 'ignore' }).unref(); } catch { }
}

function tail(file, n = 40) {
  try {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    console.log(lines.slice(-n).join('\n'));
  } catch (e) { console.log(`(no log: ${file})`); }
}

function syncCmd(args) {
  const r = spawn(process.execPath, [`${KIT}/sync.mjs`, ...args], { stdio: 'inherit', windowsHide: true });
  return new Promise((resolve) => r.on('exit', (code) => resolve(code ?? 1)));
}

function runPwsh(script) {
  return execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 20000 }).trim();
}

function shortcutPath(name, base = `${HOME}/Desktop`) {
  return `${base}/${name}.lnk`;
}

const START_MENU = `${process.env.APPDATA || `${HOME}/AppData/Roaming`}/Microsoft/Windows/Start Menu/Programs`;
const shortcutPaths = (name) => [shortcutPath(name), `${START_MENU}/${name}.lnk`];

function makeShortcut(name, action, icon, lnkPath) {
  const vbs = `${KIT}/launch.vbs`;
  const target = `${process.env.SystemRoot || 'C:/Windows'}/System32/wscript.exe`;
  const args = `"${vbs}" ${action}`;
  const ps = [
    `$ws = New-Object -ComObject WScript.Shell`,
    `$s = $ws.CreateShortcut('${lnkPath.replaceAll("'", "''")}')`,
    `$s.TargetPath = '${target.replaceAll("'", "''")}'`,
    `$s.Arguments = '${args.replaceAll("'", "''")}'`,
    `$s.WorkingDirectory = '${KIT.replaceAll("'", "''")}'`,
    `$s.IconLocation = '${icon.replaceAll("'", "''")}'`,
    `$s.Description = 'n2v/s2v tool manager'`,
    `$s.Save()`,
    `Write-Output 'ok'`,
  ].join('; ');
  try { runPwsh(ps); return true; } catch (e) { console.log(`  shortcut failed: ${lnkPath}: ${e.message}`); return false; }
}

const ICON = `${HOME}/DeepSeekHarness-WhaleGirl.ico`;
const SHORTCUTS = [
  ['n2v 工作台', 'open workbench'],
  ['s2v 工坊', 'open workshop'],
  ['n2v 服务管理器', 'open manager'],
];

function ensureVbs() {
  const p = `${KIT}/launch.vbs`;
  const body = [
    'Set sh = CreateObject("WScript.Shell")',
    'If WScript.Arguments.Count = 0 Then WScript.Quit 1',
    'cmd = ""',
    'For i = 0 To WScript.Arguments.Count - 1',
    '  cmd = cmd & " " & WScript.Arguments(i)',
    'Next',
    'sh.Run "node """ & "' + KIT.replaceAll('\\', '\\\\') + '/kit.mjs" & """" & cmd, 0, False',
    '',
  ].join('\r\n');
  fs.writeFileSync(p, body);
}

function workbenchSync(target) {
  const srcDir = `${KIT}/chain/_workbench`;
  const projRoot = n2vRoot('projects');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const names = target && target !== '--all' ? [target] : fs.readdirSync(projRoot).filter((n) => !n.startsWith('.') && fs.existsSync(`${projRoot}/${n}/_workbench`));
  for (const name of names) {
    const dst = `${projRoot}/${name}/_workbench`;
    if (!fs.existsSync(dst)) { console.log(`  ${name}: no _workbench, skip`); continue; }
    for (const f of ['build-workbench.mjs', 'workbench.template.html']) {
      const s = `${srcDir}/${f}`, d = `${dst}/${f}`;
      if (!fs.existsSync(s)) { console.log(`  ${name}/${f}: source missing`); continue; }
      if (fs.existsSync(d) && shaFile(d) === shaFile(s)) { console.log(`  ${name}/${f}: already ok`); continue; }
      if (fs.existsSync(d)) { const bak = `${d}.bak-${stamp}`; fs.copyFileSync(d, bak); console.log(`  ${name}/${f}: backup -> ${path.basename(bak)}`); }
      fs.copyFileSync(s, d);
      console.log(`  ${name}/${f}: ${fs.existsSync(d) && shaFile(d) === shaFile(s) ? 'synced' : 'FAILED'}`);
    }
  }
}

const PLUGIN_SRC = `${KIT}/plugins`;
const PLUGIN_BUNDLE = `${KIT}/packages/n2v-kit/plugins`;
const PLUGIN_ACTIVE = `${HOME}/.dsh/profiles/node_modules/@dsh-local`;
const PLUGIN_RUNTIME = /(^|\/)last-mount\.json$/;
const PLUGIN_STALE = /(^|\/)(gate-v4\.js|index\.js\.v\d-bak-|rules\.json\.bak|.*\.bak-)/;

function walkFiles(root, rel = '') {
  const out = [];
  let ents = [];
  try { ents = fs.readdirSync(`${root}${rel ? '/' + rel : ''}`, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walkFiles(root, r));
    else out.push(r);
  }
  return out;
}

function pluginStatus() {
  const files = [];
  for (const rel of walkFiles(PLUGIN_SRC)) {
    if (PLUGIN_RUNTIME.test(rel) || PLUGIN_STALE.test(rel)) continue;
    const src = shaFile(`${PLUGIN_SRC}/${rel}`);
    const bPath = `${PLUGIN_BUNDLE}/${rel}`;
    const aPath = `${PLUGIN_ACTIVE}/${rel}`;
    const bundle = fs.existsSync(bPath) ? shaFile(bPath) : null;
    const active = fs.existsSync(aPath) ? shaFile(aPath) : null;
    files.push({ rel, source: src, bundle, active, ok: bundle === src && active === src });
  }
  const stale = [];
  for (const [where, root] of [['source', PLUGIN_SRC], ['bundle', PLUGIN_BUNDLE], ['active', PLUGIN_ACTIVE]]) {
    for (const rel of walkFiles(root)) if (PLUGIN_STALE.test(rel) && !PLUGIN_RUNTIME.test(rel)) stale.push({ where, rel });
  }
  return { files, stale };
}

const UI_PLUGIN_SRC = `${KIT}/plugin-tools-ui`;
const UI_PLUGIN_DST = `${HOME}/.dsh/profiles/web/node_modules/@local/n2v-tools-ui`;
const UI_PATCH = `${KIT}/packages/n2v-kit/cordis.patch.yml`;
const UI_FILES = ['package.json', 'index.js', 'client.js', 'cordis.patch.yml', 'icon.svg'];

function uiPluginStatus() {
  const files = UI_FILES.map((file) => {
    const s = `${UI_PLUGIN_SRC}/${file}`;
    const d = `${UI_PLUGIN_DST}/${file}`;
    return { file, source: fs.existsSync(s) ? shaFile(s) : null, deployed: fs.existsSync(d) ? shaFile(d) : null };
  });
  let patch = false;
  try { patch = fs.readFileSync(UI_PATCH, 'utf8').includes('id: n2v-tools-ui'); } catch { }
  return { files, patch, dst: UI_PLUGIN_DST, patchFile: UI_PATCH };
}

function ensureUiPatch() {
  let t = fs.readFileSync(UI_PATCH, 'utf8');
  if (t.includes('id: n2v-tools-ui')) return 'present';
  const anchor = "    - id: confirm-panel-client\n      name: '@dsh-local/confirm-panel-client'";
  if (t.includes(anchor)) {
    t = t.replace(anchor, anchor + "\n    - id: n2v-tools-ui\n      name: '@local/n2v-tools-ui'");
    fs.writeFileSync(UI_PATCH, t);
    return 'patched';
  }
  t += "\n- insert:\n    - id: n2v-tools-ui\n      name: '@local/n2v-tools-ui'\n";
  fs.writeFileSync(UI_PATCH, t);
  return 'appended';
}

function uiPluginCmd(sub, extra) {
  const go = extra.includes('--go');
  const st = uiPluginStatus();
  const drift = st.files.filter((f) => f.source !== f.deployed);
  if (sub === 'status' || sub === 'check') {
    console.log('\n=== ui-plugin: n2v-tools-ui（工具管理器 + 技能宫殿）===');
    for (const f of st.files) console.log(`  ${f.file.padEnd(18)} src=${f.source || 'MISSING'} dst=${f.deployed || 'MISSING'} ${f.source === f.deployed ? 'ok' : 'DRIFT'}`);
    console.log(`  patch row: ${st.patch ? 'present' : 'MISSING'}  (${st.patchFile})`);
    if (sub === 'check') process.exit(drift.length || !st.patch ? 1 : 0);
    return;
  }
  if (sub === 'sync') {
    if (!go) { console.log(`would copy ${UI_PLUGIN_SRC} -> ${UI_PLUGIN_DST} (add --go)`); return; }
    fs.mkdirSync(UI_PLUGIN_DST, { recursive: true });
    for (const f of UI_FILES) {
      const s = `${UI_PLUGIN_SRC}/${f}`;
      if (fs.existsSync(s)) fs.copyFileSync(s, `${UI_PLUGIN_DST}/${f}`);
    }
    console.log(`copied -> ${UI_PLUGIN_DST}`);
    console.log(`patch row: ${ensureUiPatch()}`);
    return;
  }
  console.log('usage: node kit.mjs ui-plugin status|check|sync [--go]');
}

function pluginsCmd(sub, extra) {  const st = pluginStatus();
  if (sub === 'status' || sub === 'check') {
    if (process.argv.includes('--json')) { console.log(JSON.stringify(st, null, 2)); }
    else {
      console.log('\n=== plugins ===');
      console.log('FILE'.padEnd(44), 'SRC', 'BUNDLE', 'ACTIVE', 'VERDICT');
      for (const f of st.files) {
        console.log(f.rel.padEnd(44), f.source, f.bundle || 'MISSING', f.active || 'MISSING', f.ok ? 'ok' : 'DRIFT');
      }
      console.log(`\nstale (待归档): ${st.stale.length}`);
      for (const s of st.stale) console.log(`  ${s.where}: ${s.rel}`);
    }
    if (sub === 'check') process.exit(st.files.some((f) => !f.ok) || st.stale.length ? 1 : 0);
    return;
  }
  if (sub === 'sync') {
    syncCmd(['--go', '--dir', 'kit2proj', '--only', 'plugins']).then((code) => {
      console.log(`sync plugins exit=${code}`);
      pluginsCmd('status');
      process.exit(code);
    });
    return;
  }
  if (sub === 'clean') {
    const go = extra.includes('--go');
    if (!st.stale.length) { console.log('no stale plugin files'); return; }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    console.log(`stale files: ${st.stale.length} ${go ? '(moving)' : '(dry-run; add --go)'}`);
    for (const s of st.stale) {
      const root = s.where === 'source' ? PLUGIN_SRC : s.where === 'bundle' ? PLUGIN_BUNDLE : PLUGIN_ACTIVE;
      const from = `${root}/${s.rel}`;
      const to = `${KIT}/_legacy/plugins/${stamp}/${s.where}/${s.rel}`;
      console.log(`  ${go ? 'move' : 'would move'} ${s.where}:${s.rel}`);
      if (go && fs.existsSync(from)) {
        fs.mkdirSync(path.dirname(to), { recursive: true });
        try { fs.renameSync(from, to); }
        catch (e) {
          if (e.code !== 'EXDEV') throw e;
          fs.copyFileSync(from, to);
          fs.unlinkSync(from);
        }
      }
    }
    return;
  }
  console.log('usage: node kit.mjs plugins status|check|sync|clean [--go]');
}

async function doctor() {
  console.log('\n=== doctor ===');
  await status();
  console.log('\n--- sync (check + prune report) ---');
  const code = await syncCmd(['--check', '--prune']);
  console.log(`sync --check --prune exit=${code}`);
  console.log('\n--- duplicate workbench templates ---');
  const a = `${KIT}/chain/_workbench/workbench.template.html`;
  const b = `${KIT}/skills/novel-to-video/templates/workbench.template.html`;
  try {
    const ha = fs.readFileSync(a, 'utf8'), hb = fs.readFileSync(b, 'utf8');
    console.log(`chain vs skills template: ${ha === hb ? 'identical' : 'DIFF (unify needed)'}`);
  } catch (e) { console.log(`template check failed: ${e.message}`); }
  console.log('\n--- per-project _workbench (chain 只同步一个项目的老问题) ---');
  try {
    const kitB = `${KIT}/chain/_workbench/build-workbench.mjs`;
    const kitT = `${KIT}/chain/_workbench/workbench.template.html`;
    const projRoot = n2vRoot('projects');
    for (const name of fs.readdirSync(projRoot)) {
      if (name.startsWith('.')) continue;
      const dir = `${projRoot}/${name}`;
      try { if (!fs.statSync(dir).isDirectory()) continue; } catch { continue; }
      const b = `${dir}/_workbench/build-workbench.mjs`;
      const t = `${dir}/_workbench/workbench.template.html`;
      const bState = !fs.existsSync(b) ? 'missing' : (shaFile(b) === shaFile(kitB) ? 'ok' : 'STALE');
      const tState = !fs.existsSync(t) ? 'missing' : (shaFile(t) === shaFile(kitT) ? 'ok' : 'STALE');
      console.log(`  builder=${bState.padEnd(7)} template=${tState.padEnd(7)}  ${name}`);
    }
  } catch (e) { console.log(`  per-project check failed: ${e.message}`); }
  console.log('\n--- plugins ---');
  try {
    const ps = pluginStatus();
    const bad = ps.files.filter((f) => !f.ok);
    console.log(`files=${ps.files.length}  drift=${bad.length}  stale=${ps.stale.length}`);
    for (const f of bad.slice(0, 12)) console.log(`  DRIFT ${f.rel} (bundle=${f.bundle || 'MISSING'} active=${f.active || 'MISSING'})`);
    for (const s of ps.stale.slice(0, 12)) console.log(`  STALE ${s.where}: ${s.rel}`);
  } catch (e) { console.log(`  plugin check failed: ${e.message}`); }
  console.log('\n--- ui-plugin (sidebar 工具管理器) ---');
  try {
    const us = uiPluginStatus();
    const ud = us.files.filter((f) => f.source !== f.deployed);
    console.log(`files=${us.files.length}  drift=${ud.length}  patch=${us.patch ? 'present' : 'MISSING'}`);
    for (const f of ud) console.log(`  DRIFT ${f.file} src=${f.source || 'MISSING'} dst=${f.deployed || 'MISSING'}`);
  } catch (e) { console.log(`  ui-plugin check failed: ${e.message}`); }
  console.log('\n--- features (统一开关) ---');
  try {
    const f = (await import('./shared/features.mjs')).readFeatures();
    console.log(Object.entries(f).map(([k, v]) => `${k}=${v ? 'on' : 'off'}`).join('  '));
  } catch (e) { console.log(`  features check failed: ${e.message}`); }
  console.log('\n--- shortcuts ---');
  for (const [n] of SHORTCUTS) for (const p of shortcutPaths(n)) console.log(`${fs.existsSync(p) ? 'ok' : 'MISSING'}  ${p}`);
  console.log('\n--- stale launchers (entry count, not auto-deleted) ---');
  const legacy = ['run-workbench.cmd', 'run-stv-server.cmd', 'run-watchdog.cmd', 'ensure-services.cmd', 'ensure-watchdog.cmd', 'start-workbench-escaped.ps1', 'start-watchdog-escaped.ps1', 'n2v-launcher.cmd', '启动工坊.cmd'];
  for (const f of legacy) { const p = `${LOGDIR}/${f}`; if (fs.existsSync(p)) console.log(`  legacy: ${f}`); }
}

async function watchLoop(restart) {
  ensureRun();
  const log = (m) => { const line = `[${new Date().toISOString()}] ${m}`; console.log(line); try { fs.appendFileSync(`${RUN}/monitor.log`, line + '\n'); } catch { } };
  log(`monitor start (restart=${!!restart})`);
  let last = {};
  for (;;) {
    for (const n of ['workbench', 'workshop', 'comfy']) {
      const s = await statusOne(SERVICES[n]);
      if (last[n] !== s.verdict) log(`${n}: ${last[n] || '?'} -> ${s.verdict}`);
      last[n] = s.verdict;
      if (restart && s.verdict === 'DOWN') { log(`restart ${n}`); await startOne(n).catch((e) => log(`restart failed: ${e.message}`)); }
    }
    await sleep(30000);
  }
}

function help() {
  console.log(`n2v kit — unified tool entry
  node kit.mjs status
  node kit.mjs start|stop|restart [workbench|workshop|comfy|monitor|watchdog|comfywatch|manager|all]
  node kit.mjs open [workbench|workshop]
  node kit.mjs logs [name] [lines]
  node kit.mjs sync [--check | --go --dir ... --only ...]
  node kit.mjs workbench-sync [name|--all]
  node kit.mjs plugins status|check|sync|clean [--go]
  node kit.mjs ui-plugin status|check|sync [--go]
  node kit.mjs doctor
  node kit.mjs shortcuts [--check]
  node kit.mjs watch [--loop] [--restart]
  # watchdog = 只续跑（--no-heal）；comfywatch = 只自愈 ComfyUI/工坊（不续跑）
`);
}

const [cmd, ...rest] = process.argv.slice(2);
const pick = (a) => (a && a !== 'all' && !a.startsWith('--')) ? [a] : svcNames();

try {
  if (cmd === 'status') await status(pick(rest[0]));
  else if (cmd === 'start') { for (const n of pick(rest[0])) await startOne(n); await status(pick(rest[0])); }
  else if (cmd === 'stop') { for (const n of pick(rest[0])) await stopOne(n); await status(pick(rest[0])); }
  else if (cmd === 'restart') { for (const n of pick(rest[0])) { await stopOne(n); await startOne(n); } await status(pick(rest[0])); }
  else if (cmd === 'open') { const n = rest[0] || 'workbench'; await openService(n); }
  else if (cmd === 'logs') { const n = rest[0] || 'workbench'; tail(SERVICES[n]?.log || `${RUN}/monitor.log`, Number(rest[1] || 40)); }
  else if (cmd === 'sync') { process.exit(await syncCmd(rest)); }
  else if (cmd === 'workbench-sync') { workbenchSync(rest[0] || '--all'); }
  else if (cmd === 'plugins') { pluginsCmd(rest[0] || 'status', rest); }
  else if (cmd === 'ui-plugin') { uiPluginCmd(rest[0] || 'status', rest); }
  else if (cmd === 'doctor') { await doctor(); }
  else if (cmd === 'shortcuts') {
    ensureVbs();
    if (rest[0] === '--check') {
      for (const [n, a] of SHORTCUTS) for (const p of shortcutPaths(n)) console.log(`${fs.existsSync(p) ? 'ok' : 'MISSING'}  ${p}  →  ${a}`);
    } else {
      for (const [n, a] of SHORTCUTS) for (const p of shortcutPaths(n)) console.log(`${makeShortcut(n, a, ICON, p) ? 'ok' : 'FAIL'}  ${p}`);
    }
  }
  else if (cmd === 'watch') {
    if (rest.includes('--loop') || rest.includes('--daemon')) await watchLoop(rest.includes('--restart'));
    else console.log('watch: pass --loop to run (or start monitor)');
  }
  else { help(); }
} catch (e) {
  console.error(`ERROR: ${e.message}`);
  process.exit(1);
}

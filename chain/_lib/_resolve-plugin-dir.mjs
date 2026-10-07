#!/usr/bin/env node
/**
 * _resolve-plugin-dir.mjs —— **本地插件目录的唯一解析器**（gen30「切到 bundle」收尾，2026-10-07）
 *
 * ## 为什么必须共享这一份（不是"能抽出函数就抽"）
 * 4 个本地插件刚从「手工丢进 `%DSH_HOME%\profiles\node_modules\@dsh-local\`」
 * 切成**规范 bundle**（`D:\dsh\n2v-kit\packages\n2v-kit\plugins\`）。
 * 切换前 5 个门禁脚本各自**硬编码旧路径**：重启前它们恰好读对，重启后就有两种病：
 *   · **假红**：`last-mount.json` 写到 bundle 目录，旧文件 pid 变死 ⇒ 门禁说"没挂上"（其实挂上了）；
 *   · **假绿（更贵）**：门禁拿**旧拷贝**校验 rules.json ⇒ 看着绿，其实没在校验真的那份。
 * 🔴 本项目刚踩过「两套匹配逻辑必然漂移」的坑（`_stop-watchers.ps1` 与 `kit.ps1`）。
 *    所以解析顺序**只写在这一处**；门禁一律 `resolvePluginDir()`，不许各写各的。
 *
 * ## 解析顺序（第一条命中即返回）
 *   ① **环境变量覆盖**：`N2V_<NAME>_DIR`（例：`N2V_COSTGATE_DIR`）—— 测试 / 再搬家 / 回滚用。
 *      另外 `N2V_PLUGIN_BUNDLE_ROOT` / `N2V_PLUGIN_LEGACY_ROOT` 可整体改两个根（`DSH_HOME` 也可覆盖旧根）。
 *   ② **bundle 位置**（默认 `D:\dsh\n2v-kit\packages\n2v-kit\plugins\<name>`），
 *      但**只有它真是当前在用的那份**时才优先 —— 判据＝该目录的 `last-mount.json` 里
 *      `pid` 还是个**活着的进程**（插件在 `apply()` 时写自报）。
 *   ③ **旧位置**（默认 `%DSH_HOME%\profiles\node_modules\@dsh-local\<name>`），同样按"自报 pid 活着"判。
 *   ④ 两边都有、且都有活自报 ⇒ 取 bundle（切换后的方向），但**带一条 warn**（这种状态本身就是异常）。
 *   ⑤ 两边都没有活自报 ⇒ 取**存在的**那一边；两边都在 ⇒ 取 bundle（切换后的方向），也带 warn。
 *   ⑥ **两边都拿不到（或 env 指了个不存在的目录）⇒ 抛 PluginDirError**，
 *      消息里列出所有找过的路径。**绝不静默 fallback**（本项目元规则 5：
 *      「判据取不到事实源时必须报错，不许静默跳过」）。
 *
 * ## 为什么要判 pid 而不只看文件在不在
 * 本文件要回答的问题是"**当前这段 DSH 进程到底 import 了哪一份**"。文件存在 ≠ 在用：
 * 切换前 bundle 目录就已经在了（bootstrap 拷过去的），但它**还没生效**（要重启才挂）。
 * 真正能区分两态的证据只有自报里的 pid：`process.kill(pid, 0)` 还活着 ⇒ 那一份是被真进程挂过的。
 * 所以：**重启前**（旧位置 pid 活、bundle 无自报）⇒ 解析到旧位置，与今天行为一致；
 *       **重启后**（bundle pid 活、旧位置 pid 死）⇒ 解析到 bundle，不再假红。
 *
 * ## 不写自报的两个插件
 * `confirm-panel` / `confirm-panel-client` 从不写 `last-mount.json`（它们是 HTTP 面板，不是门控）。
 * ⇒ 它们**永远走 ⑤**：默认取 bundle。今天两份逐字节相同，取哪份结果一样；
 *   重启后 bundle 就是生效的那份 ⇒ 正是该校验的目标。
 *
 * ## 权威挂载表（`PLUGINS`）
 * 镜像 bundle 的 `cordis.patch.yml`（那里才是"加载器到底 import 哪个文件"的权威）。
 * 改这里必须同时改 bundle patch —— `_chk-patch-yaml.mjs` 会把两者**对起来核**（单一事实源 + 交叉核验）。
 *
 * ## 用法
 * 库：  import { resolvePluginDir } from './_lib/_resolve-plugin-dir.mjs'
 *       const R = resolvePluginDir('cost-gate', { need: ['rules.json'] })
 * CLI： node _lib/_resolve-plugin-dir.mjs                 # 四个插件逐个打印
 *       node _lib/_resolve-plugin-dir.mjs cost-gate --json
 *     取不到事实源 ⇒ **exit 2** 并打印找过的所有路径（这就是"明确报错"的样子）。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

// ── 两个"可以搬家"的位置（默认值＝本机现状；都能用环境变量改）───────────────────
export const BUNDLE_ROOT = process.env.N2V_PLUGIN_BUNDLE_ROOT
  || 'D:\\dsh\\n2v-kit\\packages\\n2v-kit\\plugins';
export const LEGACY_ROOT = process.env.N2V_PLUGIN_LEGACY_ROOT
  || path.join(process.env.DSH_HOME || 'C:\\Users\\Administrator\\.dsh',
    'profiles', 'node_modules', '@dsh-local');

// ── 权威挂载表：id 与"加载器要 import 的那个文件"（镜像 bundle 的 cordis.patch.yml）──
export const PLUGINS = {
  'cost-gate': {
    id: 'cost-gate',
    entry: 'gate-v5.js',                                   // 组合行指向的**文件级**路径（改名＝当场生效）
    mount: '@dsh-local/n2v-kit/plugins/cost-gate/gate-v5.js',
    selfReport: true,                                      // 在 apply() 里写 last-mount.json
  },
  'ask-gate': {
    id: 'ask-gate',
    entry: 'gate-v1.js',
    mount: '@dsh-local/n2v-kit/plugins/ask-gate/gate-v1.js',
    selfReport: true,
  },
  'confirm-panel': {
    id: 'confirm-panel-host',
    entry: 'index.js',
    mount: '@dsh-local/n2v-kit/plugins/confirm-panel/index.js',
    selfReport: false,
  },
  'confirm-panel-client': {
    id: 'confirm-panel-client',
    entry: 'lib/index.js',
    mount: '@dsh-local/n2v-kit/plugins/confirm-panel-client/lib/index.js',
    selfReport: false,
  },
};

/** 解析器的相对位置（同族脚本互核镜像时用；项目与 chain 两处同名同路径） */
export const SELF_REL = '_lib/_resolve-plugin-dir.mjs';

export class PluginDirError extends Error {
  constructor(message, facts) {
    super(message);
    this.name = 'PluginDirError';
    this.facts = facts === undefined ? null : facts;
  }
}

/** `cost-gate` → `N2V_COSTGATE_DIR` */
export function envVarFor(name) {
  return 'N2V_' + name.toUpperCase().replace(/[^A-Z0-9]/g, '') + '_DIR';
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch { return false }
}

/** 读一份挂载自报。live 的判据＝**写它的那个 pid 现在还活着**（死自报不算"在用"）。 */
function readMount(dir) {
  const file = path.join(dir, 'last-mount.json');
  const out = { file, exists: false, mount: null, pid: null, live: false, why: '文件不存在' };
  if (!fs.existsSync(file)) return out;
  out.exists = true;
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (error) { out.why = '读失败：' + String(error.message); return out }
  if (raw.trim() === '') { out.why = '文件是空的（0 字节或只有空白）'; return out }
  let doc;
  try { doc = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch (error) { out.why = '解析失败：' + String(error.message); return out }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) { out.why = '内容不是对象'; return out }
  out.mount = doc;
  out.pid = Number.isInteger(doc.pid) ? doc.pid : null;
  if (out.pid === null) { out.why = '自报里没有整数 pid'; return out }
  out.live = pidAlive(out.pid);
  out.why = out.live
    ? `自报 pid ${out.pid} 还活着`
    : `自报 pid ${out.pid} 已不在（多半是上一次 DSH 进程留下的死自报）`;
  return out;
}

/** 要求的文件一个都不能少；少一个就抛（否则门禁会拿"不存在的文件"去比，结论无意义） */
function ensureFiles(dir, need) {
  const missing = [];
  for (const rel of need) {
    if (!fs.existsSync(path.join(dir, rel))) missing.push(rel);
  }
  if (missing.length > 0) {
    throw new PluginDirError(
      `解析到 ${dir}，但里面缺必需文件：${missing.join('、')} ⇒ 不许静默降级（元规则 5）`,
      { dir, missing });
  }
}

function candidateList(name) {
  const list = [
    { where: 'bundle', dir: path.join(BUNDLE_ROOT, name) },
    { where: 'legacy', dir: path.join(LEGACY_ROOT, name) },
  ];
  for (const c of list) {
    c.exists = fs.existsSync(c.dir);
    c.mount = c.exists ? readMount(c.dir) : null;
    c.live = c.mount !== null && c.mount.live === true;
  }
  return list;
}

function shortCands(cands) {
  return cands.map((c) => {
    const st = c.exists ? (c.live ? '在位·自报活着' : '在位·无活自报') : '不存在';
    return `${c.where}=${st}`;
  }).join(' / ');
}

/**
 * 解析某个插件**当前在用的**目录。
 * @param {string} name  PLUGINS 的键（cost-gate / ask-gate / confirm-panel / confirm-panel-client）
 * @param {{need?: string[]}} [opts] need＝必须存在的相对文件；缺省＝该插件的挂载入口文件
 * @returns {{name:string,dir:string,source:string,reason:string,warn:string|null,entry:string|null,candidates:object[]}}
 * @throws {PluginDirError} 两边都拿不到，或 env 指了不存在的目录 / 缺必需文件
 */
export function resolvePluginDir(name, opts = {}) {
  const spec = PLUGINS[name];
  if (spec === undefined) {
    throw new PluginDirError(`未知插件名 "${name}"（已知：${Object.keys(PLUGINS).join('、')}）`);
  }
  const need = opts.need === undefined ? [spec.entry] : opts.need;
  const envVar = envVarFor(name);
  const cands = candidateList(name);
  const found = cands.filter((c) => c.exists);

  // ① env 覆盖：显式指定就照办（但要它真的在）——测试 / 回滚 / 再搬家
  const raw = process.env[envVar];
  if (raw !== undefined && String(raw).trim() !== '') {
    const dir = path.resolve(String(raw).trim());
    if (!fs.existsSync(dir)) {
      throw new PluginDirError(
        `环境变量 ${envVar} 指向的目录不存在：${dir}\n` + candidatePaths(cands),
        { envVar, dir, candidates: cands });
    }
    ensureFiles(dir, need);
    return mk(name, spec, dir, 'env', `${envVar} 显式指定（覆盖自动判据：测试 / 回滚 / 再搬家）`, null, cands);
  }

  // ⑥ 两边都没有
  if (found.length === 0) {
    throw new PluginDirError(
      `插件 ${name} **两个位置都找不到** ⇒ 无法判定事实源（元规则 5：不许静默跳过）\n`
      + candidatePaths(cands)
      + `\n  可用 ${envVar} 显式指定目录。`,
      { name, candidates: cands });
  }

  const live = found.filter((c) => c.live);
  if (live.length === 1) {
    const c = live[0];
    ensureFiles(c.dir, need);
    return mk(name, spec, c.dir, `${c.where}-live`,
      `${c.where} 位置的自报显示它正被一个活着的进程挂着（${c.mount.why}）⇒ 这一份就是当前在用的`,
      null, cands);
  }
  if (live.length === 2) {
    const b = live.find((c) => c.where === 'bundle');
    ensureFiles(b.dir, need);
    return mk(name, spec, b.dir, 'bundle-live',
      `两个位置的自报**都**指向活着的进程（bundle pid ${b.mount.pid} / legacy pid ${live.find((c) => c.where === 'legacy').mount.pid}）`
      + ` ⇒ 按"切换后"方向取 bundle`,
      '两边都有活自报：正常只可能有一边（切换前＝旧位置活、切换后＝bundle 活）。'
      + '若你刚做过手工自测，请确认是不是自己放进去的；否则说明挂载状态本身可疑。',
      cands);
  }
  // ⑤ 都没有活自报：取存在的那一边（bundle 优先），但要说清"这是默认方向，不是活证据"
  const pick = found[0];
  ensureFiles(pick.dir, need);
  return mk(name, spec, pick.dir, `${pick.where}-default`,
    `两个位置都没有活的自报 ⇒ 取存在的 ${pick.where} 位置（按"切换后"方向默认；这是方向，不是活证据）`,
    `没有活自报：${shortCands(cands)}。若这是刚重启完的状态，`
    + `说明这份插件**没写出自报**（可能没挂上 / 被禁用）—— 需要时用 _chk-costgate-mount.mjs 判"到底挂没挂"。`,
    cands);
}

function candidatePaths(cands) {
  return cands.map((c) => `    · ${c.where}：${c.dir}　[${c.exists ? '存在' : '不存在'}]`).join('\n');
}

function mk(name, spec, dir, source, reason, warn, cands) {
  return {
    name,
    dir,
    source,
    reason,
    warn: warn === undefined ? null : warn,
    entry: spec.entry === null || spec.entry === undefined ? null : path.join(dir, spec.entry),
    mountId: spec.id,
    mountName: spec.mount,
    candidates: cands.map((c) => ({
      where: c.where,
      dir: c.dir,
      exists: c.exists,
      live: c.live,
      pid: c.mount === null ? null : c.mount.pid,
      why: c.mount === null ? '目录不存在' : c.mount.why,
    })),
  };
}

/** 一行"事实源"说明（每个门禁都必须打印它 —— 这正是"读的是哪一份"的可见证据） */
export function describeDir(r) {
  const lines = [
    `事实源：${r.dir}`,
    `  判据：${r.source} —— ${r.reason}`,
    `  · ${shortCands(r.candidates.map((c) => ({ where: c.where, exists: c.exists, live: c.live })))}`,
  ];
  if (r.warn !== null) lines.push(`  ⚠️ ${r.warn}`);
  return lines.join('\n');
}

/** 文件的客观事实（大小/mtime/sha256）—— 用来证明"读的到底是哪一份"，不靠感觉 */
export function fileFacts(file) {
  const out = { file, exists: false, size: null, mtime: null, sha256: null };
  if (!fs.existsSync(file)) return out;
  const st = fs.statSync(file);
  out.exists = true;
  out.size = st.size;
  out.mtime = st.mtime.toISOString();
  out.sha256 = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  return out;
}

/** 解析失败时的统一处理：**打印全部找过的路径**并非零退出（不许静默 fallback） */
export function failFast(error, tag) {
  const head = `❌ ${tag === undefined ? '插件目录解析失败' : tag}`;
  if (error instanceof PluginDirError) {
    console.error(`${head}：${error.message}`);
  } else {
    console.error(`${head}：${String(error && error.stack ? error.stack : error)}`);
  }
  process.exit(2);
}

// ── CLI：手工核 + 反向自测都靠它 ────────────────────────────────────────────────
const invokedAsScript = process.argv[1] !== undefined
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (invokedAsScript) {
  const args = process.argv.slice(2).filter((a) => a !== '--json');
  const JSON_ONLY = process.argv.includes('--json');
  const names = args.length > 0 ? args : Object.keys(PLUGINS);
  const rows = [];
  let bad = 0;
  for (const n of names) {
    try {
      const r = resolvePluginDir(n);
      rows.push({ ok: true, name: n, dir: r.dir, source: r.source, reason: r.reason, warn: r.warn, entry: r.entry });
      if (!JSON_ONLY) {
        console.log(`✅ ${n} ⇒ ${r.dir}`);
        console.log(`     ${r.source} —— ${r.reason}`);
        if (r.warn !== null) console.log(`     ⚠️ ${r.warn}`);
      }
    } catch (error) {
      bad++;
      rows.push({ ok: false, name: n, error: String(error.message) });
      if (!JSON_ONLY) console.log(`❌ ${n}：${error.message}`);
    }
  }
  if (JSON_ONLY) console.log(JSON.stringify({ bundleRoot: BUNDLE_ROOT, legacyRoot: LEGACY_ROOT, rows }, null, 2));
  if (bad > 0) {
    if (!JSON_ONLY) console.log(`\n${bad}/${names.length} 个插件取不到事实源 ⇒ exit 2（这是有意的硬报错，不是"没找到就跳过"）`);
    process.exit(2);
  }
  if (!JSON_ONLY) console.log(`\n${names.length}/${names.length} 个插件都解析到事实源。`);
  process.exit(0);
}

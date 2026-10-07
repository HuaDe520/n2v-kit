// _chk-patch-yaml.mjs —— 核验"两层组合"在切换后仍然自洽（gen30 切换后重写，2026-10-07）
//
// ## 切换前后的判据**必须反过来**（这就是本次重写的原因）
//   切换前：profile patch 的 insert 里**有** 4 行（confirm-panel ×2 / cost-gate / ask-gate）；
//   切换后：那 4 行**已被注释**，改由 bundle 层（`packages/n2v-kit/cordis.patch.yml`）提供。
//   ⚠️ 旧判据写的是"rows[2] 必须等于 cost-gate 那一行"⇒ 现在**必然红**，而它红得没有信息量
//      （元规则 4：假红会让人学会忽略这道门）。所以判据跟着状态一起翻。
//
// ## 现在查什么（每一条都对应一类真事故）
//   ① 两层都解析得开（YAML 坏了 = 加载器起不来）
//   ② profile 层**不许**再留 4 个插件的活动行 ⇒ 否则**双挂**（同一插件两份代码同时拦工具）
//   ③ bundle 层的 insert 行与共享解析器里的**权威挂载表**逐条对齐 ⇒ 这是"两套名单必然漂移"的机检
//      （权威表在 `_lib/_resolve-plugin-dir.mjs` 的 `PLUGINS`；改了 patch 不改表、或反过来，这里都报）
//   ④ 4 个插件的**入口文件真的在磁盘上**（按解析器判定的那一份，不是想当然的那一份）
//   ⑤ 入口能编译/能 import（host 侧要默认导出带 apply；浏览器半边只做语法编译）
// 跑法：node _chk-patch-yaml.mjs
import { createRequire } from 'node:module'
import { readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import vm from 'node:vm'
import { PLUGINS, BUNDLE_ROOT, LEGACY_ROOT, resolvePluginDir, describeDir, failFast } from './_lib/_resolve-plugin-dir.mjs'

// yaml 模块从 DSH 自己的依赖里借（本项目没有 node_modules）；可用 N2V_DSH_PKG 覆盖
const DSH = process.env.N2V_DSH_PKG || 'C:/Users/Administrator/AppData/Roaming/npm/node_modules/@deepseek-ai/dsh/package.json'
const require = createRequire('file:///' + DSH)
const YAML = require('yaml')

const DSH_HOME = process.env.DSH_HOME || 'C:\\Users\\Administrator\\.dsh'
const PROFILE_PATCH = path.join(DSH_HOME, 'profiles', 'web', 'cordis.patch.yml')
const BUNDLE_PATCH = path.resolve(BUNDLE_ROOT, '..', 'cordis.patch.yml')
const LEGACY_NAMES = Object.keys(PLUGINS).map((n) => `@dsh-local/${n}`)

const results = []
function check(name, ok, extra) {
  results.push({ name, ok })
  console.log(`${ok ? '✅' : '❌'} ${name}${extra === undefined ? '' : ' — ' + extra}`)
}
// note ＝ 只说明、不进结论（避免"假红会让人忽略这道门"）
function note(text) { console.log(`  ℹ️  ${text}`) }

console.log('=== 两层组合核验 ===')
console.log(`  profile 层：${PROFILE_PATCH}`)
console.log(`  bundle  层：${BUNDLE_PATCH}`)
console.log(`  旧位置（回滚用）：${LEGACY_ROOT}`)

// ── ① profile 层：能解析 + 不许再留活动行 ──────────────────────────────────────
let prof
try {
  prof = YAML.parse(readFileSync(PROFILE_PATCH, 'utf8'))
  check('profile cordis.patch.yml 解析成功', true)
} catch (error) {
  check('profile cordis.patch.yml 解析成功', false, String(error.message))
  process.exitCode = 1
}
let activeLegacy = []
if (Array.isArray(prof)) {
  check('profile 顶层是数组（patch 条目列表）', true, `条目数=${prof.length}`)
  const rows = []
  for (const e of prof) if (Array.isArray(e?.insert)) rows.push(...e.insert)
  check('profile 每一行都有 id 与 name', rows.every((r) => typeof r?.id === 'string' && typeof r?.name === 'string'), `${rows.length} 行`)
  activeLegacy = rows.filter((r) => LEGACY_NAMES.includes(String(r?.name)) || String(r?.name ?? '').includes('@dsh-local/cost-gate') || String(r?.name ?? '').includes('@dsh-local/ask-gate'))
  check('profile 层**没有** 4 个插件的活动挂载行（有＝双挂：同一插件两份代码同时拦工具）',
    activeLegacy.length === 0, activeLegacy.length === 0 ? '一条都没有（全交给 bundle 层）' : JSON.stringify(activeLegacy))
} else {
  check('profile 顶层是数组（patch 条目列表）', false, typeof prof)
}
// 回滚路径：旧的 4 行应当还以注释形式躺着（只是提示，不算失败 —— 切换验证完删掉它们也是合理的）
try {
  const raw = readFileSync(PROFILE_PATCH, 'utf8')
  const kept = LEGACY_NAMES.filter((n) => raw.includes(`# [gen30 切到 bundle] - id: ${n.replace('@dsh-local/', '')}`)
    || raw.includes(n))
  note(kept.length === 4
    ? '回滚路径在：旧的 4 行以注释形式保留（`_t30-switch-bundle.mjs --rollback` 可用）'
    : `回滚注释只找到 ${kept.length}/4 条（若你是**有意**清理的，忽略本行）`)
} catch (error) { note('读 profile patch 原文失败：' + String(error.message)) }

// ── ② bundle 层：与权威挂载表逐条对齐 ────────────────────────────────────────
let bun = null
try {
  bun = YAML.parse(readFileSync(BUNDLE_PATCH, 'utf8'))
  check('bundle cordis.patch.yml 解析成功', true)
} catch (error) {
  check('bundle cordis.patch.yml 解析成功', false, String(error.message))
}
const want = Object.keys(PLUGINS).map((n) => ({ id: PLUGINS[n].id, name: PLUGINS[n].mount }))
  .sort((a, b) => a.id.localeCompare(b.id))
if (bun !== null) {
  const rows = []
  for (const e of (Array.isArray(bun) ? bun : [])) if (Array.isArray(e?.insert)) rows.push(...e.insert)
  const got = rows.map((r) => ({ id: String(r?.id), name: String(r?.name) })).sort((a, b) => a.id.localeCompare(b.id))
  const same = JSON.stringify(got) === JSON.stringify(want)
  check('bundle 层的挂载行与共享解析器的权威表**逐条一致**（防"两套名单漂移"）', same,
    same ? got.map((r) => r.id).join(',') : `patch=${JSON.stringify(got)}\n     权威表=${JSON.stringify(want)}`)
}

// ── ③ 入口文件真的在磁盘上（按解析器判定的那一份）+ 能编译/import ──────────────
const resolved = {}
for (const name of Object.keys(PLUGINS)) {
  try {
    const r = resolvePluginDir(name, { need: [PLUGINS[name].entry] })
    resolved[name] = r
    check(`入口在位：${name}/${PLUGINS[name].entry}`, existsSync(r.entry), r.entry)
    note(describeDir(r).split('\n').join('\n      '))
  } catch (error) {
    check(`入口在位：${name}/${PLUGINS[name].entry}`, false, String(error.message))
  }
}
// host 侧门控：能 import 且默认导出带 apply
for (const name of ['cost-gate', 'ask-gate']) {
  if (resolved[name] === undefined) continue
  try {
    const mod = await import('file:///' + resolved[name].entry.replace(/\\/g, '/'))
    check(`${name} 入口可 import 且默认导出带 apply()`,
      typeof mod.default === 'object' && typeof mod.default.apply === 'function',
      `${mod.default?.name} keys=${Object.keys(mod.default ?? {}).join(',')}`)
  } catch (error) {
    check(`${name} 入口可 import 且默认导出带 apply()`, false, String(error.message).slice(0, 200))
  }
}
// 面板两半边：host 是 ESM、浏览器半边是经典脚本 ⇒ 各自只做语法编译（不 import，免得有副作用）
if (resolved['confirm-panel'] !== undefined) {
  try {
    execFileSync(process.execPath, ['--check', '--input-type=module'], { input: readFileSync(resolved['confirm-panel'].entry, 'utf8') })
    check('confirm-panel host 入口 ESM 语法通过', true)
  } catch (error) {
    check('confirm-panel host 入口 ESM 语法通过', false, String(error.stderr || error.message).slice(0, 200))
  }
}
if (resolved['confirm-panel-client'] !== undefined) {
  const client = path.join(resolved['confirm-panel-client'].dir, 'lib', 'client.js')
  try {
    new vm.Script(readFileSync(client, 'utf8'), { filename: 'confirm-panel-client/lib/client.js' })
    check('confirm-panel-client 浏览器半边可编译', true)
  } catch (error) {
    check('confirm-panel-client 浏览器半边可编译', false, String(error.message).slice(0, 200))
  }
}

const failed = results.filter((r) => !r.ok)
console.log(`\n结果：${results.length - failed.length}/${results.length} 通过`)
if (failed.length > 0) {
  console.log('失败项：' + failed.map((r) => r.name).join(' ｜ '))
  process.exitCode = 1
}

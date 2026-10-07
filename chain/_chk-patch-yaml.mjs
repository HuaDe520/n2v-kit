// _chk-patch-yaml.mjs —— 核验 %DSH_HOME%\profiles\web\cordis.patch.yml 能被解析成
// 加载器要的 patch 结构，且「只加了一行」：现有 confirm-panel 两行原样保留。
// 跑法：node _chk-patch-yaml.mjs
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'

const DSH = 'C:/Users/Administrator/AppData/Roaming/npm/node_modules/@deepseek-ai/dsh/package.json'
const require = createRequire('file:///' + DSH)
const YAML = require('yaml')

const PATCH = 'C:\\Users\\Administrator\\.dsh\\profiles\\web\\cordis.patch.yml'
const EXPECT_KEEP = [
  { id: 'confirm-panel-host', name: '@dsh-local/confirm-panel' },
  { id: 'confirm-panel-client', name: '@dsh-local/confirm-panel-client' },
]
const EXPECT_NEW = { id: 'cost-gate', name: '@dsh-local/cost-gate/gate-v4.js' }

const results = []
function check(name, ok, extra) {
  results.push({ name, ok })
  console.log(`${ok ? '✅' : '❌'} ${name}${extra === undefined ? '' : ' — ' + extra}`)
}

let doc
try {
  doc = YAML.parse(readFileSync(PATCH, 'utf8'))
  check('cordis.patch.yml 解析成功', true)
} catch (error) {
  check('cordis.patch.yml 解析成功', false, String(error.message))
  process.exitCode = 1
}

if (Array.isArray(doc)) {
  check('顶层是数组（patch 条目列表）', true, `条目数=${doc.length}`)
  check('第一条是 insert 列表', Array.isArray(doc[0]?.insert), `keys=${Object.keys(doc[0] ?? {}).join(',')}`)
  const rows = doc[0]?.insert ?? []
  check('现有 confirm-panel 两行原样保留（只加行、没动它们）',
    JSON.stringify(rows.slice(0, 2)) === JSON.stringify(EXPECT_KEEP),
    JSON.stringify(rows.slice(0, 2)))
  check('新增 cost-gate 一行', JSON.stringify(rows[2]) === JSON.stringify(EXPECT_NEW), JSON.stringify(rows[2]))
  check('每一行都有 id 与 name', rows.every(r => typeof r.id === 'string' && typeof r.name === 'string'))
} else {
  check('顶层是数组（patch 条目列表）', false, typeof doc)
}

// 包与入口就位
const PKG = 'C:\\Users\\Administrator\\.dsh\\profiles\\node_modules\\@dsh-local\\cost-gate'
const pkg = JSON.parse(readFileSync(PKG + '\\package.json', 'utf8'))
check('包 package.json：name/type/main 正确',
  pkg.name === '@dsh-local/cost-gate' && pkg.type === 'module' && pkg.main === './index.js',
  `${pkg.name} type=${pkg.type} main=${pkg.main}`)
const mod = await import('file:///' + PKG.replace(/\\/g, '/') + '/index.js')
check('index.js 是 ESM 且默认导出插件对象',
  typeof mod.default === 'object' && typeof mod.default.apply === 'function',
  `keys=${Object.keys(mod.default).join(',')}`)

const failed = results.filter(r => !r.ok)
console.log(`\n结果：${results.length - failed.length}/${results.length} 通过`)
if (failed.length > 0) process.exitCode = 1

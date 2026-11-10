#!/usr/bin/env node
/**
 * user-quotes / verify.mjs —— 重启后一键验收（把"猜"变成一条命令）
 *
 *   node verify.mjs [项目目录]
 *
 * 依次检查：① /user-quotes 路由是否活着 ② 侧栏入口描述是否下发 ③ 台账门禁 ④ 自测 ⑤ 块是否稳定
 * 退出码：0 全通；1 有失败项。
 *
 * 维护须知（写在这里，避免下一个人再踩）：
 *   在线配置读的是 %DSH_HOME%/profiles/web/cordis.patch.yml —— 不是 bundle 自己的 cordis.patch.yml。
 *   只改 kit 的 bundle 补丁，新行不会进运行时（现象：路由 404、无图标、无报错）。
 *   要么改 profile 补丁，要么用 plugin_manager 重新 install_bundle 让合成器重写。
 */
import { execFileSync } from 'node:child_process'
import path from 'node:path'

const PROJECT = process.argv[2] || 'D:\\dsh\\n2v-projects\\高武万族我在模拟中飞升未来'
const BASE = 'http://127.0.0.1:3080'
const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
let fails = 0
const ok = (m) => console.log('PASS ' + m)
const bad = (m) => { fails++; console.log('FAIL ' + m) }

/* ① 路由 */
let state = null
try {
  const r = await fetch(BASE + '/user-quotes?op=state')
  const t = await r.text()
  if (r.status === 200) { state = JSON.parse(t); ok('路由 /user-quotes 存活（200）') }
  else bad(`路由 /user-quotes 返回 ${r.status}：先确认 profile 补丁里有 user-quotes 两行，且重启过`)
} catch (e) {
  bad('路由不可达：' + e.message)
}

/* ② 侧栏入口描述 */
if (state) {
  if (state.ok && state.sidebar && state.sidebar.id === 'user-quotes') ok('侧栏入口描述下发（id=user-quotes，visible=' + state.sidebar.visible + '）')
  else bad('入口描述缺失：' + JSON.stringify(state).slice(0, 160))
  if (state.stats) ok(`台账可读：open ${state.stats.open} / sealed ${state.stats.sealed} / profile ${state.stats.profile}`)
  else bad('stats 缺失')
}

/* ③ 门禁 ④ 自测 ⑤ 块稳定 */
const run = (args, label) => {
  try {
    const out = execFileSync(process.execPath, args, { encoding: 'utf8', cwd: HERE })
    if (/ALL PASS/.test(out)) ok(label)
    else bad(label + '：' + out.trim().split('\n').slice(-1)[0])
  } catch (e) {
    bad(label + '：' + String(e.stdout || e.message).slice(-160))
  }
}
run([path.join(HERE, '_chk-quotes.mjs'), '--project', PROJECT], '门禁 _chk-quotes ①~⑦')
run([path.join(HERE, 'selftest.mjs')], '自测 40 项')

console.log(`\n-- ${fails ? 'FAILED ' + fails : 'ALL PASS'}`)
process.exit(fails ? 1 : 0)

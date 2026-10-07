// verify-inplace.mjs — 就地确认回归自检（无头 Edge + CDP）
// 验证四件事：① 提交后**不整页刷新**（不跳回总览）② 意见就地显示且自动刷新后仍在（🆕 标记）
//             ③ 服务端真的落库（不再静默丢弃）④ 工作台意见同步进确认面板
// 用法：
//   node verify-inplace.mjs                       # 用内置 demo 项目自检（会临时写入并在结束时还原）
//   node verify-inplace.mjs <项目名> <绑定sessionId> [工作台URL基址]
// 前置：serve-workbench.mjs 在 8898 运行、DSH 3080 在运行、本机有 Edge。
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const PROJECT = process.argv[2] || 'demo-qingluan'
const SID = process.argv[3] || 'session-0e853b24-c7ce-47bc-8530-a019c5147f2e'
const BASE = process.argv[4] || 'http://127.0.0.1:8898'
const STATE = process.env.N2V_CONFIRM_STATE || 'D:\\dsh\\output\\confirm-state.json'
const ROOT = process.env.N2V_PROJECTS || 'D:\\dsh\\n2v-projects'
const CMT = '【自检】退回理由：脸太圆，与原著不符'
const EDGE = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].find((p) => fs.existsSync(p))
const PORT = 9340 + (process.pid % 40)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf-8').replace(/^\uFEFF/, ''))
const writeJson = (p, o) => fs.writeFileSync(p, JSON.stringify(o, null, 2), 'utf-8')

if (!EDGE) { console.error('找不到 msedge.exe'); process.exit(2) }
const bak = { state: fs.readFileSync(STATE, 'utf-8'), files: {} }
const logFile = path.join(ROOT, PROJECT, 'assets', 'review-log.md')
const logBak = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf-8') : null
const watch = [path.join(ROOT, PROJECT, 'assets')]
const manifestBaks = []
for (const dir of ['characters', 'scenes', 'props']) {
  const d = path.join(ROOT, PROJECT, 'assets', dir)
  if (!fs.existsSync(d)) continue
  for (const id of fs.readdirSync(d)) {
    const mf = path.join(d, id, 'manifest.json')
    if (fs.existsSync(mf)) manifestBaks.push([mf, fs.readFileSync(mf, 'utf-8')])
  }
}
const sstate = readJson(STATE)
sstate.sessions = sstate.sessions || {}
const bucket = sstate.sessions[SID] || (sstate.sessions[SID] = { presence: { mode: 'active', note: '', hidden: false }, confirms: [] })
bucket.confirms = (bucket.confirms || []).filter((c) => !/^c-verify|verify/i.test(c.id))
bucket.confirms.push({
  id: 'c-verify', sessionId: SID, title: '【自检】就地确认不丢意见', question: '只点第一项的 ❌',
  stage: '其他', status: 'pending', comment: '', createdAt: Date.now(),
  items: [
    { id: 'vA', label: '自检项 A', text: '', image: '', ok: true, decided: false, comment: '' },
    { id: 'vB', label: '自检项 B（不动）', text: '', image: '', ok: true, decided: false, comment: '' },
  ],
})
writeJson(STATE, sstate)

const profile = path.join(os.tmpdir(), 'n2v-verify-' + Date.now())
const edge = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', 'about:blank'], { stdio: 'ignore' })
let ws, id = 0
const pending = new Map(); const errs = []; const dialogs = []
const send = (m, p = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })) })
async function ev(e) {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) return { __err: r.exceptionDetails.exception?.description }
  return r.result.value
}
function cleanup(code) {
  try { ws && ws.close() } catch (e) { }
  try { edge.kill() } catch (e) { }
  fs.writeFileSync(STATE, bak.state, 'utf-8')
  for (const [f, t] of manifestBaks) fs.writeFileSync(f, t, 'utf-8')
  if (logBak !== null) fs.writeFileSync(logFile, logBak, 'utf-8') // 还原 review-log，自检不留痕
  setTimeout(() => process.exit(code), 300)
}
const pass = []; const fail = []
const check = (name, ok, detail) => { (ok ? pass : fail).push(name + (detail ? ' → ' + detail : '')); console.log((ok ? '✅' : '❌') + ' ' + name + (detail ? ' → ' + detail : '')) }

try {
  let t = null
  for (let i = 0; i < 40; i++) { await sleep(400); try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json() } catch (e) { } if (t?.some((x) => x.type === 'page')) break }
  if (!t) throw new Error('Edge CDP 未就绪')
  ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result || {}); pending.delete(m.id) }
    if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails?.exception?.description || 'exception')
    if (m.method === 'Page.javascriptDialogOpening') { dialogs.push(m.params.message); send('Page.handleJavaScriptDialog', { accept: true }) }
  }
  await send('Runtime.enable'); await send('Page.enable')

  /* ---- ① 启动器面板：提交 ❌ 不刷新、意见留存、服务端落库 ---- */
  await send('Page.navigate', { url: BASE + '/' }); await sleep(3000)
  for (let i = 0; i < 30; i++) { if (await ev(`!!document.querySelector('[data-cid="c-verify"]')`)) break; await sleep(500) }
  const found = await ev(`!!document.querySelector('[data-cid="c-verify"]')`)
  check('启动器能渲染自检确认组', !!found)
  await ev(`(function(){
    window.__mark='KEEP';
    var inp=document.querySelector('.cf-note[data-cid="c-verify"][data-iid="vA"]');
    var btn=document.querySelector('[data-cf="no"][data-cid="c-verify"][data-iid="vA"]');
    inp.value=${JSON.stringify(CMT)}; inp.dispatchEvent(new Event('input',{bubbles:true})); btn.click();
  })()`)
  await sleep(2500)
  const dom2 = await ev(`(function(){var t=document.getElementById('cfList').textContent;return {mark:window.__mark||'(刷新了!)',cm:t.indexOf(${JSON.stringify(CMT)})>=0,yj:t.indexOf('你的意见')>=0,badge:t.indexOf('🆕')>=0}})()`)
  check('提交后页面没有整页刷新', dom2.mark === 'KEEP', dom2.mark)
  check('意见就地显示（含"你的意见"）', !!dom2.cm && !!dom2.yj)
  const s1 = (readJson(STATE).sessions[SID].confirms || []).find((c) => c.id === 'c-verify').items
  const a1 = s1.find((x) => x.id === 'vA')
  check('服务端真的落库（不再静默丢弃）', a1.decided === true && a1.ok === false && a1.comment === CMT, JSON.stringify(a1))
  check('未提交的项没被牵连', s1.find((x) => x.id === 'vB').decided === false)
  await sleep(9500) // 跨过一次自动刷新
  const dom3 = await ev(`(function(){var t=document.getElementById('cfList').textContent;var my=(document.getElementById('cfMyNotes')||{}).textContent||'';
    return {mark:window.__mark||'(刷新了!)',cm:t.indexOf(${JSON.stringify(CMT)})>=0,badge:t.indexOf('🆕')>=0,my:my.indexOf('脸太圆')>=0}})()`)
  check('自动刷新后意见仍在 + 🆕 标记', !!dom3.cm && !!dom3.badge, JSON.stringify(dom3))
  check('「我的意见」可查到该条', !!dom3.my)

  /* ---- ② 项目工作台：就地确认不跳回总览 + 同步进面板 ---- */
  await send('Page.navigate', { url: BASE + '/p/' + encodeURIComponent(PROJECT) + '/workbench.html' }); await sleep(3200)
  await ev(`(function(){window.__mark2='KEEP';var it=document.querySelector('.it[data-id="chars"]');if(it)it.click()})()`)
  await sleep(1200)
  const hasBtn = await ev(`!!document.querySelector('#content [data-act="rev-no"]')`)
  check('工作台角色矩阵有就地 ❌ 按钮', !!hasBtn, hasBtn ? '' : '（该项目可能还没资产图）')
  if (hasBtn) {
    const info = await ev(`(function(){
      var inp=document.querySelector('#content .rev-note'); var btn=document.querySelector('#content [data-act="rev-no"]');
      inp.value='【自检】退回：请重出冷硬版'; inp.dispatchEvent(new Event('input',{bubbles:true})); btn.click();
      return {id:btn.getAttribute('data-id'), outfit:btn.getAttribute('data-outfit'), cell:btn.getAttribute('data-cell')};
    })()`)
    await sleep(2500)
    const domW = await ev(`(function(){var t=document.getElementById('content').textContent;
      return {mark:window.__mark2||'(刷新了!)',cm:t.indexOf('【自检】退回：请重出冷硬版')>=0,tb:t.indexOf('已退回')>=0,dash:t.indexOf('章节规模')>=0}})()`)
    check('工作台就地确认不刷新、不跳回总览', domW.mark === 'KEEP' && !domW.dash, JSON.stringify(domW))
    check('工作台就地显示退回意见', !!domW.cm && !!domW.tb)
    const g = ((readJson(STATE).sessions[SID] || {}).confirms || []).find((c) => String(c.title).indexOf('工作台就地确认') >= 0)
    check('工作台意见同步进确认面板', !!g && (g.items || []).some((x) => String(x.comment).indexOf('冷硬版') >= 0), g ? g.title : '（没找到同步组）')
  }
  check('全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '))
  check('全程无意外弹窗', dialogs.length === 0, dialogs.join(' | '))

  console.log('\n===== 结果：通过 ' + pass.length + ' 项，失败 ' + fail.length + ' 项 =====')
  if (fail.length) console.log('失败项：\n - ' + fail.join('\n - '))
  cleanup(fail.length ? 1 : 0)
} catch (e) {
  console.error('自检异常：', e.message)
  console.error('JS 报错：', errs.slice(0, 3))
  cleanup(1)
}

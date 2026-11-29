#!/usr/bin/env node
// watch-services.mjs —— 只负责服务自愈（ComfyUI 8188 / 工坊 8899），不碰批次、不续跑。
// 2026-10-19 从 watch-batches.mjs 拆出：续跑（watchdog）与 ComfyUI 自愈分开，
// 续跑不会因为 ComfyUI 不在就擅自拉起它；要自愈就单独开本进程（kit.mjs 的 comfywatch）。
//
// 用法: node watch-services.mjs
//   CHECK_S=60 / MAX_H=12 / WATCH_ROOT=... 可用环境变量覆盖
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { spawn } from 'node:child_process'

const ROOT = process.env.WATCH_ROOT || 'D:\\dsh\\n2v-projects'
const CHECK_S = Number(process.env.CHECK_S) || 60
const MAX_MS = (Number(process.env.MAX_H) || 12) * 3600 * 1000
const LOG = process.env.WATCH_SERVICES_LOG || path.join(ROOT, '_watch-services.log')
const STATUS = process.env.WATCH_SERVICES_STATUS || path.join(ROOT, '_watch-services-status.json')
const LOCK = path.join(ROOT, '_watch-services.lock')
const NODE = process.execPath

function log(m) {
  const line = `[${new Date().toISOString()}] ${m}`
  console.log(line)
  try { fs.appendFileSync(LOG, line + '\n') } catch { /* ignore */ }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// 单实例锁（EPERM = 进程存在但无权查，仍按活着处理；不能抢正在跑的实例）
let lockAlive = false
try {
  const old = Number(String(fs.readFileSync(LOCK, 'utf8')).trim())
  if (old && old !== process.pid) {
    try { process.kill(old, 0); lockAlive = true }
    catch (e) { if (e && e.code === 'EPERM') lockAlive = true }
  }
} catch { /* no lock */ }
if (lockAlive) { console.log(`[services] 已有实例在跑 → 本实例退出`); process.exit(0) }
fs.writeFileSync(LOCK, String(process.pid), 'utf8')
const dropLock = () => { try { if (String(fs.readFileSync(LOCK, 'utf8')).trim() === String(process.pid)) fs.unlinkSync(LOCK) } catch { /* ignore */ } }
process.on('exit', dropLock)
process.on('SIGINT', () => { dropLock(); process.exit(0) })

// 共享 ComfyUI 启动冷却：快捷方式/看护/续跑都可能触发 restart 脚本，3 分钟内只允许一次。
const COMFY_START_LOCK = path.join(ROOT, '_comfy-start.lock')
function canStartComfy() {
  try {
    const last = Number(String(fs.readFileSync(COMFY_START_LOCK, 'utf8')).trim()) || 0
    if (Date.now() - last < 180000) return false
  } catch { /* no lock */ }
  try { fs.writeFileSync(COMFY_START_LOCK, String(Date.now()), 'utf8') } catch { /* ignore */ }
  return true
}

function httpJson(url, timeout = 8000) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout }, (res) => {
      let s = ''
      res.on('data', (c) => { s += c })
      res.on('end', () => { try { resolve(JSON.parse(s)) } catch { resolve(null) } })
    })
    req.on('error', () => resolve(null))
    req.on('timeout', () => { req.destroy(); resolve(null) })
  })
}

function ensureComfy() {
  if (!canStartComfy()) { log('⏳ ComfyUI 启动冷却中（3 分钟内已触发过）'); return false }
  log('🔧 ComfyUI 不可达 → 拉起 comfy-restart-accel.ps1')
  try { spawn('powershell', ['-NoProfile', '-File', 'D:\\dsh\\comfy-restart-accel.ps1'], { detached: true, stdio: 'ignore' }).unref(); return true }
  catch (e) { log('   ❌ ' + e.message); return false }
}
function ensureStv() {
  log('🔧 工坊 8899 不可达 → 拉起 stv-server.mjs')
  try {
    spawn(NODE, ['D:\\dsh\\script-to-video-ui\\stv-server.mjs'], {
      detached: true, stdio: 'ignore',
      env: { ...process.env, STV_OUTPUT_ROOT: process.env.STV_OUTPUT_ROOT || 'D:\\dsh\\output' },
    }).unref()
    return true
  } catch (e) { log('   ❌ ' + e.message); return false }
}

let comfyFails = 0, stvFails = 0
const t0 = Date.now()
log(`=== 服务看护启动：每 ${CHECK_S}s 一轮，上限 ${MAX_MS / 3600000}h（只自愈，不续跑）===`)
while (Date.now() - t0 < MAX_MS) {
  const q = await httpJson('http://127.0.0.1:8188/queue')
  if (!q) {
    comfyFails++
    if (comfyFails >= 5) { ensureComfy(); comfyFails = 0; await sleep(25000) }
  } else comfyFails = 0
  const stv = await httpJson('http://127.0.0.1:8899/api/ping', 5000)
  if (!stv) {
    stvFails++
    if (stvFails >= 3) { ensureStv(); stvFails = 0; await sleep(8000) }
  } else stvFails = 0
  const status = { ts: new Date().toISOString(), services: { comfy: !!q, stv: !!stv }, checks: { comfyFails, stvFails }, pid: process.pid }
  try { fs.writeFileSync(STATUS, JSON.stringify(status, null, 1), 'utf8') } catch { /* ignore */ }
  await sleep(CHECK_S * 1000)
}
log('=== 服务看护结束 ===')

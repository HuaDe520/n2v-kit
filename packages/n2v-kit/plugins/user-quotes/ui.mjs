/**
 * user-quotes / ui.mjs —— 面板状态持久化（治「开关重开就没了」）
 *
 * 为什么不放 localStorage：DSH 的 Web 面板会被换页面/换会话重建，localStorage 按 origin 存但仍会
 *   被「清缓存/换浏览器/多窗口」打断；插件自己的开关应当是**主机侧事实**，所以落盘到
 *   %DSH_HOME%/user-quotes/ui.json，任何窗口/会话/重启都读同一份。
 *
 * 结构（扁平、可增量 merge，避免版本迁移）：
 *   {
 *     enabled: true,              // 侧栏入口是否显示（总开关）
 *     tab: 'canon',               // 上次停留的页签
 *     project: null,              // 上次看的项目（null=自动取最近活跃）
 *     showSealed: false,          // 台账列表是否显示 sealed（只有人能开）
 *     density: 'compact',
 *     entry: 'sidebar',           // 入口形态：sidebar（默认）| header | hidden
 *     updatedAt: '...'
 *   }
 */
import fs from 'node:fs'
import path from 'node:path'
import { dshHome, projectPaths } from './core.mjs'

const TABS = ['canon', 'ledger', 'review', 'super', 'settings']
const ENTRY = ['sidebar', 'header', 'hidden']
const DENSITY = ['compact', 'cozy']

export const UI_DEFAULTS = Object.freeze({
  enabled: true,
  tab: 'canon',
  project: null,
  showSealed: false,
  density: 'compact',
  entry: 'sidebar',
})

export function uiStateFile() {
  return path.join(dshHome(), 'user-quotes', 'ui.json')
}

export function loadUiState() {
  const file = uiStateFile()
  let raw = null
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { /* 缺失/坏文件都走默认 */ }
  const st = { ...UI_DEFAULTS }
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) {
      if (k === 'tab' && !TABS.includes(v)) continue
      if (k === 'entry' && !ENTRY.includes(v)) continue
      if (k === 'density' && !DENSITY.includes(v)) continue
      if (k === 'enabled' || k === 'showSealed') { st[k] = !!v; continue }
      if (k === 'project') { st.project = v == null ? null : String(v); continue }
      st[k] = v
    }
  }
  return st
}

export function saveUiState(patch = {}) {
  const next = { ...loadUiState(), ...patch, updatedAt: new Date().toISOString() }
  if (!TABS.includes(next.tab)) next.tab = UI_DEFAULTS.tab
  if (!ENTRY.includes(next.entry)) next.entry = UI_DEFAULTS.entry
  if (!DENSITY.includes(next.density)) next.density = UI_DEFAULTS.density
  const file = uiStateFile()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8')
  fs.renameSync(tmp, file)
  return next
}

/** 总开关：一次点击就把 enabled 翻转并立即落盘（不依赖 React state 回写） */
export function toggleEnabled() {
  const st = loadUiState()
  return saveUiState({ enabled: !st.enabled })
}

/** 面板要用的汇总：状态 + 项目 + 该项目的三种视图入口（真数据由调用方注入） */
export function panelModel(projectDir) {
  const st = loadUiState()
  return {
    state: st,
    project: projectDir || st.project || null,
    tabs: TABS,
    entries: ENTRY,
    // 侧栏入口描述（client 侧只读这个，不自己拼文案）
    sidebar: {
      id: 'user-quotes',
      label: '用户原话',
      order: 60,
      visible: st.enabled,
      badge: st.tab === 'review' ? '!' : '',
    },
  }
}

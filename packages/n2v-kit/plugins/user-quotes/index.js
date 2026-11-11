/**
 * @dsh-local/user-quotes —— 项目级「用户历代原话」台账（Host 工具层）
 *
 * 设计：docs/USER-QUOTES-DESIGN.md｜存储与回填：./core.mjs｜人侧入口：./cli.mjs
 *
 * 硬约束（改之前先读）：
 *   1. 只返回 visibility=open 且 status=active 的条目；sealed 只给计数，永不返回文本；
 *   2. 没有"解封"工具 —— 解封只有人（cli.mjs / 面板），agent 不得改变可见性；
 *   3. text 逐字，工具侧不改写、不摘要、不截断到语义（超长只按游标分页）。
 */
import path from 'node:path'
import fs from 'node:fs'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { queryOpen, statsOf, backfill, canonOf, reviewOf } from './core.mjs'
import { writeAgentsBlock } from './inject.mjs'
import { profileOf } from './profiles.mjs'
import { handleGet, handlePost } from './api.mjs'

const N2V_PROJECTS = process.env.N2V_PROJECTS_DIR || 'D:\\dsh\\n2v-projects'

function resolveProject(name) {
  if (name) {
    if (fs.existsSync(name)) return path.resolve(name)
    const j = path.join(N2V_PROJECTS, name)
    if (fs.existsSync(j)) return j
  }
  if (process.env.N2V_PROJECT) return process.env.N2V_PROJECT
  try {
    const names = fs.readdirSync(N2V_PROJECTS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
    // 优先选"已经有台账"的项目：面板默认就该落在有数据的地方，而不是最近创建的空项目
    const withLedger = names.filter((n) => fs.existsSync(path.join(N2V_PROJECTS, n, '.user-quotes', 'open.jsonl')))
    if (withLedger.length) {
      const scored = withLedger.map((n) => {
        const f = path.join(N2V_PROJECTS, n, '.user-quotes', 'open.jsonl')
        let size = 0
        try { size = fs.statSync(f).size } catch { /* ignore */ }
        return { n, size, mtime: (() => { try { return fs.statSync(f).mtimeMs } catch { return 0 } })() }
      }).sort((a, b) => (b.size - a.size) || (b.mtime - a.mtime))
      return path.join(N2V_PROJECTS, scored[0].n)
    }
    const obj = JSON.parse(fs.readFileSync(path.join(N2V_PROJECTS, '.project-sessions.json'), 'utf8'))
    let best = null
    for (const [n, v] of Object.entries(obj)) if (!best || String(v.createdAt || '') > String(best[1].createdAt || '')) best = [n, v]
    if (best) return path.join(N2V_PROJECTS, best[0])
  } catch { /* ignore */ }
  return null
}

export default {
  inject: ['tools', 'webServer'],
  apply(ctx) {
    const __mark = (extra) => {
      try {
        const dir = path.join(process.env.DSH_HOME || '', 'user-quotes')
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, 'mount.json'), JSON.stringify({ at: new Date().toISOString(), pid: process.pid, cwd: process.cwd(), ...extra }, null, 2), 'utf8')
      } catch { /* ignore */ }
    }
    __mark({ stage: 'apply-start' })
    const d = ctx.tools.register(defineTool({
      name: 'user_quotes',
      description: '项目级「用户历代原话」台账：逐字原话，不是上一代的总结。op=list 按代/关键词/主题取原话；op=canon 拿「口径卡」（每个主题的现行原话，注入用的小块）；op=review 看待裁决的改口径项；op=stats 看规模；op=backfill 增量回填历史会话（幂等）。说明：sealed 条目不可见，只给数量，不要推测其内容。',
      parameters: {
        op: { type: 'string', required: true, description: 'list | canon | review | stats | backfill | sync' },
        project: { type: 'string', description: '项目名或绝对路径；省略则取最近活跃的 n2v 项目' },
        q: { type: 'string', description: 'op=list：原话子串（逐字匹配）' },
        gen: { type: 'string', description: 'op=list：只看某一代' },
        kind: { type: 'string', description: 'op=list：request | correction | preference | decision | evaluation' },
        scope: { type: 'string', description: 'profile：n2v（长篇连载）| s2v（短篇脚本→视频）| generic；省略按项目路径自动判定' },
        limit: { type: 'number', description: 'op=list/canon：条数（list ≤40，canon ≤30）' },
      },
      output: {
        schema: {
          type: 'object', additionalProperties: false,
          properties: { ok: { type: 'boolean', required: true }, out: { type: 'string' }, count: { type: 'integer' } },
        },
        render(args, value) { return [{ type: 'text', text: (value.ok ? '' : '❌ ') + (value.out || '') }] },
      },
      execute: async (args) => {
        const op = String(args.op || 'list').trim()
        const project = resolveProject(args.project && String(args.project).trim())
        if (!project) return { ok: false, out: '定位不到项目：传 project，或设 N2V_PROJECT / N2V_PROJECTS_DIR' }
        if (op === 'stats') return { ok: true, out: JSON.stringify(statsOf(project), null, 2) }
        if (op === 'backfill') {
          const r = backfill({ projectDir: project, profile: profileOf(args.scope, project) })
          return { ok: true, out: `回填完成：新增 ${r.added} 条（近重复合并 ${r.merged || 0}，已存在 ${r.dup}），扫描 ${r.sessions} 个会话`, count: r.added }
        }
        if (op === 'sync') {
          const r = writeAgentsBlock(project, { profile: profileOf(args.scope, project) })
          const word = r.mode === 'unchanged' ? '已是最新（未改动）' : r.mode === 'created' ? '已新建' : '已更新'
          return { ok: true, out: `AGENTS.md 口径卡${word}：${r.chars} 字 / ${r.rows} 行${r.dropped ? `（预算内省去 ${r.dropped} 条）` : ''}\n${r.file}`, count: r.rows }
        }
        if (op === 'canon') {          const rows = canonOf(project, { limit: Math.min(Number(args.limit) || 15, 30) })
          const lines = rows.map((r) => `- [${r.scope}]${r.pinned ? '📌' : ''} G${r.gen} ${r.repeats > 1 ? `×${r.repeats}` : ''}：${r.text.replace(/\n/g, ' ')}`)
          return { ok: true, out: `# 口径卡（每主题取最新原话，逐字）\n${lines.join('\n')}`, count: rows.length }
        }
        if (op === 'review') {
          const p = reviewOf(project)
          const out = p.length ? p.map((x) => `[待裁决] ${x.scope}：G${x.oldGen}→G${x.newGen} sim=${x.similarity}\n  旧 ${x.oldId}\n  新 ${x.newId}`).join('\n') + '\n\n（裁决只有人能拍板：node cli.mjs seal/unseal/pin，或直接说「以新为准」）' : '没有待裁决项'
          return { ok: true, out, count: p.length }
        }
        const r = queryOpen(project, { q: args.q, gen: args.gen, kind: args.kind, limit: Math.min(Number(args.limit) || 20, 40) })
        if (!r.items.length) return { ok: true, out: `没有匹配条目（sealed ${r.sealedCount} 条不可见）`, count: 0 }
        const lines = r.items.map((e) => `[G${e.gen} ${e.ts || ''}] ${e.kind}${e.repeats > 1 ? ` ×${e.repeats}` : ''} ${e.id}\n  ${e.text.replace(/\n/g, '\n  ')}`)
        return { ok: true, out: lines.join('\n') + `\n\n-- 命中 ${r.total}，返回 ${r.items.length}${r.nextCursor ? `，游标 ${r.nextCursor}` : ''}；sealed ${r.sealedCount} 条不可见`, count: r.items.length }
      },
    }))

    /* ---- 面板 HTTP：GET /user-quotes?op=state|data，POST /user-quotes {act} ---- */
    const offs = []
    let __webInfo = { hasWeb: false, key: null }
    try {
      const candidates = [
        ['ctx.webServer', () => ctx.webServer],
        ['get(webServer)', () => (typeof ctx.get === 'function' ? ctx.get('webServer') : undefined)],
        ['get(web)', () => (typeof ctx.get === 'function' ? ctx.get('web') : undefined)],
      ]
      let web
      for (const [name, pick] of candidates) {
        try {
          const v = pick()
          if (v && typeof v.register === 'function') { web = v; __webInfo = { hasWeb: true, key: name }; break }
        } catch (e) { __webInfo.lastErr = name + ': ' + String(e && e.message) }
      }
      if (web) {
        offs.push(web.register({
          kind: 'exact',
          path: '/user-quotes',
          handler: async (req, res) => {
            const send = (code, obj) => {
              try {
                res.statusCode = code
                res.setHeader('content-type', 'application/json; charset=utf-8')
                res.setHeader('cache-control', 'no-store')
                res.end(JSON.stringify(obj))
              } catch { /* client gone */ }
            }
            try {
              const fallback = resolveProject(null)
              if ((req.method || 'GET') === 'GET') {
                const r = handleGet(req.url || '/user-quotes', fallback)
                return send(r.code, r.body)
              }
              let raw = ''
              for await (const chunk of req) { raw += chunk; if (raw.length > 400000) break }
              let body = {}
              try { body = JSON.parse(raw || '{}') || {} } catch { body = {} }
              const r = handlePost(body, fallback)
              return send(r.code, r.body)
            } catch (e) {
              return send(500, { ok: false, error: String((e && e.message) || e) })
            }
          },
        }))
        __mark({ stage: 'route-registered', path: '/user-quotes', ...__webInfo })
        // 兜底：若路由匹配把 query 也算进路径，exact 会 404；再注册一条前缀路由（失败不影响主路由）
        try {
          offs.push(web.register({
            kind: 'prefix',
            path: '/user-quotes',
            handler: async (req, res) => {
              const send = (code, obj) => {
                try {
                  res.statusCode = code
                  res.setHeader('content-type', 'application/json; charset=utf-8')
                  res.setHeader('cache-control', 'no-store')
                  res.end(JSON.stringify(obj))
                } catch { /* client gone */ }
              }
              try {
                const fallback = resolveProject(null)
                if ((req.method || 'GET') === 'GET') {
                  const r = handleGet(req.url || '/user-quotes', fallback)
                  return send(r.code, r.body)
                }
                let raw = ''
                for await (const chunk of req) { raw += chunk; if (raw.length > 400000) break }
                let body = {}
                try { body = JSON.parse(raw || '{}') || {} } catch { body = {} }
                const r = handlePost(body, fallback)
                return send(r.code, r.body)
              } catch (e) {
                return send(500, { ok: false, error: String((e && e.message) || e) })
              }
            },
          }))
          __mark({ stage: 'route-registered-prefix', path: '/user-quotes', ...__webInfo })
        } catch (e) { __mark({ stage: 'prefix-register-failed', error: String((e && e.message) || e) }) }
      } else {
        __mark({ stage: 'web-not-found', ...__webInfo })
      }
    } catch (e) {
      __mark({ stage: 'web-error', error: String((e && e.message) || e), ...__webInfo })
    }
    return () => { try { d && d() } catch { /* ignore */ } for (const off of offs) { try { off && off() } catch { /* ignore */ } } }
  },
}

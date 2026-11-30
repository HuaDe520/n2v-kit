// 确认面板 v21 静态 host 插件（随 DSH 启动自动挂载，重启后长效）
// - confirm_submit 工具（全局注册，任何会话/预设可用；支持 stage 环节归类）
//   items 支持 text 字段（正文内容：剧本/分镜表/提示词全文，大面板直接展示）；
//   image 字段除图片外也接受视频（mp4/webm/mov）与音频（mp3/m4a/wav），面板按类型预览。
// - /confirm3 大界面页面（按环节分组：剧本/分镜/角色/首尾帧/视频/配音字幕/成片/其他）
// - /confirm3/api + /confirm3/img 路由
// - 状态按 sessionId 分桶持久化到 D:\dsh\output\confirm-state.json
// 客户端 composer 面板由动态插件提供（host.call + fs 状态），见 SKILL.md 确认面板章节。
//
// v21（2026-08）：文本项可视化 + 视频/音频预览
// - confirm_submit items 新增可选 text（正文），大面板文本项渲染为富文本卡片：
//   等宽可读正文块（pre-wrap、max-height 折叠 + 「▾ 展开全文/▴ 收起」切换，展开状态跨刷新记忆）
// - image 传视频/音频路径时大面板渲染 <video controls>/<audio controls>（CT 路由已支持，前端补标签）
// - 媒体项显示文件名小字提示（basename）；媒体加载失败自动隐藏（capture 阶段 error 委托，避免内联 onerror 引号坑）
// - 播放中的视频/音频暂停自动刷新（避免 5s 轮询重建 DOM 打断播放）
// - ⚠️ 模板字符串引号三规则保持：JS 字符串一律单引号、HTML 属性双引号、属性值不含引号（safe()）。
//   ⚠️ 内嵌 JS 内禁止出现反斜杠（模板求值会把 \x 变成裸转义破坏 JS）——反斜杠用 String.fromCharCode(92)。
//   验证：node --check + _tools/verify-page-html.cjs（求值后编译）。

/* --- 可移植根（2026-11-30）：本机绝对路径一律可被环境变量覆盖 ---
 * N2V_KIT / N2V_PROJECTS / N2V_OUTPUT / N2V_UI；未设置时回退本机默认（行为与旧版一致）。
 * install.ps1 写这四个用户级变量 ⇒ clone 到任意路径都能跑。 */
function n2vRoot(kind) {
  const d = { kit: 'D:/dsh/n2v-kit', projects: 'D:/dsh/n2v-projects', output: 'D:/dsh/output', ui: 'D:/dsh/script-to-video-ui' }
  const v = process.env['N2V_' + String(kind).toUpperCase()]
  return (v && String(v).trim()) || d[kind]
}
function n2vUrl(kind, rest) { return 'file://' + (n2vRoot(kind) + rest).replace(/\\/g, '/') }

import { defineTool } from '@deepseek-ai/dsh-tools'
const { withLockAsync } = await import(n2vUrl('kit', '/shared/state-store.mjs'))
const { featureEnabled } = await import(n2vUrl('kit', '/shared/features.mjs'))

const STATE_PATH = 'D:\\dsh\\output\\confirm-state.json'
const FULL = { mode: 'danger-full-access' }
const CT = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg' }
const STAGES = ['剧本', '分镜', '角色', '首尾帧', '视频', '配音字幕', '成片', '其他']
const panelOn = () => featureEnabled('confirmPanel')
const STAGE_RULES = [
  ['剧本', /剧本|改写|小说|大纲|梗概|脚本|对白/],
  ['分镜', /分镜|镜头|切镜|storyboard/i],
  ['角色', /角色|人物|人设|角色卡/],
  ['首尾帧', /首尾帧|首帧|尾帧|基准脸|基准|垫图|帧/],
  ['视频', /视频|渲染|出片|movie|video/i],
  ['配音字幕', /配音|字幕|音色|voice|srt/i],
  ['成片', /成片|交付|预览|清单|合集|拼接|终版/],
]
function inferStage(title) {
  for (const r of STAGE_RULES) if (r[1].test(String(title || ''))) return r[0]
  return '其他'
}

export default {
  inject: ['fs', 'tools', 'webServer'],
  apply(ctx) {
    const disposers = []
    const fs = ctx.fs
    const tools = ctx.tools
    const web = ctx.webServer
    console.log('[confirm-panel-host] apply v21: fs=' + typeof fs + ' tools=' + typeof tools + ' web=' + typeof web)
    if (fs === undefined || tools === undefined) return

    // ── T40 逾期未决自动归档（2026-09-12 gen16）─────────────────────────────
    // 陈旧未决项长期占着面板（实测最老的是另一项目挂了数月的基准脸 v1~v4）。
    // 纪律：**只降噪、不替用户决定** —— 不改任何账本状态，只把超期 pending 项
    //       从主列表移进「逾期未决」折叠区并标注逾期天数；点开仍可正常 ✅/❌。
    // 阈值：环境变量 CONFIRM_OVERDUE_DAYS（默认 7 天）；composer 小面板另有
    //       localStorage['n2v-cf-overdue-days'] 覆盖（两者独立，刻意不在面板上加输入框）。
    const OVERDUE_DAYS = (function () {
      const v = Number(process.env.CONFIRM_OVERDUE_DAYS)
      return Number.isFinite(v) && v > 0 ? Math.floor(v) : 7
    })()

    async function readState() {
      try {
        const t = await fs.resolve(STATE_PATH)
        const txt = await fs.readText(t)
        const j = JSON.parse(txt)
        return { seq: Number(j && j.seq) || 0, sessions: (j && j.sessions && typeof j.sessions === 'object') ? j.sessions : {} }
      } catch (e) { return { seq: 0, sessions: {} } }
    }
    async function writeState(st) {
      const t = await fs.resolve(STATE_PATH)
      await fs.writeText(t, JSON.stringify(st, null, 2), undefined, undefined, FULL)
    }
    function sessionKey(exec) {
      try {
        const a = exec && exec.agent
        if (a) {
          if (a.session && a.session.id) return String(a.session.id)
          if (a.sessionId) return String(a.sessionId)
          if (a.id) return String(a.id)
        }
      } catch (e) { }
      try { if (exec && exec.sessionId) return String(exec.sessionId) } catch (e) { }
      return 'unknown'
    }
    function touch(st, sid) {
      if (!st.sessions[sid]) st.sessions[sid] = { presence: { mode: 'active', note: '', hidden: false }, confirms: [] }
      return st.sessions[sid]
    }
    function autoComplete(c) {
      const all = (c.items || []).length > 0 && (c.items || []).every(function (x) { return !!x.decided })
      if (all) c.status = (c.items || []).every(function (x) { return !!x.ok }) ? 'approve' : 'reject'
    }

    // ── confirm_submit 工具 ──
    const toolDisposer = tools.register(defineTool({
      name: 'confirm_submit',
      description: '向确认面板提交一批待人工确认的产物（首尾帧图片、视频片段、剧本、分镜表、提示词等任意交付物），展示勾选框与逐项意见框。按会话隔离：只进入当前对话的确认列表，其他对话看不到。返回当前用户状态（active=需等用户确认；away/asleep=用户不在可免确认继续）。用法：confirm_submit(title, question, items=[{id,label,text?,image?}], stage?)——text 为可选正文（剧本/分镜表/提示词全文等，文本项务必带上，大面板直接展示正文可读）；image 为可选文件绝对路径（图片 png/jpg/webp/gif；也支持视频 mp4/webm/mov 与音频 mp3/m4a/wav，面板自动按类型预览播放）；stage 为环节（剧本/分镜/角色/首尾帧/视频/配音字幕/成片/其他，缺省按标题关键词自动归类），大界面按环节分组展示。',
      parameters: {
        title: { type: 'string', required: true, description: '确认项标题，如「SHOT-01 首尾帧确认」「剧本改写确认」' },
        question: { type: 'string', description: '提示问题，如「这几帧满意吗？不满意的请取消勾选并留言」' },
        stage: { type: 'string', description: '环节：剧本/分镜/角色/首尾帧/视频/配音字幕/成片/其他（缺省按标题关键词自动归类）' },
        items: { type: 'array', required: true, description: '待确认项（id 唯一；text 可选正文；image 可选图片/视频/音频路径）', items: { type: 'object', additionalProperties: false, properties: { id: { type: 'string', required: true, description: '项目 ID，如 shot01-first' }, label: { type: 'string', required: true, description: '显示名，如 SHOT-01-first 或 第三幕对白' }, text: { type: 'string', description: '可选：正文内容（剧本/分镜表/提示词全文等），大面板直接展示' }, image: { type: 'string', description: '可选：文件绝对路径——图片（png/jpg/webp/gif）或视频（mp4/webm/mov）/音频（mp3/m4a/wav）' } } } }
      },
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true }, confirmId: { type: 'string' }, sessionId: { type: 'string' }, mode: { type: 'string' }, note: { type: 'string' }, pending: { type: 'integer' } } },
        render(args, value) {
          if (!value.ok) return [{ type: 'text', text: '❌ 提交确认项失败' }]
          const s = '✅ 已提交「' + (args.title || '') + '」到确认面板（会话 ' + value.sessionId + '）。当前用户状态：' + value.mode + (value.note ? '（' + value.note + '）' : '') + '；' + (value.mode === 'active' ? '需等待确认，确认前暂停推进。' : '用户不在，可免确认继续。') + '该会话待确认 ' + value.pending + ' 项。'
          return [{ type: 'text', text: s }]
        }
      },
      execute: async function (args, exec) {
        if (!panelOn()) return { ok: false, mode: 'disabled', note: '确认面板已由 n2v 统一开关关闭（工具管理器 → 插件与门控）' }
        const sid = sessionKey(exec)
        const result = await withLockAsync(STATE_PATH + '.lock', async () => {
          const st = await readState()
          const s = touch(st, sid)
          st.seq = (st.seq || 0) + 1
          const stage = String(args.stage || '').trim()
          const c = { id: 'c' + st.seq, sessionId: sid, title: String(args.title || ''), question: String(args.question || ''), stage: stage || inferStage(String(args.title || '')), status: 'pending', items: [], comment: '', createdAt: Date.now() }
          const its = Array.isArray(args.items) ? args.items : []
          for (const it of its) c.items.push({ id: String(it.id), label: String(it.label), text: it.text ? String(it.text) : '', image: it.image ? String(it.image) : '', ok: true, decided: false, comment: '' })
          s.confirms.push(c)
          await writeState(st)
          const pending = s.confirms.filter(function (x) { return x.status === 'pending' }).length
          return { c, mode: s.presence.mode, note: s.presence.note, pending }
        })
        return { ok: true, confirmId: result.c.id, sessionId: sid, mode: result.mode, note: result.note, pending: result.pending }
      }
    }))
    if (toolDisposer) disposers.push(toolDisposer)

    // ── /confirm3 大界面 / API / 图片 ──
    if (web) {
      disposers.push(web.register({ kind: 'exact', path: '/confirm3', handler: function (req, res) { if (!panelOn()) { res.statusCode = 503; res.setHeader('content-type', 'text/plain; charset=utf-8'); res.end('确认面板已关闭（n2v 统一开关）'); return } res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(PAGE_HTML) } }))
      disposers.push(web.register({ kind: 'exact', path: '/confirm3/api', handler: function (req, res) { if (!panelOn()) { res.statusCode = 503; res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify({ ok: false, error: 'confirm panel disabled' })); return } handleApi(req, res) } }))
      disposers.push(web.register({ kind: 'prefix', path: '/confirm3/img', handler: function (req, res) { if (!panelOn()) { res.statusCode = 404; res.end(); return } handleImg(req, res) } }))
    }

    async function handleApi(req, res) {
      res.setHeader('content-type', 'application/json; charset=utf-8')
      try {
        if (req.method === 'POST') {
          let body = ''
          req.on('data', function (chunk) { body += String(chunk) })
          await new Promise(function (resolve) { req.on('end', resolve) })
          const args = JSON.parse(body || '{}')
          const sid = await withLockAsync(STATE_PATH + '.lock', async () => {
          const st = await readState()
          const sid = String(args.sessionId || '')
          const s = touch(st, sid)
          if (args.action === 'presence') {
            s.presence.mode = (args.mode === 'away' || args.mode === 'asleep') ? args.mode : 'active'
            if (args.note !== undefined) s.presence.note = String(args.note || '')
          } else if (args.action === 'hidden') {
            s.presence.hidden = !!args.hidden
          } else if (args.action === 'item' && args.id && args.itemId) {
            const c = s.confirms.find(function (x) { return x.id === args.id })
            if (c) {
              const t = c.items.find(function (x) { return x.id === String(args.itemId) })
              if (t) {
                t.ok = !!args.ok
                t.decided = true
                if (args.comment !== undefined) t.comment = String(args.comment || '')
                // T40：记「最后活动时间」。逾期判据用它而非 createdAt —— 否则用户刚参与过的项
                // 也会被误收进「逾期未决」（实测：该组 24 天前创建，但用户今天刚回复过）
                c.updatedAt = Date.now()
                autoComplete(c)
              }
            }
          } else if (args.action === 'comment' && args.id && args.itemId) {
            // 只保存意见、不改变确认状态（composer 静态面板失焦存意见用）
            const c = s.confirms.find(function (x) { return x.id === args.id })
            if (c) {
              const t = c.items.find(function (x) { return x.id === String(args.itemId) })
              if (t && args.comment !== undefined) {
                t.comment = String(args.comment || '')
                if (String(args.comment || '').trim()) c.updatedAt = Date.now() // 写意见 = 真实活动，算数
              }
            }
          } else if (args.action === 'respond' && args.id) {
            const c = s.confirms.find(function (x) { return x.id === args.id })
            if (c) {
              const items = Array.isArray(args.items) ? args.items : []
              for (const it of items) {
                const t = c.items.find(function (x) { return x.id === String(it.id) })
                if (t) { t.ok = !!it.ok; t.decided = true; if (it.comment !== undefined) t.comment = String(it.comment || '') }
              }
              c.updatedAt = Date.now()
              autoComplete(c)
              if (args.decision !== undefined) c.status = args.decision === 'approve' ? 'approve' : 'reject'
            }
          }
          await writeState(st)
          return sid
          })
          res.end(JSON.stringify({ ok: true, sessionId: sid }))
          return
        }
        const st = await readState()
        const out = []
        for (const sid of Object.keys(st.sessions)) {
          out.push({ sessionId: sid, presence: st.sessions[sid].presence, confirms: st.sessions[sid].confirms })
        }
        res.end(JSON.stringify({ ok: true, sessions: out, overdueDays: OVERDUE_DAYS }))
      } catch (e) {
        res.end(JSON.stringify({ ok: false, error: String((e && e.message) || e) }))
      }
    }

    async function handleImg(req, res) {
      try {
        const m = String(req.url || '').match(/[?&]path=([^&]+)/)
        if (!m) { res.statusCode = 400; res.end('missing path'); return }
        const p = decodeURIComponent(m[1])
        const t = await fs.resolve(p)
        const bytes = await fs.readBytes(t, undefined, 128 * 1024 * 1024)
        const ext = String(p).split('.').pop().toLowerCase()
        res.setHeader('content-type', CT[ext] || 'application/octet-stream')
        res.setHeader('cache-control', 'private, max-age=60')
        res.end(bytes)
      } catch (e) {
        res.statusCode = 500
        res.end('err ' + String((e && e.message) || e))
      }
    }

    ctx.effect(function () {
      return function () {
        for (let i = disposers.length - 1; i >= 0; i--) { try { disposers[i]() } catch (e) { } }
        disposers.length = 0
      }
    })
  }
}

const PAGE_HTML = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="UTF-8"><title>确认面板（大界面 · 按环节）</title><style>
:root{color-scheme:light dark}
body{background:var(--dsw-alias-bg-base, #0f1115);color:var(--dsw-alias-label-primary, #e8eaf0);font-family:sans-serif;padding:20px;max-width:1200px;margin:0 auto}
h1{font-size:20px;margin:0 0 4px}
.sub{font-size:12px;color:var(--dsw-alias-label-secondary, #9aa3b2);margin-bottom:14px;line-height:1.7}
.bar{display:flex;gap:8px;align-items:center;padding:8px 14px;border-radius:10px;margin-bottom:12px;font-weight:bold;flex-wrap:wrap}
.stage{display:flex;flex-direction:column;gap:10px;margin-bottom:22px}
.stageHead{font-size:15px;font-weight:700;letter-spacing:.05em;border-bottom:2px solid var(--dsw-alias-brand-primary, #3a6ea5);padding-bottom:4px;display:flex;gap:8px;align-items:center}
.stageCount{font-size:12px;color:var(--dsw-alias-label-secondary, #9aa3b2);font-weight:400}
.row{display:flex;gap:10px;align-items:flex-start;flex-wrap:wrap;padding:12px 14px;border-radius:10px;background:var(--dsw-alias-bg-layer-1, rgba(255,255,255,0.04));border:1px solid rgba(128,128,128,0.45);flex-direction:column}
.q{color:var(--dsw-alias-label-secondary, #9aa3b2);font-size:12px;margin-top:2px}
.sidTag{font-size:11px;color:var(--dsw-alias-label-secondary, #9aa3b2);background:var(--dsw-alias-bg-overlay, rgba(0,0,0,0.25));border:1px solid rgba(128,128,128,0.3);border-radius:999px;padding:1px 8px;font-family:monospace}
.items{display:flex;flex-wrap:wrap;gap:12px;align-items:stretch}
.item{flex:1 1 calc(50% - 6px);min-width:220px;box-sizing:border-box;border:1px solid rgba(128,128,128,0.4);border-radius:10px;padding:8px;display:flex;flex-direction:column;gap:6px;background:var(--dsw-alias-bg-overlay, rgba(0,0,0,0.25))}
.item.full{flex:1 1 100%}
.item.pass{border-color:var(--dsw-alias-state-success-primary, #2e7d4f)}
.item.fail{border-color:var(--dsw-alias-state-error-primary, #7d2e2e)}
.item img{width:100%;border-radius:6px}
.item video{width:100%;max-width:640px;max-height:340px;border-radius:6px;background:#000;object-fit:contain;align-self:center}
.item audio{width:100%}
.ilabel{font-weight:600;font-size:12.5px;word-break:break-word;line-height:1.5}
.tcontent{white-space:pre-wrap;overflow-wrap:break-word;font-size:12.5px;line-height:1.65;color:var(--dsw-alias-label-primary, #e8eaf0);max-height:150px;overflow:hidden;padding:6px 8px;background:var(--dsw-alias-bg-base, rgba(0,0,0,0.2));border:1px solid rgba(128,128,128,0.25);border-radius:6px}
.tcontent.open{max-height:none}
.tog{font-size:11px;padding:2px 8px;align-self:flex-start}
.mhint{font-size:10px;color:var(--dsw-alias-label-secondary, #9aa3b2);opacity:.75;word-break:break-all}
.istate{font-size:12px;font-weight:700}
.istate.pass{color:var(--dsw-alias-state-success-primary, #2e7d4f)}
.istate.fail{color:var(--dsw-alias-state-error-primary, #a03f3f)}
.istate.und{color:var(--dsw-alias-label-secondary, #9aa3b2)}
.prog{font-size:12px;color:var(--dsw-alias-label-secondary, #9aa3b2);font-weight:400}
button{padding:6px 14px;border-radius:6px;border:1px solid rgba(128,128,128,0.4);background:var(--dsw-alias-bg-overlay, rgba(0,0,0,0.25));color:var(--dsw-alias-label-primary, #e8eaf0);cursor:pointer;font-size:13px;font-family:inherit}
button.approve{background:var(--dsw-alias-state-success-primary, #2e7d4f);border-color:var(--dsw-alias-state-success-primary, #3fa06a);color:#fff}
button.reject{background:var(--dsw-alias-state-error-primary, #7d2e2e);border-color:var(--dsw-alias-state-error-primary, #a03f3f);color:#fff}
textarea{width:100%;background:var(--dsw-alias-bg-base, rgba(0,0,0,0.2));color:inherit;border:1px solid rgba(128,128,128,0.4);border-radius:6px;padding:5px;font-size:12px;box-sizing:border-box;font-family:inherit}
.done{color:var(--dsw-alias-label-secondary, #9aa3b2);font-size:12px;margin-top:8px}
.doneBlock{display:flex;flex-direction:column;gap:6px;margin-top:16px;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l2, #3a4a6a)}
.badge{display:inline-block;padding:2px 8px;border-radius:4px;font-size:11px;background:var(--dsw-alias-state-success-primary, #2e7d4f);color:#fff;margin-left:6px}
.badge.no{background:var(--dsw-alias-state-warn-primary, #7d5a2e)}
.empty{color:var(--dsw-alias-label-secondary, #9aa3b2);font-size:13px;padding:10px 2px}
@media (prefers-color-scheme: light){body{--dsw-alias-bg-base:#f5f6f8;--dsw-alias-bg-layer-1:#fff;--dsw-alias-bg-overlay:#eef0f3;--dsw-alias-border-l1:#c9cdd4;--dsw-alias-border-l2:#b3b8c2;--dsw-alias-label-primary:#1c1f26;--dsw-alias-label-secondary:#5b6370;--dsw-alias-brand-primary:#2f6fb2;--dsw-alias-state-success-primary:#2e7d4f;--dsw-alias-state-error-primary:#b3261e;--dsw-alias-state-warn-primary:#8a5a00}}
</style></head><body>
<h1>📋 确认面板 <span style="font-size:13px;color:var(--dsw-alias-label-secondary, #9aa3b2)">大界面 · 按环节分组 · 自动刷新</span></h1>
<div class="sub">每个环节（剧本 / 分镜 / 角色 / 首尾帧 / 视频 / 配音字幕 / 成片 / 其他）一个区块；跨会话确认都会出现在对应环节下，会话以标签标注。文本项直接展示正文（可展开全文），图片/视频/音频就地预览；逐项 ✅ 通过 / ❌ 需要修改 + 意见。</div>
<div id="root"><div style="color:var(--dsw-alias-label-secondary, #9aa3b2)">加载中…</div></div>
<script>
let comments={};
let expanded={};
let ovOpen=false;
const STAGES=["剧本","分镜","角色","首尾帧","视频","配音字幕","成片","其他"];
const RULES=[["剧本",/剧本|改写|小说|大纲|梗概|脚本|对白/],["分镜",/分镜|镜头|切镜|storyboard/i],["角色",/角色|人物|人设|角色卡/],["首尾帧",/首尾帧|首帧|尾帧|基准脸|基准|垫图|帧/],["视频",/视频|渲染|出片|movie|video/i],["配音字幕",/配音|字幕|音色|voice|srt/i],["成片",/成片|交付|预览|清单|合集|拼接|终版/]];
function esc(s){return String(s==null?"":s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}
function safe(s){return String(s==null?"":s).replace(/['"]/g,"")}
function stageOf(c){ if(c.stage&&STAGES.indexOf(c.stage)>=0)return c.stage; for(const r of RULES){if(r[1].test(String(c.title||"")))return r[0]} return "其他" }
// T40 逾期未决（只降噪、不替用户决定）。
// ⚠️ 判据是「最后活动」时间而不是创建时间：updatedAt 由本插件在每次决定/写意见时打点，
//    取 max(createdAt, updatedAt)。只看 createdAt 会把"24 天前建、今天刚回过"的项也收起来 = 误收。
// ⚠️ 两个时间戳都缺失 ⇒ 不算逾期（宁可不收起，也不能把有意的项藏起来）。
// ⚠️ 本段在 PAGE_HTML 模板字符串内部：注释里也**绝不能出现反引号**（会提前结束模板、整页空白）。
function ovLastAct(c){ if(!c)return 0; var a=Number(c.createdAt)||0, b=Number(c.updatedAt)||0; return Math.max(a,b) }
function ovDaysOf(snap){ var v=Number(snap&&snap.overdueDays); return (isFinite(v)&&v>0)?v:7 }
function isOd(c,days){ var t=ovLastAct(c); if(!t)return false; return (Date.now()-t)>days*86400000 }
function odAge(c){ var t=ovLastAct(c); return t?Math.floor((Date.now()-t)/86400000):0 }
function extOf(p){var s=String(p||"");var i=s.lastIndexOf(".");return i>=0?s.slice(i+1).toLowerCase():""}
function isVideo(p){var e=extOf(p);return e==="mp4"||e==="webm"||e==="mov"}
function isAudio(p){var e=extOf(p);return e==="mp3"||e==="m4a"||e==="wav"||e==="ogg"}
function baseOf(p){var s=String(p||"");var sep=String.fromCharCode(92);s=s.split(sep).join("/");var i=s.lastIndexOf("/");return i>=0?s.slice(i+1):s}
function mediaHtml(it){
  if(!it.image)return "";
  var u="/confirm3/img?path="+encodeURIComponent(it.image);
  var h='<div class="mhint">📎 '+esc(baseOf(it.image))+'</div>';
  if(isVideo(it.image))return '<video controls preload="metadata" data-media="1" src="'+u+'"></video>'+h;
  if(isAudio(it.image))return '<audio controls preload="metadata" data-media="1" src="'+u+'"></audio>'+h;
  return '<img src="'+u+'" loading="lazy" data-media="1">'+h;
}
function textHtml(it,key){
  var t=String(it.text||"");
  if(!t)return "";
  var open=!!expanded[key];
  return '<div class="tcontent'+(open?" open":"")+'">'+esc(t)+'</div>'
    +(t.length>200?'<button class="tog" data-act="tog" data-tog="'+key+'">'+(open?"▴ 收起":"▾ 展开全文")+'</button>':"");
}
async function post(obj){try{await fetch("/confirm3/api",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(obj)})}catch(e){};refresh()}
function postSession(sid,obj){obj.sessionId=sid;post(obj)}
function saveItem(sid,cid,itemId,ok){ postSession(sid,{action:"item",id:cid,itemId:itemId,ok:ok,comment:comments[cid+"_"+itemId]||""}); }
async function refresh(){
  var ae=document.activeElement;
  if(ae&&ae.getAttribute&&ae.getAttribute("data-comment"))return;
  var mds=document.querySelectorAll("video,audio");
  for(var i=0;i<mds.length;i++){if(mds[i]&&!mds[i].paused&&!mds[i].ended)return;}
  try{
    const snap=await (await fetch("/confirm3/api")).json();
    if(!snap.ok)return;
    const root=document.getElementById("root");
    const sessions=snap.sessions||[];
    const OD=ovDaysOf(snap);
    const odPending={};
    let html="";
    for(const s of sessions){
      const sid=safe(s.sessionId);
      const mode=(s.presence&&s.presence.mode)||"active";
      const hidden=!!(s.presence&&s.presence.hidden);
      const pending=(s.confirms||[]).filter(c=>c.status==="pending").length;
      const modeTxt=mode==="active"?"🟢 在线":(mode==="away"?"🌙 已出门":"😴 已睡");
      html+='<div class="bar" style="border-color:'+(mode==="active"?"var(--dsw-alias-state-success-primary,#2e7d4f)":"var(--dsw-alias-state-warn-primary,#7d5a2e)")+';background:'+(mode==="active"?"var(--dsw-alias-bg-layer-1,#14281d)":"var(--dsw-alias-bg-layer-1,#2a2014)")+';color:'+(mode==="active"?"var(--dsw-alias-state-success-primary,#6ee7a0)":"var(--dsw-alias-state-warn-primary,#f0b35c)")+'">'
        +'<span class="sidTag">'+esc(sid)+'</span> '+modeTxt
        +'<span class="badge'+(mode==="active"?"":" no")+'">'+(mode==="active"?"在线确认":"免确认")+'</span>'
        +' 待确认 <b>'+pending+'</b> 项'
        +' <button data-act="presence" data-sid="'+sid+'" data-mode="active">🔔 我回来了</button>'
        +(mode==="active"?(' <button data-act="presence" data-sid="'+sid+'" data-mode="away">🚪 出门</button> <button data-act="presence" data-sid="'+sid+'" data-mode="asleep">😴 睡觉</button>'):'')
        +' <button data-act="hidden" data-sid="'+sid+'" data-h="'+(hidden?"false":"true")+'" title="归档=从待确认主列表移出，可随时恢复">'+(hidden?"↩ 恢复":"🗄 归档")+'</button></div>';
    }
    let anyPending=false;
    for(const stage of STAGES){
      const cards=[];
      for(const s of sessions){
        if(s.presence&&s.presence.hidden)continue; // 已归档会话不进待确认主列表（header 里可恢复）
        for(const c of (s.confirms||[])){
          if(c.status!=="pending")continue;
          if(stageOf(c)!==stage)continue;
          if(isOd(c,OD)){ odPending[c.id]=1; continue; }
          cards.push({c:c,sid:s.sessionId});
        }
      }
      if(!cards.length)continue;
      anyPending=true;
      html+='<div class="stage"><div class="stageHead">🎬 '+stage+' <span class="stageCount">'+cards.length+' 项待确认</span></div>';
      for(const card of cards){
        const c=card.c; const sid=card.sid;
        let itemsHtml=""; let decidedN=0;
        for(const it of (c.items||[])){
          const key=c.id+"_"+it.id;
          const decided=!!it.decided; const ok=!!it.ok;
          if(decided)decidedN++;
          const stTxt=decided?(ok?"✅ 已通过":"❌ 不通过"):"⏳ 未确认";
          const stCls=decided?(ok?"pass":"fail"):"und";
          const hasText=!!(it.text&&String(it.text).length);
          itemsHtml+='<div class="item '+(hasText?"full ":"")+stCls+'" data-key="'+key+'">'+mediaHtml(it)
            +'<div class="ilabel">'+(it.image?"":"📄 ")+esc(it.label)+'</div>'
            +(hasText?textHtml(it,key):"")
            +'<div class="istate '+stCls+'">'+stTxt+'</div>'
            +'<div><button class="approve" data-act="item" data-sid="'+safe(sid)+'" data-cid="'+c.id+'" data-it="'+safe(it.id)+'" data-ok="1">✅ 通过</button> '
            +'<button class="reject" data-act="item" data-sid="'+safe(sid)+'" data-cid="'+c.id+'" data-it="'+safe(it.id)+'" data-ok="0">❌ 不通过</button></div>'
            +'<textarea rows="2" placeholder="此项意见…" data-comment="'+key+'">'+esc(comments[key]||"")+'</textarea></div>';
        }
        html+='<div class="row"><div><b>'+esc(c.title)+'</b> <span class="sidTag">'+esc(sid)+'</span> <span class="prog">已确认 '+decidedN+'/'+(c.items||[]).length+(c.stage?' · '+esc(c.stage):'')+'</span><div class="q">'+esc(c.question||'')+'</div></div>'
          +'<div class="items">'+itemsHtml+'</div></div>';
      }
      html+='</div>';
    }
    // 🕰 逾期未决（T40）：静默归档区。条目渲染与主列表**完全同构**，可正常 ✅/❌；
    // 只把它移出主视线以降噪，**不替用户做任何决定**。
    const odList=[];
    for(const s of sessions){for(const c of (s.confirms||[])){if(c.status!=="pending")continue;if(!odPending[c.id])continue;odList.push({c:c,sid:s.sessionId});}}
    if(odList.length){
      html+='<div class="stage"><div class="stageHead" data-act="ov" style="cursor:pointer;user-select:none">🕰 逾期未决 <span class="stageCount">'+odList.length+' 项 · 超 '+OD+' 天 · 只降噪不替你决定；点开仍可正常处理</span> '+(ovOpen?'▾':'▸')+'</div>';
      if(ovOpen){
        for(const card of odList){
          const c=card.c; const sid=card.sid;
          let itemsHtml=""; let decidedN=0;
          for(const it of (c.items||[])){
            const key=c.id+"_"+it.id;
            const decided=!!it.decided; const ok=!!it.ok;
            if(decided)decidedN++;
            const stTxt=decided?(ok?"✅ 已通过":"❌ 不通过"):"⏳ 未确认";
            const stCls=decided?(ok?"pass":"fail"):"und";
            const hasText=!!(it.text&&String(it.text).length);
            itemsHtml+='<div class="item '+(hasText?"full ":"")+stCls+'" data-key="'+key+'">'+mediaHtml(it)
              +'<div class="ilabel">'+(it.image?"":"📄 ")+esc(it.label)+'</div>'
              +(hasText?textHtml(it,key):"")
              +'<div class="istate '+stCls+'">'+stTxt+'</div>'
              +'<div><button class="approve" data-act="item" data-sid="'+safe(sid)+'" data-cid="'+c.id+'" data-it="'+safe(it.id)+'" data-ok="1">✅ 通过</button> '
              +'<button class="reject" data-act="item" data-sid="'+safe(sid)+'" data-cid="'+c.id+'" data-it="'+safe(it.id)+'" data-ok="0">❌ 不通过</button></div>'
              +'<textarea rows="2" placeholder="此项意见…" data-comment="'+key+'">'+esc(comments[key]||"")+'</textarea></div>';
          }
          html+='<div class="row"><div><b>🕰 '+esc(c.title)+'</b> <span class="sidTag">'+esc(sid)+'</span> <span class="prog">逾期 '+odAge(c)+' 天 · 已确认 '+decidedN+'/'+(c.items||[]).length+'</span><div class="q">'+esc(c.question||'')+'</div></div>'
            +'<div class="items">'+itemsHtml+'</div></div>';
        }
      }
      html+='</div>';
    }
    if(!anyPending&&!odList.length)html+='<div class="empty">暂无待确认项 —— 需要确认时 agent 会通过 confirm_submit 提交到这里（每个环节自动归类）</div>';
    const done=[];
    for(const s of sessions){for(const c of (s.confirms||[])){if(c.status!=="pending")done.push({c:c,sid:s.sessionId});}}
    if(done.length){
      const recent=done.slice(-20);
      html+='<div class="doneBlock"><div class="stageHead">✅ 已完成（最近 '+recent.length+'）</div>';
      html+=recent.map(function(d){return '<div class="done">['+stageOf(d.c)+'] '+esc(d.c.title)+(d.c.status==="approve"?" ✅":" ❌")+' <span class="sidTag">'+esc(d.sid)+'</span></div>'}).join("");
      html+='</div>';
    }
    root.innerHTML=html;
  }catch(e){}
}
document.addEventListener("click",function(ev){var b=ev.target;while(b&&!(b.getAttribute&&b.getAttribute("data-act")))b=b.parentNode;if(!b)return;var act=b.getAttribute("data-act");if(act==="item")saveItem(b.getAttribute("data-sid"),b.getAttribute("data-cid"),b.getAttribute("data-it"),b.getAttribute("data-ok")==="1");else if(act==="presence")postSession(b.getAttribute("data-sid"),{action:"presence",mode:b.getAttribute("data-mode")});else if(act==="hidden")postSession(b.getAttribute("data-sid"),{action:"hidden",hidden:b.getAttribute("data-h")==="1"});else if(act==="tog"){var k=b.getAttribute("data-tog");if(k){expanded[k]=!expanded[k];refresh();}}else if(act==="ov"){ovOpen=!ovOpen;refresh();}});
document.addEventListener("input",function(ev){var t=ev.target;if(t&&t.getAttribute&&t.getAttribute("data-comment"))comments[t.getAttribute("data-comment")]=t.value;});
document.addEventListener("error",function(ev){var t=ev.target;if(t&&t.getAttribute&&t.getAttribute("data-media")==="1"&&t.tagName==="IMG"){t.style.display="none";}},true);
refresh();setInterval(refresh,5000);
</script></body></html>`

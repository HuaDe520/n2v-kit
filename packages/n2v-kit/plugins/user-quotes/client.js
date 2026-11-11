// user-quotes 面板（客户端半）—— 侧栏图标 + 主区五个页签
// 挂载：kit 的 user-quotes 行（host）+ package.json 的 dsh.client（本文件）
// 纪律：本文件只读 /user-quotes 接口；sealed 的读与写都只在这里（人打开的界面），agent 工具拿不到。
window.__ModuleLoader__.load({
  id: '@dsh-local/user-quotes',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback } = React

    const API = '/user-quotes'
    const TABS = [['canon', '口径卡'], ['ledger', '台账'], ['review', '待裁决'], ['super', 'super'], ['settings', '设置']]
    const C = {
      bg: 'var(--dsw-alias-bg-layer-1, rgba(255,255,255,0.04))',
      border: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,0.35))',
      t1: 'var(--dsw-alias-label-primary, #e8eaf0)',
      t2: 'var(--dsw-alias-label-secondary, #9aa3b2)',
      brand: 'var(--dsw-alias-brand-primary, #3a6ea5)',
      ok: 'var(--dsw-alias-state-success-primary, #2e7d4f)',
      no: 'var(--dsw-alias-state-error-primary, #a03f3f)',
      warn: 'var(--dsw-alias-state-warn-primary, #7d5a2e)',
    }
    const wrap = { padding: '14px 16px', color: C.t1, font: '13px/1.6 ui-sans-serif,system-ui,"Microsoft YaHei",sans-serif' }
    const card = { background: C.bg, border: C.border, borderRadius: '10px', padding: '10px 12px', marginBottom: '8px' }
    const btn = { background: 'transparent', color: C.t1, border: C.border, borderRadius: '7px', padding: '3px 9px', cursor: 'pointer', fontSize: '12px', marginRight: '6px' }
    const tabBtn = (on) => ({ ...btn, borderColor: on ? C.brand : undefined, color: on ? C.brand : C.t2 })

    async function get(qs) {
      const r = await fetch(API + '?op=data&' + qs, { cache: 'no-store' })
      return r.json()
    }
    async function post(body) {
      const r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      return r.json()
    }

    function Icon() {
      return h('div', { title: '用户原话台账', style: { display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%' } },
        h('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' },
          h('path', { d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' }),
          h('path', { d: 'M8 8h8M8 12h5' })))
    }

    function Panel() {
      const [state, setState] = useState(null)
      const [tab, setTab] = useState('canon')
      const [rows, setRows] = useState([])
      const [stats, setStats] = useState(null)
      const [msg, setMsg] = useState('')
      const [q, setQ] = useState('')
      const [sel, setSel] = useState([])
      const [promoteText, setPromoteText] = useState('')

      const load = useCallback(async (view) => {
        setMsg('加载…')
        try {
          const j = await get('view=' + view + (q ? '&q=' + encodeURIComponent(q) : '') + (view === 'canon' ? '&limit=20' : ''))
          if (!j.ok) { setMsg('失败：' + (j.error || '')); return }
          setRows(j.rows || []); setStats(j.stats || null)
          if (view === 'ledger' && j.sealedCount != null) setMsg('命中 ' + j.total + ' 条；sealed ' + j.sealedCount + ' 条不可见')
          else setMsg('')
        } catch (e) { setMsg('失败：' + String(e)) }
      }, [q])

      useEffect(() => {
        (async () => {
          try {
            const r = await fetch(API + '?op=state', { cache: 'no-store' })
            const j = await r.json()
            if (j.ok) { setState(j); if (j.state && j.state.tab) setTab(j.state.tab) }
          } catch (e) { /* ignore */ }
        })()
      }, [])

      useEffect(() => { if (tab !== 'settings') load(tab) }, [tab, load])

      const act = async (body) => {
        const j = await post(body)
        setMsg(j.ok ? '完成' : ('失败：' + (j.error || '')))
        if (j.ok) load(tab)
        return j
      }

      const head = h('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '10px' } },
        TABS.map(([k, label]) => h('button', { key: k, style: tabBtn(tab === k), onClick: () => { setTab(k); post({ act: 'save', patch: { tab: k } }) } }, label)),
        h('span', { style: { flex: 1 } }),
        h('select', {
          key: 'uq-project',
          value: (state && state.state && state.state.project) || '',
          title: '切换项目（不同项目各有自己的台账）',
          onChange: async (e) => {
            const v = e.target.value
            await post({ act: 'save', patch: { project: v || null } })
            setMsg('已切换到：' + (v || '自动'))
            setTimeout(() => load(tab), 100)
          },
          style: { ...btn, padding: '2px 6px', cursor: 'pointer', maxWidth: '220px' },
        }, [
          h('option', { key: '', value: '' }, '自动（有台账的项目）'),
          ...((state && state.projects) || []).map((p) => h('option', { key: p.path, value: p.path }, p.name + (p.open ? ' · ' + p.open + ' 条' : ''))),
        ]),
        stats ? h('span', { style: { fontSize: '12px', color: C.t2 } }, `open ${stats.open} · sealed ${stats.sealed} · ${stats.profile}`) : null,
        h('button', { style: btn, title: '把任意目录加进来（不限 n2v/s2v 项目根）', onClick: async () => {
          const dir = window.prompt('项目目录绝对路径（例如 D:\\dsh\\myproj）：')
          if (!dir) return
          const j = await post({ act: 'add-project', path: dir })
          setMsg(j.ok ? '已添加：' + dir : ('失败：' + (j.error || '')))
          const s2 = await fetch(API + '?op=state', { cache: 'no-store' }).then((r) => r.json())
          if (s2.ok) setState(s2)
          load(tab)
        } }, '＋项目'),
        h('button', { style: btn, onClick: () => { setTab(tab); load(tab) } }, '刷新'))

      const body = () => {
        if (tab === 'canon') {
          return h('div', null,
            rows.map((r) => h('div', { key: r.id, style: card },
              h('div', { style: { fontSize: '12px', color: C.t2, marginBottom: '3px' } }, `[${r.scope}] ${r.pinned ? '📌' : ''} G${r.gen}${r.repeats > 1 ? ' ×' + r.repeats : ''}`),
              h('div', null, '「' + r.text + '」'),
              h('div', { style: { marginTop: '6px' } },
                h('button', { style: btn, onClick: () => act({ act: 'pin', id: r.id }) }, '钉住'),
                h('button', { style: btn, onClick: () => act({ act: 'seal', id: r.id, reason: 'user-only' }) }, '封存')))),
            h('button', { style: { ...btn, borderColor: C.brand }, onClick: () => act({ act: 'sync' }) }, '写回 AGENTS.md'))
        }
        if (tab === 'ledger') {
          return h('div', null,
            h('div', { style: { display: 'flex', gap: '6px', marginBottom: '8px' } },
              h('input', { value: q, onChange: (e) => setQ(e.target.value), placeholder: '逐字搜索原话', style: { flex: 1, background: 'transparent', color: C.t1, border: C.border, borderRadius: '7px', padding: '4px 8px' } }),
              h('button', { style: btn, onClick: () => load('ledger') }, '搜')),
            rows.map((e) => h('div', { key: e.id, style: card },
              h('div', { style: { fontSize: '12px', color: C.t2 } }, `G${e.gen} ${e.kind} ${e.id}`),
              h('div', null, e.text))))
        }
        if (tab === 'review') {
          return h('div', null,
            rows.length ? rows.map((x, i) => h('div', { key: i, style: card },
              h('div', { style: { fontSize: '12px', color: C.warn, marginBottom: '4px' } }, `[${x.scope}] G${x.oldGen} → G${x.newGen} · sim=${x.similarity}`),
              h('div', { style: { fontSize: '12px', color: C.t2 } }, `旧 ${x.oldId} ｜ 新 ${x.newId}`),
              h('div', { style: { marginTop: '6px' } },
                h('button', { style: btn, onClick: () => act({ act: 'seal', id: x.oldId, reason: 'superseded' }) }, '以新为准（封旧）'),
                h('button', { style: btn, onClick: () => act({ act: 'pin', id: x.newId }) }, '钉住新的'))))
              : h('div', { style: { color: C.t2 } }, '没有待裁决项'))
        }
        if (tab === 'super') {
          return h('div', null,
            h('div', { style: { fontSize: '12px', color: C.t2, marginBottom: '6px' } }, '这一页只有人能看到：sealed 带锁标；勾两条可写结论卡（必须带证据 id）。'),
            rows.map((e) => {
              const on = sel.includes(e.id)
              return h('div', { key: e.id, style: { ...card, borderColor: on ? C.brand : undefined } },
                h('div', { style: { fontSize: '12px', color: C.t2 } },
                  h('button', { style: { ...btn, padding: '0 6px' }, onClick: () => setSel(on ? sel.filter((x) => x !== e.id) : sel.concat([e.id]).slice(-2)) }, on ? '✓' : '选'),
                  ` ${e.visibility === 'sealed' ? '🔒' : '·'} G${e.gen} ${e.id}`),
                h('div', null, e.text))
            }),
            h('div', { style: { marginTop: '8px' } },
              h('input', { value: promoteText, onChange: (e) => setPromoteText(e.target.value), placeholder: '结论（不含原话；会带证据 id）', style: { width: '70%', background: 'transparent', color: C.t1, border: C.border, borderRadius: '7px', padding: '4px 8px', marginRight: '6px' } }),
              h('button', { style: { ...btn, borderColor: C.brand }, onClick: async () => { const j = await act({ act: 'promote', text: promoteText, evidence: sel, scope: '结论' }); if (j.ok) setPromoteText('') } }, '生成结论卡')))
        }
        return h('div', null,
          h('div', { style: card },
            h('div', { style: { marginBottom: '6px' } }, '侧栏入口'),
            h('button', { style: { ...btn, borderColor: C.brand }, onClick: async () => { const j = await act({ act: 'toggle' }); setState((s) => ({ ...s, state: j.state })) } },
              state && state.state && state.state.enabled === false ? '当前：已关闭（点此开启）' : '当前：已开启（点此关闭）')),
          h('div', { style: { fontSize: '12px', color: C.t2 } }, '状态存在 %DSH_HOME%/user-quotes/ui.json：换窗口、清缓存、重启都保持。'))
      }

      return h('div', { style: wrap }, head, msg ? h('div', { style: { fontSize: '12px', color: msg.startsWith('失败') ? C.no : C.t2, marginBottom: '6px' } }, msg) : null, body())
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        try {
          ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
            { name: 'sidebar.panellist', id: 'user-quotes', order: 61, label: () => '用户原话' },
            Icon,
          ))
          ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'user-quotes' }, Panel))
        } catch (e) { console.warn('[user-quotes] 面板挂载失败：', e && e.message) }
      },
    }
  },
})

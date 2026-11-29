window.__ModuleLoader__.load({
  id: '@local/n2v-tools-ui',
  factory(require) {
    const React = require('react');
    const ReactDOM = require('react-dom');
    const { useState, useEffect, useCallback } = React;
    const h = React.createElement;
    const API = 'http://127.0.0.1:8890';

    /* 管理器（8890）是独立进程，插件只负责展示、从来没人负责把它叫起来 —— 用户原话：
     * 「n2v的工具管理器不会自动拉起」。现在浏览器主动 POST 同源 /n2v/manager/ensure，
     * 由宿主（n2v-tools 的 host 路由）转调 `node kit.mjs start manager`（WMI 启动，脱离 DSH
     * job object，DSH 退出后仍在）。15s 冷却 + 单飞：轮询/多标签页不会把管理器拉成一堆。 */
    let ensureAt = 0;
    let ensureJob = null;
    function ensureManager(force) {
      if (ensureJob) return ensureJob;
      if (!force && Date.now() - ensureAt < 15000) return Promise.resolve({ ok: false, cooldown: true });
      ensureAt = Date.now();
      ensureJob = fetch('/n2v/manager/ensure', { method: 'POST', cache: 'no-store' })
        .then(function (r) {
          if (!r.ok) return { ok: false, error: '宿主路由 /n2v/manager/ensure 不可用（HTTP ' + r.status + '）—— DSH 还没加载 n2v-tools v16，重启一次 DSH 即可' };
          return r.json();
        })
        .catch(function (e) { return { ok: false, error: String((e && e.message) || e) }; })
        .then(function (j) { ensureJob = null; return j || { ok: false, error: '空回包' }; });
      return ensureJob;
    }

    const C = {
      bg: 'color-mix(in srgb, var(--dsw-alias-bg-card, var(--dsw-alias-bg-layer-1, rgba(255,255,255,0.04))) 72%, transparent)',
      bg2: 'var(--dsw-specific-input-major, var(--dsw-alias-fill-tsp-secondary, rgba(255,255,255,0.06)))',
      border: '1px solid var(--dsw-alias-border-soft, var(--dsw-alias-border-l1, rgba(128,128,128,0.3)))',
      borderStrong: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.4))',
      text: 'var(--dsw-alias-label-primary, #e8eaf0)',
      text2: 'var(--dsw-alias-label-secondary, #9aa3b2)',
      text3: 'var(--dsw-alias-label-tertiary, #7b8496)',
      brand: 'var(--dsw-alias-brand-primary, #6ea8fe)',
      ok: 'var(--dsw-alias-state-success-primary, #4ade80)',
      warn: 'var(--dsw-alias-state-warn-primary, #fbbf24)',
      bad: 'var(--dsw-alias-state-error-primary, #f87171)',
      idle: 'var(--dsw-alias-state-idle-primary, #94a3b8)',
    };
    const ROOT = {
      height: '100%', minHeight: 0, overflow: 'auto', boxSizing: 'border-box',
      color: C.text, fontFamily: 'var(--dsw-font-family, inherit)',
      background: 'var(--dsw-alias-bg-base, transparent)',
      padding: 'var(--space-5, 16px)', display: 'flex', flexDirection: 'column', gap: '10px',
    };
    const HEAD = { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' };
    const TITLE = { fontSize: '16px', fontWeight: 700, letterSpacing: '0.2px', lineHeight: 1.3 };
    const SUB = { fontSize: 'var(--fs-footnote, 12px)', color: C.text3, marginTop: '3px' };
    const TOOLBAR = { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' };
    const BTN = {
      background: C.bg2, color: C.text, border: C.borderStrong,
      borderRadius: 'var(--radius-control, 8px)', padding: '6px 12px', cursor: 'pointer',
      font: 'inherit', fontSize: 'var(--fs-footnote, 12.5px)', lineHeight: 1.4,
    };
    const BTN_PRIMARY = { ...BTN, background: C.brand, borderColor: C.brand, color: 'var(--dsw-alias-label-primary-foreground, #fff)' };
    const GRID = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '12px' };
    const CARD = {
      background: C.bg, border: C.border, borderRadius: 'var(--radius-card, 14px)',
      padding: 'var(--space-4, 12px) var(--space-5, 16px)',
    };
    const CARD_TITLE = { fontSize: '14px', fontWeight: 600, marginBottom: '2px' };
    const CARD_DESC = { fontSize: 'var(--fs-footnote, 12px)', color: C.text2, minHeight: '30px', lineHeight: 1.45 };
    const CHIPS = { display: 'flex', gap: '6px', flexWrap: 'wrap', margin: '10px 0' };
    const CHIP = {
      fontSize: 'var(--fs-micro, 11.5px)', padding: '2px 9px', borderRadius: '999px',
      border: C.border, background: 'var(--dsw-alias-fill-tsp-secondary, transparent)',
      color: C.text2, whiteSpace: 'nowrap',
    };
    const ACTIONS = { display: 'flex', gap: '6px', flexWrap: 'wrap' };
    const SECTION = { fontSize: 'var(--fs-footnote, 13px)', fontWeight: 600, margin: '8px 0 0', color: C.text };
    const PRE = {
      background: C.bg2, border: C.border, borderRadius: 'var(--radius-card, 10px)',
      padding: '12px', fontSize: 'var(--fs-footnote, 12px)', lineHeight: 1.6, color: C.text,
      whiteSpace: 'pre-wrap', overflow: 'auto', maxHeight: '300px', margin: 0,
    };
    const ERR = { border: '1px solid ' + C.bad, color: C.bad, borderRadius: '10px', padding: '10px 12px', fontSize: '12.5px' };

    const CSS = [
      '.tm-panel button:hover{background:var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent))!important;border-color:var(--dsw-alias-border-l2, rgba(128,128,128,.5))!important}',
      '.tm-panel button:disabled{opacity:.55;cursor:default}',
      '.tm-panel input:focus,.tm-panel select:focus{outline:1px solid var(--dsw-alias-brand-primary);outline-offset:-1px}',
      '.tm-panel .tm-split{display:grid;grid-template-columns:minmax(260px,.9fr) minmax(0,2.2fr);gap:14px;align-items:start}',
      '@media (max-width:900px){.tm-panel .tm-split{grid-template-columns:1fr!important}}',
      '.tm-panel .tm-route{display:block;width:100%;text-align:left;cursor:pointer;font:inherit;background:transparent;border:1px solid transparent;border-radius:8px;padding:7px 9px;color:var(--dsw-alias-label-primary);margin-bottom:3px}',
      '.tm-panel .tm-route:hover{background:var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.12))!important}',
      '.tm-panel .tm-scroll{overflow:auto}',
      '.tm-panel .tm-tabbar{display:flex;gap:2px;border-bottom:1px solid var(--dsw-alias-border-l1);margin:2px 0 4px}',
      '.tm-panel .tm-tab{color:var(--dsw-alias-label-secondary);cursor:pointer;background:transparent;border:none;border-bottom:2px solid transparent;border-radius:6px 6px 0 0;padding:7px 14px;font:inherit;font-size:13px}',
      '.tm-panel .tm-tab[data-active="1"]{color:var(--dsw-alias-label-primary);border-bottom-color:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary));font-weight:600}',
      '.tm-panel .tm-cardgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px}',
      '.tm-panel ::-webkit-scrollbar{width:8px;height:8px}.tm-panel ::-webkit-scrollbar-thumb{background:var(--dsw-alias-border-l2, rgba(128,128,128,.4));border-radius:8px}',
    ].join('\n');

    const META = {
      workbench: { label: 'n2v 工作台', desc: '小说改编：书架 / 资产 / 分集 / 确认面板', url: true },
      workshop: { label: 's2v 工坊', desc: '剧本生视频：分镜 / 首尾帧 / 视频 / 配音', url: true },
      comfy: { label: 'ComfyUI', desc: '本机出图 / 出视频后端 (8188)', url: true },
      monitor: { label: '健康轮询', desc: 'kit.mjs monitor：轮询并记录服务状态', url: false },
      watchdog: { label: '续跑看门狗', desc: 'watch-batches --no-heal：只续跑，不拉 ComfyUI', url: false },
      comfywatch: { label: '服务看护', desc: 'watch-services：ComfyUI/工坊自愈，不续跑', url: false },
      manager: { label: '管理器', desc: '本面板的后端 (8890)', url: false },
    };

    function chip(text, color) {
      return h('span', { key: text, style: { ...CHIP, color: color || C.text2, borderColor: color || undefined } }, text);
    }
    function verdictColor(v) {
      return v === 'UP' ? C.ok : v === 'HUNG' ? C.warn : v === 'RUNNING' ? C.ok : C.bad;
    }

    function ManagerPanel() {
      const [state, setState] = useState({ services: [], error: '' });
      const [out, setOut] = useState('');
      const [busy, setBusy] = useState(false);
      const [logName, setLogName] = useState('workbench');
      const [log, setLog] = useState('');
      const [features, setFeatures] = useState(null);
      const FEATURES = [
        ['askGate', '问询门控', '提问前拦一次：先穷尽再问'],
        ['costGate', '省 token 门控', 'dispatch / context / pitfall / branch'],
        ['confirmPanel', '确认面板 host', 'confirm_submit + /confirm3'],
        ['confirmPanelClient', '确认面板 client', 'composer 小面板'],
        ['toolManager', '工具管理器入口', '侧栏图标（刷新页面后生效）'],
        ['skillPalace', '技能宫殿入口', '侧栏图标（刷新页面后生效）'],
      ];

      const load = useCallback(async () => {
        try {
          const r = await fetch(API + '/api/state', { cache: 'no-store' });
          const j = await r.json();
          setState({ services: j.services || [], error: '' });
        } catch (e) {
          /* 管理器没起来 ≠ 死路：直接让宿主把它拉起来，下一轮轮询（5s）自动接上。 */
          setState({ services: [], error: '管理器（8890）未启动 —— 正在自动拉起…' });
          const j = await ensureManager();
          if (j && j.ok && j.up) {
            /* 拉起已经等到端口就绪 ⇒ 立刻补拉一次，别让用户白等下一轮 5s 轮询。 */
            try {
              const r2 = await fetch(API + '/api/state', { cache: 'no-store' });
              const j2 = await r2.json();
              setState({ services: j2.services || [], error: '' });
            } catch (e2) { setState({ services: [], error: '' }); }
          }
          else if (j && j.cooldown) { /* 冷却中：等下一轮轮询 */ }
          else setState({ services: [], error: '管理器拉起失败：' + ((j && (j.error || j.out)) || String(e && e.message || e)) + '（日志 D:/dsh/n2v-kit/.run/manager.log）' });
        }
      }, []);
      useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);
      useEffect(() => { fetch(API + '/api/features', { cache: 'no-store' }).then((r) => r.json()).then((j) => { if (j.ok) setFeatures(j.features); }).catch(() => { }); }, []);
      const toggleFeature = async (key, value) => {
        try {
          const j = await fetch(API + '/api/features', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ [key]: value }) }).then((r) => r.json());
          if (j.ok) setFeatures(j.features);
        } catch (e) { setOut(String(e)); }
      };
      const setAllFeatures = async (value) => { for (const [k] of FEATURES) await toggleFeature(k, value); };

      const act = async (action, name) => {
        setBusy(true);
        try {
          const r = await fetch(API + '/api/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, name }) });
          const j = await r.json();
          setOut(j.out || j.error || '');
        } catch (e) { setOut(String(e)); } finally { setBusy(false); load(); }
      };
      const runJson = async (path) => {
        setBusy(true);
        try {
          const r = await fetch(API + path, { cache: 'no-store' });
          const j = await r.json();
          setOut(j.out || (j.ok ? '✅ 通过' : ('失败：' + (j.error || ''))));
        } catch (e) { setOut(String(e)); } finally { setBusy(false); }
      };
      const loadLog = async () => {
        try {
          const r = await fetch(API + '/api/logs?name=' + encodeURIComponent(logName) + '&lines=80', { cache: 'no-store' });
          const j = await r.json();
          setLog(j.text || '—');
        } catch (e) { setLog(String(e)); }
      };

      const cards = state.services.map((s) => {
        const m = META[s.name] || { label: s.name, desc: s.desc || '', url: false };
        return h('div', { key: s.name, style: CARD },
          h('div', { style: CARD_TITLE }, m.label),
          h('div', { style: CARD_DESC }, m.desc),
          h('div', { style: CHIPS },
            chip(s.verdict, verdictColor(s.verdict)),
            chip('port ' + (s.port || '-')),
            s.pid ? chip('pid ' + s.pid) : null),
          h('div', { style: ACTIONS },
            m.url ? h('button', { style: BTN_PRIMARY, disabled: busy, onClick: () => act('open', s.name) }, '打开') : null,
            s.name !== 'manager' ? h('button', { style: BTN, disabled: busy, onClick: () => act('start', s.name) }, '启动') : null,
            s.name !== 'manager' ? h('button', { style: BTN, disabled: busy, onClick: () => act('stop', s.name) }, '停止') : null));
      });

      return h('div', { style: ROOT, className: 'tm-panel', 'data-dsh-plugin': 'n2v-tools-ui' }, h('style', { key: 'css' }, CSS),
        h('div', { style: HEAD },
          h('div', {},
            h('div', { style: TITLE }, 'n2v / s2v 工具管理器'),
            h('div', { style: SUB }, '本地工具层 · 8898 工作台 · 8899 工坊 · 8890 管理器')),
          h('div', { style: TOOLBAR },
            h('button', { style: BTN, disabled: busy, onClick: load }, '刷新'),
            h('button', { style: BTN_PRIMARY, disabled: busy, onClick: () => runJson('/api/sync') }, '同步体检'),
            h('button', { style: BTN, disabled: busy, onClick: () => runJson('/api/plugins') }, '插件体检'),
            h('button', { style: BTN, disabled: busy, onClick: () => runJson('/api/shortcuts') }, '修复快捷方式'))),
        state.error ? h('div', { style: ERR },
          h('span', null, state.error),
          h('button', {
            style: { ...BTN, marginLeft: '10px', padding: '3px 10px', fontSize: '12px' },
            onClick: async () => {
              setState({ services: [], error: '正在拉起管理器（8890）…' });
              const j = await ensureManager(true);
              if (j && j.ok) { setState({ services: [], error: '' }); load(); }
              else setState({ services: [], error: '管理器拉起失败：' + ((j && (j.error || j.out)) || '未知错误') + '（日志 D:/dsh/n2v-kit/.run/manager.log）' });
            },
          }, '立即拉起')) : null,
        h('div', { style: { ...CARD, marginBottom: '12px' } },
          h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' } },
            h('div', { style: SECTION }, '插件与门控（统一开关 · config/features.json）'),
            h('div', { style: TOOLBAR },
              h('button', { style: BTN, onClick: () => setAllFeatures(true) }, '全部启用'),
              h('button', { style: BTN, onClick: () => setAllFeatures(false) }, '全部停用'))),
          h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '8px' } },
            FEATURES.map(([key, label, desc]) => {
              const on = !features || features[key] !== false;
              return h('div', { key, style: { border: C.border, borderRadius: '10px', padding: '9px 10px', background: C.bg2 } },
                h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'center' } },
                  h('div', { style: { fontSize: '12.5px', fontWeight: 600 } }, label),
                  h('button', { style: on ? { ...BTN_PRIMARY, padding: '3px 9px', fontSize: '11.5px' } : { ...BTN, padding: '3px 9px', fontSize: '11.5px' }, onClick: () => toggleFeature(key, !on) }, on ? '已开' : '已关')),
                h('div', { style: { fontSize: '11px', color: C.text3, marginTop: '3px' } }, desc));
            }))),
        h(WatchdogCard, null),
        h('div', { style: GRID }, cards.length ? cards : h('div', { style: { color: C.text2, fontSize: '13px' } }, '加载中…')),
        h('div', { style: SECTION }, '同步 / 体检输出'),
        h('pre', { style: PRE }, out || '点「同步体检」检查 skills / chain / plugins / experience 的漂移；点「插件体检」看三处哈希。'),
        h('div', { style: SECTION }, '日志'),
        h('div', { style: TOOLBAR },
          h('select', { value: logName, onChange: (e) => setLogName(e.target.value), style: { ...BTN, paddingRight: '24px' } },
            ['workbench', 'workshop', 'comfy', 'manager', 'monitor'].map((n) => h('option', { key: n, value: n }, n))),
          h('button', { style: BTN, onClick: loadLog }, '读取最近 80 行')),
        h('pre', { style: PRE }, log || '—'));
    }

    function PalacePanel() {
      const [data, setData] = useState(null);
      const [err, setErr] = useState('');
      const [tab, setTab] = useState('overview');
      const [prefs, setPrefs] = useState({ items: [], sections: [] });
      const [prefQ, setPrefQ] = useState('');
      const [prefText, setPrefText] = useState('');
      const [prefSec, setPrefSec] = useState('六、技能宫殿新增偏好（自动维护）');
      const [prefMsg, setPrefMsg] = useState('');
      const [supersedeId, setSupersedeId] = useState('');
      const [routeSel, setRouteSel] = useState('');
      const [routeText, setRouteText] = useState('');
      const [routeQ, setRouteQ] = useState('');
      const [roomSel, setRoomSel] = useState('');
      const [roomData, setRoomData] = useState(null);
      const [slotBody, setSlotBody] = useState('');
      const [searchQ, setSearchQ] = useState('');
      const [searchRes, setSearchRes] = useState([]);
      const [searching, setSearching] = useState(false);
      const [audit, setAudit] = useState('');

      const loadBase = useCallback(async () => {
        try {
          const r = await fetch(API + '/api/palace', { cache: 'no-store' });
          const j = await r.json();
          if (!j.ok) throw new Error(j.error || '加载失败');
          setData(j);
          if (!routeSel && (j.routes || []).length) setRouteSel(j.routes[0].id);
          const pr = await fetch(API + '/api/palace/preferences', { cache: 'no-store' }).then((x) => x.json());
          if (pr.ok) { setPrefs({ items: pr.items || [], sections: pr.sections || [], stats: pr.stats || {}, due: pr.due || [] }); if (pr.sections && pr.sections.length) setPrefSec(pr.sections[pr.sections.length - 1]); }
          setErr('');
        } catch (e) { setErr(String(e && e.message || e)); }
      }, [routeSel]);
      useEffect(() => { loadBase(); }, [loadBase]);
      useEffect(() => {
        if (!routeSel) return;
        setRouteText('加载路线…');
        fetch(API + '/api/palace/route?key=' + encodeURIComponent(routeSel), { cache: 'no-store' })
          .then((r) => r.json()).then((j) => setRouteText(j.text || j.error || ''))
          .catch((e) => setRouteText(String(e)));
      }, [routeSel]);

      const loadRoom = async (name) => {
        setRoomSel(name); setRoomData(null); setSlotBody('');
        try {
          const j = await fetch(API + '/api/palace/room?name=' + encodeURIComponent(name), { cache: 'no-store' }).then((r) => r.json());
          if (!j.ok) throw new Error(j.error || '加载失败');
          setRoomData(j);
        } catch (e) { setAudit(String(e)); }
      };
      const loadSlot = async (coord) => {
        setSlotBody('加载…');
        try {
          const j = await fetch(API + '/api/palace/slot?coord=' + encodeURIComponent(coord), { cache: 'no-store' }).then((r) => r.json());
          setSlotBody(j.ok ? (j.slot.body || '') : ('加载失败：' + (j.error || '')));
        } catch (e) { setSlotBody(String(e)); }
      };
      const runSearch = async () => {
        if (!searchQ.trim()) return;
        setSearching(true);
        try {
          const j = await fetch(API + '/api/palace/search?q=' + encodeURIComponent(searchQ), { cache: 'no-store' }).then((r) => r.json());
          setSearchRes(j.results || []);
        } catch (e) { setAudit(String(e)); } finally { setSearching(false); }
      };
      const addPref = async () => {
        if (!prefText.trim()) return;
        setPrefMsg('保存中…');
        try {
          const r = await fetch(API + '/api/palace/preferences', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: prefText, section: prefSec, source: '技能宫殿 UI', supersedes: supersedeId ? [supersedeId] : [] }) });
          const j = await r.json();
          if (!j.ok) throw new Error(j.error || '保存失败');
          setPrefMsg(j.duplicate ? '已存在相同偏好（未重复写入）' : (supersedeId ? '已取代旧记录并写入新记录' : '已写入 prefs/user/ 与 user-profile.md（已备份）'));
          setPrefText(''); setSupersedeId('');
          if (j.items) setPrefs({ items: j.items, sections: [...new Set(j.items.map((x) => x.section))], stats: j.stats || {}, due: [] });
          loadBase();
        } catch (e) { setPrefMsg('失败：' + String(e && e.message || e)); }
      };
      const reviewPref = async (id, grade) => {
        setPrefMsg('复习记录中…');
        try {
          const j = await fetch(API + '/api/palace/preferences/review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, grade }) }).then((r) => r.json());
          if (!j.ok) throw new Error(j.error || '复习失败');
          setPrefMsg('已记录复习 grade=' + grade + '，下次 ' + (j.record && j.record.review_next));
          if (j.items) setPrefs({ items: j.items, sections: [...new Set(j.items.map((x) => x.section))], stats: j.stats || {}, due: [] });
        } catch (e) { setPrefMsg('失败：' + String(e && e.message || e)); }
      };
      const confirmPref = async (id) => {
        setPrefMsg('确认中…');
        try {
          const j = await fetch(API + '/api/palace/preferences/confirm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) }).then((r) => r.json());
          if (!j.ok) throw new Error(j.error || '确认失败');
          setPrefMsg('已确认，7 天后进入复习队列');
          if (j.items) setPrefs({ items: j.items, sections: [...new Set(j.items.map((x) => x.section))], stats: j.stats || {}, due: [] });
        } catch (e) { setPrefMsg('失败：' + String(e && e.message || e)); }
      };
      const injectPrefs = async () => {
        setPrefMsg('生成注入中…');
        try {
          const j = await fetch(API + '/api/palace/preferences/inject', { method: 'POST' }).then((r) => r.json());
          if (!j.ok) throw new Error(j.error || '生成失败');
          setPrefMsg('已生成 prefs-inject.md（约 ' + j.tokens + ' token / ' + j.rows + ' 候选）');
          setAudit(j.text || '');
        } catch (e) { setPrefMsg('失败：' + String(e && e.message || e)); }
      };
      const prefTitle = (p) => p.title || (p.body || p.text || '').replace(/[*_`>]/g, '').replace(/\s+/g, ' ').slice(0, 30);
      const runAudit = async (kind) => {
        setAudit('运行中…');
        try {
          const j = await fetch(API + '/api/palace/' + kind, { cache: 'no-store' }).then((r) => r.json());
          setAudit((j.ok ? '✅ ' : '❌ ') + (j.out || j.error || ''));
          if (kind === 'rebuild' && j.ok) loadBase();
        } catch (e) { setAudit(String(e)); }
      };

      const stats = (data && data.stats) || {};
      const routes = ((data && data.routes) || []).filter((r) => !routeQ || (r.id + ' ' + r.action + ' ' + r.room).toLowerCase().includes(routeQ.toLowerCase()));
      const rooms = [];
      if (data) for (const [dk, dom] of Object.entries(data.domains || {})) {
        for (const [room, r] of Object.entries(dom.rooms || {})) rooms.push({ key: dk + '.' + room, name: room, dk, label: dom.label || dk, count: r.slotCount || 0, type: r.type });
      }
      const roomGroups = {};
      for (const r of rooms) { (roomGroups[r.label] = roomGroups[r.label] || []).push(r); }
      const prefGroups = {};
      for (const p of prefs.items) {
        const hay = (p.title || '') + ' ' + (p.body || p.text || '') + ' ' + p.section;
        if (prefQ && !hay.toLowerCase().includes(prefQ.toLowerCase())) continue;
        (prefGroups[p.section] = prefGroups[p.section] || []).push(p);
      }
      const tabBtn = (id, label, count) => h('button', {
        key: id, className: 'tm-tab', 'data-active': tab === id ? '1' : '0',
        onClick: () => setTab(id),
      }, label + (count !== undefined ? ' ' + count : ''));
      const metric = (label, value, sub) => h('div', { style: { ...CARD, padding: '12px 14px' } },
        h('div', { style: { fontSize: '11.5px', color: C.text3 } }, label),
        h('div', { style: { fontSize: '24px', fontWeight: 700, marginTop: '2px', fontVariantNumeric: 'tabular-nums' } }, String(value)),
        sub ? h('div', { style: { fontSize: '11.5px', color: C.text2, marginTop: '2px' } }, sub) : null);
      const routeRow = (r) => h('button', {
        key: r.id, onClick: () => setRouteSel(r.id), className: 'tm-route',
        style: { background: routeSel === r.id ? C.bg2 : 'transparent', border: '1px solid ' + (routeSel === r.id ? C.brand : 'transparent') },
      },
      h('div', { style: { fontSize: '12.5px', fontWeight: 600 } }, r.id),
      h('div', { style: { fontSize: '11.5px', color: C.text2, marginTop: '2px' } }, (r.action || '').slice(0, 52) + ' · ' + r.stops + ' 桩'));
      const roomBtn = (r) => h('button', {
        key: r.key, className: 'tm-route', onClick: () => loadRoom(r.name),
        style: { background: roomSel === r.name ? C.bg2 : 'transparent', border: '1px solid ' + (roomSel === r.name ? C.brand : 'transparent') },
      }, h('div', { style: { fontSize: '12.5px', fontWeight: 600, display: 'flex', justifyContent: 'space-between' } }, h('span', {}, r.name), h('span', { style: { color: C.text3, fontWeight: 400 } }, r.count)),
      h('div', { style: { fontSize: '11px', color: C.text3 } }, r.dk + ' · ' + r.type));

      let body = null;
      if (tab === 'overview') {
        const dp = stats.datePrecision || {};
        body = h('div', {},
          h('div', { className: 'tm-cardgrid' },
            metric('宫 / 房', (stats.domains || 0) + ' / ' + (stats.rooms || 0)),
            metric('桩位', stats.slots || 0, '坐标唯一 ' + (stats.placardUnique || 0)),
            metric('路线', (data && data.routes || []).length),
            metric('偏好', (data && data.preferences && data.preferences.count) || prefs.items.length, 'user-profile.md'),
            metric('日期内联', (dp.day || 0) + (dp.month || 0) + (dp.year || 0), 'file 兜底 ' + (dp.file || 0)),
            metric('问题', (data && data.problems && data.problems.length) || 0, '门禁/结构')),
          h('div', { style: SECTION }, '最近维护'),
          h('pre', { style: PRE }, 'index 生成：' + ((data && data.generatedAt) || '-') + '\n偏好分区：' + ((data && data.preferences && (data.preferences.sections || []).join(' · ')) || '-') + '\n正文仍读 D:\\dsh\\output\\experience\\by-scene\\*.md；偏好仍读 user-profile.md。'),
          h('div', { style: TOOLBAR, marginTop: '8px' },
            h('button', { style: BTN_PRIMARY, onClick: () => setTab('prefs') }, '维护偏好'),
            h('button', { style: BTN, onClick: () => setTab('routes') }, '看路线'),
            h('button', { style: BTN, onClick: () => setTab('audit') }, '体检 / 重建')));
      } else if (tab === 'routes') {
        body = h('div', { className: 'tm-split' },
          h('div', { style: { ...CARD, maxHeight: 'calc(100vh - 270px)', overflow: 'auto' } },
            h('input', { value: routeQ, onChange: (e) => setRouteQ(e.target.value), placeholder: '筛选路线 / 房名 / 动作', style: { ...BTN, width: '100%', cursor: 'text', marginBottom: '8px' } }),
            routes.map(routeRow)),
          h('div', { style: { minWidth: 0 } },
            h('div', { style: { fontSize: '12.5px', color: C.text2, marginBottom: '6px' } }, routeSel || '← 选一条路线'),
            h('pre', { style: { ...PRE, maxHeight: 'calc(100vh - 250px)' } }, routeText || '—')));
      } else if (tab === 'rooms') {
        body = h('div', { className: 'tm-split' },
          h('div', { style: { ...CARD, maxHeight: 'calc(100vh - 270px)', overflow: 'auto' } },
            Object.entries(roomGroups).map(([label, list]) => h('div', { key: label, style: { marginBottom: '10px' } },
              h('div', { style: { ...SECTION, margin: '0 0 4px' } }, label),
              list.map(roomBtn)))),
          h('div', { style: { minWidth: 0 } },
            roomData ? h('div', {},
              h('div', { style: { fontSize: '13px', fontWeight: 600 } }, roomData.room.name + '  ·  ' + roomData.room.type + (roomData.room.shared ? ' · 共享房' : '')),
              h('div', { style: { fontSize: '11.5px', color: C.text2, margin: '4px 0 8px' } }, (roomData.room.trigger || '') + (roomData.room.gates ? ' ｜ 门禁：' + roomData.room.gates : '')),
              roomData.slots.map((s) => h('button', { key: s.coord, className: 'tm-route', onClick: () => loadSlot(s.coord) },
                h('div', { style: { fontSize: '12.5px', fontWeight: 600 } }, s.coord + '  ·  ' + s.placard),
                h('div', { style: { fontSize: '11px', color: C.text3 } }, (s.date || '无日期') + ' · ' + s.datePrecision + ' · line ' + s.line))),
              slotBody ? h('pre', { style: { ...PRE, marginTop: '8px', maxHeight: '280px' } }, slotBody) : null)
              : h('div', { style: { ...CARD, color: C.text2, fontSize: '12.5px' } }, '← 选一个房间看桩位；点桩位看正文。')));
      } else if (tab === 'prefs') {
        const ps = prefs.stats || {};
        const stChip = (p) => p.status === 'confirmed' ? '✅ 已确认' : p.status === 'superseded' ? '📦 已被取代' : p.status === 'refuted' ? '❌ 已否定' : '🟡 暂定';
        body = h('div', {},
          h('div', { style: { ...CHIPS, marginBottom: '8px' } },
            chip('记录 ' + (ps.total || prefs.items.length)), chip('已确认 ' + (ps.confirmed || 0)),
            chip('暂定 ' + (ps.provisional || 0)), chip('已取代 ' + (ps.superseded || 0)),
            chip('待复习 ' + (ps.due || 0), (ps.due || 0) > 0 ? C.warn : undefined),
            chip('legacy ' + (ps.legacy || 0))),
          h('div', { style: { ...CARD, marginBottom: '10px' } },
            h('div', { style: { ...SECTION, margin: '0 0 6px' } }, '新增偏好（prefs/user 为真源；同时镜像到 user-profile.md）'),
            supersedeId ? h('div', { style: { fontSize: '11.5px', color: C.warn, marginBottom: '6px' } }, '将取代：' + supersedeId + '（保存后旧记录标 superseded，不删原文）',
              h('button', { style: { ...BTN, marginLeft: '8px', padding: '2px 8px' }, onClick: () => setSupersedeId('') }, '取消')) : null,
            h('textarea', { value: prefText, onChange: (e) => setPrefText(e.target.value), placeholder: '写一条偏好：原话/判据/项目/日期都可以；原话会逐字保存，不经过模型改写', style: { ...BTN, width: '100%', minHeight: '64px', resize: 'vertical', cursor: 'text', fontFamily: 'inherit' } }),
            h('div', { style: { ...TOOLBAR, marginTop: '8px' } },
              h('select', { value: prefSec, onChange: (e) => setPrefSec(e.target.value), style: { ...BTN, maxWidth: '360px' } },
                [...prefs.sections, '六、技能宫殿新增偏好（自动维护）'].filter((v, i, a) => a.indexOf(v) === i).map((s) => h('option', { key: s, value: s }, s))),
              h('button', { style: BTN_PRIMARY, onClick: addPref }, supersedeId ? '取代并保存' : '保存偏好'),
              h('button', { style: BTN, onClick: injectPrefs }, '生成注入'),
              prefMsg ? h('span', { style: { fontSize: '11.5px', color: prefMsg.startsWith('失败') ? C.bad : C.ok } }, prefMsg) : null)),
          h('div', { style: TOOLBAR },
            h('input', { value: prefQ, onChange: (e) => setPrefQ(e.target.value), placeholder: '搜索偏好（标题/正文/分区）', style: { ...BTN, minWidth: '260px', cursor: 'text' } })),
          Object.keys(prefGroups).length ? Object.entries(prefGroups).map(([sec, list]) => h('div', { key: sec, style: { marginTop: '12px' } },
            h('div', { style: SECTION }, sec + '（' + list.length + '）'),
            list.map((p) => h('details', { key: p.id, style: { ...CARD, marginBottom: '8px' } },
              h('summary', { style: { cursor: 'pointer', fontSize: '12.5px', fontWeight: 600 } }, prefTitle(p) + (p.date ? '  ·  ' + p.date : '') + '  ·  ' + stChip(p)),
              h('div', { style: { fontSize: '11px', color: C.text3, marginTop: '4px' } }, p.coord + ' · imp ' + p.importance + ' / conf ' + p.confidence + (p.review_next ? ' · 下次 ' + p.review_next : '') + (p.superseded_by ? ' · → ' + p.superseded_by : '')),
              h('div', { style: { fontSize: '11px', color: C.text3, marginTop: '2px' } }, p.source || ''),
              h('pre', { style: { ...PRE, marginTop: '8px', maxHeight: '220px' } }, p.body || p.text),
              h('div', { style: { ...TOOLBAR, marginTop: '8px' } },
                p.status !== 'confirmed' ? h('button', { style: { ...BTN, padding: '4px 8px', fontSize: '11.5px' }, onClick: () => confirmPref(p.id) }, '确认') : null,
                h('button', { style: { ...BTN, padding: '4px 8px', fontSize: '11.5px' }, onClick: () => reviewPref(p.id, 5) }, '复习 5'),
                h('button', { style: { ...BTN, padding: '4px 8px', fontSize: '11.5px' }, onClick: () => reviewPref(p.id, 3) }, '复习 3'),
                h('button', { style: { ...BTN, padding: '4px 8px', fontSize: '11.5px' }, onClick: () => reviewPref(p.id, 0) }, '复习 0'),
                p.status !== 'superseded' ? h('button', { style: { ...BTN, padding: '4px 8px', fontSize: '11.5px' }, onClick: () => { setSupersedeId(p.id); setPrefMsg('已选为取代目标：写新内容后点「取代并保存」'); } }, '取代') : null))))) : h('div', { style: { ...CARD, color: C.text2, marginTop: '10px' } }, '没有匹配的偏好。'));
      } else if (tab === 'search') {
        body = h('div', {},
          h('div', { style: TOOLBAR },
            h('input', { value: searchQ, onChange: (e) => setSearchQ(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') runSearch(); }, placeholder: '搜 200 个桩位的正文（如：尾帧 / 字幕 / BGM / 台词空档）', style: { ...BTN, minWidth: '420px', cursor: 'text' } }),
            h('button', { style: BTN_PRIMARY, disabled: searching, onClick: runSearch }, searching ? '搜索中…' : '搜索')),
          h('div', { style: SECTION }, '结果（' + searchRes.length + '）'),
          searchRes.map((r) => h('button', { key: r.coord, className: 'tm-route', onClick: () => loadSlot(r.coord) },
            h('div', { style: { fontSize: '12.5px', fontWeight: 600 } }, r.coord + '  ·  ' + r.placard),
            h('div', { style: { fontSize: '11.5px', color: C.text2, marginTop: '2px' } }, r.snippet))),
          slotBody ? h('div', {},
            h('div', { style: { ...SECTION, marginTop: '10px' } }, '桩位正文'),
            h('pre', { style: { ...PRE, maxHeight: '320px' } }, slotBody)) : null);
      } else {
        body = h('div', {},
          h('div', { style: TOOLBAR },
            h('button', { style: BTN_PRIMARY, onClick: () => runAudit('check') }, '运行宫殿门禁'),
            h('button', { style: BTN, onClick: () => runAudit('rebuild') }, '重建索引'),
            h('span', { style: { fontSize: '11.5px', color: C.text2 } }, '重建 = node build-palace.mjs；正文/偏好不动')),
          h('pre', { style: { ...PRE, marginTop: '10px', maxHeight: '420px' } }, audit || '点「运行宫殿门禁」检查坐标/门牌/锚点/路线；点「重建索引」刷新 index.json。'));
      }

      return h('div', { style: ROOT, className: 'tm-panel', 'data-dsh-plugin': 'n2v-tools-ui' }, h('style', { key: 'css' }, CSS),
        h('div', { style: HEAD },
          h('div', {},
            h('div', { style: TITLE }, '技能宫殿'),
            h('div', { style: SUB }, 'n2v / s2v 经验知识的房间 · 路线 · 桩位 · 偏好；正文仍在 by-scene/*.md')),
          h('div', { style: CHIPS },
            chip('桩 ' + (stats.slots || 0)), chip('路线 ' + ((data && data.routes) || []).length),
            chip('偏好 ' + ((data && data.preferences && data.preferences.count) || prefs.items.length)),
            chip('待复习 ' + ((data && data.preferences && data.preferences.due) || 0), ((data && data.preferences && data.preferences.due) || 0) > 0 ? C.warn : undefined),
            chip('未知日期 ' + (((stats.datePrecision || {}).unknown) || 0)))),
        err ? h('div', { style: ERR }, err) : null,
        h('div', { className: 'tm-tabbar' },
          tabBtn('overview', '概览'),
          tabBtn('routes', '路线', ((data && data.routes) || []).length),
          tabBtn('rooms', '房间', (data && data.stats && data.stats.rooms) || 0),
          tabBtn('prefs', '偏好', ((data && data.preferences && data.preferences.count) || prefs.items.length)),
          tabBtn('search', '搜索'),
          tabBtn('audit', '体检')),
        body);
    }

    function ManagerIcon({ size = 18, active = false }) {
      return h('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, style: { display: 'block', opacity: active ? 1 : 0.82 } },
        h('rect', { x: 3, y: 4, width: 18, height: 7, rx: 2 }), h('rect', { x: 3, y: 13, width: 18, height: 7, rx: 2 }),
        h('circle', { cx: 7, cy: 7.5, r: 0.9, fill: 'currentColor', stroke: 'none' }), h('circle', { cx: 7, cy: 16.5, r: 0.9, fill: 'currentColor', stroke: 'none' }),
        h('path', { d: 'M11 7.5h6M11 16.5h6' }));
    }
    function PalaceIcon({ size = 18, active = false }) {
      return h('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, style: { display: 'block', opacity: active ? 1 : 0.82 } },
        h('path', { d: 'M3 9l9-5 9 5' }), h('path', { d: 'M5 10v9M9.5 10v9M14.5 10v9M19 10v9M3 20h18' }),
        h('path', { d: 'M7 9v1M12 9v1M17 9v1' }));
    }

    /* ================= 看门狗策略（2026-10-20） =================
     * 数据走 manager 8890 的 /api/watchdog（代理 workbench 的 /api/auto-config，单一默认值）。
     * 用户要的是"在工具管理器里就能改，而不是去改 JSON"。
     */
    function WatchdogCard() {
      const [cfg, setCfg] = useState(null);
      const [msg, setMsg] = useState('');
      const [busy, setBusy] = useState(false);
      const load = useCallback(async () => {
        try {
          const j = await fetch(API + '/api/watchdog', { cache: 'no-store' }).then((r) => r.json());
          if (j.ok) { setCfg(j.config); setMsg(''); } else setMsg(j.error || '读取失败');
        } catch (e) { setMsg('管理器未启动：' + String(e && e.message || e)); }
      }, []);
      useEffect(() => { load(); }, [load]);
      const save = async () => {
        if (!cfg) return;
        setBusy(true);
        try {
          const body = {
            enabled: cfg.enabled !== false,
            softAt: Number(cfg.softAt) || 500000,
            hardAt: Number(cfg.hardAt) || 750000,
            activeWithinH: Number(cfg.activeWithinH) || 0,
            remindOnce: cfg.remindOnce !== false,
            autoSwitch: cfg.autoSwitch === true,
            autoSwitchAfterMin: Number(cfg.autoSwitchAfterMin) || 25,
          };
          const j = await fetch(API + '/api/watchdog', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
          if (j.ok) { setCfg(j.config); setMsg('已保存（下一个 tick 生效，≤4 分钟）'); } else setMsg(j.error || '保存失败');
        } catch (e) { setMsg(String(e && e.message || e)); } finally { setBusy(false); }
      };
      if (!cfg) return h('div', { style: { ...CARD, marginBottom: '12px' } }, h('div', { style: SECTION }, '自动交接看门狗'), h('div', { style: CARD_DESC }, msg || '加载中…'));
      const toggle = (key, label, desc) => {
        const on = key === 'autoSwitch' ? cfg[key] === true : cfg[key] !== false;
        return h('div', { key, style: { border: C.border, borderRadius: '10px', padding: '9px 10px', background: C.bg2 } },
          h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'center' } },
            h('div', { style: { fontSize: '12.5px', fontWeight: 600 } }, label),
            h('button', { style: on ? { ...BTN_PRIMARY, padding: '3px 9px', fontSize: '11.5px' } : { ...BTN, padding: '3px 9px', fontSize: '11.5px' }, onClick: () => setCfg({ ...cfg, [key]: !on }) }, on ? '已开' : '已关')),
          h('div', { style: { fontSize: '11px', color: C.text3, marginTop: '3px' } }, desc));
      };
      const num = (key, label, hint, scale) => h('div', { key, style: { border: C.border, borderRadius: '10px', padding: '9px 10px', background: C.bg2 } },
        h('div', { style: { fontSize: '12.5px', fontWeight: 600 } }, label),
        h('input', {
          type: 'number',
          value: scale ? Math.round((Number(cfg[key]) || 0) / scale) : (Number(cfg[key]) || 0),
          onChange: (e) => setCfg({ ...cfg, [key]: Number(e.target.value) * (scale || 1) }),
          style: { width: '100%', boxSizing: 'border-box', marginTop: '4px', background: C.bg2, color: C.text, border: C.border, borderRadius: '8px', padding: '5px 8px', font: 'inherit', fontSize: '12.5px' },
        }),
        h('div', { style: { fontSize: '11px', color: C.text3, marginTop: '3px' } }, hint));
      return h('div', { style: { ...CARD, marginBottom: '12px' } },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' } },
          h('div', { style: SECTION }, '自动交接看门狗（策略 · .auto-handoff.json）'),
          h('div', { style: TOOLBAR },
            h('button', { style: BTN, disabled: busy, onClick: load }, '重新读取'),
            h('button', { style: BTN_PRIMARY, disabled: busy, onClick: save }, '保存'))),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: '8px' } },
          toggle('enabled', '总开关', '关 = 看门狗完全不跑'),
          toggle('autoSwitch', '自动换代', '开 = 硬阈值+空闲+活跃才自动切（默认关：只提醒）'),
          toggle('remindOnce', '只提醒一次', '开 = 同一会话每档只提醒一次（不会每 25 分钟叫醒）'),
          num('softAt', '软阈值', '单位 k tokens；达到只提醒、不换代', 1000),
          num('hardAt', '硬阈值', '单位 k tokens；autoSwitch=开时才可能自动换', 1000),
          num('activeWithinH', '活跃窗口', '只盯最近 N 小时有活动的会话（小时，0=不限）', 1),
          num('autoSwitchAfterMin', '自动换代等待', '提醒后至少等 N 分钟且空闲才自动换（分钟）', 1)),
        h('div', { style: { fontSize: '11px', color: C.text3, marginTop: '6px' } }, '提示：阈值按 1M 上下文默认 50%/75%；休眠项目（窗口内无活动、无在跑批次）会被静默跳过。'),
        msg ? h('div', { style: { fontSize: '11.5px', color: C.text2, marginTop: '4px' } }, msg) : null);
    }

    /* ================= composer 按钮：⇄ 交接（2026-10-20） =================
     * 注册在 conversation.input.left（聊天输入框左侧工具条）。
     * 点击 = 先 POST /n2v/handoff preview（同源，host 插件 v11 路由）→ confirm → run。
     * 与 /handoff 命令、n2v_handoff 工具共用同一套逻辑。
     */
    function HandoffButton(props) {
      const [busy, setBusy] = useState(false);
      const [modal, setModal] = useState(null); // null | {kind:'confirm'|'result'|'error', out?, text?}
      const sid = props && props.sessionId;
      const post = (action) => fetch('/n2v/handoff', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, sessionId: sid }) }).then((r) => r.json());
      const close = () => setModal(null);
      const preview = async () => {
        if (busy || !sid) return;
        setBusy(true);
        try {
          const p = await post('preview');
          if (!p.ok) setModal({ kind: 'error', text: String(p.error || p.out || '预览失败') });
          else setModal({ kind: 'confirm', out: String(p.out || '') });
        } catch (e) { setModal({ kind: 'error', text: String((e && e.message) || e) }); } finally { setBusy(false); }
      };
      const run = async () => {
        setBusy(true);
        try {
          const r = await post('run');
          if (r.ok) setModal({ kind: 'result', text: String(r.out || '已交接') });
          else setModal({ kind: 'error', text: String(r.error || r.out || '交接失败') });
        } catch (e) { setModal({ kind: 'error', text: String((e && e.message) || e) }); } finally { setBusy(false); }
      };
      const btn = h('button', { title: '交接当前会话到下一代（先预览再确认）', disabled: busy || !sid, onClick: preview, style: { ...BTN, padding: '4px 10px' } }, busy ? '交接中…' : '⇄ 交接');
      if (!modal) return btn;
      // 用 DSH 主题 token 自绘确认框（客户端插件 API 里没有公开 dialog 组件；不用 window.confirm，风格统一）
      const card = h('div', { key: 'card', style: {
        width: 'min(520px, calc(100vw - 32px))', maxHeight: '80vh', overflow: 'auto',
        background: 'var(--dsw-alias-bg-layer-1, #1f2329)', color: 'var(--dsw-alias-label-primary, #e8eaf0)',
        border: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.35))', borderRadius: 'var(--radius-card, 14px)',
        boxShadow: '0 24px 64px rgba(0,0,0,.45)', padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '10px',
      } },
        h('div', { key: 't', style: { fontSize: '14px', fontWeight: 700 } },
          modal.kind === 'confirm' ? '交接预览' : modal.kind === 'result' ? '已交接' : '交接失败'),
        h('pre', { key: 'b', style: {
          margin: 0, padding: '10px 12px', background: 'var(--dsw-alias-fill-tsp-secondary, rgba(255,255,255,.05))',
          border: '1px solid var(--dsw-alias-border-soft, rgba(128,128,128,.25))', borderRadius: '10px',
          fontSize: '12.5px', lineHeight: 1.6, whiteSpace: 'pre-wrap', maxHeight: '300px', overflow: 'auto',
          color: 'var(--dsw-alias-label-secondary, #b7bfcc)',
        } }, modal.kind === 'confirm' ? (modal.out || '') : (modal.text || '')),
        h('div', { key: 'f', style: { display: 'flex', justifyContent: 'flex-end', gap: '8px' } },
          modal.kind === 'confirm' ? h('button', { key: 'cancel', style: BTN, disabled: busy, onClick: close }, '取消') : null,
          modal.kind === 'confirm'
            ? h('button', { key: 'ok', style: BTN_PRIMARY, disabled: busy, onClick: run }, busy ? '交接中…' : '确认交接')
            : h('button', { key: 'close', style: BTN_PRIMARY, onClick: close }, '关闭')));
      const overlay = h('div', {
        key: 'n2v-handoff-modal',
        style: { position: 'fixed', inset: 0, zIndex: 2147483000, background: 'rgba(0,0,0,.42)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' },
        onClick: (e) => { if (e.target === e.currentTarget && modal.kind !== 'confirm') close(); },
      }, card);
      return h(React.Fragment, null, btn, ReactDOM.createPortal(overlay, document.body));
    }


    /* ================= 上下文面板 × 交接（2026-10-21） =================
     * 用户原话：「交接和上下文面板也联动一下」。
     *
     * 做法：把 dsh-context 注册的 Context 面板**包一层**（同 key 再注册一个包装组件，
     * 渲染"当前生效的那一个" + 我们的交接块），这样：
     *   · 上下文数字仍是 dsh-context 自己的（同一份投影 contextPressure）；
     *   · 交接块读的是**同一份**压力 + 同一份阈值（GET /n2v/handoff/state，3080 同源，无 CORS）；
     *   · 与 dsh-cost-meter 的包装可叠加（我们包"最后一个非自己的注册"，而不是写死包 dsh-context 原件）。
     * 注意：本块只在装了/启用了 dsh-context 时出现；没装就是普通面板，不报错。
     */
    const HANDOFF_BRIDGE_ID = 'n2v-tools:handoff-bridge';

    function fmtK(n) { return n == null ? '?' : Math.round(n / 1000).toLocaleString() + 'k'; }

    function ContextHandoffBlock(props) {
      const sessionId = props && props.sessionId;
      const useProjection = props && props.useProjection;
      // 本代压力（与 dsh-context 面板同源；跨代端点不可用时也够用）
      const cp = typeof useProjection === 'function' ? useProjection('contextPressure') : null;
      const [gens, setGens] = useState(null);       // GET /n2v/generations（插件 v15+）：同项目各代
      const [state, setState] = useState(null);     // GET /n2v/handoff/state：PUA/专家开关
      const [out, setOut] = useState('');
      const [busy, setBusy] = useState(false);
      const [confirm, setConfirm] = useState('');
      const [note, setNote] = useState('');

      const post = function (body) {
        return fetch('/n2v/handoff', {
          method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' },
          body: JSON.stringify(body),
        }).then(function (r) { return r.json(); });
      };

      const load = useCallback(function () {
        if (!sessionId) return;
        const q = '?session=' + encodeURIComponent(sessionId);
        Promise.all([
          fetch('/n2v/generations' + q, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
          fetch('/n2v/handoff/state' + q, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
        ]).then(function (rs) {
          const g = rs[0] && rs[0].ok ? rs[0] : null;
          setGens(g);
          setState(rs[1] && rs[1].ok ? rs[1] : null);
          setNote(g ? '' : '跨代视图要重启一次 DSH（插件 v15）后才出现；现在只显示本代压力。');
        }).catch(function () { setNote('交接状态读取失败：n2v-tools 插件未就绪。'); });
      }, [sessionId]);

      useEffect(function () { load(); var iv = setInterval(load, 15000); return function () { clearInterval(iv); }; }, [load, sessionId]);

      const act = function (action) {
        if (!sessionId || busy) return;
        setBusy(true); setOut('');
        post({ action: action, sessionId: sessionId }).then(function (j) {
          setOut(((j && (j.out || j.error)) || '(无返回)').toString().slice(0, 4000));
          if (action === 'preview' && j && j.ok) setConfirm('run'); else setConfirm('');
          if (action === 'run' && j && j.ok) load();
        }).catch(function (e) { setOut('调用失败：' + String((e && e.message) || e)); })
          .finally(function () { setBusy(false); });
      };

      if (!sessionId) return null;
      const cfg = (gens && gens.cfg) || (state && state.cfg) || null;
      const win = (gens && gens.rows && gens.rows[0] && gens.rows[0].window) || (cp && cp.contextWindow) || 1000000;
      const soft = cfg && cfg.softAt ? cfg.softAt : Math.round(win * 0.5);
      const hard = cfg && cfg.hardAt ? cfg.hardAt : Math.round(win * 0.75);
      const levelOf = function (tokens) {
        if (tokens == null) return '?';
        return tokens >= hard ? 'hard' : tokens >= soft ? 'soft' : 'ok';
      };
      const levelText = { hard: '硬', soft: '软', ok: '正常', '?': '?' };
      const levelColor = { hard: C.bad, soft: C.warn, ok: C.ok, '?': C.idle };

      // 跨代端点可用就用它；否则退回"只看本代"
      const localTokens = cp && typeof cp.pressureTokens === 'number' ? cp.pressureTokens : null;
      const rows = (gens && Array.isArray(gens.rows) && gens.rows.length)
        ? gens.rows
        : [{ sessionId: sessionId, gen: null, current: true, present: true, tokens: localTokens, window: win, pct: localTokens == null ? null : Math.round((localTokens / win) * 1000) / 10, level: levelOf(localTokens), running: null, updatedAt: null }];
      const cur = rows.filter(function (r) { return r.current; })[0] || rows[0];
      const others = (gens && gens.others) || [];

      const advice = (function () {
        if (!cur || cur.pct == null) return '本代读数不可用（可能是空会话/刚创建）。';
        if (cur.level === 'hard') return cur.running
          ? '已过**硬阈值**且仍在跑：先把当前任务收尾，空闲后立刻交接（看门狗也会自动换）。'
          : '已过**硬阈值**：尽快交接，别在本代再开新长任务。';
        if (cur.level === 'soft') return cur.running
          ? '已过**软阈值**：把手上这件事跑完就交接，别再开新长任务。'
          : '已过**软阈值**：现在就是任务边界，可以交接。';
        return '压力**正常**：不必为了上下文交接；只有"要换人接手/想清掉前缀"时才主动交接。';
      })();

      const rowLine = function (r) {
        const bg = levelColor[r.level] || C.idle;
        return h('div', { key: r.sessionId, style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11.5px', lineHeight: 1.9, opacity: r.present === false ? 0.45 : 1 } },
          h('span', { style: { width: '86px', color: r.current ? C.text : C.text3, fontWeight: r.current ? 700 : 400 } },
            (r.gen ? 'gen' + r.gen : '本代') + (r.current ? ' ●' : '')),
          h('span', { style: { width: '56px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' } }, r.pct == null ? '—' : r.pct.toFixed(1) + '%'),
          h('span', { style: { flex: 1, height: '6px', borderRadius: '999px', background: C.bg2, position: 'relative', overflow: 'hidden', border: C.border } },
            h('span', { style: { position: 'absolute', left: 0, top: 0, bottom: 0, width: Math.max(0, Math.min(100, r.pct || 0)) + '%', background: bg } })),
          h('span', { style: { width: '30px', color: bg, fontWeight: 600 } }, levelText[r.level] || '?'),
          h('span', { style: { width: '34px', color: C.text3 } }, r.running ? '⏳跑' : (r.running === false ? '空闲' : '')),
          h('span', { style: { width: '34px', color: C.text3 } }, r.present === false ? '已删' : ''));
      };

      return h('section', { 'data-n2v-handoff-block': true, style: { margin: '14px 0 4px', padding: '12px 14px', background: C.bg, border: C.border, borderRadius: 'var(--radius-card, 12px)', display: 'flex', flexDirection: 'column', gap: '8px' } },
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
          h('div', { style: { fontSize: '13px', fontWeight: 700 } }, '⇄ 该不该交接（同项目跨代）'),
          h('div', { style: { display: 'flex', gap: '6px' } },
            h('button', { style: { ...BTN, padding: '3px 9px', fontSize: '11.5px' }, disabled: busy, onClick: load }, '刷新'),
            h('button', { style: { ...BTN, padding: '3px 9px', fontSize: '11.5px' }, disabled: busy, onClick: function () { act('preview'); } }, busy ? '…' : '预览'),
            confirm === 'run'
              ? h('button', { style: { ...BTN_PRIMARY, padding: '3px 9px', fontSize: '11.5px' }, disabled: busy, onClick: function () { act('run'); } }, busy ? '交接中…' : '确认交接')
              : null)),
        h('div', { style: { fontSize: '11.5px', color: C.text3 } },
          (gens && gens.project ? ('项目 ' + gens.project + ' · 当前 gen' + (gens.gen || 1)) : '未绑定 n2v 项目（通用会话）')
          + (gens && gens.autoAt ? (' · 上次交接 ' + new Date(gens.autoAt).toLocaleString()) : '')
          + (gens && gens.historyCount ? (' · 可回溯 ' + gens.historyCount + ' 代') : '')),
        h('div', { style: { display: 'flex', flexDirection: 'column' } }, rows.map(rowLine)),
        h('div', { style: { fontSize: '11.5px', color: C.text3, lineHeight: 1.55 } },
          '阈值：软 ' + fmtK(soft) + ' · 硬 ' + fmtK(hard) + (cfg && cfg.softAt ? '（工作台配置）' : '（默认 50%/75%）')),
        h('div', { style: { fontSize: '12px', color: C.text2, lineHeight: 1.6, padding: '6px 8px', background: C.bg2, borderRadius: '8px' } }, advice),
        others.length ? h('div', { style: { fontSize: '11px', color: C.text3, lineHeight: 1.6 } },
          '其它活跃项目：' + others.map(function (o) { return o.project + ' gen' + o.gen + ' ' + (o.pct == null ? '—' : o.pct.toFixed(0) + '%') + '(' + (levelText[o.level] || '?') + ')'; }).join(' · ')) : null,
        note ? h('div', { style: { fontSize: '11px', color: C.text3, lineHeight: 1.5 } }, note) : null,
        out ? h('pre', { style: { margin: 0, padding: '8px 10px', background: C.bg2, border: C.border, borderRadius: '8px', fontSize: '11.5px', lineHeight: 1.6, whiteSpace: 'pre-wrap', maxHeight: '220px', overflow: 'auto', color: C.text2 } }, out) : null,
        h('div', { style: { fontSize: '10.5px', color: C.text3, lineHeight: 1.5 } },
          '每代会话有各自的上下文面板（这块就是本代的）；表里按项目把各代摆在一起，只用来看"该不该换"。交接后新代从 0 开始。'));

    }

    // 把 dsh-context 的面板包一层。返回 disposer（页面热更新/卸载时调用）。
    function installContextHandoffBridge(ctx) {
      const slots = ctx && ctx.slots;
      if (!slots || !['entries', 'register', 'subscribe'].every(function (k) { return typeof slots[k] === 'function'; })) return function () {};
      const TARGETS = [
        ['sidebar.right.pane.tab', 'key', 'dsh-context'],
        ['conversation.view', 'id', 'context'],
      ];
      const wrapped = new Map();
      const offs = [];
      let alive = true;
      const pick = function (name, keyField, keyVal) {
        const list = (slots.entries(name) || []).filter(function (v) {
          return v && v.options && v.options[keyField] === keyVal && v.registrant !== HANDOFF_BRIDGE_ID;
        });
        return list.length ? list[list.length - 1] : null;   // 包"当前生效的那一个"，这样能与别的包装叠加
      };
      const ensure = function (name, keyField, keyVal) {
        if (!alive) return;
        const orig = pick(name, keyField, keyVal);
        const cur = wrapped.get(name);
        if (!orig || typeof orig.component !== 'function') { if (cur) { try { cur.dispose(); } catch (e) { /* ignore */ } wrapped.delete(name); } return; }
        if (cur && cur.original === orig) return;
        if (cur) { try { cur.dispose(); } catch (e) { /* ignore */ } wrapped.delete(name); }
        const Comp = function (props) {
          return h(React.Fragment, null,
            h(orig.component, props),
            h(ContextHandoffBlock, { sessionId: props && props.sessionId, useProjection: props && props.useProjection }));
        };
        try {
          const dispose = slots.register({ name: name, ...orig.options, inject: orig.inject, locale: orig.locale, registrant: HANDOFF_BRIDGE_ID }, Comp);
          wrapped.set(name, { original: orig, component: Comp, dispose: dispose });
        } catch (e) {
          console.warn('[n2v] 上下文面板交接块注册失败（' + name + '）：', e);
        }
      };
      TARGETS.forEach(function (ti) {
        const name = ti[0]; const keyField = ti[1]; const keyVal = ti[2];
        ensure(name, keyField, keyVal);
        try { offs.push(slots.subscribe(name, function () { ensure(name, keyField, keyVal); })); } catch (e) { /* 老版本没有 subscribe */ }
      });
      return function () {
        alive = false;
        offs.splice(0).forEach(function (off) { try { off(); } catch (e) { /* ignore */ } });
        wrapped.forEach(function (w) { try { w.dispose(); } catch (e) { /* ignore */ } });
        wrapped.clear();
      };
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const regManager = () => {
          ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'tool-manager' }, ManagerPanel));
          ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: 'tool-manager', order: 60, label: () => '工具管理器' }, ManagerIcon));
        };
        const regPalace = () => {
          ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'skill-palace' }, PalacePanel));
          ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: 'skill-palace', order: 62, label: () => '技能宫殿' }, PalaceIcon));
        };
        // 打开 Web UI 就顺手把管理器拉起来：面板要读 8890 的 features（决定挂不挂两个图标），
        // 管理器没起来时连入口开关都读不到。已在运行 ⇒ 只是一次端口探测，代价极小。
        try { ensureManager(); } catch (e) { /* ignore */ }
        // 入口开关在面板内设置；刷新页面后按 config/features.json 决定挂不挂图标。
        fetch(API + '/api/features', { cache: 'no-store' }).then((r) => r.json()).then((j) => {
          const f = (j && j.features) || {};
          if (f.toolManager !== false) regManager();
          if (f.skillPalace !== false) regPalace();
        }).catch(() => { regManager(); regPalace(); });
        // 上下文面板 × 交接（2026-10-21）：在 dsh-context 面板里追加「交接就绪」块。
        //   不依赖工具管理器/宫殿两个开关；装了 dsh-context 才出现，没装静默跳过。
        try {
          // Cordis effect 要的是「返回 disposer 的函数」，不是 disposer 本身（传错会在卸载时不清理）
          ctx.effect(() => installContextHandoffBridge(ctx), 'n2v: context panel handoff bridge');
        } catch (e) { console.warn('[n2v] 交接块挂载失败：', e); }
        // 聊天框「交接」按钮：不依赖上面两个面板开关，任何会话都能用。
        try {
          ctx.slots.inject('conversation.input.left', () => ctx.slots.register(
            { name: 'conversation.input.left', id: 'n2v-handoff', order: 40, label: () => '交接' },
            (props) => h(HandoffButton, { sessionId: props && props.sessionId }),
          ));
        } catch (e) { /* 旧版本没有该槽位时静默跳过 */ }
      },
    };
  },
});

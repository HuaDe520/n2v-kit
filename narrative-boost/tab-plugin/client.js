// narrative-boost 右侧栏 tab —— Client 半边（DSH client module 格式：window.__ModuleLoader__）
window.__ModuleLoader__.load({
  id: '@local/dsh-narrative-boost-tab',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useCallback, useRef } = React;

    const API = '/api/narrative-boost';
    const TAB_ID = 'narrative-boost-tab';
    const TAB_KIND = 'narrative-boost';
    const LABEL = { hud: '叙事状态 HUD', sceneCard: '场景前置卡', rules: '硬指令 9 条', lint: '零 token 检查', judge: 'LLM 评审', novelForge: '长篇硬约束' };
    const OPTS = { sceneCard: ['mode', ['inline', 'warn', 'enforce']], rules: ['profile', ['full', 'minimal']], lint: ['gate', ['warn', 'block']] };

    const line = { borderTop: '1px solid rgba(128,128,128,0.25)' };
    const btn = { background: '#3b6fd4', color: '#fff', border: 0, borderRadius: 6, padding: '5px 12px', font: 'inherit', cursor: 'pointer' };
    const ghost = { ...btn, background: 'rgba(128,128,128,0.18)', color: 'inherit' };
    const input = { background: 'rgba(128,128,128,0.12)', color: 'inherit', border: '1px solid rgba(128,128,128,0.3)', borderRadius: 5, padding: '3px 6px', font: 'inherit' };

    async function api(p, init) {
      const r = await fetch(API + p, init);
      const ct = r.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
        return j;
      }
      const t = await r.text();
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return t;
    }

    function Switch({ on, onChange, title, sub, extra }) {
      return h('div', { style: { ...line, display: 'flex', gap: 10, padding: '9px 0', alignItems: 'flex-start' } },
        h('label', { style: { position: 'relative', width: 38, height: 21, flex: 'none', marginTop: 2 } },
          h('input', {
            type: 'checkbox', checked: !!on, onChange: (e) => onChange(e.target.checked),
            style: { opacity: 0, width: 0, height: 0, position: 'absolute' },
          }),
          h('span', {
            'aria-hidden': true,
            style: {
              position: 'absolute', inset: 0, borderRadius: 999, cursor: 'pointer',
              background: on ? '#3ecf8e' : 'rgba(128,128,128,0.45)', transition: 'background .15s',
            },
          }),
          h('span', {
            'aria-hidden': true,
            style: {
              position: 'absolute', width: 15, height: 15, left: 3, top: 3, borderRadius: '50%',
              background: '#fff', transition: 'transform .15s', transform: on ? 'translateX(17px)' : 'none',
              pointerEvents: 'none',
            },
          })),
        h('div', { style: { minWidth: 0, flex: 1 } },
          h('div', { style: { fontWeight: 600, fontSize: 13 } }, title),
          sub ? h('div', { style: { fontSize: 11.5, opacity: 0.62, lineHeight: 1.5, marginTop: 1 } }, sub) : null,
          extra || null));
    }

    function Panel() {
      const [cfg, setCfg] = useState(null);
      const [msg, setMsg] = useState('');
      const [err, setErr] = useState('');
      const [draft, setDraft] = useState('');
      const [report, setReport] = useState(null);
      const dirty = useRef(false);

      const load = useCallback(async () => {
        try {
          const j = await api('/status');
          if (!dirty.current) setCfg(j.config);
          setErr('');
        } catch (e) { setErr(String(e.message || e)); }
      }, []);

      useEffect(() => { load(); }, [load]);

      const patch = (fn) => {
        dirty.current = true;
        setCfg((c) => {
          const next = JSON.parse(JSON.stringify(c));
          fn(next);
          return next;
        });
        setMsg('有未保存改动');
      };

      const save = async () => {
        setMsg('保存中…');
        try {
          const j = await api('/config', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ layer: cfg.layer, autoDispatch: cfg.autoDispatch, route: cfg.route }),
          });
          dirty.current = false;
          setCfg(j.config);
          setMsg('已保存 ' + j.savedAt);
        } catch (e) { setMsg('保存失败：' + e.message); }
      };

      const copy = async (path, label) => {
        try {
          const t = await api(path);
          await navigator.clipboard.writeText(t);
          setMsg(label + '已复制（' + t.length + ' 字符）');
        } catch (e) { setMsg('复制失败：' + e.message); }
      };

      const runLint = async () => {
        if (!draft.trim()) { setMsg('先粘一段稿子'); return; }
        try {
          const j = await api('/lint', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ text: draft }),
          });
          setReport(j.report);
          setMsg('');
        } catch (e) { setMsg('检查失败：' + e.message); }
      };

      if (err) return h('div', { style: { padding: 14, fontSize: 12.5, opacity: 0.8 } }, '接口不可用：' + err);
      if (!cfg) return h('div', { style: { padding: 14, fontSize: 12.5, opacity: 0.6 } }, '读取中…');

      return h('div', { style: { padding: '12px 14px 28px', fontSize: 12.5, lineHeight: 1.6 } },
        h('div', { style: { fontWeight: 700, fontSize: 14, marginBottom: 2 } }, '叙事补偿'),
        h('div', { style: { opacity: 0.55, fontSize: 11.5, marginBottom: 8 } },
          '改完点保存，立即生效。预设「叙事模式」里的硬指令是静态文本，不随这里变。'),

        cfg.autoDispatch ? h(Switch, {
          on: cfg.autoDispatch.enabled,
          title: '自动派叙事子代理',
          sub: '遇到写小说/台词/旁白这类任务时，先派子代理并附 brief；关掉则自己写。',
          onChange: (v) => patch((c) => { c.autoDispatch.enabled = v; }),
        }) : null,

        ...['hud', 'sceneCard', 'rules', 'lint', 'judge', 'novelForge'].map((k) => {
          const l = cfg.layer[k];
          const opt = OPTS[k];
          return h(Switch, {
            key: k,
            on: l.enabled,
            title: LABEL[k],
            sub: l.why,
            extra: opt ? h('div', { style: { marginTop: 5 } }, h('select', {
              value: l[opt[0]], style: input,
              onChange: (e) => patch((c) => { c.layer[k][opt[0]] = e.target.value; }),
            }, opt[1].map((v) => h('option', { key: v, value: v }, v)))) : null,
            onChange: (v) => patch((c) => { c.layer[k].enabled = v; }),
          });
        }),

        h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', margin: '12px 0 10px' } },
          h('button', { style: btn, onClick: save }, '保存'),
          h('button', { style: ghost, onClick: () => copy('/prompt', '提示块') }, '复制提示块'),
          h('button', { style: ghost, onClick: () => copy('/brief', '子代理 brief') }, '复制 brief')),
        msg ? h('div', { style: { fontSize: 11.5, opacity: 0.75, marginBottom: 8 } }, msg) : null,

        h('div', { ...line, paddingTop: 10 },
          h('div', { style: { fontWeight: 600, marginBottom: 5 } }, '验稿'),
          h('textarea', {
            value: draft, onChange: (e) => setDraft(e.target.value),
            placeholder: '粘一段稿子，点检查',
            style: { width: '100%', minHeight: 90, resize: 'vertical', ...input, lineHeight: 1.65 },
          }),
          h('div', { style: { marginTop: 6 } }, h('button', { style: btn, onClick: runLint }, '检查')),
          report ? h('div', { style: { marginTop: 8 } },
            h('div', { style: { fontWeight: 600, color: report.veto ? '#ef5350' : report.total >= 85 ? '#3ecf8e' : '#f5a623' } },
              '总分 ' + report.total + '/100' + (report.veto ? ' · 命中否决：' + report.veto_ids.join('、') : '')),
            report.items.filter((i) => i.count > 0).map((i) => h('div', { key: i.id, style: { marginTop: 4, opacity: 0.85 } },
              (i.score >= 2 ? '◦ ' : '× ') + i.name + ' · ' + i.count + ' 处 → ' + i.hint)),
            h('div', { style: { marginTop: 6, opacity: 0.55, fontSize: 11 } },
              '判不了：' + report.needsJudge.join('、'))) : null),
      );
    }

    function tabDefinition() {
      return {
        id: TAB_ID,
        kind: TAB_KIND,
        priority: 'extension',
        title: () => '✍ 叙事',
        guide: [{ order: 88, title: () => '叙事补偿', description: () => '开关 / 验稿 / 子代理 brief' }],
      };
    }

    return {
      inject: ['slots', 'sidebarRightTabs', 'sidebarRight'],
      apply(ctx) {
        ctx.effect(() => ctx.sidebarRightTabs.register(tabDefinition()), 'narrative-boost-tab: 右侧栏 tab 类型');
        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: TAB_ID,
        }, Panel)), 'narrative-boost-tab: tab 内容');
      },
    };
  },
});

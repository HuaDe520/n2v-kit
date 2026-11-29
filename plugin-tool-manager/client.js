// @local/n2v-tool-manager —— 浏览器半边
// 侧栏「工具管理器」图标 + main 面板（内嵌 127.0.0.1:8890 的管理器）。
// 管理器是独立进程；本插件只负责把它放进 Harness Web UI 的侧栏/主面板。
window.__ModuleLoader__.load({
  id: '@local/n2v-tool-manager',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const PANEL_ID = 'tool-manager';
    const MANAGER_URL = 'http://127.0.0.1:8890/';

    function Icon({ size = 18, active = false }) {
      return h('svg', {
        viewBox: '0 0 24 24',
        width: size,
        height: size,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        style: { display: 'block', opacity: active ? 1 : 0.82 },
      },
      h('rect', { x: 3, y: 4, width: 18, height: 7, rx: 2 }),
      h('rect', { x: 3, y: 13, width: 18, height: 7, rx: 2 }),
      h('circle', { cx: 7, cy: 7.5, r: 0.9, fill: 'currentColor', stroke: 'none' }),
      h('circle', { cx: 7, cy: 16.5, r: 0.9, fill: 'currentColor', stroke: 'none' }),
      h('path', { d: 'M11 7.5h6M11 16.5h6' }));
    }

    function Panel() {
      return h('div', { style: { height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' } },
        h('iframe', {
          src: MANAGER_URL,
          title: 'n2v / s2v 工具管理器',
          style: { flex: 1, width: '100%', border: 0, display: 'block', minHeight: '640px', background: 'transparent' },
        }));
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, Panel));
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 60,
          label: () => '工具管理器',
        }, Icon));
      },
    };
  },
});

#!/usr/bin/env node
/**
 * manager/server.mjs —— n2v/s2v 工具管理器（127.0.0.1:8890）
 *
 * 只做本机回环：状态 / 起停 / 打开 / 日志 / 同步体检 / 快捷方式。
 * 所有动作都转调 `node D:/dsh/n2v-kit/kit.mjs`，避免第二套服务逻辑（双份必漂移）。
 */

/* --- 可移植根（2026-11-30）：所有本机绝对路径都可被环境变量覆盖 ---
 * N2V_KIT / N2V_PROJECTS / N2V_OUTPUT / N2V_UI；未设置时回退到本机默认值（行为与旧版完全一致）。
 * install.ps1 会写入这四个用户级环境变量 ⇒ clone 到任意路径都能跑。 */
function n2vRoot(kind) {
  const d = { kit: 'D:/dsh/n2v-kit', projects: 'D:/dsh/n2v-projects', output: 'D:/dsh/output', ui: 'D:/dsh/script-to-video-ui' }
  const v = process.env['N2V_' + String(kind).toUpperCase()]
  return (v && String(v).trim()) || d[kind]
}

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { PROFILE as USER_PROFILE } from '../palace/preferences.mjs';
import { ensureMigrated, listRecords, addRecord, reviewRecord, confirmRecord, buildInjection, stats as prefStats, dueRecords } from '../palace/prefs-store.mjs';
import { parseRoom } from '../palace/palace-lib.mjs';
import { readFeatures, writeFeatures, DEFAULTS as FEATURE_DEFAULTS } from '../shared/features.mjs';

const KIT = n2vRoot('kit');
const KITCLI = `${KIT}/kit.mjs`;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.KIT_MANAGER_PORT || 8890);
const LOGS = {
  workbench: n2vRoot('ui') + '/n2v-workbench.log',
  workshop: n2vRoot('ui') + '/stv-server.log',
  comfy: 'D:/dsh/comfy-out.log',
  manager: `${KIT}/.run/manager.log`,
  monitor: `${KIT}/.run/monitor.log`,
  comfywatch: n2vRoot('ui') + '/watch-services.log',
};

function runKit(args, timeout = 120000) {
  return new Promise((resolve) => {
    const chunks = [];
    const p = spawn(process.execPath, [KITCLI, ...args], { windowsHide: true });
    const timer = setTimeout(() => { try { p.kill(); } catch { } chunks.push('\n[timeout]'); }, timeout);
    p.stdout.on('data', (d) => chunks.push(String(d)));
    p.stderr.on('data', (d) => chunks.push(String(d)));
    p.on('close', (code) => { clearTimeout(timer); resolve({ code: code ?? 1, out: chunks.join('') }); });
    p.on('error', (e) => { clearTimeout(timer); resolve({ code: 1, out: String(e.message) }); });
  });
}

function json(res, code, obj) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function runNode(args, timeout = 60000) {
  return new Promise((resolve) => {
    const chunks = [];
    const p = spawn(process.execPath, args, { windowsHide: true });
    const timer = setTimeout(() => { try { p.kill(); } catch { } chunks.push('\n[timeout]'); }, timeout);
    p.stdout.on('data', (d) => chunks.push(String(d)));
    p.stderr.on('data', (d) => chunks.push(String(d)));
    p.on('close', (code) => { clearTimeout(timer); resolve({ code: code ?? 1, out: chunks.join('') }); });
    p.on('error', (e) => { clearTimeout(timer); resolve({ code: 1, out: String(e.message) }); });
  });
}

function palaceSummary() {
  const idx = JSON.parse(fs.readFileSync(`${KIT}/palace/index.json`, 'utf8'));
  const domains = {};
  for (const [dk, dom] of Object.entries(idx.domains || {})) {
    const rooms = {};
    for (const [room, r] of Object.entries(dom.rooms || {})) {
      rooms[room] = { type: r.type, shared: !!r.shared, slotCount: (r.slots || []).length, trigger: r.trigger || '', gates: r.gates || '' };
    }
    domains[dk] = { label: dom.label || dk, rooms };
  }
  return {
    generatedAt: idx.generatedAt,
    stats: idx.stats,
    preferences: (() => {
      try { ensureMigrated(); const s = prefStats(); const secs = [...new Set(listRecords().map((r) => r.section))]; return { count: s.total, ...s, sections: secs }; }
      catch { return { count: 0, sections: [] }; }
    })(),
    domains,
    routes: (idx.routes || []).map((r) => ({ id: r.id, domain: r.domain, room: r.room, action: r.action, shared: !!r.shared, lookup: !!r.lookup, stops: (r.stops || []).length, gates: r.gates || '' })),
  };
}
function body(req) {
  return new Promise((resolve) => {
    let s = '';
    req.on('data', (c) => { s += c; if (s.length > 64 * 1024) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(s || '{}')); } catch { resolve({}); } });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const p = url.pathname;
  const origin = req.headers.origin || '';
  if (/^http:\/\/(127\.0\.0\.1|localhost):3080$/.test(origin)) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('access-control-allow-methods', 'GET,POST,OPTIONS');
    res.setHeader('access-control-allow-headers', 'content-type');
    res.setHeader('vary', 'origin');
  }
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  try {
    if (p === '/' || p === '/index.html') {
      const html = fs.readFileSync(path.join(HERE, 'index.html'));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(html);
    }
    if (p === '/api/ping') return json(res, 200, { ok: true, port: PORT });
    if (p === '/api/features' && req.method === 'GET') {
      return json(res, 200, { ok: true, features: readFeatures(), defaults: FEATURE_DEFAULTS, file: n2vRoot('kit') + '/config/features.json' });
    }
    if (p === '/api/features' && req.method === 'POST') {
      try { const b = await body(req); return json(res, 200, { ok: true, features: writeFeatures(b) }); }
      catch (e) { return json(res, 400, { ok: false, error: String(e.message || e) }); }
    }
    if (p === '/api/state') {
      const r = await runKit(['status', '--json'], 30000);
      try { return json(res, 200, { ok: true, at: Date.now(), services: JSON.parse(r.out.match(/\[[\s\S]*\]/)?.[0] || '[]') }); }
      catch { return json(res, 200, { ok: false, error: r.out }); }
    }
    // 看门狗配置（2026-10-20）：**代理到 workbench 的 /api/auto-config**，避免两套默认值/校验（双份必漂移）。
    if (p === '/api/watchdog') {
      const url2 = 'http://127.0.0.1:8898/api/auto-config';
      try {
        const init = req.method === 'POST'
          ? { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: await (async () => { const chunks = []; for await (const c of req) chunks.push(c); return Buffer.concat(chunks).toString('utf8') || '{}'; })() }
          : { method: 'GET' };
        const r = await fetch(url2, init);
        const text = await r.text();
        return json(res, r.status, { ok: r.ok, source: 'workbench:/api/auto-config', config: (() => { try { return JSON.parse(text); } catch { return text; } })() });
      } catch (e) {
        return json(res, 502, { ok: false, error: 'workbench 8898 不可达：' + String(e.message || e) + ' ⇒ 先 n2v_service action=ensure name=workbench' });
      }
    }
    if (p === '/api/logs') {
      const name = url.searchParams.get('name') || 'workbench';
      const lines = Math.min(400, Math.max(10, Number(url.searchParams.get('lines') || 80)));
      const file = LOGS[name];
      if (!file) return json(res, 404, { ok: false, error: 'unknown log' });
      let text = '';
      try { text = fs.readFileSync(file, 'utf8').split('\n').slice(-lines).join('\n'); } catch { text = `(no log: ${file})`; }
      return json(res, 200, { ok: true, name, file, text });
    }
    if (p === '/api/sync') {
      const r = await runKit(['sync', '--check', '--prune'], 90000);
      return json(res, 200, { ok: r.code === 0, code: r.code, out: r.out });
    }
    if (p === '/api/plugins') {
      const r = await runKit(['plugins', 'status', '--json'], 60000);
      try { return json(res, 200, { ok: true, ...JSON.parse(r.out) }); }
      catch { return json(res, 200, { ok: false, out: r.out }); }
    }
    if (p === '/api/palace') {
      try { return json(res, 200, { ok: true, ...palaceSummary() }); }
      catch (e) { return json(res, 500, { ok: false, error: String(e.message || e) }); }
    }
    if (p === '/api/palace/route') {
      const key = String(url.searchParams.get('key') || '');
      if (!/^[a-z0-9._-]+$/i.test(key)) return json(res, 400, { ok: false, error: 'bad route key' });
      const r = await runNode([`${KIT}/palace/_exp-for2.mjs`, key], 90000);
      return json(res, 200, { ok: r.code === 0, key, text: r.out.slice(0, 120000) });
    }
    if (p === '/api/palace/preferences' && req.method === 'GET') {
      try {
        ensureMigrated();
        const items = listRecords();
        return json(res, 200, {
          ok: true, file: USER_PROFILE, root: n2vRoot('output') + '/experience/prefs/user',
          sections: [...new Set(items.map((x) => x.section))],
          stats: prefStats(), due: dueRecords(), items,
        });
      } catch (e) { return json(res, 500, { ok: false, error: String(e.message || e) }); }
    }
    if (p === '/api/palace/preferences' && req.method === 'POST') {
      try {
        const b = await body(req);
        const supersedes = Array.isArray(b.supersedes) ? b.supersedes.map(String) : (b.supersedes ? [String(b.supersedes)] : []);
        const r = addRecord({ text: String(b.text || ''), section: String(b.section || ''), source: String(b.source || '技能宫殿 UI'), supersedes });
        // 2026-10-19：写入真源后**立即重建注入**——addRecord 只写 prefs/user/*.md + 镜像 user-profile.md，
        //   不重建 prefs-inject.md ⇒ 手点 UI 会留下"真源新、注入旧"的双份漂移（工具侧 n2v_prefs add 已这么做，这里对齐）。
        let injected = null;
        try { injected = buildInjection(); } catch { /* 注入失败不挡写入，UI 可手动 inject */ }
        return json(res, 200, { ok: true, ...r, injected, items: listRecords(), stats: prefStats() });
      } catch (e) { return json(res, 400, { ok: false, error: String(e.message || e) }); }
    }
    if (p === '/api/palace/preferences/review' && req.method === 'POST') {
      try {
        const b = await body(req);
        const r = reviewRecord(String(b.id || ''), Number(b.grade));
        // 复习会改 status/importance/confidence（都影响注入排序）⇒ 同步重建，避免注入与真源不一致
        let injected = null;
        try { injected = buildInjection(); } catch { /* ignore */ }
        return json(res, 200, { ok: true, ...r, injected, items: listRecords(), stats: prefStats() });
      } catch (e) { return json(res, 400, { ok: false, error: String(e.message || e) }); }
    }
    if (p === '/api/palace/preferences/confirm' && req.method === 'POST') {
      try {
        const b = await body(req);
        const r = confirmRecord(String(b.id || ''));
        // 确认会改 status（confirmed 才进注入）⇒ 同步重建
        let injected = null;
        try { injected = buildInjection(); } catch { /* ignore */ }
        return json(res, 200, { ok: true, ...r, injected, items: listRecords(), stats: prefStats() });
      } catch (e) { return json(res, 400, { ok: false, error: String(e.message || e) }); }
    }
    if (p === '/api/palace/preferences/inject' && req.method === 'POST') {
      try { ensureMigrated(); const r = buildInjection(); return json(res, 200, { ok: true, ...r, stats: prefStats() }); }
      catch (e) { return json(res, 400, { ok: false, error: String(e.message || e) }); }
    }
    if (p === '/api/palace/room') {
      const name = String(url.searchParams.get('name') || '');
      const idx = JSON.parse(fs.readFileSync(`${KIT}/palace/index.json`, 'utf8'));
      let found = null;
      for (const [dk, dom] of Object.entries(idx.domains || {})) {
        if (dom.rooms && dom.rooms[name]) { found = { dk, meta: dom.rooms[name] }; break; }
      }
      if (!found) return json(res, 404, { ok: false, error: 'unknown room' });
      const parsed = parseRoom(name, true);
      const slots = parsed.slots.map((s) => ({ coord: s.coord, slot: s.slot, placard: s.placard, date: s.date, datePrecision: s.datePrecision, line: s.line, body: (s.bodyText || '').slice(0, 20000) }));
      return json(res, 200, { ok: true, room: { name, domain: found.dk, type: found.meta.type, shared: !!found.meta.shared, trigger: found.meta.trigger || '', gates: found.meta.gates || '', slotCount: slots.length }, slots });
    }
    if (p === '/api/palace/slot') {
      const coord = String(url.searchParams.get('coord') || '');
      const m = coord.match(/^(stv|n2v|shared)\.([^#]+)#(.+)$/);
      if (!m) return json(res, 400, { ok: false, error: 'bad coord' });
      const parsed = parseRoom(m[2], true);
      const slot = parsed.slots.find((s) => s.coord === coord);
      if (!slot) return json(res, 404, { ok: false, error: 'unknown slot' });
      return json(res, 200, { ok: true, slot: { coord: slot.coord, placard: slot.placard, date: slot.date, datePrecision: slot.datePrecision, line: slot.line, body: (slot.bodyText || '').slice(0, 60000) } });
    }
    if (p === '/api/palace/search') {
      const q = String(url.searchParams.get('q') || '').trim();
      if (!q) return json(res, 200, { ok: true, q, results: [] });
      const idx = JSON.parse(fs.readFileSync(`${KIT}/palace/index.json`, 'utf8'));
      const results = [];
      const needle = q.toLowerCase();
      for (const [dk, dom] of Object.entries(idx.domains || {})) {
        for (const room of Object.keys(dom.rooms || {})) {
          const parsed = parseRoom(room, true);
          for (const s of parsed.slots) {
            const hay = (s.bodyText || '') + ' ' + s.placard + ' ' + s.coord;
            if (hay.toLowerCase().includes(needle)) {
              const at = (s.bodyText || '').toLowerCase().indexOf(needle);
              results.push({ coord: s.coord, room, domain: dk, placard: s.placard, date: s.date, snippet: (s.bodyText || '').slice(Math.max(0, at - 60), at + 160).replace(/\s+/g, ' ') });
              if (results.length >= 40) return json(res, 200, { ok: true, q, results });
            }
          }
        }
      }
      return json(res, 200, { ok: true, q, results });
    }
    if (p === '/api/palace/check' || p === '/api/palace/rebuild') {
      const script = p.endsWith('rebuild') ? 'build-palace.mjs' : '_chk-palace.mjs';
      const r = await runNode([`${KIT}/palace/${script}`], 120000);
      return json(res, 200, { ok: r.code === 0, code: r.code, out: r.out.slice(0, 20000) });
    }
    if (p === '/api/shortcuts') {
      const r = await runKit(['shortcuts', '--check'], 30000);
      return json(res, 200, { ok: r.code === 0, out: r.out });
    }
    if (p === '/api/action' && req.method === 'POST') {
      const b = await body(req);
      const action = String(b.action || '');
      const name = String(b.name || '');
      if (!['start', 'stop', 'restart', 'open'].includes(action)) return json(res, 400, { ok: false, error: 'bad action' });
      if (action === 'stop' && name === 'manager') return json(res, 400, { ok: false, error: 'refuse to stop manager from itself' });
      const r = await runKit([action, name], action === 'open' ? 60000 : 150000);
      return json(res, 200, { ok: r.code === 0, code: r.code, out: r.out });
    }
    return json(res, 404, { ok: false, error: 'not found' });
  } catch (e) {
    return json(res, 500, { ok: false, error: String(e?.message || e) });
  }
});

server.listen(PORT, '127.0.0.1', () => console.log(`[manager] http://127.0.0.1:${PORT}/`));

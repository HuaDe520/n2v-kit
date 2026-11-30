// narrative-boost 图形化开关面板（零依赖，仅本机）
//   node narrative-panel.mjs            → http://127.0.0.1:7799
//   node narrative-panel.mjs 7801       → 换端口
// 它只读写 narrative.config.json；不改宿主 cordis.patch.yml，不重启任何东西。

import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { lint } from './narrative-lint.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CFG = join(HERE, 'narrative.config.json');
const BLOCKS = join(HERE, 'prompt-blocks.json');
const PORT = Number(process.argv[2] ?? 7799);
const LAYERS = ['hud', 'sceneCard', 'rules', 'lint', 'judge', 'novelForge'];

const readCfg = () => JSON.parse(readFileSync(CFG, 'utf8'));
const readBlocks = () => JSON.parse(readFileSync(BLOCKS, 'utf8'));

function composePrompt(profile, withHud, withCard, cfg) {
  const { blocks, profiles } = readBlocks();
  const p = profiles[profile] ? profile : 'full';
  const out = [];
  if (cfg.layer.rules.enabled) for (const b of profiles[p].blocks) out.push(blocks[b] ?? `<!-- 缺块 ${b} -->`);
  else out.push('<!-- rules 已关闭：没有叙事硬约束 -->');
  if (withCard && cfg.layer.sceneCard.enabled) out.push(blocks.sceneCardNote);
  if (withHud && cfg.layer.hud.enabled) out.push(blocks.hud);
  return out.join('\n\n');
}

const json = (res, code, data) => {
  const body = JSON.stringify(data);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
};
const text = (res, code, body, type = 'text/plain; charset=utf-8') => {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
};

const server = createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    return text(res, 200, PAGE, 'text/html; charset=utf-8');
  }

  if (req.method === 'GET' && url.pathname === '/api/status') {
    const cfg = readCfg();
    return json(res, 200, {
      config: cfg,
      layers: LAYERS,
      profiles: Object.keys(readBlocks().profiles),
      configPath: CFG,
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/config') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const patch = JSON.parse(body || '{}');
        const cfg = readCfg();
        for (const k of LAYERS) {
          const inc = patch.layer?.[k];
          if (!inc) continue;
          for (const f of ['enabled', 'mode', 'gate', 'profile']) {
            if (inc[f] !== undefined) cfg.layer[k][f] = inc[f];
          }
        }
        if (patch.route) for (const f of ['model', 'reasoningEffort', 'apply']) if (patch.route[f] !== undefined) cfg.route[f] = patch.route[f];
        cfg.updatedAt = new Date().toISOString().slice(0, 10);
        writeFileSync(CFG, `${JSON.stringify(cfg, null, 2)}\n`, 'utf8');
        return json(res, 200, { ok: true, savedAt: cfg.updatedAt });
      } catch (e) {
        return json(res, 400, { ok: false, error: String(e.message) });
      }
    });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/prompt') {
    const cfg = readCfg();
    const profile = url.searchParams.get('profile') ?? cfg.layer.rules.profile;
    const hud = url.searchParams.get('hud') !== '0';
    const card = url.searchParams.get('card') !== '0';
    return text(res, 200, composePrompt(profile, hud, card, cfg));
  }

  if (req.method === 'GET' && url.pathname === '/api/brief') {
    const md = readFileSync(join(HERE, 'subagent-brief.md'), 'utf8').split(/^---$/m);
    return text(res, 200, (md.length >= 3 ? md[1] : md[0]).trim());
  }

  if (req.method === 'POST' && url.pathname === '/api/lint') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const { text: t } = JSON.parse(body || '{}');
        if (!t || !t.trim()) return json(res, 400, { ok: false, error: '空文本' });
        return json(res, 200, { ok: true, report: lint(t) });
      } catch (e) {
        return json(res, 400, { ok: false, error: String(e.message) });
      }
    });
    return;
  }

  return text(res, 404, 'not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`narrative-boost 控制面板: http://127.0.0.1:${PORT}`);
  console.log(`配置文件: ${CFG}`);
});

const PAGE = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>narrative-boost 开关</title>
<style>
:root{--bg:#0f1115;--card:#171a21;--line:#262b36;--ink:#e7e9ee;--mut:#8b93a5;--acc:#4f8cff;--ok:#3ecf8e;--warn:#f5a623;--danger:#ef5350}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.6 "Segoe UI","Microsoft YaHei",sans-serif}
.wrap{max-width:860px;margin:0 auto;padding:28px 20px 80px}
h1{font-size:20px;margin:0 0 4px}
.sub{color:var(--mut);font-size:12.5px;margin-bottom:22px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px 18px;margin-bottom:14px}
.row{display:flex;align-items:flex-start;gap:14px;padding:10px 0;border-top:1px solid var(--line)}
.row:first-child{border-top:0}
.row .name{width:110px;font-weight:600}
.row .why{flex:1;color:var(--mut);font-size:12.5px}
.sw{position:relative;width:44px;height:24px;flex:none;margin-top:2px}
.sw input{opacity:0;width:0;height:0}
.slider{position:absolute;inset:0;background:#333a48;border-radius:999px;cursor:pointer;transition:.15s}
.slider:before{content:"";position:absolute;width:18px;height:18px;left:3px;top:3px;background:#fff;border-radius:50%;transition:.15s}
.sw input:checked + .slider{background:var(--ok)}
.sw input:checked + .slider:before{transform:translateX(20px)}
select,input[type=text]{background:#0d0f14;color:var(--ink);border:1px solid var(--line);border-radius:6px;padding:4px 8px;font:inherit}
button{background:var(--acc);color:#fff;border:0;border-radius:7px;padding:8px 16px;font:inherit;cursor:pointer}
button.ghost{background:#232833;color:var(--ink)}
.bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:6px}
.tag{font-size:11.5px;color:var(--mut);border:1px solid var(--line);border-radius:999px;padding:1px 9px}
pre{background:#0b0d11;border:1px solid var(--line);border-radius:8px;padding:12px;white-space:pre-wrap;word-break:break-all;font-size:12.5px;max-height:280px;overflow:auto}
textarea{width:100%;min-height:120px;background:#0b0d11;color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:10px;font:12.5px/1.7 inherit}
.ok{color:var(--ok)}.bad{color:var(--danger)}.wn{color:var(--warn)}
small.hint{color:var(--mut)}
</style></head><body><div class="wrap">
<h1>narrative-boost 开关</h1>
<div class="sub">改完点保存，立即生效（不用重启）。这些开关只影响 <code>narrative.mjs prompt</code> 拼出的提示块与 <code>lint</code> 的阈值；预设「叙事模式」里的硬指令是静态文本，改它要动 preset/cordis.patch.yml。</div>

<div class="card" id="layers"></div>

<div class="card">
  <div class="row"><div class="name">L0 模型路由</div>
    <div class="why">只记录建议，不改宿主配置。叙事轮建议 <input type="text" id="routeModel" size="10"> / 推理档 <select id="routeEffort">
      <option>low</option><option>medium</option><option>high</option><option>max</option></select>
      <br><small class="hint">真改要动 ~/.dsh/profiles/web/cordis.patch.yml 的 agent-default-model，全局生效。</small></div>
  </div>
</div>

<div class="bar"><button id="save">保存</button><span id="msg" class="tag">未修改</span>
  <button class="ghost" id="copyPrompt">复制提示块</button><button class="ghost" id="copyBrief">复制子代理 brief</button></div>

<div class="card" style="margin-top:16px">
  <div class="row"><div class="name">验稿</div>
  <div class="why"><textarea id="draft" placeholder="把一段稿子粘进来，点下面的按钮"></textarea>
    <div class="bar"><button id="doLint">检查</button><span id="lintMsg" class="tag">未检查</span></div>
    <pre id="lintOut" style="display:none"></pre>
  </div></div>
</div>
</div>
<script>
const LAYER_LABEL = {hud:'叙事状态 HUD',sceneCard:'场景前置卡',rules:'硬指令 9 条',lint:'零 token 检查',judge:'LLM 评审',novelForge:'长篇硬约束'};
const LAYER_OPTS = {sceneCard:['mode',['inline','warn','enforce']],rules:['profile',['full','minimal']],lint:['gate',['warn','block']]};
let cfg=null;

async function load(){
  const r = await (await fetch('/api/status')).json();
  cfg = r.config;
  const box = document.getElementById('layers');
  box.innerHTML = r.layers.map(k=>{
    const l = cfg.layer[k]; const opt = LAYER_OPTS[k];
    let sel = '';
    if(opt) sel = ' <select data-k="'+k+'" data-f="'+opt[0]+'">'+opt[1].map(v=>'<option'+(l[opt[0]]===v?' selected':'')+'>'+v+'</option>').join('')+'</select>';
    return '<div class="row"><label class="sw"><input type="checkbox" data-k="'+k+'" data-f="enabled"'+(l.enabled?' checked':'')+'><span class="slider"></span></label>'
      + '<div class="name">'+(LAYER_LABEL[k]||k)+'</div><div class="why">'+l.why+sel+'</div></div>';
  }).join('');
  document.getElementById('routeModel').value = cfg.route.model;
  document.getElementById('routeEffort').value = cfg.route.reasoningEffort;
}

function collect(){
  const layer={};
  document.querySelectorAll('#layers input[type=checkbox]').forEach(el=>{
    (layer[el.dataset.k] ||= {})[el.dataset.f] = el.checked;
  });
  document.querySelectorAll('#layers select').forEach(el=>{
    (layer[el.dataset.k] ||= {})[el.dataset.f] = el.value;
  });
  return { layer, route: { model: document.getElementById('routeModel').value.trim() || cfg.route.model,
    reasoningEffort: document.getElementById('routeEffort').value } };
}

document.getElementById('save').onclick = async ()=>{
  const msg = document.getElementById('msg');
  const r = await fetch('/api/config',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(collect())});
  const j = await r.json();
  msg.textContent = j.ok ? '已保存 ' + j.savedAt : '失败: ' + j.error;
  msg.className = 'tag ' + (j.ok?'ok':'bad');
};

document.getElementById('copyPrompt').onclick = async ()=>{
  const t = await (await fetch('/api/prompt?profile=' + (cfg.layer.rules.profile||'full'))).text();
  await navigator.clipboard.writeText(t);
  document.getElementById('msg').textContent = '提示块已复制（' + t.length + ' 字符）';
};
document.getElementById('copyBrief').onclick = async ()=>{
  const t = await (await fetch('/api/brief')).text();
  await navigator.clipboard.writeText(t);
  document.getElementById('msg').textContent = '子代理 brief 已复制（' + t.length + ' 字符）';
};

document.getElementById('doLint').onclick = async ()=>{
  const t = document.getElementById('draft').value;
  const out = document.getElementById('lintOut'); const tag = document.getElementById('lintMsg');
  if(!t.trim()){ tag.textContent='先粘一段稿子'; return; }
  const r = await (await fetch('/api/lint',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:t})})).json();
  if(!r.ok){ tag.textContent = '失败: '+r.error; return; }
  const rep = r.report;
  tag.textContent = '总分 ' + rep.total + '/100' + (rep.veto ? ' ⛔ 命中否决' : '');
  tag.className = 'tag ' + (rep.veto ? 'bad' : rep.total>=85 ? 'ok' : 'wn');
  out.style.display='block';
  out.textContent = rep.items.filter(i=>i.count>0).map(i=>{
    const s = i.score>=3?'PASS':i.score>=2?'WARN':'FAIL';
    return s.padEnd(4)+' '+i.name+'  '+i.count+' 处 → '+i.hint
      + (i.samples[0] ? '\\n      例: 「'+i.samples[0].q.slice(0,32)+'」' : '');
  }).join('\\n') + '\\n\\n规则判不了（要人或 judge）: ' + rep.needsJudge.join('、');
};

load();
</script></body></html>`;

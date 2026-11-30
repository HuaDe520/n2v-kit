/**
 * narrative-boost 右侧栏 tab —— Host 半边。
 * 只做三件事：读写 narrative.config.json、拼提示块 / 子代理 brief、调本机检查器。
 * 不碰宿主 cordis.patch.yml，不改任何会话状态。
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = join(HERE, '..'); // 本插件的上层目录
/* 数据根（2026-11-30 可移植改造）：
 * - 在 narrative-boost 目录内直接跑（node ./tab-plugin/index.js）⇒ BASE 就是数据根；
 * - 安装到 <profile>/node_modules/@local/dsh-narrative-boost-tab ⇒ BASE 指向 @local（错），
 *   此时用 N2V_NB 环境变量指定，或回退到作者本机默认布局。 */
const NB_ROOT = process.env.N2V_NB || (existsSync(join(BASE, 'narrative.mjs')) ? BASE : 'D:/dsh/narrative-boost');
const CFG = join(NB_ROOT, 'narrative.config.json');
const BLOCKS = join(NB_ROOT, 'prompt-blocks.json');
const BRIEF = join(NB_ROOT, 'subagent-brief.md');
const LINT_MOD = join(NB_ROOT, 'narrative-lint.mjs');
const LAYERS = ['hud', 'sceneCard', 'rules', 'lint', 'judge', 'novelForge'];
const PREFIX = '/api/narrative-boost';
const HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

function sendJson(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}
function sendText(res, code, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}
function writeCfg(cfg) {
  cfg.updatedAt = new Date().toISOString().slice(0, 10);
  writeFileSync(CFG, `${JSON.stringify(cfg, null, 2)}\n`, 'utf8');
}
function composePrompt(profile, withHud, withCard, cfg) {
  const { blocks, profiles } = readJson(BLOCKS);
  const p = profiles[profile] ? profile : 'full';
  const out = [];
  if (cfg.layer.rules.enabled) for (const b of profiles[p].blocks) out.push(blocks[b] ?? `<!-- 缺块 ${b} -->`);
  else out.push('<!-- rules 已关闭：没有叙事硬约束 -->');
  if (withCard && cfg.layer.sceneCard.enabled) out.push(blocks.sceneCardNote);
  if (withHud && cfg.layer.hud.enabled) out.push(blocks.hud);
  return out.join('\n\n');
}
function readBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => resolve(body));
  });
}
function localOnly(req) {
  const host = String(req.headers.host ?? '').toLowerCase().replace(/:\d+$/, '');
  if (!HOSTS.has(host)) return false;
  const origin = req.headers.origin;
  if (origin !== undefined) {
    try {
      if (!HOSTS.has(new URL(String(origin)).hostname.toLowerCase())) return false;
    } catch { return false; }
  }
  return true;
}

async function handle(req, res) {
  if (!localOnly(req)) return sendJson(res, 403, { ok: false, error: '只允许本机访问' });
  const url = new URL(req.url, 'http://127.0.0.1');
  const path = url.pathname.slice(PREFIX.length) || '/';

  if (req.method === 'GET' && (path === '/' || path === '/status')) {
    const cfg = readJson(CFG);
    return sendJson(res, 200, {
      ok: true,
      config: cfg,
      layers: LAYERS,
      profiles: Object.keys(readJson(BLOCKS).profiles),
      base: BASE,
      promptSection: promptState,
    });
  }

  if (req.method === 'POST' && path === '/config') {
    const raw = await readBody(req);
    try {
      const patch = JSON.parse(raw || '{}');
      const cfg = readJson(CFG);
      for (const k of LAYERS) {
        const inc = patch.layer?.[k];
        if (!inc) continue;
        for (const f of ['enabled', 'mode', 'gate', 'profile']) {
          if (inc[f] !== undefined) cfg.layer[k][f] = inc[f];
        }
      }
      if (patch.autoDispatch && cfg.autoDispatch) {
        for (const f of ['enabled', 'model', 'hint']) {
          if (patch.autoDispatch[f] !== undefined) cfg.autoDispatch[f] = patch.autoDispatch[f];
        }
      }
      if (patch.route) for (const f of ['model', 'reasoningEffort', 'apply']) if (patch.route[f] !== undefined) cfg.route[f] = patch.route[f];
      writeCfg(cfg);
      return sendJson(res, 200, { ok: true, savedAt: cfg.updatedAt, config: cfg });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: String(e.message) });
    }
  }

  if (req.method === 'GET' && path === '/prompt') {
    const cfg = readJson(CFG);
    const profile = url.searchParams.get('profile') ?? cfg.layer.rules.profile;
    return sendText(res, 200, composePrompt(
      profile,
      url.searchParams.get('hud') !== '0',
      url.searchParams.get('card') !== '0',
      cfg,
    ));
  }

  if (req.method === 'GET' && path === '/brief') {
    const md = readFileSync(BRIEF, 'utf8').split(/^---$/m);
    return sendText(res, 200, (md.length >= 3 ? md[1] : md[0]).trim());
  }

  if (req.method === 'POST' && path === '/lint') {
    const raw = await readBody(req);
    try {
      const { text } = JSON.parse(raw || '{}');
      if (!text || !text.trim()) return sendJson(res, 400, { ok: false, error: '空文本' });
      if (!existsSync(LINT_MOD)) return sendJson(res, 501, { ok: false, error: '检查器不在原位（narrative-lint.mjs 缺失）' });
      const mod = await import(pathToFileURL(LINT_MOD).href);
      return sendJson(res, 200, { ok: true, report: mod.lint(text) });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: String(e.message) });
    }
  }

  return sendJson(res, 404, { ok: false, error: 'unknown resource' });
}

function dispatchRule() {
  let cfg;
  try { cfg = readJson(CFG); } catch { return ''; }
  const ac = cfg.autoDispatch ?? { enabled: false };
  const head = ac.enabled
    ? `- 触发：一次要产出成段叙事文本时——写/续写章节、台词、旁白、独白、剧本对白、情绪场、剧情段。
- 不触发：讨论怎么写、查资料、改错别字、分镜表、画面提示词、资产卡、报告、需求文档。
- 做法：先跑 \`node ${NB_ROOT}/narrative.mjs dispatch\`。
  - 回执以 \`DISPATCH: NO-GO\` 开头 → 不派，自己写，守四条保底（情绪不直写 / 台词过抹名测试 / 反清单腔 / 句长不齐）。
  - 回执以 \`DISPATCH: GO\` 开头 → 用 subagent 派一个叙事子代理，把回执里 \`<<<BRIEF\` 与 \`BRIEF>>>\` 之间的文本原样附在任务末尾；模型用回执给的 provider/model。
- 回来之后：自己跑 \`node ' + NB_ROOT + '/narrative-lint.mjs <稿子> --strict\` 复核，把分数与命中项一起汇报；否决项没改掉就退回重写那几段。
- 一次只派一个叙事子代理（并发写同一份稿会互相覆盖）。短稿（<500 字）不派，自己写。
- 如果你本身就是子代理：不要再往下派，直接按收到的 brief 写，并在结尾回报 lint 分数。`
    : '- 叙事任务：自动派活已关闭（narrative.config.json → autoDispatch.enabled=false）。要写叙事时自己写，守四条保底：情绪不直写 / 台词过抹名测试 / 反清单腔 / 句长不齐；写完可跑 `node ' + NB_ROOT + '/narrative-lint.mjs <稿子> --strict` 自检。';
  return `═══════════════════════════════════════\n叙事任务（narrative-boost）\n═══════════════════════════════════════\n${head}`;
}

let promptState = 'pending';

export function apply(ctx) {
  ctx.inject(['webServer'], (wctx) => {
    wctx.effect(() => wctx.webServer.register({
      kind: 'prefix',
      path: PREFIX,
      handler: (req, res) => { handle(req, res).catch((e) => sendJson(res, 500, { ok: false, error: String(e?.message ?? e) })); },
    }), 'narrative-boost-tab: api');
  });

  // 全局 prompt 段：任何 agent（含子代理）每次组装系统提示时都会读到
  ctx.inject(['systemPrompt'], (sctx) => {
    try {
      sctx.effect(() => sctx.systemPrompt.section({
        name: 'narrative-boost-dispatch',
        order: 700,
        text: () => dispatchRule(),
      }), 'narrative-boost-tab: prompt section');
      promptState = 'registered';
    } catch (e) {
      promptState = 'error: ' + (e?.message ?? e);
    }
  });
}

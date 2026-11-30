// narrative-boost 总开关 CLI
//
//   node narrative.mjs status                    看当前开关与默认值来源
//   node narrative.mjs on hud                    打开某一层（hud|sceneCard|rules|lint|judge|novelForge）
//   node narrative.mjs off judge                 关掉某一层
//   node narrative.mjs set rules.profile minimal 改嵌套值（点路径）
//   node narrative.mjs prompt                    按当前开关拼出可粘贴的提示块
//   node narrative.mjs prompt --profile minimal --no-hud
//   node narrative.mjs route                     打印 L0 模型路由该怎么改（只打印，不动宿主配置）
//   node narrative.mjs lint samples/good-1.md --strict   零 token 检查
//
// 原则：会改宿主配置的动作一律只打印、不代做。开关只改本目录的 narrative.config.json。

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { lint } from './narrative-lint.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CFG = join(HERE, 'narrative.config.json');
const BLOCKS = join(HERE, 'prompt-blocks.json');
const LAYERS = ['hud', 'sceneCard', 'rules', 'lint', 'judge', 'novelForge'];

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const saveCfg = (cfg) => {
  cfg.updatedAt = new Date().toISOString().slice(0, 10);
  writeFileSync(CFG, `${JSON.stringify(cfg, null, 2)}\n`, 'utf8');
};

function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function setPath(obj, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  const target = keys.reduce((o, k) => (o[k] ??= {}), obj);
  target[last] = value;
}
const coerce = (v) => (v === 'true' ? true : v === 'false' ? false : /^-?\d+$/.test(v) ? Number(v) : v);

function status() {
  const cfg = readJson(CFG);
  const on = (b) => (b ? 'ON ' : 'OFF');
  console.log(`narrative-boost  v${cfg.version}  （默认值来源本文件，改完即生效，无需重启）`);
  console.log('─'.repeat(78));
  for (const k of LAYERS) {
    const l = cfg.layer[k];
    const mode = l.mode ? ` mode=${l.mode}` : l.profile ? ` profile=${l.profile}` : l.gate ? ` gate=${l.gate}` : '';
    console.log(`${on(l.enabled)} ${k.padEnd(11)}${mode}`);
    console.log(`     ${l.why}`);
  }
  console.log('─'.repeat(78));
  console.log(`L0 路由  apply=${cfg.route.apply}  → ${cfg.route.model} / reasoningEffort=${cfg.route.reasoningEffort}`);
  console.log(`         ${cfg.route.why}`);
  console.log('─'.repeat(78));
  console.log('下一步：node narrative.mjs prompt   # 拼提示块    node narrative.mjs route   # 看路由改法');
}

function prompt(args) {
  const cfg = readJson(CFG);
  const blocks = readJson(BLOCKS).blocks;
  const profiles = readJson(BLOCKS).profiles;
  const i = args.indexOf('--profile');
  const profile = i >= 0 ? args[i + 1] : cfg.layer.rules.profile;
  if (!profiles[profile]) {
    console.error(`未知 profile: ${profile}（可选 ${Object.keys(profiles).join(' / ')}）`);
    process.exit(2);
  }
  const useHud = cfg.layer.hud.enabled && !args.includes('--no-hud');
  const useCard = cfg.layer.sceneCard.enabled && !args.includes('--no-card');

  const out = [];
  out.push('<!-- narrative-boost：按 narrative.config.json 生成 -->');
  if (cfg.layer.rules.enabled) {
    out.push(`<!-- rules profile=${profile}（${profiles[profile].note}） -->`);
    for (const b of profiles[profile].blocks) out.push(blocks[b] ?? `<!-- 缺块 ${b} -->`);
  } else out.push('<!-- rules 已关闭：模型没有任何叙事硬约束 -->');
  if (useCard) out.push(blocks.sceneCardNote);
  if (useHud) out.push(blocks.hud);
  console.log(out.join('\n\n'));
}

function route() {
  const cfg = readJson(CFG);
  const p = 'C:\\Users\\Administrator\\.dsh\\profiles\\web\\cordis.patch.yml';
  console.log('L0 模型路由：只打印，不代改。叙事会话建议：');
  console.log(`  model: ${cfg.route.model}       （备选 ${cfg.route.fallback}）`);
  console.log(`  reasoningEffort: ${cfg.route.reasoningEffort}   （当前宿主是 max）`);
  console.log('');
  console.log('改法一（推荐，影响面最小）：GUI 里给叙事会话单独选模型，宿主默认不动。');
  console.log('改法二（全局，会连工具调用一起换掉）：编辑');
  console.log(`  ${p}`);
  console.log('  把 agent-default-model 下的 model / reasoningEffort 两行改掉，然后重启 dsh web。');
  console.log('');
  console.log(`  当前 apply=${cfg.route.apply}。把 apply 设成 true 只会让本 CLI 在 status 里标红提醒，不会自动改宿主。`);
  console.log(`  理由：${cfg.route.why}`);
}

function main() {
  const [cmd, a1, a2] = process.argv.slice(2);
  const cfg = readJson(CFG);

  switch (cmd) {
    case 'status':
    case undefined:
      return status();

    case 'on':
    case 'off': {
      const key = a1?.replace(/^layer\./, '');
      if (!LAYERS.includes(key)) {
        console.error(`未知层：${a1}（可选 ${LAYERS.join(' / ')}）`);
        process.exit(2);
      }
      cfg.layer[key].enabled = cmd === 'on';
      saveCfg(cfg);
      console.log(`${key} → ${cmd === 'on' ? 'ON' : 'OFF'}（已写入 narrative.config.json）`);
      return;
    }

    case 'set': {
      if (!a1 || a2 === undefined) {
        console.error('用法: node narrative.mjs set <点路径> <值>   例: set rules.profile minimal');
        process.exit(2);
      }
      setPath(cfg, a1, coerce(a2));
      saveCfg(cfg);
      console.log(`${a1} → ${JSON.stringify(getPath(cfg, a1))}`);
      return;
    }

    case 'prompt':
      return prompt(process.argv.slice(3));

    // 子代理派活模板：任何 agent（含没有 skill 工具的子代理）都能取到这段 brief
    case 'brief': {
      const md = readFileSync(join(HERE, 'subagent-brief.md'), 'utf8');
      const m = md.split(/^---$/m);
      console.log((m.length >= 3 ? m[1] : md).trim());
      return;
    }

    // 自动派活判据：给主代理一个「派/不派 + 派什么」的单一入口
    case 'dispatch': {
      const ac = cfg.autoDispatch ?? { enabled: false, model: 'kimi-k3', provider: 'opencode-go' };
      const md = readFileSync(join(HERE, 'subagent-brief.md'), 'utf8').split(/^---$/m);
      const brief = (md.length >= 3 ? md[1] : md[0]).trim();

      if (!ac.enabled) {
        console.log('DISPATCH: NO-GO');
        console.log('原因: 面板/配置里关掉了自动派活（narrative.config.json → autoDispatch.enabled=false）');
        console.log('→ 自己写，守四条保底：情绪不直写 / 台词过抹名测试 / 反清单腔 / 句长不齐。');
        console.log('→ 写完仍可自检: node ' + join(HERE, 'narrative-lint.mjs') + ' <稿子> --strict');
        return;
      }

      const payload = {
        provider: ac.provider ?? 'opencode-go',
        model: ac.model ?? 'kimi-k3',
        brief,
        verify: 'node ' + join(HERE, 'narrative-lint.mjs') + ' <稿子> --strict',
      };
      if (process.argv.slice(2).includes('--json')) {
        console.log(JSON.stringify({ go: true, ...payload }, null, 2));
        return;
      }
      console.log('DISPATCH: GO');
      console.log(`provider=${payload.provider}  model=${payload.model}`);
      console.log('派活方式: subagent(provider, model, prompt=任务描述 + 下面 BRIEF 原文)');
      console.log('一次只派一个；短稿（<500 字）不派。');
      console.log('---');
      console.log('<<<BRIEF');
      console.log(brief);
      console.log('BRIEF>>>');
      console.log('---');
      console.log('验收（主代理回来自己跑）: ' + payload.verify);
      return;
    }

    case 'route':
      return route();

    case 'lint': {
      const file = process.argv.slice(3).find((x) => !x.startsWith('--'));
      if (!file) {
        console.error('用法: node narrative.mjs lint <file> [--json] [--strict]');
        process.exit(2);
      }
      const flags = process.argv.slice(3).filter((x) => x.startsWith('--'));
      const r = lint(readFileSync(resolve(process.cwd(), file), 'utf8'));
      if (flags.includes('--json')) console.log(JSON.stringify(r, null, 2));
      else {
        console.log(`总分 ${r.total}/100${r.veto ? '  ⛔ 命中否决项：' + r.veto_ids.join(',') : ''}`);
        for (const it of r.items) console.log(`  ${it.score}/3  ${it.name}  ${it.count} 次`);
      }
      if (flags.includes('--strict') && r.veto) process.exit(1);
      return;
    }

    default:
      console.error('用法: status | on <层> | off <层> | set <路径> <值> | prompt | route | lint <file>');
      process.exit(2);
  }
}

main();

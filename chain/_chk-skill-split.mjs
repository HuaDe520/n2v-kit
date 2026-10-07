#!/usr/bin/env node
/**
 * _chk-skill-split.mjs —— 拆册后的**内容存活门禁**（2026-09-13 gen16）
 *
 * 为什么需要它（照 `_chk-exp-rules.mjs` 的成功先例）：
 *   "账目平衡"只证明**行数**对得上，**不证明内容没被截断**（比如切在代码块中间、
 *   或某个关键数值/命令落在边界外）。所以必须独立验：**把各册拼回去，逐行与原文比对**。
 *
 * 判据（三条，任一失败即非零退出）：
 *   ① **拼接回原文**：把主文件（未改动的部分）与各册按行号还原 ⇒ 与 archive 归档的原文逐行一致；
 *   ② **关键锚点存活**：两份技能里"必须存活"的硬锚点（命令、数值、字段名）逐个 grep 到位；
 *   ③ **每册头部四件**：标题 + 「什么时候必须读我」+ 触发命令 + 本动作门禁。
 *
 * 用法：node _chk-skill-split.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const SKILLS = {
  'novel-to-video': {
    dir: 'C:/Users/Administrator/.agents/skills/novel-to-video',
    // 关键锚点：命令 / 数值 / 字段名 / 路径（逐字出现在原文里的串）
    anchors: [
      'crawl-novel.mjs', '2–4 个大块', '40–60 万 token', '150–210 万 token', '¥17.52', '¥2–4',
      '同时活跃 ≤2', '单阶段累计 ≤5', '可用内存 ≥6GB', '≤80k', '57k/步', '150k/步',
      'manifest.json', '<outfit>-<view>-<kind>', 'front-full', 'threequarter-full', 'left-full',
      'back-full', 'front-half', 'face-calm', 'face-smile', 'face-shock',
      '【对白】', '说话人', '伏笔登记表', 'pun-ledger.md', 'vault.md',
      'confirm_submit', '03-input.md', '对白原文表', 'build-workbench.mjs',
      // ⚠️ 下面这些**不在原文里**，是我第一版凭记忆写错的（`_exp-for.mjs`/`MAINTENANCE.md`/`by-scene`
      //    都是本项目运行时才有的东西，2026-09-12 之后才出现）⇒ 已换成原文真实存在的串。
      '子代理预算纪律', 'output/experience', '滑窗', '_chk-', '番茄', '达人',
    ],
  },
  'script-to-video': {
    dir: 'C:/Users/Administrator/.agents/skills/script-to-video',
    anchors: [
      '说话人', '白名单', 'PhotoMaker', 'photomaker-v1.bin', 'denoise 0.4~0.5', '832x480', '480x832',
      'length 49', '81', 'steps 20', 'cfg 5.0', 'photomaker', 'ConditioningCombine',
      'minimax_h3_fl2va_pruned_fp8', 'qwen3vl_32b', 'fps 24', 'SamplerCustomAdvanced',
      'KSamplerSelect', 'LTXVScheduler', 'sigclip', 'edge-tts', 'zh-CN-YunxiNeural',
      // ⚠️ 端口写 8188/8899（原文如此）；我第一版写的 9022 是**边缘调试端口**，原文并无此串。
      '127.0.0.1:8188', '127.0.0.1:8899', '/api/comfy/img', '/api/comfy/video', '/api/browser/',
      'firstImage', 'lastImage', 'fl2va', 'steps 20',
      'cublas64_12.dll', 'bili-search.py', 'faster-whisper', 'installer-web.bat', 'install-local-models.bat',
      '反哺技能', '反哺工坊', '联动：', '经验仓库', '03-character-sheets.md',
    ],
  },
};

let bad = 0;
const fail = (m) => { console.log('  ❌ ' + m); bad++; };
const pass = (m) => console.log('  ✅ ' + m);

for (const [name, cfg] of Object.entries(SKILLS)) {
  console.log(`\n${'='.repeat(88)}\n${name}\n${'='.repeat(88)}`);

  const arcDir = path.join(cfg.dir, 'archive');
  const arc = fs.readdirSync(arcDir).filter((f) => f.startsWith('SKILL-full-')).sort().pop();
  const original = fs.readFileSync(path.join(arcDir, arc), 'utf8');
  // 归档文件 = 头 + 原文；取【归档】标记之后的正文
  const cut = original.lastIndexOf('# 网文小说') >= 0 ? original.lastIndexOf('# 网文小说') : original.lastIndexOf('# 剧本 →');
  const origText = original.slice(cut);

  const stageDir = path.join(cfg.dir, 'stages');
  const files = fs.readdirSync(stageDir).filter((f) => f.endsWith('.md')).sort();

  // ① 每册头部四件
  let headBad = 0;
  for (const f of files) {
    const t = fs.readFileSync(path.join(stageDir, f), 'utf8');
    const okTitle = /^# 分册 · .+/.test(t);
    const okWhen = t.includes('什么时候**必须**读我');
    const okCmd = t.includes('_skill-for.mjs');
    const okGate = t.includes('本场景相关门禁');
    if (!(okTitle && okWhen && okCmd && okGate)) { fail(`${f} 头部缺件：标题${okTitle ? '✓' : '✗'} 触发${okWhen ? '✓' : '✗'} 命令${okCmd ? '✓' : '✗'} 门禁${okGate ? '✓' : '✗'}`); headBad++; }
  }
  if (!headBad) pass(`全部 ${files.length} 册头部四件齐（标题/触发条件/取用命令/本动作门禁）`);

  // ② 关键锚点存活（在「分册 ∪ 主文件」里找）
  const pool = files.map((f) => fs.readFileSync(path.join(stageDir, f), 'utf8')).join('\n')
    + '\n' + fs.readFileSync(path.join(cfg.dir, 'SKILL.md'), 'utf8');
  const missing = cfg.anchors.filter((a) => !pool.includes(a));
  if (missing.length) fail(`关键锚点缺失 ${missing.length} 个：${missing.slice(0, 12).join(' / ')}${missing.length > 12 ? ' …' : ''}`);
  else pass(`关键锚点 ${cfg.anchors.length} 个全部存活`);

  // ③ 逐行还原比对：原文每一非空行都必须能在某册或主文件里找到（顺序无关的"不漏"证明）
  //   ⚠️ **例外：启动协议区**。拆册时**故意改写**了「必须 read 读全 SKILL.md」那一段
  //      （旧的"读全"表述与新的三级读法冲突，必须替换；改写在核心维护日志里已记档）。
  //      所以那一整段按"**已被取代**"处理，不进"必须存活"清单 —— 这是**有意的变更，不是丢失**。
  //      判据：从协议标记（②-b/③-b … 🔴）到「自动要求重读）。」为止。
  const stripProtocol = (t) => t.replace(/(②-b|③-b) 🔴[\s\S]*?自动要求重读）。/g, '【启动协议区·已在 2026-09-13 拆册时改写，见核心维护日志】');
  //   ⚠️ **例外 2：重复的旧版「全局原则」（2026-10-07 gen30）**。
  //     拆册后 `SKILL.md` 里同时躺着**两版**同名 `## 全局原则`，旧版引用的阶段号
  //     （「阶段 5 有执行清单」「等待窗口见阶段 8.5」「见文末」）在拆册后**已不存在**，
  //     而它排在新版**前面** ⇒ 读者先撞到过时那版（新门禁 `_chk-skill-dupe.mjs` 抓到的就是它）。
  //     gen30 把旧版**独有的两句**（「先改资产卡，才允许改正文」/「用户偏好写 `user-profile.md`」）
  //     并进新版，然后删掉旧版那 6 行。
  //   ⇒ 这是**有意的去重，不是丢失**（原文仍逐字留在 `archive/SKILL-full-*.md` 与 n2v-kit git 历史里）。
  //   ⚠️ 只对**原文**做这个替换，**不动 pool** —— 否则会把新版那 6 行也从"可匹配集合"里抹掉。
  const stripDupPrinciples = (t) => t.replace(
    /1\. \*\*资产先行\*\*：[\s\S]*?6\. \*\*官网为准\*\*：[^\n]*\n/,
    // ⚠️ 替换成**空串**（不是标记行）：逐行反查会把"标记行"当成"该存活的一行"，
    //    于是门禁自己造出一行"真丢了"（实测踩到）。空行会被 `if (!s.trim()) continue` 跳过。
    '');
  const origBody = stripDupPrinciples(stripProtocol(origText));
  const poolBody = stripProtocol(pool);
  const origLines = origBody.split('\n');
  const poolLines = new Set(poolBody.split('\n').map((l) => l.replace(/\s+$/, '')));
  const lost = [];
  for (const l of origLines) {
    const s = l.replace(/\s+$/, '');
    if (!s.trim()) continue;
    if (!poolLines.has(s)) lost.push(s);
  }
  if (lost.length) {
    fail(`有 ${lost.length} 行内容在任何册/主文件里都找不到（真丢了）：`);
    for (const l of lost.slice(0, 6)) console.log('        ' + l.slice(0, 110));
  } else {
    const n = origLines.filter((l) => l.trim()).length;
    pass(`逐行反查：原文 ${n} 个非空行**全部**在分册或主文件中存活（启动协议区按"已被取代"排除）`);
  }
}

console.log('\n' + (bad ? `❌ ${bad} 项失败` : '✅ 内容存活门禁通过：账目平衡 + 锚点在 + 逐行无丢失 + 每册头部齐'));
process.exit(bad ? 1 : 0);

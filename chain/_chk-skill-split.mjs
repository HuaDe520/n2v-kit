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
  // 🔴 2026-10 gen32 新增第三个技能。**它是新建的、没有拆册前原文** ⇒
  //    上面那段"无 archive 则 ③ 不适用"的判定就是为它写的。
  //    锚点挑的是"这一册没它就等于没写"的判据串（合规结论与门禁名）。
  'aigc-publish': {
    dir: 'C:/Users/Administrator/.agents/skills/aigc-publish',
    anchors: [
      '含AI生成内容', 'rights.json', 'death_year', 'public-domain', 'platform-ip', 'direct-license',
      '_chk-rights-chain.mjs', '_chk-font-license.mjs', '_chk-ai-label.mjs', '_mk-asset-ledger.mjs',
      '改编权', '信息网络传播权', '无权代理', '让子弹飞', '先备案、后上线', '虎皮裙',
    ],
  },
};

let bad = 0;
const fail = (m) => { console.log('  ❌ ' + m); bad++; };
const pass = (m) => console.log('  ✅ ' + m);

for (const [name, cfg] of Object.entries(SKILLS)) {
  console.log(`\n${'='.repeat(88)}\n${name}\n${'='.repeat(88)}`);

  const arcDir = path.join(cfg.dir, 'archive');
  // 🔴 2026-10 gen32：**新建技能没有"拆册前原文"** ⇒ `archive/` 可能压根不存在。
  //   旧代码在这里直接 readdirSync ⇒ 会**崩**（而不是报一条清楚的"不适用"）。
  //   现在显式区分三态：有归档 ⇒ 照常逐行反查；无归档 ⇒ 判 **③ 不适用**（并说明为什么），
  //   ①册头四件 / ②锚点 / ④表册一致**照常跑** —— 新建技能不该因此变成"裸奔"。
  const arcList = fs.existsSync(arcDir) ? fs.readdirSync(arcDir).filter((f) => f.startsWith('SKILL-full-')).sort() : [];
  const hasArchive = arcList.length > 0;
  let origText = null;
  if (hasArchive) {
    const original = fs.readFileSync(path.join(arcDir, arcList.pop()), 'utf8');
    // 归档文件 = 头 + 原文；取【归档】标记之后的正文
    const cut = original.lastIndexOf('# 网文小说') >= 0 ? original.lastIndexOf('# 网文小说') : original.lastIndexOf('# 剧本 →');
    origText = original.slice(cut);
  }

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

  // ② 关键锚点存活（在「分册 ∪ 主文件 ∪ 跨技能共享件」里找）
  //   🔴 2026-10 gen32：pool 加入**跨技能共享件** `skills/_common/AGENT-CONVENTIONS.md`。
  //   为什么必须加：gen32 把三块横切约定（三级读法 / 不靠记性 / 省 token 硬锚点）
  //   从两个 SKILL.md 里**逐字搬**到那个共享件（原文仍逐字留在各自 archive 与本仓 git 历史里）。
  //   不予放宽的话，本门禁会把"**搬走**"误判成"**真丢了**" ——
  //   而它要防的是**内容丢失**，不是**内容搬家**。判据因此从"必须在 stages ∪ SKILL.md"
  //   改为"必须在这三处之一"。⚠️ 这只放宽**位置**，**没有**放宽"内容必须逐字存在"。
  const COMMON = path.resolve(cfg.dir, '..', '_common', 'AGENT-CONVENTIONS.md');
  if (!fs.existsSync(COMMON)) fail(`跨技能共享件不存在：${COMMON}（2026-10 gen32 起必须存在）`);
  const pool = files.map((f) => fs.readFileSync(path.join(stageDir, f), 'utf8')).join('\n')
    + '\n' + fs.readFileSync(path.join(cfg.dir, 'SKILL.md'), 'utf8')
    + '\n' + (fs.existsSync(COMMON) ? fs.readFileSync(COMMON, 'utf8') : '');
  const missing = cfg.anchors.filter((a) => !pool.includes(a));
  if (missing.length) fail(`关键锚点缺失 ${missing.length} 个：${missing.slice(0, 12).join(' / ')}${missing.length > 12 ? ' …' : ''}`);
  else pass(`关键锚点 ${cfg.anchors.length} 个全部存活`);

  // ③ 逐行还原比对：原文每一非空行都必须能在某册或主文件里找到（顺序无关的"不漏"证明）
  //   ⚠️ **例外：启动协议区**。拆册时**故意改写**了「必须 read 读全 SKILL.md」那一段
  //      （旧的"读全"表述与新的三级读法冲突，必须替换；改写在核心维护日志里已记档）。
  //      所以那一整段按"**已被取代**"处理，不进"必须存活"清单 —— 这是**有意的变更，不是丢失**。
  //      判据：从协议标记（②-b/③-b … 🔴）到「自动要求重读）。」为止。
  //   🔴 2026-10 gen32：**终止判据加第二个分支** `三级读法全文见共享件`。
  //      为什么必须加：gen32 把「三级读法」正文**搬进了共享件**，核心原处只留一行指针 ⇒
  //      协议区**不再是连续文本**，旧判据（只认"自动要求重读）。"）会一路匹配到
  //      **共享件里那一个**终止串，把中间的 ④⑤⑥ 与"一句话定位"整段**误吞**，
  //      于是门禁报了 46 行"真丢了"（全是假阳性）。⇒ 让它同时认**新指针**为边界。
  //      📌 教训：**改了结构就要回头检查靠"文本连续性"圈范围的判据** ——
  //      这类判据在搬家后会静默地圈错范围（与"门禁被学会忽略"同族）。
  //      ⚠️ 且替换**必须吃掉整行**（`^> ` 起、`[^\n]*$` 止）：否则"标记行"在原文里独占一行、
  //      在 pool 里却嵌在行中，两边文本不同 ⇒ **门禁自己造出一行"真丢了"**
  //      （这正是下面 stripDupPrinciples 注释里记过的同一个坑，gen32 又踩了一次）。
  const stripProtocol = (t) => t.replace(/^> (②-b|③-b) 🔴[\s\S]*?(?:自动要求重读）。|三级读法全文见共享件)[^\n]*$/gm, '【协议区·2026-09-13 拆册时改写；2026-10 gen32 正文搬入共享件】');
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
  if (origText === null) {
    // 新建技能：没有"拆册前原文"⇒ 逐行还原**不适用**。
    // ⚠️ 这是**显式跳过**（说明原因），不是"通过"也不是"失败" —— 避免后人以为它被检查过。
    pass('无拆册前原文（**新建技能**）⇒ ③「逐行还原」**不适用**，显式跳过；①册头 / ②锚点 / ④表册一致照常');
  } else {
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

  // ④ 表册一致（**人肉维护两份**的漂移检查；2026-10 gen32 加）
  //   `SKILL.md` 的「行动索引」表 与 `stages/_index.json` 是**同一份信息的两个副本**
  //   （审计实测两者逐条等价，但**没有任何门禁保证它们一致** ⇒ 改了一份忘另一份就静默漂移）。
  //   判据：`_index.json` 的每个 `file` 都必须在 `SKILL.md` 里以 `` `stages/<file>` `` 出现；
  //   反过来，SKILL.md 表里指向**本技能磁盘上真实存在**的 `stages/*.md` 也必须在 `_index.json` 里。
  //   ⚠️ **不动 `_index.json` 的数组结构**：`_skill-core.mjs` / `_skill-gate-hint.mjs`
  //      都按数组读它（`idx.map(...)`），改成 `{version,hash,items}` 会一次打断两个读取方。
  try {
    const idx = JSON.parse(fs.readFileSync(path.join(stageDir, '_index.json'), 'utf8'));
    if (!Array.isArray(idx)) {
      fail('_index.json 不是数组（_skill-core.mjs / _skill-gate-hint.mjs 都依赖数组结构）');
    } else {
      const skillMd = fs.readFileSync(path.join(cfg.dir, 'SKILL.md'), 'utf8');
      const inMd = new Set([...skillMd.matchAll(/`stages\/([^`]+\.md)`/g)].map((m) => m[1]));
      const inIdx = new Set(idx.map((x) => x.file));
      const missMd = [...inIdx].filter((f) => !inMd.has(f));
      const missIdx = [...inMd].filter((f) => files.includes(f) && !inIdx.has(f));
      if (missMd.length) fail(`_index.json 有 ${missMd.length} 项没进 SKILL.md 的索引表：${missMd.join(' / ')}`);
      else if (missIdx.length) fail(`SKILL.md 索引表有 ${missIdx.length} 项没进 _index.json：${missIdx.join(' / ')}`);
      else pass(`表册一致：_index.json ${inIdx.size} 项 ↔ SKILL.md 索引表 ↔ 磁盘 ${files.length} 册`);
    }
  } catch (e) { fail(`_index.json 读取/解析失败：${e.message}`); }
}

console.log('\n' + (bad ? `❌ ${bad} 项失败` : '✅ 内容存活门禁通过：账目平衡 + 锚点在 + 逐行无丢失 + 每册头部齐'));
process.exit(bad ? 1 : 0);

#!/usr/bin/env node
/**
 * _new-project.mjs —— **一条命令开新项目**（2026-10 gen32 建）
 *
 * ## 为什么有它（用户原话）
 * 「**我指的是开启项目也要说这么多话吗**」—— 上一代开 `聊斋志异` 时，用户得粘一大段
 * （启动协议/已定事项/硬规矩…），而那些**技能里本来就写着**，抄一遍就是又造一份必然漂移的副本。
 * ⇒ 本工具把"开项目"压成 **1 条命令 ＋ 1 行粘贴**：
 *     node _new-project.mjs "D:\dsh\n2v-projects\聊斋志异" --title 聊斋志异 --status 完结 --form 漫剧 \
 *          --source public-domain --death-year 1715
 *     ⇒ 用户只需要在新会话里粘：`按 <项目>\00-HANDOFF.md 开工。`
 *
 * ## 它按**正确顺序**做四件事（顺序错了会堵死，实测过）
 *   ① **先** `init-project.mjs` —— 它建目录树 ＋ `project.json` ＋ `00-HANDOFF.md` ＋ `workbench.html`，
 *      且**拒绝非空目录**（所以不能先建目录、不能先铺门禁！）
 *   ② **再**把 `chain/`（门禁＋工具）铺到项目根
 *   ③ 写 `00-DECISIONS.md`（**用户决策账本**：逐字要求 ＋ 已决事项 ＋ ask-gate 的机读块）
 *   ④ 把 `00-HANDOFF.md` 的占位符换成真内容，并让「下一步」指向项目级决定的唯一去处
 *
 * ## 用法
 *   node _new-project.mjs <项目目录> --title <书名> [--status 完结|连载] [--form 漫剧|电影式]
 *        [--source public-domain|original|platform-ip|direct-license] [--death-year N]
 *        [--route A|B] [--verbatim "<用户原话>"] [--existing] [--force]
 *
 *   `--existing`  项目已初始化过 ⇒ 跳过 ①，只补 ②③④（用于给老项目补决策账本）
 *   `--force`     允许覆盖已存在的 00-DECISIONS.md（默认拒绝，防手滑丢用户原话）
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const KIT = process.env.N2V_KIT_DIR || path.resolve(HERE, '..');
const SKILLS = process.env.N2V_SKILLS_DIR
  || path.join(process.env.USERPROFILE || process.env.HOME || '.', '.agents', 'skills');

const argv = process.argv.slice(2);
const flag = (n) => argv.includes('--' + n);
const opt = (n, d = '') => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d };
const TARGET = argv.find((a) => !a.startsWith('--') && !argv[argv.indexOf(a) - 1]?.startsWith('--'));
const EXISTING = flag('existing');
const FORCE = flag('force');

if (!TARGET) {
  console.error('用法: node _new-project.mjs "<项目目录>" --title <书名> [--status 完结|连载] [--form 漫剧|电影式]');
  console.error('       [--source public-domain|original] [--death-year N] [--route A|B] [--verbatim "<原话>"] [--existing] [--force]');
  process.exit(2);
}
const DIR = path.resolve(TARGET);
const TITLE = opt('title', path.basename(DIR));
const STATUS = opt('status', '完结');
const FORM = opt('form', '漫剧');
const SOURCE = opt('source', 'public-domain');
const DEATH = opt('death-year', '');
const ROUTE = opt('route', 'A');
const VERBATIM = opt('verbatim', `做${TITLE}`);
const log = [];
const L = (s) => { log.push(s); console.log(s) };

function run(cmd, args, label) {
  try {
    const out = execFileSync(cmd, args, { encoding: 'utf8', errors: 'replace', timeout: 600000, maxBuffer: 16 * 1024 * 1024 });
    L(`  ✅ ${label}`);
    return true;
  } catch (e) {
    const msg = String(e.stdout || e.message || '').trim().split('\n').slice(-2).join(' / ');
    L(`  ❌ ${label}：${msg.slice(0, 200)}`);
    return false;
  }
}

// ── ① init-project（必须最先；它拒绝非空目录）────────────────────────────
if (!EXISTING) {
  const init = path.join(SKILLS, 'novel-to-video', 'tools', 'init-project.mjs');
  if (!fs.existsSync(init)) { L(`  ❌ 找不到 init-project.mjs：${init}`); process.exit(2) }
  L(`① 初始化项目骨架（init-project.mjs）`);
  if (!run('node', [init, DIR, '--title', TITLE, '--status', STATUS, '--form', FORM], `init-project ${TITLE}（${STATUS}/${FORM}）`)) process.exit(1);
} else {
  L(`① 跳过初始化（--existing）`);
  if (!fs.existsSync(DIR)) { L(`  ❌ 项目目录不存在：${DIR}`); process.exit(2) }
}

// ── ② 铺 chain（门禁＋工具）─────────────────────────────────────────────
L(`② 铺 chain 到项目根（门禁／取册器／驱动）`);
// ⚠️ 判据**不看 sync 的退出码**：`sync.mjs --go` 在"仍有未处理项"时会**非零退出并打印提示**，
//    但那是**提示不是失败**（实测：73 个文件都同步成功了，它照样打印"重跑 --check 复核"）。
//    按本仓铁律「门禁绿 ≠ 产物对，要看实物」⇒ **核产物在不在**。
try {
  execFileSync('node', [path.join(KIT, 'sync.mjs'), '--go', '--dir', 'kit2proj', '--project', DIR, '--only', 'chain'],
    { encoding: 'utf8', errors: 'replace', timeout: 600000, maxBuffer: 16 * 1024 * 1024 });
} catch { /* 非零码＝提示，下面按产物核 */ }
const NEED = ['_chk-rights-chain.mjs', '_chk-ai-label.mjs', '_chk-font-license.mjs', '_mk-asset-ledger.mjs',
  '_skill-for.mjs', '_exp-for.mjs', '_chk-skills-read.mjs', '_chk-gate-rules.mjs'];
const missing = NEED.filter((f) => !fs.existsSync(path.join(DIR, f)));
if (missing.length) L(`  ❌ 门禁没铺全，缺：${missing.join(', ')}`);
else L(`  ✅ 门禁/工具已在项目根（核了 ${NEED.length} 个关键文件，不看退出码）`);

// ── ③ 00-DECISIONS.md（用户决策账本：项目级决定的唯一去处）────────────────
const DEC = path.join(DIR, '00-DECISIONS.md');
if (fs.existsSync(DEC) && !FORCE) {
  L(`③ 00-DECISIONS.md 已存在 ⇒ 跳过（要覆盖加 --force）`);
} else {
  const pd = SOURCE === 'public-domain'
    ? `- **素材**：《${TITLE}》**公版**${DEATH ? `（作者卒 **${DEATH}**）` : '（卒年待补）'} \`source="public-domain"\`${DEATH ? `, \`death_year=${DEATH}\`` : ''}`
    : `- **素材**：**原创** \`source="original"\`（保留创作过程证据：大纲/分镜/提示词/人工修改记录）`;
  const routeTxt = ROUTE === 'A'
    ? `- **路线 A**：先做自家/公版内容 → 投平台活动验证**过审率与数据**；**不签约、不绑独家**（签约类的 5 年授权/独家/首发约束留到数据说话之后再谈）`
    : `- **路线 B**：走平台付费/签约（注意：授权期、独家性、首发约束、违约责任都要先看清）`;
  const body = `# 用户决策账本（\`00-DECISIONS.md\`）—— **每代接手第一件事读它**

> **本文件是用户原话与已决事项的唯一去处**：交接单每代重写（会丢细节），本文件**只增不删**。
> 生成于 ${new Date().toISOString().slice(0, 10)}（\`_new-project.mjs\`）。

---

## 一、🔴 提问纪律（**先穷尽，再提问**）

逐级下走，**只有走到第 4 级才允许提问**：① 查原文/资产/分集稿 → ② 查技能与经验仓库 →
③ 上网搜现成方案 → ④ 以上都没有且必须人定 ⇒ **攒着，成批进确认面板**。

**只能问的四种情形**（其余一律自己定 ＋ 记进本文件）：
1. **不可逆**：删资产、换画风、砍支线、覆盖已交付产物；
2. **花钱或对外发布**：买 GPU/API、上传平台、签约；
3. **纯个人审美取向**，且**没有可推导依据**（可算的取舍不算）；
4. 用户**点名**「这一件等我确认」。

**必须避免的话术**（用户明确反感）：❌「你上网查」 ❌「这个问题还没解决」 ❌ 把两害相权丢给用户
❌ 拿用户已经定过的事（原文/规范/画像里写着）再问一遍。

### 机读块（\`_chk-ask-gate.mjs\` 与静态问询门控 \`@dsh-local/ask-gate\` 读它；改规矩改这里）

<!-- ASK-GATE-BEGIN -->
\`\`\`json
{
  "note": "静态问询门控的规则数据。改这个 JSON 不必重启 DSH（插件按 TTL 重读文件）。",
  "ladder": [
    "1 查原文 bookshelf/raw/",
    "2 查规范/经验仓库 output/experience/** 与本项目 SKILL.md",
    "3 上网搜现成方案（用户明确要求过这一条）",
    "4 以上都没有且必须人定 ⇒ 攒着，成批进确认面板"
  ],
  "allowed": [
    "不可逆：删资产/换画风/砍支线/覆盖已交付产物",
    "花钱或对外发布：买 GPU/API、上传平台",
    "纯个人审美且没有可推导依据（可算的取舍不算）",
    "用户点名『这一件等我确认』"
  ],
  "forbidden": [
    { "pattern": "上网查|搜一下|你去查|网上有没有", "why": "第 3 级是 agent 自己的活，不是用户的" },
    { "pattern": "这个问题还没解决|还没解决吗", "why": "先给进展或已穷尽的证据，别空转回报" },
    { "pattern": "两害相权|二选一.*(取舍|权衡)|你选哪个方案", "why": "先把两全解找出来；只有纯审美取舍才允许问" },
    { "pattern": "原文里|技能里|规范里|画像里.*(怎么|什么|要不要)", "why": "项目规范/技能规范/原文/用户画像里已有的，自己查了照做" },
    { "pattern": "(年龄|几岁|形态|服装|配色|时长|口径).*(你定|你说|你选|要不要)", "why": "凡原文有写、或可从原文/卡片推导的，一律回原文核，别问" }
  ],
  "onDenyTitle": "⛔ 问询门控（ask-gate · 静态插件）—— 本会话第一次提问被拦下 1 次，读完原样重发即通过"
}
\`\`\`
<!-- ASK-GATE-END -->

---

## 二、用户原话（**逐字**，不许改写、不许"总结"、只增不删）

- 「${VERBATIM}」

## 三、已决事项（**别再问；问了就是没读本文件**）

${pd}
${routeTxt}
- **账号**：用**已实名的日常号**；**不新开**（一个身份证只能实名一个账号，且不可解绑）
- **形态**：${FORM}${FORM === '漫剧' ? '（竖屏 9:16 优先，短镜 2–5s，图＋配音＋字幕＋轻动效）；先做 Pilot' : ''}
- **换脸**：**不进成品**（肖像权风险）；成品走纯动漫风 ＋ 参考图/PhotoMaker 锁一致性
- **技能**：**不新开技能**；投稿与合规走 \`aigc-publish\`，生产走上游/下游两个技能
- **字体**：已**全库**换成开源可商用（静态实例在 \`D:\\dsh\\fonts\\\`）；**别再引入系统字体**

## 四、本次要做的（gen0 立项）

1. \`rights.json\`（\`node _chk-rights-chain.mjs --template > rights.json\`，填好跑到绿）
2. \`ai-label.json\`（显式标识文本用 **「含AI生成内容」** —— 平台公约的确切写法）
3. 素材台账（\`node _mk-asset-ledger.mjs .\` 然后逐条补 source/license）
4. 阶段 0 **一次问完**（分集形态/集长/画风/横竖屏/首季集数/先做哪几篇）
5. 一页**立项说明**交用户审 —— **没批之前不要出图**
`;
  fs.writeFileSync(DEC, body, 'utf8');
  L(`③ 写 00-DECISIONS.md（${Buffer.byteLength(body)} B，含 ask-gate 机读块）`);
}

// ── ④ 交接单：占位符换真内容 ＋ 下一步指向决策账本 ──────────────────────
const HAND = path.join(DIR, '00-HANDOFF.md');
if (fs.existsSync(HAND)) {
  let h = fs.readFileSync(HAND, 'utf8');
  const before = h;
  h = h.replace(/> ⚠️ 交接重点：<3–5 条关键事实>/, `> ⚠️ 交接重点：素材＝${TITLE}（${SOURCE}${DEATH ? `，卒 ${DEATH}` : ''}）｜路线 ${ROUTE}｜形态 ${FORM}｜**项目级决定全在 \`00-DECISIONS.md\`（已决事项，别再问）**`);
  h = h.replace(/## 一、当前状态\n[\s\S]*?(?=\n## 二、)/, `## 一、当前状态\n刚立项（gen0）：骨架已建、chain 已铺、\`00-DECISIONS.md\` 已建；**还没读技能、还没建授权链/标识/台账、还没出图**。\n\n`);
  h = h.replace(/## 二、下一步（按序）\n[\s\S]*?(?=\n## 三、)/, `## 二、下一步（按序）\n0. **先读**：\`00-DECISIONS.md\`（已决事项，别再问）→ 加载 \`novel-to-video\`／\`script-to-video\`／\`aigc-publish\`\n   → 读 \`C:\\Users\\Administrator\\.agents\\skills\\_common\\AGENT-CONVENTIONS.md\` 与三个共享库\n   → \`node _chk-skills-read.mjs . --write\` 落回执（**技能升级后一定先红，必须先读全**）\n1. \`rights.json\` → \`ai-label.json\` → \`node _mk-asset-ledger.mjs .\`（三道都跑到绿）\n2. 阶段 0 **一次问完**：分集形态/集长/画风/横竖屏/首季集数/先做哪几篇\n3. 一页**立项说明**（篇目+理由/分集/角色表草案/画风锚点/Pilot 范围）→ **交用户审，没批不出图**\n\n`);
  if (h !== before) { fs.writeFileSync(HAND, h, 'utf8'); L(`④ 交接单已按本项目填实（占位符 → 真内容）`) }
  else L(`④ 交接单没找到已知占位符 ⇒ 未改（请人工看一眼「下一步」）`);
} else {
  L(`④ 交接单不存在（--existing 且老项目没生成？）⇒ 跳过`);
}

// ── ⑤ 拉起配套（看门狗等）────────────────────────────────────────────────
// **为什么必须用 kit.ps1**：它是这套配套的**统一控制面**（`workbench | workshop | comfy | watchdog | all` × start/stop/status），
// 且它的注释里处理掉两条硬规则 —— ① DSH 的 shell 在 Windows job object 里 ⇒ 直接 Start-Process 的进程会**随 DSH 一起死**
// （必须走 WMI `Win32_Process.Create` 逃逸）；② 自我匹配陷阱（调用方命令行里含关键词 ⇒ 会把自己当成看门狗）。
// 配套清单：workbench(8898，含**自动交接看门狗**) ／ workshop(8899) ／ comfy(8188) ／ watchdog(游离看门狗)。
// 默认只拉 **workbench**（它本身就带自动交接看门狗）；comfy 会占 GPU，不默认拉。
const SERVICES = opt('services', 'workbench');
if (SERVICES === 'none') {
  L(`⑤ 跳过拉起配套（--services none）`);
} else {
  const kitPs1 = path.join(KIT, 'kit.ps1');
  if (!fs.existsSync(kitPs1)) {
    L(`⑤ ⚠️ 找不到 kit.ps1（${kitPs1}）⇒ 跳过拉起配套；可手动：powershell -File <kit>\kit.ps1 start ${SERVICES}`);
  } else {
    L(`⑤ 拉起配套（kit.ps1 start ${SERVICES}）`);
    try {
      execFileSync('powershell', ['-ExecutionPolicy', 'Bypass', '-File', kitPs1, 'start', SERVICES],
        { encoding: 'utf8', errors: 'replace', timeout: 240000, maxBuffer: 8 * 1024 * 1024 });
      L(`  ✅ 已请求启动（工作台 http://127.0.0.1:8898/ ／ 自动交接看门狗随之开启）`);
    } catch (e) {
      const t = String(e.stdout || e.message || '').split('\n').filter(Boolean).slice(-2).join(' / ');
      L(`  ⚠️ 拉起失败（可手动重试）：${t.slice(0, 180)}`);
    }
  }
}

// ── 最后：只有一行要粘 ─────────────────────────────────────────────────
L('');
L('='.repeat(72));
L('开好了。你在新会话里只需要粘这一行：');
L('');
L(`      按 ${DIR}\\00-HANDOFF.md 开工。`);
L('');
L('（项目级决定已写进 00-DECISIONS.md，技能/门禁/平台档都在交接单的启动协议里 —— 不用你再说）');
L(`（图形界面：http://127.0.0.1:8898/  —— 项目列表／新建项目／一键开工／自动交接都在那里）`);
L('='.repeat(72));

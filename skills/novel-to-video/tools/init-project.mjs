#!/usr/bin/env node
// init-project.mjs — 新建 novel-to-video 项目骨架（IDE 式目录树 + project.json + 交接单 + 模板卡）
// 用法: node init-project.mjs "<项目目录>" [--title 书名] [--status 完结|连载] [--form 漫剧|电影式]
// 项目目录建议 output/<项目名>（相对工作区根）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(__dirname, '..');
const today = new Date().toISOString().slice(0, 10);

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

const target = process.argv[2];
if (!target) {
  console.error('用法: node init-project.mjs "<项目目录>" [--title 书名] [--status 完结|连载] [--form 漫剧|电影式]');
  process.exit(1);
}
const root = path.resolve(target);
if (fs.existsSync(root) && fs.readdirSync(root).length) {
  console.error('目录已存在且非空，拒绝覆盖：' + root);
  process.exit(1);
}
const title = arg('title', '');
const status = arg('status', '完结');
const form = arg('form', '漫剧');

const dirs = [
  'bookshelf', 'bookshelf/raw', 'bookshelf/ch-cards',
  'assets', 'assets/characters', 'assets/scenes', 'assets/props',
  'episodes', 'frames', 'videos', 'audio', 'subtitles',
  'experience', 'feedback', '_workbench',
];
for (const d of dirs) fs.mkdirSync(path.join(root, d), { recursive: true });

const pname = path.basename(root);
const project = {
  schema: 1,
  project: {
    name: pname,
    novelTitle: title || '',
    author: '',
    status, // 完结 | 连载
    updateFreq: '',        // 连载：日更/周更…
    sentinelChapter: 0,    // 连载：最新已建档章号（哨兵）
    planBuffer: status === '连载' ? 5 : 0, // 连载护栏：规划不超过 最新章-N
    created: today,
    updated: today,
  },
  book: {
    source: '',        // 本地路径 / 番茄书页 URL / 粘贴
    chapters: 0,       // 完结：总章数；连载：当前总章数
    license: '',       // 自有 / 已获授权 / 平台任务授权 / 公版 —— 无授权不接
    targetForm: form,  // 漫剧 | 电影式（可混排）
    aspect: '9:16',
    styleNote: '',
  },
  assets: { characters: [], scenes: [], props: [] },
  episodes: [], // {id,chapters,hook,endHook,duration,assets,status}
  publish: [],
  feedback: [],
  todos: [],
};
fs.writeFileSync(path.join(root, 'project.json'), JSON.stringify(project, null, 2), 'utf-8');

const w = (rel, txt) => fs.writeFileSync(path.join(root, rel), txt, 'utf-8');

w('00-HANDOFF.md', `# ${pname} 交接单（跨对话续跑用）

> 🚨 **新会话启动协议（必守，按序执行，别跳过）**：
> ① 先加载技能：**\`novel-to-video\`**（本文件只是状态快照）；
> ② 加载姊妹技能 **\`script-to-video\`**（到阶段 7 必须完整读）；
> ②-b 加载 **\`aigc-publish\`**（**要投稿/上架/签约就得读它**：素材来源与授权链、合规四件套、
>    平台事实的核实与存证、投稿包、提交与留痕、审核归因）——2026-10 gen32 补；
> ③ 再读**本文件** + 三个共享库：\`output/experience/n2v-experience.md\`、
>    \`output/experience/stv-experience.md\`、\`output/experience/user-profile.md\`；
> ③-b 🔴 读 **\`00-DECISIONS.md\`（用户决策账本）** —— 项目级已决事项与用户原话的唯一去处，
>    **只增不删**；ask-gate 的机读块也在里面 ⇒ **已定过的事别再问**（2026-10 gen32 补）；
> ④ 检查 \`workbench.html\` 是否最新（重建：\`node _workbench/build-workbench.mjs .\`）；
> ⑤ 然后按「下一步」开始。**忘了读技能 = 按记忆瞎做 = 返工。**

> ⚠️ 交接重点：<3–5 条关键事实>
> 最后更新：${today} · 项目刚创建

## 一、当前状态
<完成/卡点/数据位置>

## 二、下一步（按序）
1. 读 novel-to-video SKILL 阶段 0：向用户确认书目/授权/完结还是连载/形态/风格/渠道
2. 阶段 1：导入正文 → 通读建档（完结=整本骨架；连载=存量首读，哨兵=0）
3. 阶段 2：建资产库（角色/服装定妆图/场景/道具/风格锚点）
…

## 三、关键文件
- \`project.json\`：机器可读主数据（连载哨兵/资产登记/分集计划）
- \`workbench.html\`：IDE 式工作台（build-workbench 生成）
- \`bookshelf/\`：书目+速读卡；\`assets/\`：资产库；\`episodes/\`：分集稿
- \`feedback/publish.md|ledger.md\`：发布登记与观众反馈台账

## 四、本阶段踩坑
- （无）
`);

w('bookshelf/00-书目.md', `# 书目卡：${title || '（待填）'}

- 书名 / 作者：
- 来源：<本地路径 / 番茄书页 URL / 粘贴>（正文落 bookshelf/raw/，不进上下文）
- 授权状态：<自有 / 已获授权 / 平台任务授权 / 公版>　（**无授权不改编**）
- 连载状态：${status}　${status === '连载' ? '更新频率：　最新已读章(哨兵)：0　护栏余量：' + project.project.planBuffer : ''}
- 规模：共 0 章 / 约 0 字
- 形态与画幅：${form} / 9:16
- 风格基调：<待用户确认，写 assets/style-anchor.md>
- 主线一句话：
- 首批范围：<先做 3–5 集 Pilot？>
- 其他备注：
`);

w('assets/glossary.md', `# 统一术语表（描述规范：标注语法 + 术语收编）

## 标注语法（本项目的资产标注约定）
- \`<角色id>\` 角色资产　示例：<shen-yan>
- \`[场景id]\` 场景资产　示例：[qingyun-town]
- \`{道具id}\` 道具资产　示例：{moon-key}
- \`【服装:outfit-id】\` 段首换装标记
- \`> [P012] 源:ch-003§2\` 段落定位行（用户提意见用 id）
- 提示词落地时标注展开成资产卡固定串（展开规则见 novel-to-video SKILL 阶段 3.1）

## 称谓表（角色全名 + 小说内全部称谓；新称谓先补表）
| 角色 id | 全名 | 可用称谓 | 备注 |

## 地点别称表（一个地方多个叫法 → 归一到 [场景id]）
| 场景 id | 标准名 | 别称(禁用) |

## 服饰/道具同义词收编（禁止漂移混用）
| 标准词 | 同义词(禁用) |

## 同音/易混专名表（字幕与旁白用；参照 stv 经验"同音归一表"）
| 专名 | 易听错成 | 处理 |

## 群演池（路人模板，不建资产卡）
| 模板 id | 描述 | 用途 |
`);

w('assets/style-anchor.md', `# 风格锚点卡（全书画风/听感统一）

- 画风描述串（提示词后缀，逐字复用）：
- 中文人读版：
- 画幅：9:16（竖屏）
- 模型与提示词语言（英文/中文，查 stv SKILL 4.3 语言表）：
- 光线基调库（措辞固定）：
- 负向提示词统一串：
- 配音/音效偏好（BGM 有无/旁白音色，同步 user-profile.md）：
- 默认集长与分镜时长偏好：
`);

w('episodes/vault.md', `# 伏笔登记表（"不落伏笔"的账本，阶段 5.2 把关）

| F-编号 | 埋设章 | 伏笔内容一句话 | 回收章(未知填?) | 关联资产 | 状态 | 备注(信号转移/暂挂等) |
|---|---|---|---|---|---|---|
| F-01 | ch-000 |  | ? |  | 待收 |  |
`);

w('episodes/pun-ledger.md', `# 梗词典（双关/谐音/暗语/诗句——只许保留，不许改没）

| 编号 | 原文位置 | 字面 | 双关/隐藏义 | 画面呈现策略(对白原句+字幕 / 旁白点破) |
|---|---|---|---|---|
`);

w('episodes/plan.md', `# 分集规划（阶段 5.1）

| 集号 | 原文章节区间 | 本集钩子 | 结尾钩子 | 主线节点 | 情绪弧 | 出场(角色/场景/道具) | 时长 | 状态 |
|---|---|---|---|---|---|---|---|---|
| EP01 | ch-001~ |  |  |  |  |  |  | 规划 |
`);

w('feedback/publish.md', `# 发布登记表（阶段 8.3）

| 集号 | 平台 | 作品页链接 | 视频链接 | 发布日期 | 数据快照(播放/赞/评/完播) | v2 备注 |
|---|---|---|---|---|---|---|
`);

w('feedback/ledger.md', `# 观众反馈台账（阶段 8.4/8.5，让子弹飞）

| FB-id | 日期 | 集 | 主题 | 原始证据(引用1-3条) | 频次 | 数据佐证 | 状态(等待中/已立项/已驳回/已落地) | 裁决理由 |
|---|---|---|---|---|---|---|---|---|
`);

w('experience/07-n2v-project.md', `# 本项目经验快照（本项目特有、无广泛代表性；通用经验写全局仓库）

> 格式：## 场景：<主题> + 日期/项目 + 现象/对策/效果/复用点（<200 行）

（暂无——每阶段顺手续写：艺术改编取舍、本书读者反应、裁决结果…）
`);

// 拷贝工作台模板与生成器到 _workbench/，然后立即构建一次
for (const src of ['templates/workbench.template.html']) {
  fs.copyFileSync(path.join(SKILL_ROOT, src), path.join(root, '_workbench', 'workbench.template.html'));
}
fs.copyFileSync(path.join(SKILL_ROOT, 'tools', 'build-workbench.mjs'), path.join(root, '_workbench', 'build-workbench.mjs'));
fs.copyFileSync(path.join(SKILL_ROOT, 'tools', 'verify-workbench.mjs'), path.join(root, '_workbench', 'verify-workbench.mjs'));
const r = spawnSync(process.execPath, [path.join(root, '_workbench', 'build-workbench.mjs'), root], { stdio: 'inherit' });
if (r.status !== 0) {
  console.error('工作台构建失败（可稍后重试 build-workbench.mjs）');
}

console.log('');
console.log('✅ 项目骨架已建：' + root);
console.log('   下一步：读 novel-to-video SKILL 阶段 0（问清书目/授权/完结或连载/形态/风格）→ 阶段 1 导入与通读建档');
console.log('   工作台：双击 ' + path.join(root, 'workbench.html'));
console.log('   交接单：' + path.join(root, '00-HANDOFF.md'));

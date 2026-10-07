#!/usr/bin/env node
/**
 * _skill-split.mjs —— 把两个 SKILL.md 按**动作**拆成 stages/ 分册（2026-09-13 gen16）
 *
 * 纪律（照经验仓库 `_exp-split.mjs` 的成功做法）：
 *  - **逐字搬运**，不重写、不润色；只加"分册头"（什么时候必须读我 + 本动作门禁）。
 *  - **不留缝、不重复**：按行界切，脚本自报「各册行数之和 + 主文件剩余 = 原文行数」。
 *  - 干跑默认（`--go` 才写盘）。
 *
 * 用法：
 *   node _skill-split.mjs            # 干跑：打印切分表与账目
 *   node _skill-split.mjs --go       # 真写
 */
import fs from 'node:fs';
import path from 'node:path';

const GO = process.argv.includes('--go');

/** 每个技能一份切分表：{file: 输出文件名, title: 分册标题, when: 什么时候必须读我, gates: 本动作相关门禁} */
const PLANS = {
  'novel-to-video': {
    dir: 'C:/Users/Administrator/.agents/skills/novel-to-video',
    chapters: [
      { file: '01-intake-read.md', title: '接书与阅读建档', when: '第一次接一本书 / 要导入正文 / 要做速读卡与骨架（伏笔表、梗词典、名场面、读者共识）', gates: '（建档产物：`_chk-n2v-spec.mjs` 阶段 1 段）', range: [105, 176] },
      { file: '02-assets.md', title: '资产库与描述规范', when: '要建角色卡 / 出定妆矩阵任一格 / 建场景净场图 / 建道具卡 / 改资产标注语法或术语表', gates: '`_chk-assets-manifest.mjs` ｜ `_qa-cell-gate.py`（交付前自检）', range: [177, 368] },
      { file: '03-episodes.md', title: '分集与段落级改编', when: '要排分集 / 写或改段落稿 / 过保真三红线（情节节点·伏笔·双关谐音梗）/ 交逐段确认', gates: '`_chk-n2v-spec.mjs` 阶段 5 段 ｜ `_chk-attribution.mjs`（台词归属）', range: [403, 475] },
      { file: '04-to-production.md', title: '交 script-to-video 出片', when: '一集要出片 / 生成输入包 03-input.md / 要把帧·视频·成片提交确认', gates: '`_chk-attribution.mjs` ｜ `_chk-n2v-spec.mjs` 阶段 7 段', range: [519, 562] },
      { file: '05-publish-feedback.md', title: '平台绑定 · 发布 · 观众反馈闭环', when: '要发布 / 登记每集视频链接 / 采样观众评论 / 做"让子弹飞"裁决', gates: '（暂无；反馈台账由人工核）', range: [563, 608] },
      // ⚠️ 06 册由**两段**组成：阶段 6 工作台（476-518）＋ 阶段 4/9 经验与交接（369-402）
      //    第一版漏了工作台那段（账目工具当场报"差 44 行"，这就是它存在的意义）
      { file: '06-workbench-handoff.md', title: '工作台 · 交接 · 账本与工具约定', when: '建或重建工作台 / 换代会话 / 写交接单 / 写项目经验 / 动共享库 / 省 token 约定', gates: '`_chk-skills-read.mjs` ｜ `_chk-status-fresh.mjs` ｜ `_chk-exp-rules.mjs`', ranges: [[369, 402], [476, 518]] },
      { file: '07-confirm-panel.md', title: '确认面板（各环节用法映射）', when: '要提交任何确认项到面板（confirm_submit）/ 给 stage 归类', gates: '（面板本身无门禁）', range: [609, 627] },
      { file: '08-tools-and-appendices.md', title: '自带工具 · 平台事实 · 产出物速查 · 维护日志', when: '要用技能自带工具 / 查平台链接与合规 / 查"每阶段完成=哪些文件就位" / 改技能本身', gates: '`_chk-n2v-spec.mjs`（**附录 A 的产物清单已被它逐项机检**）', range: [628, 786] },
    ],
    // 主文件保留：头部(1-37 启动协议) + 38-104（总览/需求对照/全局原则/阶段0）
    keepHead: [1, 37],
    keepBody: [38, 104],
  },
  'script-to-video': {
    dir: 'C:/Users/Administrator/.agents/skills/script-to-video',
    chapters: [
      { file: '01-input-collect.md', title: '输入收集与改写', when: '要开新项目问清参数 / 要改写剧本（详细化·隐晦处理·消除歧义）', gates: '（改写产物由人工核）', range: [85, 142] },
      { file: '02-storyboard.md', title: '自动分镜（含「说话人」必填字段）', when: '要切分镜 / 填分镜表 / 定镜号与时长 / **必须逐句标说话人**', gates: '`_chk-attribution.mjs`（台词归属四方互校）', range: [143, 192] },
      { file: '03-consistency.md', title: '角色一致性（角色卡·模板·服装串）', when: '要建角色卡 / 定固定描述模板 / 定服装串与换装点', gates: '（一致性由 `_qa-cell-gate.py` 兜）', range: [193, 233] },
      { file: '04-frames.md', title: '首尾帧生成（含本地模型与语言适配）', when: '要出首帧尾帧 / 选生图渠道与模型 / 决定提示词语言 / 做角色一致性手段（PhotoMaker·img2img·换脸）', gates: '`_qa-cell-gate.py`（交付前自检）｜ `_chk-assets-manifest.mjs`', range: [234, 367] },
      { file: '05-video.md', title: '视频生成（含 H3/Wan 原生音频与配音字幕）', when: '要出视频 / 选生视频平台 / 写运动提示词 / 做配音与字幕', gates: '`_chk-sync.py`（音画对轴）｜ `_chk-subtiming.py`（字幕）｜ `_music-probe.py`（幻觉BGM）', range: [368, 469] },
      { file: '06-deliver.md', title: '交付与成本报告', when: '一集要交付 / 出 preview.html / 写成本报告', gates: '（交付清单人工核）', range: [470, 498] },
      { file: '07-experience.md', title: '自主学习与经验沉淀', when: '一条经验要入库 / 要写项目经验快照 / 想让工坊界面随经验自动变', gates: '`_chk-exp-rules.mjs` ｜ `_exp-for.mjs --scan`', range: [499, 606] },
      { file: '08-handoff.md', title: '项目交接（压缩上下文续跑）', when: '要换代 / 写交接单 / 接手上代', gates: '`_chk-skills-read.mjs`', range: [607, 660] },
      { file: '09-confirm-panel.md', title: '确认面板（会话隔离机制）', when: '要提交/改确认面板 / 动面板插件代码 / 排面板样式', gates: '（改面板插件后须重启 DSH + 编译校验）', range: [661, 676] },
      { file: '10-tools-and-cost.md', title: '工具与执行约定 · 成本控制与省 token', when: '要用 B 站/whisper/浏览器桥等工具 / 要派子代理 / 要跑长任务 / 要下载大文件', gates: '`_cost-gate`（派子代理与长任务前打印硬锚点）', range: [677, 796] },
      { file: '11-faq.md', title: '常见问题', when: '遇到症状想快速定位（首尾帧跳变/画面粗糙/角色不一致/镜头超时）', gates: '（无）', range: [797, 809] },
    ],
    keepHead: [1, 38],
    keepBody: [39, 84],
  },
};

function header(name, ch) {
  return `# 分册 · ${ch.title}（${name}）\n\n`
    + `> ## 🚩 什么时候**必须**读我：${ch.when}\n`
    + `> **怎么保证不靠记性**：跑 \`node <项目>/_skill-for.mjs ${ch.file.replace(/^\d+-|\.md$/g, '')}\`\n`
    + `> 本场景相关门禁：${ch.gates}\n`
    + `> ⚠️ 本册是从 \`SKILL.md\` **逐字搬运**的（不重写）；原版全文在同目录 \`archive/SKILL-full-*.md\`。\n\n---\n\n`;
}

let bad = 0;
for (const [name, plan] of Object.entries(PLANS)) {
  const src = path.join(plan.dir, 'SKILL.md');
  const raw = fs.readFileSync(src, 'utf8').replace(/^\uFEFF/, '');
  const all = raw.split('\n');
  const total = all.length;

  console.log(`\n${'='.repeat(86)}\n${name}  原文 ${total} 行\n${'='.repeat(86)}`);

  const used = [];
  const outdir = path.join(plan.dir, 'stages');
  let sumCh = 0;

  for (const ch of plan.chapters) {
    // 支持单区间 `range` 或多区间 `ranges`（一册可收拢多处内容）
    const segs = ch.ranges || [ch.range];
    const parts = [];
    let n = 0;
    for (const [a, b] of segs) {
      parts.push(all.slice(a - 1, b).join('\n'));
      n += b - a + 1;
      used.push([a, b]);
    }
    const body = parts.join('\n\n');
    sumCh += n;
    const label = segs.map(([a, b]) => `${a}-${b}`).join(' + ');
    console.log(`  ${ch.file.padEnd(26)} 行 ${label.padEnd(15)} (${String(n).padStart(3)} 行)  ${ch.title}`);
    if (GO) {
      fs.mkdirSync(outdir, { recursive: true });
      fs.writeFileSync(path.join(outdir, ch.file), header(name, ch) + body.replace(/\n+$/, '') + '\n', 'utf8');
    }
  }

  const keepH = plan.keepHead, keepB = plan.keepBody;
  const keepHn = keepH[1] - keepH[0] + 1, keepBn = keepB[1] - keepB[0] + 1;
  console.log(`  ${'（主文件保留：头部）'.padEnd(24)} 行 ${String(keepH[0]).padStart(4)}-${String(keepH[1]).padEnd(4)} (${String(keepHn).padStart(3)} 行)  启动协议`);
  console.log(`  ${'（主文件保留：总览+原则+阶段0）'.padEnd(23)} 行 ${String(keepB[0]).padStart(4)}-${String(keepB[1]).padEnd(4)} (${String(keepBn).padStart(3)} 行)`);

  const accounted = sumCh + keepHn + keepBn;
  const ok = accounted === total;
  console.log(`  ${'-'.repeat(84)}`);
  console.log(`  账目：分册合计 ${sumCh} + 主文件 ${keepHn + keepBn} = ${accounted} ／ 原文 ${total}  → ${ok ? '✅ 无遗漏无重叠' : '❌ 对不上（差 ' + (total - accounted) + ' 行）'}`);
  if (!ok) bad++;

  // 重叠检查
  const sorted = used.slice().sort((x, y) => x[0] - y[0]);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i][0] <= sorted[i - 1][1]) { console.log(`  ❌ 分册区间重叠: ${sorted[i - 1]} 与 ${sorted[i]}`); bad++; }
  }
  if (GO) {
    fs.writeFileSync(path.join(plan.dir, 'stages', '_index.json'),
      JSON.stringify(plan.chapters.map((c) => ({ file: c.file, title: c.title, when: c.when, gates: c.gates })), null, 1), 'utf8');
    console.log(`  ✅ 已写出 ${plan.chapters.length} 册 → ${path.relative(plan.dir, outdir)}/`);
  }
}

console.log('\n' + (bad ? `❌ ${bad} 项异常` : '✅ 切分表账目平衡、无重叠'));
if (!GO) console.log('（干跑：未写盘。确认后加 --go）');
process.exit(bad ? 1 : 0);

import fs from 'node:fs';
import path from 'node:path';

const SKILLS = [
  { name: 'novel-to-video', dir: 'C:/Users/Administrator/.agents/skills/novel-to-video', keepUpTo: 104, h1: '# 网文小说 → AI 漫剧/漫剧视频 一条龙（上游改编管线）', lead: '一句话定位：**novel-to-video 管"把一本书变成一集集忠实又有传播力的改编稿 + 资产库"，script-to-video 管"把一集改编稿变成分镜与视频"。**\n两技能共享同一套角色模板串、服装串与风格锚点约定（stv 阶段 3 那张表），n2v 在上游把它们做成"资产库 + 描述规范"，避免每集从零发明。' },
  { name: 'script-to-video', dir: 'C:/Users/Administrator/.agents/skills/script-to-video', keepUpTo: 84, h1: '# 剧本 → 分镜 → 首尾帧 → 视频 一条龙流水线', lead: '一句话定位：把一段文字（剧本/小说片段/大纲）做成可用的短视频 —— 合规改写 → 自动分镜 → 角色一致性 → 首尾帧 → 视频 → 交付，全程在 agent 内完成。' },
];

for (const s of SKILLS) {
  const p = path.join(s.dir, 'SKILL.md');
  const all = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '').split('\n');
  const head = all.slice(0, s.keepUpTo);           // 保留（含启动协议，稍后单独改）
  const idx = JSON.parse(fs.readFileSync(path.join(s.dir, 'stages', '_index.json'), 'utf8'));

  const rows = idx.map((c, i) => `| ${String(i + 1).padStart(2, '0')} | \`stages/${c.file}\` | ${c.title} | ${c.when} | ${c.gates} |`).join('\n');

  const body = `
## 行动索引（**做什么 → 读哪一册**；这是本技能的主入口）

> 📌 **读法变了（2026-09-13）**：本文件只留**核心**（启动协议 / 总览 / 本索引 / 全局原则 / 省 token 硬锚点）。
> **具体操作手册按"动作"拆进 \`stages/\` 分册**，每册头部写死「什么时候必须读我」+ 本动作门禁。
> 先查下表 → \`read\` 那一册（**不要凭记忆做**）→ 需要核对原文时查 \`archive/SKILL-full-*.md\`。

| # | 分册 | 它管什么 | 什么时候必须读 | 本动作门禁 |
|---|---|---|---|---|
${rows}

**怎么保证不靠记性**（三层，与项目经验仓库同一套做法）：
1. **本索引**（你正在读的这张表）＝ 静态入口；
2. **动作触发**：\`node <项目>/_skill-for.mjs <分册名>\` —— 把该册**与必须跑的门禁**一起打出来
   （分册名见表里第二列的短名，如 \`intake-read\` / \`to-production\`；\`--list\` 列全部）；
3. **回执门禁**：\`node <项目>/_chk-skills-read.mjs . --write\` —— 记「核心已读 + 用到的分册已读」。

## 全局原则（每条都要遵守）

1. **资产先行**：任何分集/改编稿引用的人物、服装、场景、道具必须先存在于资产库；文字与图互为印证。
2. **保真红线**：情节节点、角色动机、情绪弧线、对白意图、伏笔、双关谐音梗——六样不许丢失或篡改。
3. **双层经验**：通用经验写 \`output/experience/*.md\`；本项目特有的艺术得失写项目 \`experience/\`；**维护规则见 \`output/experience/MAINTENANCE.md\`**。
4. **让子弹飞**：观众/用户即时反馈默认先记账不执行（窗口见 05 册）；但面板上用户明确的 ❌ 按流程立即响应。
5. **省 token**：见下节硬锚点 —— **它是横切的，任何动作都适用**。
6. **先查现成方案**：动手前先 web_search / 查本机官方工作流与已有转写；没有现成方案才自行设计（见 08 册工具表）。

## 🚨 省 token 硬锚点（**横切：任何动作都适用，不是某一册的事**）

> 这一节是「省 token 约定」里**每个会话都必须知道**的部分。细则在分册里（01 册查书粒度、08 册查工具与长任务）。
> **为什么放核心**：分册按动作读 ⇒ 若省 token 只写在某一册里，做别的动作的会话就永远看不到它（用户明确点过这个风险）。

| # | 硬锚点 | 数值/判据 |
|---|---|---|
| 1 | **原文不进上下文** | 整本书按 **2–4 个大块**（每块 **40–60 万 token** ≈ 200–350 章）一次读完即落盘；块间只带骨架索引。**任何环节都不重读原文** |
| 2 | **一本书的 token 账** | 中文 1 字 ≈ 0.6–1 token；1000 章/200 万字 ≈ **150–210 万 token**（放不进 1M 窗口）⇒ 必须分块 |
| 3 | **❌ 反面教材：一章一代理** | 实测 41 个"一章级"子代理烧 **¥17.52 / 1617 步**；按"块"读只要 **¥2–4**（**贵 4~10 倍**） |
| 4 | **子代理硬上限** | **同时活跃 ≤2、单阶段累计 ≤5**；本部署**同进程运行**（并发=内存线性增长）⇒ **禁 fan-out**（含 \`workflow\` 大规模扇出） |
| 5 | **派发前四问** | ① 能脚本化吗 ② 粒度 ≥20 章（按块/卷）吗 ③ running 子代理 <2 吗 ④ 可用内存 ≥6GB 吗 —— **任一不满足就不许派** |
| 6 | **长任务只回摘要** | 输出重定向落盘（\`> out.log 2>&1\`），主会话只留「路径 + 一句话结果」；**禁止**整页输出/长 tail/目录树 dump |
| 7 | **替代优先级** | **脚本 > 单会话分块 > 少量子代理 >（禁用）大规模扇出** |
| 8 | **健康线** | **每步输入 ≤80k**（demo 样板 57k/步）；超过 **150k/步** = 工作集失控 ⇒ 先换代或改脚本化 |
| 9 | **熔断信号** | Memory Compression 异常增大 / 可用内存 <4GB / DSH 无响应 / 会话列表大量 running ⇒ **立即停派并发** |

## 三层结构（本技能自己的组织方式）

\`\`\`
<技能基目录>/
├── SKILL.md                     ← 本文件：核心（启动协议 + 索引 + 原则 + 省token硬锚点）
├── stages/<动作>.md             ← 19 册操作手册（按动作，用到才读；头部有触发条件与本动作门禁）
├── archive/SKILL-full-<日期>.md ← 拆册前的 SKILL.md 原文（**逐字**，不要删）
└── tools/ templates/ ...        ← 自带工具与模板（见 08 册工具表）
\`\`\`

## 技能维护日志

> **完整日志已移进 **\`archive/SKILL-full-*.md\`** 的「附录 C：技能维护日志」**（逐字保留）。
> 这里只留**最近 3 条**（改技能必读；改完追加一行）：

- **2026-09-13 gen16**：**按动作拆 6 册 + 核心瘦身**（本文件 88.3KB → 约 8KB）。用户点名的动机是"不想一读经验就占太多上下文"；
  实测发现真正的大头是**两个 SKILL.md 共 156.6KB**（经验仓库必读层只有 44.3KB）。做法照经验仓库那套：
  **先逐字归档 → 再拆（账目平衡 + 逐行反查无丢失）→ 每册头部写触发条件与本动作门禁**。
  配套新增 \`_skill-for.mjs\`（动作触发）与 \`_chk-skill-split.mjs\`（内容存活门禁）。
  ⚠️ 关键设计：**「省 token 硬锚点」留在核心**（横切关注点），不放进任何单一分册 —— 否则按动作读的会话会看不到它。
- **2026-09-12 gen15**：启动协议写死「\`skill\` 加载之后**必须再用 \`read\` 读全 SKILL.md**」（\`skill\` 工具输出会被静默截断，
  实测 n2v 83KB 被砍 33KB、正好是阶段 3~7）+ 读完**回执行数** + 门禁 \`_chk-skills-read.mjs\` 兜底。
- **2026-09-12 gen15**：**「说话人」升格为分镜必填字段**（n2v 5.3 的 \`【对白】\` 必须带说话人；n2v 7.1 的对白原文表必须含说话人列并同源）。
`;

  const out = head.join('\n').replace(/\n+$/, '') + '\n' + body;

  // ⚠️ 顺序错了就会白改一场（我第一版就是这么错的）：**启动协议在 `head` 里**，
  //    必须在 `head` 上做替换，再与新增正文拼接 —— 只替换拼好的 `out` 等于没改。
  // ⚠️ 两个坑（都踩过）：
  //    ① 正则别写"紧" —— 原文是「读全 `SKILL.md` **原文**」，把措辞写死就匹配不上；**只锚标记与句末**。
  //    ② **"命中"的判据必须是"替换后文本真的变了 且 旧标记确实消失"**，不能用 `re.test()`（会假绿）。
  const headText = head.join('\n');

  const NEW_RULE = (label) =>
    `${label} 🔴 **本技能自 2026-09-13 起改为「核心 + 按动作取册」三级读法 —— 只靠 \`skill\` 工具的输出仍然不算读全**：\n`
    + '>    `skill` 的排版输出**会被静默截断，而 agent 无法察觉**（2026-09-12 实测：n2v 那份 SKILL.md 83KB 被砍 33KB，\n'
    + '>    正好是阶段 3~7 ⇒ 接手方漏读"角色标注语法/段落改编稿规格/输入包"三节 → 直接返工）。\n'
    + '>    ⇒ **三级读法**：⒜ 读本文件（核心，短）；⒝ **按行动索引取册** —— `node <项目>/_skill-for.mjs <分册短名>`\n'
    + '>      把该册**与必须跑的门禁**一起打出来（`--list` 列全部），再 `read` 那一册；\n'
    + '>    ⒞ **首读一本新书 / 新项目**（阶段 0~1）仍要求把相关两册读全；**日常迭代**（改一集/补一格/修一帧）只按动作取册。\n'
    + '>    ⇒ **兜底靠门禁不靠记性**：跑 `node _chk-skills-read.mjs . --write` 落回执（记「核心已读 + 用到的分册已读」），\n'
    + '>      行数与文件实际不符即非零退出（技能升级后自动要求重读）。';

  // 两个技能的协议标记不同（n2v=②-b / stv=③-b）；末尾统一锚到"自动要求重读）。"
  const PATTERNS = [
    { re: /②-b 🔴[\s\S]*?自动要求重读）。/, old: '②-b 🔴', label: '②-b' },
    { re: /③-b 🔴[\s\S]*?自动要求重读）。/, old: '③-b 🔴', label: '③-b' },
  ];
  let headNew = null, hit = null;
  for (const p of PATTERNS) {
    if (!p.re.test(headText)) continue;
    const cand = headText.replace(p.re, NEW_RULE(p.label));
    if (cand === headText) continue;                                  // 没变 ⇒ 不算命中
    if (cand.includes(p.old + ' **两个技能都必须用') || cand.includes(p.old + ' **本技能自己的')) continue; // 旧表述还在
    headNew = cand; hit = p.label; break;
  }
  if (!hit) { console.error(`  ❌ ${s.name}: 启动协议替换未命中（head 里没找到可替换的标记）—— 不写盘`); process.exitCode = 1; continue; }
  if (!headNew.includes('三级读法')) { console.error(`  ❌ ${s.name}: 替换后 core 里找不到"三级读法"—— 不写盘`); process.exitCode = 1; continue; }

  const final = headNew.replace(/\n+$/, '') + '\n' + body;
  console.log(`  ${s.name}: 启动协议已改写（命中 ${hit}；旧表述已消失；三级读法在）`);
  fs.writeFileSync(p + '.new', final, 'utf8');
  console.log(`  ${s.name}: 生成 ${path.basename(p)}.new（${(Buffer.byteLength(out, 'utf8') / 1024).toFixed(1)}KB，原 ${(Buffer.byteLength(all.join('\n'), 'utf8') / 1024).toFixed(1)}KB）`);
}

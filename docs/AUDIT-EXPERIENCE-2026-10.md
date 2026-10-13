# 经验仓库内容审计（n2v-kit / experience）

> **审计对象**：`D:\dsh\n2v-kit\experience\**`（必读层 / by-scene 全册 / 两份压缩前全文 / MAINTENANCE / SYSTEM-REVIEW / 用户画像 / `*.bak`）
> **对比对象**：`D:\dsh\n2v-kit\skills\**\SKILL.md`、`skills\*\stages\*.md`、`skills\_common\AGENT-CONVENTIONS.md`
> **纪律**：**只读未改** —— 本轮没有修改、移动、删除任何技能/经验文件（唯一写入是本报告与 `docs\_audit_tmp\` 下的取证日志）。
> **方法**：先 grep/Select-String 定位再切片读；两份 100KB 级文件（`stv-experience-full-20260911.md` 180KB、`by-scene` 大册 40KB+）**没有整篇读**，全部用行号取证。
> **口径**：所有行号 = 该文件第 N 行（`ReadAllLines` 口径）；所有数字附复现命令（附录 A）。
> **时间戳**：2026-10（审计当日）。⚠️ **审计期间仓库发生过一次同步**（见 §2.16），凡受影响处均标明「审计起点 T0 / 审计终点 T1」两个读数。

---

## 0. 一页结论（TL;DR）

**一句话**：这套经验仓库的**结构是对的**（必读层 + 按动作分册 + 门禁兜底），但它现在有**三类真问题**：**同一事实平均写 3~4 遍**、**三套规则号正则互相看不见对方**（导致 5 处真撞号被门禁判绿）、**185 条规则不在任何启动必读路径上**。

### 0.1 体量（T1 实测）

| 分组 | 文件数 | 体积 | 占 `experience/` |
|---|---|---|---|
| `experience/` 全部 | 31 | **874.1 KB** | 100% |
| 活文件 | 23 | 601.2 KB | 68.8% |
| **`*.bak` 备份** | **8** | **272.9 KB** | **31.2%**（且全部属"含活文件没有的内容"档，见 §5.1） |
| `by-scene/` 16 册 | 16 | 294.9 KB | 33.7% |
| **启动必读集合**（2 SKILL + 共享件 + 2 必读层 + 画像） | 6 | **58.7 KB / 653 行** | 6.7% |
| `MAINTENANCE.md`（不在启动路径） | 1 | 54.0 KB / 489 行 | 6.2% |
| 压缩前全文 ×2 | 2 | 208.6 KB / 1656 行 | 23.9% |

### 0.2 规则账

| 指标 | 数值 | 说明 |
|---|---|---|
| 编号条目（行） | **187** | 含册内子序号（1./2. 等假阳性）；按"规则块"另计为 **186**（差异即此类子序号） |
| **去重规则号** | **166** | 范围 **1~168**，仅缺 **57、151**（`stv-experience.md:7` 说"1~92"已过时） |
| 其中**列表式** `N.` | 106 | **只有这 106 条被 `_exp-for.mjs --scan` 与 `_chk-exp-rules.mjs` 看见** |
| 其中**标题式** `## N.` | 65 | **两道门禁都看不见**（真撞号 5 处全在这里） |
| n2v 侧场景条目 | 28 | 27 个 `## 场景` + `n2v-form-baseline.md` 的 128 条 |
| **真撞号（同号不同册）** | **5** | 128 / 134 / 135 / 136 / 137（§2.2） |
| **不在启动必读路径上的条目** | **185** | stv 159 + n2v 26（§3） |

### 0.3 最要紧的五条

1. **三套口径不算同一个东西**（§2.0）：`MAINTENANCE.md:100` 的取号命令只认标题式（max=168），`_exp-for.mjs:54`/`_chk-exp-rules.mjs:80` 只认列表式（max=137），结果 **5 处真撞号一处没报**，门禁现场跑**绿**。
2. **`script-adapt.md:8` 的"取号时全库最大号 = 128"是错的**（实测 168 / 137 两口径都不是 128）⇒ 新增的 134~137 与 `pipeline-accounts`(134/135/136)、`ffmpeg-assemble`(137) **全部撞号**，正是 `MAINTENANCE §3.5` 要防的事故第二次发生（§2.2）。
3. **`stv-experience.md:29-30` 声称「零、用户原始要求」已落进技能侧**（顶部协议 ＋ §8.2「0」＋ §8.3「0」＋ §8.4 模板）—— **实测为假**：仓内 + 部署侧 skills 全域 grep「用户原始要求 / 零、」**0 命中**（§2.10）。这条全库最重的要求目前**只躺在两个经验必读层里**。
4. **185 条规则只在按动作分册里**，且 `script-adapt.md`（4 条，134~137）**连必读层索引表都没进** ⇒ 新会话若不知道册名，永远不会读到它（§3）。
5. **体积大头已经不在经验仓库**：启动必读集合只占 6.7%，`MAINTENANCE.md`(54KB) + 两份存档(208.6KB) + `.bak`(272.9KB) 占 61.8% —— 继续"瘦身"该砍的是**后三者**，不是必读层。

---

## 1. 重复清单（同一事实/规则出现在 ≥2 处）

> 判据：**同一可执行约定**（同样的数值/同样的话术/同样的门禁命令）在不同文件重复陈述；归档件里的「逐字快照」单列（§1.15），因为是**有意的冻结副本**。

| # | 事实/规则 | 位置 A | 位置 B（及更多） | 为什么算重复 |
|---|---|---|---|---|
| 1.1 | **省 token 硬锚点 9 条** | `skills\_common\AGENT-CONVENTIONS.md:63-73`（SSOT，表格全文） | ① `skills\novel-to-video\SKILL.md:119-125`（只留指针）② `skills\script-to-video\SKILL.md:112-118`（只留指针）③ `skills\novel-to-video\archive\SKILL-full-2026-09-12.md:675-683`（逐字旧文）④ `plugins\cost-gate\rules.json` 的 `pitfalls[].rule="硬锚点 6"` 与 `pitfallsNote`⑤ `plugins\cost-gate\README.md:11`（dispatch 门"先把 9 条硬锚点怼到眼前"，正文运行时**再读一遍 SKILL.md**）⑥ `experience\by-scene\handwritten-data.md:65`、`:87`（引用锚点④）⑦ `experience\by-scene\pipeline-accounts.md:39-45`（同一批判） | gen32 已把它抽成单一事实源，但**运行时门控又按字面把 SKILL.md 里的锚点读一次**（⑤），且分册里三处复述它的动机 —— 现在有 **7 处入口**指向同一段文字，任一改口径都要改 3 处以上 |
| 1.2 | **「长任务只回摘要 / 禁止目录树 dump」** | `AGENT-CONVENTIONS.md:70`（锚点 6 表格行） | ① `plugins\cost-gate\rules.json` 的 `pitfalls[id=recurse-dump]`（`title`/`why`/`fix` 全文复述锚点 6+8）② 本项目运行时实际以 300~450 token/次回灌该条（`SYSTEM-REVIEW-2026-10-07.md:31`） | 同一条规则**同时**是文档条目、插件规则对象、运行时提示文本三份手写副本；`SYSTEM-REVIEW:50` 已实测"我第 5 次被拦时已条件反射原样重发、没读提示" |
| 1.3 | **「资产先行」** | `skills\novel-to-video\SKILL.md:112`（带"**先改资产卡，才允许改正文**"） | ① `skills\script-to-video\SKILL.md:105`（**同一句但少了"先改资产卡"限定**）② `skills\novel-to-video\SKILL.md:41`（总览"先描述后出图"）③ `skills\novel-to-video\archive\SKILL-full-2026-09-12.md:92` | 同一原则两处措辞不同（A 带硬限定、B 不带）⇒ 同一动作在两技能里"能不能先改正文"的答案不一致（见 §2.13） |
| 1.4 | **「保真红线」** | `skills\novel-to-video\SKILL.md:113`（**六样**：情节节点/角色动机/情绪弧线/对白意图/伏笔/双关谐音梗） | ① `skills\script-to-video\SKILL.md:106`（同六样，逐字相同）② `skills\novel-to-video\SKILL.md:101`（同一文件里叫"**保真三红线**"：情节节点·伏笔·双关谐音梗）③ `skills\script-to-video\archive\SKILL-full-2026-09-12.md:106`（**四样**）④ `skills\script-to-video\stages\01-input-collect.md:78`（**四样**）⑤ `experience\pipeline-accounts.md:31`（把"说话人"抬到与"不删情节节点"同级） | 同一红线有 **六样 / 四样 / 三红线 / 五样（加说话人）** 四种枚举，且**同一个 SKILL.md 里两种并存**（:113 vs :101）⇒ 门禁枚举时无法确定该查几项 |
| 1.5 | **「让子弹飞」裁决窗口** | `skills\novel-to-video\SKILL.md:57`（"默认 **24–48h** 后才裁决"） | ① `skills\novel-to-video\stages\05-publish-feedback.md:41`（同句 + "窗口长度按集热度调"）② `skills\novel-to-video\SKILL.md:115`（"窗口见 05 册"）③ `skills\script-to-video\SKILL.md:108`（"裁决窗口见 **n2v 的** `stages/05-publish-feedback.md`"+gen32 订正括注）④ `skills\aigc-publish\stages\06-review-feedback.md:33`（"裁决窗口见 **n2v 05 册**"）⑤ `skills\novel-to-video\archive\SKILL-full-2026-09-12.md:603`（原文）⑥ `docs\REMEDIATION-2026-10.md:180`（P2-3 专门修过这条的册号误指） | 同一条 24–48h 规则在**两个技能 + 发布技能**各有副本，且"05 册"在 stv 里指 video、在 n2v 里指 publish —— gen32 只订正了 stv 那处，`n2v SKILL.md:115` 的"05 册"歧义仍在 |
| 1.6 | **H3 必带尾帧 / 无背景音乐 / 固定 seed（三条一体）** | `skills\script-to-video\SKILL.md:19`（把这三条列为"血的教训"） | ① `experience\stv-experience.md:46`（必读层，🔴 摘要）② `experience\by-scene\h3-video.md:14/16/18`（规则 1/2/3 正文）③ `experience\user-profile.md:23/25`（用户偏好副本："不要背景音乐"、"H3 必须带 last_frame"）④ `skills\script-to-video\SKILL.md:26`（驱动预检清单：有首帧/有尾帧/写了无背景音乐/有 seed）⑤ `experience\stv-experience-full-20260911.md:629/630/631`（H3 7 条硬规则版）⑥ 同文件 `:1351 / :1399 / :1450`（**同一份必读层快照连写三遍的 🔴 摘要行**） | 同一组三规则至少有 **4 类载体 7 处正文**；其中 `user-profile.md` 那份是"用户偏好"身份写的，与规则身份不同源 ⇒ 改 H3 参数时容易只改一处（这正是它被列"违反必返工"的原因） |
| 1.7 | **「先查现成方案」** | `skills\novel-to-video\SKILL.md:117`（全局原则 6） | ① `skills\script-to-video\SKILL.md:110`（**逐字相同**：动手前先 web_search / 查本机官方工作流与已有转写）② `skills\novel-to-video\stages\08-tools-and-appendices.md:29` ③ `skills\script-to-video\stages\10-tools-and-cost.md:40` ④ `skills\script-to-video\stages\11-faq.md:14` ⑤ `skills\script-to-video\stages\04-frames.md:26-27`（"第 0 步"）⑥ `skills\novel-to-video\stages\02-assets.md:71-76`（"第 0 步"＋两条确切路径）⑦ `skills\script-to-video\archive\SKILL-full-2026-09-12.md:688/693/810` ⑧ `skills\novel-to-video\archive\SKILL-full-2026-09-12.md:656` ⑨ `experience\by-scene\gpu-coordination.md:113`、`:121`（"这是同一个病的第三次"）⑩ `experience\by-scene\anima-image.md:103` | 同一纪律 **10 处**，两条"确切路径"（ComfyUI 官方模板目录 / `D:\dsh\bili-audio\*.txt`）在 4 处逐字重复；`gpu-coordination.md:121` 自己承认"已记过三次、还是没拦住" —— 复述没换来执行 |
| 1.8 | **确认面板用法（逐项 ✅/❌ + 按环节分组 + stage 归类）** | `skills\script-to-video\stages\09-confirm-panel.md:17`（逐项独立确认、无整组按钮）、`:19`（`/confirm3` 按环节分组、v21 富文本/媒体卡） | ① `skills\novel-to-video\stages\07-confirm-panel.md:12`（自述"面板机制**沿用** stv SKILL 章，本册只规定各环节怎么用"）② `skills\novel-to-video\stages\02-assets.md:179-186`（工作台"就地确认"，与面板并行的一套）③ `skills\novel-to-video\stages\04-to-production.md:32`（首尾帧就地确认＋同步面板"阶段=首尾帧"）④ `experience\user-profile.md:38`（"逐项确认（✅/❌+留言）"用户习惯副本）⑤ `experience\by-scene\n2v-workbench-panel.md:16-42`（静默丢失 bug 与 cfVerifySaved）⑥ `skills\novel-to-video\archive\SKILL-full-2026-09-12.md:677/679`（原文）⑦ `skills\novel-to-video\stages\06-workbench-handoff.md:75`（三个恒常按钮） | "面板机制"声明只在 stv 09 一处维护，但**行为契约被 6 处复述**，且出现两套确认通道（面板 confirm_submit / 工作台就地确认）；两边各自解释"什么算确认完成"，`n2v-workbench-panel.md:16` 的坑就是两套通道口径不同造成的 |
| 1.9 | **「零、用户原始要求（逐字 · 硬约束）」** | `experience\stv-experience.md:20-30`（元规则 9，含升格理由） | ① `experience\n2v-experience.md:25`（元规则 6，一句摘要）② `experience\stv-experience-full-20260911.md:1450` 附近的必读层快照（历史副本） | 这条**只有经验侧两处**（技能侧 0 命中，见 §2.10）；两处口径不同：stv 版含"读在前、动手在后 / 只增不删 / 错别字原样保留"三段，n2v 版只剩一句 ⇒ 照 n2v 版执行会漏掉"只增不删" |
| 1.10 | **门禁「有约束力的三条判据」** | `experience\MAINTENANCE.md:60-64`（§3 第 5 条） | ① `skills\_common\AGENT-CONVENTIONS.md:112-116`（§4.4，**逐字搬自** SYSTEM-REVIEW）② `experience\by-scene\pipeline-accounts.md:63`（"判据三条：动作发生时才出现｜只拦一次且能自己解除｜有机器可读的自报"）③ `experience\SYSTEM-REVIEW-2026-10-07.md:139`（自述与本仓 §3 第 5 条"自相印证"）④ `MAINTENANCE.md:167`（§8 变更记录里再复述一遍） | 同一判据 **5 处**；AGENT-CONVENTIONS 与 MAINTENANCE 是**两份都自称权威**的文本（一份是技能侧共享件、一份是仓库法律），改了任一份另一份不会自动跟 |
| 1.11 | **门禁入选判据「命中一次必须阻止昂贵且不可逆的动作」** | `AGENT-CONVENTIONS.md:118-121`（§4.5） | ① `SYSTEM-REVIEW-2026-10-07.md:56-59`（原文，未删）② `plugins\cost-gate\rules.json` 的 `pitfallsNote.ruler`（运行时再写一遍） | gen32 的"抬出来"是**复制**而非移动：原文留在 SYSTEM-REVIEW（该文件自述"不进必读层"），运行时又抄一遍 |
| 1.12 | **「双份必漂移 ⇒ 一套逻辑一处维护」** | `AGENT-CONVENTIONS.md:130-133`（§4.7） | ① `skills\novel-to-video\SKILL.md:124`、`skills\script-to-video\SKILL.md:117`（"一处维护、两处引用（RUNTIME.md §8.1 的同一条教训）"）② `experience\n2v-experience.md:26-27`（元规则 7，实测"四对：部署的技能／chain／plugins／经验镜像"）③ `RUNTIME.md:132`（镜像侧永久残留） | 同一教训 4 处，且**它自己就是双份的**（技能侧说一次、经验侧说一次）—— 本轮实测该教训仍然成立（§2.16） |
| 1.13 | **「用户看到的界面才是他的真相」/ 改项目不改数据源 = 没改** | `experience\stv-experience.md:19`（元规则 8，指向硬规则 76） | ① `experience\n2v-experience.md:24`（元规则 5，逐字同句）② `experience\stv-experience-full-20260911.md:1351/1399/1450`（三份快照里各一份） | 两技能必读层**各写一份**同一元规则（措辞完全相同），且 n2v 版丢了"（硬规则 76）"的溯源号 |
| 1.14 | **「原文是唯一权威」** | `experience\n2v-experience.md:40`（必读两条之一） | ① `experience\user-profile.md:40-47`（含用户原话与现象）② `skills\novel-to-video\stages\01-intake-read.md` 与 `03-episodes.md:55`（说话人=保真字段，"跨 13 代无人发现"）③ `experience\by-scene\pipeline-accounts.md:31`（同一事故的账本版） | 同一条纪律在"必读层 / 用户画像 / 技能分册 / 经验分册"四处各写一遍，四处给的**判据不同**（回原文 / 带【】当判据 / 立账本 + 机检） |
| 1.15 | **归档件里的逐字副本**（有意冻结，但仍是同事实多份） | — | ① `experience\stv-experience-full-20260911.md` **1460 行里 863 行（59%）是快照**：`:598`（706 行全文）、`:1314`（38 行必读层）、`:1362`（38 行）、`:1410`（45 行）——**必读层在 141 行内被写了三遍**；② `skills\script-to-video\archive\SKILL-full-2026-09-12.md`、`skills\novel-to-video\archive\SKILL-full-2026-09-12.md`（两技能拆册前全文，含 §1.1/1.4/1.5/1.7 的所有旧文本） | 归档是纪律要求的（`MAINTENANCE §4`），但"每次改必读层就追加一份全文"让**存档里同一段话有 4 个版本**，grep 到旧版本时无法判断哪份有效（`_reference.md:39` 还在教人"去那里搜规则号"） |

---

## 2. 过期 / 自相矛盾清单

### 2.0 🔴 核心：三套规则号正则，互相看不见对方（这是本轮最贵的发现）

| 口径 | 出处 | 正则 | 现场实测 max | 能看见 |
|---|---|---|---|---|
| A. 取号命令 | `experience\MAINTENANCE.md:100`（§3.5 明令"取号前先全目录扫一遍最大号"） | `^## \d+` | **168** | 只认**标题式** |
| B. 动作触发/完整性门禁 | `chain\_exp-for.mjs:54`、`chain\_chk-exp-rules.mjs:80` | `^(\d{1,3})\.\s` / `(?:^\|\n)\s*\*{0,2}(\d{1,4})\.\s` | **137** | 只认**列表式** |
| C. 门控数据门禁 | `chain\_chk-gate-rules.mjs:131`（注释自述"规则号在册子里有两种写法：列表式 `39. **…` 与标题式 `## 101. **…`"） | 两种都认 | **168** | 两种都认（**只有这一处是对的**） |

**后果（实测）**：

- `experience\by-scene\script-adapt.md:8` 写"本册取 **134~137**（2026-10-13 取号时**全库最大号 = 128**，已按 §3.5 全目录扫过）"—— 两个口径都推不出 128（A=168、B=137。即使只按当时存在的册，A 口径也早就是 168：`gates-and-wiring.md:141` 的 `## 168.` 在 2026-09-24 就已落盘）。
- 于是 **8 天内第二次撞号**：`134`（`pipeline-accounts.md:136` ↔ `script-adapt.md:12`）、`135`（`pipeline-accounts.md:161` ↔ `script-adapt.md:31`）、`136`（`pipeline-accounts.md:183` ↔ `script-adapt.md:40`）、`137`（`ffmpeg-assemble.md:97` ↔ `script-adapt.md:48`）、`128`（`h3-video.md:139` ↔ `n2v-form-baseline.md:10`）。
- **`_chk-exp-rules.mjs` 现场跑绿**：本轮实跑（附录 A-4）退出码 **0**，输出只有 `规则号：1~92（57 有意空缺）` + `结论：✅ 通过`，**一条 WARN 都没有**（R1b 是"只查 93 及以上"的撞号检查，因标题式的 128/134/135/136/137 全部不可见而整体失效）。
- **`_exp-for.mjs --scan` 现场报**：`规则号覆盖：106 条 ｜ 缺失 0 条`（附录 A-5），而真实去重号是 **166** ⇒ **少报 60 条**；它的"缺失 0"只对 `1..92` 成立（`_exp-for.mjs:61-64` 把 expect 硬编码成 1..92）。
- `MAINTENANCE.md:150`（§7 机检清单第 1 行）照抄了这个口径："规则号 **1~92** 齐全（57 空缺）" ⇒ **仓库法律里写死的判据，已经覆盖不到 2026-09-12 之后新增的 74 条规则**。

### 2.1 册号 / 行数 / 条数 / 路径 / 命令 逐条核验

| # | 类型 | 原文片段（位置） | 与之矛盾的原文（位置） | 实测 |
|---|---|---|---|---|
| 2.1 | 规则号范围（**过期**） | `stv-experience.md:7`「编号 **1~92，57 有意空缺**」 | `stv-experience.md:5`「回执一句：`经验仓库已通读，硬规则 92 条已过`」 | 实测 **1~168**，缺 **57、151**（151 无任何说明；`MAINTENANCE.md:150` 也只认 1~92） |
| 2.2 | 取号基线（**错**，见 §2.0） | `script-adapt.md:8`「全库最大号 = 128」 | `gates-and-wiring.md:141`（`## 168.`，2026-09-24 已落盘） | `^## \d+`→168；`^\d+\.`→137 |
| 2.3 | 册数（**自相矛盾，同一文件**） | `n2v-experience.md:6`「已按动作拆到 `by-scene/n2v-*.md`（**5 册 / 25 条场景**）」 | 同文件 `:32-37` 的索引表**列了 6 行**（含 `n2v-form-baseline.md`） | 磁盘上 `n2v-*.md` = **6 个**；`## 场景` 共 **27 条**（reading-intake 6 / platform-publish 4 / workbench-panel 3 / handoff-ledger 10 / experience-system 4），另加 form-baseline 的 128 条 |
| 2.4 | 册数（**过期**） | `MAINTENANCE.md:411`「正文 **25 条场景逐字搬**进 `by-scene/n2v-*.md` **5 册**」 | 同文件 `:431`「⑤ **新增 128（新分册 y-scene/n2v-form-baseline.md）**」 | 同日既说 5 册又加第 6 册，§1/§6 未同步 |
| 2.5 | 路径笔误 | `MAINTENANCE.md:431`「新分册 **y-scene**/n2v-form-baseline.md」 | 同文件 `:14` 的规范写法 `by-scene/<场景>.md` | 该路径不存在；正确为 `by-scene/n2v-form-baseline.md` |
| 2.6 | 存档体积（**过期**） | `by-scene\_reference.md:39`「已下沉到 `stv-experience-full-20260911.md`（现 **166KB**）」 | `n2v-experience-system.md:11`「存档 71.7KB → **166.3KB**」 | 实测 **184,317 B = 180.0 KB**；`_chk-exp-rules.mjs` 现场也打印 **180.0KB**（附录 A-4） |
| 2.7 | 必读层行数（**过期**） | `SYSTEM-REVIEW-2026-10-07.md:19` 与 `:76`「`n2v-experience.md` **196/200 行**」 | `n2v-experience.md` 自身头部 `:13`（"曾到 196/200 行上限"）+ `:45-46`（已有 2026-10-07 分层记录） | 现为 **46 行 / 4.9 KB**（gen30 分层后）；`:19` 的"该压"结论已失效 |
| 2.8 | 必读层构成（**口径错**） | `SYSTEM-REVIEW-2026-10-07.md:74`「每会话必读层 **48.1 KB**（`n2v-experience` 28.6 ＋ `stv-experience` 6.0 ＋ `user-profile` 8.8 ＋ **`_reference` 4.7**）」 | `_reference.md:1`「**参考分册** · 模型 / 环境 / 本机工具」；`MAINTENANCE.md:14`（旁支/动作层定义） | `_reference` 是 `by-scene/` 里的**按动作册**（`rules.json` coverage 里标 `noTrigger`），**不在启动路径**；且 n2v 已从 28.6KB 降到 4.9KB ⇒ 这份"必读层账"两项都过时 |
| 2.9 | `.bak` 冗余度（**三处口径互斥**） | `SYSTEM-REVIEW-2026-10-07.md:67` 标题「**57% 是垃圾**」＋ `:72`「693 KB（57%）/ 21 个 ← 纯占空间」 | 同文件 `:18`（§0 表格已标"本行已于同日被实测推翻"）＋ `:82` §2.0 更正＋ `:95`「真冗余 **3 个 / 190.8 KB**」 | 源仓实测 **8 个 / 272.9 KB（31.2%）**；`DEDUPE.md:117` 的分档显示这 8 个**全部属 B 档**（含活文件没有的内容，`DEDUPE.md:120` 举 `ffmpeg-assemble.md.bak-t28-move147` 为例：有 477 字符活文件里没有） |
| 2.10 | 技能侧落实（**假陈述**） | `stv-experience.md:29-30`「技能侧已落进 `script-to-video/SKILL.md` **顶部协议** ＋ **§8.2「0」** ＋ **§8.3「0」** ＋ **§8.4 模板**」 | 仓内 + 部署全域 grep「用户原始要求」= **3 命中，全部在 experience/**；`skills\` 侧 **0 命中** | 仓内 `skills`（47 文件）与部署 `C:\Users\Administrator\.agents\skills`（47 文件）**逐字节相同、0 漂移** ⇒ 不是"部署没同步"，是**技能侧从来没写**。`script-to-video/SKILL.md` 最接近的只有 `:28` 的"没读技能与经验仓库就开工 = 返工"，与"逐字带原始要求"无关 |
| 2.11 | 让子弹飞册号（**残留歧义**） | `n2v SKILL.md:115`「窗口见 **05 册**」 | `stv SKILL.md:108`（gen32 订正为"n2v 的 `stages/05-publish-feedback.md`"）；`docs\REMEDIATION-2026-10.md:180`（P2-3 专修此条） | n2v 的 05 = `05-publish-feedback.md` ✅；stv 的 05 = `05-video.md` ❌ —— 订正只做在 stv 一侧，n2v 侧"05 册"仍是裸册号 |
| 2.12 | 跨技能册号（**已订正，留痕**） | `AGENT-CONVENTIONS.md:59-60`（自述原句把 n2v 册号复制进 stv，对 stv 是错的） | `stv SKILL.md:145`（gen32 订正记录） | 结论：现已正确；但**同类风险仍在**（见 2.11 与 2.13） |
| 2.13 | 资产先行限定（**口径不一致**） | `n2v SKILL.md:112`「…文字与图互为印证（**先改资产卡，才允许改正文**）」 | `stv SKILL.md:105`「…文字与图互为印证。」（**无该限定**） | 同一原则两技能强弱不同；照 stv 版执行可"先改正文"，与 n2v 版冲突 |
| 2.14 | 保真红线枚举（**口径不一致**） | `n2v SKILL.md:113` / `stv SKILL.md:106`（六样） | `n2v SKILL.md:101`（"保真**三**红线"）；`stv stages\01-input-collect.md:78`（**四**样）；`pipeline-accounts.md:31`（五样：加"说话人"） | 见 §1.4 |
| 2.15 | 行数预算（**踩线，非错**） | `MAINTENANCE.md:14`「每册 **≤ 300 行**」 | `_exp-for.mjs --scan` 输出「分册行数（预算 ≤300/册）：✅ 全部在预算内」 | 三册 **299 行**：`h3-video.md` / `ffmpeg-assemble.md` / `pipeline-accounts.md` ⇒ 下一次追加任意一行即破线（`SYSTEM-REVIEW:19` 记的"300/300"与 299 是同一件事的两种数法） |
| 2.16 | 双份镜像（**审计期间真实漂移**） | `n2v-experience.md:26-27`（元规则 7"同一套东西存在两份必然漂移，实测四对…经验镜像"） | 本轮实测 | **T0（审计开始）**：仓 vs 部署 `D:\dsh\output\experience` 有 **1 处内容漂移**（`by-scene\n2v-reading-intake.md`：仓 25 行 / 部署 42 行）＋ **20 个仅在部署侧的文件**（19 个 `.bak` ＋ `script-adapt.md`）。**T1（审计结束）**：内容漂移 **0**，仅剩 12 个部署侧 `.bak`；仓内多出 `script-adapt.md`（git 状态 `??`，**未提交**）与 `n2v-reading-intake.md`（`M`，**未提交**）⇒ 元规则 7 的教训**在审计当天仍在生效** |
| 2.17 | 门控数据双份（**真漂移**） | `plugins\cost-gate\rules.json`（仓） | `C:\Users\Administrator\.dsh\profiles\node_modules\@dsh-local\cost-gate\rules.json`（部署） | 仓 50,735 B / `branches.maps` 23 / `coverage` 48；部署 54,371 B / maps **24** / coverage **49**（多一条 `exp:script-adapt`，`docs\_audit-tmp\rules-diff.txt:9`）⇒ **仓侧少一条 branch 映射**，而 `_chk-gate-rules.mjs` 是拿部署侧核对的，两边都"绿" |
| 2.18 | 命令/工具真实性（**结论：基本为真**） | by-scene 里出现的 37 个门禁/脚本名（`_chk-*` / `_qa-*` / `_stv-*` / `_make-lastframes.py` …） | — | 逐个 Test-Path 复查（附录 A-8）：**37/37 存在**（在 `chain\` 或 `D:\dsh\n2v-projects\<书名>\`）。本机路径类同样为真：`D:\dsh\ComfyUI\models`、`C:\dsh\ComfyUI-models`、`comfy-restart-accel.ps1`、`stv-server.mjs`、`start-workbench-escaped.ps1`、`ffmpeg-9.0.1-…\ffmpeg.exe`、`confirm-state.json`、`research-feisheng-reference.md` **全部在位**。**唯一为假的路径是 `MAINTENANCE.md:431` 的 `y-scene/`**（§2.5） |

---

## 3. 「写了没人读」清单

### 3.1 启动必读路径（判据取自两个 SKILL.md 的会话启动协议）

| 步骤 | 出处 | 读什么 |
|---|---|---|
| n2v ①  | `skills\novel-to-video\SKILL.md:18` | 本 SKILL.md |
| n2v ② / ②-b | 同上 `:19-22` | 姊妹技能 `script-to-video`；**共享件 `_common/AGENT-CONVENTIONS.md` §1** |
| n2v ③ | 同上 `:23` | 项目交接单 `00-HANDOFF.md` |
| n2v ④ | 同上 `:24-26` | **`experience/n2v-experience.md` ＋ `experience/stv-experience.md` ＋ `experience/user-profile.md`** |
| stv ① | `skills\script-to-video\SKILL.md:15` | 本 SKILL.md |
| stv ② | 同上 `:16` | 交接单 |
| stv ③ | 同上 `:17-21` | **`experience/stv-experience.md`**（要求通读 + 回执） |
| stv ③-b | 同上 `:22-23` | 共享件 | 
| 共享件自身 | `_common\AGENT-CONVENTIONS.md:21-22` | "两个技能的会话启动协议都把它列为**必读**，`_chk-skills-read.mjs` 会校验" |

⇒ **在启动路径上的经验文件只有 3 个**：`stv-experience.md`、`n2v-experience.md`、`user-profile.md`。
（附带缺口：**stv 的协议 ③ 没有列 `user-profile.md`，也没列 `n2v-experience.md`** —— 一个纯 stv 会话按协议走，全程不会读到用户画像。）

### 3.2 不在任何启动必读路径上的经验文件（20 个）

| 文件 | 行数 | 唯一的到达方式 | 备注 |
|---|---|---|---|
| `by-scene\{anima-image, h3-video, ffmpeg-assemble, handwritten-data, encoding-paths, gpu-coordination, gates-and-wiring, pipeline-accounts, _reference, script-adapt}.md` | 47~299 | `_exp-for.mjs <场景>` / `rules.json` branch（**动作触发**，不属启动路径） | 见 3.3 |
| `by-scene\n2v-{reading-intake, platform-publish, workbench-panel, handoff-ledger, experience-system, form-baseline}.md` | 34~89 | 同上 | 同上 |
| `MAINTENANCE.md` | 489 | `rules.json` 的 `branch:maintenance`（"要动经验仓库本身"时） | **仓库法律不在启动路径**；`§1 行数预算 / §3 升级降级 / §3.5 取号 / §6 开册四件 / §7 机检清单` 全靠"自觉在改仓库前读" |
| `stv-experience-full-20260911.md` | 1460 | 只供 grep（`_reference.md:39`） | 863 行是快照 |
| `n2v-experience-full-20261007.md` | 196 | 只供 grep（`n2v-experience.md:7`） | 0 快照 |
| `SYSTEM-REVIEW-2026-10-07.md` | 335 | `rules.json` coverage 标 `noTrigger`，`why` 写明"没人会在做某件事之前需要一份体系审计" | **自述不进必读层**（`:6`）；其 §4.5/§4.6/§4.7 已被抬进 `AGENT-CONVENTIONS.md:118-133`，但 §1/§2/§5/§8 仍未进任何路径 |
| `*.bak` ×8 | 7~320 | 无人读 | §5.1 |

### 3.3 条目级计数：**185 条规则/场景只存在于按动作分册**

| 侧 | 总数 | 启动路径上有回响的 | **只在分册里的** |
|---|---|---|---|
| stv（编号规则） | 166 | **7**：`stv-experience.md:15`（第 91 条）、`:46`（第 1/2/3 条）、`:47`（第 80 条）、`:48`（第 33 条）、`:49`（第 77 条） | **159** |
| n2v（场景条目） | 28 | **2**：`n2v-experience.md:40`（原文是唯一权威）、`:41-42`（花钱/GPU 输入先自己看图） | **26** |
| 合计 | 194 | 9 | **185** |

**其中"连必读层索引表都没进"的孤儿册（最严重）**：

| 孤儿 | 证据 |
|---|---|
| `by-scene\script-adapt.md`（4 条，134~137） | `stv-experience.md:35-43` 的场景索引 9 行**没有它**；`n2v-experience.md:32-37` 6 行**没有它**；`MAINTENANCE.md:139` 要求"新册必须同步更新必读层的场景索引表（不更新 = 新分册等于不存在）"⇒ 这条纪律在自己身上失效了。它只能被 `node _exp-for.mjs script-adapt` 或 `rules.json` 的 branch 命中，而**知道要跑这个命令的前提是已经知道有这一册** |
| `by-scene\_reference.md`（0 条规则，模型/环境/工具表） | 不在两个索引表里？**在**（`stv-experience.md:43`）—— 但 `rules.json` coverage 记它为 `noTrigger`"属于『要用时查』而不是『做前必读』"，与 `stv-experience.md:43` 把它列进"做什么→读哪册"的写法**不完全一致** |

**衍生结论**：`MAINTENANCE.md:139`（新册必须进索引表）+ `:73-75`（新增/改名手册必须进 `rules.json` coverage）两条**都成了纸面纪律**：`script-adapt.md` 进了覆盖率声明（部署侧 `coverage:49`）却**没进索引表**，说明两条纪律中"被人记得做的那条"碰巧是机器核对的（coverage 少声明报红）、"没人核对的"（索引表）就漏了 —— 这正好印证 `AGENT-CONVENTIONS.md:114` 的判据①"到点自己出现"。

---

## 4. 体量分布（by-scene 每册）

> 「规则条数」按**两种书写形态**分别给（这是本仓的核心口径问题，见 §2.0）；「可机检」= 该规则块里出现 `_chk/_qa/_exp/_skill/*.mjs|*.py|*.cmd|*.ps1` 或"门禁/判据"字样（**能写成脚本判据的代理指标**），复现命令见附录 A-6。

| 册 | 行数 | 列表式条数 | 标题式条数 | 规则块数 | 含机检线索块 | **可机检比例** | 字节 | 场景条数 |
|---|---|---|---|---|---|---|---|---|
| `pipeline-accounts.md` | **299** | 13 | 11 | 24 | 20 | **83%** | **50,791** | — |
| `h3-video.md` | **299** | 33 | 7 | 44 | 22 | 50% | 44,748 | — |
| `ffmpeg-assemble.md` | **299** | 11 | 10 | 23 | 18 | 78% | 39,819 | — |
| `anima-image.md` | 245 | 29 | 10 | 39 | 19 | 49% | 38,524 | — |
| `handwritten-data.md` | 191 | 13 | 10 | 30 | 16 | 53% | 27,378 | — |
| `gates-and-wiring.md` | 159 | 0 | 9 | 9 | 9 | **100%** | 18,328 | — |
| `encoding-paths.md` | 142 | 0 | 5 | 5 | 5 | **100%** | 15,154 | — |
| `gpu-coordination.md` | 136 | 2 | 3 | 8 | 7 | 88% | 15,219 | — |
| `n2v-reading-intake.md` | 89 | 0 | 0 | —（场景册） | — | 12 行含机检线索（行口径） | 9,993 | **6** |
| `n2v-handoff-ledger.md` | 70 | 0 | 0 | —（场景册） | — | 12 行（行口径） | 11,809 | **10** |
| `script-adapt.md` | 58 | 4 | 0 | 4 | 4 | **100%** | 6,627 | — |
| `_reference.md` | 47 | 0 | 0 | 0 | — | 13 行（查表册，无规则块） | 4,829 | — |
| `n2v-workbench-panel.md` | 41 | 0 | 0 | —（场景册） | — | 5 行（行口径） | 5,828 | 3 |
| `n2v-form-baseline.md` | 39 | 1 | 0 | 1 | 0 | **0%**（自述"能机检，待第二次复发才建门禁"） | 4,136 | — |
| `n2v-platform-publish.md` | 37 | 0 | 0 | —（场景册） | — | 3 行（行口径） | 3,779 | 4 |
| `n2v-experience-system.md` | 34 | 0 | 0 | —（场景册） | — | 11 行（行口径） | 5,060 | 4 |
| **合计** | **2,185** | **106** | **65** | 186 | 120 | **均值 65%**（仅 stv 侧有规则块） | 294.9 KB | **27+1** |

### 4.1 哪几册最臃肿

| 排名 | 册 | 判据 | 说明 |
|---|---|---|---|
| 1 | `pipeline-accounts.md` | 50,791 B / 299 行 / 24 条 → **2.1 KB/条、170 B/行** | 字节最大且每条最长；`pipeline-accounts.md:31` 的单条规则超 1,800 字（属"事故全记录"而非"可执行规则"） |
| 2 | `h3-video.md` | 44,748 B / 299 行 / **44 条** | 条数最多；且**同一册里两种编号形态并存**（列表 1~44 + 标题 121/122/128/129/155/159/161~163），是 §2.0 问题的发源地之一 |
| 3 | `ffmpeg-assemble.md` | 39,819 B / 299 行 | 与 `h3-video` 在"无 BGM / seed / length"上互相搬家（`h3-video.md:181` 与 `ffmpeg-assemble.md:76` 是同一条规则 130 的两半） |
| 4 | `anima-image.md` | 38,524 B / 245 行 / 39 条 | 拆出 `gates-and-wiring.md` 后**仍有 245 行、离 300 只剩 55 行** |

### 4.2 哪几册其实可以合并

| 候选 | 现状 | 为什么可合并 |
|---|---|---|
| `gates-and-wiring.md`(159 行/9 条) ＋ `pipeline-accounts.md`(299 行/24 条) | 两册都是"门禁/接线/账本" | `gates-and-wiring.md:6` 自述是从 `anima-image.md` 拆出的第 98/99/100/110/111/112 条；`pipeline-accounts.md:38/88/104/136` 讲的是同一主题（门控三件套/判据方向/行为特征/闸门快照）⇒ 合起来 = 一个"门禁工程"册（约 33 条），且 `h3-video.md:7-9` 的"号段归属"表会更短 |
| `encoding-paths.md`(142 行/5 条) ← 回并 `handwritten-data.md`(191 行/13 条) | 两册同源 | `encoding-paths.md:6` 自述"从 `handwritten-data.md` 逐字拆出的 101/104/114/115/132 条"；合起来 333 行 —— **超 300 预算**，所以真正的合并是"重排为『Windows 脚本/编码/路径』一册 + 把 101/114/115 的 PowerShell 细节压成 1 条" |
| `gpu-coordination.md`(136 行/8 条) | 独立册 | 只有 8 条、其中 2 条（121/122）是同一事故的两半，且 `h3-video.md:7-9` 花了 3 行解释它为什么拿走 121/122 ⇒ 若并入 h3-video 会破 300 行，**不建议合**；建议改成"h3-video 的必读段 + 独立门禁" |
| `n2v-experience-system.md`(34 行/4 条) → 并入 `MAINTENANCE.md` | 同主题（仓库怎么长/怎么压/怎么保证被读到） | 但**强烈不建议**：`MAINTENANCE.md` 不在启动路径（§3.2），并过去等于把"元规则"藏进没人读的文件；现在它至少能被 `_exp-for.mjs n2v-experience-system` 取到 |
| 6 个 `n2v-*.md`（合计 35.7 KB / 27 场景） | 都不臃肿 | **不需要合并**；`n2v-platform-publish.md`(3.8KB/4 条) 最小，但主题独立（平台/授权/成本锚点） |

**结论**：`by-scene` 的问题**不是"册太大"**（`MAINTENANCE.md:14` 的 300 行预算只被 3 册踩线），而是**"册太碎 + 每册都要付固定成本"**：16 册每册都要 ① 头部四件（`MAINTENANCE.md:131-138`）② 必读层索引一行 ③ `rules.json` coverage 一条声明 ④ `_exp-for` 一次取用 —— 从 9 册拆到 16 册，这四笔成本翻近一倍，而拆出的新册（`encoding-paths` 142 行 / `gpu-coordination` 136 行 / `gates-and-wiring` 159 行 / `script-adapt` 58 行）**离 300 行预算都很远**。

---

## 5. 可删 / 可合并 / 必须保留（**只给建议，未动手**）

### 5.1 可删（4 项）

| # | 对象 | 体积 | 理由 | 风险与前置条件 |
|---|---|---|---|---|
| D1 | `experience/**/*.bak`（8 份） | **272.9 KB（31.2%）** | 不属于任何启动路径、`rules.json` 未引用、`_exp-for --scan` 不列它们（只扫 `*.md`）。它们的历史价值已被两份 `*-full-*.md` 部分吸收 | 🔴 **不能直接删**：`DEDUPE.md:117` 已逐份判定这 8 份**全部落在 B 档**（"活文件只覆盖 56.8%~99.6%，删了就真丢内容"），`DEDUPE.md:120` 举证 `ffmpeg-assemble.md.bak-t28-move147` 有 **477 字符**是活文件里没有的。**前置**：① `git` 基线 `685f7f2` 含全部备份（`DEDUPE.md:6`，可 `git show` 取回）② 逐份确认 B 档独有内容已进 `*-full-*.md` 或 `DEDUPE.md`（`SYSTEM-REVIEW:93-95` 的判据：头部 200 字符去归档里找，21 份全 False ⇒ **这批大部分没进归档**）⇒ 建议**先 `_exp-snapshot.mjs` 追加进存档，再删** |
| D2 | `SYSTEM-REVIEW-2026-10-07.md`（335 行 / 23.9 KB） | 23.9 KB | 它是"体检报告"，`rules.json` coverage 明确标 `noTrigger` 并给出理由；其**仍有效**的 §4.5/§4.6/§4.7 已抬进 `AGENT-CONVENTIONS.md:118-133` | 🟠 不要整份删：§1（门控精度 40% 实测）、§2.0（"体积大≠垃圾"的自我更正过程）、§8.1/8.2（"反测只测快乐路径""拿转述当事实"）是方法论资产。**建议**：① 文首加一行"§4.5~4.7 已移至 `AGENT-CONVENTIONS §4`"② 整份移进 `docs/`（那里已有 `REMEDIATION-2026-10.md`、`AUDIT-COST-2026-10.md` 同类文档）⇒ 它就不是"经验仓库里的死文件"，而是"存档报告" |
| D3 | `stv-experience-full-20260911.md` 里**重复的 3 份必读层快照**（`:1314-1361`、`:1362-1409`、`:1410-1460`，共 **147 行**） | ≈17 KB | 同一份 46~56 行的必读层在 141 行内写了三遍，grep 时会返回 4 个版本（`:598` 的 706 行版也含一份） | 🔴 `_chk-exp-rules.mjs` 的 R3 会检查"【快照】706 行"标记在位（`chain\_chk-exp-rules.mjs:167`）⇒ 删之前必须同步改门禁，否则报红。**建议**：改成"每日期只保留最新一份快照"的规则写进 `MAINTENANCE §4`，下次压缩时生效（不追溯删） |
| D4 | `plugins\cost-gate\rules.json` 的 4 个 `.bak`（`-20260923-split` / `-20261007-review` / `-before-tpl` / `-userreq`，**不含在本次审计对象内，仅提示**） | 约 140 KB（仓+包内各 4 份） | `plugins\cost-gate\README.md` 与 `packages\n2v-kit\README.md:56` 明说"保留在包内"，但它们也是 §2.17 双份漂移的 | 🟠 本次**不建议动**（不在审计范围，且是门控规则的唯一边界证据） |

**不建议删的**：`MAINTENANCE.md`（54 KB，是仓库法律，删了 §2.0 的三套口径问题就没有修复入口）、`user-profile.md`（含用户原话，是"用户原始要求"的原始素材）。

### 5.2 可合并（3 项）

| # | 合并 | 收益 | 风险 / 必须同步的动作 |
|---|---|---|---|
| M1 | `gates-and-wiring.md` → `pipeline-accounts.md`（"门禁工程"单册，约 33 条 / 458 行 **需再压**） | 少一册 = 少一行索引、少一条 coverage、少一处号段归属说明；消除"98~100 在 A 册、109/131/133 在 B 册"的检索分叉 | ① `rules.json` coverage **必须**同步删声明（少声明/多声明都报红，`MAINTENANCE.md:141`）② `anima-image.md:8`、`h3-video.md:11`、`handwritten-data.md:12` 三处"规则来源/拆分"说明要改 ③ `_chk-exp-rules.mjs` 的 R1b 只看 ≥93 撞号，合册后 98~100 与 109 的区间会重叠 ⇒ **先修 §2.0 的正则**否则合完立刻报假绿 |
| M2 | `encoding-paths.md` 与 `handwritten-data.md` 合并为"Windows 脚本 / 编码 / 路径"单册（并**压掉重复的 PS 5.1 说明**） | 两册同源（`encoding-paths.md:6`），101/104/132 与 36~65 讲同一件事；可把 `104`（"本 harness 的 pwsh 就是 PS 5.1"）从 3 处引用收敛为 1 处定义 | ① `rules.json` 有 `exp:encoding-paths` 的 branch（`pathMatch: \.(cmd\|ps1)$`）⇒ 改指向 ② `gates-and-wiring.md`/`handwritten-data.md` 里 5 处"见第 101/104/114/115 条"交叉引用要全库重指 ③ 合并后 **333 行 > 300 预算** ⇒ 必须先压缩，否则违反 `MAINTENANCE.md:14` |
| M3 | 「先查现成方案」（**10 处**，§1.7）收敛为 **1 处正文 + 各处一行指针** | 它已被记为"同一个病的第三次"（`gpu-coordination.md:121`），复述没有换来执行；收敛后改口径只需改 1 处 | ① 收敛目标应是 `AGENT-CONVENTIONS.md`（启动必读，分册读不到也能覆盖）② `stv stages\04-frames.md:26` 与 `n2v stages\02-assets.md:76` 的**两条确切路径**（ComfyUI 模板目录 / `D:\dsh\bili-audio\*.txt`）必须保留（它们是"可照抄"的部分，路径已实测在位）③ 不能只删不指：删掉 `stv stages\11-faq.md:14` 那行会丢掉"卡住优先查网上"的入口 |

### 5.3 必须保留（6 项）

| # | 对象 | 理由 | 
|---|---|---|
| K1 | `stv-experience.md`（56 行）+ `n2v-experience.md`（46 行） | 唯一在启动协议里被点名的经验文件；回执门禁按**行数**校验（`_chk-exp-rules.mjs:50`），长度本身就是判据（`MAINTENANCE.md:13` ≤60 行）|
| K2 | `AGENT-CONVENTIONS.md` | ① 两技能 47.3% 逐字重复的解决方案本身（`:11-15`）② §3 省 token 硬锚点是**唯一**两份 SKILL 都引用的横切事实源 ③ §4 通用纪律是 `SYSTEM-REVIEW` 那批"永远不会被读到"的经验的唯一活路径 |
| K3 | `MAINTENANCE.md` §3（升级/降级 3 形态）+ §3.5（取号纪律）+ §5（每代收尾四步） | 这是"同一个坑第二次必须变成门禁"的唯一执行机制；`SYSTEM-REVIEW:78-79` 已指出**没有任何机制往里减**，所以这套"怎么加"的规则不能丢。⚠️ **但 §3.5 的取号命令必须按 §2.0 改**（否则第三次撞号已在路上） |
| K4 | `h3-video.md` 的规则 1/2/3（尾帧 / 无背景音乐 / 固定 seed） | 有真实返工代价（`user-profile.md:23-25` 是用户偏好原件），已由 `stv-experience.md:46` 抬进必读层摘要 —— **保留摘要 + 保留分册正文**，但**删掉 `user-profile.md` 里的规则副本**（改为指针，避免"偏好身份"与"规则身份"两处漂移） |
| K5 | 「花钱/GPU 输入接手方先自己看图」（`stv-experience.md:49-52`） | 它是 `rules.json` 的 `notGateable` 清单里**为它单列一条**的规则（"判据是把图打开看，机器代替不了"）⇒ 一旦删掉，后人会误以为已全覆盖 |
| K6 | 「零、用户原始要求（逐字 · 硬约束）」 | 有两次实证（pipa 的 DJ 版 / 合唱版，`stv-experience.md:27-28`）。**它不该被合并、压缩或搬走；它该被"补到技能侧"** —— 见 §5.4 |

### 5.4 必须修（不是删，是本轮审计的落点）

| # | 动作 | 为什么必须 |
|---|---|---|
| F1 | **统一规则号正则**：把 §2.0 的口径 C（两种写法都认，`_chk-gate-rules.mjs:131`）作为全库唯一判据，改 `chain\_exp-for.mjs:54`、`chain\_chk-exp-rules.mjs:80/89`、并同步 `MAINTENANCE.md:100/110/150` 的命令与文字 | 不修则：5 处真撞号永久假绿；`--scan` 永久少报 60 条；第三次撞号必然发生 |
| F2 | **让号 + 全库重指** 5 处撞号（128/134/135/136/137），按 `MAINTENANCE §3.5`"谁后写谁让号"⇒ `script-adapt.md` 的 134~137 应让号到 169~172（当前全局最大 168） | 规则号是主键（`MAINTENANCE.md:104`），撞号 = `_exp-for.mjs <场景>` 与门控"取到别人的规则" |
| F3 | **把「零、用户原始要求」写进技能侧**（至少 `script-to-video/SKILL.md` 顶部协议 + `stages/08-handoff.md` 的交接单模板 + `n2v stages\06-workbench-handoff.md`），或**改掉 `stv-experience.md:29-30` 的假陈述** | 现在是最严重的一类"写了没人读"：规则声称已在技能侧，实际 skill 47 文件 0 命中 ⇒ 接手方按启动协议走完全读不到它 |
| F4 | **修正 6 处过时数字**：`stv-experience.md:5,7`（1~92/回执 92 条）、`_reference.md:39`（166KB）、`n2v-experience.md:6`（5 册/25 条）、`MAINTENANCE.md:110,150`（1~92）、`MAINTENANCE.md:411`（5 册）、`MAINTENANCE.md:431`（`y-scene/` 笔误） | 这些都是"可 grep 到、可被下一个人当真"的数；`_chk-exp-rules.mjs` 的 110 项参数清单**没能覆盖它们**（它们不是"参数数值"而是叙述数字）⇒ 建议把它们加进 `MUST` 清单 |
| F5 | **`script-adapt.md` 补进 `stv-experience.md` 场景索引表**（并决定它算 stv 侧还是共享侧） | `MAINTENANCE.md:139` 明写"不更新索引表 = 新分册等于不存在"；它现在是唯一的孤儿册 |
| F6 | **在 `MAINTENANCE §4` 加一条"快照去重"规则**：同一份必读层的快照只保留最新 1 份 | 否则每次压缩都在 180KB 存档里再写一份必读层（现在 141 行内已三份） |

---

## 附录 A · 复现命令（全部只读）

```powershell
# A-1 经验仓库体量总账（文件数/体积/活文件/.bak/分册）
$e='D:\dsh\n2v-kit\experience'
$all=Get-ChildItem $e -Recurse -File
$live=$all|Where-Object{$_.Name -notlike '*.bak*'}; $bak=$all|Where-Object{$_.Name -like '*.bak*'}
"files=$($all.Count) KB=$([math]::Round((($all|Measure-Object Length -Sum).Sum)/1024,1))"
"live=$($live.Count)/$([math]::Round((($live|Measure-Object Length -Sum).Sum)/1024,1))KB  bak=$($bak.Count)/$([math]::Round((($bak|Measure-Object Length -Sum).Sum)/1024,1))KB"

# A-2 启动必读集合体积（6 件）
'D:\dsh\n2v-kit\skills\novel-to-video\SKILL.md','D:\dsh\n2v-kit\skills\script-to-video\SKILL.md',
'D:\dsh\n2v-kit\skills\_common\AGENT-CONVENTIONS.md','D:\dsh\n2v-kit\experience\n2v-experience.md',
'D:\dsh\n2v-kit\experience\stv-experience.md','D:\dsh\n2v-kit\experience\user-profile.md' |
  ForEach-Object { $t=[System.IO.File]::ReadAllText($_); $n=($t -split "`n").Count - [int]$t.EndsWith("`n"); "{0}`t{1}B`t{2}行" -f (Split-Path $_ -Leaf),(Get-Item $_).Length,$n }

# A-3 规则号去重 / 缺失 / 撞号（两种写法都认）
$d='D:\dsh\n2v-kit\experience\by-scene'
Select-String -Path "$d\*.md" -Pattern '^\s*(?:#{1,4}\s*)?(\d{1,3})[\.、]\s' |
  ForEach-Object { [int]$_.Matches[0].Groups[1].Value } | Sort-Object -Unique   # → 166 个号，1~168，缺 57/151

# A-4 完整性门禁现场跑（注意：它读的是部署镜像 D:/dsh/output/experience）
node 'D:\dsh\n2v-projects\高武万族我在模拟中飞升未来\_chk-exp-rules.mjs'   # 退出码 0，无 WARN，打印"规则号：1~92"

# A-5 分册自检现场跑
node 'D:\dsh\n2v-projects\高武万族我在模拟中飞升未来\_exp-for.mjs' --scan   # → "规则号覆盖：106 条 ｜ 缺失 0 条"

# A-6 三套正则的最大号（§2.0 的核心证据）
Select-String -Path "$d\*.md" -Pattern '^## (\d+)\.'      | %{ [int]$_.Matches[0].Groups[1].Value } | Measure-Object -Maximum   # 168（MAINTENANCE §3.5 命令）
Select-String -Path "$d\*.md" -Pattern '^(\d{1,3})\.\s'   | %{ [int]$_.Matches[0].Groups[1].Value } | Measure-Object -Maximum   # 137（_exp-for / _chk-exp-rules 口径）

# A-7 每册：行数 / 列表式 / 标题式 / 场景数
Get-ChildItem $d -File | ?{$_.Name -notlike '*.bak*'} | Sort-Object Name | %{
  $a=[System.IO.File]::ReadAllLines($_.FullName)
  "{0}`t行={1}`t列表={2}`t标题={3}`t场景={4}" -f $_.Name,$a.Count,
    ($a|?{$_ -match '^\d{1,3}\.\s'}).Count, ($a|?{$_ -match '^#{1,4}\s*\d{1,3}\.\s'}).Count, ($a|?{$_ -match '^##\s*场景'}).Count }

# A-8 引用路径/工具真实性
@('_chk-exp-rules.mjs','_vid-batch.mjs','_make-lastframes.py','_chk-script.mjs') | %{
  "$_ : " + [bool](Get-ChildItem 'D:\dsh\n2v-kit\chain','D:\dsh\n2v-projects' -Recurse -File -Filter $_ -Depth 2 -EA SilentlyContinue) }

# A-9 仓 vs 部署镜像漂移
$a='D:\dsh\n2v-kit\experience'; $b='D:\dsh\output\experience'
Get-ChildItem $a -Recurse -File | %{ $r=$_.FullName.Substring($a.Length+1); $p=Join-Path $b $r
  if(-not(Test-Path $p)){"MISSING_TO:$r"} elseif((Get-FileHash $_.FullName).Hash -ne (Get-FileHash $p).Hash){"DIFF:$r"} }

# A-10 git 跟踪与未提交（可删建议的前置条件）
git -C D:\dsh\n2v-kit ls-files experience | Select-String 'bak'   # 8 份 .bak 均已被跟踪 ⇒ 删除可由 git 基线 685f7f2 取回
git -C D:\dsh\n2v-kit status --porcelain -uall -- experience     # M n2v-reading-intake.md ／ ?? script-adapt.md（均未提交）
```

## 附录 B · 本次取证的中间产物（`docs\_audit_tmp\`，只读日志，未触碰技能/经验文件）

| 文件 | 内容 |
|---|---|
| `volume.tsv` | 30 个经验文件的 字节/行数/规则行/机检线索行 |
| `perbook3.tsv` | 16 册的 行数/规则块数/含机检线索块数/百分比（§4 表来源） |
| `rules-all.tsv` | 187 条编号条目的 `文件:行:号` 全表（撞号判定依据） |
| `stvfull-headings.tsv` | `stv-experience-full-20260911.md` 的 88 个标题行号（4 个【快照】段的定位依据） |
| `gate-exp-live.txt` / `gate-scan-live.txt` | 本轮现场跑 `_chk-exp-rules.mjs` / `_exp-for.mjs --scan` 的原始输出 |

> 说明：`docs\_audit-tmp\`（连字符）是**本次审计之前**已存在的目录（内含上一轮的 `linecounts.txt` / `rules-diff.txt` / `o__chk_*.txt` 等），本报告在 §2.17 引用了其中的 `rules-diff.txt`，未改动它。

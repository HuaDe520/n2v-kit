# n2v-kit 技能体系 · 整改工单（2026-10）

> 来源：本次会话（父 agent 亲测 ＋ script-to-video 只读审计）合并。
> 审计全文与机器证据：`D:\dsh\_tmp-audit-n2v\AUDIT-script-to-video.md`（同目录 `cov.json` / `AG-compare.tsv` / `orphan-check.tsv` / `gate-search.txt` / `path-exists.txt`）。
> 🔴 **本工单已于 2026-10 gen32 执行完毕**，执行状态见下方 §0。执行时遵守了本仓纪律（README §「版本控制纪律」）：**先 commit 基线，一个改动一个 commit，message 写清"为什么改"。**

## 0. 执行状态（2026-10 gen32）—— 含**四处对我的判断的更正**

**提交**（`git log`，共 6 个）：

| commit | 覆盖 |
|---|---|
| `49fe156` | 本工单入库（基线） |
| `056551f` | **P0-1** stv 补「输入包接收」（＋册头门禁行） |
| `e74f2e9` | **P0-2 ＋ P1-2** `_skill-for.mjs` 去写死路径 ＋ 去重复输出 ＋ 入 `chain/` |
| `1f51431` | **P0-4** 清部署侧 5 个 `.bak`（422,030 B）＋ `sync.mjs` 加 `--prune` |
| `54fbf3a` | **P1-1 ＋ P1-3 ＋ P2-2 ＋ P2-3** 抽共享件 ＋ 订正 ＋ 门禁 |
| `ea05463` | **P2-1 ＋ P2-4** 本机路径表 ＋ 表册一致门禁 |

**验收（实测）**：`_chk-skill-split` ✅（原文 607/642 非空行**全部存活**、锚点 37/41 全在、册头全齐、**表册一致**）｜
`_chk-gate-rules`（**须用项目根那份跑**）✅ 46/46｜`sync.mjs --check` ✅ 三处部署一致｜
`node <项目>/_skill-for.mjs --scan` ✅ 19 册（**此前项目里根本没有这个文件**）。

### 🔴 更正一：**P0-3 早就做完了**（我的结论是错的）

我在工单里写「门控没瘦身，反而 11 → 12 条」——**错**。
实测 `plugins/cost-gate/rules.json`：`pitfalls` **只剩 3 条活跃**
（`recurse-dump` / `stop-process-selfmatch` / `vid-frames-and-common-contract`），
另外 9 条**已经在 `pitfallsParked` 里**（正是体检报告要求的"下沉"）。
**我的错法**：用 `[regex]::Matches('"id"...')` **数出现次数**（数出 12）就当成了"活跃条数"，
没有读 JSON 结构 —— **这正是本仓 SYSTEM-REVIEW §8.2 点名的那个病**（"看着像"就往下传）。
⇒ **P0-3 无需任何动作。**

### 更正二：**「附录 C」死引用只存在 stv 那份**

实测 `skills/novel-to-video/archive/SKILL-full-2026-09-12.md:750` 与
`stages/08-tools-and-appendices.md:123` **确实有**「附录 C：技能维护日志」⇒ **n2v 那行是真的**。
只有 stv 全域没有附录 C ⇒ 已把 stv 那句改为"以本仓 git 历史为准"。

### 更正三：**P1-3 的订正不会触发 `_chk-skill-split`**（工单预判错了）

实测被订正的串（`19 册操作手册` / `见 08 册工具表` / `tools/ templates/` / `拆 6 册` / `附录 C`）
**在 archive 里一个都不存在**（都是拆册之后才引入的）⇒ 不需要加例外。
真正需要改门禁的是**"搬移"**（A/B/C 三块）⇒ 把共享件加入 pool。

### 更正四：**`_chk-gate-rules.mjs` 从仓里跑永远失败**

它的 `ROOT = path.dirname(fileURLToPath(import.meta.url))`（**脚本所在目录**），
而 `.skills-read.json` 在**项目根** ⇒ 从仓里跑取不到回执，会把 3 条 exp 覆盖声明全判红（**假红**）。
这是"从仓里跑 vs 从项目跑"的又一个陷阱，**未在本轮修**（属 P2 族，宜与其余"跑法"约定一起收）。
**用法**：用**项目根**那份 `_chk-gate-rules.mjs` 跑。

### 未做 / 有意留红（各附理由，不是漏）

1. **`_chk-skills-read.mjs` 的回执故意留红**。它正确报出
   「novel 174→169 / stv 166→163 行 ＋ 共享件未通读 ⇒ **必须重读**」。
   这是**技能升级后的设计意图**：回执只应由**读过新核心**的会话用 `--write` 落。
   本会话是这些改动的**作者**，但**没有**把最终版核心与 `user-profile` 端到端读完 ⇒
   **不伪造回执**（伪造一次，这个门禁就永久失效 —— 与"承诺代替门禁"同类）。
   ⇒ **下一代开工第一件事**：按启动协议读全 → `node _chk-skills-read.mjs . --write`。
2. **`sync.mjs --prune` 只实现未 destructive 实操**（当前无已知多余项，盲跑会误删未知但合法的文件）。
   机制已用"严格子集"场景验证（`源 21/14 ｜ 多余 0 ｜ 清理 0`），并有反测。
3. **`stages/_index.json` 未加 `version/hash`**：那要把**数组**改成对象，
   而 `_skill-core.mjs` 与 `_skill-gate-hint.mjs` 都按数组读它 ⇒ 会一次打断两个读取方。
   P2-4 的真实目的（防表册漂移）改用**双向一致性门禁**实现。
4. **正文里 15 处写死路径未逐个替换**：它们在 archive 的"逐行反查"范围内 ⇒
   改它们必须放宽门禁（＝拆护栏）。改为**纯新增「本机路径表」**集中索引（P2-1）。

### 本轮新增的一条自省（值得进经验仓库）

**用脚本改结构时，结束标记必须锚"闭合"那一个，不能锚"第一个看起来像的"。**
我用 `cutBlock(开始, '```')` 切"三层结构"块，只切掉了标题＋开栅栏，
**旧正文（含「19 册」）成了孤儿残留在原处** —— 肉眼差点放过，
是 `_chk-skill-split.mjs` 的逐行反查与随后的结构检查抓到的。

**同族第二条**：改了结构**必须回头检查那些靠"文本连续性"圈范围的判据**。
`stripProtocol` 原来靠「③-b 🔴 … 自动要求重读）。」这段连续文本圈协议区；
正文搬走后它一路匹配到共享件里那个终止串，**把 ④⑤⑥ 与"一句话定位"整段误吞**，
当场报了 46 行假阳性。

---

## 0. 前置纪律（照抄，别跳）

1. 改任何"开工依据"（`SKILL.md` / `stages/**` / `experience/**`）前：**先 `git commit`**。
2. **补内容只能加行，不能改行** —— 改行/重编号会让 `_chk-skill-split.mjs` 报"真丢了"（2026-09-13 gen17 实证）。
   本工单 P1-3（改数字）**必然**触发它，执行时需同步更新该门禁的期望值，并在维护日志追加一行。
3. 改完必跑：`_chk-skill-split.mjs`（内容存活）、`_chk-skills-read.mjs`（回执）、涉及经验则 `_chk-exp-rules.mjs`。
4. 双份文件（skills / chain / plugins / experience）改完先 `node D:\dsh\n2v-kit\sync.mjs --check`，再 `--go --dir <kit2proj|proj2kit>`；
   **碰经验仓库前先备份 SHA**（RUNTIME.md §7 记着一次真实丢数据事故）。

---

## P0（4 项，均低风险、可回滚）

### P0-1 补「输入包接收」文档（**功能缺陷，最高优先**）

**问题**：跨技能交接的契约**只有上游单侧定义**，下游从没写怎么消费。
**证据**：
- 上游定义：`skills/novel-to-video/stages/04-to-production.md:14-25`（`01-draft.md` 已确认版带资产标注 / `02-assets-export/` jsonl+md / 服装时序表 / 对白原文表**必须含"说话人"列** / 新资产需求），移交约定 `:27-35`。
- 下游：`skills/script-to-video` 全域 grep「输入包」**仅命中 `SKILL.md:24`**，且指的是 n2v 那份 83KB 的三节；入站是交互式 `SKILL.md:63-85` 与 `stages/01-input-collect.md:21`，**没有读 `03-input.md` 的分支**。
- 上游标记语法 `【正文】【对白】【服装:id】` 在 `stv stages/02-storyboard.md:20-31` 字段表中**无解析规则**。

**动作**：在 `skills/script-to-video/stages/01-input-collect.md` 增一节「输入包接收」：
1. 声明优先读 `<项目>/episodes/epXX/03-input.md`，**存在即不再问用户**（与 `ask_user_question` 的优先级写死）；
2. 写清三个语法标记的解析规则；
3. 声明对白原文表的「说话人」列**必填**（与 2026-09-12 gen15 那条升格对齐）。

**验收**：stv 全域 grep「输入包」应命中新节；`_chk-attribution.mjs` 仍绿。
**回滚**：`git checkout -- skills/script-to-video/stages/01-input-collect.md`

---

### P0-2 修「让你跑一条不存在的命令」

**问题**：`SKILL.md:25,109` 与 **11 册第 4 行**都让跑 `node <项目>/_skill-for.mjs <短名>`，但该文件**在项目里不存在**。
**证据**：`n2v-projects` 与 `satire-baishifu` 均搜不到 `_skill-for*.mjs`，`chain/` 里也没有（对比 `_chk-*.mjs` 确实被铺到项目根）。

**动作（二选一，推荐 a）**：
- **a)** 把 `tools/_skill-for.mjs` 纳入 `chain/` 铺设清单，随 `_chk-*.mjs` 一起铺到项目根；
- **b)** 把文档改成回退写法：`node <技能>/tools/_skill-for.mjs <短名>`。

**验收**：在任一项目根按文档原样执行，能打出该册入口与门禁。

---

### P0-3 门控从 12 条砍到 3~4 条（**唯一"按次计费"的机制**）

**问题**：体检报告的头号建议未执行，反而 11 → 12。
**证据**：`plugins/cost-gate/rules.json` 仍是 12 条 pitfalls；报告点名**该下沉**的 `getcontent-count`、`python-inline-nonascii` **仍在按次拦截**。
（新增的 `vid-frames-and-common-contract` 是**对的** —— 那正是报告 §5 要求的帧数门禁，应保留。）

**入选判据（报告原文）**：> 命中一次，必须阻止一个「昂贵且不可逆」的动作。
**动作**：只留 `recurse-dump`、`stop-process-selfmatch`、`vid-frames-and-common-contract`；
其余下沉成分册规则（用到那册才读）。**匹配条件宁窄勿宽** —— 误报多的门禁会被学会忽略 = 等于没有（规则 91）。

**验收**：`node <项目>/_chk-gate-rules.mjs` 绿；`node <项目>/_chk-costgate-mount.mjs` 证明仍在跑。
**注意**：`rules.json` 改完 15 秒生效，不必重启。删条目属**不可逆**，先备份 SHA。

---

### P0-4 清掉部署侧残留 `.bak`（仓侧已清干净）

**问题**：`sync.mjs` **只拷贝、不删除**（全文无 `unlink`/`rmSync`/`prune`）⇒ 任何"删"都只作用于仓侧。
**证据（5 个）**：
```
C:\Users\Administrator\.agents\skills\novel-to-video\SKILL.md.bak-20260913
C:\Users\Administrator\.agents\skills\novel-to-video\templates\workbench.template.html.bak-20260913
C:\Users\Administrator\.agents\skills\novel-to-video\tools\serve-workbench.mjs.bak-20260912-gen10
C:\Users\Administrator\.agents\skills\novel-to-video\tools\serve-workbench.mjs.bak-20260913-gen19
C:\Users\Administrator\.agents\skills\script-to-video\SKILL.md.bak-20260913
```
**动作**：
1. **先落 SHA 清单**（`Get-FileHash -Algorithm SHA256` 五个文件 → 存 `_deleted-bak-2026-10.txt`）；
2. 确认每个 `.bak` 的内容已被 `archive/` 或仓 git 基线覆盖（DEDUPE.md 已逐字节证明过这批的性质，照它的判据复核）；
3. 删除；
4. 顺手给 `sync.mjs` 加 `--prune`（**默认关，需显式**，且只允许作用于镜像侧 —— 绝不许删真相侧）。

**验收**：`node D:\dsh\n2v-kit\sync.mjs --check` 报无漂移。

---

## P1

| # | 问题 | 证据 | 动作 |
|---|---|---|---|
| P1-1 | **两个核心 SKILL.md 有 47.3% 逐字重复** | novel 核心 150 个非空行中 71 行与 stv 核心逐字相同；5 个 ≥4 行整块完全一致：行 22-28、114-118、134-144、148-154、167-174 | 抽成一份共享《通用约定》（省 token 硬锚点／三级读法＋回执门禁／「怎么保证不靠记性」三层／三层结构／维护日志），两册改为引用。**这就是"可提取到技能之外"那部分** |
| P1-2 | `_skill-for.mjs` 硬编码本机路径 ＋ 重复输出 | `tools/_skill-for.mjs:27-28` 硬编码 `C:/Users/Administrator`；从 A 运行输出 3 组、`【script-to-video】`出现两次（L4 与 L64）；`storyboard` 实测打两整块 | 改 `os.homedir()` / `N2V_SKILLS_DIR`（与 `sync.mjs:49` 同法）；按 **realpath/技能名**去重（现在 `seen` 只按 dir，L37）。**双份文件必须保留**（靠 `path.resolve(HERE,'..')` L23-29 反推技能根） |
| P1-3 | 三处自我描述失真 ＋ 一处死引用 | `SKILL.md:151` 声称「完整日志已移进 archive 的附录 C」——**archive 64 个标题无附录 C**；`SKILL.md:144`「19 册」/`:159`「6 册」vs 实际 11；`:120/124/146`「08 册工具表」实为 **10 册**；`:146` 的 `templates/` 目录不存在 | 四处一次改齐。⚠️ 会触发 `_chk-skill-split.mjs`（见前置纪律 2） |
| P1-4 | **B 分享包无同步通道，必然分叉** | `D:\dsh\share\script-to-video-工坊\skill\script-to-video\` 只有 1 个 `SKILL.md`（65,963 B / 1,254 行，sha `6BA3723B…`）＝拆册前整篇快照；该目录**非 git 仓**，`sync.mjs` 无 `share/` 目标 | 加注「快照，权威＝n2v-kit 仓 ＋ `.agents` 部署，勿据此出片」，或换成指向 `stages/` 的骨架 |

---

## P2

| # | 问题 | 证据 | 动作 |
|---|---|---|---|
| P2-1 | 本机绝对路径 15 处散在各册 | `stages/10-tools-and-cost.md:16,19,20,21`；`04-frames.md:33-34,48,82`；`05-video.md:105`（含 ffmpeg 版本号）；`09-confirm-panel.md:21`；`_skill-for.mjs:27,28` | 抽「本机路径表」一节集中；环境断言（`10-tools:52/54` 免费额度、`:99`「D 盘剩 77GB」）各加「核实于 2026-09」 |
| P2-2 | 门禁范围 ≠ 文档承诺 | `SKILL.md:28-29` 承诺记「核心已读 ＋ **用到的分册**已读」；`_chk-skills-read.mjs:39-41` 只校验 2 份 SKILL.md ＋ 3 个共享库，**全仓无校验 stages 的脚本** | 扩门禁记录「本次读了哪几册」，或删掉过度承诺 |
| P2-3 | 「让子弹飞」窗口与「查书粒度」册号误指 | `stv SKILL.md:118`「窗口见 05 册」——实际在 `n2v stages/05-publish-feedback.md:37`；`:124`「01 册查书粒度」实际在 `n2v 01-intake-read.md` | 跨技能链接写全（技能名 ＋ 册名） |
| P2-4 | `_index.json` 与 SKILL.md 索引表双写 | `_index.json:1-68` ↔ `SKILL.md:93-105` 逐条等价；`11-faq.md:20` 与 `10-tools-and-cost.md:12` 重复表达同一规则 | 给 `_index.json` 加 `version`/`hash` 便于机检漂移；11 册末行并入 10 册 |

---

## 明确**不做**的事（经独立核验，不要动手）

1. **不要**把 `_skill-for.mjs` 抽成单一共享模块 —— 双份是**有意设计**（见 P1-2）。
2. **不要**按 token 理由删 `archive/SKILL-full-*.md` —— 审计实测 155 块中 152 块已被现行文件逐字包含，未覆盖仅 3 块 1,373 字符（归档表头与旧启动协议）；`archive:7` 自述"本归档不要删"，且按需读取不进默认上下文。**只修死引用。**
3. **不要**改 `stages/10-tools-and-cost.md` 的"价目" —— 该册**无任何价目表**（唯一硬数字是 `SKILL.md:131` 的实测 ¥17.52 ／ 1617 步，价格锚点在上游且自带 2026-09 时间戳）。
4. **不要**做"密钥泄漏"整改 —— `api_key|token|cookie|secret|password|sk-` 的 **61 处命中全为误报**（省 token 语义、tokenizer、`--dsw-alias-*` 主题 token、策略描述）；`10-tools:27` 的密钥规则本身正确。
5. **不要**仅凭 mtime 做 proj2kit 回灌 —— 审计建议回灌 `novel-to-video/stages/03-episodes.md`（部署侧 mtime 2026-10-07 较新），但**实测仓与部署 37 个文件 MD5 全等、零内容差异**；RUNTIME.md §7 明确记着「把 mtime 当主判据」正是上次**丢数据**事故的三个根因之一（本机还存在小时级时钟偏差）。**要回灌先按字节比。**

---

## 建议执行顺序（收益/成本）

```
P0-1（接口文档，修功能缺陷）
  → P0-3（门控瘦身，唯一按次计费项）
  → P0-4（部署侧清理 ＋ sync --prune）
  → P0-2（_skill-for 可执行性）
  → P1-1（抽共享《通用约定》，顺带把 P1-3 的数字一次改齐）
  → P1-2 / P1-4 / P2-*
```

## 附：需要人到场的事（agent 做不了）

- **平台签约与备案**：抖音短剧版权中心（模式二）签约、IP 申请（个人每月 ≤6 个、通过即不可撤销）、爱奇艺"独家首发 ＋ ≥5 年授权"谈判、B 站带话题投稿、省级广电备案 —— 均须本人身份与后台操作。
- 变现通道全文见：`D:\dsh\research\2026-10-AIGC变现通道调研.md`

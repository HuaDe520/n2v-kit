# n2v-kit 冗余备份清理报告（DEDUPE）

- 扫描范围：`D:\dsh\n2v-kit\`（**仅副本**；原件 `D:\dsh\output\experience\` 与 `C:\Users\Administrator\.agents\skills\` 全程未读写）
- 排除范围：`plugins/`（本次不动，仅登记）、`packages/`（扫描期间由**其他 agent 新建**的插件包树，与本任务无关，未读写）
- 计数方式：全部用 **node**（`fs.readFileSync` + `split` / `Buffer.byteLength`）。**未使用** PowerShell `Get-Content ... .Count`（本机 PS 5.1 会把无 BOM UTF-8 当 GBK，行数严重少算）
- 可恢复性：已确认 `.gitignore` **不排除** `*.bak`，故基线 commit `685f7f2` 含全部备份 ⇒ 任意删除均可 `git show 685f7f2:<path>` 取回。本报告**未执行任何 git 命令**（提交由主 agent 统一进行）
- 判据脚本先落盘再删除：`_dedupe-plan.txt`（判据结果）→ 然后才执行删除（`_dedupe-apply.mjs`），**未边判边删**

## 0. 判据（按题述规则逐条执行）

| 规则 | 含义 | 判定 |
|---|---|---|
| 1 | 同目录存在同名活文件，且 `.bak` 是其旧版本 | 仅说明"内容被新版取代"，**不等于可删** |
| 2 | 正文**逐字包含**于 `skills/*/archive/*-full-*.md` 或 `experience/stv-experience-full-*.md` | 包含 ⇒ **冗余可删**；不包含 ⇒ **仅此一份，保留** |
| 3 | `MAINTENANCE.md.bak-gen25`：现版本 §8 是否已覆盖那次改动 | 覆盖 ⇒ 冗余可删 |
| 4 | `plugins/cost-gate` 的备份 | **本次不动**，仅登记 |

归档候选集（仓库内全部 `*-full-*.md`，共 3 份）：

| 归档文件 | 字节 | 行数 | 性质 |
|---|---|---|---|
| `skills/novel-to-video/archive/SKILL-full-2026-09-12.md` | 90721 | 795 | 9 行表头 + 786 行原文快照 |
| `skills/script-to-video/archive/SKILL-full-2026-09-12.md` | 70246 | 818 | 9 行表头 + 809 行原文快照 |
| `experience/stv-experience-full-20260911.md` | 184317 | 1461 | stv 经验仓库压缩前逐字全文（末段为 gen15 的 706 行快照） |

### 判定方法与一次自我纠错

「逐字包含」用了三层证据，越靠后越强：

1. **行级**：非空行覆盖率 + 最长连续命中行数（`_dedupe-plan.txt`）
2. **字符级**：去空白后 40 字符 **shingle 覆盖率**（用真实子串集合，非哈希）+ **最长公共子串**（`_dedupe-verify2.txt`）
3. **逐字节**：对删除项直接做 `archive.includes(bak)` / `payload === bak` / 逐行比对 / sha256 对照

> ⚠️ **已纠正的方法缺陷（留档）**：第 2 层的"最长公共子串"我第一版用滚动哈希 + 二分实现，结果出现**明显不可能**的读数（一个 `.mjs` 与中文 `.md` 之间报出 57,477 字符公共子串）。原因是哈希碰撞会让二分前提（单调性）失效，把偶然碰撞当成大长度命中。
> 已改为**后缀自动机（suffix automaton）精确求解**重算，读数回落正常（57,477 → 52）。**shingle 覆盖率两版完全一致**（它用真实子串集合，不受影响），因此**所有判定结论未变，仅若干证据数字被修正**。被修正的例子：`anima-image` 归档命中 4940 → **460** 字符；`ffmpeg-assemble.md.bak-gen25-138` 2467 → **123** 字符。
> 正样本自证方法有效：两份 `SKILL.md.bak` 对各自归档的 shingle 覆盖率均为 **100.0%**，且逐字节相等（见下）。

## 1. 逐文件判定表

「活文件覆盖」= 该 `.bak` 被**同目录同名活文件**包含的程度（诊断列，**非判据**）。「归档命中」= 被 `*-full-*.md` 包含的最长公共子串 / shingle 覆盖率（**判据列**）。

### 1.1 `experience/`（21 个候选）

| # | 路径 | 大小 | 判据 | 证据（活文件覆盖 / 归档命中） | 处置 |
|---|---|---|---|---|---|
| 1 | `by-scene/anima-image.md.bak-t26-exp4` | 39.6 KB | 1+2 | 活文件 76.8%、最长 10425/18855 字符；**归档未命中**：shingle 14.9%、最长仅 **460** 字符 | 保留 |
| 2 | `by-scene/ffmpeg-assemble.md.bak-gen25-138` | 21.5 KB | 1+2 | 活文件 **100%**、最长 9860/9860；**归档未命中**：shingle 10.2%、最长仅 **123** 字符 | 保留 |
| 3 | `by-scene/ffmpeg-assemble.md.bak-gen25-move137` | 18.9 KB | 1+2 | 活文件 **100%**、8717/8717；**归档未命中**：11.6%、最长 **123** 字符 | 保留 |
| 4 | `by-scene/ffmpeg-assemble.md.bak-t26` | 24.2 KB | 1+2 | 活文件 **100%**、10956/10956；**归档未命中**：9.2%、最长 **123** 字符 | 保留 |
| 5 | `by-scene/ffmpeg-assemble.md.bak-t26-exp2` | 28.5 KB | 1+2 | 活文件 **100%**、12930/12930；**归档未命中**：7.8%、最长 **123** 字符 | 保留 |
| 6 | `by-scene/ffmpeg-assemble.md.bak-t26-exp5` | 30.7 KB | 1+2 | 活文件 **100%**、13938/13938；**归档未命中**：7.2%、最长 **123** 字符 | 保留 |
| 7 | `by-scene/ffmpeg-assemble.md.bak-t26-exp6` | 33.1 KB | 1+2 | 活文件 **100%**、14950/14950；**归档未命中**：6.7%、最长 **123** 字符 | 保留 |
| 8 | `by-scene/ffmpeg-assemble.md.bak-t28-exp1` | 35.4 KB | 1+2 | 活文件 **100%**、15949/15949；**归档未命中**：6.3%、最长 **123** 字符 | 保留 |
| 9 | `by-scene/ffmpeg-assemble.md.bak-t28-exp2` | 36.8 KB | 1+2 | 活文件 **100%**、16585/16585；**归档未命中**：6.1%、最长 **123** 字符 | 保留 |
| 10 | `by-scene/ffmpeg-assemble.md.bak-t28-move147` | 37.9 KB | 1+2 | 活文件 97.2%、16588/17065（**有 477 字符活文件里没有**）；归档未命中 5.9%、最长 **123** 字符 | 保留 |
| 11 | `by-scene/h3-video.md.bak-gen25-137` | 41.6 KB | 1+2 | 活文件仅 69.5%、10443/19234；**归档未命中**：4.5%、最长仅 **137** 字符 | 保留 |
| 12 | `by-scene/h3-video.md.bak-gen25-move137` | 44.2 KB | 1+2 | 活文件仅 65.6%、10443/20377；**归档未命中**：4.2%、最长 **137** 字符 | 保留 |
| 13 | `by-scene/h3-video.md.bak-t26` | 41.9 KB | 1+2 | 活文件仅 69.7%、10443/19387；**归档未命中**：4.5%、最长 **137** 字符 | 保留 |
| 14 | `by-scene/handwritten-data.md.bak-t28-exp149` | 31.7 KB | 1+2 | 活文件仅 57.9%、5639/16007（且活文件 27378 B **比它还小**）；归档未命中 5.5%、最长 **171** 字符 | 保留 |
| 15 | `by-scene/handwritten-data.md.bak-t28-fix147` | 30.5 KB | 1+2 | 活文件仅 56.8%、5639/15527；归档未命中 5.7%、最长 **171** 字符 | 保留 |
| 16 | `by-scene/pipeline-accounts.md.bak-gen25-136` | 35.4 KB | 1+2 | 活文件 **100%**、15514/15514；**归档未命中**：13.1%、最长仅 **140** 字符 | 保留 |
| 17 | `by-scene/pipeline-accounts.md.bak-t26-exp3` | 38.5 KB | 1+2 | 活文件 **100%**、16881/16881；**归档未命中**：12.1%、最长 **140** 字符 | 保留 |
| 18 | `by-scene/pipeline-accounts.md.bak-t28-exp3` | 41.0 KB | 1+2 | 活文件 **100%**、17838/17838；**归档未命中**：11.4%、最长 **140** 字符 | 保留 |
| 19 | `by-scene/pipeline-accounts.md.bak-t29-exp150` | 42.2 KB | 1+2 | 活文件 **100%**、18374/18374；**归档未命中**：11.1%、最长 **140** 字符 | 保留 |
| 20 | `user-profile.md.bak-t26` | 5.4 KB | 1+2 | 活文件 89.1%、1008/2197；**归档未命中**：三份归档 shingle 全 **0.0%**，最长仅 **25** 字符 | 保留 |
| 21 | `MAINTENANCE.md.bak-gen25` | 34.2 KB | **3** | 活文件 `MAINTENANCE.md` 第 **1-324 行与之逐行完全相同（324/324，零分歧）**；活文件第 **325** 行起为 `- **2026-09-14 gen25（接手代）**`（§8 新增规则 136/137）⇒ §8 已覆盖该次改动。§8 标题两版同在 **155** 行（活文件 §8=155-401，`.bak` §8=155-324）。"非空行独有于 .bak" 计数 = **0** | **删除** |

### 1.2 `skills/novel-to-video/`（4 个候选）

| # | 路径 | 大小 | 判据 | 证据 | 处置 |
|---|---|---|---|---|---|
| 22 | `SKILL.md.bak-20260913` | 88.3 KB | 1+2 | **逐字节包含**于 `archive/SKILL-full-2026-09-12.md` 第 **10-795** 行：`archive.includes(bak)` 为真且 `payload === bak` 为 `true`（43611 字符连续命中），逐行比对 **0 处不符**；sha256 双方一致 `f0313037…b8627`。归档表头自述「786 行 / 88.3KB」与该 `.bak`（786 行 / 90408 B）完全吻合 | **删除** |
| 23 | `tools/serve-workbench.mjs.bak-20260913-gen19` | 105.7 KB | 1+2 | 活文件 99.6%、55024/78613；**归档未命中**：shingle **0.0%**、最长仅 **52** 字符 ⇒ 仅此一份 | 保留 |
| 24 | `tools/serve-workbench.mjs.bak-20260912-gen10` | 101.5 KB | 1+2 | 活文件 99.2%、44903/76226；**归档未命中**：shingle **0.0%**、最长仅 **52** 字符 ⇒ 仅此一份 | 保留 |
| 25 | `templates/workbench.template.html.bak-20260913` | 48.3 KB | 1+2 | 活文件 98.7%、35998/40112；**归档未命中**：三份归档 shingle 全 **0.0%**、最长仅 **28** 字符 ⇒ 仅此一份 | 保留 |

### 1.3 `skills/script-to-video/`（1 个候选）

| # | 路径 | 大小 | 判据 | 证据 | 处置 |
|---|---|---|---|---|---|
| 26 | `SKILL.md.bak-20260913` | 68.3 KB | 1+2 | **逐字节包含**于 `archive/SKILL-full-2026-09-12.md` 第 **10-818** 行：`payload === bak` 为 `true`（36039 字符连续命中），逐行比对 **0 处不符**；sha256 双方一致 `c3dd823c…d162`。归档表头自述「809 行 / 68.3KB」与之吻合 | **删除** |

### 1.4 `plugins/`（6 个候选 · **登记不动**，规则 4）

| 路径 | 大小 | 备注 |
|---|---|---|
| `plugins/cost-gate/index.js.v1-bak-20260913` | 12.9 KB | 本次不动 |
| `plugins/cost-gate/index.js.v2-bak-20260913` | 15.2 KB | 本次不动 |
| `plugins/cost-gate/rules.json.bak-20260923-split` | 35.6 KB | 本次不动（活文件覆盖 99.5%） |
| `plugins/cost-gate/rules.json.bak-20261007-review` | 38.5 KB | 本次不动（活文件覆盖 99.8%） |
| `plugins/cost-gate/rules.json.bak-before-tpl` | 26.8 KB | 本次不动（活文件覆盖 97.3%） |
| `plugins/cost-gate/rules.json.bak-userreq` | 35.6 KB | 本次不动（活文件覆盖 99.8%） |
| **小计** | **164.6 KB** | 未评估、未删除 |

> 附带发现：`packages/n2v-kit/plugins/cost-gate/` 下存在上述 6 个同名备份的**第三份拷贝**（扫描期间由其他 agent 新建的树）。同样未动，请主 agent 决定归属。

## 2. 汇总

| 项 | 数量 | 字节 | KB |
|---|---|---|---|
| 候选备份总数（`skills/` + `experience/` + `plugins/`） | 32 | 1300375 | 1269.9 |
| **本次删除** | **3** | **195406** | **190.8** |
| 保留（`skills/` + `experience/`） | 23 | 936416 | 914.5 |
| 保留（`plugins/`，规则 4 不动） | 6 | 168553 | 164.6 |
| 未计入（`packages/` 下 cost-gate 的第三份同名拷贝，非本次范围） | 6 | 168553 | 164.6 |

> 上述 32 不含 `packages/` 的 6 个拷贝，故与扫描脚本当时报的 38 个（32 + 6）差 6。删除后全库备份类文件 35 个 = 23（保留）+ 6（plugins）+ 6（packages），已用 `_dedupe-census.mjs` 复核。
> 删除后复核：`experience` 20 个备份 674827 B、`skills` 3 个备份 261589 B（合计 **23 个 / 936416 B / 914.5 KB**），与上表**逐位吻合**；`plugins/` 仍为 **21 文件 / 376470 B**（未动）。

删除明细：`novel-to-video/SKILL.md.bak` 88.3 KB + `script-to-video/SKILL.md.bak` 68.3 KB + `experience/MAINTENANCE.md.bak-gen25` 34.2 KB = **190.8 KB**。

**为什么 23 个判为保留**：它们**没有**落在任何 `*-full-*.md` 归档里（规则 2 的"若不在 ⇒ 判为仅此一份，保留"分支）。按"是否已被自己那份活文件吞掉"再分两档：

| 档 | 数量 | 字节 | KB | 含义 | 文件 |
|---|---|---|---|---|---|
| A. 已被活文件**完整**覆盖（低风险） | 12 | 395413 | 386.1 | 内容是活文件的**连续片段**（含"前缀"型），零独有内容 —— 规则 2 仍要求保留，但若将来另立政策可安全回收 | `ffmpeg-assemble.md.bak-*` ×8、`pipeline-accounts.md.bak-*` ×4 |
| B. 含活文件里**没有**的内容（高价值） | 11 | 541003 | 528.3 | 活文件只覆盖 56.8%~99.6%，**删了就真丢内容** | `h3-video.md.bak-*` ×3、`handwritten-data.md.bak-*` ×2、`anima-image.md.bak-t26-exp4`、`ffmpeg-assemble.md.bak-t28-move147`、`user-profile.md.bak-t26`、`workbench.template.html.bak`、`serve-workbench.mjs.bak-*` ×2 |
| 合计 | 23 | 936416 | 914.5 | | |

> 注意第 10 行 `ffmpeg-assemble.md.bak-t28-move147` 落在 B 档：它虽对活文件覆盖 97.2%，但**有 477 字符是活文件里没有的**，所以不能与纯前缀型那 8 个同档。

## 3. 验证（删除后用 node 重新统计）

原始输出见 `_before-after.txt`（`_dedupe-apply.mjs` 内含前后两次递归 `readdirSync` + `statSync`）。

| 目录 | 删除前 文件/字节 | 删除后 文件/字节 | 变化 |
|---|---|---|---|
| `skills/novel-to-video` | 26 / 796069（777.4 KB） | 25 / 705661（689.1 KB） | −1 / −90408 |
| `skills/script-to-video` | 16 / 233359（227.9 KB） | 15 / 163426（159.6 KB） | −1 / −69933 |
| `experience` | 36 / 1253608（1224.2 KB） | 35 / 1218543（1190.0 KB） | −1 / −35065 |
| **合计** | **78 / 2283036（2229.5 KB）** | **75 / 2087630（2038.7 KB）** | **−3 / −195406（−190.8 KB）** |

对账：

- 实测下降 `2283036 − 2087630 = 195406` 字节
- 声明回收量 `90408 + 69933 + 35065 = 195406` 字节
- **`MATCH: true`** —— 下降量与声明回收量一致；三个目录文件数各恰好 −1

删除前基线复核：`skills/novel-to-video` 26 文件 / 777.4 KB、`skills/script-to-video` 16 文件 / 227.9 KB、`experience` 36 文件 / 1224.2 KB，与任务书给出的数字**逐位吻合**；`experience` 21 个 `.bak` 合计 **709892 字节 = 693.3 KB**，亦与任务书吻合 ⇒ 扫描口径无误。

三个删除项的 sha256（删除前实测，均与归档内对应字节一致）：

| 文件 | sha256 |
|---|---|
| `skills/novel-to-video/SKILL.md.bak-20260913` | `f031303708e1dcd6172fbbac61f47a629f6e9f47708f1d6a8752527a936b8627` |
| `skills/script-to-video/SKILL.md.bak-20260913` | `c3dd823c5239fc31c7bc6477b63f458138d1258e8ad2703ee303955f8b51d162` |
| `experience/MAINTENANCE.md.bak-gen25` | `b17e41776fb4bd2a9df66d0b90ecc8cb9bbb2f8df4f9308823fbe5535d23fe14` |

## 4. 拿不准 / 需要主 agent 决策的点

1. **规则 2 的"归档"外延**：23 个保留项里，12 个（386.1 KB）其实已被**各自的活文件**完整吞掉（内容零独有），只是没被 `*-full-*.md` 收录。规则 2 只认 `*-full-*.md`，故我判保留。若你认为"活文件内含"也算归档，这 12 个可再回收 **386.1 KB** —— **我没有擅自扩大判据**。
2. **`.mjs` / `.html` 备份无归档可依**：`serve-workbench.mjs.bak-*`（207.0 KB）与 `workbench.template.html.bak`（48.3 KB）是代码/模板，而归档只有 `.md` 手册，**结构上不可能**逐字包含代码。按规则 2 字面 ⇒ 保留；但它们对活文件的覆盖率是 99.2%/99.6%/98.7%，风险很低。若你的本意是"代码备份按活文件覆盖度判"，请明示，可再处理 **255.4 KB**。
3. **`experience/` 归档覆盖时间线**：`stv-experience-full-20260911.md` 的逐字快照是 **gen15**（706 行），而 by-scene 的备份是 **gen25/26/28/29**，晚于该快照，这正是它们"未命中归档"的原因 —— 不是脚本漏检。`by-scene/_reference.md:45-47` 亦自述该快照范围。这也解释了为什么"归档命中"普遍只有 100~460 字符：那点重合是两代都有的样板句（如各册统一表头/维护规则），不是正文。
4. **`packages/` 树**：扫描中新出现（其他 agent 所建），内含 cost-gate 6 个备份的第三份拷贝。我全程未读写该目录，仅排除在统计外；`experience/`/`skills/` 的字节统计不受其影响。
5. `experience/MAINTENANCE.md.bak-gen25` 是全库唯一"**活文件 100% 逐行包含 + 经 §8 规则 3 授权**"的删除项，证据强度最高（规则 1 的加强版与规则 3 同时满足）。
6. **报告位置**：放仓库根 `DEDUPE.md` 而非 `experience/DEDUPE.md`，因为结论同时覆盖 `skills/` 与 `experience/` 两棵树。

## 5. 本次留存的证据文件（均在仓库根，供主 agent 复核/提交）

| 文件 | 内容 |
|---|---|
| `_dedupe-plan.txt` | **删除前**落盘的逐文件判据结果（行覆盖、最长连续命中行数、首个未命中行号）+ §8 对照区 |
| `_dedupe-scan.mjs` | 行级判据脚本（可重跑复现 `_dedupe-plan.txt`） |
| `_dedupe-verify2.mjs` / `_dedupe-verify2.txt` | **精确**复核：后缀自动机求最长公共子串 + 真实子串 shingle 覆盖率（含 A/B 分档） |
| `_dedupe-anchors2.txt` | 删除项的精确行/字符锚点、归档表头、§8 前后文对照 |
| `_before-after.txt` | 删除前后 node 统计、删除台账（含 sha256）、对账结果（`MATCH: true`） |
| `_dedupe-apply.mjs` | 删除执行脚本（内含"越界/受保护目录/归档未包含"三重拒绝断言） |
| `_dedupe-census.mjs` | 删除后全库备份普查（口径无关转义，用于复核保留清单与 `plugins/` 未被触碰） |

> 第一版哈希法复核脚本（`_dedupe-verify.mjs` / `.txt`）因上文所述碰撞缺陷**已从仓库移除**，避免留下误导性数字；其 shingle 覆盖率结论与 `_dedupe-verify2.txt` 完全一致。

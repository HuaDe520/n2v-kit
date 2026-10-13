# 技能/经验仓库 token 成本模型（AUDIT-COST-2026-10）

- 取证时间：2026-10-13T07:46:18.907Z
- 目标仓（源）：`D:\dsh\n2v-kit`；部署镜像：`C:\Users\Administrator\.agents\skills`；经验仓库运行时落点：`D:\dsh\output\experience`
- 口径依据：`skills/_common/AGENT-CONVENTIONS.md` §3 硬锚点 8「**每步输入 ≤80k**（demo 样板 57k/步）；超过 150k/步 = 工作集失控」⇒ 本报告健康线取 **80,000 token/步**
- 扫描范围：仓内文本类文件 287 份（含 .bak 变体），合计 ≈ **1,040,196 token** / 3,715,638 字节

## 0. 摘要（先看这 6 个数）

| 问题 | 结论 |
|---|---|
| 单个场景必读清单最大 | 场景 D（stv 出视频）= **30,964 token** = 健康线的 **38.7%** |
| 是否有场景超 80k | **没有**（0/5 个场景超线；最接近的 D 只用 38.7%） |
| 最贵的一步 | 把**两个技能的所有分册全读一遍** = **159,805 token** = 健康线的 **2.00×** |
| by-scene 全读 | 90,067 token = 112.6%（**已单独超线**，+10,067） |
| .bak 备份层 | 21 份 / 176,659 token（**不计入任何必读清单**） |
| 仓内非模型面 | 219 份 / 568,420 token（chain 脚本等，不由模型整篇读入） |

### 0.1 token 估算算法（可复算）

1. `B` = 文件 UTF-8 字节数；`C` = 中文/全角字符数（`U+3000–303F / 3400–4DBF / 4E00–9FFF / F900–FAFF / FF00–FFEF`）；`r = C / 码点总数` = **中文字符占比**。
2. **两个边界估算**：`下限 E_lo = B/4`（全部按英文/代码 ≈ 4 字节/token）；`上界 E_hi = B/3`（全部按中文 ≈ 3 字节/字 ≈ 1 token/字，与硬锚点 2「中文 1 字 ≈ 0.6–1 token」的上端一致）。
3. **按中文占比折算的两个估算**：`E1 = r·(B/3) + (1−r)·(B/4)`（占比线性折算）；`E2 = C + (B − 3C)/4`（字节质量分解：CJK 每字 3 字节记 1 token，剩余字节每 4 字节记 1 token）。
4. **中值（本报告采用的 token 估算）= (E1 + E2) / 2**。性质：`C = 0` 时中值 = B/4；全中文时中值 = B/3；任何文件都夹在 `[E_lo, E_hi]` 之间。E1 与 E2 在混合文本上几乎重合（实测差 < 2%），取二者中值是为了不偏向任一口径。

### 0.2 快照时点与并发写入告警

本报告的每一个数字都来自**同一次快照**（见首行"取证时间"，一次遍历 `D:\dsh\n2v-kit` 全树）。
⚠️ **取证期间观测到仓库被并发写入**：两次扫描之间 `experience/by-scene/` 多出 1 份册（`script-adapt.md`）、根目录出现 `_sync-report.json` ⇒ **源仓不是静止的**。
⇒ 用法：把本表当**同一时刻的可比口径**（场景之间、册与册之间的相对关系是稳的），不要当永久绝对事实；要核账就重跑 §五 的命令，同一命令必然重算出同一算法下的数字。变动清单详见 附录 A.4。

---

## 一、单文件成本表

### 1.1 模型面文件（按类型分组，组内 token 降序）：核心 / 必读层 / 分册

> 「模型面」= 会话可能按启动协议或按动作取册读入上下文的文件。共 41 份，合计 **159,805 token** / 534,533 字节。

| 文件 | 类型 | 字节 | 行数 | 非空行 | 中文占比 | 下限 bytes/4 | 上界 bytes/3 | 中值 token |
|---|---|---|---|---|---|---|---|---|
| `skills/_common/AGENT-CONVENTIONS.md` | 核心·共享约定 | 9,734 | 142 | 102 | 47.4% | 2,434 | 3,245 | **2,916** |
| `skills/novel-to-video/SKILL.md` | 核心·SKILL.md | 15,658 | 169 | 144 | 47.7% | 3,915 | 5,219 | **4,694** |
| `skills/script-to-video/SKILL.md` | 核心·SKILL.md | 14,705 | 163 | 138 | 46.9% | 3,676 | 4,902 | **4,401** |
| `experience/stv-experience.md` | 必读层·经验仓库 | 6,160 | 56 | 51 | 43.9% | 1,540 | 2,053 | **1,830** |
| `experience/n2v-experience.md` | 必读层·经验仓库 | 5,044 | 46 | 40 | 41.7% | 1,261 | 1,681 | **1,489** |
| `experience/user-profile.md` | 必读层·用户画像 | 9,024 | 77 | 68 | 64.4% | 2,256 | 3,008 | **2,811** |
| `skills/novel-to-video/stages/08-tools-and-appendices.md` | 分册·stages | 24,105 | 167 | 144 | 43.0% | 6,026 | 8,035 | **7,147** |
| `skills/novel-to-video/stages/02-assets.md` | 分册·stages | 23,188 | 235 | 194 | 44.8% | 5,797 | 7,729 | **6,904** |
| `skills/script-to-video/stages/10-tools-and-cost.md` | 分册·stages | 16,663 | 156 | 122 | 47.3% | 4,166 | 5,554 | **4,994** |
| `skills/script-to-video/stages/04-frames.md` | 分册·stages | 14,518 | 154 | 127 | 34.7% | 3,630 | 4,839 | **4,207** |
| `skills/novel-to-video/stages/06-workbench-handoff.md` | 分册·stages | 13,261 | 152 | 114 | 43.8% | 3,315 | 4,420 | **3,939** |
| `skills/novel-to-video/stages/01-intake-read.md` | 分册·stages | 10,070 | 80 | 59 | 61.6% | 2,518 | 3,357 | **3,119** |
| `skills/novel-to-video/stages/03-episodes.md` | 分册·stages | 9,285 | 94 | 75 | 61.8% | 2,321 | 3,095 | **2,877** |
| `skills/novel-to-video/stages/05-publish-feedback.md` | 分册·stages | 8,338 | 54 | 38 | 63.2% | 2,085 | 2,779 | **2,591** |
| `skills/script-to-video/stages/01-input-collect.md` | 分册·stages | 8,416 | 122 | 90 | 58.5% | 2,104 | 2,805 | **2,590** |
| `skills/script-to-video/stages/05-video.md` | 分册·stages | 8,333 | 110 | 94 | 37.0% | 2,083 | 2,778 | **2,432** |
| `skills/script-to-video/stages/07-experience.md` | 分册·stages | 7,895 | 116 | 98 | 48.1% | 1,974 | 2,632 | **2,371** |
| `skills/script-to-video/stages/09-confirm-panel.md` | 分册·stages | 6,828 | 24 | 19 | 36.4% | 1,707 | 2,276 | **1,987** |
| `skills/novel-to-video/stages/04-to-production.md` | 分册·stages | 5,449 | 52 | 40 | 50.7% | 1,362 | 1,816 | **1,646** |
| `skills/script-to-video/stages/02-storyboard.md` | 分册·stages | 3,898 | 58 | 46 | 51.1% | 975 | 1,299 | **1,179** |
| `skills/script-to-video/stages/08-handoff.md` | 分册·stages | 3,134 | 62 | 44 | 55.2% | 784 | 1,045 | **957** |
| `skills/script-to-video/stages/03-consistency.md` | 分册·stages | 2,730 | 49 | 37 | 66.2% | 683 | 910 | **854** |
| `skills/script-to-video/stages/06-deliver.md` | 分册·stages | 2,794 | 38 | 31 | 40.1% | 699 | 931 | **821** |
| `skills/novel-to-video/stages/07-confirm-panel.md` | 分册·stages | 1,845 | 27 | 21 | 44.0% | 461 | 615 | **548** |
| `skills/script-to-video/stages/11-faq.md` | 分册·stages | 1,436 | 21 | 17 | 50.1% | 359 | 479 | **434** |
| `experience/by-scene/pipeline-accounts.md` | 分册·by-scene | 50,791 | 299 | 265 | 52.7% | 12,698 | 16,930 | **15,409** |
| `experience/by-scene/h3-video.md` | 分册·by-scene | 44,748 | 299 | 251 | 47.6% | 11,187 | 14,916 | **13,412** |
| `experience/by-scene/ffmpeg-assemble.md` | 分册·by-scene | 39,819 | 299 | 266 | 46.9% | 9,955 | 13,273 | **11,909** |
| `experience/by-scene/anima-image.md` | 分册·by-scene | 38,524 | 245 | 203 | 41.7% | 9,631 | 12,841 | **11,378** |
| `experience/by-scene/handwritten-data.md` | 分册·by-scene | 27,378 | 191 | 164 | 42.0% | 6,845 | 9,126 | **8,091** |
| `experience/by-scene/gates-and-wiring.md` | 分册·by-scene | 18,328 | 159 | 147 | 47.9% | 4,582 | 6,109 | **5,496** |
| `experience/by-scene/gpu-coordination.md` | 分册·by-scene | 15,219 | 136 | 126 | 40.8% | 3,805 | 5,073 | **4,484** |
| `experience/by-scene/encoding-paths.md` | 分册·by-scene | 15,154 | 142 | 134 | 34.8% | 3,789 | 5,051 | **4,390** |
| `experience/by-scene/n2v-handoff-ledger.md` | 分册·by-scene | 11,809 | 70 | 59 | 44.6% | 2,952 | 3,936 | **3,514** |
| `experience/by-scene/n2v-reading-intake.md` | 分册·by-scene | 9,993 | 89 | 81 | 44.2% | 2,498 | 3,331 | **2,971** |
| `experience/by-scene/script-adapt.md` | 分册·by-scene | 6,627 | 58 | 52 | 54.6% | 1,657 | 2,209 | **2,019** |
| `experience/by-scene/n2v-workbench-panel.md` | 分册·by-scene | 5,828 | 41 | 37 | 41.3% | 1,457 | 1,943 | **1,719** |
| `experience/by-scene/n2v-experience-system.md` | 分册·by-scene | 5,060 | 34 | 29 | 50.8% | 1,265 | 1,687 | **1,529** |
| `experience/by-scene/_reference.md` | 分册·by-scene | 4,829 | 47 | 36 | 25.0% | 1,207 | 1,610 | **1,357** |
| `experience/by-scene/n2v-form-baseline.md` | 分册·by-scene | 4,136 | 39 | 36 | 46.8% | 1,034 | 1,379 | **1,237** |
| `experience/by-scene/n2v-platform-publish.md` | 分册·by-scene | 3,779 | 37 | 32 | 54.0% | 945 | 1,260 | **1,152** |

### 1.0 全仓单文件 token 降序 Top 30（**严格按 token 降序**，.bak 用类型列区分）

> 1.1 是按用途分组（同组内降序）；本节是全仓 287 份文本文件的**全局 token 降序**前 30 名，便于一眼看到"谁最贵"。完整 287 行见 `D:\dsh\_audit-cost\cost-census.tsv`。

| # | 文件 | 类型 | 字节 | 行数 | 中值 token | 占全仓文本 token |
|---|---|---|---|---|---|---|
| 1 | `experience/stv-experience-full-20260911.md` | 归档·经验全量快照 | 184,317 | 1,460 | **54,348** | 5.2% |
| 2 | `skills/novel-to-video/tools/serve-workbench.mjs` | 工具·tools | 112,940 | 1,854 | **29,418** | 2.8% |
| 3 | `_dedupe-plan.txt` | 根目录·其他 | 104,976 | 1,234 | **28,597** | 2.7% |
| 4 | `skills/novel-to-video/archive/SKILL-full-2026-09-12.md` | 归档·archive | 90,721 | 794 | **27,510** | 2.6% |
| 5 | `skills/script-to-video/archive/SKILL-full-2026-09-12.md` | 归档·archive | 70,246 | 817 | **20,979** | 2.0% |
| 6 | `docs/_audit-tmp/refs-u8.txt` | 文档·docs | 79,578 | 415 | **19,908** | 1.9% |
| 7 | `experience/MAINTENANCE.md` | 经验仓库·其他 | 55,296 | 489 | **16,441** | 1.6% |
| 8 | `experience/by-scene/pipeline-accounts.md` | 分册·by-scene | 50,791 | 299 | **15,409** | 1.5% |
| 9 | `packages/n2v-kit/plugins/cost-gate/rules.json` | 插件包·packages | 50,735 | 860 | **14,214** | 1.4% |
| 10 | `plugins/cost-gate/rules.json` | 插件·plugins | 50,735 | 860 | **14,214** | 1.4% |
| 11 | `docs/_audit-tmp/refs.txt` | 文档·docs | 55,236 | 415 | **13,821** | 1.3% |
| 12 | `chain/_workbench/workbench.template.html` | 脚本·chain | 53,430 | 803 | **13,638** | 1.3% |
| 13 | `skills/novel-to-video/templates/workbench.template.html` | 模板·templates | 53,430 | 803 | **13,638** | 1.3% |
| 14 | `docs/_audit-tmp/o__exp_for_mjs_h3_video.txt` | 文档·docs | 45,091 | 304 | **13,507** | 1.3% |
| 15 | `experience/by-scene/h3-video.md.bak-gen25-move137` | 备份(.bak) | 45,245 | 320 | **13,486** | 1.3% |
| 16 | `packages/n2v-kit/plugins/cost-gate/gate-v5.js` | 插件包·packages | 50,824 | 858 | **13,469** | 1.3% |
| 17 | `plugins/cost-gate/gate-v5.js` | 插件·plugins | 50,824 | 858 | **13,469** | 1.3% |
| 18 | `experience/by-scene/h3-video.md` | 分册·by-scene | 44,748 | 299 | **13,412** | 1.3% |
| 19 | `docs/AUDIT-ENFORCEMENT-2026-10.md` | 文档·docs | 46,114 | 655 | **12,991** | 1.2% |
| 20 | `experience/by-scene/h3-video.md.bak-t26` | 备份(.bak) | 42,939 | 297 | **12,794** | 1.2% |
| 21 | `experience/by-scene/h3-video.md.bak-gen25-137` | 备份(.bak) | 42,587 | 295 | **12,688** | 1.2% |
| 22 | `experience/by-scene/anima-image.md.bak-t26-exp4` | 备份(.bak) | 40,538 | 256 | **12,036** | 1.2% |
| 23 | `experience/by-scene/ffmpeg-assemble.md` | 分册·by-scene | 39,819 | 299 | **11,909** | 1.1% |
| 24 | `experience/by-scene/ffmpeg-assemble.md.bak-t28-move147` | 备份(.bak) | 38,835 | 304 | **11,626** | 1.1% |
| 25 | `docs/_audit-tmp/o__exp_for_mjs_anima_image.txt` | 文档·docs | 38,978 | 250 | **11,504** | 1.1% |
| 26 | `packages/n2v-kit/plugins/cost-gate/gate-v4.js` | 插件包·packages | 43,217 | 741 | **11,436** | 1.1% |
| 27 | `plugins/cost-gate/gate-v4.js` | 插件·plugins | 43,217 | 741 | **11,436** | 1.1% |
| 28 | `experience/by-scene/anima-image.md` | 分册·by-scene | 38,524 | 245 | **11,378** | 1.1% |
| 29 | `packages/n2v-kit/plugins/cost-gate/rules.json.bak-20261007-review` | 备份(.bak) | 39,412 | 681 | **10,888** | 1.0% |
| 30 | `plugins/cost-gate/rules.json.bak-20261007-review` | 备份(.bak) | 39,412 | 681 | **10,888** | 1.0% |


### 1.2 .bak 备份（**单列，不计入必读层**）

> 共 21 份 / 619,054 字节 / **176,659 token**。这些是历史备份，**任何场景都不该读**；若被 `grep`/目录树误扫进上下文，等于白烧 176,659 token。

| 文件 | 类型 | 字节 | 行数 | 非空行 | 中文占比 | 下限 bytes/4 | 上界 bytes/3 | 中值 token |
|---|---|---|---|---|---|---|---|---|
| `experience/by-scene/h3-video.md.bak-gen25-move137` | 备份(.bak) | 45,245 | 320 | 271 | 45.4% | 11,311 | 15,082 | **13,486** |
| `experience/by-scene/h3-video.md.bak-t26` | 备份(.bak) | 42,939 | 297 | 249 | 45.2% | 10,735 | 14,313 | **12,794** |
| `experience/by-scene/h3-video.md.bak-gen25-137` | 备份(.bak) | 42,587 | 295 | 248 | 45.2% | 10,647 | 14,196 | **12,688** |
| `experience/by-scene/anima-image.md.bak-t26-exp4` | 备份(.bak) | 40,538 | 256 | 211 | 43.7% | 10,135 | 13,513 | **12,036** |
| `experience/by-scene/ffmpeg-assemble.md.bak-t28-move147` | 备份(.bak) | 38,835 | 304 | 272 | 47.3% | 9,709 | 12,945 | **11,626** |
| `packages/n2v-kit/plugins/cost-gate/rules.json.bak-20261007-review` | 备份(.bak) | 39,412 | 681 | 681 | 20.2% | 9,853 | 13,137 | **10,888** |
| `plugins/cost-gate/rules.json.bak-20261007-review` | 备份(.bak) | 39,412 | 681 | 681 | 20.2% | 9,853 | 13,137 | **10,888** |
| `packages/n2v-kit/plugins/cost-gate/rules.json.bak-userreq` | 备份(.bak) | 36,482 | 676 | 676 | 21.9% | 9,121 | 12,161 | **10,139** |
| `plugins/cost-gate/rules.json.bak-userreq` | 备份(.bak) | 36,482 | 676 | 676 | 21.9% | 9,121 | 12,161 | **10,139** |
| `packages/n2v-kit/plugins/cost-gate/rules.json.bak-20260923-split` | 备份(.bak) | 36,411 | 676 | 676 | 21.9% | 9,103 | 12,137 | **10,120** |
| `plugins/cost-gate/rules.json.bak-20260923-split` | 备份(.bak) | 36,411 | 676 | 676 | 21.9% | 9,103 | 12,137 | **10,120** |
| `experience/by-scene/handwritten-data.md.bak-t28-exp149` | 备份(.bak) | 32,452 | 246 | 215 | 38.7% | 8,113 | 10,817 | **9,505** |
| `experience/by-scene/handwritten-data.md.bak-t28-fix147` | 备份(.bak) | 31,271 | 234 | 204 | 38.1% | 7,818 | 10,424 | **9,146** |
| `packages/n2v-kit/plugins/cost-gate/rules.json.bak-before-tpl` | 备份(.bak) | 27,407 | 372 | 372 | 20.6% | 6,852 | 9,136 | **7,583** |
| `plugins/cost-gate/rules.json.bak-before-tpl` | 备份(.bak) | 27,407 | 372 | 372 | 20.6% | 6,852 | 9,136 | **7,583** |
| `packages/n2v-kit/plugins/cost-gate/index.js.v2-bak-20260913` | 备份(.bak) | 15,587 | 258 | 238 | 14.3% | 3,897 | 5,196 | **4,200** |
| `plugins/cost-gate/index.js.v2-bak-20260913` | 备份(.bak) | 15,587 | 258 | 238 | 14.3% | 3,897 | 5,196 | **4,200** |
| `packages/n2v-kit/plugins/cost-gate/index.js.v1-bak-20260913` | 备份(.bak) | 13,254 | 230 | 210 | 13.3% | 3,314 | 4,418 | **3,556** |
| `plugins/cost-gate/index.js.v1-bak-20260913` | 备份(.bak) | 13,254 | 230 | 210 | 13.3% | 3,314 | 4,418 | **3,556** |
| `experience/user-profile.md.bak-t26` | 备份(.bak) | 5,547 | 56 | 48 | 63.0% | 1,387 | 1,849 | **1,724** |
| `_deleted-deploy-bak-2026-10.md` | 备份(.bak) | 2,534 | 32 | 23 | 13.8% | 634 | 845 | **682** |
| **合计 21 份** | 备份(.bak) | **619,054** | **7,826** | **7,447** | — | — | — | **176,659** |

### 1.3 归档 / 历史快照（**单列，正常流程不读**）

> 共 4 份 / **111,593 token**。`archive/SKILL-full-*.md` 是拆册前的整本核心（两份合计 48,489 token），`*-full-*.md` 是经验仓库全量快照。只有"核对原文"或事故复盘才读。

| 文件 | 类型 | 字节 | 行数 | 非空行 | 中文占比 | 下限 bytes/4 | 上界 bytes/3 | 中值 token |
|---|---|---|---|---|---|---|---|---|
| `experience/stv-experience-full-20260911.md` | 归档·经验全量快照 | 184,317 | 1,460 | 1,283 | 41.0% | 46,079 | 61,439 | **54,348** |
| `skills/novel-to-video/archive/SKILL-full-2026-09-12.md` | 归档·archive | 90,721 | 794 | 636 | 52.2% | 22,680 | 30,240 | **27,510** |
| `skills/script-to-video/archive/SKILL-full-2026-09-12.md` | 归档·archive | 70,246 | 817 | 661 | 45.9% | 17,562 | 23,415 | **20,979** |
| `experience/n2v-experience-full-20261007.md` | 归档·经验全量快照 | 29,266 | 196 | 170 | 46.7% | 7,317 | 9,755 | **8,756** |

### 1.4 经验仓库·其他（自述"不进必读层"）

| 文件 | 类型 | 字节 | 行数 | 非空行 | 中文占比 | 下限 bytes/4 | 上界 bytes/3 | 中值 token |
|---|---|---|---|---|---|---|---|---|
| `experience/MAINTENANCE.md` | 经验仓库·其他 | 55,296 | 489 | 442 | 44.5% | 13,824 | 18,432 | **16,441** |
| `experience/SYSTEM-REVIEW-2026-10-07.md` | 经验仓库·其他 | 24,517 | 335 | 252 | 43.6% | 6,129 | 8,172 | **7,278** |

### 1.5 非模型面（按类型汇总；单文件明细见 `cost-census.tsv`）

> 这些文件**不进模型上下文**（脚本/插件/包/文档），列出来是为了回答"仓库瘦身能省多少磁盘"，不是省 token。

| 类型 | 文件数 | 字节 | 中值 token |
|---|---|---|---|
| 脚本·chain | 77 | 618,794 | 166,717 |
| 文档·docs | 65 | 486,035 | 132,558 |
| 插件包·packages | 20 | 232,200 | 62,564 |
| 根目录·其他 | 19 | 230,335 | 61,937 |
| 插件·plugins | 15 | 222,072 | 59,736 |
| 工具·tools | 12 | 214,627 | 56,359 |
| 模板·templates | 1 | 53,430 | 13,638 |
| 分册·stages | 9 | 42,067 | 12,481 |
| 核心·SKILL.md | 1 | 8,128 | 2,430 |
| **合计** | **219** | **2,107,688** | **568,420** |

---

## 二、四场景合计表
### 2.1 主表（健康线 80,000 token/步）

> 场景 B 的「核心 3 件」在仓内**没有单一定义**：`_chk-skills-read.mjs` 的 `REPOS` 实际列了 **4 份共享库**（AGENT-CONVENTIONS / n2v-experience / stv-experience / user-profile，文件自身注释还写着"三个共享库"，属文档漂移）；而场景 C/D 的写法是「SKILL.md + _common + 两个经验必读层」共 4 件。故按三种合理读法各算一遍；**三者的超线判定完全相同**。
>
> 「含重复载入」列 = 三级读法要求 `skill` 工具输出**不算读全**（会被静默截断）⇒ 核心还要用 `read` 再读一遍，即 SKILL.md + AGENT-CONVENTIONS.md 实际被载入两次。

| 场景 | 内容 | 文件数 | 字节 | 中值 token | 占 80k | 剩余预算 token | 含重复载入 |
|---|---|---|---|---|---|---|---|
| **A** | n2v 新接一本书（阶段 0~1） | 6 | 55,690 | **16,859** | 21.1% | 63,141 | 24,469 (30.6%) |
| **B1** | n2v 做一集改编稿（阶段 3~4）·核心三件=SKILL+_common+用户画像 | 6 | 60,959 | **18,458** | 23.1% | 61,542 | 26,068 (32.6%) |
| **B2** | n2v 做一集改编稿（阶段 3~4）·核心三件=SKILL+_common+n2v经验 | 6 | 56,979 | **17,136** | 21.4% | 62,864 | 24,746 (30.9%) |
| **B3** | n2v 做一集改编稿（阶段 3~4）·核心四件（与 C/D 同款读法） | 7 | 63,139 | **18,966** | 23.7% | 61,034 | 26,576 (33.2%) |
| **C** | stv 出首尾帧（阶段 4） | 6 | 88,685 | **26,221** | 32.8% | 53,779 | 33,538 (41.9%) |
| **D** | stv 出视频（阶段 5） | 7 | 103,943 | **30,964** | 38.7% | 49,036 | 38,281 (47.9%) |

**排序**：D 30,964 > C 26,221 > B3 18,966 > B1 18,458 > B2 17,136 > A 16,859
**最大/最小 = 1.84×**（D vs A）

### 2.2 逐场景明细

**场景 A —— n2v 新接一本书（阶段 0~1）**（6 份，55,690 B，中值 **16,859 token** = 21.1% 的健康线）

| 文件 | 字节 | 行数 | 中值 token | 占本场景 |
|---|---|---|---|---|
| `skills/novel-to-video/SKILL.md` | 15,658 | 169 | 4,694 | 27.8% |
| `skills/_common/AGENT-CONVENTIONS.md` | 9,734 | 142 | 2,916 | 17.3% |
| `experience/n2v-experience.md` | 5,044 | 46 | 1,489 | 8.8% |
| `experience/stv-experience.md` | 6,160 | 56 | 1,830 | 10.9% |
| `experience/user-profile.md` | 9,024 | 77 | 2,811 | 16.7% |
| `skills/novel-to-video/stages/01-intake-read.md` | 10,070 | 80 | 3,119 | 18.5% |
| **合计** | **55,690** | **570** | **16,859** | 100% |

**场景 B1 —— n2v 做一集改编稿（阶段 3~4）·核心三件=SKILL+_common+用户画像**（6 份，60,959 B，中值 **18,458 token** = 23.1% 的健康线）

| 文件 | 字节 | 行数 | 中值 token | 占本场景 |
|---|---|---|---|---|
| `skills/novel-to-video/SKILL.md` | 15,658 | 169 | 4,694 | 25.4% |
| `skills/_common/AGENT-CONVENTIONS.md` | 9,734 | 142 | 2,916 | 15.8% |
| `experience/user-profile.md` | 9,024 | 77 | 2,811 | 15.2% |
| `skills/novel-to-video/stages/03-episodes.md` | 9,285 | 94 | 2,877 | 15.6% |
| `skills/novel-to-video/stages/04-to-production.md` | 5,449 | 52 | 1,646 | 8.9% |
| `experience/by-scene/n2v-handoff-ledger.md` | 11,809 | 70 | 3,514 | 19.0% |
| **合计** | **60,959** | **604** | **18,458** | 100% |

**场景 B2 —— n2v 做一集改编稿（阶段 3~4）·核心三件=SKILL+_common+n2v经验**（6 份，56,979 B，中值 **17,136 token** = 21.4% 的健康线）

| 文件 | 字节 | 行数 | 中值 token | 占本场景 |
|---|---|---|---|---|
| `skills/novel-to-video/SKILL.md` | 15,658 | 169 | 4,694 | 27.4% |
| `skills/_common/AGENT-CONVENTIONS.md` | 9,734 | 142 | 2,916 | 17.0% |
| `experience/n2v-experience.md` | 5,044 | 46 | 1,489 | 8.7% |
| `skills/novel-to-video/stages/03-episodes.md` | 9,285 | 94 | 2,877 | 16.8% |
| `skills/novel-to-video/stages/04-to-production.md` | 5,449 | 52 | 1,646 | 9.6% |
| `experience/by-scene/n2v-handoff-ledger.md` | 11,809 | 70 | 3,514 | 20.5% |
| **合计** | **56,979** | **573** | **17,136** | 100% |

**场景 B3 —— n2v 做一集改编稿（阶段 3~4）·核心四件（与 C/D 同款读法）**（7 份，63,139 B，中值 **18,966 token** = 23.7% 的健康线）

| 文件 | 字节 | 行数 | 中值 token | 占本场景 |
|---|---|---|---|---|
| `skills/novel-to-video/SKILL.md` | 15,658 | 169 | 4,694 | 24.7% |
| `skills/_common/AGENT-CONVENTIONS.md` | 9,734 | 142 | 2,916 | 15.4% |
| `experience/n2v-experience.md` | 5,044 | 46 | 1,489 | 7.9% |
| `experience/stv-experience.md` | 6,160 | 56 | 1,830 | 9.6% |
| `skills/novel-to-video/stages/03-episodes.md` | 9,285 | 94 | 2,877 | 15.2% |
| `skills/novel-to-video/stages/04-to-production.md` | 5,449 | 52 | 1,646 | 8.7% |
| `experience/by-scene/n2v-handoff-ledger.md` | 11,809 | 70 | 3,514 | 18.5% |
| **合计** | **63,139** | **629** | **18,966** | 100% |

**场景 C —— stv 出首尾帧（阶段 4）**（6 份，88,685 B，中值 **26,221 token** = 32.8% 的健康线）

| 文件 | 字节 | 行数 | 中值 token | 占本场景 |
|---|---|---|---|---|
| `skills/script-to-video/SKILL.md` | 14,705 | 163 | 4,401 | 16.8% |
| `skills/_common/AGENT-CONVENTIONS.md` | 9,734 | 142 | 2,916 | 11.1% |
| `experience/stv-experience.md` | 6,160 | 56 | 1,830 | 7.0% |
| `experience/n2v-experience.md` | 5,044 | 46 | 1,489 | 5.7% |
| `skills/script-to-video/stages/04-frames.md` | 14,518 | 154 | 4,207 | 16.0% |
| `experience/by-scene/anima-image.md` | 38,524 | 245 | 11,378 | 43.4% |
| **合计** | **88,685** | **806** | **26,221** | 100% |

**场景 D —— stv 出视频（阶段 5）**（7 份，103,943 B，中值 **30,964 token** = 38.7% 的健康线）

| 文件 | 字节 | 行数 | 中值 token | 占本场景 |
|---|---|---|---|---|
| `skills/script-to-video/SKILL.md` | 14,705 | 163 | 4,401 | 14.2% |
| `skills/_common/AGENT-CONVENTIONS.md` | 9,734 | 142 | 2,916 | 9.4% |
| `experience/stv-experience.md` | 6,160 | 56 | 1,830 | 5.9% |
| `experience/n2v-experience.md` | 5,044 | 46 | 1,489 | 4.8% |
| `skills/script-to-video/stages/05-video.md` | 8,333 | 110 | 2,432 | 7.9% |
| `experience/by-scene/h3-video.md` | 44,748 | 299 | 13,412 | 43.3% |
| `experience/by-scene/gpu-coordination.md` | 15,219 | 136 | 4,484 | 14.5% |
| **合计** | **103,943** | **952** | **30,964** | 100% |

### 2.3 把两个技能的所有分册都读一遍 = 多少 token

| 桶 | 份数 | 字节 | 中值 token | 占 80k |
|---|---|---|---|---|
| 核心层（2×SKILL.md + _common + 2×经验仓库 + 用户画像） | 6 | 60,325 | **18,141** | 22.7% |
| n2v 全部分册 `stages/01–08` | 8 | 95,541 | **28,771** | 36.0% |
| stv 全部分册 `stages/01–11` | 11 | 76,645 | **22,826** | 28.5% |
| experience/by-scene 全部 16 册 | 16 | 302,022 | **90,067** | 112.6% |
| **合计（两技能全读一遍）** | **41** | **534,533** | **159,805** | **2.00×** |

**极端变体**（再加上 2 份 archive 整本核心 + 2 份经验全量快照 + MAINTENANCE/SYSTEM-REVIEW）：
**295,117 token = 3.69× 健康线**（比全分册再 +135,312）。

**旁证：第三个技能 `aigc-publish`** = SKILL.md + 6 册 = 13,091 token（不在本次两个技能口径内）。

---

## 三、超线判定（硬锚点 8：每步输入 ≤80k）

### 3.1 结论：**四个场景（A/B/C/D）没有一个超过 80k**

实测最大是 **场景 D = 30,964 token = 健康线的 38.7%**，距 80k 还差 49,036 token；场景 C = 32.8%。
**若把 80k 误读成"字节"**，则场景 C（88,685 B = 110.9%）与场景 D（103,943 B = 129.9%）会**假性超线** —— 这正是本项目口径最容易被误判的一处：D 的**字节数 103,943 越过了 80,000，token 数只有 30,964**（约 1/3）。判超线必须用 token，不用字节。

### 3.2 真正越过 80k 的三条线（按严重度）

| 项 | token | 占 80k | 含义 |
|---|---|---|---|
| 两技能所有分册全读一遍 | **159,805** | 2.00× | **必超**：一次会话若真按"全读"执行（8 册 n2v + 11 册 stv + 16 册 by-scene + 6 份核心层 = 41 份），单是文件输入就是健康线的 2.00 倍；再叠加系统提示/工具输出与对话，必然撞硬锚点 8 的 150k 熔断线 |
| experience/by-scene 全读 | **90,067** | 112.6% | **已超**：光是经验分册就 112.6%（+10,067 token）；而 by-scene 正是"按动作取册"最常被取的一类 |
| n2v 分册全读 | **28,771** | 36.0% | 单技能分册全读约 1/3 条线，尚在安全区 —— 说明超线来自"册多 + 册大 + 全读"的叠加，不是单册过大 |

### 3.3 与 57k「demo 样板」的对照

硬锚点 8 记「demo 样板 57k/步」。本次实测：**场景 D 必读清单 30,964 token**，占样板一步的 54.3%（场景 C：46.0%）；反推 **固定开销（系统提示 + 工具表 + 对话与工具输出）≈ 57k − 必读清单 ≈ 26,036–40,141 token**。这意味着场景 D 只要再多取一册大分册（如 n2v 的 `08-tools-and-appendices` 7,147 或 stv 的 `10-tools-and-cost` 4,994）就会跨过 80k。
⇒ **健康线对"必读清单"的余量只有约 49,036 token（38.7% 已用掉）**：单次取册再加 1 册大分册即需重新评估。

---

## 四、长行密度问题（`experience/by-scene/*.md`）

> 判据：**每非空行 token** 越高 = 越像"一大段没结构"。可读性与可检索性都要求按小节切分；"一大段"还会让 `read` 的分段读取（offset/limit）失效 —— 只能整册读，成本直接等于整册 token。
> 参照：仓内模型面文件的中位密度见文末。

| 册（experience/by-scene/） | 字节 | 行数 | 非空行 | token | 每非空行 token | 每非空行字节 | 最长行字符(行号) |
|---|---|---|---|---|---|---|---|
| `pipeline-accounts.md` | 50,791 | 299 | 265 | **15,409** | 58.1 | 191.7 | 1,539 (L31) |
| `h3-video.md` | 44,748 | 299 | 251 | **13,412** | 53.4 | 178.3 | 760 (L70) |
| `ffmpeg-assemble.md` | 39,819 | 299 | 266 | **11,909** | 44.8 | 149.7 | 1,285 (L21) |
| `anima-image.md` | 38,524 | 245 | 203 | **11,378** | 56 | 189.8 | 999 (L67) |
| `handwritten-data.md` | 27,378 | 191 | 164 | **8,091** | 49.3 | 166.9 | 582 (L21) |
| `gates-and-wiring.md` | 18,328 | 159 | 147 | **5,496** | 37.4 | 124.7 | 115 (L20) |
| `gpu-coordination.md` | 15,219 | 136 | 126 | **4,484** | 35.6 | 120.8 | 134 (L125) |
| `encoding-paths.md` | 15,154 | 142 | 134 | **4,390** | 32.8 | 113.1 | 141 (L34) |
| `n2v-handoff-ledger.md` | 11,809 | 70 | 59 | **3,514** | 59.6 | 200.2 | 371 (L63) |
| `n2v-reading-intake.md` | 9,993 | 89 | 81 | **2,971** | 36.7 | 123.4 | 263 (L28) |
| `script-adapt.md` | 6,627 | 58 | 52 | **2,019** | 38.8 | 127.4 | 101 (L27) |
| `n2v-workbench-panel.md` | 5,828 | 41 | 37 | **1,719** | 46.5 | 157.5 | 343 (L18) |
| `n2v-experience-system.md` | 5,060 | 34 | 29 | **1,529** | 52.7 | 174.5 | 228 (L11) |
| `_reference.md` | 4,829 | 47 | 36 | **1,357** | 37.7 | 134.1 | 403 (L10) |
| `n2v-form-baseline.md` | 4,136 | 39 | 36 | **1,237** | 34.4 | 114.9 | 108 (L29) |
| `n2v-platform-publish.md` | 3,779 | 37 | 32 | **1,152** | 36 | 118.1 | 139 (L24) |
| **合计 16 册** | **302,022** | **2,185** | **1,918** | **90,067** | 47.0 | 157.5 | — |

**读数**：
- 最贵的 3 册：`pipeline-accounts.md` 15,409 token（每非空行 58.1）、`h3-video.md` 13,412 token（每非空行 53.4）、`ffmpeg-assemble.md` 11,909 token（每非空行 44.8）；这 3 册合计 40,730 token = 50.9% 的健康线。
- 密度最高（最"没结构"）的 3 册：`n2v-handoff-ledger.md` 59.6 token/行（最长单行 371 字符 @L63）、`pipeline-accounts.md` 58.1 token/行（最长单行 1,539 字符 @L31）、`anima-image.md` 56 token/行（最长单行 999 字符 @L67）。
- 最长单行出现在 pipeline-accounts.md：**1,539 个字符挤在一行**（L31）—— 这种行无法用 `offset/limit` 精确切读。
- `.bak` 里最长的册：`experience/by-scene/h3-video.md.bak-gen25-move137` 13,486 token（每非空行 49.8）。

---

## 五、可复现命令

```powershell
# 0) 取证脚本（写在目标仓之外，全程只读 n2v-kit）
#    统计 + 出本报告：D:\dsh\_audit-cost\cost-report.mjs
node D:\dsh\_audit-cost\cost-report.mjs > D:\dsh\_audit-cost\run.log 2>&1
Get-Content D:\dsh\_audit-cost\run.log            # 只回结论摘要（几行），不 dump 表

# 1) 逐文件明细（TSV，可直接用 Excel/脚本复核）
Get-Content D:\dsh\_audit-cost\cost-census.tsv | Select-Object -First 30

# 2) 单文件复核（任取一份，核对字节/行数/占比）
node -e "const fs=require('fs');const p='D:/dsh/n2v-kit/experience/by-scene/h3-video.md';const b=fs.readFileSync(p);const t=b.toString('utf8');const c=(t.match(/[\u3000-\u303F\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/g)||[]).length;console.log(p,b.length,'bytes',t.split('\n').length-1,'lines',c,'cjk')"

# 3) 行数真值（技能读全门禁，与 read 工具口径一致）
node D:\dsh\n2v-kit\chain\_chk-skills-read.mjs

# 4) 部署镜像对照（只列 md，不递归 dump 全树）
Get-ChildItem C:\Users\Administrator\.agents\skills\novel-to-video,C:\Users\Administrator\.agents\skills\script-to-video -Recurse -File -Include *.md |
  ForEach-Object { "{0,9}  {1}" -f $_.Length, $_.FullName }

# 5) 快照一致性：取证期间有没有别的进程在写这棵树（并发写入告警）
Get-ChildItem D:\dsh\n2v-kit\experience,D:\dsh\n2v-kit\skills -Recurse -File |
  Where-Object { $_.LastWriteTime -gt (Get-Date).AddHours(-3) } |
  ForEach-Object { "{0}  {1}" -f $_.LastWriteTime.ToString('MM-dd HH:mm'), $_.FullName }
```

---

## 附录 A：部署镜像 vs 源仓（为什么本报告以源仓数字为准）

A.1 场景涉及的核心文件：**镜像与源仓逐字节一致**（下表的字节/行数/token 完全相同）⇒ 上表的成本模型对运行时同样成立。

| 文件 | 源仓字节 | 镜像字节 | 源仓行数 | 镜像行数 | 中值 token |
|---|---|---|---|---|---|
| `skills/novel-to-video/SKILL.md` | 15,658 | 15,658 | 169 | 169 | 4,694 |
| `skills/script-to-video/SKILL.md` | 14,705 | 14,705 | 163 | 163 | 4,401 |
| `skills/_common/AGENT-CONVENTIONS.md` | 9,734 | 9,734 | 142 | 142 | 2,916 |

A.2 分册份数：`novel-to-video/stages/` 源仓 8 册 / 镜像 8 册（一致）；`script-to-video/stages/` 源仓 11 册 / 镜像 11 册（一致）。

A.3 经验仓库：运行时的必读层落点是 `D:\dsh\output\experience`（见 `chain/_chk-skills-read.mjs` 的 `REPOS`），**不是**仓内 `experience/`：

| 文件 | 源仓字节 | 落点字节 | 源仓行数 | 落点行数 | 中值 token |
|---|---|---|---|---|---|
| `experience/n2v-experience.md` | 5,044 | 5,044 | 46 | 46 | 1,489 |
| `experience/stv-experience.md` | 6,160 | 6,160 | 56 | 56 | 1,830 |
| `experience/user-profile.md` | 9,024 | 9,024 | 77 | 77 | 2,811 |
| `experience/MAINTENANCE.md` | 55,296 | 55,296 | 489 | 489 | 16,441 |
| `experience/SYSTEM-REVIEW-2026-10-07.md` | 24,517 | 24,517 | 335 | 335 | 7,278 |

A.4 ⚠️ **漂移与并发写入（会影响"仓库瘦身"结论，但不改变上面的场景数字）**：
- 落点 `by-scene/`：**16 份 `.md`**（源仓 16 份）。
- 落点 `by-scene/` 堆着 **19 份 `.bak`**（源仓 7 份）⇒ 备份只清在了源仓一侧、部署点没清（`sync.mjs` 不同步 `.bak`，属于"垃圾只在运行点累积"）。
- 🔴 **取证期间观测到并发写入**：快照时刻前 3 小时内，模型面文件有 **1 份**被写过（另有 64 份 `docs/`/`chain/` 脚手架文件同期变动，属其他作业的临时产物，不计）⇒ **源仓不是静止的**，别把本表的绝对数字当成永久事实，重新核账请重跑 §五 的命令。
  模型面变动清单（按 token 降序，最多列 8 份）：`experience/by-scene/script-adapt.md`（10-13 07:34Z）
- 落点 `experience/` 根目录另有 `MAINTENANCE.md.bak-gen25` 等备份；**本报告的场景数字均按源仓口径**（源仓是"瘦身"的对象）。

---

*本文件由 `D:\dsh\_audit-cost\cost-report.mjs` 生成；所有数字来自脚本实测，未手工编辑。*

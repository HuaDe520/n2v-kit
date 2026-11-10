# 门控成本实测 + 重估清单（2026-11-10）

> 触发：用户问「门控会不会浪费上下文」「加载 dsh-ops、DSH 更新后门控内容是否要重新评估」
> 结论先写：**门控总体是省的，但有 3 处真实浪费，且 dsh-ops 引入后有一类规则会整类失效，必须重估。**

---

## 1. 成本实测（本会话就是样本）

本会话 30 分钟内被 cost-gate 拦了 **3 次**（2× dispatch、1× recurse-dump）：

| 项 | 实测 |
|---|---|
| 单次 reason 长度 | **约 900–1,400 汉字**（固定脚手架 ≈ 340 字 + 坑条目 + 四问现场读数） |
| 单次成本 | ≈ **650–1,050 tokens**（中文约 1.3 字/token） |
| 本会话累计 | **≈ 2.5–3.5k tokens** |
| 单会话上限 | `maxDenies: 6` ⇒ 最坏 **≈ 4–6k tokens** |
| 拦下的动作值多少 | 递归目录树 dump / 整篇读大文件 / 重复派发：单次 **5k–30k tokens** |

⇒ **数学上划算**：拦一次 ≈ 1k，省 5–30k。但下面三处是纯亏：

1. **长 prompt 的 dispatch 拦截是负收益**（本会话第二次：我派发的 subagent prompt ≈1.5k 字，被 deny 后原样重发 ⇒ 白付 prompt + 1.3k 字门控文本）。
2. **重复教学**：reason 里整段引 `SKILL.md`「省 token 硬锚点」（约 700 字），而该节在技能里已经是必读、且抽成了 `_common/AGENT-CONVENTIONS.md §3` ⇒ 每命中一次就重讲一遍。
3. **现场读数每次重打**（活跃子代理数、可用内存）——本该一行。

### 改造建议（按收益排序）
| # | 改法 | 省 |
|---|---|---|
| 1 | reason 只回**三行**：`[gate:<id>] 一句判据 ｜ 一条更省做法 ｜ 长文见 AGENT-CONVENTIONS §3` | 每命中省 ~600 tokens |
| 2 | dispatch 门从 `deny` 改 `warn`（或仅当"可脚本化 + prompt > 800 字"才 deny） | 消除负收益样本 |
| 3 | 四问压成一行（`running=0 mem=18.4G`），"需自答"两问不进 reason | 每命中省 ~150 tokens |
| 4 | 每条规则带 `lastHitAt/lastStaleAt`，30 天没命中过的规则降级为 `parked`（已有 `pitfallsParked` 概念） | 减规则表体积与误报面 |
| 5 | 规则加 `env` 指纹（见 §2），不匹配时**不拦**，只记一条 stale 日志 | 防误拦 |

---

## 2. dsh-ops / DSH 更新后必须重估的部分

### 2.1 会整类失效的一类规则：按**工具名**匹配的坑

`dsh-ops` 的 `mode-standard` / `mode-ptc` 会**自动隐藏被替换的官方工具（read / glob / grep / Windows pwsh）**，改为发布自己的文件/shell 工具（README.zh.md "启用模式行会自动隐藏被替换的官方工具"）。

- cost-gate 的匹配键是 `tools: ["pwsh"] / ["read"] / ["write"] / ["edit"]`（见 `rules.json` 与 README「映射」节）。
- 一旦 dsh-ops 接管：**规则要么全不命中（漏拦），要么命中在语义不同的新实现上（误拦）**。
- 判别方法（每次升级后跑一次）：
  ```powershell
  # 1) 当前实际可调用的工具名
  #    会话内：cordis_inspect_query(Tool.listTools)
  #    会话外：dsh --profile web --dump-config | Select-String "id:"
  # 2) 规则里出现的工具名逐个对照，落盘 diff
  node D:\dsh\n2v-kit\plugins\cost-gate\_chk-toolnames.mjs   # 建议新增
  ```
- 本会话观察：工具表里仍是 `pwsh/read/write/edit`（官方语义，含 `[exit code: N]` 说明）⇒ 当前**未**被 OPS 接管；但 OPS 四个模式行默认开启，**下次重载后可能变**。

### 2.2 DSH 版本变动面
- session 格式（v4 → 更新）：本插件/门控若读 `session.v4.jsonl.zstd` 必须校验版本后缀；
- spill / 截断策略（`dsh-spill*`）：影响"整篇读"阈值，`contextBomb.minBytes` 类规则需要复测；
- 工具输出契约（行号、`limit/offset` 语义）：影响"整篇读"与"切片读"的判据。

### 2.3 建议的 env 指纹（写进 `rules.json` 与经验条目）
```json
{"env":{"dsh":"0.2.1-rc.2","toolImpl":"official|ops-standard|ops-ptc","plugins":"sha1(plugin ids)"}}
```
- `_chk-gate-rules.mjs` 增 3 项：
  1. 规则引用的每个工具名仍存在；
  2. `env.dsh` 与当前 `dsh --version` 一致，否则整条标记 `stale`（不删，不拦）；
  3. `verified` 必须带 `date + env`，缺一即报红。

---

## 3. 经验仓库同步重估（已有实证）

`:581` 三份经验文档引用了**已过期的版本号**（现行 `gate-v6.js` / `index-v16.js`）：

| 文件 | 行 | 引用 | 现状 |
|---|---|---|---|
| `experience/by-scene/gates-and-wiring.md` | 100, 114 | `gate-v5.js` | 已到 v6 |
| `experience/by-scene/n2v-handoff-ledger.md` | 99 | `index-v14.js` | 已到 v16 |
| `experience/by-scene/n2v-video-read.md` | 12, 56, 60 | `index-v14.js`（且称 live entry=v13） | 已到 v16 |

⇒ 经验条目一律加 `env:` 头与 `verified:` 日期；`_chk-exp-rules.mjs` 增"版本号存在性"检查（文件被重命名即报红），不匹配时**降级为线索**，不作为结论引用。

其他插件的重叠面（需要一次性核对，不是永久结论）：

| 插件 | 与门控/经验的重叠 | 处理 |
|---|---|---|
| `dsh-ops` | 工具实现替换（§2.1） | 加工具名存在性检查 |
| `@kenz1117/dsh-engram` | 已做会话摄取 + 用户画像注入 | **原话台账不要重复采集**：engram 管"跨项目偏好"，user-quotes 管"项目内逐字原话"，去重键 = digest，注入段二者只留一处（建议 engram 只留偏好，原话段归本插件） |
| `@linxin666/dsh-session-archive` | 归档/物理删除会动会话目录 | 台账先落盘；回填前 `inventory` 校验文件存在；删除前提示台账已覆盖 |
| `dsh-context` / `dsh-cost-meter` / `dsh-infinite-gen-5` | 上下文/成本读数 | 门控的"现场读数"可以复用它们的数字，别自己再算一遍 |
| `dsh-easyrewrite` / `dsh-prompt` | 改写 prompt 可能改到原话 | 明确：原话段落只由插件生成，任何改写插件必须跳过该段（给段名 `user-quotes` 加 no-rewrite 标记） |

---

## 4. AGENTS.md：要不要加（检索结论，2026-11）

一手事实：
- `agents.md` 已是事实标准（无必填字段，6 万+ 项目；2025-12 捐入 Linux Foundation AAIF），冲突规则「离被编辑文件最近者胜，用户聊天指令覆盖一切」。
- Claude Code 默认只在没有 `CLAUDE.md` 时才读 `AGENTS.md`；Cursor 合并父级、更具体优先；Codex 每层至多一个、总上限 32 KiB。
- 实证：仓库概览类内容对成功率**无益**（arXiv 2602.11988）；指令一多会塌（IFScale：500 条时最强模型 68%）。
- Anthropic 长任务 harness 的做法可直接借：`init.sh` + 进度文件 + JSON feature 列表 + 每轮先读进度/跑基础验证 + 收工必写进度。

⇒ **加，但只加"短契约"**，不写架构长文：
1. 根 `AGENTS.md` ≤200 行 / ≤32 KiB（超限门禁报红）；
2. 只写代码读不出来的东西（命令、边界、验证、约定差异），每条带一句"为什么"；
3. 命令必须可复制执行，紧跟验证命令；
4. 个人偏好进用户级，项目文件不含本机路径/凭据；
5. monorepo 每包一个，根只留跨包契约；
6. 每条带 owner + 复核日期；
7. 必须每次发生的动作 → 写进 `_run-gates.ps1`/pre-commit，而不是写进 AGENTS.md；
8. 与 `USER-VOICE.md` 分工：AGENTS.md 说"怎么做"，USER-VOICE 说"用户要什么"。

---

## 5. 一次性执行清单

- [ ] `_chk-gate-rules.mjs` 增：工具名存在性 / env 指纹 / stale 降级
- [ ] cost-gate reason 瘦身（三行制），dispatch 改 warn
- [ ] 现役 3 条在用的坑复测一遍（gate-v6 + 当前工具实现）
- [ ] 10 条 parked 坑：逐条标 `stale` 或 `re-verify`，不删
- [ ] 经验 22 篇加 `env/verified` 头；修 `gate-v5`/`index-v14` 三处引用
- [ ] AGENTS.md 模板 + 长度门禁
- [ ] 与 engram 划界（原话 vs 偏好），写入两处 README

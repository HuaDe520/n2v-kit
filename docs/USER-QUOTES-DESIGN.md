# 用户历代原话台账（user-quotes）· 插件设计 v1

> 状态：**设计稿（未实现）**｜2026-11-10｜面向 DSH `web` profile
> 一句话：把「用户说过的话」从会话日志里抽出来，按**项目**沉淀成只增不删的逐字台账，并用**可见性分层**保证新一代 agent 只拿到"用户的话"，拿不到上一代的判断与"独立评估"。

---

## 0. 为什么不是"让 agent 去翻历史会话"

| 现状 | 后果 |
|---|---|
| 交接每次新建会话（gen N+1），原话散在 N 份 `session.v4.jsonl.zstd` 里 | 每次收集都要重读，成本随代数线性增长；compaction 之后早期原话不可恢复 |
| 会话在 GUI 里分「已归档/未归档」，物理删除会真删 | 未归档会话不自动归档 ⇒ 列表越来越长；一旦物理删除，原话永久丢失 |
| 会话日志同时含 user / assistant / tool / 注入块 | 让 agent 自己翻 = 把上一代的推理、结论、"独立评估"一起喂进上下文 ⇒ **污染独立评估、传染错误框架** |
| 交接单承担了「用户原话」职责（见 §7） | 原话与「本代判断」混排，权威等级相同 ⇒ 接手方把上一代的判断当用户要求 |

结论：**采集与引用必须由插件做，不能让 agent 每次现翻**；翻日志这件事本身就该被机检预算。

---

## 1. 借用 DSH AgentTeams 的 super_agent 分层

DSH 团队模型里，captain（super agent）看得到全体成员的完整状态，worker 只拿到自己那份 brief；队长对外只交付**任务卡**，不把原始上下文倒给工人。本插件照搬成三层：

| 层 | 谁 | 看得到 | 产出 |
|---|---|---|---|
| L0 原始层 | 会话日志（只读真源） | — | 原始事件流 |
| L1 worker 层 | **当前代 agent** | 只有 `open`（用户逐字原话） | 干活 |
| L2 super 层 | 独立评估会话 / 用户本人（CLI） | `open + sealed` 全量 | **结论卡**（只写结论+证据指针，不含原话），回写为 `open` |

硬规则：
1. **worker 没有任何工具能读到 sealed 文本**（只有 `sealedCount`）。
2. super 层不替用户改写原话；它只能产"结论卡"。
3. 结论卡进 `open` 前必须由**用户**确认（面板勾选或 `/quote promote`）。

---

## 2. 数据模型

### 2.1 条目（一行一条 JSON，追加写）

```json
{"v":1,"id":"uq_g32_0142_9f3a1c2b","project":"高武万族我在模拟中飞升未来","gen":32,
 "sessionId":"session-fb5b4bda-...","seq":1421,"ts":"2026-10-07T09:12:31+08:00",
 "role":"user","text":"我读书时一直把它想象的是棕黄金黄的",
 "digest":"sha256:5c1e...","kind":"preference",
 "visibility":"open","tags":["配色"],
 "source":"live","env":{"dsh":"0.2.1-rc.2","tools":"ops-standard"}}
```

- `text` **逐字**，不做空白归一（只把 CRLF→LF）、不删 emoji、不改错别字；`digest` 用归一化副本算，用于去重。
- `kind`：`request | correction | decision | preference | evaluation | noise`
- `visibility`：`open | sealed`；`seal` 原因：`independent-eval | user-only | secret`
- `env` 指纹：DSH 版本 + 工具实现（official / dsh-ops-standard / ptc），用于日后判断"这条原话是在什么环境下说的"。

### 2.2 存放位置（关键：sealed 不在项目里）

```
<project>/.user-quotes/open.jsonl        # 可读、可 git、可给 agent
<project>/.user-quotes/index.json        # 增量游标 / 每会话 lastSeq / 代数映射
<project>/.user-quotes/config.json       # 标记词、预算、kind 规则
%DSH_HOME%/user-quotes/<slug>/sealed.jsonl   # 项目外，路径不写进任何 agent 可见文本
```

- open 文件里对被封存条目只留 **tombstone**：`{"id":"...","visibility":"sealed","text":null}`，保证顺序与计数，不泄漏内容。
- sealed 路径**不出现在工具返回、注入块、README 的 agent 可读段**。诚实说明：同机 agent 有 shell，「绝对看不见」做不到；本设计给的是**默认不可见 + 不知路径 + 不注入**，可选 `sealAtRest: aes-256-gcm`（密钥在 `%DSH_HOME%/.user-quotes.key`，0600）做静态加密。

---

## 3. 采集

### 3.1 实时（live）
- Host 插件挂 `agent/pre-step`（与 engram 同一切点）或 `ctx.on('session/event')`，只取 `type === "user/message"` 且**来源是真人**的事件。
- 必须过滤合成消息：技能目录、system-reminder、记忆块、`/` 命令回显、tool-injected user message。判据：事件带 `origin/source=user` 或文本不以已知合成前缀开头（复用 engram 已验证的启发式，见其 `isSyntheticUserMessage` 一族）。
- 每次追加后写 `index.json` 的 `lastSeq`，保证重启/换代不重不漏。

### 3.2 回填（backfill）
- 真源：`%DSH_HOME%/sessions/<cwd-slug>/session-*/session.v4.jsonl.zstd`（Node ≥22 有 `zlib.zstdDecompress`）。
- 会话清单来源优先级：① `.user-quotes/index.json` 记录的 id ② `D:\dsh\n2v-projects\.project-sessions.json` 的 `history[]` ③ 扫 cwd-slug 目录。
- **不依赖 GUI 归档状态**：按 session id 直读 ⇒ 未归档/已归档都一样。这正是"交接到未归档会话"不会影响台账的原因。
- 幂等：`digest` 去重 + `lastSeq` 增量；同一会话重跑只补新行。

### 3.3 封存（seal）——三种入口，一条出口
| 入口 | 规则 |
|---|---|
| 标记词 | 用户消息含 `[独立评估]` / `[SEAL]` / `[仅存档]` ⇒ 该条起 sealed；`[解除]` / `[OPEN]` ⇒ 回 open |
| 面板 | 用户在面板上点"封存/解封"（唯一能解封的地方） |
| CLI | `node plugins/user-quotes/cli.mjs seal --id uq_... --reason independent-eval` |

**没有 agent 工具能解封**；agent 也无法写入 `kind:"evaluation"` 之外的新条目（插件只从用户消息采集）。

---

## 4. 对外接口（agent 侧只开一个工具）

`user_quotes(op, ...)`

| op | 参数 | 返回 |
|---|---|---|
| `list` | `since? gen? tag? kind? limit≤40 afterId?` | `{items:[{id,gen,ts,kind,tags,text}], sealedCount, nextCursor}` |
| `search` | `q`（子串，open only） | 同上 |
| `stats` | — | 每代条数、kind 分布、缺口（哪些代没采到） |
| `backfill` | `dryRun?` | `{scanned, added, skipped, sessions}` |

- 硬上限：单次返回 ≤40 条 / ≤6,000 字，超了给 cursor。
- 工具描述里写死：**逐字原话，不得改写/概括**；`sealedCount>0` 只表示"你看不到的部分存在"，**不得推测其内容**。

---

## 5. 注入（跨代不漂移的关键）

每次组装 system prompt 时插一段 `user-quotes` 段，预算 `maxEntries: 8 / maxChars: 1200`，选条策略：最近 4 条 + 全部 `correction`/`preference`，按代排序。

```markdown
## 用户历代原话（逐字 · open）
> 下面是用户自己说过的话，不是上一代的总结。改写会被当作篡改。
- [G32 2026-10-07] 「我说下下来看是指视频,重构指的是整个技能链条及配套产物」
- [G31 2026-10-06] 「我读书时一直把它想象的是棕黄金黄的」
（另有 3 条 sealed 未注入；不要猜内容，也不要当成"没有要求"。）
```

要点：
- 只放原话，**不放任何 agent 写的摘要**；
- 与 `AGENTS.md` 的分工：AGENTS.md 放"命令/边界/验证"，原话段只放"用户要什么"；
- 预算超了先砍旧的 `request`，`preference`/`correction` 最后砍。

---

## 6. super 层

`cli.mjs super --project <名> --since gen30`

1. 输出跨代视图（open + sealed，带 gen/时间轴）；
2. 交互式让用户写/确认**结论卡**：
   ```json
   {"kind":"evaluation","visibility":"open","text":"结论：…（证据：uq_g31_0031, uq_g30_0119）"}
   ```
3. 结论卡不含原话、不含上一代推理，只留"结论 + 指针"。

若要给 agent 调用：仅注册进**专用 preset**（`user-quotes-supervisor`）的工具白名单，普通会话的工具表里没有 `user_quotes_super`。这就是 super_agent 的落点：**能力按会话授予，不按提示词约束**。

---

## 7. 与交接单的关系（治"传递错误思维"）

现状（实物：`n2v-projects/高武万族…/00-HANDOFF.md`，26KB；`00-DECISIONS.md` 64KB；`00-HANDOFF-archive.md` 680KB）把四种权威等级不同的东西混在一起：

| 层 | 例 | 现在 | 应该 |
|---|---|---|---|
| 用户逐字原话 | 「我读书时一直把它想象的是棕黄金黄的」 | 抄在 §零 | **由台账维护**，交接单只引用 id |
| 本代实测事实 | 「字幕 12.1 条/分钟 vs 38.2」 | 表格 | 留，但每条带复验命令 |
| 本代判断/优先级 | 「工作重心：技能链 + 对标改节奏」 | 写在"接手顺序"第 4 步（等同指令） | 降级为 `NEXT-ORDER.md`，标注"建议，可推翻" |
| 上一代的教训叙事 | 「上一代把'不做了'读成停产」 | 正文 | 留，但标 `已推翻/已证实` 状态 |

插件落地后，交接单拆成 4 个文件：`USER-VOICE.md`（台账生成，只读）、`FACTS.md`、`HYPOTHESES.md`（status: proposed/under-test/refuted）、`NEXT-ORDER.md`（建议）。`00-HANDOFF.md` 只留"接手 10 分钟清单"。

---

## 8. 文件与安装

```
D:\dsh\n2v-kit\plugins\user-quotes\        # 活侧（作者改这里）
  package.json  index.js  schema.mjs  store.mjs  backfill.mjs
  inject.mjs    cli.mjs   client.js   locale\{zh,en}.json  icon.svg
  README.md     _chk-quotes.mjs
D:\dsh\n2v-kit\packages\n2v-kit\plugins\user-quotes\   # 镜像（sync.mjs 同步）
```

- `packages/n2v-kit/package.json` 的 `exports` 加 `./plugins/user-quotes/index.js`；
- `packages/n2v-kit/cordis.patch.yml` 加一行：
  `- id: user-quotes` / `name: '@dsh-local/user-quotes/index.js'`（或 `@dsh-local/n2v-kit/plugins/user-quotes/index.js`，按实际解析路径）
- 静态插件 ⇒ **改行/新行需重启 DSH**；规则文件（config.json）走 TTL 重读，改规则不必重启。

## 9. 门禁 `_chk-quotes.mjs`（挂进 `_run-gates.ps1`）

1. open 文件里任意条目文本与 sealed 任一条目文本全等 ⇒ FAIL（泄漏）
2. schema 合法、`id`/`digest` 唯一、`ts` 单调、`gen` 与 index 一致
3. 注入块 ≤ 预算且只含 open
4. 抽样 5 条回真实会话日志核对"逐字一致"（防改写/防丢字）
5. 项目目录下任何文件不得出现 sealed 路径字符串

## 10. 分期

| 期 | 内容 | 验收 |
|---|---|---|
| P1 | 采集 + 台账 + `list/stats/backfill` | 高武项目回填出全部代用户消息，重跑 added=0 |
| P2 | 注入段 + 预算 | 新会话 system prompt 里出现原话段，≤1200 字 |
| P3 | 面板 + 封存/解封 | 面板封存后 agent 工具与注入都看不到 |
| P4 | super 视图 + 结论卡 + 交接单分层 + 门禁 | `_chk-quotes` 全绿；`USER-VOICE.md` 由台账生成 |

## 11. 已知取舍

- 同机 shell 可绕过 ⇒ 只做"默认不可见 + 路径不外泄 + 可选加密"，不做宣称绝对隔离。
- 用户消息含代码/长贴 ⇒ 台账会大；`kind=noise` 规则 + 单条 8KB 截断（原文另存附件指针）。
- 跨项目共享偏好（如"别抢我键鼠"）不下沉到项目台账，仍归 engram/用户画像，避免双写。

### 12.1 收尾（2026-11-10 晚）

- 新增 `selftest.mjs`（18 项，含工具层 fake-ctx 执行与真实项目只读回填）：ALL PASS。
- 新增 super 结论卡：`cli.mjs promote --scope --evidence --text`，拒绝无证据与复述 sealed。
- 新增缓存守护：`_chk-quotes` 第⑦项（口径卡 24h 变更 >3 次报错），`writeAgentsBlock` 记 `agentsHistory`。
- 实测：高武项目门禁 ①~⑦ 全绿（open 107 / sealed 0）；selftest 在 bundle 目录下 ALL PASS。
- 平台限制：新 cordis 行需重启 DSH 才挂载；工具层已用 fake ctx 验证 `register/execute` 可跑。
- 未做（明确非本期目标）：Web 面板（P3）；交接指令里指向台账的一行（需改 n2v-tools，另开窗口）。

### 12.2 分类（2026-11-10）

- 新增 `profiles.mjs`：`n2v`（长篇，1400 字/20 行）、`s2v`（短篇，900 字/12 行）、`generic`（兜底 1200 字/15 行）。
- 内核去领域化：`core.scopesOf(text, dict)` 接受词表；`backfill({profile})` 记录 `entry.profile`；`inject.buildBlock({profile})` 取预算。
- 判定：路径前缀（n2v-projects / s2v-projects、%DSH_HOME%\stv-projects）→ 预设；`--kind`/`scope` 可覆盖。
- 自测新增 7 条分类断言（词表互不串味、s2v 预算小于 n2v、三种路径判定）。

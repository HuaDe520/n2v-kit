# @dsh-local/cost-gate —— 省 token 门控插件 · 操作手册

> 2026-09-13 gen18 建（任务 17.5→17.6）。**它是静态插件**：行写在
> `%DSH_HOME%\profiles\web\cordis.patch.yml` 的 `insert` 列表里，**随 DSH 启动自动挂载**，重启长效。
> 目的：把「已经写进技能/经验、但仍然会被再踩」的约定**焊到动作上** —— 靠机制，不靠记性。

## 一道插件，四道门

| 门 | 什么时候出现 | 拦什么 | 决策 |
|---|---|---|---|
| ① **dispatch** | 派 `subagent` / `subagent_fork` 前 | 不拦工具，而是**先把 9 条省 token 硬锚点怼到眼前**（正文运行时从技能 `SKILL.md` 读），附派发前四问的**现场读数**：③ 活跃子代理数、④ 可用内存 | deny 一次（90 秒窗口 / 单会话上限 6 次） |
| ② **context** | `read` **整篇**读一个大文件前（**带 `limit`/`offset` 的切片读不算**） | 超过阈值（默认 32KB）或命中归档/生成物名单（`workbench.html`、`SKILL-full-*.md`、`*-experience-full-*.md`） | deny 一次，给三条更省的路 |
| ③ **pitfall** | 命令文本或文件内容命中**已实证**的已知坑 | 见下表（每条都带"哪次实测的"） | deny 一次，直接给修法 |
| ④ **branch** | `write` / `edit` 某分支产物，而**本会话还没读过管它的那一册** | 点名**该读的那一两册**并给出现成命令 | **deny**（2026-09-13 19 代开工时从 warn 翻成真拦） |

**门④ 的覆盖面**（2026-09-13 gen18 补齐并声明化）：**18 条映射**，把磁盘上**全部 30 本手册**逐本声明了归属 ——
`branch` 18 本（动作触发）／ `receipt` 3 本（必读层三份走 `_chk-skills-read.mjs` 行数回执）／
`read` 1 本（全量存档走读侧拦）／ `other` 1 本（stv 成本册由门① 覆盖）／ `noTrigger` 7 本（**写明为什么没有机械触发点**，如面板册会打断人机交付流程）。
⚠️ 这份声明**是机检的**：`_chk-gate-rules.mjs` 会枚举磁盘逐本核对，**少声明一本就报红** ⇒ 以后新增手册必须先决定它的门，不可能悄悄裸奔。

**四条共同准则（别改坏）**：① **只拦一次**，且 reason 里写明「原样重发即通过」—— 不死循环、不需要用户点任何东西；
② **下游优先**：先 `await next()`，别人已经拒了就不重复消费自己的窗口；③ **fail-open**：读数/规则读不到就放行（门控绝不能因为自己的故障卡住生产）；
④ **判据必须实证**：`rules.json` 每条坑都带 `verified`，没实证的不许进（误报多的门禁会被学会忽略 = 等于没有）。

## 现在这十条坑规则（都在 `rules.json`，每条带实证）

| id | 坑 | 实证 |
|---|---|---|
| `ps1-no-bom-nonascii` | 编辑器写的是 UTF-8 **无 BOM**，`.ps1` 含中文 ⇒ PS 5.1 解析直接失败 | 实测 exit=1（引号被撕裂）；带 BOM ⇒ 正常 |
| `bom-set-content` | `Set-Content/Add-Content -Encoding UTF8` ⇒ 写出 BOM ⇒ Node `JSON.parse` 报错 | 实测前 3 字节 `EF BB BF` |
| `python-inline-nonascii` | `python -c` 带中文/emoji ⇒ 乱码甚至 `UnicodeEncodeError` 崩 | 实测三种情形 |
| `getcontent-count` | `Get-Content … .Count` 数行数**严重少算** | 实测 100 vs 真值 183（少 45%） |
| `recurse-dump` | `-Recurse` + `Format-Table/List` 不落盘 ⇒ 目录树 dump 进上下文 | 硬锚点 6 原文口径 |
| `url-pathname-encoding` | `new URL(import.meta.url).pathname` 当路径 ⇒ 中文被百分号编码，**产物落进假目录** | 实测 `%E9%AB%98…`，`existsSync` = false |
| `cmd-must-be-crlf-ascii` | `.cmd` 必须 **CRLF + 纯 ASCII** | 经验第 39 条原记录（本代未复测） |
| `stop-process-selfmatch` | `Stop-Process` 按 `CommandLine -match` 找进程 ⇒ **把自己杀掉** | 经验第 39 条原记录（退出码 4294967295；未复测，复测会真杀进程） |
| `vid-batch-timeout` | 跑 `_vid-batch.mjs` 没设 `VID_TIMEOUT_S` ⇒ **客户端 30 分钟报 FAIL，服务端其实还在跑**（会被误判成失败去重试、白烧 GPU） | 经验第 81 条（判据在**源码层可核**：默认 1800s） |
| `ffmpeg-volume-compound` | `volume` 滤镜**复合表达式静默失效**（`1-(…)` 整体取反 / `not(…)`） | 经验第 69 条（两代人都栽在这；不报错、只是结果不对） |

⚠️ **还有一份 `notGateable` 清单（7 条）**：明确写出「哪些已录坑**故意不做成门控**、为什么」（要人眼看图 / 要听音频 / 要真打接口 / 是写门禁时的判据）。
**列出来是为了防止误以为全覆盖** —— 那 7 条仍靠分册必读与专门门禁（`_chk-*.mjs`）兜。

## 怎么开关

**改 `rules.json` 不必重启 DSH**（插件按 TTL 15 秒重读，默认）。

```jsonc
// rules.json
"dispatch": {
  "tools": ["subagent", "subagent_fork", "workflow", "ralph"],  // 门① 认哪些工具（含锚点 4 禁的扇出路径）
  "quietMs": 90000, "maxDenies": 6, "minFreeGb": 6             // 窗口 / 单会话上限 / ④ 内存阈值
},
"contextBomb": {
  "enabled": true, "minBytes": 32768,                       // 关掉门② / 调阈值
  "namePatterns":  ["^workbench\\.html$", "…"],              // 生成物/归档：永不需要 stat，一律算炸弹
  "heavyNames": { "minBytes": 32768, "patterns": ["^project\\.json$", "…"] }
                                                             // 重型账本名：**能测到大小按 minBytes 判；测不到就拦一次**
},
"branches":    { "enabled": true, "mode": "deny", "quietMs": 3600000 },  // 真拦；改 "warn" 就只提醒不拦
"pitfalls":    [ /* 留空数组 = 门③不生效 */ ]
```

**优先级**：环境变量（设了才生效，用于临时急用/一键关） > `rules.json` > 内置默认。
⇒ **想改工具集/窗口/阈值，改 `rules.json` 即可，不必重启**；环境变量只在临时应急时用。

### ⚠️ 门② 的已知盲区（实测，别以为是全覆盖）

`ctx.fs.resolve()` 对**相对路径**是按**进程 cwd** 解析的（本机实测 = `D:\dsh\script-to-video-ui`，**不是会话工作区**）
⇒ 相对路径读大文件时**拿不到 size**。已用两条判据兜：① `namePatterns`（不需要 stat）② `heavyNames`（测不到大小就拦）。
其余情况**fail-open 漏掉 —— 但不误报**。想让你的项目重文件也被覆盖，把文件名加进 `heavyNames.patterns` 即可（改完 15 秒生效）。

**环境变量**（设了才生效、且**压过 rules.json**；改了要**重启 DSH**，所以只用于临时急用）：
`COST_GATE_DISABLE=1` 全关 ／ `COST_GATE_GATES=dispatch,context,pitfall,branch`（去掉哪个关哪个）／
`COST_GATE_MODE=deny|ask|warn|off`（只影响 dispatch 门）／ `COST_GATE_TOOLS` ／ `COST_GATE_QUIET_MS` ／
`COST_GATE_MAX_DENIES` ／ `COST_GATE_MIN_FREE_GB` ／ `COST_GATE_RULES_TTL_MS` ／ `COST_GATE_MOUNT_REPORT`（自报落点，单测用）。

## 怎么加一条坑规则 / 一条映射

坑（只加**能被机器精确匹配**的；判据不精确的宁可不放）：

```jsonc
{
  "id": "短横线-id", "title": "一句话坑名",
  "rule": "101", "source": "by-scene/handwritten-data.md（第 101 条）",
  "verified": "哪次实测的、怎么复现的（没有这条不许进）",
  "tools": ["pwsh"],                       // 或 write / edit / read …
  "match": "正则",                          // 文本面：command/content/new_string…
  "pathMatch": "正则", "textMatch": "正则", "allMatch": ["必须都命中"], "notMatch": "命中就放行"
}
```

映射（动作路径 → 该读哪一册；`where` 取 `roots` 里的键）：

```jsonc
{ "key": "assets", "where": "n2v", "manual": "stages/02-assets.md",
  "tools": ["write", "edit"], "pathMatch": "/assets/", "why": "为什么是这一册（会原样打给 agent 看）" }
```

⚠️ 加完**必须跑** `node <项目>/_chk-gate-rules.mjs` —— 它会查：JSON 严格可解析 ／ 每条坑有 `verified` ／
**引用的经验规则号在册子里真的存在** ／ **每条映射指向的那一册在磁盘上真的存在**。
（插件自己也会在载入时 `stat` 每册，不在磁盘上就**停用该映射并告警** —— 但那是兜底，别只靠它。）

## 怎么确认「它真在跑」（而不是"以为在跑"）

**一条命令**：`node <项目>/_chk-costgate-mount.mjs` —— 未上线会明确告诉你"还没重启"，上线了才 ✅。它查：

1. **挂载自报** `last-mount.json`（本目录）：版本号 / 四道门 / 读到的坑条数 / branch 模式 / 被停用的映射；
   ⚠️ **还必须验"写它的进程还活着"** —— 单测进程也会往这个机制里写自报（本机制**真被这一手骗过一次**：
   单测的异步写入抢在清理之后落地，留下一份"四道门已上线"的假自报）。所以自报里记了 `pid`，验收要 `kill(pid,0)` 验活。
   （单测现在用 `COST_GATE_MOUNT_REPORT` 把自报指到临时目录，正常运行时不用管这个变量。）
2. 控制台会打一行：`[cost-gate] mounted v4 gates=[…] mode=… ／ context炸弹阈值=… ／ pitfalls=N条 ／ branch=…`。
3. 每次拦截也会打一行：`[cost-gate] GATE <门名> … session=… `。

## 什么时候必须重启 DSH

| 改了什么 | 要不要重启 |
|---|---|
| `cordis.patch.yml` 的**组合行**（加/删行） | ❌ 不必（本 profile `patchReload=live`，秒级热重组） |
| `rules.json`（阈值 / 坑 / 映射 / branch 模式） | ❌ 不必（TTL 15 秒重读） |
| **本目录的 `index.js`（插件代码）** | ✅ **必须** —— 实测：热重组**只重组组合行，不会重新 import 本地包代码** |

## 文件清单

| 文件 | 作用 |
|---|---|
| `index.js` | 插件主体（四道门都在 `tools/pre-execute` 这一个监听器里） |
| `rules.json` | 规则数据：阈值 / 坑名单 / `路径→该读哪一册` 映射（**单一数据源，改它不用重启**） |
| `last-mount.json` | 挂载自报（自动生成）：证明"这一版真的挂上了、规则真的读到了" |
| `index.js.v1-bak-*` / `v2-bak-*` | 历史版本备份（v1=只有 dispatch 门；v2=v1+④读数校准） |

## 相关门禁与记档

- `node <项目>/_chk-gate-rules.mjs` —— 规则数据完整性（31/31）
- `node <项目>/_t-costgate-selftest.mjs` —— 插件四道门单测（52/52，桩 ctx 驱动真实代码 + 真实 `SKILL.md` + 真实 `rules.json`）
- 经验规则 **102 / 103 / 104**（`by-scene/handwritten-data.md`）、**109**（`by-scene/pipeline-accounts.md`；原 105，因与 gen17 撞号已按 `MAINTENANCE.md` §3.5 让号）
- 交接单：项目 `00-HANDOFF.md` 的「十一 / 十二」两节 + `00-HANDOFF-17.5-插件门控.md`

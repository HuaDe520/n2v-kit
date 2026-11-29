# palace/ —— 技能宫殿索引（P1/P2）

> 参照 `dsh-engram` 的「记忆宫殿」信息架构，但**不依赖插件、不搬正文**：
> 文件仍是唯一真相，这里只生成「宫.房#桩位 + 门牌 + 日期 + 锚点」索引与路线。

## 当前状态

- **P1 完成**：3 宫（stv / n2v / shared）、16 房、**201 桩**（2026-10-19 新增跨代报告归属场景后）；0 撞位、0 重门牌；
  日期：内联 112（day/month/year）+ git 文件日期兜底 88 ⇒ unknown 0。
- **P2 完成**：`_exp-for2.mjs` 路线播放器 + `_chk-palace.mjs` 门禁 + `palace-diff.mjs`；
  与旧 `_exp-for.mjs` **16/16 房逐字节等价**。
- **P3 未做**：必读层改生成、`MAINTENANCE.md` 瘦身、`.bak` 退场、engram 语义桥。

## 用法

```bash
cd D:/dsh/n2v-kit/palace

node build-palace.mjs           # 生成 index.json + REPORT.md
node build-palace.mjs --check   # 只读校验（门禁用）
node _chk-palace.mjs            # 宫殿门禁（坐标/门牌/锚点/路线/日期）
node _exp-for2.mjs --list       # 列 17 条路线
node _exp-for2.mjs stv.h3-video # 按路线打印停靠桩 + 门禁
node _exp-for2.mjs --compat h3-video   # 兼容模式：逐字节复刻旧 _exp-for.mjs
node palace-diff.mjs            # 等价性验证（16/16）
```

## agent 工具（2026-10-19）

| 工具 | 动作 | 说明 |
|---|---|---|
| `n2v_palace` | `status` / `check` / `rebuild` / `routes` / `play` / `search` | 经 manager 8890（`/api/palace*`）：`check` 专抓"改了分册没重建索引"，`rebuild` 才写 `index.json`+`REPORT.md`；`play` 按路线打印停靠桩+门禁 |
| `n2v_prefs` | `status` / `list` / `add` / `inject` / `due` | 偏好三处一次性维护：`add` = 新真源 `prefs/user/*.md` + 镜像 `user-profile.md` + 重建 `prefs-inject.md` |
| `n2v_check` | `gates` / `list` | 跑项目门禁时**顺带核**宫殿索引与偏好注入新鲜度（双份漂移进交付门禁） |

🔴 双份纪律：**分册正文是唯一真相**；`index.json` 由脚本生成、禁止手改；改过 `by-scene/` 正文后必须
`n2v_palace action=rebuild`（或 `node build-palace.mjs`）。新增偏好必须 `n2v_prefs action=add`——
`addRecord` 本身不重建注入，手写会留下"真源新、注入旧"的漂移。

**漂移检测覆盖面（2026-10-19 补齐）**：`checkIndex` 除"源文件哈希/桩数"外，现在还查
① **索引多出房**（删册后旧索引残留，原来会假绿）；② **路线签名**（必读层 §二 或房集合变化，
原来改了路线不重建也不报）。manager 的偏好 `add` / `review` / `confirm` 三条写路径也会**自动重建注入**。

## 结构约定

| 概念 | 实现 |
|---|---|
| 宫 | `stv` / `n2v` / `shared`（共享房） |
| 房 | 一册分册（`by-scene/*.md`），房间类型 `numbered` / `scenes` / `lookup` |
| 桩 | 一条规则/场景，坐标 `宫.房#序号`，正文仍在原 md |
| 门牌 | `placard`：唯一 + 日期后缀（内联日期才加；文件日期不加） |
| 路线 | 必读层 §二 表格 → 动作 → 有序停靠 + 门禁（17 条） |
| 锚点 | `line` + 内容哈希（`anchor`）+ 源文件哈希（`sourceHash`） |

## 纪律

- **index.json 由脚本生成，禁止手改**；正文改动后跑 `node build-palace.mjs`，门禁会报 `源文件已变，需重建索引`。
- **不改 by-scene 正文**：本目录只读经验仓库。
- 共享房 `script-adapt` 标 `shared: true`；查表房 `_reference` 标 `lookup`，允许 0 桩。
- 日期兜底口径：内联日期优先；没有则用 `git -C n2v-kit log -1 --format=%as -- experience/by-scene/<房>.md`，失败回退 mtime；`datePrecision=file` 只用于排序/评分，不冒充规则日期。

## 门禁基线

现有门禁的绿/红清单与原因见 [`GATE-BASELINE.md`](./GATE-BASELINE.md)。
知识层门禁全绿；5 个项目遗留红（工作台陈旧 / 资产 manifest 缺失 / 驱动断线 / 插件挂载自报 / profile 挂载行）
与宫殿改造无因果关系，均不读 `n2v-kit/palace/`。

## 与 engram 的关系

engram 只作为**可选的语义召回层**：存「摘要 + 锚点」，不存正文、不做真相源、不进 user 注入层。
落地时按 `PALACE-REFACTOR.md` §4 的三层命名空间隔离 n2v 与非 n2v。

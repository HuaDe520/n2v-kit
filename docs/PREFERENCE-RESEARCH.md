# 偏好维护调研（2026-10-19，子代理只读）

> 问题：技能宫殿为什么不维护用户偏好？已装 AGI/记忆插件里有没有更好的具体做法？
> 结论：有。首选不是照搬 engram 的 SQLite，而是「结构化记录 + Markdown 作为存储格式 + 生成索引」，
> 只让模型写派生判据，**原话永远由代码逐字保存**。

## 1. engram 的偏好模型（`@kenz1117/dsh-engram/lib/index.js`）

- **两层**：手写 curated `profile_blocks`（版本表 + 乐观锁，`saveProfileBlock` 6939-6963；rollback 追加新版本，不改历史）
  + 派生 nodes（kind/importance/confidence/status，按 `importance DESC, confidence DESC` 注入）。
- **注入预算**：user scope 的 curated 先注入并扣预算（10640-10653）；派生条目按 160×0.9^i 截断，
  1024 token 上限、CJK 1.5 tok/字（10573-10616、10533）；溢出降级为 40 字索引行。
- **生命周期**：保存默认 importance/confidence=.5；LLM 抽取只有 .3-.4；命中 +0.05、失败 −0.1；
  SM-2 复习（5861-5889）；**有复习排期的条目不参与衰减**（6394-6395）。
- **取代/矛盾**：更新不原地改，旧条归档 + `nodes_revisions` + `supersedes` 边（6771-6795）；
  facts 有 `valid_at/invalid_at/replaced_by` 时间窗（6051-6056）；矛盾只写候选边，不覆盖（6072）。
- **来源/作用域**：每行带 source session/turn + op_log；user.db 跟人、project-<hash>.db 跟仓库（README:62）。
- **比不上 user-profile.md 的地方**：engram 缺逐字原话、判据/反例、零 LLM 写入路径。

## 2. 其他插件的可复用机制

- **lingshu / @furongjun1999/dsh-memory**：实测抽取式记忆逐字保留 18–45%、引用链 0–2%；
  原文路线 97.7–100%，写入 0.011s 零 LLM（README:246-252）。node 文件 = frontmatter + body，
  `content_hash` 只覆盖 body（nodefile.py:305-334）→ 元数据改动不破坏锚点。CCG 六槽 + 名实门
  （每个值必须是原文子串，E041）。遗忘只走显式 `cg(op=forget)`，不静默驱逐。
- **hindsight**：bank per repo；retainTags 打 provenance（README:952-1020）。
- **billion-context**：压缩可逆，只压派生摘要、不压原话（README:75-100）。
- **cross-sync**：镜像单向只读，分叉进 `conflicts/`，绝不覆盖（index.js:1-25）。
- **better-sidebar**：UI 写操作带 revision，冲突 409（src/index.ts:236-247）。

## 3. 方案比较

| 方案 | 问题 |
|---|---|
| (a) user-profile.md 为真 + 索引/UI | 今天就能做；但缺 status/supersede/review，自由文本解析脆 |
| (b) engram 偏好房为真 | 调度/注入免费；但真相在 SQLite（不可 diff、checkIndex 无法哈希）、9 槽房、可能静默衰减；两份真源会漂移 |
| (c) preferences.json + md 镜像 | 字段全；但 JSON 为真 + 镜像会重新引入漂移 |
| **(c′)** 结构化记录，**Markdown 即存储** | 单真源、可 review、可哈希、逐字原话；索引由 build 生成 |

## 4. 建议的 schema 与循环（下一步）

文件：`output/experience/prefs/<user|project>/pref-<YYYYMMDD>-<slug>.md`

```yaml
id, quote (逐字，禁止模型改写), date, date_precision, project, scope,
kind (style|audio|timing|workflow|redline|account),
status (provisional|confirmed|superseded|refuted),
importance 0-1, confidence 0-1,
applies_when[], not_applicable[], criterion (可压缩派生),
supersedes[], superseded_by, contradicts[],
source{session,turn,msg_sha}, anchor{sha256(body)},
review{next_at,ease,reps}, inject_priority
```

循环：capture（零 LLM，原话子串门禁）→ date/placard（唯一、带日期）→ scope（人/仓库）→
supersede（新记录 + 旧 status=superseded，不原地改）→ review/decay（SM-2；有复习排期不衰减，只降 confidence）
→ inject（生成 `prefs-inject.md`：仅 user+confirmed，按 importance×confidence，1024 token/CJK 预算）。

UI 五动作：列表筛选（scope/kind/status/due）、确认/评分（expectedRevision）、取代（自动链旧）、
打开 source file:line、重建+校验（非零退出）。

## 5. 不要做

- LLM 单独抽取/改写原话（18–45% 逐字损失是实测）。
- 自动归档偏好（没被检索到≠不需要；只降 confidence）。
- 把 engram curated 块再镜像进 prefs-inject.md（同一条规则会被注入两次）。
- 二进制/插件库作为唯一真相（无法 checkIndex）。
- JSON-only 真相（人不可 review）；生成的 Markdown 必须有 DO-NOT-EDIT 头 + hash 校验。

## 6. 当前落地（2026-10-19，已做）

- `palace/prefs-store.mjs`：`output/experience/prefs/user/pref-*.md`（frontmatter + 逐字 body）。
- 迁移：18 条从 `user-profile.md` 导入（按正文 hash 去重；旧文件不改）。
- 新增：写记录 + 镜像追加 `user-profile.md`（备份/锁）；supersede：新记录 + 旧记录
  `status=superseded/superseded_by`，正文不改；确认：7 天后进复习；SM-2 复习（0-5）；
  `prefs-inject.md`：1024 token、importance×confidence、160×0.9^i 截断。
- UI：偏好页记录/状态/复习按钮/取代/生成注入；6 页签。
- 仍未做：版本锁（expectedRevision）、实体/时间线、导出、复习日历。

# 审计报告：技能 + 经验仓库「读取与执行保障机制」实现层

- **审计对象**：`D:\dsh\n2v-kit`（仓）+ `C:\Users\Administrator\.agents\skills\`（部署镜像）+ `C:\Users\Administrator\.dsh\profiles\node_modules\@dsh-local\cost-gate`（**真正在跑的门控插件**）
- **审计日期**：2026-10-13
- **审计方式**：只读。脚本一律 `> 落盘 2>&1` 后只看摘要；未改动任何文件（仅新建本报告）
- **结论一句话**：三层里**第 3 层（动作拦截）是唯一真正的机器强制**，但它只拦 `write`/`edit` 两个工具、只覆盖 23 个路径正则、且证据可以伪造；第 1 层（静态索引）与第 2 层（动作触发）**全部依赖 agent 自己记得去跑**。用户反馈的「读完就忘 / 读落」是**机制缺陷**，不是态度问题 —— 根因是 **`_chk-skills-read.mjs` 的回执门禁可以被 `--write` 在法律上自行签发，且没有任何东西会去跑它**。

---

## 0. 结论摘要（先看这张表）

| # | 机制层 | 声称的作用 | 实现层真相 | 强制力 |
|---|---|---|---|---|
| 1 | 静态索引（`SKILL.md` 行动索引表 + `stages/_index.json`） | 一眼看到「做什么读哪册」 | 确实存在且表册一致（有门禁保证，见 §2）；但**启动协议不再命令 agent 去读它** | 无（纯文档） |
| 2 | 动作触发（`_skill-for.mjs` / `_exp-for.mjs` / `*gate-hint.mjs`） | 「到了动作，命令把规则怼到眼前」 | 只能打**提示**。`_skill-gate-hint.mjs` 是 **fail-open**，找不到技能根就静默返回 | 无（提示性） |
| 3 | 回执门禁（`_chk-skills-read.mjs` + `.skills-read.json`） | 「不读全就别开工」 | **可被 `--write` 自行签发**；只比行数；**没有任何东西会自动跑它**；根本不校验分册 | 无（自证） |
| 4 | **动作拦截（cost-gate `branches`）** | 没读那册就拦住你动产物 | **真的会拦**（本次审计当场被拦，见 §4.1）。但只拦 `write`/`edit`，`pwsh`/`bash` 完全不在拦截面内 | **有（唯一）** |

**最重要的一个发现**：`_chk-skills-read.mjs --write` 不检查你有没有读，它**只把文件当前的行数抄进回执**（`chain\_chk-skills-read.mjs:71-90`）。一个从没读过任何技能的新会话，跑一句 `--write` 就能拿到一份「全绿」的通读回执。这就是「读完就忘」在机制上被合法化的地方。

---

## 1. `_chk-skills-read.mjs` 到底校验什么、判据是什么、为什么必然假红/假绿

### 1.1 校验对象：写死的 2 + 4 份绝对路径

| 清单 | 路径 | 行数（实测 2026-10-13） |
|---|---|---|
| SKILLS | `C:/Users/Administrator/.agents/skills/novel-to-video/SKILL.md` | 169 |
| SKILLS | `C:/Users/Administrator/.agents/skills/script-to-video/SKILL.md` | 163 |
| REPOS | `C:/Users/Administrator/.agents/skills/_common/AGENT-CONVENTIONS.md` | 142 |
| REPOS | `D:/dsh/output/experience/n2v-experience.md` | 46 |
| REPOS | `D:/dsh/output/experience/stv-experience.md` | 56 |
| REPOS | `D:/dsh/output/experience/user-profile.md` | 77 |

证据：`chain\_chk-skills-read.mjs:39-53`（清单），`:62-64`（读实际行数）。

实测跑（本机，仓内没有回执）：

```
node _chk-skills-read.mjs   → exit 1
  [技能] novel-to-video     169 行
  [技能] script-to-video    163 行
  [仓库] agent-conventions  142 行
  [仓库] n2v-experience     46 行
  [仓库] stv-experience     56 行
  [仓库] user-profile       77 行
  ❌ 没有通读回执 .skills-read.json
```

**注意它校验了 `n2v-experience.md`（46 行）却根本没有对应的规则门禁** —— `_chk-exp-rules.mjs` 只认 `stv-experience.md`（`chain\_chk-exp-rules.mjs:25`）。经验仓库 16 册 `by-scene/*.md` 里，n2v 那 8 册（`n2v-*.md`）**不在任何 R1~R4 检查范围内**。

### 1.2 判据：只有「行数」，没有哈希、没有 mtime、没有内容指纹

```js
// chain\_chk-skills-read.mjs:56-60
const countLines = (p) => {
  if (!fs.existsSync(p)) return null;
  const t = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
  return t.split('\n').length - (t.endsWith('\n') ? 1 : 0);
};
```

比对逻辑（`:106-115`）：

```js
const got = rec.skills?.[s.key]?.lines;
if (got === undefined) bad.push(`[技能] ${s.key}：回执里没有记录 ⇒ 未读`);
else if (got !== actual[s.key]) bad.push(`... 回执记 ${got} 行，实际 ${actual[s.key]} 行 ⇒ 没读全或技能已更新，**必须重读**`);
```

注意：只有 `!==` 一个分支。**没有 `>`（读少了）与 `<` 的区分**。

### 1.3 为什么「行数」判据必然造假红 / 假绿

| 类型 | 触发动作 | 门禁反应 | 判定 |
|---|---|---|---|
| **假绿** | 内容被替换，行数不变（把 20 行改成完全不同的 20 行） | 全绿 | ❌ 漏检 |
| **假绿** | 一个从没读过技能的新会话跑 `--write` | 立刻全绿（`:71-90` 不检查是否读过） | ❌ 漏检（**最致命**） |
| **假绿** | 用 `grep`/`skillHint` 打印的指针「看到」分册名，行数照填 | 全绿 | ❌ 漏检 |
| **假红** | 修一个错别字（行数 +1/-1，语义零变化） | 报红，「必须重读」169 行 | ❌ 噪声 |
| **假红** | 只改了一行里一个字（行数不变） | **不报红** | ❌ 该红不红 |
| **假红** | 文件末尾增删一个空行（`countLines` 对 `\n` 结尾敏感，`:59`） | 报红 | ❌ 噪声 |

**行数判据的根本缺陷**：行数是内容的**低熵投影**。它同时丧失灵敏度（等行数替换）与特异性（等语义换行）。正确判据应是 **sha256 + 行数双判**：

```js
// 建议方向（不要照抄，见 §6）
const fact = { sha256: sha256(p), lines: countLines(p) };
if (rec.sha256 !== fact.sha256) bad.push(`内容已变（sha256 不符）⇒ 必须重读`);
```
`_chk-gate-rules.mjs:43-46` 已经在做正确示范 —— 它打印 `事实源 sha256=... mtime=... size=...`。**同一个仓里，门控数据门禁用了 sha256，技能读全门禁却只用行数。**

### 1.4 它是否校验「分册读过」？—— 可选登记，等于不强制

```js
// chain\_chk-skills-read.mjs:117-124（注释就是判据宣言）
//   🔴 2026-10 gen32 追加：**分册回执**（可选登记；但写了就必须对）。
//   补齐原则是"不过度要求"：分册按动作取用 ⇒ **不强制登记**；
const chapters = rec.chapters || {};       // ← 缺省空对象
let chChecked = 0;
for (const [skill, map] of Object.entries(chapters)) { ... }   // ← 不写就一次都不进循环
if (chChecked) console.log(`分册回执：已校验 ${chChecked} 册（可选登记；写了就必须与行数一致）`);  // :146
```

- **`chapters` 不写 ⇒ 0 册被校验，且门禁照样退出 0**（`:150-153`）。
- 实测证据 —— 项目回执 `D:\dsh\n2v-projects\聊斋志异\.skills-read.json:32-40`：

```json
"chapters": { "n2v": { "intake-read": 80, "assets": 235, "workbench-handoff": 152, "confirm-panel": 27 }, "stv": {} }
```

  该会话用了 8 册 n2v 中的 4 册、stv **0 册**，门禁照样绿。stv 那 11 册一册都没登记。
- 分册键必须**恰好**是文件名去编号（`:136-140` 用 `f.replace(/^\d+-/,' ').replace(/\.md$/,'') === key` 精确比较），写 `02-assets` 或 `assets.md` 会报「磁盘上找不到该分册」。
- **跨技能不校验**：`CH_ROOT` 只认 `n2v` / `stv` 两个键（`:126-131`）。第三技能 `aigc-publish`（有 6 册 `stages/*.md`，`_chk-skill-split.mjs:52-59` 明确管它）**完全不在读全门禁里**，且 `aigc-publish` 也没有 `archive/`，所以连「逐行还原」都不适用（`:147`）。
- 回执路径在 `ROOT`（`:54`），而 `ROOT` 是「命令行第一个非 `--` 参数」或脚本所在目录（`:32-35`）。chain 里**没有** `.skills-read.json`（实测 `chain\.skills-read.json` 不存在），所以 `_chk-gate-rules.mjs` 会因此报三条红（见 §5.3）。

**结论**：分册登记不强制 ⇒ **「读落」在回执层没有任何约束**。

---

## 2. 触发层：从「要做某个动作」到「真的读到了那一册」，中间有几处靠 agent 自己记得

### 2.1 逐个命令 + 谁负责跑

| # | 命令 | 谁负责跑 | 有没有东西自动跑它 | 证据 |
|---|---|---|---|---|
| 1 | `skill novel-to-video` / `skill script-to-video` | agent（或宿主按 description 触发） | 宿主按 description 匹配，**非保证** | 启动协议 `novel-to-video/SKILL.md:18`、`script-to-video/SKILL.md:15` |
| 2 | **`read` 读全 SKILL.md** | **agent 自己记得** | 无 | `novel-to-video/SKILL.md:21-22`、`script-to-video/SKILL.md:22-23` |
| 3 | **`read` 读 `_common/AGENT-CONVENTIONS.md`** | **agent 自己记得** | 无 | 同上（协议只给**指针**，见 §2.3） |
| 4 | **`node _skill-for.mjs <分册短名>`** | **agent 自己记得** | 无。有 3 个驱动 import 了 `_skill-gate-hint.mjs` 作为**提示**，但提示只是「去看全文：read "…"」 | `_skill-gate-hint.mjs:132` |
| 5 | **再 `read` 那一册**（上一步只给指针） | **agent 自己记得** | 无 | `_skill-for.mjs:162-169`（默认输出指针，`--full` 才打正文） |
| 6 | **`node _exp-for.mjs <场景>`** | **agent 自己记得** | 3 个驱动 import `_exp-gate-hint.mjs`（`_lllite-inpaint.mjs:32`、`_stv-img-batch.mjs:24`、`_vid-batch.mjs:12`）打提示 | `_exp-gate-hint.mjs:33-37` |
| 7 | **`node _chk-skills-read.mjs . --write`** 落回执 | **agent 自己记得** | **无任何 hook 会跑它**（见 §2.2） | `novel-to-video/SKILL.md:33`（指针，见 §2.3） |
| 8 | `node _chk-skill-split.mjs`（内容存活） | 无人固定跑 | 无 | `_chk-skill-split.mjs:14` 只写「用法」 |
| 9 | `node _chk-exp-rules.mjs`（经验完整性） | 无人固定跑 | 无 | `_chk-exp-rules.mjs:20` |
| 10 | `node _chk-skill-driver-wire.mjs`（接线核查） | 无人固定跑，**且当前是红的** | 无 | 实测 exit 1，见 §2.4 |
| 11 | `node _chk-gate-rules.mjs`（门控数据） | 无人固定跑，**且当前是红的** | 无 | 实测 exit 1，见 §5.3 |

**数一数：从「要做某个动作」到「真的读到了那一册」，中间有 5 处必须由 agent 自己记得去跑**（#2、#3、#4、#5、#7；其中 #5 是必然的，因为 #4 只输出指针）。

### 2.2 有没有任何一处是机器强制的？—— 有且只有一处

**有。** 挂载点是 DSH 的 `tools/pre-execute` 事件：

```js
// C:\Users\Administrator\.dsh\profiles\node_modules\@dsh-local\cost-gate\gate-v5.js:657
ctx.on('tools/pre-execute', async (exec, next) => {
```

拦截逻辑（`gate-v5.js:786-817`）：

```js
// 门④ branch（读册前置；覆盖两个技能 + 整个经验仓库）
if (wantBranch) {
  const b = r.loaded ? r.branches : undefined
  if (b !== undefined && b.maps.length > 0) {
    ...
    for (const m of b.maps) {
      if (m.tools.size > 0 && !m.tools.has(name)) continue
      if (!m.pathRe.test(norm) && !m.pathRe.test(p)) continue
      if (branchRead.has(`${session}|${m.where}|${m.key}`)) continue
      if (inWindow(`${session}|branch|${m.where}|${m.key}`, b.quietMs)) continue
      hits.push(m)
    }
    if (hits.length > 0) {
      if (b.mode === 'warn') { ...; return downstream }
      return { kind: 'deny', reason }     // :813
```

**它拦的是什么动作**（`gate-v5.js:669`）：

```js
const wantBranch = onBranch && (name === 'write' || name === 'edit')
```

⇒ **只有 `write` 和 `edit` 会被拦。`pwsh` / `bash` 不在拦截面内。**

**它怎么拦**（`gate-v5.js:629-643`）：返回 `{kind:'deny', reason}`，reason 是一段文本，`gate-v5.js:24` 注明「deny 的 reason 会落成 `Error: <reason>` 进模型上下文」。这就是「怼到眼前」的通道。

**实测证据（本次审计当场被拦）**：我执行 `Get-ChildItem C:\Users\Administrator\.agents\skills\ -Recurse ... | Format-Table` 时被 `cost-gate` 的 **pitfall 门**（不是 branch 门）拦下：

```
⛔ 已知坑门控（cost-gate · 静态插件）—— 本次调用被拦下 1 次，读完原样重发即通过
【坑】目录树 dump 直接进主会话（加了 -Recurse 又用 Format-Table/List 且不落盘）
【规则来源】硬锚点 6（长任务只回摘要）｜ SKILL.md「🚨 省 token 硬锚点」第 6 条 + 第 8 条健康线
```

⇒ **门控插件确实活着、确实会在 `pwsh` 上拦人**。但注意：拦住我的那道门是 `pitfall`（正则匹配命令文本），**branch 门管不到 `pwsh`**。

**实测规则数据**（live `rules.json`，逐字节命中）：

```
branches.mode=deny   branches.quietMs=3600000   maps=24
每条的 tools 都是 ["write","edit"]   ← 23 条全是；第 24 条 exp:script-adapt 也是
pathMatch 示例：/assets/  /frames/  /videos/  (project\.json|00-HANDOFF\.md)$  01-rewritten-script\.md$
```

关于 `quietMs=3600000`（1 小时）：`gate-v5.js:799` 的 `inWindow` 会让**同一分支 1 小时内只拦一次**。这一点在本审计里很重要 —— 见 §5.1 的「假绿 5」。

### 2.3 启动协议在这次重构中把「怎么读」变成了「指针」，而指针没有人校验

`novel-to-video/SKILL.md:21-22`（原文，逐字）：

```
> ②-b 🔴 **本技能自 2026-09-13 起改为「核心 + 按动作取册」三级读法 —— 只靠 `skill` 工具的输出仍然不算读全**：
>    （**三级读法全文见共享件**：`<技能基目录>/../_common/AGENT-CONVENTIONS.md` §1 —— 它被启动协议列为**必读**，`_chk-skills-read.mjs` 会校验）
```

`script-to-video/SKILL.md:22-23` 同形。

**缺陷**：这一行**只说「全文见共享件」，没有给出一条可执行命令**（不像 `_skill-gate-hint.mjs:132` 会打出 `read "<abs>"`）。agent 读到这里，`②-b` 后面直接跳到 `③ 读项目交接单`。**「三级读法」的正文（含 `_skill-for.mjs` 的用法）在 `②-b` 处不可见。**

而原文里是有的 —— 生成器 `chain\_skill-core.mjs:94-102` 的 `NEW_RULE` 模板本来包含：

```
+ '>    ⇒ **三级读法**：⒜ 读本文件（核心，短）；⒝ **按行动索引取册** —— `node <项目>/_skill-for.mjs <分册短名>`\n'
+ '>      把该册**与必须跑的门禁**一起打出来（`--list` 列全部），再 `read` 那一册；\n'
+ '>    ⇒ **兜底靠门禁不靠记性**：跑 `node _chk-skills-read.mjs . --write` 落回执...'
```

gen32 把这段正文搬进 `AGENT-CONVENTIONS.md` §1（`_common/AGENT-CONVENTIONS.md:26-38`），原处改成指针。**搬移本身有门禁保证内容没丢（`_chk-skill-split.mjs` 的 `stripProtocol` 逻辑 `:130` 显式放行了这段），但没有任何门禁保证「agent 一定会顺着指针读到共享件」。**

**⇒ 这就是「读落」的第一个机制缺陷：指针 + 无强制 = 内容在实现上不可达。**

### 2.4 触发层的接线门禁当前是**红的**

```
node _chk-skill-driver-wire.mjs   → exit 1
  [0] 解析器自检：解析出 19 册；同名分册 confirm-panel
  ✅ 可解析 19 册
  [1] 四个生产驱动接线核查
     ✅ _stv-img-batch.mjs  → skillHint('stv/frames')
     ✅ _vid-batch.mjs      → skillHint('stv/video')
     ❌ _ep01-assemble.mjs（拼装/字幕/成片）不存在 —— 驱动改名了？本门禁的名单要跟着改
     ✅ _lllite-inpaint.mjs → skillHint('n2v/assets')
  结论：❌ 1 处断线 —— 技能侧拆的 19 册会退回"等人记得跑"
```

实测：`_ep01-assemble.mjs` 在 `chain\` 里**不存在**，只存在于两个项目目录（`D:\dsh\n2v-projects\聊斋志异\_ep01-assemble.mjs`、`D:\dsh\n2v-projects\高武万族我在模拟中飞升未来\_ep01-assemble.mjs`）。而 `_chk-skill-driver-wire.mjs:37` 把它写死在名单里、`:60` 用 `path.join(ROOT, w.file)` 在 **chain 目录**找。

⇒ 「拼装/字幕/成片」这条链路（对应 stv 的 `06-deliver.md` 与经验册 `ffmpeg-assemble.md`）**当前没有任何动作触发**。而它对应的 branch 映射（`stv:deliver → stages/06-deliver.md`、`exp:ffmpeg-assemble → by-scene/ffmpeg-assemble.md`）是**活的**，所以在 `write` 到 `/audio/`、`/subtitles/` 时会拦。**两条链一红一绿，说明这两个机制之间没有互相校验。**

---

## 3. `_exp-for.mjs` 与 `_skill-for.mjs` 的实际行为：指针还是内容？多少 token？

### 3.1 实测输出量

| 命令 | 输出字节 | 行数 | CJK 字数 | 粗估 token（字节/3） | 性质 |
|---|---|---|---|---|---|
| `_skill-for.mjs`（无参 = `--list`） | 7 583 | 88 | 1 326 | ~2 528 | 索引 |
| `_skill-for.mjs --scan` | 1 607 | 31 | 17 | ~536 | 自检 |
| **`_skill-for.mjs assets`** | **896** | **10** | 129 | **~299** | **指针（不是内容）** |
| `_skill-for.mjs assets --gates` | 315 | 2 | 60 | ~105 | 门禁名 |
| `_skill-for.mjs assets --full` | **23 189** | 237 | **4 701** | **~7 730** | **内容** |
| `_exp-for.mjs`（无参 = 列表） | 2 238 | 24 | 448 | ~746 | 索引 |
| **`_exp-for.mjs h3-video`** | **45 091** | **305** | 9 251 | **~15 030** | **内容（整册 dump）** |
| `_exp-for.mjs h3-video --gates` | 70 | 2 | 7 | ~23 | 门禁名 |
| `_exp-for.mjs anima-image` | 38 978 | 251 | 7 441 | ~12 993 | 内容（整册 dump） |

### 3.2 两个脚本行为**不一致**，这是设计缺陷不是笔误

**`_skill-for.mjs`：默认输出指针**（`chain\_skill-for.mjs:159-169`）：

```
── 📘 技能分册（按动作取用）· 资产库与描述规范（novel-to-video） ──
   novel-to-video / stages/02-assets.md
   本册管什么：要建角色卡 / 出定妆矩阵任一格 / …
   ✅ 本动作门禁：`_chk-assets-manifest.mjs` ｜ `_qa-cell-gate.py` ｜ `_mk-asset-ledger.mjs`…
   看全文：node <技能>/tools/_skill-for.mjs assets --full
   或直接 read：C:\Users\Administrator\.agents\skills\novel-to-video\stages\02-assets.md
```

⇒ **agent 跑完 `_skill-for.mjs assets`（299 token）之后，必须再 `read` 一次那 23 KB 的册子（~7 730 token）。** 也就是说第 2 层本身不解决「读落」——它只是把「读落」**后移了一步**：从「忘了有这一册」变成「知道有这一册、但没去 read」。

**`_exp-for.mjs`：默认输出内容**（`chain\_exp-for.mjs:86`）：

```js
console.log(t);        // t = 整册正文
```

⇒ 跑一次 h3-video 就吃掉 **~15 030 token**。它不解决读落，它解决的是「不用再 read」——代价是**单步就吃掉硬锚点 8 健康线（≤80k/步）的 ~19%**，做两三个动作就逼近 150k 警戒线（`AGENT-CONVENTIONS.md:72`）。

**⇒ 两个脚本一个太省（还得读第二遍）、一个太费（一次 15k）。两者都没有中间档（如「按需段落」）。**

### 3.3 `--full` 的量级与上下文炸弹阈值的错配

- `_skill-for.mjs assets --full` = 23 189 B，**低于** cost-gate 的 `contextBomb.minBytes = 32768`（live `rules.json:19`），所以**整篇读 `02-assets.md` 不会被拦**。
- 但 `contextBomb.namePatterns` 只覆盖 `^SKILL-full-.*\.md$` 与 `-experience-full-.*\.md$`（`rules.json:24-28`），**`stages/*.md` 不在名单里**。
- 实测分册大小：n2v `02-assets.md` 23 188 B、`08-tools-and-appendices.md` 24 105 B、stv `10-tools-and-cost.md` 16 663 B。
- 经验册：`pipeline-accounts.md` 50 791 B、`h3-video.md` 44 748 B、`ffmpeg-assemble.md` 39 819 B、`anima-image.md` 38 524 B —— **全部超过 32 768 B，整篇读会被拦**（`gate-v5.js:750-757`）。实测 `_exp-for.mjs h3-video` 打 44 748 B 正文**却不受这道门管**（它是 `pwsh` 输出，不是 `read`）。

⇒ **同一份内容，用 `read` 读会被拦，用 `_exp-for.mjs` 打出来不会被拦。** 门控的判据挂在工具名上（`gate-v5.js:668`：`wantContext = onContext && name === 'read'`），不挂在字节量上。

---

## 4. 假绿风险（fail-open）清单

### 4.1 门控插件自身：明示 fail-open（设计如此，但必须配数据门禁）

```js
// gate-v5.js:227-229
// ── 规则数据（rules.json）：TTL 重读 ⇒ 改规则不必重启；读不到就**关掉那几道门**（fail-open，
    let rules = { loaded: false, at: 0, bomb: undefined, pitfalls: [], branches: undefined, tplGuards: undefined }
```

```js
// gate-v5.js:242
console.log(`[cost-gate] ⚠️ 规则读不到（${rulesPath}）：… ⇒ context/pitfall/branch 三道门本回合**不生效**（fail-open，不阻断生产）`)
```

**后果**：`rules.json` 一旦改名/权限错/写坏 JSON，**四道门全关，但没有任何东西会红**（只打一行日志）。`_chk-gate-rules.mjs` 正是为配它而写（`_chk-gate-rules.mjs:5-9` 注释明说），**但它是手工跑的**。

```js
// gate-v5.js:113
/** 超时兜底：任何读数/解析拿不到就 fail-open（门控绝不因为自己的故障卡住派发）。 */
```

```js
// gate-v5.js:526-531
 *    拿文件字节数（context 门判"是不是大文件"）。三条路依次试，全失败返回 undefined ⇒ fail-open。
 *    ⚠️ **已知盲区（实测）**：**相对路径**由 `fs.resolve()` 按**进程 cwd** …
 *    不是会话工作区 ⇒ 相对读大文件时这里 stat 不到 ⇒ fail-open 漏掉这道门（**不误报**）。
```

⇒ **`read "02-assets.md"`（相对路径）会绕过上下文炸弹门。** 用它读 23 KB 的册子，门控看不见。

**branch 门的另一处 fail-open**（`gate-v5.js:306-310`）：

```js
try { exists = (await withTimeout(stat(m.manualPath), 800)) !== undefined } catch { exists = false }
...
console.log(`[cost-gate] ⚠️ branch ${id} 指向的册不在磁盘上，已停用该映射：${m.manualPath}（跑 _chk-gate-rules.mjs 复核）`)
```

⇒ **册子不在磁盘 ⇒ 静默停用那道映射 ⇒ 该分支裸奔。** 只打一行 `console.log`。

### 4.2 分支门证据可伪造

```js
// gate-v5.js:606-613（read 记证据）
if (name === 'read') {
  const p = pathOf(exec).toLowerCase().replace(/\\/g, '/')
  if (p === '') return
  for (const m of b.maps) {
    if (p.endsWith(m.manualBase) || p.includes('/' + m.manual.toLowerCase())) {
      branchRead.set(`${session}|${m.where}|${m.key}`, Date.now())
    }
  }
  return
}
// gate-v5.js:616-627（pwsh 记证据）
if (name === 'pwsh') {
  const cmd = textOf(exec)
  if (cmd === '') return
  const viaSkill = cmd.includes('_skill-for.mjs')
  const viaExp = cmd.includes('_exp-for.mjs')
  if (!viaSkill && !viaExp) return
  for (const m of b.maps) {
    if ((m.where === 'exp' ? viaExp : viaSkill) && cmd.includes(m.key)) {
      branchRead.set(`${session}|${m.where}|${m.key}`, Date.now())
    }
  }
}
```

**两个伪造面**：

1. `p.endsWith(m.manualBase)` —— `manualBase` 是 `02-assets.md` 这种**文件名**（`gate-v5.js:288`）。**读任何路径以该文件名结尾的文件都算「读过」** —— 例如 `read "D:/tmp/02-assets.md"`（一个空文件）即可拿到凭据。
2. `cmd.includes('_skill-for.mjs') && cmd.includes(m.key)` —— **`echo _skill-for.mjs assets` 就能拿到凭据**，因为只看子串。

**这不是「理论上可以」，而是判据本身**：门控记录的是「工具调用里有没有出现这些字符串」，不是「模型上下文里有没有这些内容」。**注意 record 的是路径/命令文本，不是内容哈希，也不是读了多少行。**

### 4.3 提示模块全部 fail-open

```js
// chain\_skill-gate-hint.mjs:102 / :122
if (!byKey.size) return { ok: false, key: chapter };   // fail-open
...
} catch {
  return { ok: false, key: chapter };                  // fail-open：提示不该阻断生产
}
```

```js
// chain\_exp-gate-hint.mjs:27 / :38
if (!fs.existsSync(p)) return;
...
} catch { /* 静默：提示不该阻断生产 */ }
```

⇒ 换机器 / 技能目录改名 / 经验目录搬家 ⇒ **提示静默消失，驱动照跑不误，不报任何错**。`_chk-skill-driver-wire.mjs:51` 明确点出这个后果：「一册都解析不出来 ⇒ 所有驱动的提示都会静默消失」。**但那个门禁自己现在是红的（§2.4），也没有人自动跑它。**

### 4.4 回执门禁的可自行签发（**最贵的假绿**）

```js
// chain\_chk-skills-read.mjs:71-90
if (WRITE) {
  const rec = {
    writtenAt: new Date().toISOString(),
    ...
    skills: Object.fromEntries(SKILLS.map((s) => [s.key, { lines: actual[s.key], path: s.file }])),
    repos: Object.fromEntries(REPOS.map((r) => [r.key, { lines: actual[r.key], path: r.file }])),
    ...
  };
  fs.writeFileSync(RECEIPT, JSON.stringify(rec, null, 2) + '\n', 'utf8');
```

`actual` 是**文件当前行数**（`:62-64`），与「agent 读过什么」**零关联**。而 `:74-75` 的 `note` 字段自述「值应等于『我用 read 工具读到的最后一行行号』」—— 这是**把不变量写在文档里，而不是写在判据里**。这正是 `AGENT-CONVENTIONS.md:112-116`（§4.4）自己定的纪律：

> ③ **有机器可读的自报 ＋ 数据门禁**（能证明"它真在跑"，而不是"我以为它在跑"）。
> ⚠️ 凡 **fail-open** 的门禁（读数/规则拿不到就放行）**必须**配数据门禁，否则会**静默失效**。

**回执门禁违反了自己定的这条规则**：它有自报（`.skills-read.json`），但**没有数据门禁**。

### 4.5 时间窗豁免（`quietMs`）

- branch 门：`quietMs = 3600000`（1 小时，live `rules.json:45`）。
- `gate-v5.js:799`：`if (inWindow(..., b.quietMs)) continue`。

⇒ **同会话同分支被拦一次后，接下来 1 小时内对该分支的所有 `write`/`edit` 一律放行**，无论有没有去读。而且 `gate-v5.js:803` 在 `hits.length > 0` 时就 `lastGateAt.set(...)` —— **那次「被拦的调用」本身也把窗口打开了**。

### 4.6 读全门禁的 48 小时提示不阻断

```js
// chain\_chk-skills-read.mjs:148-152
const ageH = (Date.now() - Date.parse(rec.writtenAt || 0)) / 3600000;
...
if (ageH > 48) console.log('⚠️ 回执已超过 48 小时 —— 若这是新会话，请重新读全后再续跑（本提示不阻断）。');
```

⇒ 一份两年前的回执，只要那 6 个文件行数没变，**照样全绿**。同一个 `#2` 开头的问题：跨会话不重读在这个判据里是不可见的。

---

## 5. 「读落」的根因（拆成可验证的机制缺陷）

### 5.1 缺陷 1：分册只在 agent 主动跑命令时才出现

- 静态索引表在 `SKILL.md`（`novel-to-video/SKILL.md`，由 `chain\_skill-core.mjs:15-26` 生成），但 **agent 要主动 `read` 它才知道有 19 册**。
- 启动协议里**没有任何一条命令告诉 agent「有 19 册」** —— `②-b` 只有一行指针（§2.3）。
- `_skill-for.mjs` 的入口只出现在指针文件里（`AGENT-CONVENTIONS.md:30`、`AGENT-CONVENTIONS.md:46`）。
- **⇒ 一个只读 SKILL.md 核心的会话，看不到 19 册的清单，也看不到 `_skill-for.mjs` 的存在。**

### 5.2 缺陷 2：读的人（回执）与用的人（分册）是两套账，且没有对账

| | 读全门禁校验 | branch 门拦截用的凭据 |
|---|---|---|
| 数据源 | `.skills-read.json` 里的 **行数** | 内存 `branchRead` Map，**从插件挂载起算** |
| 位置 | `_chk-skills-read.mjs:54` | `gate-v5.js:180` |
| 二者关系 | **零** | **零** |

证据：`_chk-skills-read.mjs` **完全不读** `branchRead`（那是插件进程内存）；`gate-v5.js` **完全不读** `.skills-read.json`。两者之间没有任何交换。

⇒ **「读了核心」不等于「读了那一册」，而门控只认后者；「登记了分册」也不影响前者。** 两套账各自绿，合起来没人对账。

### 5.3 缺陷 3：门禁只对已登记的映射生效；未登记的分支完全裸奔

- 磁盘上共 49 本手册（`_chk-gate-rules.mjs` 实测：`磁盘上 49 本手册全部已声明（无裸奔）`）。
- 但 `coverage` 的门分布是：`{"branch":24,"noTrigger":18,"other":2,"receipt":3,"read":2}`（实测）。
- **⇒ 24 本有 branch 拦截，18 本声明 `noTrigger`（「不拦工具调用」），2 本 `other`，3 本只靠 receipt，2 本只靠 context 名单。**
- 换句话说：**49 本手册里 25 本（18+2+3+2）没有任何动作拦截。** `noTrigger` 的理由写在 rules.json 里（例如 `"why": "读书/导入/连载：由 _exp-for.mjs n2v-reading-intake 按动作取用；不拦工具调用（拦了会打断正常的抓取/导入流程）"`）—— 理由本身合理（`AGENT-CONVENTIONS.md:118-121` 的入选判据：命中一次必须阻止一个昂贵且不可逆的动作），**但后果是这 18 册回到了「等人记得跑」。**

### 5.4 缺陷 4：跨技能引用无校验

- `_chk-skill-driver-wire.mjs:64` 用**带前缀**的权威名（`stv/frames`），这是对的。
- 但 `_skill-gate-hint.mjs:104-113` 支持**不带前缀的短名**，且歧义时**取 `arr[0]`**：

```js
const arr = byShort.get(chapter) || [];
if (arr.length === 1) return emit(chapter, arr[0]);
if (arr.length > 1) {
  console.log(`…⚠️「${chapter}」在两个技能里都有，已取 ${arr[0].skillFull} ──`);
  const r = emit(chapter, arr[0]);
```

`arr[0]` 的顺序由 `SKILL_ROOTS` 枚举顺序决定（`_skill-gate-hint.mjs:42-45` 写死 n2v 在前）⇒ **`skillHint('confirm-panel')` 永远拿到 n2v 的 07 册，永远不会拿到 stv 的 09 册**。`_chk-skill-split.mjs` 的三份配置也各自独立、互不引用：n2v 的 anchors 有 37 个、stv 41 个、pub 16 个（实测），**没有任何门禁检查「n2v 引用 stv 的那个约定，stv 里还在不在」**。

- 历史证据：`chain\_skill-split.mjs:51` 给 stv `10-tools-and-cost.md` 写的门禁是 `` `_cost-gate` `` —— **这个脚本名不存在**。同一个文件的 n2v `02-assets.md` 的 gates 字段（生成于同一代）后来被改成三个真实门禁（实测 `_skill-for.mjs assets` 输出 `_chk-assets-manifest.mjs ｜ _qa-cell-gate.py ｜ _mk-asset-ledger.mjs`），说明 gates 字段**曾是凭记忆写的、且没有门禁核对它指向的命令是否存在**。

### 5.5 缺陷 5：`skillHint` 只给路径，不给内容 —— 「读落」被精确地留在原地

`_skill-gate-hint.mjs:127-134`：

```js
function emit(asked, c) {
  ...
  console.log(`   看全文：read "${c.abs}"`);
  console.log('────────────────────────────────────────\n');
```

对照 `_skill-for.mjs:161` 有 `--full` 能打正文、`_exp-for.mjs:86` 默认就打正文 —— **驱动侧接的偏偏是那个只给路径的**。所以「生产驱动开工时的动作触发」在技能侧等于：

> 「这件事有一册手册，路径是 `C:\...\04-frames.md`，请你自己去 read。」

⇒ 与改造前的「你自己记得有手册」相比，**只减少了「不知道有」这一种失败，没有减少「知道了没去读」这一种**。而用户反馈的正是后者。

### 5.6 缺陷 6：唯一强制的门拦不到真正的动作面

`gate-v5.js:669`：`wantBranch = onBranch && (name === 'write' || name === 'edit')`

真正的生产动作在本机大量走 `pwsh`：
- `_stv-img-batch.mjs`、`_vid-batch.mjs`、`_lllite-inpaint.mjs` 全是 `node <脚本>` 命令行（`chain\_vid-batch.mjs:12-15` 等）。
- `_chk-*.mjs` / `_qa-*.py` 全靠 `pwsh` 调用。

⇒ **在 `D:\dsh\n2v-projects\<项目>\batches\*.json` 上跑 `node _vid-batch.mjs`，虽然文件名命中 `exp:handwritten-data` 的 `pathMatch: _batch[-_].*\.json$`——也拦不到，因为命令是 `pwsh` 不是 `write`/`edit`。** 出视频这种**昂贵且不可逆**的动作（正是 `AGENT-CONVENTIONS.md:118-121` 说的那类）**恰好落在拦截面之外**。

这一条是「假绿」里最贵的：门是 deny、规则齐、日志绿，**但拦的是文档写入，不是生产动作**。

---

## 6. 可机检的改进点清单（按「改动小 / 收益大」排序）

> **只写建议，未动任何文件。** 每条给出「改哪里 / 怎么改 / 怎么验收（机检判据）」。

### P0-1 —— 回执加 sha256，去掉「纯行数」判据

- **改哪**：`chain\_chk-skills-read.mjs`（`:56-60` 加 `sha256()`；`:71-90` 的 `--write` 写 `sha256`；`:106-115` 与 `:141-143` 的比对改为 sha256 优先、行数作为辅助信息）
- **为什么**：这是**唯一能同时消灭「等行数替换假绿」和「错别字假红」**的改法。同仓已有正确示范：`_chk-gate-rules.mjs:43-46` 打印 `sha256 / mtime / size`。
- **验收**：把 `n2v-experience.md` 的某一行原地替换成等长其它文字（行数不变）⇒ 门禁必须**报红**；再把某行末尾加两个字（行数仍不变）⇒ 必须报红。旧判据两条都绿。

### P0-2 —— 让「回执」变成机器产物，而不是 agent 自述

- **改哪**：`chain\_chk-skills-read.mjs:71-90`。`--write` 改为**必须先有可核的读证据**才写回执，证据源有两条（任选，建议都要）：
  1. **文件 mtime 与本次会话起始时间的比较**（读全 ⇒ 读取动作会产生访问记录；至少要求 `mtime <= 会话起始` 且 `sha256` 由脚本自己算 ⇒ 至少保证「回执锁定的那一版」）；
  2. **把回执写进一个由 `read` 侧产物派生的位置**：例如要求 agent 提供「每份文件的第一行 + 最后一行原文」，脚本用 `fs` 校验这两行**确实是该文件的第 1 行与第 N 行**。
- **验收（机检）**：写一个 `_t-<...>-receipt-neg.mjs` 负样本：伪造一份 `.skills-read.json`（sha256/行数都对，但首末行写错）⇒ 门禁必须退出非 0。
- **⚠️ 注意**：这条**故意提高门槛**，与 `_chk-skills-read.mjs:120` 的「不过度要求」原则冲突。建议做法是**二档制**：日常迭代只要求 P0-1 的 sha256；**换代 / 新项目 / 技能升级后**要求 P0-2 的强证据。

### P0-3 —— branch 门的证据从「路径子串」改成「读到的内容指纹」

- **改哪**：`gate-v5.js:606-613`（read 证据）与 `:616-627`（pwsh 证据）。
  - read 侧：不要用 `p.endsWith(m.manualBase)`；改为**解析 host 路径后与 `m.manualPath` 做规范化全等比较**（`fs.resolve()` → `fs.processPath()` 的结果已在 `resolveHostPath` `:512-524` 里可用）。
  - pwsh 侧：不要用 `cmd.includes(m.key)`；改为要求命令**以 `_skill-for.mjs <key>` / `_exp-for.mjs <key>` 的实参形态出现**（正则 `[_](?:skill|exp)-for\.mjs\s+["']?<key>["']?(\s|$)`），并同时要求该命令**真的产出了输出**（`exec.arguments`/结果非空）。
- **验收（机检）**：造两个负样本 —— `read "D:/tmp/02-assets.md"`（空文件）与 `echo _skill-for.mjs assets`，随后对 `assets/` 下文件 `write` ⇒ 必须**仍然被拦**。当前两条都能骗过。

### P1-1 —— 把 `_chk-skills-read.mjs` 接到「会话启动」或「第一次 write」上

- **改哪**：新增/扩展一个 DSH 插件门（`n2v-kit/plugins/` 下已有 `ask-gate/gate-v1.js:126`、`cost-gate/gate-v5.js:657` 两个 `tools/pre-execute` 范例）。
  - **最省的做法**：在 cost-gate 的 **branch 门**里，把「本项目 `.skills-read.json` 是否覆盖了**本分支对应的那一册**」也作为一个判据（读 `.skills-read.json` 一次、TTL 缓存）。这样**不需要新插件、不需要新 hook**：`gate-v5.js:786-817` 那段加一个 `receiptOk(where,key)` 条件即可。
- **为什么收益大**：现在「回执门禁」和「动作门禁」互不相识（§5.2）。接上之后，回执才有了**消费者**，`--write` 才不再是自娱自乐。
- **验收**：删掉 `.skills-read.json`，然后 `write` 到 `assets/` ⇒ 当前会拦（因为 branchRead 空）；**再先 `read` 那一册、不写回执**，`write` 到 `assets/` ⇒ 当前**放行**，改后应**拦**（因为回执里没有这册）。这条负样本正好把「两套账」的缝暴露出来。

### P1-2 —— `_skill-gate-hint.mjs` 直接打印正文（或给出可执行命令）

- **改哪**：`chain\_skill-gate-hint.mjs:127-134` 的 `emit()`。
  - 方案 A（最省）：把 `:132` 的 `` console.log(`   看全文：read "${c.abs}"`) `` 改成**同时**打印该册的 `本场景相关门禁` 全文 + 前 N 行正文（例如折叠到 40 行内）；
  - 方案 B：与 `_skill-for.mjs:161` 的 `--full` 对齐，增加 `skillHint(chapter, { full: true })`。
- **为什么**：让「动作触发」真正把内容怼到眼前，而不是把「读落」后移一步（§5.5）。参考 `_exp-for.mjs:86` 的默认行为。
- **验收**：`_chk-skill-driver-wire.mjs` 加一条断言：`skillHint` 的返回对象必须带 `bytes > 0` 的正文长度字段（现在只返回 `title/gates/file`，见 `_skill-gate-hint.mjs:134`）。

### P1-3 —— 修 `_chk-skill-driver-wire.mjs` 的驱动名单解析

- **改哪**：`chain\_chk-skill-driver-wire.mjs:34-39`（`WIRED` 名单）与 `:60-61`（`path.join(ROOT, w.file)`）。
  - 名单里 `_ep01-assemble.mjs` 在 chain 里不存在（实测）⇒ 现在这条门禁**永远红**。红着的门禁按 `AGENT-CONVENTIONS.md:123` 的说法「会被学会忽略 ＝ 等于没有」。
  - 建议：`WIRED` 增加 `roots` 字段支持多目录（chain + 项目目录），或把「拼装/字幕/成片」这一册的接线改由**项目侧驱动**承担并在门禁里声明 `optional` + 理由。
- **验收**：`node _chk-skill-driver-wire.mjs` 退出 0。**当前退出 1**。

### P2-1 —— 修 `_chk-skills-read.mjs` 的回执路径口径（否则 `_chk-gate-rules.mjs` 永远红）

- **改哪**：`chain\_chk-skills-read.mjs:54` 的 `RECEIPT = path.join(ROOT, '.skills-read.json')`，与 `chain\_chk-gate-rules.mjs:37` 的同一表达式（两处都在 `chain\` 下解析，而回执实际只存在于项目目录）。
- **实测证据**：从 `chain\` 跑 `_chk-gate-rules.mjs` ⇒ `❌ coverage: exp/n2v-experience.md 声明为 receipt，但 .skills-read.json 里没有它`（三条），因为 chain 目录下**没有** `.skills-read.json`（回执都在项目目录里）。
- **建议**：把回执定位改为「**向上找最近的含 `.skills-read.json` 的目录**，找不到才回落到 `ROOT`」；或让 `_chk-gate-rules.mjs` 接受 `--receipt <path>`。
- **验收**：`node _chk-gate-rules.mjs` 退出 0。**当前退出 1**（`结果：51/54 通过`）。

### P2-2 —— 给 `rules.json` 加「三处副本一致性」门禁

- **改哪**：`chain\_chk-gate-rules.mjs:28-46`。
- **实测证据（这就是活着的假绿）**：

| 位置 | 路径 | maps | coverage | bytes | sha256 前 12 |
|---|---|---|---|---|---|
| **live（真正在跑）** | `C:\Users\Administrator\.dsh\profiles\node_modules\@dsh-local\cost-gate\rules.json` | **24** | **49** | 54 371 | `3e8569322db5` |
| **bundle（门禁校验的）** | `D:\dsh\n2v-kit\packages\n2v-kit\plugins\cost-gate\rules.json` | **23** | **48** | 50 735 | — |
| 仓内另存 | `D:\dsh\n2v-kit\plugins\cost-gate\rules.json` | 23 | 48 | 50 735 | `cc04b4712a35` |

  live 多出来的那一条是 `exp:script-adapt → by-scene/script-adapt.md`（live `rules.json:309-319`，`pathMatch: 01-rewritten-script\.md$`）。bundle 那份**没有**这条。
  `_resolve-plugin-dir.mjs:205-212` 按「自报 pid 活着」判 live ⇒ `resolvePluginDir('cost-gate')` 返回**legacy**（实测输出：`判据：legacy-live`）。
  `_chk-gate-rules.mjs:32-36` 只读解析到的**那一个**目录，**从不比对两份**。
  ⇒ **仓内跑绿 ≠ live 在跑的是同一份。**
- **建议**：`_chk-gate-rules.mjs` 增加一条断言：**bundle 与 legacy 两处 `rules.json` 若都存在且 sha256 不同，必须报红**（并打印两份的 `maps` 数差异），因为「读的是哪一份」是本项目已经付过学费的那类事故（`_resolve-plugin-dir.mjs:8-10` 原文：假绿「更贵」）。
- **验收**：当前必须报红（两份 sha256 不同）；修好后必须绿。

### P2-3 —— branch 门扩到 `pwsh`

- **改哪**：`gate-v5.js:669` 的 `wantBranch`，以及 `rules.json` 里 23 条映射的 `tools` 数组（现在全是 `["write","edit"]`）。
- **为什么**：真正的昂贵动作走 `pwsh`（§5.6）。
- **风险与折中**：硬锚点 6 明确「禁止整页输出」，而 `pwsh` 命中面很大 ⇒ 直接加会误报爆表（`AGENT-CONVENTIONS.md:123`）。**建议只对「会产生昂贵且不可逆动作」的命令加**：把判据从「工具名」改成「命令里含 `node <驱动脚本>` / `python <渲染脚本>`」，并在 `rules.json` 里为这些分支加一个 `cmdMatch` 字段。
- **验收**：造负样本 `pwsh node _vid-batch.mjs <batches/x.json>`（未读 `h3-video`）⇒ 必须被拦；`pwsh Get-ChildItem` ⇒ 必须放行。

### P2-4 —— `_exp-for.mjs` 默认输出对半砍，与 `--gates` 之间加一档

- **改哪**：`chain\_exp-for.mjs:86`（`console.log(t)` 整册 dump）。
- **为什么**：h3-video 一次 45 091 B（~15 030 token），是健康线的 ~19%；两个动作就接近 150k 警戒线（`AGENT-CONVENTIONS.md:72`）。
- **建议**：默认只打「头部 + 本场景相关门禁 + 规则标题行（`^\d+\.\s\*\*…`）」，加 `--all` 才 dump 全文；或者像 `_skill-for.mjs` 一样给 `--full`。
- **验收**：`node _exp-for.mjs h3-video` 输出 ≤ 8 KB；`node _exp-for.mjs h3-video --all` 输出与现在逐字节相同。

### P3-1 —— `MANIFEST.txt` 与磁盘的对账（该总账本身没有门禁）

- **实测**：MANIFEST 列入 117 项，磁盘 77 个文件。差异里 43 条是刻意不收的 `_t2x-*`（MANIFEST `:93-154` 已声明），但**真正的问题在反方向** —— 磁盘上有 5 个文件**不在 MANIFEST 任何一节里**：
  `_chk-pitfall-data.mjs`、`_chk-sync.mjs`、`_lib/_resolve-plugin-dir.mjs`、`_t30b-rules-declare.mjs`、`_t-skill-wire-smoke.mjs`、`MANIFEST.txt` 自身。
  其中 `_lib/_resolve-plugin-dir.mjs` 是**5 个 chain 门禁共同 import 的解析器**（`_chk-gate-rules.mjs:26`）。
- **建议**：加 `_chk-manifest.mjs`（~30 行）：磁盘上每个 `_chk-*.mjs` / `_qa-*.py` / `_verify-*.mjs` 必须在 MANIFEST 里出现，否则报红。
- **验收**：当前必须报红（5 个漏项）；补登后绿。

### P3-2 —— `_chk-exp-rules.mjs` 的 n2v 侧真空

- **改哪**：`chain\_chk-exp-rules.mjs:25` 的 `MAIN` 只指 `stv-experience.md`。
- **实测**：`D:\dsh\output\experience\` 里 `n2v-experience.md`（46 行）、`n2v-experience-full-20261007.md` 都在，但 **R1（规则号）R2（关键数值）R3（行数预算）R4（快照）四道检查一视同仁地只对 stv 那本生效**。
- **建议**：把 `MAIN` / `MUST` / `LINE_BUDGET` 参数化成 `{ n2v, stv }` 两份配置；`n2v` 侧的 `MUST` 清单可以从 `n2v-experience-full-20261007.md` 与 `by-scene/n2v-*.md` 里机械提取。
- **验收**：故意从 `by-scene/n2v-reading-intake.md` 里删掉一个数值 ⇒ 必须报红。

### P3-3 —— 部署镜像一致性（当前**全绿**，值得记一笔）

实测逐文件 SHA256 比对 `C:\Users\Administrator\.agents\skills\` 与 `D:\dsh\n2v-kit\skills\` 的 58 个文件：**0 处不同**。方向性差异只有一个：

- 仓内有 `skills\_common\AGENT-CONVENTIONS.md`，部署也有（`_common\AGENT-CONVENTIONS.md`，9 734 B）—— **两边都在**。
- 部署侧另有 6 个技能（`computer-use` / `find-skills` / `hindsight-coding-agent` 82 043 B / `network-doctor` / `orca-cli` / `orchestration`），**只存在于部署，不在本仓**。其中 `hindsight-coding-agent\SKILL.md` **82 043 B**，超过 `contextBomb.minBytes`（32 768 B）会被拦，但它**不在任何读全门禁的清单里**（`_chk-skills-read.mjs:39-42` 只写死 2 个技能）。
- **建议**：给 `_chk-skills-read.mjs:39-53` 的写死清单加一条门禁 `_chk-skills-read-list.mjs`：`%USERPROFILE%\.agents\skills\*\SKILL.md` 里**每一个**技能都必须在 `SKILLS` 或 `REPOS`（或显式的 `EXEMPT` + 理由）里出现。这也顺手把 `aigc-publish`（6 册，branch 门管着，读全门禁却不管）纳进来。
- **验收**：当前必须报红（`aigc-publish`、`hindsight-coding-agent`、`computer-use`、`find-skills`、`network-doctor`、`orca-cli`、`orchestration` 共 7 个未声明）。

---

## 7. 附：本次审计的原始证据文件

均在 `D:\dsh\n2v-kit\docs\_audit-tmp\`（**审计中间产物，可删**）：

| 文件 | 内容 |
|---|---|
| `deploy-tree.txt` / `repo-skills-tree.txt` | 部署与仓内技能树（59 / 47 行） |
| `linecounts.txt` | 全部目标文件行数 + 字节数 |
| `o_*.txt` | 17 个脚本的落盘输出（含 exit code 汇总 `summary.tsv`） |
| `branches.txt` | live `rules.json` 的 24 条 branch 映射全文 |
| `rules-3way.txt` / `rules-diff.txt` | 三份 `rules.json` 的差异（**live 比 bundle 多 `exp:script-adapt`**） |
| `measure.txt` | §3 的 token 实测量表 |
| `manifest-cmp.txt` | MANIFEST 与磁盘的对账 |
| `costgate-tree.txt` | 插件目录（含 `gate-v4.js` 43 217 B / `gate-v5.js` 50 824 B / `rules.json` 54 371 B） |

**复现关键结论的三条命令**：

```powershell
# ① 回执门禁可以在从未读过任何技能的情况下被"合法"签发（自己看 :71-90）
cd <项目目录>; node <chain>\_chk-skills-read.mjs . --write; node <chain>\_chk-skills-read.mjs .   # → exit 0

# ② live 与 bundle 的 rules.json 不是同一份（假绿）
node -e "const f=require('fs');const a=f.readFileSync('C:/Users/Administrator/.dsh/profiles/node_modules/@dsh-local/cost-gate/rules.json','utf8');const b=f.readFileSync('D:/dsh/n2v-kit/packages/n2v-kit/plugins/cost-gate/rules.json','utf8');console.log(JSON.parse(a).branches.maps.length, JSON.parse(b).branches.maps.length)"   # → 24 23

# ③ branch 门的证据可从命令文本伪造
#    跑 `echo _skill-for.mjs assets`，然后 write 到 assets/ 下任意文件 ⇒ 当前不会被 branch 门拦
```

---

*报告完。本轮未修改仓内任何既有文件；仅新建本文件 `docs/AUDIT-ENFORCEMENT-2026-10.md` 与 `docs/_audit-tmp/` 下的临时证据文件。*

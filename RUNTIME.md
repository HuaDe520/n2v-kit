# RUNTIME.md —— 这套系统的常驻件与统一启停入口

> 起因（用户原话）：
> 「看门狗什么也不会被调用技能的 agent 自己开，开了之后**我关 agent 后没法手动关看门狗**」
> 「确认面板、门控、看门狗这些**没有统一管理**」
>
> 结论：以前 4 个常驻件散在 3 个地方、各有各的启动命令，而"脱离启动"的看门狗
> **根本没有停止入口**。现在统一到一个文件：`D:\dsh\n2v-kit\kit.ps1`。

---

## 1. 一句话用法

```powershell
powershell -ExecutionPolicy Bypass -File D:\dsh\n2v-kit\kit.ps1 status          # 看谁在跑（只读，随便跑）
powershell -ExecutionPolicy Bypass -File D:\dsh\n2v-kit\kit.ps1 stop watchdog   # 关掉看门狗（你最需要的那条）
powershell -ExecutionPolicy Bypass -File D:\dsh\n2v-kit\kit.ps1 stop all        # 全关
powershell -ExecutionPolicy Bypass -File D:\dsh\n2v-kit\kit.ps1 start all       # 全起
powershell -ExecutionPolicy Bypass -File D:\dsh\n2v-kit\kit.ps1 restart comfy   # 重启 ComfyUI
```

名字只有 5 个：`workbench` ｜ `workshop` ｜ `comfy` ｜ `watchdog` ｜ `all`
加 `-DryRun` = 只打印"我打算干什么"，绝不真动：`... kit.ps1 stop all -DryRun`

---

## 2. 常驻件总表

| 名字 | 端口 | 是什么 | 怎么起的 | agent 会自己开吗 |
|---|---|---|---|---|
| `workbench` | **8898** | 小说改编工作台（`serve-workbench.mjs`，确认面板/IDE 那个界面） | `kit.ps1 start workbench` | **会** |
| `workshop` | **8899** | 剧本生视频工坊（`stv-server.mjs`，**必须带 `STV_OUTPUT_ROOT=D:\dsh\output`**） | `kit.ps1 start workshop` | **会** |
| `comfy` | **8188** | ComfyUI 出图/出视频后端（`--use-sage-attention`，约 8 秒才 READY） | `kit.ps1 start comfy` | 通常是你自己开 |
| `watchdog` | 无 | 4 个"脱离启动且原来没有停止方式"的守夜脚本：`_watchdog.mjs`、`_t23-night-watch.mjs`、`_t27-watch-p014.ps1`、`_t27-watch-verify.ps1`（另含 `_tNN-*-watch*` 同类） | **不能手动 start（故意的，见 §4）** | **一定会** |

**端口对应关系记不住就记住一句**：`8898=看小说`（工作台）、`8899=做视频`（工坊）、`8188=出图`（ComfyUI）。
浏览器打不开哪个，就 `kit.ps1 status` 看哪个 `DOWN` / `HUNG`。

---

## 3. 以后怎么自己关（照着做就行）

1. **先看**：`kit.ps1 status` —— 一行一个服务，`UP`=正常在服务、`HUNG`=进程活着但端口不响应（**卡死，要重启**）、`DOWN`=没跑、`clean`=没有看门狗在跑。
2. **只关看门狗**（最常用）：`kit.ps1 stop watchdog`。它会打印"关之前什么状态 → 打算关哪个 pid → 关之后什么状态"，你能**亲眼看见真的关掉了**。
3. **全关**（关 agent 前想彻底清干净）：`kit.ps1 stop all`。
4. **不确定就先演习**：`kit.ps1 stop all -DryRun`，只列计划不动手。

`HUNG` 是最值得注意的状态：**进程还在、端口不响应 = 已经卡死**。
以前这种情况只能去任务管理器猜，现在 `kit.ps1 restart <名字>` 直接解决。

---

## 4. 为什么 watchdog 不能 `start`

看门狗是**按需**跑一次任务的东西，不是常驻服务。历史上它们是被 agent
"为了等某个长任务"临时起的，起完就忘了关，于是你关掉 agent 后它们还在跑。
所以 `kit.ps1 start watchdog` **故意不做事**（只提示你一句）：想跑守夜就明确去跑那个具体脚本，
跑完用 `kit.ps1 stop watchdog` 收尾。**没有"顺手帮你起一个"这种入口了** —— 这正是你的抱怨源头。

---

## 5. 设计上的 4 条硬保险（别"简化"掉）

1. **探活是真连 TCP**，不看进程在不在。所以能区分 `UP` 和 `HUNG`。
   （经验：`curl --retry` 治不了"进程活着但已卡死"；`Get-NetTCPConnection` 还可能静默返回空。)
2. **stop 只认"入口脚本"，绝不按裸关键词扫进程**：只有命令行里那个**以 `_` 开头的脚本文件名**
   （`_watchdog.mjs` / `_tNN-...-watch...`）才算数，因此**它永远杀不掉自己**，也不会误杀只是"提到这个文件名"的进程。
3. **绝不把 agent 宿主当看门狗杀**：agent 启动的进程命令行里带着整段脚本正文
   （含 `dsh-subprocess-local`），会被显式排除 —— 否则"关看门狗"会把 agent 自己关掉。
4. **每个动作前后各打一次状态**，你能看见"真的关掉了"；`-DryRun` 只打印不执行。

⚠️ 已知遗留：项目根目录原有的 `_stop-watchers.ps1` 用的是**早期版本的匹配逻辑**，有两个实测漏判/误判（都在 `kit.ps1` 里修掉了）：
1. 它只取命令行里"**第一个**像脚本的 token"——遇到 `cmd /c ""node.exe" "script"` 这种带引号的启动方式，
   第一个 token 是 `node.exe`（或 `cmd.exe`），于是**真看门狗被漏判**（引号还会挂在 token 尾巴上，破坏 `.mjs$` 锚定）。
   正解：去掉所有引号 + 扫**全部** token。
2. 反过来，DSH 的 shell 命令行形如 `powershell.exe -Command "<整段脚本正文>"`，
   只要正文里出现过看门狗文件名，**shell 自己就会被当成看门狗** —— 停它 = 把 agent 自己关掉
   （实测退出码 `4294967295`，且后面语句全不执行）。正解：**排除带 `-Command` 的进程**；
   真·脱离看门狗是 `node.exe "...\_tNN-...-watch.mjs"`，不带 `-Command`，所以零损失。
建议下一步把 `_stop-watchers.ps1` 改成转调 `kit.ps1 stop watchdog`，避免两套逻辑继续漂移。

---

## 6. 环境事实（排错时先看这三条）

- **日志**：工作台 `D:\dsh\script-to-video-ui\n2v-workbench.log`；工坊 `...\stv-server.log`；
  ComfyUI `D:\dsh\comfy-out.log` / `comfy-err.log`（**`comfy-err.log` 里应有 `Using sage attention`**）；
  ComfyUI 重启记录 `D:\dsh\comfy-restart-accel.log`（含 `READY after Ns`）。
- **"逃逸启动"是什么意思**：用 WMI（`Win32_Process.Create`）起进程，父进程是系统服务 `WmiPrvSE.exe`，
  所以这些服务**能活过 DSH 重启**；反过来它们也不会随 agent 关闭而消失 —— 这就是必须有个统一停止入口的原因。
- **本机只有 Windows PowerShell 5.1（没有 pwsh 7）**：`.ps1` 一律**纯 ASCII**（`kit.ps1` 已保证：22176 字节、零非 ASCII 字符、无 BOM）。

---

## 7. 🔴 `sync.mjs`（三处部署的同步器）—— **它的 `--force` 曾经把工作副本覆盖成旧镜像**（2026-10-07 gen31 实测）

**事故经过（不是推测，是当场丢过一次数据）**：
在**工作副本** `D:\dsh\output\experience\MAINTENANCE.md` 写好一条经验后，跑
`node sync.mjs --go --dir proj2kit --only experience --force`（因为工具提示"目标比源新 ⇒ 拒绝覆盖"），
它打印 **`✅ 同步 2｜跳过 0｜校验失败 0`** —— 而**实测结果是把仓里那份旧镜像覆盖回了工作副本**，
刚写的内容没了、文件 mtime 还**倒退**。判据：跑完之后
`(Get-FileHash D:\dsh\output\experience\MAINTENANCE.md)` **等于** `(Get-FileHash D:\dsh\n2v-kit\experience\MAINTENANCE.md)`
—— 两边**逐字节相同**，而替换前的源与之不同 ⇒ **源被目标覆盖了**。

**三个根因（全部已修）**：
1. **方向按"位置"猜**：旧代码是 `from = DIR==='kit2proj' ? src : dst`，而 `experience` 那一对的 `src` 恰好是**工作副本**
   （真相反着）⇒ `--dir proj2kit` 在这条链上解析出的两个路径**与名字语义相反**。
2. **相对路径没相对同一个根拼**：skills 那类 target 的根已是**子目录**，再 `path.join(root, 'skills/x/SKILL.md')`
   就写进一个**不存在的嵌套路径**，真目标一个字节没动而工具照样报 ✅。
3. **mtime 被当成主判据**：两份文件同毫秒写入时 `toM > fromM` 随机成立 ⇒ 正常同步被判成"目标更新"而挡下
   （本机还存在 345.9 h 量级的时钟/时区偏差，见经验分册 `by-scene/encoding-paths.md` 第 114 条那类坑）。

**修法（每条都有反测）**：
- 每个 target 只声明**角色**（`kitRoot` / `projRoot` / `truth`），方向**按角色解析**，不按位置猜；
- **方向不许跨越真相侧**：`skills`/`chain`/`plugins` 真相在仓 ⇒ 只许 `kit2proj`；`experience` 真相在工作副本 ⇒ 只许 `proj2kit`。
  反向默认**一律拒**；确实要用镜像恢复工作副本时，**显式**加 `--allow-truth-overwrite`（它会打印"正在覆盖真相侧"）。
- **`--force` 只管"覆盖较新目标"，不管方向** —— 别再拿它当"我知道我在干什么"的开关；
- **拷贝前后各量一次 SHA 并打印**（源必须不变、目标必须等于源）："打印 ✅ 已同步"**不能**替代量测，这正是事故的直接教训。

**用法**：
```powershell
node D:\dsh\n2v-kit\sync.mjs --check                                   # 只报（门禁用的就是它，默认不改任何东西）
node D:\dsh\n2v-kit\sync.mjs --go --dir proj2kit --only experience     # 工作副本 → 仓镜像（经验的合法方向）
node D:\dsh\n2v-kit\sync.mjs --go --dir kit2proj --only skills         # 仓的技能 → 部署（技能的合法方向）
node D:\dsh\n2v-kit\sync.mjs --go --dir kit2proj --only skills --prune # 额外清**镜像侧多余项**（默认关，见 §7.1）
```

### 7.1 `--prune`（2026-10 gen32 新增）—— 补上"只增不删"这个洞

**为什么要有它**：`sync.mjs` 的 `compare()` 只走**源侧**清单 ⇒ 它天然看不见"镜像侧多出来的文件"
（作者原话：「只报"源有而副本缺/不同"，不管副本多出来的」）。后果是
**任何"删"操作都只作用于源侧，镜像侧永久残留** —— 实测：仓里清了技能侧 `.bak`，
部署侧那 5 份一直留到 gen32（422 KB）；它们**永远不会**被 `--check` 报出来。

**四条限制（缺一不可，都不要"简化"掉）**：
1. **必须 `--prune` ＋ `--go`**：只给 `--prune` 不带 `--go` 会打印「只读不写」；
   完全不给自己就等于旧版行为，**一模一样**。
2. **只清镜像侧，真相侧一个字节不碰**（写真相侧＝丢数据，见本文档上方那起事故）。
   每条删除前还做一道硬断言：解析后的绝对路径必须落在镜像侧之内，否则**拒绝删除**。
3. **逐 target 显式声明 `prunable: true`** —— 目前只有 `skills` 与 `plugins` 开。
   🔴 **`chain` 与 `experience` 一律拒绝**，理由是硬的：
   · `chain` 是**"并入项目根"、不是镜像** —— 项目根有成百个项目自有文件，
     对它做"删掉镜像侧多余项"会把**整个项目删光**；
   · `experience` 是 **agent 正在写的工作副本**（真相侧）。
4. **命中该 target 的 `skip` 正则一律跳过** —— `last-mount.json`（插件挂载时自写的运行态文件）、
   `*.bak`（经验仓库的**孤本**，SYSTEM-REVIEW §2.0 更正：那批要留）因此天然安全。
   且每条**先打印 sha256 再删、删完回读确认**（"打印 ✅"不能替代量测 —— gen31 事故的直接教训）。

> 安全用法：先 `--check --prune` 看清"多余几个"，再决定要不要 `--go ... --prune`。

### 7.2 ⚠️ `sync` 会**穿透符号链接写进 git 跟踪的文件**（2026-10 gen32 实测）

`%DSH_HOME%\profiles\web\node_modules\@dsh-local\n2v-kit` 是一个 **SymbolicLink**，
指向 **`D:\dsh\n2v-kit\packages\n2v-kit`** —— 也就是**指回仓库内部**。

于是 `sync.mjs --only plugins` 的 **bundle 侧目标会穿透这个链接、直接改仓里那份副本**：
- 现象：跑完 `--go` 后 `git status` 多出一条
  `M packages/n2v-kit/plugins/<插件>/<文件>`（实测：改 `plugins/cost-gate/rules.json` 后，
  bundle 副本也被同步改写，**需要一并提交**）；
- 这**不是 bug**（bundle 本来就该镜像源），但它是"**同步会污染工作区**"的现场 ⇒
  **`--go` 之后务必 `git status` 看一眼**，把镜像副本和源**放进同一个 commit**，
  否则会出现"源改了、镜像没提交"的历史不一致；
- 两个路径**不是硬链接**（`fsutil file queryfileid` 显示不同 File ID）⇒ 是**两份独立文件**、
  由 sync 维持一致 ⇒ 别手动只改一边。

📌 这也解释了为什么本仓的 `plugins/` 与 `packages/n2v-kit/plugins/` 会同时出现在提交里。

**反测**：`node D:\dsh\n2v-kit\_t31-sync-dirtest.mjs` —— 全在 `%TEMP%` 沙箱里对拷，**9/9 通过**才允许碰真数据。
🔴 **纪律：改完任何"双份"文件，先 `--check`；要同步先跑反测；碰经验仓库前先备份 SHA。**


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

> 2026-10-19 注：这是旧 `kit.ps1` 段；`kit.mjs` 现在是 7 个名字，另加 `monitor`、`comfywatch`；
> `watchdog` 只续跑（`--no-heal`），`comfywatch` 只做 ComfyUI/工坊自愈。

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

---

## 9. 统一入口 `kit.mjs` + 管理器（2026-10-18）

散落的 `run-*.cmd` / `start-*-escaped.ps1` / `ensure-*.cmd` 已收敛到一个 Node 入口：
**`D:\dsh\n2v-kit\kit.mjs`**（`kit.ps1` 保留为旧入口，不再是首选）。

```bash
node D:/dsh/n2v-kit/kit.mjs status
node D:/dsh/n2v-kit/kit.mjs start|stop|restart [workbench|workshop|comfy|watchdog|comfywatch|monitor|manager|all]
node D:/dsh/n2v-kit/kit.mjs open [workbench|workshop|manager]
node D:/dsh/n2v-kit/kit.mjs logs [name] [lines]
node D:/dsh/n2v-kit/kit.mjs sync [--check | --go --dir ... --only ...]
node D:/dsh/n2v-kit/kit.mjs doctor
node D:/dsh/n2v-kit/kit.mjs shortcuts
```

- **起服务不再弹控制台**：`kit.mjs` 用 WMI `Win32_Process.Create` + `Win32_ProcessStartup.ShowWindow=0`
  启动（脱离 DSH job object，DSH 重启后服务仍在），日志直接写文件，不经过 `cmd /c start`。
- **管理器**：`node kit.mjs start manager` → `http://127.0.0.1:8890/`，可看状态、起停、打开、
  读日志、跑 `sync --check`、修快捷方式。两个工作台右上角都有「🧰 管理器」入口。
- **续跑/服务看护拆分（2026-10-19）**：`watchdog` 只跑 `watch-batches.mjs --no-heal`（只续跑，
  **不拉 ComfyUI**）；`comfywatch` 只跑 `watch-services.mjs`（ComfyUI/工坊自愈，**不续跑**）；
  `monitor` 仍只是健康轮询。ComfyUI DOWN 时续跑看门狗会跳过重启，等 comfywatch/人处理。
  续跑判据已加驱动进程存活检查 + 3 次/6h 预算 + 5/15/45 分钟退避 + `paused/noRestart`；
  调研与剩余 TODO 见 `docs/BATCH-RESUME-RESEARCH.md`。
- **桌面快捷方式**：`kit.mjs shortcuts` 建/修 3 个（n2v 工作台 / s2v 工坊 / 服务管理器），
  目标统一为 `wscript.exe D:\dsh\n2v-kit\launch.vbs <action>`（隐藏窗口，零控制台）。
- **确认面板**：n2v 工作台每个会话有「🗄 归档」→ 收进「已归档会话」折叠区（`↩ 恢复` 可回）；
  每个会话有「▾ 收起」；待确认超过 3 组时按「显示其余 N 组」展开。
- **已退役的启动器**：`script-to-video-ui/_legacy-launchers/`（`n2v-launcher.cmd`、`启动工坊.cmd`、
  `watchdog.ps1`、`dialog-watch*.ps1`），原因与替代写在该目录 README。
- **s2v 工坊修复（2026-10-18）**：`stv-server.mjs` 的 DSH RPC 还是 0.1.5 的旧写法（点号方法名 + 裸 payload），
  在 0.2.1-rc2 上 `/api/sessions`、`/api/send` 已经 404/502；已改为斜杠方法名 + `args` 包装 +
  browser-trust cookie + `charset=utf-8`，`/api/sessions` 实测恢复 200。
- **快捷方式现在两处都建**：桌面 + 开始菜单（`kit.mjs shortcuts --check` 可核）。
- **项目级工作台同步**：`node kit.mjs workbench-sync <项目名|--all>` 把
  `chain/_workbench/{build-workbench.mjs,workbench.template.html}` 铺到项目（旧文件先备份 `.bak-<时间>`）。
  `doctor` 会列出每个项目的 builder/template 是 `ok` / `STALE` / `missing`。
- **确认状态单写锁**：`shared/state-store.mjs` 提供 `withLock/withLockAsync + writeJsonAtomic`；
  工作台的 `syncReviewToConfirm` 已用它包住「读-改-写」；confirm-panel 插件侧也已加 `withLockAsync`
  （同路径 ESM 缓存 ⇒ **重启 DSH 后生效**）。
- **批量处理**：待确认组有「✅ 本组剩余 N 项全部通过」（走插件的 `respond`，会弹一次确认框）。
- **⚠️ 插件改动加载**：confirm-panel 的锁/归档过滤已通过 `index-v22.js` 新文件名加载；工作台内联 UI 改动即时生效。
- **插件统一整理（2026-10-18）**：唯一源 = `n2v-kit/plugins/`；`packages/n2v-kit/plugins` 与
  `profiles/node_modules/@dsh-local/*` 是镜像。`node kit.mjs plugins status|check|sync|clean`
  可看三处哈希、同步、把 `gate-v4.js` / `*.bak-*` / `index.js.v*-bak-*` 移进 `n2v-kit/_legacy/plugins/`。
  当前：19 个文件三处一致、0 漂移、0 待归档。
  `cost-gate/index.js` 已从转发 v4 改为转发 v5；当前活动文件是 `gate-v6.js`（带统一开关守卫），v5 保留。
  管理器 8890 也加了「插件体检」按钮。
- **统一开关（2026-10-19）**：`D:/dsh/n2v-kit/config/features.json` 是唯一开关文件；
  管理器面板「插件与门控」可直接切换并「全部启用/停用」。键：
  `askGate / costGate / confirmPanel / confirmPanelClient / toolManager / skillPalace`。
  门控每次调用读文件（改开关不必重启）；confirm-panel 的 `/confirm3` 与工具会按开关返回 503/禁用。
  全部行已收进 `@dsh-local/n2v-kit` bundle（plugin_manager 只有 n2v-kit 一个 bundle entry）：
  `ask-gate→gate-v2.js`、`cost-gate→gate-v6.js`、`confirm-panel-host→index-v22.js`、
  `confirm-panel-client`、`n2v-tools-ui`、`n2v-tools`；行由 bundle 的 `packages/n2v-kit/cordis.patch.yml` 提供。
  开关只控制运行行为，不卸载行；侧栏入口开关在客户端加载时读取，**刷新页面后图标隐藏/出现**。
  想一次性卸载全部，直接在 plugin_manager 里关 `@dsh-local/n2v-kit` bundle。
- **agent 原生工具（2026-10-19，2026-10-21 增至 12 个）**：`n2v-tools` host 插件注册 12 个工具，agent 不必手拼 bash：
  `n2v_service`（status/start/stop/restart/open/ensure；拒绝 stop manager、拒绝 start all）、
  `n2v_watchdog`（status/start/stop/ensure；target=watchdog 只续跑、comfywatch 只自愈、monitor 健康轮询、all 全含）、
  `n2v_sync`（check 默认只读；run 必须显式 dir+only，experience 只许 proj2kit）、
  `n2v_features`（get/set 统一开关）、
  `n2v_send`（project=当前绑定代 / session=点名某一代 / action=sessions 列会话）、
  `n2v_handoff`（`preview` 零副作用 / `run` 真换代；**项目模式**：`project=` 走绑定表 + `expect_gen` 幂等闸门；
  **通用会话模式**：不给 `project` 时任意会话可用——按同 cwd 建新一代、旧会话改名存档；n2v 绑定会话会被拦下提示改用项目模式）、
  `n2v_ctx`（上下文压力+运行态+第几代；换代判据）、
  `n2v_comfy`（status/queue/interrupt/restart，卡死自救）、
  `n2v_check`（跑 `_run-gates.ps1` 全套 / list 列门禁；**顺带核宫殿索引与偏好注入是否漂移**）、
  `n2v_palace`（status/check/rebuild/routes/play/search；经 manager 8890，专治"改了分册没重建索引"）、
  `n2v_prefs`（status/list/add/inject/due；`add` 一次写全新真源+镜像 user-profile+重建 prefs-inject）、
  `n2v_video`（**读视频：下载→转写→抓帧**；action=read/transcript/frames/probe/list；B 站走 9223 登录 Edge 拿 1080p、
  字幕不可信自动回退 whisper；帧带时间码+网格图；缓存 `D:\dsh\video-reads\`；核心 `tools/video/videoread.py`）。
  工具在 bundle 的 `n2v-tools` 行；当前 monitor 已 RUNNING，
  watchdog/comfywatch 未自动启动（分别续跑/拉起服务，需显式 ensure）。
- **侧栏「工具管理器 + 技能宫殿」（2026-10-19）**：`n2v-kit/plugin-tools-ui/` 以 `@local` 插件注册
  两个 `sidebar.panellist` 入口（工具管理器 / 技能宫殿）+ 两个 `main` 面板。面板是**原生 React**
  并使用 DSH 主题 token（不再 iframe，所以和当前皮肤一致）；管理器数据来自 8890（已加 CORS），
  技能宫殿数据来自 `/api/palace` 与 `/api/palace/route`（渲染 n2v-kit/palace 的房/桩/路线）。
  安装/修复：`node kit.mjs ui-plugin sync --go`（复制到 `profiles/web/node_modules/@local/n2v-tools-ui`
  并补 `packages/n2v-kit/cordis.patch.yml` 的 `n2v-tools-ui` 行；bundle 重载后生效）。
  ⚠️ `plugin_manager install_bundle` 在本机因 profile 依赖 `@dsh-ops/bash-win32-x64@0.2.1`
  在 npmmirror 缺失 / npmjs 超时而失败，故走本地安装；升级/重装 profile 后重跑 `ui-plugin sync`。
- **看门狗策略 + 交接按钮（2026-10-20）**：工具管理器面板新增「自动交接看门狗」卡片
  （总开关 / 自动换代 / 只提醒一次 / 软硬阈值 k / 活跃窗口 h / 自动换代等待 min；读写 8890 `/api/watchdog`）。
  composer 输入框左侧新增 **「⇄ 交接」按钮**（`conversation.input.left` 槽）：点击先 `POST /n2v/handoff`
  preview → 确认后 run；同源路由由 n2v-tools 提供，复用 `n2v_handoff` 工具逻辑。改客户端后需**刷新页面**
  才生效（`node kit.mjs ui-plugin sync --go` 复制文件；无 dev watcher 时不会热更新）。
- **交接 × PUA / 专家 / 上下文面板（2026-10-21）**：用户原话「让n2v的自动交接功能与pua和专家插件联动…（如果模型可以召唤专家的话,不行的话做个联动让他行）」＋「交接和上下文面板也联动一下」。
  1. **接手指令多两块**（工作台 `autoSwitchProject` 与插件 `n2v_handoff` 共用 `shared/handoff.mjs`）：
     `【PUA 接力】` —— 交接单里有 `PUA: on · mode=… · level=… · failures=…` 就**原样引用**这一行并展开接力纪律（PUA 状态存各会话命令日志里、**不跨会话传递**；没这一行不注入）；开关 `.auto-handoff.json` 的 `pua`（auto/true/false）。
     `【专家加载】` —— 原生 `summon_expert` 优先、没有就用桥；开关 `experts`（auto/true/false）。
     **预览现在回显 `wouldInstruction`/`extras`** ⇒ 交接测试不必真拉会话就能核验指令（成本纪律 §6.5 仍然有效）。
  2. **专家桥**：`shared/agency.mjs`（包发现/启用名单/人格读取的唯一解析口）+ `tools/expert.mjs`（`list|show|doctor`）
     + 插件工具 **`n2v_expert`**（同一份实现）。名单读 profile 的 `cordis.patch.yml`→`cordis.yml` 里 `agency-agents.config.enabled`
     —— **不绕过用户的启用/禁用选择**（未启用要 `--any` 才读得到）。原生工具是否存在由会话自己看（桥不猜）。
  3. 🔴 **2026-10-21 纠偏**（用户原话「**上下文面板可以辅助是否交接的判断,不同代会话肯定不用同一个上下文面板的啊**」）：
     面板是**单代**的 ⇒ 联动点改为**跨代视图** `GET /n2v/generations?session=<sid>`：按 `.project-sessions.json`
     把同项目各代并排（占用/档位/是否在跑/是否还存在），按"档位+是否在跑"给建议，并附其它活跃项目当前代；
     数据直接取宿主 `session.list` 投影（不需要令牌、不依赖工作台）。原来的"本代就绪 + 按钮"保留但不再是重点。
  3-b. **上下文面板 × 交接（第一版实现，供追溯）**：`plugin-tools-ui/client.js` 的 `installContextHandoffBridge` 把 **dsh-context 的 Context 面板包一层**
     （包"当前生效的那一个"，所以能与 dsh-cost-meter 的费用块叠加），底部加「⇄ 交接就绪」：压力=**面板同一份 `contextPressure` 投影**，
     阈值/代数/开关来自同源只读端点 **`GET /n2v/handoff/state`**（3080，无 CORS），「预览→确认交接」走同一条 `POST /n2v/handoff`。
     没装 dsh-context ⇒ 静默跳过。
  4. **`n2v_ctx` 修两处**：阈值改为**读工作台真实配置**（旧文案 24%/48% 是 2026-10-20 改 50%/75% 前的过期数）；
     修掉"非绑定会话下 `gen: undefined` ⇒ 工具输出不是 lossless JSON ⇒ 整次调用报错"（实测复现：本会话即非绑定）。
  5. **技能规约**：`skills/_common/AGENT-CONVENTIONS.md` 新增 §5「专家加载」/§6「交接时的 PUA 状态」；
     n2v/stv 两份 SKILL 启动协议各加一行（专家与 PUA）；`stages/08-handoff.md` 交接单模板加「五、PUA 状态」；
     `stages/06-workbench-handoff.md` §6.5-b/§6.5-c 记录联动与专家桥。
  ⚠️ **2026-10-21 再补（用户问「mcbrain 到阈值了没收到提醒,交接后也不知道关目标」）**：
  · 看门狗新增 `watchAll`（默认开）：**未绑定会话**也提醒（只提醒不自动换，每会话每档一次，`.watch-sessions.json`）；
  · 交接新增 goal 处理：接手指令带【目标（goal）】块，交接成功后自动 `goal-pause` 旧代活动目标
    （走 `POST /n2v/session` 无令牌代理），新工具 `n2v_goal`（status/pause/complete/clear）；开关 `goalPause`。
  · 另：工作台 RPC 令牌失效时看门狗会静默 401（本次实测 48 次），恢复靠 `/n2v/session` 代理（v15 重启后生效）。
  ⚠️ **2026-10-21 PUA 纠偏（用户：「感觉pua交接时没继承啊」）**：PUA 块原来只在交接单写了 `PUA: on` 时注入，
  而**没有任何项目写过** ⇒ 从未生效。现改为**直接读宿主 `puaConfiguration` 服务**（`store.configuration`），
  交接成功后用 `store.configure(新会话,{enabled,mode,flavor})` 在**新代真正打开 PUA**（与 `/pua config` 同一套事件）；
  指令块按「已武装 / 待写回」两种措辞（通用模式先武装再投递，项目模式事后武装）。
  ⚠️ **2026-10-21 专家派发行为写进技能（用户：「给n2v技能里写上在安装专家插件时联动的派专家行为」）**：
  · `_common/AGENT-CONVENTIONS.md` §5.4 派发协议（三态检测 `native/bridge/off` → 交接单 `Expert:` 行）、
    §5.5 按阶段派发表（叙事学家/视频提示词工程师/数据修复工程师/AI 工程师；表外不派）、§5.6 装了 vs 没装；
  · n2v/stv 两份 SKILL 启动协议各加 ③-d 一行；n2v 分册 01/02/03/04 各加「[追加·派发]」指针；
  · 判据：`chain/_chk-skill-split.mjs` 逐行还原仍绿（追加行不影响原行存活）。
  ⚠️ **副作用（预期）**：改了 SKILL.md / AGENT-CONVENTIONS 的行数 ⇒ 各项目 `.skills-read.json` 回执**过期**，
  下次 `_chk-skills-read.mjs` 会要求重读（设计如此：技能变了就得重读，见 §1 三级读法）。
- **技能宫殿 v2（2026-10-19）**：6 个页签：概览 / 路线 / 房间 / 偏好 / 搜索 / 体检。
  房间可下钻桩位正文；搜索遍历 200 桩正文；体检跑 `_chk-palace`、重建跑 `build-palace.mjs`。
  **偏好维护（per-record）**：真源 = `output/experience/prefs/user/pref-*.md`（frontmatter + 逐字 body）。
  `prefs-store.mjs` 负责迁移/新增/取代/确认/SM-2 复习/注入；`user-profile.md` 仍是技能启动入口，
  新增偏好会镜像追加（带备份），迁移只读旧文件不改它。18 条已迁入；`prefs-inject.md` 为生成文件
  （1024 token 预算、importance×confidence 排序、160×0.9^i 截断）。API：
  `/api/palace/preferences`（GET/POST）、`/preferences/review|confirm|inject`、
  `/api/palace/room|slot|search|check|rebuild`。仍未做：engram 式版本锁/实体/时间线/导出。


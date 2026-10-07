# 分册 · 编码 · 路径 · Windows 脚本

> ## 🚩 什么时候**必须**读我：**要写 `.cmd`/`.ps1`/`.mjs`、要往命令行或 HTTP 里传路径、要跨进程传参之前**
> **怎么保证不靠记性**：跑 `node <项目>/_exp-for.mjs encoding-paths` —— 它会把本册打出来，并列出本场景必须跑的门禁。
> 本场景相关门禁：`Get-ChildItem _batch*.json | % { ConvertFrom-Json }`（JSON 校验）｜ 写 `.cmd` 后自查 **CRLF + 纯 ASCII**
> 规则来源：2026-09-23 从 `by-scene/handwritten-data.md`（原超 300 行预算）**逐字拆出**的第 101 / 104 / 114 / 115 / 132 条；
> 改动请改分册，并在必读层「场景索引」里保持指向。（依据：MAINTENANCE `§6` 分册超 300 行按子场景拆）
> ⚠️ 本机 `pwsh` 工具 ＝ Windows PowerShell **5.1**（第 104 条）—— 本册一半的坑都由它派生。
> 🔗 **同族但不在本册**：第 **39** 条（`.cmd` 必须 CRLF+纯 ASCII ／ `.ps1` 要 BOM 或纯 ASCII ／ `Stop-Process` 自匹配自杀）、
> 第 **40** 条（脚本里取自身目录**不能用** `URL.pathname` 那种写法 —— 中文/空格路径会被百分号编码，产物落进假目录；
> 正解是 `fileURLToPath`）**仍在 `handwritten-data.md`** —— 那两条属更早的「36~65」号段，整块未拆，以免割裂该号段已写明的出处。

---

## 101. **PowerShell 生成的 JSON/文本文件带 BOM ⇒ Node 读它会报"JSON 不合法"，而文件看着完全正常**（2026-09-13 gen17）
- **现象**：用 `Set-Content -Encoding UTF8` 写一个批次 JSON（内容无误），`node _stv-img-batch.mjs <它>` 立刻报
  `SyntaxError: Unexpected token '﻿', "﻿{ "jobs":"... is not valid JSON` —— 报错里那个**看不见的字符**就是 BOM（`\uFEFF`）。
  ⚠️ Windows PowerShell 5.1 的 `-Encoding UTF8` **默认写 BOM**（`utf8NoBOM` 才有），而 **Node 的 `JSON.parse` 不容忍 BOM**。
- **对策**：① 写 JSON **一律用编辑器的写文件工具**（本项目实测无 BOM，`JSON.parse` 直接过）；
  ② 必须在 shell 里生成时用 `[System.IO.File]::WriteAllText($p, $s, (New-Object System.Text.UTF8Encoding $false))`；
  ③ 已经写坏的，`Get-Content -Raw` 读出再走 ① 重写（**不要**用 `Set-Content -Encoding UTF8` 修，会再带一次 BOM）。
- **判据**：报错信息里出现 `Unexpected token '﻿'` 且**光标前是个像 `{` 的字符** ⇒ 先查 BOM（`Format-Hex` 看前 3 字节是否 `EF BB BF`）。
- **复用点**：所有"shell 写文件 → Node/Python 读"的交接处。同族已知坑：硬规则 40（BOM）、41（JSON 引号）、66-b（GBK 控制台打印 emoji）。
  📌 **一般规律：跨语言边界传文件时，"编码/前缀/换行"这三样是隐形契约，出问题时报错位置永远指不到真凶。**

## 104. 🔴 **本 harness 的「pwsh」其实就是 Windows PowerShell 5.1 —— 39 / 66-b / 101 三条编码坑的根因全在这一条**（2026-09-13 gen18）
- **现象**：工具说明写的是 `pwsh -Command`，但 `$PSVersionTable` 实测 = **5.1.26100.9444 / PSEdition=Desktop**，
  且 `Get-Command pwsh` **根本不存在**（本机只有 `powershell.exe`）。⇒ 那些"只有 PS 5.1 才成立"的坑
  （`-Encoding UTF8` 写 BOM、无 BOM 的 UTF-8 被当 GBK 读、控制台 GBK 代码页）**在本 harness 上全部成立**；
  这也解释了为什么"以为在 pwsh 7 上"却反复踩 39 / 66-b / 101。
- **同日同机实测三条（可复现；判据＝前 3 字节 / 退出码 / 报错文案）**：
  ① `'{"a":1}' | Set-Content -Encoding UTF8` ⇒ 产物前 3 字节 **EF BB BF**（带 BOM）；
  ② **无 BOM** 的 UTF-8 `.ps1` 含中文 ⇒ `The string is missing the terminator`、**exit=1**（中文把引号撕裂）；同内容**带 BOM** ⇒ 正常 exit=0；
  ③ `python -c "print('中文')"` ⇒ 输出 `????` 乱码；加 `$env:PYTHONIOENCODING='utf-8'` ⇒ 正常；打印 emoji 而**不加** ⇒ `UnicodeEncodeError: 'gbk' codec` 直接崩。
- **对策**：把这台机器**当 PS 5.1 用** —— JSON/文本一律走编辑器的写文件工具；必须在 shell 里写就用
  `[System.IO.File]::WriteAllText($p,$s,(New-Object System.Text.UTF8Encoding $false))`；`.ps1` 一律纯 ASCII；
  跑 python 前先设 `PYTHONIOENCODING=utf-8`，中文多时**写成 .py 文件再跑**（别用 `-c` 内联）。
- **§3 升级（第二次出现 ⇒ 写成门禁，已落地）**：这三条**已机检** —— 静态门控插件
  `%DSH_HOME%\profiles\node_modules\@dsh-local\cost-gate` 的 **pitfall 门**会在你写出这三种命令时**拦一次并直接给修法**
  （规则数据 `rules.json`，每条带 `verified` 实证；数据完整性由 `_chk-gate-rules.mjs` 兜）。
  ⚠️ **2026-10-07 gen31 订正**：上面这句**只对了一半**。`_chk-gate-rules.mjs` 兜的是**分册映射**（branches）那部分；
  `pitfalls` / `pitfallsParked` 的**数据完整性此前没有任何门禁** —— 实测：把下沉条目删掉一个必需字段、或把 `allMatch`
  写成字符串（插件会静默不匹配），18 道门**照样全绿**。
  现补 `_chk-pitfall-data.mjs`（判据 A~E：在用条数区间／字段与匹配键／类型／在用与下沉不重不漏／warnOnly 白名单）
  ＋ 它的坏样本反测 `_t31-pitfall-gate-countertest.mjs`（16 个样本），两道都已进 `_run-gates.ps1`。
  📌 **本条自己就是那个盲区的第三个样本**：两道既有门禁都只看"在用的那 3 条"，**被砍下去的 9 条从此无人管**。
- **复用点**：所有"以为自己在某个 shell / Python 版本上"的判断。**先量版本，再写判据** —— 版本假设错了，后面全是白工。

## 114. 🔴 **`fetch` 发 JSON 不带 `charset=utf-8` ⇒ 请求体按 ASCII 编码 ⇒ 中文路径整段变 `?`**（2026-09-13 gen19 实测，本项目"自动交接 502"的真因）
- **现象**：本项目**自动交接一直坏着，且报错完全指不到真凶**。`POST /api/auto-handoff` 返回 **502**，body：
  ```
  failed to create session "session-…": failed to ensure project directory
    "D:\dsh\n2v-projects\?????????????" : ENOENT mkdir 'D:\dsh\n2v-projects\?????????????'
  ```
  🔴 **关键误导**：看到 `?????` 会本能怀疑"编码/代码页/GBK"之类，**但这次不是** ——
  它是**请求体在传输前就被替换成 `?`**（ASCII 编码做不到的字符一律变 `?`）。
- **根因（一行）**：`serve-workbench.mjs` 的 `dshCall()` 里
  ```js
  const headers = { 'content-type': 'application/json' };   // ❌ 少了 charset
  ```
  `fetch(url, { body })` 的 body 是**字符串**时，undici 会用 `content-type` 里的 charset 去编码它；
  **没写 charset 就默认按 ASCII/latin1** ⇒ **非 ASCII 字符全部变成 `?`** ⇒ 服务端收到的是
  `D:\dsh\n2v-projects\?????????????` ⇒ `mkdir` 一个不存在的假目录 ⇒ `ENOENT` ⇒ 上层 502。
- **影响面（为什么值得单独记一条）**：**凡是项目名/路径含非 ASCII 的项目，自动交接、一键开工、换新会话全部失效**
  —— 而且**失败信息指向"建目录失败"，与"HTTP 头少了 charset"看起来毫无关系**，
  排查时极易往"磁盘权限/路径不存在"方向跑偏（我也先怀疑了目录，绕了一圈）。
- **修法（最小改动）**：
  ```js
  const headers = { 'content-type': 'application/json; charset=utf-8' };   // ✅
  ```
  ⚠️ 改完**必须重启那个服务**（第 58 条：判据是"进程启动时间 > 文件 mtime"，不是"我改了文件"）。
  本项目 8898 的重启脚本：`_restart-workbench.ps1`（WMI 逃逸启动，纯 ASCII，用法同 `_restart-workshop.ps1`）。
- **判据（怎么一眼认出它）**：错误文本里出现**成串的 `?`**、且长度与原本的中文串**对得上**（4 字中文 → 4 个 `?`）
  ⇒ 先怀疑**上游把字符串按 ASCII 编码了**，而不是"文件/目录不存在"。
  自检：拿同一段中文 `JSON.stringify` 后 `Buffer.from(s,'ascii').toString()`，看是不是变成 `?`。
- **复用点**：任何"Node 里用 fetch 发含非 ASCII 的 JSON"的自研 RPC 客户端；
  ⚠️ 本项目还有**同类风险面**：`serve-workbench.mjs` 里所有 `fetch` 调用点都要检查一遍 `content-type`。
  📌 **一般规律：跨进程传结构化数据时，"字符集"是必须显式写出来的契约** ——
  默认值在不同运行时/不同 HTTP 栈上并不一致，而它错了**不报编码错、只报下游的业务错**
  （同族：第 60 条 BOM、第 101 条 `Set-Content -Encoding UTF8`、第 40 条 `URL.pathname` 百分号编码）。

## 115. 🔴 **跨进程传路径必须用绝对路径 —— 而"驱动能看见"不等于"服务端能看见"（第 114 条的同族，2026-09-13 gen20 实测）**
- **现象**：EP02 的 19 镜 H3 批次，**19 条全部 0 秒 FAIL**：
  ```
  FAIL ep02-p003-interface  0s  error=图片文件不存在：frames/ep02/ep02-p003-interface-first.png
  ```
  而那些文件**明明就在磁盘上**（`_vid-batch.mjs` 自己的预检 `fs.existsSync()` **全过**、还打印了
  "预检：19 条有提示项（硬规则级已阻断，其余不阻断）"而**没有任何阻断项**）。
- 🔴 **根因（一行）**：批次 JSON 里的 `firstImage` / `lastImage` 是**相对路径**
  （`frames/ep02/xxx-first.png`），而**工坊 `stv-server.mjs`（8899）不是以项目目录为 cwd 跑的**
  ⇒ 它 `path.resolve()` 出来指向别处 ⇒ 报"文件不存在"。
  **驱动侧**（`_vid-batch.mjs`，由我在项目目录里启动）继承 shell 的 cwd ⇒ 相对路径在**它**那里成立。
- 🔴 **为什么这条比第 114 条更阴**：114 条至少还给了个 `?????` 这种"看着就不对"的线索；
  这一条**两侧的判据都各自自洽** —— 驱动说"文件在"、服务端说"文件不在"，**没有一方报错说"我解析成了哪个绝对路径"**。
  判据只能靠**跨进程边界**这个概念本身：
  **判据：凡是"我这边 `existsSync` 过了"就以为对面也过得去的地方，都错。**
- **正解**：**批次 JSON 里的路径一律写绝对路径**。真值来源＝本项目**所有跑成功的批次**
  （`_batch-video-ep01-v3.json` / `-v7-A.json` / `-p004-v4.json`）的 `firstImage` 都是
  `D:\dsh\n2v-projects\…\frames\ep01\EP01-P003-first.png` 这种形态。
  本项目已沉淀 `_fix-ep02-video-paths.mjs`（干跑默认；`--apply` 才写；**写完回读校验**
  "解析得开 + 每条都是绝对路径 + 文件都在 + 无 BOM"四条）。
- **附带教训（同一次踩出来的）**：`_retarget-ep02-h3.mjs`（上一代写的重定向脚本）**生成的就是相对路径**
  ⇒ **"重定向脚本"和"批次消费端"之间隔着一条进程边界，而写脚本时没人想到这一点**。
  📌 一般规律：**"写批次的人"与"跑批次的人"不是同一个进程时，路径是必须显式绝对化的接口**。
- **复用点**：所有"脚本 A 产出批次 JSON → 服务 B 消费它"的链路（出图批次 / 出视频批次 / LLLite / 拼装）。
- 🔧 升级形态：属 §3 表里的 **② 驱动预检** —— 判据属于"这次任务的参数（批次 JSON / 路径）"，
  理想落点是让 `_vid-batch.mjs` 的预检**把相对路径直接判为阻断项**（`HARD_BLOCK`），
  而不是只在驱动侧 `existsSync` 一下就算过。⚠️ **本条尚未焊进驱动**（本代先把批次改对了），
  **别当成已经机检住了**。

## 132. 🔴 **中文路径 ＋ Windows 脚本 ＋ 断点续传：一轮里连踩的四个坑（PS 5.1 / curl 各有各的脾气）**
（2026-09-13 gen23 实测连踩三次，其中两条是"**报错位置指不到真凶**"型）

- **① `.ps1` 里绝不能内联 CJK 路径（连中文注释也不行）**：PS 5.1 把**无 BOM 的 UTF-8 当 GBK 读**
  ⇒ 报 `string missing terminator`，而**报错行号指向的位置根本不是真凶**（本代连踩三次，每次都先怀疑别处）。
  **正解**：脚本里一律用 `$PSScriptRoot` 拼路径；要写中文注释就存成**带 BOM 的 UTF-8**。
- **② `-Command` 传 CJK 路径会被 mangled** ⇒ `Start-Process` 一律 `-File` ＋ **独立 ASCII runner**
  （本项目 `_t23-run-chain.ps1` / `_t23-run-watch.ps1` 就是**纯 ASCII ＋ `$PSScriptRoot`**）。
- **③ `Stop-Process` 按 `CommandLine -like` 扫进程会杀掉自己**（本代实测 exit `4294967295`，清理没跑完）：
  `-notmatch '\-Command'` **不够**（harness 有时用 `-File`）。
  🔴 **2026-09-13 gen24 当天第二次复现（实证升级，别再当"理论风险"）**：
  我**明明刚写完这条经验**，还是踩了 —— 因为我在同一条命令里用了**两个**过滤器：
  node 那半边**按入口脚本锚定**（`[A-Za-z]:\\[^"]*_t23-night-watch\.mjs`，安全），
  但 powershell 那半边**用了裸 `-match '_t23-run-watch\.ps1'`** ⇒
  **我自己的命令行里就含这个字符串**（它是我正在执行的脚本正文）⇒ 把自己停掉，退出码 `4294967295`，
  要启动的新守夜人**根本没起来**（命令在 `Start-Process` 之前就死了）。
  ⇒ **教训比原条目更狠：一条命令里只要有一个过滤器没锚定，整条命令就不可信** ——
  "我用了安全写法"不等于"这条命令安全"。**正解＝整条命令统一用入口脚本锚定，或干脆不扫进程**（本次修复：直接 `Start-Process`）。
  ⚠️ 附带一条现场判据：**自杀后宿主不会给你任何提示**，只有一个 `4294967295`；且**后续语句全不执行**
  ⇒ 看到这个码，第一件事是**确认"该起的起来了没有"**，而不是以为"清理成功"。
  **正解＝运行时拼接关键字**（`$pat = '_t23-run-' + 'ab3'`），让自己命令行里**不出现完整串**；
  或**只认"入口脚本"**（同源：gen24 把 `_chk-gpu-owner.mjs` 改成"只取命令行里第一个 `.mjs`"后，
  它自己与 harness runner 都不再被误认成 GPU 驱动 —— 经验 133）。
- **④ `curl` 的 `-C -` 与 `-r` 互斥**（本版 curl 直接 `exit 2`）⇒ **分段下载的续传要在脚本里自己做**：
  下缺失的尾段到 `.tmp` 再追加（本项目 `_t23-dl-ref2va-par.ps1` 的做法）。
  ⚠️ **配套（比 curl 本身更值钱）**：**`curl --retry` 治不了"进程活着但已卡死"** ——
  实测上一代的下载**进程存活、30 秒 0 字节**，`--retry` 永不触发（它只在连接**报错**时重试，**不监控吞吐**）。
  **判据＝看字节数有没有涨，别看进程在不在。** 换**分段 12 连接**后 **0.24MB/s → 10MB/s**。
- **判据（两条口诀）**：`.ps1` 报错但与内容对不上 ⇒ **先怀疑编码/CJK**；
  进程"还在跑"⇒ **先量吞吐**，别看存活。
- **复用点**：Windows ＋ 中文项目路径 ＋ 大文件下载，这三件事凑一起时的高频坑。
  📌 同族：硬规则 39（Windows 脚本三坑）、规则 60（`Set-Content -Encoding UTF8` 会写 BOM ⇒ 读端 `utf-8-sig`）。

# 分册 · 读视频（下载 / 转写 / 抓帧）

> ## 🚩 什么时候**必须**读我：**要"看视频"取内容、视频教程/评测找信息、或要视频里的画面当参考时**
> **怎么保证不靠记性**：跑 `node <项目>/_exp-for.mjs n2v-video-read`
> 本场景相关门禁：无（工具层内置可信度校验：字幕覆盖度 / 文件大小 / ffmpeg 返回码）
> 规则来源：2026-10-21 用户要求把 n2v 读视频的实践封装成工具（下载 → 转文字 → 需要画面时抓帧）
> **铁律：agent 不许只看标题/简介就回答视频内容** —— 简介是作者写的广告，不是视频内容。

---

## 场景：把"读视频"封装成工具（2026-10-21，实测通过）
- 工具：`n2v_video`（DSH host 工具，`n2v-kit/plugins/n2v-tools/index-v14.js`）
  → Python 核心 `D:\dsh\n2v-kit\tools\video\videoread.py`
- action：`read`（下载+转写+自动抽帧）/ `transcript`（取/检索全文）/ `frames`（按时间点/关键词/镜头/间隔抓帧）
  / `probe`（只看元数据）/ `list`（列已读视频）
- 链路：**下载**（B 站 API/Edge CDP 1080p；任意 http(s) 走 yt-dlp；本地文件直读）
  → **转写**（可信字幕优先，否则 faster-whisper medium GPU；长视频 >25min 自动 600s 分块防 VAD 漂移）
  → **抓帧**（ffmpeg 精确 seek；帧上烧时间码；多帧自动拼 3 列网格图）
- 缓存：`D:\dsh\video-reads\<id>\`（`video.mp4` / `transcript.{txt,md,srt,json}` / `frames/` / `meta.json`）；
  同一个 source 再读秒回（只重抽几帧，约 2-3s）
- 实测（BV1eo8kzuE1h「ComfyUI 人物分身工作流」，08:33）：1080p 67MB；whisper 158 段 / 2,284 字、35s（GPU，约 15× 实时）；
  6 帧 + 网格图；全链路（含下载）约 40s；`frames --grep VAE` 抓到的帧确实停在「Load VAE」节点上。
- 用法（agent）：`n2v_video action=read source=<BV/链接/路径>` → 读转写摘录/全文；
  要画面 `action=frames source=<id> times="03:12,05:40"` 或 `grep="关键词"`；镜头扫描 `scene=0.35 max=12`。
- 复用点：任何「视频内容 → 可检索文字 + 可查看画面」的任务；不要再凭简介编内容。

## 场景：B 站 AI 字幕会串台 —— 默认必须校验覆盖度（2026-10-21 实测）
- 现象：同一条 BV（ComfyUI 教程）三次调 `x/player/v2` 拿到的 `ai-zh` 字幕，内容分别是**别的视频**：
  「车主给新车泼鸡血」20 段（只盖到 31s）、「♪ 音乐 ♪」9 段（盖到 48s）、58 段（盖到 146s/513s）——
  没有一条是 8:33 视频本身的转写。若直接采用 ⇒ agent 会拿别的视频内容回答（比只看简介更糟）。
- 对策：**覆盖度校验**——末段 `end` ≥ 时长 × 80% 且段数 ≥ 时长/60，否则弃用、回退 whisper（`--asr auto` 默认）。
  实测三次全部被拦下，whisper 转出的内容与视频标题/音频一致。
- 复用点：任何平台"现成字幕"都先验完整性（总时长/段数/首段位置），**不要把外部字幕当真相**；
  宁可多花 30s GPU 转写，也不要串台。

## 场景：B 站下载通道与 UA 412（2026-10-21 实测）
- 匿名 `api.bilibili.com`（python requests/urllib）用**完整 Chrome UA**（含 `(KHTML, like Gecko)`）→ **HTTP 412**；
  换成精简 UA `...Safari/537.36 Chrome/126.0.0.0 Safari/537.36`（curl 同款）→ 200。curl 默认 UA 也通。
- 匿名 playurl 只给到 **480p**，且**没有字幕**；要 1080p + 字幕必须登录态：
  复用 `%LOCALAPPDATA%\dsh-edge-cdp` profile，`msedge --headless=new --remote-debugging-port=9223` 启一次，
  Playwright `connect_over_cdp` → `page.request` 带 cookie 调 API；实测 `nav.isLogin=true`、可下 1080p。
- CDN 下载不需要 cookie，但**必须带 Referer**（`https://www.bilibili.com/video/<BV>`）+ UA；支持 Range。
- 选流优先级：h264(avc1) > hevc > av01（兼容性），并按 `bandwidth × duration` 估算体积，超过 600MB 自动降档。
- 复用点：B 站抓视频/字幕优先走 9223 登录浏览器；公开 API 直连失败先怀疑 UA 风控，不是网络问题。

## 场景：whisper 转写的本机事实（2026-10-21 复核）
- 解释器：`C:\Python314\python.exe`（venv 里没有 faster_whisper）；**GPU 需在 PATH 前置**
  `D:\dsh\ComfyUI\venv\Lib\site-packages\torch\lib`（cublas/cudnn），否则 cuda 装载失败。
- 模型：ModelScope 缓存 `gpustack--faster-whisper-medium/snapshots/master`（另有 AI-ModelScope / keepitsimple 两份备选）。
- 参数：`vad_filter=True, beam_size=5, condition_on_previous_text=False`；语言默认 `zh`。
- 性能：medium + CUDA float16，8.5 分钟视频 **35s** 转完（约 15× 实时）；首次装载约 1.5-3s。
- 长音频（>25 分钟）自动按 600s 切片、时间戳加偏移，避免全片 VAD 漂移（历史坑：长静音后整体漂移 ~4.4s）。
- 复用点：任何"视频/音频转文字"都走这个工具，不要再改 `whisper-transcribe.py` 的四个路径手工跑。

## 场景：插件热载边界 —— 新增工具必须重启一次（2026-10-21 实测）
- 改 `n2v-tools` 代码的规矩不变：复制成 `index-v14.js`（新文件名避开 ESM 缓存）→ 改
  `packages/n2v-kit/cordis.patch.yml` 与 `profiles/web/cordis.yml` 的组合行 → `node kit.mjs plugins sync`
  把源同步到 bundle/活挂载 → `plugins check` 三处哈希一致。
- ⚠️ **本 profile 实测：改组合行不会当场重载**。编辑 profile patch + cordis.yml 后 4s，
  `cordis_inspect_query(Config.listConfigs)` 仍显示 live entry = `index-v13.js`（v14 查无此项）；
  `plugin_manager` 对 bundle 行报 `restart-required / package-moved`、对行 `include:n2v-tools` 报 `unaddressable`。
  ⇒ 本次是**重启 DSH 后** `n2v_video` 才出现在工具列表（重启前用 CLI 直跑验证）。
- 不重启也能验证插件本身：在 `profiles/web` 下用 Proxy 假 ctx 直接 `import` 新插件并 `apply()`，
  断言注册了 12 个工具、`n2v_video.execute({action:'list'})` 正常返回（本次用这招发现不了的话就会白重启）。
- 复用点：以后加 agent 工具，先 CLI 实测 → 假 ctx 注册自检 → 同步三处 → 重启一次 → 用 `Config.listConfigs` 核对 live 入口。

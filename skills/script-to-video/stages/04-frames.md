# 分册 · 首尾帧生成（含本地模型与语言适配）（script-to-video）

> ## 🚩 什么时候**必须**读我：要出首帧尾帧 / 选生图渠道与模型 / 决定提示词语言 / 做角色一致性手段（PhotoMaker·img2img·换脸）
> **怎么保证不靠记性**：跑 `node <项目>/_skill-for.mjs frames`
> 本场景相关门禁：`_qa-cell-gate.py`（交付前自检）｜ `_chk-assets-manifest.mjs`
> ⚠️ 本册是从 `SKILL.md` **逐字搬运**的（不重写）；原版全文在同目录 `archive/SKILL-full-*.md`。

---

## 阶段 4：首尾帧生成

### 4.1 提示词组装

```
首帧 = 角色模板(含服装串) + 景别 + 起始姿态与表情 + 画面内容 + 环境光 + 风格后缀
尾帧 = 角色模板(含服装串) + 景别 + 结束姿态与表情 + 画面内容(位置已推进) + 环境光 + 风格后缀
```

- 角色模板**必须完整携带 3.3 的服装串**，首尾帧、跨镜头逐字一致（服装统一，见 3.3）。

首尾帧必须：同一机位/景别、同一环境、主体位置呈合理过渡关系（尾帧是首帧的
"动作完成态"），否则视频生成会出现跳变。

### 4.2 生成渠道（按用户提供情况选择）

> ### 🔴 第 0 步（**动手前必做**）：先查本机现成方案，别自己拼
> 用户 2026-09-12 点名：「**先看有没有现成方案，这个不应该在技能里吗？**」
> 实测代价：同一个"FLUX.2 Klein 改视角"，我们**自己拼工作流拼错两次**（把垫图当采样起点、写了一长串负向词），
> 而本机**早就躺着官方工作流与教程转写**。⇒ 以下两条确切路径必须先查：
> 1. **官方工作流模板目录**（ComfyUI 自带）：
>    `<ComfyUI>/venv/Lib/site-packages/comfyui_workflow_templates_json/templates/`
>    —— 遇到"**某模型该怎么接**"，先读它，节点与参数就是权威（比任何博客/记忆都准）。
> 2. **已有教程转写**：`D:\dsh\bili-audio\*.txt`
>    查法 `Select-String -Path "D:\dsh\bili-audio\*.txt" -Pattern "<模型名>"` —— **先 grep，别急着重下视频**。
> ⚠️ 附带两条已证伪的捷径（经验仓库第 94/96 条）：**"垫图当采样起点"改视角＝硬 img2img，转不动/崩**；
> **Flux.2 Klein 不写否定描述**（负向用 `ConditioningZeroOut` 清零）。

- **API（推荐，可批量化）**：可灵（klingai.com）、海螺（MiniMax hailuo）、Vidu、
  Runway、即梦/Seedream。需要用户提供 API key（通过凭据/环境变量注入，不在对话里明文复述）。
  按各平台 API 文档组请求（图像生成接口），下载首尾帧到工作目录。
- **本地模型（ComfyUI）**：当"生图平台"选本地模型时，用本机 ComfyUI
  （`http://127.0.0.1:8188`）API 生成。**本地模型按已装模型分多个选项**
  （工坊平台下拉里"本地·…"项由 `/api/comfy/status` 的 `models` 清单自动生成：
  生图=checkpoints、生视频=diffusion_models）：
  - 首帧：`txt2img`（有参考图则 `img2img` 垫图）；尾帧：`img2img` 或 txt2img。
  - 做法：POST `/prompt` 提交工作流 JSON（checkpoint、正/负向提示词、尺寸、seed），
    轮询 `/history/{prompt_id}` 取图片；无需登录/额度，每张数秒~数十秒。
  - **推荐走工坊桥接 API**（`http://127.0.0.1:8899`）：`POST /api/comfy/img`
    （生图，参数 positive/negative/width/height/refImage/denoise/**ckpt=生图模型文件名**等）与
    `POST /api/comfy/video`（首尾帧生视频，参数 firstImage/lastImage/length/fps/**model=视频模型文件名**等），
    统一封装工作流、取产物（`/comfy-files/<文件名>`），**自动接入 sigclip 首尾帧增强**
    （模型存在时）。`GET /api/comfy/status` 可查模型就绪状态与 `models` 清单
    （checkpoints/diffusion/textEncoders/vae/clipVision/loras）。
  - ⚠️ 工坊**当前内置模板**：写实生图（Juggernaut/FLUX，英文提示词）+ 动漫生图（Anima）+
    Wan 2.2 首尾帧生视频 + **MiniMax H3 生视频（🔊 原生音画同步，仅首帧、无需尾帧）**——
    对应文件齐全时下拉才会出现（H3 四件清单与工作流见 5.4）。其他已装模型（LTX/Hunyuan 等）
    节点在但模板未内置——传对应 `model` 会得到明确报错，需在 ComfyUI 网页手动使用或后续补模板。

### 4.3 提示词语言必须随生成模型适配（重要）**写提示词前先确认目标模型的文本编码能力，语言要跟着模型走，不是跟着"项目主语言"走：**

| 生成目标 | 文本编码器 | 提示词语言 | 说明 |
|---|---|---|---|
| SDXL（sd_xl_base_1.0 等） | CLIP（英文训练） | **英文** | 中文提示词支持极弱，出图质量明显下降（构图/人物崩坏）；必须转英文 |
| 写实微调 SDXL（RealVisXL/Juggernaut 等） | 仍是 SDXL CLIP | **英文** | 同上 |
| LTX-2 / LTXV | gemma-3 多语言 | 中文/英文均可 | 中文可直用（本机已删，需大磁盘另装） |
| Wan 2.2 | UMT5-XXL | 中文/英文均可 | 中文可直用 |
| MiniMax H3 | qwen3vl-32b | 中文为主 | 生视频+原生音频；仅首帧，无需尾帧 |
| FLUX | T5-XXL | 英文为主 | 中文有 tokenizer 但建议英文 |
| 云端平台（可灵/海螺/Vidu 等） | 平台内置多语言 | 按项目主语言 | 一般中文可用 |

**执行规则：**
1. 分镜表/提示词存档（`02-storyboard.md`、`prompts.jsonl`）保留项目主语言的"人读版"（供用户核对）；
   若目标生图/生视频模型的编码器是英文为主（如 SDXL/FLUX），**另存一份英文版提示词**用于实际生成
   （如 `prompts-en.jsonl`），生成脚本按模型取对应语言，避免中文直接喂 SDXL 出崩图。
2. 英文版不是机翻逐字，而是按英文 prompt 习惯重写：主谓宾清晰、用短名词短语列举
   （`boy, short black hair, navy hoodie`）、风格词放句尾（`cinematic, film grain`）、
   负向提示词也用英文通用词（`blurry, deformed hands, extra fingers, watermark, low quality`）。
3. 同模型所有镜头共享同一套英文风格锚点，保证跨镜风格一致。
4. 视频运动提示词若目标模型支持多语言（LTX-2/Wan/H3），可用中文，但对白原文务必保留在提示词内。
- **网页操作（无 key 时）**：**优先用工坊轻量浏览器桥**（无需 Orca），操作本机 Edge 打开
  平台创作页，粘贴提示词 → 生成 → 下载图片。每镜两张，命名 `SHOT-01-first.png` / `SHOT-01-last.png`。
  桥接端点（POST `http://127.0.0.1:8899`）：
  - `/api/browser/start` `{url}` — 启动/复用 Edge 并打开页面（复用已登录浏览器）；
  - `/api/browser/snapshot` — 取可操作元素（{i, type, txt, sel}，sel 形如 `#__stv_0`）；
  - `/api/browser/click` `{sel 或 text}` — 点按钮/链接（支持中文文本模糊匹配）；
  - `/api/browser/type` `{sel, text}` — 填输入框/文本域（触发 input+change 事件）；
  - `/api/browser/eval` `{expression}` — 执行任意页面 JS（取值、滚动、上传、下载解析）；
  - `/api/browser/screenshot` — 截图存 `output/`（返回路径）；`/api/browser/stop` — 关闭。
  **操作套路**：start 打开平台 → snapshot 找上传/输入元素 → type 填提示词 → click 生成 →
  轮询 eval 查状态/结果 → eval 取下载链接或读页面 JSON。中文参数直接传（服务端已处理编码）。
  **找不到元素时**：用 eval 执行 `document.querySelectorAll(...)` / `[...document.querySelectorAll('button')].map(b=>b.textContent)` 自行探索。
  ⚠️ 网页操作烧 token，严格遵守「成本控制与省 token 约定」：优先 API；CDP 桥比 Orca 省
  （JS 直接操作不走无障碍树）；长流程丢子代理。
- **Orca/computer 工具（备选）**：CDP 桥不可用（如浏览器被劫持、需要系统级操作）时，
  才退回 computer 工具/Orca 浏览器。

### 4.4 角色一致性实战经验（本地 ComfyUI，2026-08 实测）

**目标：脸=参考图、服装随场景变。三种手段按强度排序：**

| 手段 | 人脸一致性 | 构图自由度 | 适用 | 注意 |
|---|---|---|---|---|
| **PhotoMaker**（首选） | ★★★ 锁死参考图人脸 | ★★★ 提示词自由构图 | 单人/多人镜头（多图拼接） | 需下载 `photomaker-v1.bin` 到 `models/photomaker/`；SDXL 需打补丁（见下） |
| **低 denoise img2img** | ★★ 保参考图特征 | ★ 构图受参考图姿态限制 | 特写/近景、参考图已是目标画幅 | denoise 0.4~0.5，太高人脸被重绘、太低服装换不了 |
| **txt2img 纯提示词** | ★ 完全不锁 | ★★★ 完全自由 | 无参考图时兜底 | 人脸与参考图大概率不像，需用户接受 |

**⚠️ ComfyUI 内置 PhotoMakerEncode + SDXL 的已知坑（必读）：**
- 现象：报 `IndexError: The shape of the mask [77] does not match the shape of the indexed tensor [154/231/308, 2048]`
- 根因：SDXL 文本编码输出 cond 形状是 `[1, N*77, 2048]`——clip_l + clip_g 各 77 token 在**序列维**拼接，
  且**提示词超过 77 token 时 SDXL 会再分段**（77/154/231/308…）。PhotoMaker 的 FuseModule 假设单条 77 token
  序列 → view 后 N*77 与 mask 77 不匹配。
- 修复：`comfy_extras/nodes_photomaker.py` 的 `PhotoMakerEncode.execute` 中，在调用 `photomaker(...)` 前加
  通用截断：`if cond.ndim == 3 and cond.shape[2] == 2048 and cond.shape[1] != 77: cond = cond[:, :77, :]`
  （不要硬编码 154——长提示词会是 231/308 等）。改完**杀干净所有 ComfyUI 实例再重启**（双开会加载旧代码，
  查 `Get-NetTCPConnection -LocalPort 8188` 监听 PID 逐个杀）。
- 用 `print(cond.shape, flush=True)` 打日志确认形状再改，别盲猜 batch 维（踩过坑：以为是 batch=2，实际是序列维 N*77）。

**PhotoMaker 调用要点：**
- 提示词必须含触发词 `photomaker`（如 `photograph of photomaker girl, ...`），PhotoMakerEncode 会把它替换为人脸 token。
- 单角色：一张参考图 + `photomaker` 触发词即可锁脸。
- 多角色（双人镜头）：多个 `PhotoMakerEncode` 各垫一张参考图（各含 `photomaker` 触发词），输出用 `ConditioningCombine` 合并。
- 模型文件：`models/photomaker/` 目录，下载 `https://hf-mirror.com/TencentARC/PhotoMaker/resolve/main/photomaker-v1.bin`（934MB，hf-mirror 国内可达）。
- 工作流：CheckpointLoaderSimple(写实 SDXL) → PhotoMakerLoader → LoadImage(参考图) → PhotoMakerEncode(clip+image+text) → KSampler → VAEDecode → SaveImage。
- **绕开工坊桥接**：工坊 `/api/comfy/img` 未封装 PhotoMaker，需直接 POST ComfyUI `8188/prompt` 提交 workflow JSON（见上）。

**低 denoise img2img 要点（无 PhotoMaker 时兜底）：**
- 参考图先适配到目标画幅再垫（如 832×480：`ffmpeg -vf "scale=832:480:force_original_aspect_ratio=increase,crop=832:480"`）。
- ⚠️ 工坊 `/api/comfy/img` 的 img2img **输出尺寸跟随参考图**（忽略 width/height）——必须预先把参考图缩放/裁剪到目标尺寸。
- denoise 0.4~0.5：锁脸为主；0.6+：服装/场景变化明显但人脸开始漂移；双人镜头可把两张参考图并排合成一张再垫。

### 4.5 本地模型进阶选择（2026-08 实测，写实 vs 动漫 vs 视频）

**用户常见诉求"要更好的模型"时，先分清是图还是视频问题，再选模型：**

| 需求 | 推荐模型 | 说明/踩坑 |
|---|---|---|
| 写实图+无假文字 | **FLUX.1-dev fp8**（~16GB） | 画质最好、基本不画假文字、场景遵循强；但**人脸锁定需 PuLID-FLUX（模型 gated 常拿不到）**，只能"神似" |
| 动漫/插画风图 | **Anima base v1.0**（~4GB）+ qwen_3_06b + qwen_image_vae | Comfy Org 原生支持；提示词用 quality tags（masterpiece/best quality/score_9/1girl/1boy/画师tag）；**UNETLoader + CLIPLoader(qwen, stable_diffusion) + VAELoader(qwen_image_vae) + KSampler(er_sde)** |
| 写实贴脸 | Juggernaut XL v9 + PuLID SDXL | 人脸锁定最强，但画质回 SDXL（可能轻微假文字）；PuLID 下载可能被限速卡死 |
| **FLUX.2 Klein 换脸（首选候选）** | **Dark Beast 黑兽 BFS V2.0（Klein 9B）** | 换脸专用微调（BFS=Best Face Swap，作者 AiMetatron/NRDX）；**上传原图+脸图两张图即可，提示词不用改**；光线/表情自动适配原图；4-5 步 CFG=1；**推荐 checkpoint 大模型版**（LoRA 版偏油/边界感/可能牵引衣物）；动漫人物也可用；只想换脸不动头发→手动遮罩或 Segment 抠脸；下载：HF `Alissonerdx/BFS-Best-Face-Swap` 或夸克网盘搜 BFS；工作流见 NicknickAI 视频 BV1cmNgzfEwe 简介（runninghub），另需 ComfyUI_Eclipse v3.3+（Rvage 的 DBZit2Klein with Swap 工作流）。**2026-08-22 实测**：单人换脸 cos 0.54-0.68 ✅；双人 5 步流程（整图换男 4 seed 抽卡 + 局部换女 4 seed 抽卡 + 羽化贴回）✅ carry/stomp 成品（0.26/0.67）；⚠️ 脸间距 <80px 或蹲姿仰头脸换不上；脚本 `D:\dsh\bfs-two-shots.mjs / bfs-ga.mjs`，详见经验仓库 |
| 视频 | **MiniMax H3**（Comfy-Org 重打包） | 33B 但推理可裁剪 AdaLN；**ComfyUI 版只要 `minimax_h3_fl2va_pruned_fp8`(20.9G)+`qwen3vl_32b_minimax_h3_nvfp4`(15.7G)+video_vae(5.2G)+audio_vae(0.6G)≈42G**——不要下官方 diffusers 全量（150G+ 且含 FL2VA/Ref2VA 变体） |
| 视频稳定备选 | Wan 2.2 ti2v | 质量稳定，无声需 edge-tts |

**模型↔风格联动（工坊已实现）**：选 Anima 自动建议"2D 动漫"风格；选 Juggernaut/FLUX 建议"写实电影感"；生图平台不显示 🔊 音频标记（只有生视频平台标）。

**磁盘规划**：ComfyUI 支持 `extra_model_paths.yaml` 加额外模型目录（如 C 盘）——大模型分散装 C/D 盘避免单盘占满；`comfyStatus()` 的 diffusion 清单会自动包含 extra 目录。

**下载技巧**：hf-mirror 慢先 Range 测速（`curl -r 0-5242879 -w speed=`）再判限速；夸克/百度网盘分享页常因"账号封禁"或需登录而不可用——优先 HF/ModelScope 官方源。

### 4.6 校验

- 尺寸：按目标画幅（9:16 等）生成，两帧分辨率一致。
- 一致性：同一角色在两帧中外观可辨识（发型/服装/五官）。
- 构图：主体位置处于同一侧/合理运动轨迹两端。

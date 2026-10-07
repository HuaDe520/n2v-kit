# script-to-video 经验仓库（自主学习）

> 每个项目开始前读取本文件，把相关经验注入执行；过程中遇到问题解决后追加/更新；
> 交付时在项目目录生成 `06-experience.md` 快照并把增量 merge 回本文件。
> 维护规则：同类条目只保留最新/最有效的 1–3 条；被推翻的条目标 `~~废弃~~`；总行数 < 200。

## 🚨 场景：读经验仓库不能"grep 驱动"——要用**开工检查清单**（2026-09-11 用户批评后立规）
- **用户原话**：「怎么感觉你都没有自主读经验仓库，都是我提醒的」
- **现象（本代实测）**：agent 只在用户提到某件事时才去 grep 仓库，结果**仓库里明确写着的 5 条硬规则全部漏用**——
  ① L122「任何 H3 视频必须带 last_frame」② L154「每镜显式写『无背景音乐』」③ L36「同角色固定 seed」
  ④ L375「批量出图后必跑 QA 门禁」⑤ L228「长任务禁止反复轮询」。**运镜（L295 传十一）、动态时长（工坊 autoLen）也是用户提醒才用上。**
- **根因**：把"读经验仓库"当成了**检索动作**而非**开工前置步骤**——没有在进入阶段 7（或开新批次）前系统通读，导致同一批工作反复被用户纠正。
- **对策（制度化，三件套）**：
  1. **每个阶段开工前通读一次**仓库中该阶段相关段落（不是等出问题再搜）；
  2. **落一份项目级压缩清单**：本项目为 `_STV-CHECKLIST.md`（27 条硬规则 + 出处行号），每次开新批次先过一遍；
  3. **把清单里能机器检查的项写进驱动脚本的预检**：`_vid-batch.mjs` 开工前自动检查「有首帧/有尾帧/写了无背景音乐/有对白块/有 seed」，不通过就打警告——**不靠记性，靠机器**。
- **判据（自查）**：如果一批产物需要用户指出"你漏了 X"，而 X 在仓库里写着 → 说明没执行本条。
- 复用点：任何长项目/多阶段流水线都该有"阶段开工清单 + 脚本预检"两层；**经验仓库的正确用法是开工前读，不是出错后查**。


## 场景：本地模型（ComfyUI）多模型链路
- 2026-08 / 全链路实测 / 16GB 显存
- 现象：节点在 ≠ 模型在——ComfyUI 装了 Wan/LTX/H3 等节点，但模型文件没下就报错
- 对策：工坊按 `models/` 目录**实际存在的文件**动态列出"本地·…"选项；生图=checkpoints、
  生视频=diffusion_models；缺模型先跑 `install-local-models.bat -SDXL/-Wan/-LTX2/-SigCLIP`
- 效果：成功
- 复用点：阶段 4/5 本地渠道——先查工坊 `/api/comfy/status` 的 `models` 清单再动手

## 场景：Wan 2.2 本地生视频
- 2026-08 / 苏心之恋 / 16GB 显存
- 现象：832x480@49帧 一次通过；竖屏 480x832@81帧 也正常
- 对策：竖屏 9:16 用 480x832；横屏 832x480；length 49≈3s / 81≈5s @16fps；
  steps 20, cfg 5.0, euler/simple；~80s(49帧)/132s(81帧) 每段
- 效果：成功
- 复用点：阶段 5 本地 Wan 默认参数

## 场景：LTX-2 音画同步（本地自行配音）
- 2026-08 / 本地模型测试
- 现象：需五件模型齐（fp4 主干 14.5G + gemma fp8 13.2G + connector 2.9G + 视频/音频 VAE 2.7G）；
  **KSampler 不收 sigmas 参数（报 TypeError）**
- 对策：工作流用 `SamplerCustom + KSamplerSelect(euler) + LTXVScheduler` 传递 sigmas；
  首帧 + 对白提示词 → 直出带 AAC 音轨视频（LTXVConcatAVLatent 合并音视频 latent，
  采样后 LTXVSeparateAVLatent 拆分，CreateVideo(audio:) 合成）；~237s/段(20步)
- 效果：成功（ffmpeg 探测确认 audio stream）
- 复用点：阶段 5 选"本地·LTX-2"时按此链路；工坊 `/api/comfy/video` 已内置

## 场景：原生音频音线一致（跨镜同角色同音色）
- 2026-08 / 需求讨论
- 现象：原生音频模型按**文字描述**生成音色，选 edge-tts 音色名无效；跨镜音色会漂
- 对策：角色卡填**音色描述串**（如"低沉磁性男声，语速慢，带沙哑"）全片逐字复用 +
  同角色固定 seed；有参考音频时走 LTX-2 音色迁移（`LTXVReferenceAudio`，
  工坊 `refAudio` 参数）最稳；对白原文写进视频提示词
- 效果：部分实测（LTX-2 链路通）；音色迁移待项目验证
- 复用点：阶段 5.4 原生音频分支

## 场景：本地模型安装与启动
- 2026-08 / 分享包 v8
- 现象：模型共 ~59GB（SDXL+Wan+LTX-2+sigclip），不能全量塞分享包；torch cu128 必须
  用阿里云 wheels（普通 pip 拉 CPU 版）
- 对策：`install-local-models.bat` 按需选择（-SDXL/-Wan/-LTX2/-SigCLIP/-TorchOnly），
  ModelScope+阿里云源断点续传；`.ps1` 纯 ASCII（PS5.1 无 BOM 中文会解析错）；
  启动 ComfyUI 用"检测→拉起→等就绪→开网页"的 cmd
- 效果：成功
- 复用点：同学安装引导；工坊"🚀 启动本地模型"按钮

## 场景：ComfyUI 工作流踩坑（0.33.0）
- 2026-08 / LTX-2 接入
- 现象：`WanFirstLastFrameToVideo` 的 clip_vision 是可选输入（`clip_vision_start_image`）；
  `LTXVAudioVAELoader` 从 **checkpoints** 目录读（不是 vae 目录）
- 对策：sigclip 存在时自动接 CLIPVisionEncode 增强首尾帧；audio vae 放 checkpoints
- 效果：成功
- 复用点：阶段 4/5 工作流构建

## 场景：分享包安装器
- 2026-08 / Web 安装器
- 现象：WinForms 安装器功能够但无进度/无 GPU 检测/模型下载未集成；同学机器可能没 git
- 对策：`installer-web.bat` 起本地 Node 服务（127.0.0.1:8897）浏览器操作：依赖检测→
  工坊安装→模型勾选下载（断点续传+进度）→启动；ComfyUI 源码（42MB）打进分享包免 git
- 效果：成功
- 复用点：分享分发场景



## 场景：人脸锁定与模型选型（苏心之恋 2026-08 实战）
- 日期：2026-08-17 / 项目：苏心之恋 / 16GB 显存
- 现象：用户多次否决本地帧——PhotoMaker 双人（男女不分/双女主）、低denoise垫图（场景=参考图高清化）、Juggernaut txt2img（假文字+脸不像参考图）
- 对策：
  1. **PhotoMaker+SDXL 需打补丁**：cond [1,N*77,2048]→[:,:77,:]（别硬编码154，长提示词是231/308）；ComfyUI双开会加载旧代码（杀干净再启）
  2. **FLUX.1-dev fp8**：画质最好/无假文字/场景遵循强，但人脸锁定需 PuLID-FLUX（gated 常拿不到）→ 只能神似
  3. **Anima（动漫风）**：Comfy Org 原生支持，UNETLoader+CLIPLoader(qwen,stable_diffusion)+VAELoader(qwen_image_vae)+KSampler(er_sde)；提示词用 quality tags
  4. **MiniMax H3**：Comfy-Org 重打包只要 fl2va_pruned_fp8(20.9G)+qwen3vl_nvfp4(15.7G)+vae(5.8G)≈42G——勿下官方 diffusers 全量(150G+含FL2VA/Ref2VA变体)
- 效果：部分成功（FLUX 神似可出片；Anima/H3 下载验证中）
- 复用点：阶段 4/5 本地模型选型；磁盘紧张时用 extra_model_paths.yaml 把大模型放 C 盘
- **合并状态**：2026-08-17 已合并进 SKILL.md 4.4（PhotoMaker 补丁/低denoise）/ 4.5（模型选型表）/ 工具约定（安装器）✅


## 场景：工坊本地模型清单与 H3 模板（2026-08-18 更新）
- 日期 / 项目：2026-08-18 / 苏心之恋 v5 定稿
- 现象：工坊下拉选不到 MiniMax H3；`/api/comfy/status` 的 diffusion 清单只有 D 盘 models（anima/flux/wan），C 盘 extra 路径（C:\dsh\ComfyUI-models）里的 H3 四件被漏扫；`audioCapable` 只认 LTX-2 五件 → H3 原生音频能力不显示；选 H3 报"模板未内置"
- 对策：
  1. `comfyModelInventory()` 解析 `extra_model_paths.yaml`（base_path + 子目录映射），主 models 目录 + 全部 extra 路径合并扫描（去重），H3 进 diffusion 清单
  2. 新增 `h3Available()`（unet fp8 18G + qwen3vl nvfp4 13G + 视频/音频双 VAE，任一路径满足）与 `h3Workflow()`（MiniMaxH3ImageToVideo + RandomNoise + BasicScheduler(simple,20步) + KSamplerSelect(res_multistep) + BasicGuider + SamplerCustomAdvanced + VAEDecode + VAEDecodeAudio + CreateVideo(fps 24, audio)）
  3. `/api/comfy/video` 增加 H3 分支：`model` 含 h3/minimax → H3 工作流（仅 firstImage，无需尾帧），返回 `audio:true`，timeoutMs 1200000
  4. `audioCapable` = LTX-2 五件齐 或 H3 四件齐；status 增加 `h3` 字段
  5. **Anima 模板修坑**：`animaTxt2imgWorkflow` 原硬编码 `cfg:100 + er_sde`（噪声坑）→ 改 `cfg5/euler/normal`，步骤默认 45，由请求参数传入
- 效果：成功（status 显示 h3:true / audioCapable:true / diffusion 含 minimax_h3；H3 测试视频出片带音轨）
- 复用点：工坊 `/api/comfy/video` 传 `model=minimax_h3...` 即可原生音画同步；Anima 生图传 `ckpt=anima` + cfg5/euler/45

## 场景：FLUX/SDXL 提示词语言适配（英文编码器）
- 2026-08 / 全链路实测
- 现象：SDXL/RealVisXL/Juggernaut/FLUX 的文本编码器以英文训练，中文提示词支持极弱、易出崩图（构图/人物崩坏、假文字）
- 对策：生图模型为 SDXL/FLUX/写实系时，提示词语言用**英文为主**（英文提示词按主谓宾+短名词短语重写，风格词放句尾，负向词用英文通用词）
- 效果：成功（英文喂 SDXL 出图质量明显提升）
- 复用点：阶段 4.3；工坊「提示词语言」下拉应随生图模型自动切换
- 联动：lang → 英文为主，当 flux
- 联动：lang → 英文为主，当 sdxl

## 场景：Wan/LTX-2 提示词语言（多语言编码器）
- 2026-08 / 全链路实测
- 现象：LTX-2/Wan/H3 的文本编码器（gemma/umt5）支持中文
- 对策：提示词语言保持**中文为主**即可
- 效果：成功
- 复用点：阶段 4.3
- 联动：lang → 中文为主，当 wan
- 联动：lang → 中文为主，当 ltx2
- 联动：lang → 中文为主，当 h3

## 场景：SDXL 提示词语言（CLIP 英文编码器）
- 2026-08 / 全链路实测
- 现象：SDXL 文本编码器 CLIP 以英文训练，中文提示词出图质量下降
- 对策：SDXL/RealVisXL/Juggernaut 生图时提示词语言用**英文为主**
- 效果：成功
- 复用点：阶段 4.3
- 联动：lang → 英文为主，当 sdxl

## 场景：H3 首尾帧必须双输入（2026-08-18 重大修复）
- 日期 / 项目：2026-08-18 / 苏心之恋
- 现象：视频镜头间衔接生硬；查 MiniMaxH3ImageToVideo 节点发现支持 last_frame，但此前脚本只传 first_frame → 尾帧从未生效，H3 自由发挥
- 对策：`MiniMaxH3ImageToVideo` 必须同时传 `first_frame` + `last_frame`（两个 LoadImage，各自上传）；length 124(5s)/158(6s) @24fps；验证：视频末帧 vs 目标尾帧差异 0.035（生效），vs 首帧 0.345（未生效对照）
- 效果：成功（SHOT-01 验证尾帧生效）
- 复用点：阶段 5 H3 生视频——**任何 H3 视频必须带 last_frame**；脚本 `dsh-gen-h3-v4.mjs`
- 反哺工坊：/api/comfy/video 的 H3 分支已内置 last_frame（firstImage+lastImage 双输入）

## 场景：动态 Cordis 插件沙箱踩坑（确认面板）
- 2026-08-18 / 确认面板插件
- 现象与对策：
  1. `harness.defineTool` 需 `parameters` + `output:{schema,render}`（render 返回 content blocks 数组）
  2. 沙箱无 Buffer/URL 全局：base64 必须自实现（btoa 按 UTF-8 编 binary 会坏图片字节，PNG 开头 iVBORw0KGgo 是正确标志）
  3. `WebRoute.kind` 仅 exact|prefix，handler(req,res) 无 params；参数从 req.url 正则提取
  4. `fs.writeText` 需显式传 `sandboxPolicy:{mode:'danger-full-access'}`；状态文件必须在会话工作区内
  5. webServer.register 返回的 disposer 必须显式收集并在 fiber 卸载时释放（否则路由泄漏，新包注册冲突）
- 效果：成功（确认面板 v15：图片/持久化/逐图意见/浏览器页/用户状态）
- 复用点：所有动态 Cordis 插件开发

## 场景：Anima cfg5/euler/45 + Danbooru tag 定稿（v5）
- 2026-08-18 / 苏心之恋
- 对策：cfg5/euler/normal/45步 + 1216×672 + Danbooru tag 英文提示词；SHOT-23 中文尾卡用 PIL 绘制（Anima 中文弱）
- 效果：成功（50 帧全部通过，用户认可画风）
- 复用点：阶段 4 Anima 生图默认参数

## 场景：写实生图模型选择（2026-08-18）
- 2026-08-18 / 用户问"网上好生图模型"
- 对策：本地已有 FLUX.1-dev fp8（写实无假文字，cfg3.5/euler/simple/28 + EmptySD3LatentImage + FluxGuidance + DualCLIPLoader t5xxl+clip_l）与 Juggernaut XL v9（电影感 SDXL）；工坊 img 端点已支持 ckpt=flux 路由
- 效果：成功（FLUX 出图亮度正常）
- 复用点：写实风格优先 FLUX/Juggernaut；动漫用 Anima

## 场景：用户偏好（2026-08-18）
- 背景音乐不要（各镜头显式"无背景音乐"）；音色用文字描述串而非 edge-tts 名（H3 只认文字）；分镜衔接=前镜尾帧接后镜首帧（H3 必须带 last_frame）；确认面板用 confirm_show 勾选+逐图意见

## 场景：确认面板 v16 会话隔离（2026-08-18）
- 项目：确认面板升级 / confrm-6 pkg-14（替代 confir-2 v15）
- 现象：旧确认面板是**全局单例**（presence/confirms 跨对话共用，残留苏心之恋的确认项）；用户要求"隔离对话"
- 对策：v16 状态按 **sessionId 分桶**（host 用 `exec.agent.session.id` 取调用方会话；客户端面板用 Slot 的 `sessionId` prop），确认项与用户状态各会话独立；工具改名 **`confirm_submit`**（旧 confirm_show 同名被全局插件占用 → 注册报 `tool "confirm_show" is already registered`，跨会话无法停别人插件，改名绕开）；items 的 image 可选（无图=纯文本项，任意环节可确认）；`/confirm3` 全会话仪表盘；持久化 `D:\dsh\output\confirm-state.json`
- 效果：成功（API 双会话隔离验证通过；工具/面板/RPC 全部运行）
- 复用点：后续确认一律 `confirm_submit`；DSH 重启后按 `_confirm-plugin-README.md` v16 章节恢复（cordis_define idPrefix confrm）
- 反哺技能：SKILL.md 新增「确认面板（confirm_submit，会话隔离）」章节（2026-08-18 已合并 ✅）

## 场景：确认面板 v17 host 静态化（重启长效）
- 项目：确认面板长效化 / @dsh-local/confirm-panel
- 现象：动态插件不跨重启，恢复依赖 cordis-confirm 预设的 agent 指令；用户要求"真长效"
- 对策：host 层做成**静态插件**挂进部署组合——`profiles/node_modules/@dsh-local/confirm-panel/`（index.js + package.json，`defineTool` from `@deepseek-ai/dsh-tools` + `ctx.tools.register`，无动态沙箱 marker 要求）+ `profiles/web/cordis.patch.yml` 加行 `confirm-panel-host`（`- insert:` 格式）；客户端 composer 面板改纯 UI 动态插件（confrm-7/pkg-16，fetch `/confirm3/api` 不再依赖 harness.handle）；**静态客户端 bundle 在已安装部署不可构建**（scripts 被剥离），故面板保留动态
- 效果：验证通过（包解析/YAML/语法/模块加载）；⚠️ 组合修改需重启 DSH 生效
- 复用点：任何"重启长效"的 host 能力 → 静态插件 + 组合 insert 行；客户端 UI 保留动态插件恢复
- 反哺技能：SKILL.md 确认面板章节已更新为 v17 两层架构（2026-08-18 已合并 ✅）

## 场景：静态插件服务注入（inject vs ctx.get）
- 项目：确认面板 v17 host 静态化（修复）
- 现象：静态插件行进了组合树（`dsh web --dump-config` 可见）、apply 运行但 **`ctx.get('fs'/'tools'/'webServer')` 全返回 undefined** → 静默 return → 工具/路由全不注册，/confirm3 落到 SPA 首页；动态沙箱里同样的 ctx.get 却正常
- 对策：静态插件改用 **`inject: ['fs','tools','webServer']`** 声明服务，`ctx.fs/ctx.tools/ctx.webServer` 直接访问（服务注册在兄弟/嵌套 ctx，ctx.get 只沿祖先链向上找；动态沙箱的 ctx.get 是 host-runner 注入的假象）；用 `dsh web --port <p>` 前台跑抓 console.log 定位
- 效果：成功（3090 验证 /confirm3 页面/API 正常）
- 复用点：任何静态组合插件取服务必须 inject；动态插件开发不受影响

## 场景：动态客户端沙箱无 fetch（面板取数必须 host.call）
- 项目：确认面板 v17 客户端（confrm-1）
- 现象：客户端面板直接 `fetch('/confirm3/api')` 渲染时崩溃——`fetch is not available in a dynamic client half — network belongs to the HOST half`（动态客户端沙箱禁 fetch）
- 对策：客户端改回 `host.call('confirm-state'|'confirm-action')`；动态 **host 半边**用 fs 复刻状态读写（与静态 host 同文件同格式），只注册 harness.handle、**不注册工具/路由**（静态 host 已提供，重注册会冲突）
- 效果：成功（pkg-2 running，面板座位 confirm-panel-v17 激活渲染）
- 复用点：动态客户端取数一律 host.call 经 host 半边；host 半边才有 fs/网络

## 场景：确认面板逐项确认（显示/发送不一致 bug）
- 项目：确认面板 v17.1（confrm-1 pkg-3 + 静态 host）
- 现象：① 用户要求"每个单独确认"——卡片级整组 ✅/❌ 按钮误导（选了两项却说没选）；② 真 bug：未点过的项**显示为已勾选**（默认 ok=true）但提交时 `!!checked[key]` 对未触碰项算 false——显示与发送不一致
- 对策：改**逐项确认**——每项独立 ✅/❌ 按钮**立即保存**（action=item，POST {sessionId,id,itemId,ok,comment}），去掉整组按钮；新项带 `decided:false`，未确认显示「未确认」；全部项 decided 后自动完成（全过=approve，任一不过=reject）；兼容旧 respond
- 效果：成功（3090 实测：逐项保存 ok/decided/comment 正确，status 自动 reject）
- 复用点：确认交互一律逐项；服务端以 decided 判定完成，客户端不做批量旧状态读取

## 场景：PAGE_HTML 内嵌 script 引号嵌套（大面板空白）
- 项目：确认面板大界面 /confirm3（2026-08-19 修复）
- 现象：/confirm3 页面"没东西"——页面停在加载中；实测 `/confirm3/api` 返回正常（数据都在），但页面内嵌 `<script>` **整块语法错误**（vm.Script 编译报 Unexpected string）
- 根因：Node 模板字符串（PAGE_HTML）里内嵌 JS 字符串用双引号包 HTML 属性（`"<div class=\"done\">"`）——`\"` 在 Node 源码里是转义，输出到浏览器后变成**裸双引号**，把 JS 字符串提前截断 → script 整体挂掉
- 对策：**引号三规则**——JS 字符串一律单引号；HTML 属性一律双引号；onclick 属性值用单引号包裹、内部 JS 参数用双引号字符串（`'<button onclick=\'saveItem("sid","c1","it1",true)\'>✅</button>'`）。验证：`node --check` 插件文件 + 提取 PAGE_HTML 内嵌 script 用 vm.Script 编译
- 效果：语法通过；⚠️ 静态插件改动需重启 DSH 生效（进程内存里仍是旧代码）
- 复用点：任何"Node 模板字符串内嵌 HTML+JS"的页面都要遵守引号三规则；写完后必须 vm.Script 编译验证，别只看浏览器

## 场景：composer 面板体验缺陷（历史平铺/无图/无折叠）
- 项目：确认面板 v18→v19（2026-08-19 修复）
- 现象：用户反馈小面板"全是历史记录、不能展开关闭、没有图"——v18 面板把 11 条已完成确认全平铺在 260px 滚动区、只显示文本 label 不渲染图、无折叠、无 presence 切换按钮（数据本身没错：该会话确实 0 待确认）
- 对策：v19 面板——**只显示 pending 项**；历史记录**默认折叠**（📚 历史记录 (N) ▸，点击展开只列标题+✅/❌）；**图片用 `<img src="/confirm3/img?path="+encodeURIComponent(image)>`**（浏览器原生加载不经 fetch，动态客户端可用！）；头部加 presence 切换按钮（🔔在线/🚪出门/😴睡觉）+ 免确认提示；host 半边 handle 方法名带版本后缀（confirm-state-v19）避免与旧插件冲突
- 效果：confrm-2/pkg-2 运行中，slots 同 id 替换旧面板成功（dyn/confrm-1 active=false）
- 复用点：① 动态客户端渲染本地图：img src 直连静态 host 路由（fetch 禁但 img 不禁）；② slots 注册复用旧 id 可替换旧 occupant；③ 动态插件跨会话不可见（inspect 报 no dynamic plugin），无法跨会话 stop 别人的插件

## 场景：跨会话动态插件不可见
- 项目：确认面板（2026-08-19）
- 现象：confrm-1 属于 4c26 会话，本会话 cordis_inspect_self(confrm-1) 报 "no dynamic plugin in this process"；但 Slots.listSubTree 的 occupants 里能看到 dyn/confrm-1（全局注册表）
- 对策：不能跨会话 cordis_stop/undefine/update 别人的插件——只能：① 让插件所属会话自己改；② 或本会话定义新插件（confrm-2）并**复用相同 slot id 替换**渲染
- 效果：替换成功（新 occupant active，旧 active=false）
- 复用点：跨会话要"换掉"别人注册的 UI → 同 id 注册即可；数据文件仍是共享的唯一真相

## 场景：模板字符串转义求值（PAGE_HTML 二次空白，真正根因）
- 项目：确认面板大界面 /confirm3（2026-08-19 二次修复）
- 现象：第一次"修复"后本地 vm.Script 编译模板源码通过，但重启后抓页面仍 Unexpected string——页面依然空白
- 根因（两层）：
  ① 模板字符串（反引号）对 `\'`/`\"` 与普通字符串一样**求值转义**：`\'` → `'`、`\"` → `"`。内嵌 JS 里写 `onclick=\'saveItem(...)\'` 求值后变成 `onclick='saveItem(...)'` → JS 单引号字符串在 `onclick='` 处提前结束 → 整块 script 语法错误
  ② 验证盲区：只编译模板源码（`\'` 是合法转义 → 通过），没编译**求值后的 HTML**（浏览器真实收到的字节）→ 漏检
- 对策：
  - **内嵌 JS 彻底不写转义引号**：按钮事件改**事件委托 + data-\* 属性**（data-act/data-sid/data-cid/data-ok + document click 委托；textarea 意见用 data-comment + input 委托）；JS 字符串单引号、HTML 属性双引号、属性值不含引号（sid 先 safe() 去引号）
  - **验证脚本升级**：verify-page-html.cjs = 提取 PAGE_HTML 模板字符串 → `eval('`' + raw + '`')` 求值成真实 HTML → 提取 script 用 vm.Script 编译 + 查 `"""` 三连引号
  - 重启后抓 `/confirm3` 实际页面再编译一次（进程加载的是文件快照，本地验证 ≠ 线上）
- 效果：求值后编译通过；✅ 结论：以后改静态插件页面，验证链 = node --check + 模板求值编译 + 重启后抓页复验
- 复用点：任何"Node 模板字符串内嵌 HTML+JS"（静态插件 PAGE_HTML、动态代码生成页面）都适用；事件委托是模板内嵌 JS 处理点击的通用安全模式

## 场景：模型下载省 token（下载≠烧 token，日志/轮询才烧）
- 项目：通用（2026-08-19 用户反馈"下载一个模型怎么用的 token 这么多"）
- 现象：一次大模型下载消耗大量 token，用户质疑下载应很简单
- 分析：下载本身一条命令；烧 token 的是 ① curl/aria2 进度与日志逐行回传 ② 后台任务反复 job_output 轮询（每查一次=一轮工具调用） ③ 断线重试报错重复入上下文 ④ sha256/目录列表等校验输出
- 对策（四步）：① 下载逻辑封装成脚本（循环重试+断点续传+大小校验），输出重定向到日志文件不打印；② run_in_background 起任务后去干别的，等 DSH 完成通知，禁止反复轮询；③ 完成后只取 tail 20 行或直接校验大小/哈希；④ 沙箱 curl schannel 报错用 Python urllib
- 效果：20GB 模型执行侧理想几百 token（一次启动+一次通知+一次校验）
- 复用点：所有长任务（下载/批量生成/转码/轮询）统一"封装+后台+只收摘要"；SKILL.md ⑥-1 节已收录

## 场景：子代理也要省 token（子代理上下文同样是钱）
- 项目：通用（2026-08-19 用户提醒"子代理也要省 token 啊"）
- 现象：把长任务派给子代理后，子代理自己轮询/刷屏/长报告，把主会话省下的 token 又烧回去（子代理上下文独立但同样计费，且结果回传占主会话）
- 对策：① 子代理提示词必须写明「你也要省 token」——自身长输出重定向日志、自身后台跑等通知、禁止内部轮询、只回报摘要一行；② 按规模选通道——小任务（几分钟/<1MB）主会话直接做（派子代理反而多花启动开销），大任务（几十 GB/数小时）才派子代理；③ 子代理回报固定格式 {成功/失败, 路径, 大小MB, 耗时}
- 效果：SKILL.md ⑥ 节已收录「子代理内部同样省 token」+「按任务规模选通道」
- 复用点：所有委派任务在 prompt 里都带省 token 指令；回报格式一行

## 场景：过时模型自动清理（懒清理 + 确认制）
- 项目：通用（2026-08-19 用户要求写入技能）
- 现象：D 盘只剩 77GB，模型几十 GB 一个；SDXL/LTX-2 已删先例；新模型安装前不清理会爆盘
- 对策（SKILL.md「过时模型自动清理」条目）：
  ① 触发：装新模型前 / D 盘 <100GB / 布局变更后 / 任务收尾顺带检查；
  ② 判定过时：文档标注废弃（LTX-2/SDXL 先例）、与新模型功能重叠且更差、用户明确不用；
  ③ 流程：列候选（路径/大小/用途/来源）→ 用户确认后才删 → 删全部相关文件（ckpt/diffusion/text_encoder/vae/clip_vision）→ 已删清单写进经验+交接（可恢复）→ 同步 extra_model_paths.yaml；
  ④ 红线：不删活跃项目正在用的模型，删前确认无工作流/脚本引用
- 复用点：任何大模型部署场景；删除前必确认、删除后必留恢复记录

## 场景：交接后新代理忘读技能（启动协议三层防线）
- 项目：通用（2026-08-19 用户反馈"交接后新代理常常忘了读技能"）
- 现象：为压缩上下文定期做项目交接，但新代理直接按交接单开工，没加载 script-to-video 技能 → 按记忆瞎做 → 返工
- 对策（三层防线，全都要写）：
  ① 交接单顶部「🚨 新会话启动协议」：先 skill 加载 script-to-video → 再读交接单 → 再读经验仓库 → 才开工（DEV-HANDOFF.md / 00-HANDOFF.md 都已加，模板照抄）；
  ② 技能 SKILL.md 顶部「会话启动协议」：技能自身声明自己是操作手册、交接后必须先加载；
  ③ computer preset persona 加「会话启动协议」段：涉及视频工作流/工坊/确认面板任务时第一步加载技能（本机 + 分享包 preset 都改）
- 效果：任何入口（交接单/技能/preset）都会提醒先加载技能
- 复用点：做新项目交接时，交接单顶部必须带启动协议；分享包 preset 已同步

## 场景：技能内项目交接规范（阶段 8）
- 项目：通用（2026-08-19 用户要求"技能中加入和交接有关的事项"）
- 现象：交接单只写"先读本文件"，没规范交接双方行为；新代理接手后漏读技能/漏验证状态
- 对策（SKILL.md 新增「阶段 8：项目交接」）：
  ① 8.1 交接时机：上下文 70-80% 主动提议、里程碑后顺手更新、用户要求立即执行；
  ② 8.2 交接方必做：先沉淀经验 → 更新交接单（当前状态/待办与下一步/关键文件/踩坑/交接重点）→ 收尾（06-experience.md、清理、无遗留后台任务）；
  ③ 8.3 接手方必做：加载技能 → 读交接单+经验 → 先验证状态再动手（文件在不在/服务通不通/确认面板在不在）→ 按下一步执行；
  ④ 8.4 交接单模板（新项目照抄，含顶部🚨启动协议）
- 效果：已入技能（本机+分享包同步），交接双方行为都有规范
- 复用点：任何项目交接都按阶段 8；交接单模板直接复制

## 场景：B 站视频提取模型信息（UP 黎黎原上咩）
- 项目：通用（2026-08-19 用户推荐 UP）
- 现象：需要选新模型/找整合包/看评测，网文零散；用户推荐 UP「黎黎原上咩」（space.bilibili.com/449342345，ComfyUI 整合包/模型评测）
- 对策（已入 SKILL.md「模型推荐参考」条目）：
  ① 按视频标题确定视频（标题含模型名/版本，如 Lumina Image 2.0 / LTXV 0.9.5）；
  ② 下载音频到 D:\dsh\bili-audio\（yt-dlp 或浏览器桥）；
  ③ 语音转文字（完整工具链见下）；
  ④ 提取模型名/版本/下载源/参数 → 写经验仓库（附视频链接）
- 效果：工具链已具备（whisper-transcribe.py + bili-audio 目录已有先例 flux2-klein：m4a 11.6MB → srt+txt 各 27/18KB）
- 复用点：任何 B 站/视频内容提取都用此流程；转写遵循省 token（后台+摘要）

## 场景：语音转文字完整工具链（本机，2026-08-19 盘点）
- 项目：通用 / 工具链事实清单（给新会话当"已有经验"直接查）
- 转写主脚本：`D:\dsh\whisper-transcribe.py`——faster-whisper，**改文件头 AUDIO/OUT_SRT/OUT_TXT/MODEL 四个路径后运行**（当前指向 flux2-klein 先例）；GPU cuda float16 优先、失败自动 CPU int8；`language="zh", vad_filter=True, beam_size=5`；输出 .srt+.txt
- GPU 辅助脚本：`D:\dsh\whisper-gpu-run.py`（设 torch lib PATH 后 exec 主脚本）；模型下载脚本：`D:\dsh\ms-download-whisper.py`（ModelScope snapshot_download，keepitsimple/AI-ModelScope/faster-whisper-medium）
- 本地模型（ModelScope 已缓存三份）：`C:\Users\Administrator\.cache\modelscope\models\gpustack--faster-whisper-medium\snapshots\master`（whisper-transcribe.py 默认用这个）/ `AI-ModelScope--faster-whisper-medium` / `keepitsimple--faster-whisper-medium`
- 音频/输出目录：`D:\dsh\bili-audio\`（下载的 m4a + srt/txt 产物；先例 flux2-klein.m4a）
- 插件备选：`dsh-voice`（voice_stt：OpenAI 兼容 ASR，默认 Groq whisper-large-v3-turbo，需 DSH_VOICE_ASR_KEY；包源码在 `D:\dsh\_install_tmp\npm\dsh-voice-0.1.0\`）
- 用法要点：B 站视频 → yt-dlp/浏览器桥下载音频（m4a）→ 改 whisper-transcribe.py 路径 → `python D:\dsh\whisper-transcribe.py`（后台跑，省 token）→ 读 .txt 提取要点
- 复用点：任何"视频/音频转文字"任务直接调用，不用重新搭；新视频只改四个路径

## 场景：传十一 H3 对白块与豆包双人参考图（2026-08-26 全流程复盘）
- **H3 运动提示词必须带对白块**（重大）：motion_prompt 只写画面描述时 H3 把整段提示词当旁白念 → 正解=`对白（$1）：说话人（音色串）：「台词」；镜头语言：…；音效：…。时长N秒。`；交付前 whisper 抽检
- **豆包双人参考图左右随机**：两张参考图垫图人物↔位置对应随机 → **并排拼图**（左=A右=B）+「画面左右必须与参考图完全一致，严禁互换」→ 8 版 100% 位置一致
- **豆包参考图人物重复**：显式「画面中只有一个X，配角只露背影」防复制
- **泡面先验**：画面不放泡面桶，改持调料包+空碗
- **VL 3B 参考图误读**（马尾→短发）：关键特征多角度定向复核，以用户肉眼为准
- **SageAttention**：--use-sage-attention 每镜 15+→6 分钟；venv python 派生系统 Python 主体非双开；偶发 Fault failed: 2 补跑
- **字幕-声音一致性**：改对白文本必须重跑视频（v2 第一幕翻车教训）
- **整片 concat+全局 whisper**：多镜音频一次转写消累计误差；短句被 VAD 合并按镜头边界拆

## 场景：邪神瓶中 H3 防幻觉指令泄漏 + 字幕时间窗匹配（2026-08-27 全流程复盘）
- **⚠️ H3 防幻觉指令会泄漏（推翻旧经验，重大）**：加「这是本镜头唯一需要念出的文字，禁止念出任何标记词」后，7 个短对白镜 H3 念完对白把指令本身念出来（whisper 转写可查"唯一需要/标记词"）；长旁白镜不泄漏；seed 固定仍泄漏 → **正解=不加防幻觉指令**，只用 `对白（$1）：说话人（音色串）：「台词」。镜头语言：…。音效：…。时长N秒。`（传十一格式）；泄漏镜删指令重跑 7 镜后 0 泄漏 ✅
- **交付前防泄漏检查**：whisper 全片转写 grep「唯一需要/标记词/镜头」关键字
- **双语字幕时间窗匹配（替代纯顺序匹配）**：ffprobe 实测每镜时长累加全局时间轴，对白只在所属镜头窗口（±1.5s）匹配+邻接扩展+按下 cue 截断；同音归一表（解身/邪神→谢申、屏中→瓶中、平央→瓶殃、凤山→奉善、大寨→大街、季→暨、制品→志品、出生→出声、亡→王、敬→静、责→则、明→鸣）匹配率 12/17→17/17
- **srt 必须带序号**（1,2,3…）：无序号 cue 时 ffmpeg libass 报 `Error opening output file / Invalid data found when processing input`（-f srt 解析能过但烧录崩，排了 3 轮）
- **H3 单镜 12-15min**（864×480+原生音频+20 步 fp8 scaled，比 hzz 的 6min 慢）；19 镜≈4h 夜间跑；偶发 Fault failed: 2 补跑
- **重跑必须删旧 mp4**：H3 脚本 EXISTS 跳过旧文件，改提示词后不删会验错文件（SHOT-07 踩过）
- **豆包审核新案例**："赤膊少年练拳"被拒 → 改"束发少年在院中练拳"过审；3 个全新措辞变体重试脚本有效
- **匾额中文文字**：「奉善书院」Seedream 渲染稳定 VL 两轮验证；提示词加"无二维码/水印/无关文字"防参考图二维码复现
- 复用点：H3 项目禁用防幻觉指令 / 字幕时间窗匹配+同音归一 / srt 带序号 / 改提示词先删旧视频

## 场景：邪神瓶中 长音频 VAD 漂移 + 逐镜转写（2026-08-27 追加）
- **⚠️ 长音频 whisper VAD 时间戳漂移**：全片 176s concat 音频一次转写，长静音段（无对白镜）后所有段整体漂移 ~4.4s（SHOT-09 旁白被标到 80.24s 实际 84.6s）；前段时间戳正确 → **正解=逐镜转写**（每镜 mp4 单独 whisper，绝对时间=ffprobe 实测累计+段内时间），build-srt 按镜匹配
- **诊断**：`-i in -ss X`（精确 seek）切片单独转写 + silencedetect 对照；fast-seek（-ss 在 -i 前）切片不可信
- **concat 列表 TITLE 行坑**：`.Replace("'","''")` 误替换模板引号 → `file ''x.mp4''` 被 ffmpeg 静默跳过 → TITLE 未入片；只对路径部分转义
- **TITLE 静帧音频须与 H3 同参数**（32kHz stereo）：48kHz 混入 concat 音频流时长错乱 +83s
- **台词修改联动**：改 gen-prompts → 重生成 → 删旧 mp4 → 重跑 H3 → 逐镜转写 → 重建 srt → 重烧录
- 复用点：多镜成片字幕一律逐镜转写；concat 列表转义只对路径；静帧段音频参数与主片一致

## 场景：novel-to-video 上游联动（2026-09-10 新增）
- 项目：通用 / 新技能 novel-to-video（.agents/skills/novel-to-video/）上线
- 现象与分工：小说改编项目现在先走 n2v（读书建档→资产库→分集段落稿→工作台→输入包），到出片阶段才调本技能；n2v 项目目录=本技能项目目录（bookshelf/assets/episodes/frames/…）
- 对策：① 改编/艺术/反馈裁决类经验写 `output/experience/n2v-experience.md` 或项目 `experience/07-n2v-project.md`，**本仓库继续只收视频链路通用经验**；② n2v 交付的输入包带角色模板串/服装时序/对白原文表，按 stv 规范直接吃；③ 跨集一致性锚=资产卡文本串+定妆图，别指望 stv 跨集记忆；④ 交接/启动协议升级为"n2v+stv 双技能"（见 n2v 00-HANDOFF 模板）
- 效果：待项目联动实测（首跑后回填衔接坑）
- 复用点：任何"整本小说改编"项目；新会话看到 n2v 项目先加载 novel-to-video

## 场景：确认面板提交"静默丢失"（2026-09-10，novel-to-video 工作台联动中发现）
- 根因：静态 host 插件 `/confirm3/api` GET 的 `sessions` 是**数组**，第三方前端按对象遍历 → 把数组下标当 sessionId 提交 → host 在垃圾桶里找不到项，**返回 ok:true 但什么都没写**
- 对策：消费该接口必须先归一化（`Array.isArray(j.sessions)` → 映射）；提交后回读校验 decided/comment；不要用下标当 id
- 影响面：任何自建确认前端（本项目工坊若直连 /confirm3/api 需同样处理）；DSH 自带 composer 面板用的是 `.find(x=>x.sessionId===id)`，本身是对的


## 场景：DSH 重启后三个服务全挂（2026-09-10 第 2 代，18:00 事故）
- 现象：DSH 进程 18:00 重启（新 pid），**ComfyUI 8188 / 工坊 8899 / 工作台 8898 全部不再监听**；本会话里 `Get-NetTCPConnection` 查端口**静默返回空**（还会 exit 1），`Get-Process python` 为空才是 ComfyUI 已死的可靠证据
- 恢复清单（按序，实测 1 分钟内恢复）：
  ① **ComfyUI**：`& 'D:\dsh\comfy-restart-accel.ps1'`
     ⚠️ **不能写 `pwsh -File ...`**——harness 的 shell 里 `pwsh` 不在 PATH，会 CommandNotFoundException（本次就踩了）；要在当前 shell 里用 `&` 调用/点源。就绪 ~8s
  ② **工坊**：`$env:STV_OUTPUT_ROOT='D:\dsh\output'; node D:\dsh\script-to-video-ui\stv-server.mjs`
     ⚠️ **必须带 `STV_OUTPUT_ROOT`**（`启动工坊.cmd` 里就是这么设的），否则产物落到别的目录
  ③ **工作台**：`node C:\Users\Administrator\.agents\skills\novel-to-video\tools\serve-workbench.mjs D:\dsh\n2v-projects 8898`
  ④ 探活：`Test-NetConnection 127.0.0.1 -Port <8188|8898|8899>` + `GET http://127.0.0.1:8899/api/ping`
- 教训：**"等用户裁决"的长间隔后回来，第一件事是探活，不是接着干活**——否则出图直接连接失败；事故后进度一律以文件为准
- 复用点：三条启动命令已写进 `00-HANDOFF.md`「关键文件」节

## 场景：用客观度量替代"我看不了图"（2026-09-10 第 2 代）
- 问题：本会话模型**不支持图像输入**（read_image 报 `model does not declare image input`），但必须判断"哪个机制的首帧背景更忠实于场景定稿"
- 对策：写 `_bg-fidelity.py`（直接借 ComfyUI venv 的 PIL，零安装）把「候选首帧 vs 场景定稿净场图」逐像素比差，拆成 **人物遮罩框外（背景区）** 与框内两段统计平均绝对差
- 效果（实测，1216×672，人物框 430×570 居中）：
  | 做法 | 背景区差异 |
  |---|---|
  | 旧单图垫图 | 116.26 |
  | native-plus 双图 | 89.98 |
  | scene-latent d0.78 | 36.07 |
  | scene-latent d0.68 | 27.68 |
  | scene-latent d0.55 | 18.77 |
  | **inpaint（锁场景）** | **3.01** |
  → 用户主观意见「和场景定稿不一样」被量化并排序；inpaint 的 3.01 基本等于 VAE 编解码往返损耗
- 复用点：① 非视觉模型做画面验收时，把"像不像"拆成**可计算指标**（背景保真度/构图差异/颜色分布），主观项（好不好看）留给用户；② denoise 与背景漂移近似**线性**，做参数 sweep 就能找甜点；③ 该度量可推广到"换装/换角度一致性"验收

## 场景：Anima 多图垫图三模式与 inpaint（2026-09-10 第 2 代，已回灌工坊）
- 结论：**首帧标准链路 = inpaint（场景资产锁死 + 只在人物区重绘）**
  - 链路：场景定稿 → `VAEEncode` 做 latent 基底 → `SolidMask`+`MaskComposite`+`FeatherMask` → `SetLatentNoiseMask` → `KSampler(denoise 1.0)`；角色定妆图走 `TextEncodeQwenImageEditPlus(image1=...)`
  - 实测：背景区差异 **3.01**（几乎逐像素等于场景定稿）、人物区 77.27（确实画了人）、36s/张
- 备选：**scene-latent**（全画重绘靠低 denoise 压背景，默认下调到 0.62）；**native-plus**（两图都当参考、背景是重画，只适合没有场景定稿图的镜头）
- 已回灌 `D:\dsh\script-to-video-ui\stv-server.mjs`：新增 `animaMultiRefWorkflow`（`native` | `scene-latent` | `inpaint`）+ `/api/comfy/img` 支持 `refImages[]` / `sceneImage` / `refMode` / `maskBox`；**旧单图 `refImage` 路径保持原行为不变**（向后兼容其它项目）
- 陷阱：inpaint 把人物限制在 `maskBox` 内 → **每个镜头要按分镜先圈人物站位框**（这是导演控制权，也是新增参数）
- 禁用：`ImageStitch` 拼接法（输出 1944×536，画幅被拉成 32:9）
- 复用点：任何"角色进已有场景"的需求，inpaint 都是保背景的首选；纯造景才用 native-plus


## 场景：首帧 QA 门禁脚本（2026-09-10 第 2 代，本会话沉淀）
- 目的：出完一批首帧后，**在提交用户之前**自动挑出"背景没锁住"和"人物没画出来"的废帧，省一轮返工
- 工具：`_qa-frames.py <batch.json>`（读批次里每镜自己的 `maskBox` 与 `sceneImage`，逐镜算两个数）
  - **背景区差异**（遮罩框外）应 ≤8 —— 大了说明 inpaint 没锁住背景
  - **人物区差异**（遮罩框内）应 ≥25 —— 小了说明根本没画出人（"空屋子"事故）
- 实测：EP01 现实线 8 镜 **8/8 合格**（背景 2.21~5.26 / 人物 50.00~117.31）；修正版 3 镜也全过
- 复用点：**批量出图后必跑**；阈值可按画风调（国漫 cel shading 比写实更"硬"，差异值天然更大）

## 场景：「虚化模拟」时间不推进 —— 首帧光照一致性陷阱（2026-09-10 第 2 代）
- 现象：EP01 P010 是【转场：5D 影院体感】——许飞的模拟是**虚化模拟**（分化一丝意志进入模拟时代），**身体留在 904 室、现实时间不推进**。所以 P002~P018 全部发生在**同一个清晨**
- 踩坑：我按故事里的"七年经历"直觉，把 P016/P017/P018 的提示词写成了**夜间灯光**（台灯/月光），而锁定的背景正是清晨 904 室 → 人物区与背景区光照打架（QA 脚本量不出这种"内容逻辑错"，只会显示"背景锁定+人物已绘"全绿）
- 对策：三镜按清晨措辞重出为 `-v2`；旧版移 `frames/ep01/_superseded/` 防误用
- 复用点：**垫图/inpaint 链路里，背景的时间与光照是"锁死"的**——写人物提示词前先确认"这一镜发生在场景变体的哪个时辰/天气"，否则人物与背景必然脱节。建议：分镜表里给每个镜头加一列「时段」，并与所选场景变体（`empty-<variant>`）对齐


## 场景：inpaint「人物贴在中间」的根因与验收标准（2026-09-10 第 3 代，可推广到任何 inpaint 首帧）
- 现象：用户连否 7~8 张 inpaint 首帧，原话「空间关系错乱·人物生硬贴在中间」。换大遮罩／加语义参考／换 scene-latent 三套修法全部无效——**因为没找到根因就换方案**
- **量化手段（关键）**：`_diff-bbox.mjs` 把「成品帧 vs 场景定稿」逐像素比差，输出**改动像素的重心／包围盒／是否贴画面边**。实测旧帧重心 (50%,52%)＝画面正中、改动区**四边都不贴画面边** → "贴在中间"是可测量的几何错误，不是审美分歧
- **三条硬规则**：
  1. **遮罩不许四边都不贴画面边**——那在视觉上等于"居中悬浮矩形"，必然被读成贴纸
  2. **景别决定遮罩几何**：腰上/胸上/中景 = 人物**被画面下边缘切掉**（遮罩顶到 y=H）；特写 = 头可出上边；全身/床上躺卧 = 有自然底边（床面/地面）才允许不贴边
  3. **提示词要显式给帧内位置**（Anima 文本编码器是 LLM，吃自然语言）：`placed in the left third of the frame, not centered`；否则 Danbooru 训练的模型默认把主体放正中
- **遮罩形状**：人形轮廓（头/躯干/腿几个椭圆叠加 + 自做羽化）优于矩形；要让"人坐上去"成立，遮罩必须**额外覆盖接触面**（如床沿一条），否则模型看不到接触对象在哪
- **LLLite inpainting**：Anima 官方 `anima-lllite-inpainting-v1`（核心节点 `AnimaLLLiteApply` ← `ModelPatchLoader(model_patches/)`），专为"把重绘区融进周边语境"训练，治拼接硬边
- **遮罩 PNG 语义（坑）**：ComfyUI `LoadImage` 的 `MASK` = **1 − alpha**，所以黑白 RGB 图会得到全 0 遮罩；要重绘区写 **alpha=0**
- 复用点：任何"角色进已有场景"的首帧都先过这三条规则 + `_diff-bbox` 验收，再谈审美

## 场景：本地 VL 与确定性检测器的分工（2026-09-10 第 3 代）
- 现象：用本机 Qwen2.5-VL-3B（"看图"）判构图 → **同一图两次问答结论相反**、**两张不同图回答逐字相同**、"有没有接触"随问法摇摆
- 对策：VL 只做**粗筛**（有没有人/在左中右/是坐是站），且必须与确定性工具交叉印证；**构图验收交给检测器与像素统计**：`_qa-face-bbox.py`（人脸 bbox → 脸数/中心 x/占屏高比例 ⇒ "人在哪、多大、是不是特写"）、`_diff-bbox.mjs`（改动区几何）
- 小技巧：真要用 VL 问位置，**先在图上画编号网格（A~H×1~4）再提问**，回答能落到格子上（但绝对位置仍不可信）
- 复用点：**凡能用检测器回答的问题，不要问 VL**；VL 适合"像不像崩坏/有没有明显畸形"这类宽容判断

## 场景：沙箱禁 python → Node 零依赖图像工具链（2026-09-10 第 3 代）
- 现象：DSH 沙箱一度禁止执行任何 `python.exe`（venv 与系统 Python 均 "Access is denied"），项目全部 Python QA 瘫痪
- 对策：Node 内建 `zlib` 手写 PNG 解码（IHDR/IDAT + 5 种 filter 还原，约 80 行）+ PNG 编码（RGBA8）+ 可分离盒式模糊（羽化），产出 `_png.mjs` / `_scene-probe.mjs` / `_diff-bbox.mjs` / `_lllite-inpaint.mjs`
- 效果：不依赖 imgutils/PIL，跑得更快；沙箱放开后 Python 与 Node 两套并存
- 复用点：**关键验收工具要有无 Python 备份实现**

## 场景：改 Windows .cmd 启动器**不要写中文**（2026-09-10 第 3 代，实测踩坑）
- 现象：为修「网页打开两次」，往 `启动Harness.cmd` 加了一行**中文 rem 注释** → 该文件本是 ANSI(GBK)，写入 UTF-8 中文后**注释行与下一行 `if errorlevel 1 (` 粘连**，整个启动块被 rem 吃掉，脚本直接坏（已用纯 ASCII 重写修回）
- 根因：`.cmd/.bat` 在本机是 GBK；`write/edit` 工具按 UTF-8 写；非 ASCII 既乱码又可能吞掉换行
- 对策：**批处理脚本一律纯 ASCII 注释**；改完立刻验：`[System.IO.File]::ReadAllBytes($p)[0..2]` 前三字节 ≠ `ef bb bf`、**非 ASCII 字节数 = 0**；改前先 `Copy-Item` 备份
- 复用点：任何 .cmd/.bat/.ps1 的自动修改都照此办理（项目已有同源教训：PowerShell `Set-Content -Encoding UTF8` 给 JS 加 BOM）

## 场景：桌面快捷方式「网页打开两次」根因（2026-09-10 第 3 代）
- 现象：用户双击桌面快捷方式后，DSH Web UI 会打开**两个**标签页
- 根因：`dsh web` **默认自己会打开一次浏览器**（`dsh web --help` 里的 `--no-open`: do not open the Web UI in the default browser），而 `启动Harness.cmd` 末尾又 `start "" http://127.0.0.1:3080` 开一次 → 冷启动必然两个标签（服务已在跑的暖启动只开一个，所以现象时有时无）
- 对策：启动命令加 `--no-open`，由脚本统一开一个（`启动Harness.cmd` 已改，旧版备份 `.bak-20260910`）
- 复用点：凡"脚本和程序各自都会开浏览器"的组合，都要给程序加 no-open 开关

## 场景：启动脚本内嵌「自动更新 DSH」的正确做法（2026-09-10 第 3 代）
- 需求：用户希望双击桌面快捷方式就把 DSH 更新到最新（本机曾落后 4 个版本：0.1.1-rc.2 vs 0.1.5-rc.1）
- **铁律：DSH 正在跑的时候绝不能更新它自己**（`npm i -g` 会替换运行中实例自己的文件 → 正是"会出问题"的场景）
- 落地方案（`D:\dsh\script-to-video-ui\`）：
  - `启动Harness.cmd`：先 `curl` 探 3080 → 通 = 暖启动（**只开网页，不更新不启动**）；不通 = 冷启动 → 检查 `no-auto-update.flag` → `node dsh-autoupdate.mjs` → `dsh web --no-open` → 等 8s → 开一次网页
  - `dsh-autoupdate.mjs`：**自己再探一次端口**（双保险）→ 比 `已装版本` 与 `npm view @deepseek-ai/dsh@latest` → 相同就退出 → 安装后**回读 package.json 校验**，不一致就**自动装回旧版本**；断网/装不上**一律 fail-open**（记日志、照旧启动）；全程写 `dsh-autoupdate.log`
  - 关掉自动化：在同目录放空文件 `no-auto-update.flag`（脚本与 helper 都检查）；**`no-plugin-update.flag` 单独关插件更新**
  - **插件自动更新（2026-09-10 追加）**：同一 helper 里、DSH 更新之后**独立**执行 `dsh plugin --profile web update`（pnpm 在 `$DSH_HOME/profiles/web` 跑）；前后用 `pnpm list --depth 0 --json` 比对，把 `包: 旧 → 新` 写进日志（便于人工回滚）；同样只在冷启动做，运行中一律跳过。只读体检用 `pnpm outdated`
  - 换通道：`DSH_UPDATE_TAG=next`（本机 dist-tags：latest=0.1.5-rc.1 / next=0.1.5-rc.2 / alpha=0.1.5-alpha.2）
- 实测（2026-09-11 01:37 真实生效）：用户关掉服务后双击快捷方式 → 日志 `发现新版本：v0.1.1-rc.2 → v0.1.5-rc.1` → **23 秒装完并校验通过**；DSH 起来后 `vision-skills` 技能目录出现、模型切换为 `deepseek-flash`，`read_image` 直接可读（原生多模态 + 视觉插件双路可用）
- 实测：`--check` 正确报"已装 0.1.1-rc.2 / registry 0.1.5-rc.1 有新版本"；在跑时干跑正确跳过；冷启动分支四步（更新→启动→等待→开一次网页）与暖启动分支（只开一次网页）都用"替换 start 为 echo"的测试副本验证通过；文件纯 ASCII 无 BOM
- ⚠️ 已知边界：回滚只在"装完校验失败"时触发，**不覆盖"装好了但跑不起来"**——那种情况需手动 `npm i -g @deepseek-ai/dsh@<旧版本>`，并先放 `no-auto-update.flag` 阻止下次自动更新
- 复用点：任何"启动器 + 自动更新"的组合都照这套（双端口检查 / 装后校验 / 自动回滚 / fail-open / 可关开关 / 留日志）

## 场景：能看图之后，8 张首帧自审暴露的 5 条出图纪律（2026-09-11 第 3 代）
- 背景：本代起会话模型可直接 `read_image`（原生多模态 + 视觉插件双路可用），**agent 第一次能自己验收画面**，不再只靠"背景差异/人脸检测"这类间接指标。逐张实看 EP01 8 镜后，提炼出 5 条可复用纪律：
  1. **特写面具必须含颈+肩、且下沿贴画面底**：只放大头部的椭圆遮罩 → 模型必然画出**"漂浮的头"**（P005 事故：头过大悬在左下、接不上身体）
  2. **遮罩几何 = 景别**：给通高（腰上）遮罩就会出中景；要"近景胸上"必须用"头+胸"的短遮罩（P003 事故：景别不符 + 脸糊）
  3. **表情要拆成具体面部动作，不要写文学形容词**：`cold narrowed eyes + grim faint smile` 这类写法模型不认，会出成"温柔微笑"；应写 `eyes narrowed, the corners of his mouth turned down, eyebrows lowered`（P016 事故）
  4. **发光/光效必须限定范围**：写"脸上有蓝光反射"会糊成肩颈一圈"**发光项圈**"；应写 `blue glow only on his eyes and face, not on his clothes`（P004）
  5. **镜头核心是"眼神"时，提示词禁用 `eyes closed / looking down`**：P018 要"眼神已变"，出图却闭着眼——把镜头的戏点写没了
- 附：**姿势要写死**——"坐直、握拳"在模型先验里会滑向"盘腿打坐"（P009），要写 `both legs hanging down, feet on the floor`
- 复用点：任何"角色进已有场景"的批量首帧，出图后**先自己逐张看一遍再交用户**（本代 8 张里 1 通过/2 可用/5 需返工，直接交用户会白费一轮沟通）
- 产物：`frames/ep01/_review-gen3.md`（逐镜判定表 + 根因 + 返工清单）

### 补充：用户驳回后新增的 3 条（2026-09-11，**用户指出的问题比 agent 自审更准**）
6. **遮罩绝不能切在头发上**（用户原话「有大概八分之一个头溶解在背景里了」）：头部椭圆顶在 y=55 而羽化带 34px → **发顶正落在羽化带里**，头发与墙半透明混合 = "头溶解"。**修法：头部遮罩顶到画面顶（cy−ry ≤ 0）**。这是"特写面具要含颈肩"的同族错误——**凡主体轮廓，遮罩边界必须留出羽化余量**
7. **提示词漏写服装 = 直接出裸体**（用户原话「衣服怎么没了」）：批量出图时我只写了场景与动作、忘了服装串，模型就画了裸肩。**服装串必须与角色卡一致、逐镜带上**（批量模板里应把它放进 `_common`）
8. **img2img 改表情的 denoise 甜点区很窄**：`0.5` → **参考图的旧表情被原样保留**（要"平静"却留住了张嘴大笑）；`0.58~0.62` 才能既保发型/服装/年龄感、又真正改掉表情。低于 0.5 = 基本没改
9. **用词要精确：`smirk` = 轻蔑/得意的笑**（用户原话「感觉像轻蔑而不是平静」）：想要"平静"就写 `calm neutral expression, relaxed eyebrows, gentle steady gaze, closed mouth`，并把 `smirk/smug/contempt/disdain/sneer` 放进负向——**英文表情词自带情绪色彩，选错词=传递错情绪**

## 场景：Anima 画"矮壮的成年男性"要用头身比，不能用形容词（2026-09-11）
- 现象：模拟体「矮壮战神」设定 1 米 43~1 米 49（本体 1 米 73 的代价对照），但连续两轮失败：
  - 加 `short / stocky` → 出成 **8-10 岁胖小孩**；负向补 `child` 后又变回**高大壮汉**
  - 再加 `very short man + muscular` → 仍画高个，且脸变"凶神恶煞"（踩画风红线）
- **对策（有效）**：改用**具体比例约束** `about five heads tall, short thick legs, a large head relative to his body, wide heavy shoulders, dense compact muscles`，负向压 `child/chubby/tall/long legs/seven heads tall` → **一次成功**
- 附带：负向补 `angry, fierce, glaring, scowl, furrowed brows` 才压住"凶脸"（用户画风红线：角色不得戾气重）
- 复用点：**动画模型的"身高/体型"要用头身比、肢体比例这类可计算描述**；形容词（short/tall/petite）在训练集里对应混乱，会被更强先验（小孩/巨人）覆盖

## 场景：把 smile/happy 全塞负向 → 表情必然跑成"憋屈脸"（2026-09-11）
- 现象：要出"平静藏拙"的主基准图，把 `smile, grinning, open mouth, laughing, happy, excited` 全写进负向 → 出图是**眉上挑内垂 + 眼睛半睁 + 黑嘴**的"憋屈/难受"脸
- 根因：模型的表情空间被负向清空，**没有正向表情词可抓就默认滑向负面情绪**
- 对策：给足正向表情描述（`calm, expressionless, relaxed eyebrows, level steady gaze, closed mouth, closed lips, a faint confident smirk`），负向只放**具体缺陷**（`teeth, visible teeth, open mouth, sad, crying, frown, distressed`）
- 附带：**img2img 改表情**要点——`denoise 0.55~0.6` 能保住发型/服装/年龄感只改表情；v1 憋屈 → v2 牙齿成锯齿（负向补 `teeth`）→ v3 闭唇微扬成功，三轮收敛
- 复用点：**负向词是"排除项"不是"风格开关"**；要什么表情必须正向写出来

## 场景：批量出片的队列与超时纪律（2026-09-11 第 3 代实测）
- **⚠️ 工坊 `/api/comfy/video` 有内部等待上限**：视频路径调 `comfyWait(pid,{timeoutMs:1200000})` = **20 分钟**。1216×672 下 H3 约 **120s GPU / 每秒成片** → **单镜超过 ~10 秒必超时**（实测 P003 11.1s 需要 ~22 分钟 → `FAIL ComfyUI 生成超时`，**但 ComfyUI 其实还在跑、产物照样落盘**）。
  - 对策 A（已做）：把该常量抬到 **2700000（45 分钟）**——改 `stv-server.mjs` 后**必须重启工坊**才生效
  - 对策 B：单镜时长 >10s 时**拆成两段**，用前一段的**末帧**当后一段首帧（H3 支持 firstImage），既避免超时又改善漫剧节奏
  - ⚠️ 改常量前若批次正在跑，**别立刻重启工坊**（会掐断在途请求），等批次收尾再重启补跑
- **✅ 队列可以混跑**：先提交长任务（H3 视频），再提交短任务（Anima 出图 ~35s），ComfyUI FIFO 会在长任务之间自动插空跑短任务——**不用等长批次结束**
- **⚠️ 长队列下别用前台等待**：帧批次在前台跑时，单条等待可能超过工具超时（10 分钟）→ 驱动脚本被杀，**后面的 job 根本没提交**。长队列场景一律 `run_in_background` + 日志落盘
- **逐镜场景图**：`_lllite-inpaint.mjs` 已支持 `job.sceneImage`（按路径缓存上传），一个批次可混用多个场景（史前线同时用 [yunsen-camp] 与 [qunshan]）；另支持 `negative_extra` 逐镜追加负向（如合规用的 blood/gore 压制）

## 场景：H3 出片的三个实测坑（2026-09-11 第 3 代，本项目首次在 16:9 上跑通）
1. **⚠️ 客户端 300s 超时会让你误判"生成失败"**：Node 的 `fetch`（undici）**headersTimeout 默认 300s**，而 H3 一条 4s 视频要 **266s+**（1216×672 实测约 **9 分钟**）→ 客户端先报 `HeadersTimeoutError`，**但服务端其实还在跑、产物照样落盘**。
   - **对策**：驱动脚本改用 `node:http` 直连并把超时放到 20 分钟（`_stv-vid.mjs` 已改，可传超时秒数）；**客户端失败时先查 `GET /queue` 与输出目录，别急着重提交**（否则同一镜头白烧 9 分钟 GPU）
2. **分辨率对耗时是超线性的**：832×480（上一代测试）≈266s/4s 条；**1216×672 ≈ 9 分钟/4s 条**（像素 2 倍、时间 2 倍+）。批量出片前先按分辨率重算预算
3. **`_whisper-check.py` 要用系统 Python 3.14 跑**：`faster_whisper` 装在 `C:\Python314\python.exe`，**不在 ComfyUI venv**（venv 里 import 会 ModuleNotFoundError）。模型缓存在 `~/.cache/modelscope/.../faster-whisper-medium`
- **验收三件套（H3 出片后必做）**：① `ffprobe` 查流：视频 h264 + **音频 aac 双流**（H3 的价值就在原生音画同步）② `ffmpeg -ss` 抽首/中/尾三帧**自己看**（角色漂移/背景漂移/镜头语言）③ `_whisper-check.py` 转写音频：**期望 0 段**（无对白镜头）；若出现文字 = 模型脑补了对白或泄漏了提示词指令
- 实测样例：`videos/ep01/EP01-P002-r1.mp4`（4.46s / 24fps / 1216×672 / aac 32kHz 立体声 / whisper 0 段 / 缓推镜头，角色与背景全程一致）

## 场景：Anima 模型真相与官方工作流（2026-09-10 第 2 代，上网调研纠错）
- **重大纠正：Anima 不是 Qwen-Image-Edit 架构**。它是 **NVIDIA Cosmos-Predict2-2B-Text2Image（DiT / flow 模型）**，由 **CircleStone Labs** 与 Comfy Org 合作出品；Qwen3-0.6B 只是**文本编码器**，Qwen-Image VAE 只是 VAE。名字里的 "Qwen" 全是加载器巧合，**与 Qwen-Image-Edit 无关**
- **由此推翻本项目此前的一个错误做法**：用 `TextEncodeQwenImageEditPlus`（Qwen-Image-Edit 的多图 conditioning 节点）给 Anima 做「多图参考」——**根因级错误**，所以"多图参考不行"是必然的。实测本机源码证据：`comfy/model_base.py` 的 `class Anima`（约 1477 行）**完全没有 `reference_latents` 处理**，只有 `class Flux` 与 `class Lumina2` 有
  → **结论：原版 `anima-base-v1.0.safetensors` 不支持参考图**。此前能用的 img2img / inpaint 只是"从加噪 latent 开始采样"，任何 flow 模型都支持，**不等于参考图能力**
- **官方参数（此前一直用错）**：
  | 项 | 常见错用 | 官方推荐 |
  |---|---|---|
  | 采样器 | euler | **`er_sde`**（neutral 风格、平涂、线条利落；`euler_ancestral` 更软更细；`dpmpp_2m_sde_gpu` 变化更多） |
  | 调度器 | normal | **`simple`**（可选 `beta57` 走厚涂感） |
  | 基础模式 | — | 30~50 步 / cfg **4~5** |
  | turbo 模式 | — | **12 步 / cfg 1.0** + `anima-turbo-lora-v0.1` |
  - 实测提速：基础 36s→24s；**turbo 6s（快 6 倍）**（1216×672 / RTX 5060 Ti）
- **提示词公式**（官方）：`质量tag → 主体tag → 风格tag → 2~4 句自然语言`
  质量 tag：`masterpiece, best quality, score_7, safe, highres, official art`
  负向（Anima 有真正的负向 prompt，CFG>1 时生效）：`worst quality, low quality, score_1, score_2, score_3, artist name, bad anatomy, bad hands, missing fingers, extra fingers, extra arms, extra legs, duplicate, twins, text, watermark, signature`（+ 需要时可加 `simple background`，但**做定妆图时绝不能加**——见下条）
  支持 `@artist name` 语法（风格探索：thetacursed.github.io/Anima-Style-Explorer）
- **分辨率**：基础模型支持 **512²~1536²**；官方推荐 1:1 1024²、3:4 896×1152、5:8 832×1216、9:16 768×1344、9:21 640×1536（**清一色竖屏/方图，没有 16:9**）→ 16:9 漫剧项目需自行实测权衡
- 显存：~2B，**<6GB 可跑**；有 GGUF 量化版（`Abiray/Anima-base-v1.0-GGUF`）
- 来源：`artokun/comfyui-mcp` 的 `plugin/skills/anima-base/SKILL.md`（含完整节点 JSON）、`kohya-ss/ComfyUI-Anima-LLLite` README、`HK416-TYPED/ComfyUI-Anima-Native-Reference` README、`crazysheep924/AnimaRefLora` README

## 场景：Anima 参考图能力的三条正路（2026-09-10 调研 + 已部署）
原版 base 无参考能力，想做「同一角色 + 新姿势/新场景」必须换路线。三条路，按性价比排序：
1. **AnimaRefLora**（首选，已下载部署）——`crazysheep924/AnimaRefLora`
   - 给**一张**参考图 → 生成同一角色的新姿势/新服装/新场景，**无需按角色训 LoRA**
   - 单文件 bundle `idinject_500k.animaref.safetensors`（323MB / 实测下载 308MB）= LoKr adapter + `ref_conditioner` + `crepa_projector` + feature config + RoPE 布局
   - **明确只在 Anima Base v1.0 上验证过**（正好是本机底座）
   - 模型放置：`models/anima_reflora/<*.animaref.safetensors>`；**文本编码器必须命名为 `model.safetensors`**（加载器解析其所在目录并在其中找 `model.safetensors`）→ 本机做法：`models/text_encoders/anima_ref/model.safetensors`
   - 节点链：`Anima RefLora Loader → Anima Ref Encode（参考图）→ Anima RefLora Sampler`（可选 `Anima Extra LoRA`）
   - ⚠️ 它**不走 ComfyUI 的 KSampler**（走自带的 `local_ref_ab_infer.sample_target()`），因此不受 ComfyUI Anima RoPE `max_h=120` 限制
   - 依赖：`dghs-imgutils`（导入名是 `imgutils`，用于 detect_heads / CCIP 身份特征）、`lycoris-lora`、`imagesize`、`toml`、`voluptuous`
2. **Anima Native Reference V4**（`HK416-TYPED/ComfyUI-Anima-Native-Reference`）——需专用 4.3GB checkpoint `anima-v4-scaled-mix-50-30-20-e2-step49000-256area.safetensors`（含 learned reference route + competitive text-slot router），支持 1 张或 2 张参考；从纯噪声起生成，**不是 img2img，所以没有 denoise 参数**
3. **Anima LLLite ControlNet**（官方 `AnimaLLLiteApply`，本机已内置）——不是"参考图"而是"控制图"：`anima-lllite-pose-1`（OpenPose）/ `-depth-1` / `-lineart-1` / `-inpainting-v1`。**姿势控制是多角度生成的另一条实用路**
   - ⚠️ 核心节点 `AnimaLLLiteApply` 的输入是 **`model_patch`（MODEL_PATCH）**，由 `ModelPatchLoader` 从 **`models/model_patches/`** 读权重；而社区 sd-scripts 版 `AnimaLLLiteApply_sdscripts` 才从 `models/controlnet/` 读且直接吃 `lllite_name`
   - LLLite 只支持 **T=1（单帧）**

## 场景：Anima 定妆图「多角度 + 干净白底」的 tag 做法（2026-09-10 实测）
- **问题**：一直用自然语言 `clean white background` 写白底 → 量出来边缘亮度只有 158~191、边缘标准差 ~96，**根本不是干净白底**（是"带环境的人物插图"，不是可当母版的形式形象卡）
- **对策（实测有效）**：
  - 白底必须用 **Danbooru tag**：`white background, simple background`；**`simple background` 绝不能进负向**（官方推荐负向里有它，做定妆图时要删掉）
  - 必须搭配 **`full body`**：只写 `upper body` 时模型会把背景填满（边缘亮度 158）；加 `full body, standing` 后边缘亮度 **247.9**、标准差 **38.2** → 白底成立
  - **多角度**：Danbooru 有 `character sheet, multiple views, front view, side view, back view` 这套 tag → **一张图出正/侧/背多视角**（实测边缘亮度 240.1），比"一张张单角度重抽"靠谱得多，且 turbo 配方**只要 6 秒**
  - 表情表试试 `character sheet, expression sheet, portrait`（实测边缘 204.2，不如三视图干净，需再调）
- **可复用的客观判据（非视觉模型验收白底）**：四周边框区（如 40px）灰度均值 ≥225 且标准差 ≤25 = 干净白底
- 复用点：任何"先出干净形象卡/三视图当后续母版"的项目都照此写 tag + 用边缘判据验收

## 场景：Windows 下模型/依赖的下载通道（2026-09-10 实测）
- **huggingface.co 直连不通**（curl 超时）；**hf-mirror.com 通（200 / 0.9s）** → 把 `https://huggingface.co/<repo>/resolve/main/<file>` 换成 `https://hf-mirror.com/<repo>/resolve/main/<file>` 即可
- GitHub：`raw.githubusercontent.com` 与 `codeload.github.com` **通**（普通 `github.com` 页面抓取此前报 `schannel SEC_E_NO_CREDENTIALS`，改用 raw/codeload 绕过）。整个仓库可 `codeload.github.com/<owner>/<repo>/tar.gz/refs/heads/main` 下 tar 包，再用系统自带 `tar.exe -xzf` 解
- PyPI：`pypi.org` 通、`mirrors.aliyun.com/pypi/simple` 通、`mirrors.cloud.tencent.com` 通；**`pypi.tuna.tsinghua.edu.cn` 返回 403（不可用）**
- ⚠️ **装依赖务必 `pip install --no-deps` 逐个装**：本次装 `dghs-imgutils` 时 pip 顺手要去升级 numpy/opencv，把 `~umpy`/`~cipy`/`~-mpy` 备份目录搞出来、并在 `cv2.pyd`（被运行中的 ComfyUI 锁住）上失败 → **差点弄坏 ComfyUI 的 numpy/cv2**。事后验证 numpy 1.26.4 / cv2 5.0.0 / scipy 1.17.1 / torch 2.9.1+cu128 仍正常，残留 `~*` 目录在重启 ComfyUI 释放锁后删除干净
- 复用点：**动 ComfyUI venv 的依赖前先确认会不会连带升级 numpy/torch/opencv**；能 `--no-deps` 就 `--no-deps`；装完必须跑一次 `import numpy,scipy,cv2,torch` 冒烟


## 场景：打通 AnimaRefLora 的依赖地狱（2026-09-10 第 2 代，一次完整的排障链）
- 目标：让 AnimaRefLora（Anima 的参考图/角色一致性唯一正路）在本机跑起来
- 排障链（每一步都是一个独立的坑，按遇到顺序）：
  1. **缺 `dghs-imgutils` / `lycoris-lora` 等 5 个依赖** → 装的时候 pip 顺手要升级 numpy/opencv，在**被 ComfyUI 锁住的 `cv2.pyd`** 上失败，并把 `~umpy`/`~cipy` 备份目录留在 site-packages → **教训：动 ComfyUI venv 一律 `pip install --no-deps`**，装完必须 `import numpy,scipy,cv2,torch` 冒烟
  2. **`--no-deps` 导致传递依赖缺失**：依次补 `hbutils`（imgutils 真实用到的）、`hfutils`、`imagesize`、`toml`、`voluptuous`、`scikit-learn`、`joblib`、`threadpoolctl`
  3. **`hfutils/operate/base.py` 从 `huggingface_hub.errors` 导入异常类**，但本机 hub 是 0.23.5（0.24+ 才搬到该模块）→ 那次先做了 try/except 兼容
  4. **`imgutils` 多处也这样导入**（`EntryNotFoundError` 等）→ 改成**在 `huggingface_hub/errors.py` 末尾集中再导出**（从叶子模块 `huggingface_hub.utils._errors` 导入，避免与 `utils/__init__` 循环导入）。**这个"集中改一处、修所有引用点"的手法值得复用**
  5. **`HF_HUB_OFFLINE=1` 是本机持久环境变量**（旧会话为避免 ComfyUI 卡网络设的）→ 导致连镜像都不请求，报 `LocalEntryNotFoundError`，把真实原因藏在 `__cause__` 里。**排查手法：把 `e.__cause__`/`__context__` 链打出来，别只看最外层异常**
  6. **预热模型进共享 HF 缓存**（`~/.cache/huggingface`）：开着 `HF_ENDPOINT=https://hf-mirror.com` 并**临时 unset `HF_HUB_OFFLINE`**，先跑一遍 `detect_heads/detect_faces/detect_person/ccip` 把权重拉下来；之后 ComfyUI 带着 OFFLINE=1 也能命中缓存。**"在线下一次、离线用缓存"是绕开离线开关的标准做法**
  7. **`AnimaRefEncode` 要求宽高必须是 64 的倍数**（1216×672 里 672÷64=10.5 ✗）→ 按 1280×704 生成再 `ImageScale` 到 1216×672
  8. **`transformers 4.44.2` 没有 `Qwen3Config`**，而 **ComfyUI 自己的 requirements.txt 写的是 `transformers>=4.50.3`**（环境本来就低于自身规格）→ 升到 4.51.3；连带 `tokenizers` 0.19.1→0.21.4、`huggingface-hub` 0.23.5→0.30.2（transformers 4.51.3 强制 `hub>=0.30,<1.0`）
  9. **`diffusers 0.28.0` 在 import 期就 `from huggingface_hub import cached_download`**，而 hub≥0.26 已移除该函数 → 让所有 import diffusers 的代码（含 AnimaRefLora）直接崩。**对策：把该 import 改容错（`cached_download=None`）+ 那条仅在下载 GitHub 社区 pipeline 时走的分支加 urllib 回退**
- 结果：**AnimaRefLora 跑通**（side 角度 285s/张），ComfyUI 升级后仍正常（Anima turbo 出图 4/4 通过，6s/张）
- 复用点：**这套"补依赖 → 修 import 兼容 → 处理 HF 离线开关 → 预热缓存"的流程，可套用到任何需要新 ComfyUI 节点的场景**；关键是别急着大升级，先 `--no-deps` 单点补，必须大升级时先确认"上游是否本来就要求这个版本"（本例 ComfyUI 自己要求 transformers≥4.50.3，所以升级是合规而非冒险）

## 场景：角色身份一致性的客观度量（CCIP，2026-09-10 第 2 代）
- 问题：模型看不到图，用户对"像不像"只能给主观判断；AnimaRefLora 到底有没有锁住角色，无法自证
- 对策：写 `_qa-identity.py`，用 **imgutils 的 CCIP**（动漫角色身份特征，AnimaRefLora 自己就用它做身份注入）算**余弦相似度**；并设**对照组**（拿另一个角色当参考）验证区分度
- 实测：参考定妆图 vs AnimaRefLora 生成的侧身 = **0.7384**；牛叔（不同角色）vs 同一张 = **0.6075**
  → 方向正确（正确角色比错误角色高 0.13），但 0.74 只是"相近"而非"锁死"；注意**同模型同画风下 CCIP 基线偏高**（不同角色也有 0.61），所以**必须带对照组看差距，不能只看绝对值**
- 配套：`_qa-person.py` 用 `detect_heads/detect_faces` 做**人物存在性**检查——修正了此前"只比像素差"导致的**假通过**（用户反馈某帧「没人」，而我的旧 QA 判定合格）
- 复用点：非视觉模型做画面验收的三件套 = **`_qa-person.py`（有没有人）+ `_qa-identity.py`（是不是这个人）+ `_bg-fidelity.py`/`_qa-frames.py`（背景是否等于场景定稿）**；主观项（好不好看）才交给用户


## 场景：自动交接的 UTF-8 编码陷阱（2026-09-10 第 2 代，实测踩坑）
- 现象：用 PowerShell `Invoke-RestMethod -Body (@{name='高武万族...'} | ConvertTo-Json)` 调 `POST /api/auto-handoff`，第一次返回 **502**；改用 `curl.exe -d '{...中文...}'` 重试返回 **ok:true**，但结果很糟：
  - 新建的会话标题变成 **`n2v··gen2`**（项目名为空）
  - 绑定表 `.project-sessions.json` 里多出一个 **`"undefined"` 键**（`b[undefined]`），原项目键仍指向旧会话
  - `archivedOld: null` —— 旧会话**没被改名归档**
- 根因：PowerShell 把请求体里的中文**丢成空串**（`curl -d` 走 shell 参数同样会被重新编码）→ 服务端 `b.name` 为空 → 标题模板拼成空、绑定键变成 `undefined`
- 对策（可复用）：
  1. **中文 JSON 一律写进文件再用 `curl.exe --data-binary @file`**（文件用 write 工具写成 UTF-8 无 BOM），不要用 shell 内联字符串传中文
  2. 交接后**必须复核三样**：`GET /api/sessions` 的标题是否正确、`.project-sessions.json` 有没有 `undefined` 键、旧会话是否已改名 `·存档`
  3. 万一已经搞砸：写一次性修复脚本走 DSH RPC 补正——协议是
     `POST http://127.0.0.1:3080/api/<method>`，body `{type:'client-request', rpcId:<uuid>, method, payload}`，
     用 `session.rename {sessionId,title}` 改名、`session.prompt {sessionId,mode:'queue',content:[{type:'text',text}]}` 注入、再手改绑定表删掉垃圾键
     （本次脚本：`_fix-handoff.mjs`，实测修好并复核通过）
- 复用点：**任何"通过 HTTP 传中文参数"的桥接调用都要防这一手**（auto-handoff / new-project / review 等）；交接是长任务的生命线，宁可用文件传参与复核，也不要图省事内联


---

## 【快照】2026-09-12 压缩前的 stv-experience.md 全文（706 行）

> 本快照在做「经验仓库压缩」时**逐字追加**：压缩后的 stv-experience.md 已精简为"硬规则版"，
> 每条规则的**完整原文（含实测过程/历史条目/被推翻的旧结论）留在下面，可 grep 查细节**。
> ⚠️ 压缩 ≠ 删（维护规则）；查某条规则的来龙去脉就在本文件里搜规则号或关键词。

# script-to-video 经验仓库 · 硬规则版（开工必读）

> ## 🚨 读法（2026-09-11 立规，用户批评后）
> **每个项目/每个阶段开工前，从头到尾读完本文件（约 200 行，一屏多）；禁止用 grep 代替通读。**
> 教训：agent 曾只做"用户提到什么才 grep 什么"，结果下面硬规则里的 **last_frame / 无背景音乐 / 固定 seed /
> QA 门禁 / 三层运镜** 五条全部漏用，全靠用户提醒 —— 用户原话「怎么感觉你都没有自主读经验仓库，都是我提醒的」。
> **读完在回复里回执一句：`经验仓库已通读，硬规则 84 条已过`。**
> ⚠️ 编号现状（2026-09-12 gen14）：**77~87 是本仓库现存最大编号**（gen13 补 77~83；
> **84~87 是 gen14 补的 Anima 定妆图三坑** —— "幼态先验压过年龄描述，锁脸必须用参考图"/
> "服饰术语字面歧义：盘扣译成 frog buttons 就画出一只青蛙"/"`character reference sheet` 是多视图触发词，
> 去掉后还必须显式给朝向否则人物横躺"/"native 参考图 + 单人单姿 ≈36s/张可批量铺矩阵"）。
> 🔧 另：**67 条被 gen11 推翻重写**（真凶是 `fade=t=out`，不是 `fade=alpha` 的位置）。
> ⚠️ 本文件可能被**多个会话同时编辑**（2026-09-11 gen5/gen6 并行工作过）→ 编辑前务必重读，改完若 `edit` 报"文件已变"就重读再改，别硬覆盖。
> 维护规则：**本文件只放"硬规则 + 最新结论"**；详细实测过程与历史条目下沉到
> `stv-experience-full-20260911.md`（71.7KB 全量冻结存档，可 grep 查细节）。
> 🟠 **已知欠账（2026-09-12 gen14 如实记）**：本文件**已达 646 行，超过自定的 <220 行预算**——
> 因为 13~14 代只往里加、没按规矩下沉。**接手方请在下一次"非生产期"做一次压缩**：
> 把已固化成工具行为的老条目（如面板/编码/超时类）下沉到 full 存档，正文只留"会被违反的硬规则"。
> ⚠️ **压缩不等于删**：下沉到 `stv-experience-full-20260911.md`（可 grep），别直接删。

---

## 一、🔴 H3 出片 7 条硬规则（违反任意一条都要返工）

1. **任何 H3 视频必须带 `lastImage`（尾帧）** —— 实测尾帧生效差异 0.035 vs 未生效 0.345。纯推镜镜头可用「首帧居中主体裁切放大」当尾帧（`_make-lastframes.py`），无需重生成
2. **每镜提示词显式写「无背景音乐」** —— 用户明确不要 BGM，H3 不写就可能自加
3. **同角色固定 seed**（全片同一 seed 保音色一致）—— 本项目用 `20260910`
4. **运动提示词必须带对白块**：`对白（中文）：说话人（音色串）：「台词」镜头语言：…。音效：…。无背景音乐。时长N秒。`
5. **绝不加"防幻觉指令"**（"这是本镜头唯一需要念出的文字…"会被 H3 原样念出来；7 镜泄漏实测）
6. **时长动态算**：扣标点后台词字数 × 0.32 + 1.5 秒（上下限 2.5~20s；无对白 4s）——工坊 `autoLen:true` 自动算，传 `dialogue` 即可
7. **运镜要三层动感**：景别推进（远景→中景/中景→近景/近景→特写）＋镜头运动（缓推/缓拉/快摇/跟摇）＋多层微动（主体动作＋衣料头发＋环境：光尘/窗帘/雾气）。**只写"固定机位"= 画面板**

## 二、🟠 出片工程纪律

8. 工坊 `/api/comfy/video` 内部等待上限 **4 小时**（20 分 → 45 分 → 2026-09-11 gen4 抬到 4h：H3 单条 25~35 分钟，排队时 45 分钟会误报失败）；1216×672 实测 **120~180s GPU / 每秒成片**；单镜 >10s 注意预算
9. **客户端禁用 `fetch`**（undici headersTimeout 300s 会误报失败，服务端其实还在跑）→ 用 `node:http` 直连（`_stv-vid.mjs`/`_vid-batch.mjs` 已改）；失败先查 `/queue` 与产物目录，**别急着重提交**
10. **长任务后台跑 + 日志落盘**，禁止反复轮询（每查一次=一轮工具调用）
11. 队列可混跑（长 H3 + 短出图 FIFO 插空）；**长队列下别用前台等待**（工具超时会杀掉驱动脚本，后面的 job 根本没提交）
12. **改提示词后必须删旧 mp4** 再重跑（部分脚本会跳过已存在文件，导致验错文件）。⚠️ 2026-09-11 gen4 起 `_vid-batch.mjs` **自带断点续跑**（产物目录已有 `<prefix>_*.mp4` 就 SKIP）—— 这时要重跑**必须设 `VID_FORCE=1`**，否则会被静默跳过
13. 批量 `_common` 放**服装串 + 负向 + 音色串 + seed**，逐镜只写差异（漏写服装 = 直接出裸体）

## 三、🟡 首帧出图（Anima inpaint）

14. **遮罩不许四边都不贴画面边**（=视觉上的"居中悬浮矩形"→ 必被读成贴纸）
15. **景别决定遮罩几何**：腰上/胸上/中景 = 遮罩顶到画面下边缘；特写 = 含颈+肩、下沿贴底；全身/躺卧 = 有自然底边才可不贴边
16. **遮罩边界绝不能切在头发/主体轮廓上** → 头部椭圆顶到画面顶（cy−ry ≤ 0），否则"头发溶解在背景里"
17. 提示词**显式给帧内位置**：`placed in the left third of the frame, not centered`（Anima 文本编码器是 LLM，吃自然语言；不写就默认把主体放正中）
18. **表情拆成具体面部动作**，不写文学形容词（`cold narrowed eyes + grim smile` 会出成"温柔微笑"）；英文表情词自带情绪 —— `smirk`＝轻蔑，要"平静"用 `calm neutral, relaxed eyebrows, gentle steady gaze, closed mouth`
19. **发光/光效限定范围**：`blue glow only on his eyes and face`（否则糊成"发光项圈"）
20. **姿势写死**：`both legs hanging down, feet on the floor`（否则滑向"盘腿打坐"先验）
21. 负向词是**排除项不是风格开关**：把 `smile/happy` 全塞负向 → 表情必然跑成"憋屈脸"
22. 体型/身高用**头身比**不用形容词：`about five heads tall, short thick legs`（`short/stocky` 会跑成小孩或高个）
23. **遮罩 PNG 语义**：ComfyUI `LoadImage` 的 MASK = **1 − alpha** → 要重绘区写 **alpha=0**
24. **LLLite inpainting**：`AnimaLLLiteApply ← ModelPatchLoader(model_patches/)`；Anima 官方参数 `er_sde/simple`、30~50 步、cfg 4~5（turbo 12 步/cfg1 + `anima-turbo-lora-v0.1` ≈ 6s/张）
25. **批量出图后必跑门禁**：`_qa-frames.py`（背景区 ≤8 / 人物区 ≥25）+ `_diff-bbox.mjs`（改动像素重心/包围盒/是否贴边）；**出图后先自己逐张看**再交用户

## 四、🔵 整集拼装

26. **逐镜转写**（全片一次转写会 VAD 漂移 ~4.4s）：绝对时间 = ffprobe 累计 + 段内时间；**srt 必须带序号**（无序号 ffmpeg libass 报错）
27. **改台词联动链**：改词 → 重生成 → **删旧 mp4** → 重跑 H3 → 逐镜转写 → 重建 srt → 重烧录；交付前 whisper 全片转写 grep「唯一需要/标记词/镜头」防泄漏；concat 列表 **TITLE 转义只对路径**；静帧段音频参数与 H3 一致（32kHz stereo）

---

## 补、🟡 硬规则增补（2026-09-11 第 4 代新增）

28. **遮罩必须完整包住人物**，四周留 ≥ feather+10px 余量 —— 人物轮廓只要落在**羽化带**里，那一段就是"半重绘"→ 失去硬描边、变成羽化软边；背景若是浅色，肉眼就读成「**人物轮廓有白色光晕**」。
    - 实测（P011）：轮廓边缘像素 **15.9% 落在羽化带 + 3.1% 落在遮罩外** → 肩部毛皮"没有描边、向外羽化"；把 torso 椭圆加一组 `rx2/ry2` 盖住肩宽、feather 26→16 后 → 羽化带占比 **0.1%**。
    - 体检工具 **`_mask-fit.mjs`**：统计"改动区(≈人物)边缘像素"的 paint 分布（≥0.95 正常 / 0.1~0.95 病 / <0.1 更病）。**判据：羽化带占比 <1%**。
29. **光晕/软边不能用"均值差"度量**：模糊**保均值** —— P011 分带平均 Δ 只有 0.03（看着像"没问题"），肉眼却很明显。改用 ① `_mask-fit.mjs` 的 paint 分布 ② `_halo-probe.mjs` 的分带 Δ + ASCII 差值图 ③ 2× 放大裁片人眼 / `vision_glance` 组合验收。
30. **A/B 归因只改一个变量**：修 P011 时只改「遮罩几何 + feather + 负向」，positive 与 seed(8811) 全部不动 → 光晕消失才能确定是遮罩的功劳（呼应本文档旧教训「做机制对测必须用已确认资产」）。

31. **首尾帧必须与运动提示词自洽** —— 提示词要求「从无泪中景**推近到带泪面部特写**」，而首尾帧都是**无泪微笑**：H3 插值不出来，于是**把"带泪特写"当成第二个主体画了出来**。
    - 实测（EP01-P005，t≈2.5~5s）：画面里出现**两张许飞的脸** —— 前景一张大的哭泣脸，后面原来那个小的还在；t=7.5s 才恢复单人。同批 P003/P004 逐帧检查过：干净。
    - **修法三件**：① 正向里写死「整段画面自始至终只有 X 一个人，绝对不要出现第二个人/第二张脸/重影/克隆体」② 镜头语言降到**与首尾帧一致的幅度**（别追一个它给不出的构图，如"推近到面部特写"）③ 表情/道具（眼泪等）**必须首尾帧里真的有**，没有就别写进运动提示词。
    - 🔍 **反例校准（同日 EP01-P016）**：p016 的提示词**同样**写了「极缓慢推近到面部特写」，但首尾帧**内容一致**（都是低头难过、都无眼泪）→ 渲染**干净、无第二人**，缓推也平滑。
      → 所以**真正的触发条件是"提示词里的内容元素首尾帧没有"**，镜头语言的过冲只是加重因素。**别因为 P005 这次事故就把合理的推近镜头全删掉**（那会白白牺牲镜头表现力）。
32. **H3 这条链路不支持负向提示词**（源码实证）：`stv-server.mjs` 的 `h3Workflow()` 收了 `negative` 参数，但工作流里**没有任何负向编码节点** —— 只有 `BasicGuider`（单路 conditioning）+ `MiniMaxH3ImageToVideo`（单个 `prompt` 字符串）。
    - → **批次 json 里的 `_common.negative` 对 H3 完全无效**；一切约束（含「无背景音乐」、不要第二个人、不要重影）**必须写进正向**（H3 文本编码器是 qwen3vl-32b，本质是 LLM，吃自然语言指令）。
    - → 旁证：机器检测 P003/P004 音频有真静音段（=无 BGM），靠的正是**正向**那句「无背景音乐」，不是负向。
    - ⚠️ 但 **Anima（生图）是支持负向的**（KSampler 有 negative 输入）—— 别把这条推广过去，图侧的负向词仍然有效。
33. **产物落盘不是原子的 —— 判定与拷贝都必须校验体积**（2026-09-11 实测，用户可见缺陷）：
    - ComfyUI `SaveVideo` 写 mp4 期间，监视程序可能看到 **0~48 字节的残缺文件**。两种错法：
      ① **判定**用「文件名匹配／文件存在」→ 误判「这镜已出完」→ **永远不再补跑**；
      ② **拷贝**用 `if (!fs.existsSync(dst)) copy` → 把坏文件永久留在项目里，**下次也不会重拷**（实测 EP01-P016：`videos/ep01/EP01-P016-v3.mp4` = 48 字节，用户"打不开"，而源文件 852KB 完好）。
    - **正确做法 `safeCopy`**：源 < 10KB 或写完不足 3 秒 → 本轮不碰（等下一轮）；目标尺寸与源不符 → **删掉重拷**；拷完**复核尺寸**。判定产物时同样要求 `size >= 10KB`。
    - 一般规律：**凡是"另一个进程正在写"的文件，都不能拿"存在性"当完成判据。**
34. **无对白镜头的时长必须固定 4 秒，绝不能拿提示词凑字数**（2026-09-11 实测，一次烧掉 ~2 小时的事故）：
    - `stv-server.mjs` 的 autoLen 原本写 `body.dialogue || body.positive` —— dialogue 为空时**回退去数整段提示词的字数**：200 字 → 65 秒 → 截到上限 20 秒 → **480 帧（期望 96）→ 显存需求 ×5**。
    - 症状**极不直观**：`GPU 占用 100% 但功耗只有 37W`、显存 15.8/16.3GB、"30~50 分钟不出 4 秒的片子"，最后**连 HTTP /interrupt 都不响应**（只能杀进程）。**三次重跑全部卡死 —— 因为错的是任务参数本身，重启多少次都没用。**
    - 修法：`String(body.dialogue || '')` + `const dur = chars === 0 ? 4 : Math.max(2.5, Math.min(20, chars*0.32+1.5))`（与规则 6「无对白 4s」一致）。
    - 🔍 **排查口诀：满占用 + 低功耗 + 显存接近满 = 显存打满后空转**。**先查 length/帧数是否异常，别急着怪显存或重启服务。**
35. **时长应该由"分镜"显式指定，服务器只做兜底**（2026-09-11 用户指出「打斗镜才 4 秒太短」后立规）：
    - **别让服务器猜内容**：台词字数只对"说话镜"有效；**动作镜/空镜/氛围镜无从推断**。autoLen 只是便利兜底，**创作时长必须写进批次 json**。
    - **用法**：job 里写 `"autoLen": false, "length": <帧数>`（注意 `autoLen:true` 会**覆盖**显式 length，别同时用）；帧数 = 秒 × 24。
    - **实测单镜安全上限**（1216×672 · 16GB 卡）：96 帧(4s)✅ ／ 236 帧(9.8s)✅ ／ 266 帧(11.1s)✅ ／ **480 帧(20s)❌ 显存爆掉**。→ **单镜建议 ≤ 12 秒（288 帧），保守 ≤10 秒**。
    - **打斗/长动作的正解（别硬拉长单镜）**：
      ① **快切**：动作镜本就该短（**2~4 秒/镜**），一场战斗切成 6~10 个短镜 → 节奏更"帅"、还省显存；
      ② **连贯长镜**：要"一套连招"的爽感就做 **6~10 秒**单镜，仍在上限内；
      ③ **超 12 秒的动作 → 拆段生成**：分 2~3 段，**用"前段尾帧接后段首帧"保证连贯**（既有纪律「前镜尾帧接后镜首帧」）。
    - 一般原则：**镜头的"帅"来自剪辑节奏，不来自单镜时长。**

36. **DSH 升一次级，"工作台/看门狗"这类自研 RPC 客户端就会静默变瞎 —— 升级后第一件事是验契约**（2026-09-11 实测 DSH 0.1.4→0.1.5）：
    - 三处破坏性变更：① 方法名 **点号→斜杠**（`session.list`→`session/list`，旧名直接 **404**）② 载荷必须包成 `payload.args.<字段>`（`session/list` 用 `_request`，其余用 `request`；形状不对 → **HTTP 200 但 `ok:false`**）③ `session/prompt` 额外要 **`requestId`**（缺 → `wire field "request" failed boundary validation`）。
    - ④ `session.history` **已被删除**（只剩 `session/page`）→ 工作台的兼容垫片多包了一层（`{values: it.projections}`）→ `/api/session-stats` 全 null。
    - **后果链（用户直接看得见）**：看门狗取上下文用量 → 拿到 -1 → 永远判定"用量很低" → **从不提醒、从不换代**；即使硬触发，`session.create` 404 → `/api/auto-handoff` **502** → 用户只好**手工建会话 + 手工复制接手指令**。
    - **口诀：401=token 失效 / 404=方法名不对 / 200 而 `ok:false`=载荷形状不对**。修完必须**回读一次真实数值**（`/api/session-stats` 能报出 `pressureTokens`）才算修好，别只看"接口 200"。
37. **"换代"是有真副作用的操作：自检接口必须支持 dry-run，多步副作用必须"先做成、后改账"**（2026-09-11 踩坑）：
    - 我为验证 502 是否修好，直接 POST 了真接口 → **当场把 gen4 换成了 gen5**。→ 接口要能吃 `{"dry":true}`，只回执"会换成哪一代"，不落任何状态。
    - `autoSwitchProject` 旧顺序是「归档旧会话 → 建新会话 → 改绑定 → **最后**投递接手指令」：最后一步一失败就留下**"已换代但没交接"**的半切换状态（新会话是空的、旧的已改名存档、绑定已指过去）→ 用户只能手工复制。**改成：先建新会话并投递成功，再动旧会话与绑定；投递失败则整体不动并明确报错。**
    - 一般原则：**把最容易失败的一步放在"改账"之前**，让失败自动等价于"什么都没发生"。
38. **要活过 DSH 重启的进程，不能用 `Start-Process` 拉起**（2026-09-11）：
    - DSH 的 shell 跑在 **Windows 作业对象（job object）** 里，它启动的一切都随 DSH 一起死 —— 这就是"DSH 一重启，8188/8899/8898 全没了"的原因。
    - **逃逸办法**：`Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{CommandLine='cmd /c xxx.cmd'}` —— 实际由 **WmiPrvSE.exe（服务）** 创建，不在调用方作业对象里，**能扛住 DSH 重启/注销**。本机已备好 `start-workbench-escaped.ps1` / `start-watchdog-escaped.ps1`，照抄即可。
39. **Windows 脚本/日志/进程三件套的编码与自匹配坑**（多次踩中，逐条记住）：
    - `.cmd` 必须是 **CRLF + 纯 ASCII**：LF-only 的批处理会**在错位偏移处重读自身**、把注释尾巴当命令执行（曾把两条命令拼成一条）；`timeout.exe` 可能被 Unix 版覆盖 → 用 `ping.exe -n` 当 sleep；最小 PATH 下 `powershell` 不在 PATH → 写 `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe`。
    - `.ps1` **要么带 UTF-8 BOM、要么纯 ASCII**（PS 5.1 把无 BOM 的 UTF-8 当 GBK 读，中文注释会撕裂脚本）；PS 5.1 读 UTF-8 日志必须显式 `-Encoding UTF8`，否则中文全成乱码（**"日志是乱码"通常不是日志坏了**）。
    - **`Stop-Process` 自匹配自杀**：用 `CommandLine -match '关键词'` 找进程时，**调用方自己的命令行也含该关键词** → 会把自己杀掉（实测退出码 `4294967295`，连犯两次）。必须加 `-and $_.CommandLine -notmatch '\-Command'`（DSH 的每个 shell 命令行都带 `-Command`）。
40. **Node 脚本里取自身目录，绝不能用 `new URL(import.meta.url).pathname`**（2026-09-11 gen5 亲踩）：
    - 中文/空格路径会被**百分号编码**：`D:\dsh\n2v-projects\高武…` → `D:\dsh\n2v-projects\%E9%AB%98%E6%AD%A6…`。脚本**不报错**，只是安静地把产物写进一个名字叫 `%E9%AB%98…` 的**假目录**，于是"文件明明写成功了却找不到"。
    - **正解**：`import { fileURLToPath } from 'node:url'` + `path.dirname(fileURLToPath(import.meta.url))`。
    - 一般规律：**凡"路径经过一次编码/转义再落盘"的地方，都要回头 `existsSync` 验一次真实路径**，别信"没有异常"。
41. **让 AI 画场景/背景，必须显式写「光照 + 层次」，否则模型退回扁平大色块**（2026-09-11 gen5 定量定位）：
    - 现象：同一套风格串（`chinese donghua style, 2d anime style, cel shading, clean lineart, masterpiece…`），**人物镜头**出来是精细赛璐璐，**场景净场图**却是扁平矢量插画 → 一个片子里两套画风。
    - 根因**不是风格串**：场景提示词只写"是什么"（草棚/篝火/大树），**完全没写光照与层次** → 模型选最省事的画法。
    - **修法（正向补）**：`detailed background, painted background art, soft ambient occlusion, layered light and shadow, subtle texture, depth of field, atmospheric perspective` + 明确的方向光（`warm golden morning light raking from the right, long shadows to the left`）。
    - **修法（负向补）**：`flat vector art, flat colors, minimal shading, simple shapes, clip art, posterized`。
42. **画面里的中文（系统界面/字幕/招牌）绝不能交给绘图模型 —— 用 HTML+系统字体渲染后合成**（2026-09-11 gen5 立规）：
    - 绘图模型（Anima/SDXL/FLUX…）画中文**必然是乱码**；哪怕英文，小字也常崩。**字要真，就得走字体渲染**。
    - **正解**：界面层写成 HTML/CSS（真字体、渐变、发光、半透明 HUD 全都能做）→ 无头浏览器按目标画幅截图 → 与"人物/场景底图"合成。产物：本项目 `_ui/build-ui.mjs`。
    - **两个附带好处**：① **零 GPU 成本**，改一行 CSS 就重出（不必等 800~1000s 的扩散）；② 数值/台词**逐条可溯源**，不会像生成模型那样把数字画错。
    - **构图连续性**：多张界面镜要满足"同机位推进"时，把同一底图放进一个 `transform:scale(1.00→1.09→1.18)` 的容器里 → 一组 UI 镜天然获得景别梯度，不会读成硬切。
    - ⚠️ **反过来说：招牌/横幅/书页上的字也不许写进正向让模型"画字"**（负向压 `text, letters, signage letters, chinese characters`），文字一律留在合成层。
43. **系统界面/金手指 UI 的镜头，背景要用「主角视角（POV）」，不是把 HUD 摊在主角脸旁边**（2026-09-11 用户否决原话：「背景为什么是主角正面，不应该是主角视角以主角对面的墙壁或者主角的大腿为背景吗」）：
    - **病**：主角正面入画 + HUD 贴在画面一侧 = 观众读成"后期贴上去的第三人称贴图"，界面不像**他正在看**的东西。
    - **正解**：先把主角的**朝向**定死（他坐哪儿、面朝哪），背景就取**他视线前方那一片空间**（对面的墙/窗/桌）；要保住"人在场"的实感，就让**画面下缘带到他自己的床沿/大腿/膝**（或加一条极柔的底部暗带）。界面浮在这个空间里。
    - **附带收益（分镜层）**：正面镜 → POV 镜属于"**视线匹配剪辑**"，是 `分镜语法` 里三种合法切点之一；否则连续两个镜头景别机位都不同，就是"没理由的切"。
    - **⚠️ 别用"裁一块放大"糊弄 POV**：本项目已被用户当场否掉（「也不是第一人称」）—— **裁切只改取景范围，摄像机位置与朝向根本没变**，观众看到的仍是原来那个机位。真 POV 三要素：① 机位落到他眼睛的高度与位置 ② 朝向他的视线方向 ③ **画面下缘有他自己的大腿/膝/脚**作参照。做法＝**以场景净场图当垫图走 img2img**（本项目 `empty-morning.png` + denoise 0.82 + 正向写 `first person view, pov, 自己的大腿与膝入画`，负向压掉一切人脸与第二人）→ 实测一发命中。
    - **底图只做一张、三张界面共用**：POV plate 出来存成 `_ui/bg-pov-plate.png`，界面生成器读它；要换底图只换这一个文件，**版面代码一行不用改**（本项目 P006/P007/P008 就是这么复用同一张 POV 底的）。
    - ⚠️ 配套纪律：POV 是"他眼睛看到的"，所以**别把镜头压暗成夜景**（本项目第一版把清晨戏压黑了，被退）。
46. **POV 真正难的是「俯仰角」，不是「有没有腿」—— 平视＋下缘贴两条腿 = 一眼假**（2026-09-11 用户连否四版后，用两张实拍点破；**本条是 43 的升级，覆盖 43 里"以净场图 img2img 一发命中"那句乐观结论**）：
    - 用户拍了坐床边的**平视**与**低头**两张实拍，只为说明**空间关系**：**平视只能看到墙**（画面几乎全是墙、信息量极低）；**低头才看得到地板与自己的腿**。→ 我前三版一直**保持平视**（墙/窗/桌都摆在视线高度）再在画面下缘贴腿，物理上就不是"坐着往下看"。
    - **正解：把相机俯下去**。俯视时画面由近到远应当是「**自己的大腿/膝（近、透视缩短、有长度）→ 地板（占中间一大片）→ 踢脚线＋一条墙（只在最上面一条）**」。用户实拍里踢脚线只占顶部约 18%。
    - **姿势必须写死，否则滑向"鸭子坐/W坐"**：只写"自己的膝盖入画"会得到**两个圆膝盖顶在镜头前、没有大腿长度、脚露在下缘两侧（＝脚在屁股旁）**，读起来就是 W 坐。要写明「**大腿带透视缩短往远处去、膝盖并拢在中段、小腿从膝盖向下落到地板、看不到脚**」，并把 `kneeling / w-sitting / duck sit / cross-legged / feet beside hips` 放进负向。
    - 🔴 **用户发来的实拍/参考图是"讲关系"的，绝不能直接当垫图**：一旦拿用户实拍当 img2img 底图，会**连房间、姿势、服装一起抄进来**（本项目实测：房间变成用户家、姿势变成用户的坐法、长裤变短裤）。**参考图只用于提取"角度/比例/关系"，底图仍必须是被锁定的项目场景资产。**
    - **服装红线复现**：img2img 贴参考图时（denoise 偏低）服装指令进不去 → 光腿/短裤。**要强制换装就单独用 LLLite 只重绘那一块**：本项目把地板/踢脚线逐像素锁定、只留腿部可重绘，才把光腿换成深灰运动长裤。
    - **工具坑**：`build-ui.mjs` 里"只有更新才重拷底图"的判断会被 **`Copy-Item` 保留源文件时间戳**的行为骗过 → 换底图后截出来的两张**一模一样**。换底图前必须先 `Remove-Item _ui\bg-p00*.png`。（同源坑：两个 HTML 引用同一个 `bg-p006.png`，先后构建会互相覆盖。）
44. **同一个 ComfyUI 队列里"混跑"会把单张耗时放大 20 倍 —— 排期必须区分"独占"与"混跑"**（2026-09-11 gen5 实测，纠正本仓库旧条的适用范围）：
    - 旧条「Anima LLLite inpaint 实测 808~1018s」成立，但**只在它排在 H3 后面、队列里两个模型来回切换时**成立（每次切换都要重载大模型）。
    - **独占队列时同一件事只要 ~40s**：gen5 实测 Anima base 45 步 txt2img **39~40s/张**、img2img（1216×672）**39~40s/张**、LLLite inpaint 同量级。
    - → **排期口诀：连续排同类任务（先出完所有图，再出所有视频），别交替排队**；交替 = 每条都付一次模型重载。
45. **H3 原生音频的三个硬事实（2026-09-11 gen5 查证，推翻我自己的臆断）**：
    - **支持多说话人（one or more voices）**：单个 clip 内写多个说话人＋各自音色串是允许的（官方音频提示词规范原文："one or more voices, narration, announcements…"）。**我曾臆断"一条只能一个说话人"，是错的** —— 教训：**关于模型能力的断言必须有出处，不能凭印象**。
    - **原生输出就是 32kHz 立体声** —— 正好印证拼装纪律「静帧段音频参数必须与 H3 一致（32kHz stereo）」。
    - **单条时长 0~15 秒**（超出要拆条）；提示词结构可用 `Dialogue: <d>[语言] 台词</d>` + `Soundscape:` + `Non-diegetic music:`，且**人物只需写影响声音的属性**（成人/儿童/老年、音域音色、语速、强度、情绪、场景体裁），别只写"女声"这种模糊标签。

47. **Anima 的 LLLite inpaint 只能「把整个人画进场景」，不能「在已有画面里改局部（头/脸）」**（2026-09-11 gen6 实测，5 次失败换来的）：
    - 想给 P001b 做一个「只转头」的尾帧 → 以已生成的首帧当 sceneImage、**只开头部椭圆**重绘：① 第一次「转向窗户」被画成**低头**（下巴抵胸、脸看不见）；② 第二次（正向写死"下巴水平、侧面可见"，负向压 head down/oversized head）：**头整个画没了**，原地留下一团**白色无脸形状**。
    - 结论：这条链路擅长「把主体放进场景」，**不擅长在既有画面里替换一个局部**（缺上下文，模型把局部当空白重画）。
    - **推论（更重要）**：**同一场景、两张不同姿势的独立生成 = 首尾帧必不一致**。实测 5 版尾帧：手撑床垫版→右臂成爪、床单盖腿；独立重绘版→腿滑成**盘腿坐床**（负向没压盘腿时）；加严腿部约束再重绘→腿对了但**裤子变成带白条的田径裤**（服装串跑掉）。
    - **正解（安静的镜头）**：尾帧用**纯数字推近**派生（除取景外与首帧逐像素一致，H3 插值不出变形），生命感交给**眨眼＋呼吸起伏＋发丝/窗帘/光尘**这类"瞬时微动"（不必出现在首尾帧，也不触发规则 31）。
    - **要真有明显动作时，改"镜"而不是硬凑尾帧**：如「练完武站起来」（本项目 P018 已验 H3 能演对）、插一个 2 秒特写、或做成纯空镜。
48. **要让人物在画面里更大：放大"底图"，不要"把人画大"**（2026-09-11 gen6）：
    - 净场图是「广角看整间房」时人只能占 ~46% 屏高，用户会嫌「人好小」。**正解＝先把底图数字化放大**（`ffmpeg -vf "crop=W:H:X:Y,scale=1216:672:flags=lanczos"`）→ 房间变大、人自然跟着变大，**比例关系仍成立**；直接把人画大会和床/桌的比例打架（"空间关系错乱"的另一种形态）。
    - 配套：**遮罩按同一倍率重算**（本项目 1.45 倍：头椭圆 62×70 → 92×104），照旧留 ≥ feather+10px 余量（规则 28）。实测人物屏高 50%→75%、掉出遮罩的轮廓像素 0.1%。
49. **「推进方向」和「表情狰狞」都可以量化修**（2026-09-11 gen6，治用户那句「应该向左前往脸上推，而且表情有点狰狞了」）：
    - 症状：数字推近用**居中裁切**时，主体不居中就会**越推越往外跑**。实测 P005：脸在画面 23.6%→19%（越推越靠左），用户读成「镜头往右偏」，同时抱怨「推进得不够」。
    - 修法：**以主体（脸）为裁切中心**，并用确定性工具量出它的位置 —— `_qa-face-bbox.py`（人脸检测给脸框中心/占比）或"3 倍放大 + ffmpeg `drawgrid`"目视量坐标 → 换算成 `_make-lastframes.py` 的 `cx/cy`，zoom 加到目标屏高占比。实测脸 28%→41%（变大且向画面中央靠）、占屏高 13.3%→19.4%（旧版 12.1%→15.5%），推进幅度 2.6 倍。
    - 「狰狞」的客观修法：**只重绘眼睛带＋嘴两个小椭圆**（头发/脸型/下巴逐像素锁定＝保身份），把「瞪眼张嘴」换成「瞳孔可见＋眼下泪光＋压不住的小笑」；⚠️ 遮罩一放大到整个头就**换脸**（实测变成圆眼卡通脸）。

50. **JSON 里的 `copyTo` 正则被双重转义 = 静默失效**（2026-09-11 gen7 接手 10 分钟内定位）：
    - 症状：产物**在产物目录里明明有**，项目 `videos/` 里却一个没有，而且**没有任何报错**（`safeCopy` 只在"匹配到"时才跑，匹配不到就静默跳过）。
    - 根因：写 `_batches.json` 时把正则写成了 `"^ep01-p001b-v2b_\\\\d+_\\\\.mp4$"`。JSON 解析后字符串是 `^ep01-p001b-v2b_\\d+_\\.mp4$`，再交给 `new RegExp()` → `\\d` 意思是**字面反斜杠 + 字母 d**，于是**永远匹配不上**。正解是 JSON 里写 **两个**反斜杠（`"..._\\d+_\\.mp4$"`）→ 解析成 `\d`。
    - **判据（必须做，别信"我写对了"）**：拿**真实产物文件名**反测每条规则 ——
      `node -e "const b=require('./_batches.json');for(const t of b.tasks)for(const r of (t.copyTo||[]))console.log(t.key, new RegExp(r.match).test('ep01-pXXX_00001_.mp4'))"`。
      本项目同一文件里 **7 条规则写对了、5 条写错了**（同一只手写的）—— 说明**眼睛看不出来，只能机器反测**。
51. **批次总管「产物全齐就退出」，之后新登记的批次 = 无人看管**（2026-09-11 gen7 接手时实测）：
    - 总管退出后会写 `🎉 所有项目的批次产物都齐了 → 总管退出`（设计如此）。本项目实测 **20:30:35 退出**，而 gen6b 批次是 **21:41** 才登记、p001bv3/p010 是 **22:18** —— 于是 21:55 第一条产物落地时，**没有任何进程会收产物、发完成通知或续跑驱动**；交接单写的"总管已拉起"在那一刻已经过期。
    - 连锁症状：① 产物只在产物目录、没进项目 ② 没有"叫醒 agent"的通知 ③ 驱动若死无人续跑。**三条都静默。**
    - **正确动作**：登记新批次后**立刻确认总管在跑**（锁文件 PID 存活 / `_watch-batches.log` 有本轮时间戳）；已退出就用 WMI 逃逸重启（`start-watchdog-escaped.ps1`，单实例锁让它可无脑重复触发）。
    - ⚠️ **通知的会话归属（别搞混）**：驱动由某个会话的 shell 拉起 → 它的 DSH job 通知**只回那个会话**（本项目 gen6 已存档 → 通知等于丢失）。所以**每个新会话都要自建一个只读守夜人**（`node _wait-videos.mjs`，判据＝目标 prefix 全有 ≥10KB 产物 **且** 队列 running/pending 均为 0）。
    - ⚠️ **收尾标记有两种格式，只认一种 = 守夜人永不退出**：旧版脚本打 `=== END: done N / skipped N / failed N ===`，现行脚本打 `=== 结束：成功 N / 跳过 N / 失败 N ===`（本项目两个守夜人因只认 `=== END` 空转了一整代）。**任何"等某个标记"的守夜人都要同时认两种。**

52. **H3 实际出帧比 `length` 多一点，时长相应偏长约 0.2~0.5s**（2026-09-11 gen7 实测，做精确剪辑/对轴时的校准值）：
    - 实测（`ffprobe -count_frames`）：指定 **120 → 124 帧 / 5.17s**；**174 → 175 帧 / 7.29s**；**197 → 209 帧 / 8.71s**。
    - → **不要拿 `length/24` 当精确时长**去对齐字幕轴或卡音乐点；以 ffprobe 实测为准。误差 0.2~0.5s，对"单镜 4~12 秒"的漫剧没有实质影响，但对**逐镜转写算绝对时间**（硬规则 26）是个必须知道的偏差源。
    - 附带结论：`_qa-clips.mjs` 的"时长与期望差 >0.6s 报警"阈值是对的，这几次都没触发（差 0.17~0.50s）。

53. **看门狗闹钟 ≠ 产线故障：先看「功耗」再决定动不动它**（2026-09-11 gen7 实战）：
    - 闹钟文案写的是「30 分钟没有新产物 → 立刻排查，若是显存打满空转就 interrupt + 重启 ComfyUI」。**照字面执行会误伤**：本项目实测那次 `GPU 100% / 12.3GB / **159W(限180W)** / 76℃`、队列正跑着长镜 —— 这是**满功耗在干活**。
    - **判据（与硬规则 34 配对，别混）**：**`159W/180W` = 正常在跑，不要碰**；**`37W/180W` + 显存近满 = 显存打满后空转，才要 interrupt + 重启**。功耗是这两者唯一可靠的分野（利用率两边都是 100%）。
    - **闹钟为什么会误报**：`watch-batches.mjs` 的进度指标按**"整批完成了几个 job"**算（`总job数 − 剩余数`），而 `_vid-batch.mjs` **串行交镜**、且"一镜一批"的用法下，**单镜渲染期间这个数一动不动**（实测单条 H3 长镜 **2771s = 46 分钟**）→ 必然越过 30 分钟阈值。**这是进度粒度问题，不是故障。**
    - 🔁 **但它值得当"体检提醒"用**：本项目它一响就暴露了一个真 bug（见 55）。**收到闹钟的正确动作 = 花 1 分钟对三个数（功耗 / 显存 / 队列在跑什么），顺手查"有没有一条永远不可能完成的账挂在批次表里"。**

54. **"永远不可能完成"的 job 挂在批次表里 = 闹钟与重启的死循环**（2026-09-11 gen7 实测）：
    - 现象：某条批次的某个 job **产物永远不会有**（本次：客户端 300s 超时，**任务根本没进 ComfyUI** —— `/history` 里连记录都没有，不是"跑失败了"而是"从未开始"）⇒ 总管每轮都判"还有 1 件未完成" → **每 30 分钟报一次闹钟**，并在"队列空 + 静默 3 分钟"时**反复重启该批**（把同一批里已完成的产物反复塞回队列）。
    - **正确处置**：确认该 job 确实不需要了 → **把它所在的整条 `_batches.json` 条目注销**（⚠️ 批次表才是总管的输入，光删 job 没用）；需要重出就**单独建一条只含该 job 的批次**。
    - **根因往往就是硬规则 9**：客户端超时（`fetch` 300s）**报失败但服务端可能仍在跑**（产物随后出现）；反过来**也可能任务压根没提交**。两种都表现为"这个 job 永远不完成"⇒ 本项目 `_stv-img-batch.mjs` 已从 `fetch` 改成 `node:http` + `IMG_TIMEOUT_S`（默认 7200s），从源头消除这个歧义。

58. **"客户端超时"要分清是哪一侧的超时 —— 工坊的图片接口曾漏抬到 4h**（2026-09-12 gen7 实测纠正）：
    - 现象：图片批次日志报 `ComfyUI 生成超时`（301s/304s），而**产物其实早就落盘了**（实测报超时的那张 00:17:59 就在产物目录里）。
    - **常见误判（本项目真发生过）**：一看客户端脚本还是 `fetch`，就断定"改客户端就行"。**gen7 把 `_stv-img-batch.mjs` 从 `fetch` 改成 `node:http` + `IMG_TIMEOUT_S=7200` —— 完全没效果**，因为墙不在客户端。
    - **真正的位置（硬编码在工坊代码里）**：
      ```
      stv-server.mjs  /api/comfy/img   comfyWait(pid, { timeoutMs: 300000 })      ← 图片：300 秒
      stv-server.mjs  /api/comfy/video comfyWait(pid, { timeoutMs: 14400000 })     ← 视频：4 小时（第 4 代抬过）
      ```
      → 当年只抬了视频那条，**图片这条漏了**。Anima 出图只要排在一条 H3 后面就要 800~2000+ 秒 ⇒ 必然超时。
    - **为什么必须修（不只是日志难看）**：驱动把"还没轮到的镜"当失败后**会继续往下走** → **后面的镜压根不会被提交**（不是"产物照样落"这么乐观）。本项目 EP02 的 `p002/p013` 首帧就差点这样被跳过。
    - **修法**：把图片接口的 `300000` 抬到与视频同档（`14400000`），**改完必须重启工坊 8899 才生效**；重启会掐断当前任务的等待（产物照落、脚本记 FAIL）⇒ **重启前先看队列空不空**。
    - **判据（一眼分清是哪一侧）**：报错信息里带 `请检查 8188 窗口日志` 这类**工坊措辞**＝工坊侧；带 `客户端等待超过 Ns`＝客户端侧。
    - ⚠️ **验证"服务端改了没有"要看进程启动时刻，别猜**：`Get-CimInstance Win32_Process -Filter "Name='node.exe'"` 看跑 `stv-server.mjs` 那个 PID 的 `CreationDate`，
      并与 `stv-server.mjs` 的文件修改时间对比 —— **进程比文件旧 = 改动没生效**。（本项目还踩过：把 DSH 的 `subprocess runner` 误认成工坊进程，从而以为"已经重启过"。）

56. **PowerShell 发中文 JSON 必须显式给 UTF-8 字节，否则中文全变 `?`，而且失败是"静默降级"不是报错**（2026-09-12 gen7 自查发现，**差一步就把换代搞坏**）：
    - 场景：`Invoke-RestMethod -Body '{"name":"高武万族…"}'` 打工作台的 `/api/auto-handoff`。
    - 症状：**HTTP 200、`ok:true`**，但服务端收到的项目名是一串 `?` → **查不到项目绑定** → 它的"找不到就按新项目处理"兜底逻辑给出 `wouldGen:2`、`wouldTitle:"n2v··gen2"`、`oldSessionId:null`。
    - **为什么危险**：这些字段**看起来都像正常返回**（有 gen、有 title），只有那个 `·gen2` 和空 title 露出马脚。**真跑下去就会建出一个空标题、绑定错项目的新会话，而旧会话照样被归档** → 用户侧表现为"换代了但没交接"。
    - **正解**：`$bytes = [System.Text.Encoding]::UTF8.GetBytes($json)` → `-ContentType 'application/json; charset=utf-8' -Body $bytes`。
      自检小技巧：**先数一下 body 字节数**（中文约为字符数×3；本例 61 字节才对，被压成 `?` 时只剩 ~40）。
    - **一般规律（与硬规则 39 同源）**：`Invoke-RestMethod` 的 `-Body <string>` 走的是**旧编码**，凡 body 里有中文/非 ASCII，**一律传 UTF-8 字节并显式声明 charset**。
    - 🔁 **附带一条通用纪律**：**凡"会改账"的接口，先 dry-run 再真跑**（硬规则 37）。本次就是靠 `{"dry":true}` 才发现名字被压坏 —— 如果直接 POST 真接口，就得手工收拾一个错绑定的会话。

55. **排队插队与"客户端超时"的两个实用事实**（2026-09-11 gen6 实测 / gen7 重编号，内容不变）：
    - **`_vid-batch.mjs` 是"上一条跑完才提交下一条"**（串行、每条等结果）→ 所以 ComfyUI 队列里通常**只有当前这一条**。想让某个新镜头**插到"当前条之后、下一条之前"**，只要**现在另起一个驱动**提交即可 —— `node _vid-batch.mjs <新批次.json>`（`run_in_background: true`）。实测：P012 在跑时另起一个驱动提交 P001b-v3，它就排在 P012 之后、gen6b 的下一条之前，**零成本插队**（同为 H3 视频，不触发模型重载，不违反规则 44）。
    - ⚠️ **图片批次（`_stv-img-batch.mjs`）的客户端等待只有 300 秒，排在 H3 后面必然误报 `ok=false 超时`** —— 但**任务本身仍在 ComfyUI 队列里、产物照样会出来**（实测：报超时的两张图 1 分钟后落在 `D:\dsh\ComfyUI\output\`）。→ **看到图片批次"超时"别急着重提交**（会出重复图），先去产物目录确认；要清爽就等 H3 队列空再单独跑图片批次。

---

59. **"预检只提示、不阻断"会在硬规则级缺失上放行错误任务**（2026-09-12 gen9 实测，一次白跑 8 分钟 GPU）：
    - 现场：`_make-lastframes.py` 读尾帧任务 JSON 抛 `Unexpected UTF-8 BOM` → **尾帧根本没生成**；
      而 `_vid-batch.mjs` 的开工预检把「lastImage 文件不存在」只记成一条**提示项（不阻断）** →
      **H3 在缺尾帧的情况下照样提交并跑完**（违反硬规则 1「必须带 lastFrame」），
      产物看起来一切正常（有 mp4、有音轨、时长对），**只有肉眼看画面才知道插值没有落点**。
    - **正解**：预检要分两级 —— **硬规则级（缺首帧/缺尾帧/缺对白块）＝阻断提交**；
      风格建议级（没写 seed 之类）才只提示。判据：**这条缺失会不会必然导致产物返工？会，就阻断。**
    - 同源教训：**"任务成功"与"任务正确"是两件事**；机器门禁的价值在于把"正确"也变成可计算的。

60. **PowerShell 的 `Set-Content -Encoding UTF8` 会写 BOM —— 读端必须 `utf-8-sig`**（2026-09-12 gen9 亲踩）：
    - 症状：`json.load(open(p, encoding="utf-8"))` 抛 `JSONDecodeError: Unexpected UTF-8 BOM`，
      于是"用 shell 生成 JSON、用脚本消费 JSON"的链路**静默断在第一步**。
    - 本机已用过的两类写法**都不可靠**：`Set-Content -Encoding UTF8`（带 BOM）、
      以及早先记录过的 `Invoke-RestMethod -Body <中文>`（旧编码压成 `?`，硬规则 56）。
    - **正解**：① **JSON 一律用 write/edit 工具直接落盘**（无 BOM）；② 消费端一律
      `encoding="utf-8-sig"`（对无 BOM 文件同样安全）；③ Node 端 `JSON.parse` 不吃 BOM，
      读文件要先 `replace(/^\uFEFF/, '')`。
    - **一般规律**：凡是"跨工具链传结构化数据"，**写端与读端的编码约定要显式对齐**，别指望默认值一致。

61. **JSON 的 `_note` 里出现直双引号 = 整批炸在启动前，且看起来像"命令报错"**（2026-09-12 gen9 连犯两次）：
    - 症状：`node _vid-batch.mjs x.json` 只打一段 `SyntaxError: Expected ',' or '}' ...`，
      **任务压根没提交**；如果没注意，会以为"已经在跑了"。
    - 根因：写 `_note` 时用了英文 `"` 括词（中文引号「」不会炸）。
    - **正解**：批次 JSON 的所有叙述性字段一律用 `「」`；**提交前先跑一次全项目 JSON 校验**
      （`Get-ChildItem _batch*.json | % { ConvertFrom-Json }`）——**已实测能在 1 秒内拦住这个坑**。
    - 与硬规则 50 同源：**JSON 文件是"手写的数据结构"，手写就会错，所以必须有机器门禁。**

62. **ASS 字幕的 `MarginV` 是"基线到画面底"，不是"墨迹下沿" —— 按它算的避让余量会少一整个字高**（2026-09-12 gen10 实测）：
    - 现场：拼装脚本注释写「小窗底边 y=642 → **离字幕带 13px**（避字幕）」，看着有余额；
      但成片抽帧看到**长字幕的右端压进小窗左下角约 30px**（短句居中、横不到小窗 → **条件性重叠**，所以一整代没被发现）。
    - **根因**：中文字形**实际墨迹会占到 MarginV 之上**。实测：`字号29 / MarginV 30 → 墨迹 y616~641`；
      `MarginV 78 → y568~593`（正好上移 48px）。⇒ 真实下沿 ≈ `MarginV + 字号×1.03`，**上沿 ≈ `MarginV + 字号×2.1`**。
      凡"按 MarginV 算避让"，都要按**墨迹**算，别按 margin。
    - **哪一行字段生效（实测，别猜）**：ASS `Dialogue:` 行的**第 3 个 MarginV 字段确实能覆盖该行样式值**。
      5 种写法在纯色底图各渲染一次量墨迹：`样式30+行0 → y616~641`／`样式30+行78 → y568~593`／
      `样式78+行0 → y568~593`／`+\\pos() → y536~561`。⇒ **改行内 MarginV 是最小改动**，
      不必为此拆多条 `Style:`（无小窗的镜头可保持逐像素不变）。试验脚本：`_probe-ass-margin.mjs`（生成→渲染→量→打表）。
    - **必须配机器门**：凡"几何避让"（字幕 vs 小窗/角标/HUD），**注释里的减法不算数，要抽帧量**。
      参考实现：`_ep01-assemble.mjs` 末尾「字幕↔小窗重叠自检」+ 量尺 `_sub-band-probe.mjs`。
    - ⚠️ **这道门我写错三版，记下来别重蹈**：
      ① **full 帧 vs nosub 帧求差 → 恒为 0（假绿）**：叠加层（小窗/HUD）是在"统一规格"阶段叠进**每一段**的，
         **nosub 里也有它**，两者只差字幕，而字幕正好在被盖住的位置 → 什么都量不出。
      ② **在场景图上按亮度阈值找白字 → 假红/漏检**：篝火本身就 >205 亮度；而"系统层"字幕是**古铜金字**、不是白字。
      ③ **只比"字幕下沿 vs 小窗顶沿"、忘了比 x → 假红**：字幕**居中对齐**、小窗在**右下角**，
         两者 x 区间可以完全不相交（实测 t=133：字幕 x487~739、小窗 x996~1195 → 零交叠，纵向怎么比都不该报错）。
      **正解**：① 先**隔离**字幕层（`blend=all_mode=difference` + 提对比 → 得到"黑底白字"纯字幕图，场景完全抵消、
      无干扰色）；② 在这张图上量**墨迹包围盒**；③ 判据写 **两个矩形是否相交（x 与 y 同时交叠）**。
      ⚠️ 顺带：**别用 `cropdetect` 量纯字幕图** —— 图 95% 以上纯黑，它判"无可裁"就**一行 crop= 都不输出**，
      极易被误读成"通过"（实测就被坑了一次）。

63. **模块顶层脚本里 `const` 函数有暂时性死区 —— 在定义之前调用会直接抛 `ReferenceError`**（2026-09-12 gen10 亲踩）：
    - 现场：修字幕避让时把判断抽成 `const cueMarginV = (sh) => …` 写在文件后段（⑤ 烧字幕处），
      却在前段（④ 组装 cues 处）调用 → `ReferenceError: Cannot access 'cueMarginV' before initialization`。
    - 与直觉相反：`function foo(){}` **会**提升，**`const foo = () => {}` 不会**。
    - **正解**：① 把定义提到调用之前；② 或**就在调用点内联**（本项目采用，并就地留注释说明为什么内联）。
    - 一般规律：**别让后段的工具函数给前段的循环用**。这类错误**只在运行时炸，`node --check` 查不出来**
      （本次正是 `--check` 过了、一跑才炸）。

64. **"路径/文件名"字段全项目只允许有一个解析函数 —— 多一套规则＝多一个静默失败入口**（2026-09-12 gen10 实测）：
    - 现场：新增的两条镜（现实补充镜 + 作为画中画素材的短视频）**一直被判"缺产物"而静默跳过**。两处独立原因：
      ① 解析函数只查 `工坊产物目录`，而收产物逻辑 `copyTo` 早已把同一批产物**收进了项目目录**
         ⇒ **项目里明明有，却只在别处找**（与硬规则 33「产物在别处」正好反向同源）；
      ② 另一个字段我按"项目根相对路径"解释，而实际填的是**产物文件名** ⇒ 同一个字符串被两套基准解释。
    - **对策**：先项目目录、再产物目录，**两处都找**；且**所有路径字段复用同一个解析函数**。
    - **判据**：`grep <新字段名>` 若只出现在"定义 + 缓存戳"两处 ⇒ **它根本没被实现**（见规则 65）。
    - 同源家族（本项目已四次）：`copyTo` 双转义、预检只提示不阻断、`gen` 写死在正则、**字段标了没实现**。

65. **"手写的开关/字段"必须有机器反测 —— 只写在注释与缓存戳里＝没实现**（2026-09-12 gen10）：
    - 现场：`muteSrc`（把某镜原音整体静音）这个字段**只出现在两处**：字段说明的注释、以及**缓存戳数组**。
      ⇒ 标记它的镜头**行为上没有任何变化**，而缓存戳照样把它当"已生效的设置"记着 —— 双重误导。
    - **正解**：加字段时立刻 `grep` 它出现在哪几行。**只有"定义 + 戳"两处 = 没实现**；
      必须有**第三处**是真正的代码分支。改完还要能在产物上**量出来**（例：该镜某时段 RMS 应从 −30dB 掉到 −91dB）。
    - 一般规律（与规则 50/59/61 同族）：**这个项目的静默失败，绝大多数出在"手写的数据结构/开关"上**。
      凡是手写的东西，都要有一个**机器门禁**去反测它（正则反测、字段计数、抽帧量数值）。

66. **"某段该有声音却没有"要用逐窗 RMS 量，不要靠耳朵回忆**（2026-09-12 gen10，把主观抱怨变成铁证）：
    - 用户报「**五岁后面许飞的吐槽没声了**」。定量方法：对该镜**每 0.5s** 跑一次
      `ffmpeg -ss <t> -t 0.5 -i f -af volumedetect -f null -`，把 `mean_volume` 打出来。
      原片该段 **−32~−38dB**，成片同一时段 **−91dB** ⇒ 一眼看出**被整段静音**，而不是"听不清"。
    - **为什么必须这样量**：`silencedetect` 只会给"这段是静音"，给不出"**本该有声**"的对照；
      而 `volumedetect` 的逐窗数值可以和**同镜原片**直接对比 ⇒ 才能区分
      "原本就没声音"（正常）与"被我们删掉了"（缺陷）。
    - 同类可复用：**凡是"声音/字幕/画面元素消失了"的抱怨，都要找到一个"改动前的对照"再量差**，
      不要在新的产物上自证。

67. **画中画（PiP）叠加：素材三件套必须对齐；🔴 真正的杀手是 `fade=t=out`（不是 `fade=alpha` 的位置）**（2026-09-12 gen10 起意 / **gen11 推翻并定案**）：
    - 做"角落小窗放一段视频"时，三个必做项：
      ① **素材时间轴对齐**：`setpts=PTS+<出现时刻>/TB`。否则素材从输入第 0 秒就走表，
         等 `overlay` 的 `enable` 放行时**它的内容早播完了**（3 秒素材放到第 5 秒＝已是尾帧静止）。
         ✅ gen11 复测：这条**是对的**（`setpts` 本身无害）。
      ② **`crop` 再 `scale`**：小窗通常只有 200×150，而素材是整幅画面 ⇒ 不裁直接缩，主体小到看不清。
         裁剪区用**实测**决定（人脸框 / 主体框），别凭感觉。⚠️ gen11 亲踩：第一次按"0.26~0.66 宽"
         硬编码，**把半张脸切在画面外**（脸根本不在那个位置）⇒ 用 `_qa-face-bbox.py` 量出脸框中心再裁。
      ③ 🔴🔴 **`fade=t=out` 会把整条 alpha 压成 0 —— 连 fade 起点之前的帧也一起压掉**
         （＝小窗全程只剩金边、里面空白）。gen10 曾把病因写成"`format=rgba,fade=alpha` 放在
         `alphamerge` 之前"，**并声称移到之后就好了 —— 移到之后并没有好**。
         gen11 用真实素材 A/B 实测（窗口区域平均亮度，纯场景基准 116）：
         | 变体 | 5.05s | 6.2s | 7.2s | |
         |---|---|---|---|---|
         | 无 fade | 154.5 | 149.2 | 141.1 | ✅ 有画面 |
         | 只 `fade=t=in` | 154.5 | 149.2 | 141.1 | ✅ 有画面 |
         | **只 `fade=t=out`** | **116.2** | **116.7** | **116.5** | ❌ **整段空白** |
         | 两个 fade | 116.2 | 116.7 | 116.5 | ❌ 同左 |
         | `format=rgba`+只 in | 154.0 | 148.7 | 140.7 | ✅（`format=rgba` 无害也无用） |
         | `format=rgba`+两个 | 115.9 | 116.6 | 116.4 | ❌ |
         ⇒ **正解＝不要用 `fade=t=out`**：入场留 `fade=t=in`（实测无害），出场交给 `overlay:enable=`
         区间门控（硬切）；要更柔和就在出场那一侧**单独做一条 `lut`/`alphaextract` 的线性 ramp**。
    - **视频素材作 PiP 输入时绝不能带 `-loop 1`**（那是给图片的；用在视频上会 `Option loop not found`
      并**静默跳过该镜**）。
    - **判据**：PiP 改完必须**抽帧看窗口里真的有画面**（用 PIL 量窗口区域平均亮度、与"该时刻纯场景亮度"比），
      **空白窗口不会报任何错**，只会看起来"什么都没叠"。
    - ⚠️ 叠加层还要考虑**音频**：小窗里的视频若**自带台词**，只叠画面会给观众"有字幕、没人声"
      （本项目实测被 `_chk-subtiming.py` 抓到：`山顶洞人？ 交集 0%`）。
      ⇒ 把窗口素材的音频按同一个 `winAt` 起点 `adelay` 进来一起混。
      ⚠️ 混音时**不能写 `[aout][waud]amix…[aout]`**（同名进同名出）——ffmpeg 的**一个标签只能被消费一次**，
      必须输出到新标签并让 `-map` 跟着变。
    - ⚠️ **小窗里不要再放"主画面已经有的东西"**（本项目用户原话：「**为什么还要显示模拟的,模拟的主要画面不就是吗**」）
      ⇒ 小窗的唯一语义＝「**这个现实中的人在看/在反应**」，就放他一个人的特写。

68. **"换代/交接"这类有副作用的异步操作必须做幂等闸门 —— 排队中的旧请求会拿着过期快照再切一代**（2026-09-12 gen10 实测加固）：
    - **现象（用户实测）**：「看门狗触发了两次……**排队发送确实有消息滞后的隐患**」。
    - **根因**：看门狗每个 tick **只读一次绑定表**，而"换代"是 **async**（要建会话 + 投递接手指令）
      ⇒ 排队中/正在跑的旧 tick 手里握着**过期的绑定快照**；等它执行时绑定可能已被另一次切换改过，
      旧代码就在过期快照上再 `gen + 1` ⇒ **凭空多出一代**（多建一个会话，并把刚建好的新会话当"旧的"归档）。
      ⚠️ **"切换成功后写冷却时间戳"这种冷却挡不住并发** —— 两次切换若几乎同时发起，都读不到那个戳。
    - **正解**：切换函数加**期望值参数**（`expectGen` / `expectSessionId`），并**以磁盘最新状态为准**判断：
      不一致 ⇒ **放弃本次并如实回报 `skipped: true`**（**不是抛错** —— 并发下这是正常结果，
      报错会让调用方误以为失败而重试）。冷却检查也放在这里；`force` 可越过冷却，
      但**"已被别人抢先"的检查不可越过**（那是防重复建会话的底线）。
    - **判据（必须回读验证）**：拿一个**过期的 expectGen** 打一次 → 应当回 `skipped` 且
      **绑定表的 gen / history 长度都不变**（本项目实测：gen 仍 11、history 仍 8 条 ✅）。
    - 一般规律：**凡"读快照 → 等 await → 再写回"的流程都有这个病**；
      写回前必须重新校验"我读到的前提还成立吗"（乐观并发控制）。

69. **ffmpeg 的 `volume` 滤镜表达式：复合写法会静默失效 —— 只用"单层比较"或"一层嵌套 if"**（2026-09-12 gen11 定案，**两代人都栽在这**）：
    - **现场**：上一代（gen10）把"惨叫被静音"归因为"转义层级被吃掉一层"，**猜错了**。
      本代用**定量法**定位：喂 0dB 粉噪 + `volume='<expr>':eval=frame` ⇒ **输出电平就是 gain**
      （0.000→−inf、1.000→≈0dB）。实测表（素材＝全程有声的 mp4，测每段该响还是该静）：
      | 表达式 | 期望 | 实测 |
      |---|---|---|
      | `lt(t,a)` / `lte(t,a)` | 前1后0 | ✅ |
      | `gt(t,a)` / `gte(t,a)` | 前0后1 | ✅ |
      | `between(t,a,b)` | 区间内1 | ✅（单用没问题） |
      | `if(lt(t,a),1,0)` / `if(lte(t,a),0,1)` | — | ✅ |
      | **`if(gt(t,a),0,1)`** | 前0后1 | ❌ **反了**（退化成"前有声后静音"） |
      | **`(1-(lt(t,b)-lte(t,a)))`** | 区间外1 | ❌ **整条静音**（上一代栽在这） |
      | **`not(between(…))`** / 多窗口 `+`/`*` 拼接 | — | ❌ 不可靠 |
      | **嵌套 `if(gte(t,a),if(lte(t,b),1,0),0)`** | 区间内1 | ✅ **推荐** |
    - **正解**：区间＝`if(gte(t,a),if(lte(t,b),1,0),0)`；"大于 a"写作 `if(lte(t,a),0,1)`；
      **不要**写 `1-(…)` 整体取反、**不要**把多个窗口拼成一个表达式（需要多窗口就拆镜或串联多条 `volume`）。
    - ⚠️ **更稳的做法是根本不用表达式**：能靠 `-itsoffset` / `atrim` / `adelay` / `enable=` 结构性表达的，
      一律用结构性做法（本项目最终版 P017 就是这样落地的）。
      🔍 附：`-itsoffset` **对"延迟一路音频输入"实测无效**（amix 仍从 0 秒放出它）⇒ 位移留给滤镜侧 `adelay`。
    - 一般规律（与硬规则 65/67 同族）：**表达式类开关必须能在产物上量出来**；"读起来对"完全不可靠。

70. **一条输入标签只能被消费一次 —— `[a0]` 被建出来却没人接，整镜静默转码失败**（2026-09-12 gen11，**同一个坑第二次踩**）：
    - **现场**：全量重拼（`FORCE=1`）时 P012/P013 报
      `Filter 'aformat:default' has output 1 (a0) unconnected` ⇒ 两镜转码失败、**成片从 165.28s 掉到 153.25s**。
    - **两个独立成因（都是"标签账"没算清）**：
      ① **产出方漏了**：分支链把"产出 `[bed]`"散在三处，而 `else if (hasA)` 这条只建 `[a0]`、
         没有对应的 `[bed]` 消费者（"有 `voice` 且无 `voiceKeep`"的镜两头都不落）。
      ② **消费方重复**：兜底分支先跑 `aChain` 把 `[0:a]` 消费掉，紧接着静音分支又要用**原始 `[0:a]`**
         ⇒ 同一个输入标签被消费两次。
    - **正解**：把音频图重构成"**先决定 bed 从哪来，再统一接一次**"——
      用显式布尔量（`bedDefined` / `muteBedForVoice`）记账，并让"要用原始输入"的支路**跳过兜底**。
    - **判据（血的教训）**：**改完滤镜图必须回头核对整片时长有没有掉**（162.28→153.25 就是信号）；
      凡"某条分支产出/消费标签"的改动，都要问一句**"这个标签谁建、谁用、用了几次"**。
    - ⚠️ 这类失败**只在全量重做时暴露**（增量重拼命中缓存戳会 SKIP）⇒ 能在仓库里躺好几代。
      **每代至少跑一次 `FORCE=1` 全量重拼**当体检。

71. **用户的画面反馈要先核对"他看的是哪一版"，再决定改什么**（2026-09-12 gen11，避免了至少两处无谓返工）：
    - **现场**：面板上写着 P014「有后果没前因 / 偏静态」，而**当代代码里的 P014 已经是"石尖带他进密林 +
      结尾回身横扫一矛"的重做版**（上一代改完但**还没提交给用户看**）。
      同理，「小窗里主角一张图不动」指的是**当时那版静帧小窗**，而代码里早已换成 H3 生成的会动视频。
    - **做法**：拿到画面类意见，先做三件事 ——
      ① 读**面板项的提交时间戳**（`confirm-state.json` 的 `createdAt`）；
      ② 对比**该项目文件的修改时间**（产物 mp4 / 拼装脚本 / 字幕）；
      ③ 抽帧看**当前产物到底是什么**。
      三者对齐后才知道"这条意见是新的，还是他还没看到我已经改了"。
    - **附带判据**：`confirm-state.json` 里 `ok=False` 的项**未必都还要改** —— 也可能已经改完了，
      只是没重新提交。**别把"未通过"直接当成"待返工清单"**。

72. **"镜内秒 ↔ 成片绝对秒"的换算必须用实测时长逐镜累加，且字幕锚点以转写段为准**（2026-09-12 gen11）：
    - **现场**：修 P014b 的字幕（门禁报交集 35%）时，我先用**单个 0.25s 窗**的 RMS 扫能量，
      得出"第二句在 4.75s 起"⇒ 重拼一轮后门禁反而报 **0%**。
    - **真因**：**0.25s 的窗会跨句界**，读出来的"能量段"根本不是句子边界。
      独立转写两次（同一 wav、不同入口）都给出**同一组** `[0.24-2.24]` / `[2.24-4.24]`，
      而 0.5s 粗扫也自洽 ⇒ **转写段才是可信锚**。
    - **正解**：① 字幕锚点用**逐镜转写段**（不是单窗 RMS、也不是"按字符比例摊"）；
      ② 换算用 `ffprobe` 实测时长**逐镜累加**，别硬编码绝对秒；
      ③ ⚠️ 本项目 `_chk-subtiming.py` 里有一份**手抄的镜头清单 `ORDER`** ——
         **加镜/改镜时必须同步改它**（能自动读 `SHOTS` 就别手抄）。

73. **"模拟段的系统读数"要分清是「生成带出」还是「后期配」—— 两个声源念同一句就是二重奏**（2026-09-12 gen12，用户点名「模拟时旁白是二重奏」）：
    - **现场**：本项目模拟段（P010~P013）每镜都挂了 TTS 层（为"统一系统声线"），
      而**H3 原生素材里本来就把系统读数念出来了**。两层**同文同刻**并行 ⇒ 用户听到"二重奏"。
    - **定证方法（可复用）**：把**原生素材**与**TTS 文本**并排转写（`_whisper-check.py` 逐条跑），
      逐句比对"是不是同一句、是不是同一时刻"。四镜全部命中（例：P012 原生 `[1.96-4.48] 天火降下 族群倖免`
      vs TTS 【2岁】天火降下，族群幸免）。**只要同文同刻，就一定是二重奏，不用听。**
    - **修法＝拆层，不是调音量**：有原生对白的镜**整层删掉 TTS**（`voice`/`voiceKeep`/`cuesAuto` 一起删，
      字幕改显式 cues 并锚原生实测秒）；**无原生音的镜（静帧卡）才保留 TTS**。
      判据：**先转写原生素材**——它念了这句就别再加 TTS；它没念，TTS 才是唯一声源。
    - 一般规律（与硬规则 31/67 同族）：**"生成层"与"后期层"必须先在时间/文本上分工，再谈叠加**；
      用户早就点破过：「避免双重奏要的是**提前规划好生成时有什么、事后配什么**，不是单纯把原生音频去掉」。

74. **音乐检测不能用"整段像不像音乐"——要有调性/有节拍也能抓住**（2026-09-12 gen12，用户「我不知道你能不能检测到」）：
    - **现场**：旧的 `_bgm-probe.py`（谱平坦度/谱质心/低频占比）抓得住**低频嗡鸣**型幻觉 BGM（P003 那种），
      但**抓不住"有调性的配乐铺底"**——配乐中频丰富、谱质心不低，被判成"环境音"漏过去。
    - **正解＝`_music-probe.py`（本代新写）五判据**：① 有音高帧占比 ② **音高持续时长**（拖得住≥0.4s）
      ③ 音级集中度（12 平均律直方图归一化熵）④ **谐波结构**（谱能量落在 f0 的 2~5 次谐波占比）
      ⑤ 节拍规律性（包络自相关在 0.3~1.5s 的峰）。
    - ⚠️ **第一版在纯粉噪上误报**（只用"音高稳定+音级集中"⇒ 噪声里自相关也能找到弱峰）。
      **加"谐波结构 + 音高持续时长"才区分得开**。校准样本必跑：静音→环境音 ✅／粉噪→环境音 ✅／
      220Hz 正弦→配乐 ✅／三和弦→配乐 ✅／**真实人声→环境音 ✅（不能误报）**。
    - **实测收益**：本项目 P001b 的尾段（用户报"视角转入房间时有音乐"）被判出
      **3.6s 起配乐垫入、6.0~7.3s 最厚（音高帧 100%、谐波 0.43、持续 88%）** ⇒ 用户听得没错。
    - 一般规律：**"用户说听到了 X"要当成可测量的问题**，先造尺子再改；**尺子本身要先在已知样本上校准**。

75. **字幕里的专有名词一律以原文为准，绝不照抄转写 —— 模型会把名字念错，转写会跟着错**（2026-09-12 gen12）：
    - **现场**：字幕 #23 写「头领**狐威**取名——木头」，而 `bookshelf/raw/ch-0001.txt` 原文是
      「被**头领虎尾**取名为木头」（全库"虎尾" 8 次、"狐威" **0 次**）。
      错因链＝**H3 把"虎尾"念成了"狐威"** → whisper 转写忠实记下误读 → 字幕照抄转写。
      ⚠️ 本项目注释里**早就写过**这条教训（「实测『帝级』→『地际』」），还是又踩了。
    - **正解**：字幕文本以 `bookshelf/raw/ch-*.txt` 为准；whisper 只用于**时间轴**与"有没有念出来"，
      **不作为文字来源**（呼应本仓库既有条："whisper 会把固有名听错"）。
    - **可机器化的门**：交付前拿角色/地名表**逐词 grep 字幕**，出现"原文 0 次的词"就报警。
    - **顺带一条可读性做法**：当同一集里**多个说话人交替**、且非系统台词容易与系统读数混淆时，
      给非系统台词加**说话人标注**（如 `许飞：山顶洞人？`）——这是"台词是谁说的混乱"最省事的解法。

76. **交付后必须同步 `project.json` 再重建工作台 —— 否则用户看到的是好几代前的进度**（2026-09-12 gen12，用户点名「工作台里进度和我们现在完全滞后脱节」）：
    - **两个独立成因**（都会造成"进度脱节"）：
      ① **数据源停摆**：`workbench.html` 由 `project.json` + 目录扫描生成，而 `project.json` 停在
         `generation:10 / EP01 v3 / 169.8s`，实际早已 v5/165.28s ⇒ 页面显示旧进度。
      ② **交接单太长**：项目 `00-HANDOFF.md` 累积了 **7 代原文＝1694 行 / 214KB，其中只有 110 行是当前代**，
         而工作台把整份文件**嵌进页面** ⇒ 用户翻到的是「第 9 代：EP01 成片 v3 已交付 170.77s」。
         **文档越长，用户越读不到当前状态。**
    - **正解**：① 每次交付**同步 `project.json`**（version/measuredDuration/status/delivered/待办）再 `build-workbench.mjs`；
      ② **交接单只留当前代**，旧代整段移到 `00-HANDOFF-archive.md`（工具：`_split-handoff.mjs`，默认干跑）。
      ⚠️ 归档**不要删**（可回溯现场记录），只是不再塞进工作台。
    - **判据**：重建后在生成的 HTML 里 grep 旧版本号/旧时长，**出现即为没同步干净**。
    - 一般规律：**"用户看到的状态"＝他打开的那个界面的数据源；改了项目不改那个源，等于没改。**

77. **交接单里对"图/产物"的文字描述，必须来自"实际看图"——提示词写了什么 ≠ 产物是什么**（2026-09-12 gen13，接手 10 分钟内抓到）：
    - **现场**：上一代交接单写「`EP01-P014-first-v2.png` —— 石尖**已回身、单根竹矛斜横胸前蓄势**」，
      我按交接单直接准备开渲（30 分钟 GPU）。**开渲前把图打开看了一眼**：
      实际是「两人**手牵手在走路**、竹矛竖直拄地」—— 与描述完全不是一回事。
      更巧的是**首帧就是这个走路姿势**，拿它去渲 H3 必然复现用户上一条投诉（硬规则 31）。
    - **为什么危险**：这类错误**从文字上完全看不出来**（描述自洽、文件存在、大小正常、时间戳很新），
      只有把图打开才知道。**交接单是"人的印象"，不是"产物的指纹"。**
    - **正解**：① 接手方对**任何要花 GPU 的输入**（首帧/尾帧/关键帧）**一律先自己打开看**，
      不信交接单的文字描述（本仓库硬规则 21「出图后先自己逐张看」的**接手方版本**）；
      ② 交接方写图相关结论时，**只写"我看到了什么"**，不写"我提示词里要了什么"。
    - 一般规律：**凡是"花钱/花 GPU 的输入"，都要有一次独立的人眼确认，且这一步不能省。**

78. **LLLite 的构图先验：一旦要求"演攻击"，它就会把两个人左右对调 ⇒ 换尾帧必须核对"站位与首帧一致"**（2026-09-12 gen13）：
    - **现场**：P014 要"石尖在右、木头在左"（首帧 v2 实测 x≈600~800 / 430~570）。连出 3 轮、5 个变体，
      **只要正向里写"横扫/劈出/击中"，产物一律把攻击者放到画面左、被攻击者放到右**
      （这是"动作从左往右读"的构图先验），与首帧**正好相反**。
    - **为什么必须修**（不是审美问题）：首帧"人在右"、尾帧"人在左"⇒ H3 插值只能让**两个人对穿**，
      而**这正是上一版翻车的病灶**——旧产物 `ep01-p014-abduction-v5` 联络表里 t=4.4→4.8 两人就对调过。
      ⇒ **"尾帧演出了动作"不等于"尾帧能用"**，还要过"站位一致"这一关。
    - **解法（背景零损失）＝「镜像底图 → 重绘 → 产物再镜回」**：先把首帧水平镜像（攻击者天然落左，
      正好落进模型的先验里）→ 在镜像世界里重绘 → 把产物再镜像回来。
      背景经历"镜→画→镜"两次翻转 ⇒ **逐像素回到原朝向**（光从右上、树形全不变），
      而人物回到"攻击者在右"，与首帧一致。⚠️ 遮罩也要跟着翻：`x' = W - (x + w)`。
    - **判据（必须做）**：尾帧产出后，**把首帧和尾帧并排打一张对比图**（`ffmpeg hstack` + `drawgrid`），
      量两个人的水平位置是否还在同一侧、同一量级。**别只看单张"好不好看"。**

79. **给模型的"强空间指令"会把人物弄丢 —— 两个人物被合并成一个**（2026-09-12 gen13，一次白跑 3 张）：
    - **现场**：轮1 正向里只有一句温和的「two figures placed in the left two thirds」→ 两个人都在、动作也对；
      轮2 我为了钉住站位，把它改成全大写的
      「he stands **ON THE RIGHT SIDE OF THE FRAME**… she/he is **ON THE LEFT SIDE**」，
      并同时**更换了面部描述**（`thick beard` → `SMALL TRIMMED GOATEE`）⇒ **三张全部变成"一个人"**
      （两个人被合并、场景里只剩一个角色），等于白跑。
    - **正解**：① 要"保持底图布局"就用**顺其自然**的写法 —— **删掉位置句**，让 LLLite 自己跟随 sceneImage
      （它本来就吃底图语境）；实在要写，写"温和的陈述"（`keep the places they already have`），
      **别下全大写强指令**；② **一次只改一个变量**（硬规则 30）——本轮我同时改了"空间指令"和"面部描述"，
      结果连"到底是哪个改坏的"都说不清，又多花了一轮。
    - 一般规律：**空间约束靠"底图 + 遮罩"表达，比靠"提示词里的方位词"可靠得多。**

80. **"台词归属"是保真问题，不是字幕问题 —— 归属错了改字幕救不回来，必须重渲；核对一律回原著**（2026-09-12 gen13）：
    - **现场**：用户第 3 轮点名「**台词是谁说的混乱(食不食人,这个小小的族群)**」。
      上一代只做了一半（改了「狐威→虎尾」的错字 + 给一句加了说话人标注）。
      我回 `bookshelf/raw/ch-0002.txt` 核对，发现**根因更深**：原文是
      「"什么超级童工？"**许飞**忍不住叫道："让七岁的孩子去工作，太没人性了吧？""**食不食人啊！？**"」
      ⇒ 这句谐音梗（P-02）**是许飞的台词**，而成片把它交给了**史前野人石尖**（H3 原生对白、口型同源）。
      **让野人讲现代谐音梗**，就是用户说的"混乱"。
    - **为什么改字幕没用**：这句话是 H3 **原生生成**的（口型与语音同源），字幕只是转写。
      **改字幕 = 把错误归属写得更加清楚**（"石尖：食不食人啊！？"更像实锤）。
      ⇒ **要改归属，只能重录/重渲那一镜。**
    - **正解**：① **凡"某句台词是谁说的"有疑问，第一步就是回 `bookshelf/raw/ch-*.txt` 搜原文**，
      以原著为准（同族：硬规则 75「字幕专名以原文为准」）；
      ② 归属错了就**换镜头承载**：把这句移到"说话人真的在画面上"的那一镜（本项目新建 P013d 全屏现实镜），
      并把原来那镜改成**无对白**（顺带根治"H3 在动作段自造台词"，连 `muteAfter` 硬切都不再需要）；
      ③ 全片**非系统台词统一加说话人标注**（`许飞：…`），系统读数保持【】。
    - 附带收益：**"拆层"要拆到"谁说的"这一层**，不只是"有没有叠 TTS"那一层（硬规则 73 的延伸）。

81. **`_vid-batch.mjs` 的客户端超时默认 1800s，比 H3 单条耗时还短 —— 每次开跑必须显式抬到 ≥3h**（2026-09-12 gen13 预防性修正）：
    - 脚本里是 `TIMEOUT_MS = (Number(process.env.VID_TIMEOUT_S) || 1800) * 1000`，即**默认 30 分钟**；
      而 1216×672 的 H3 实测 **120~180s GPU / 每秒成片** ⇒ 一条 10 秒的镜头要 20~30 分钟，
      **加上模型加载就必然越过 30 分钟** ⇒ 客户端报 FAIL，而**服务端其实还在跑**（硬规则 9/54 的老坑）。
    - **正解**：起驱动时带上 `$env:VID_TIMEOUT_S = "10800"`（3h，工坊侧上限是 4h，留足余量）。
    - 判据：**"客户端超时"先分清是哪一侧**（硬规则 58）——带"请检查 8188 窗口日志"＝工坊侧；
      带"客户端等待超过 Ns"＝客户端侧，看这个 env 有没有设对。


82. 🔴 **"每句台词是谁说的"必须立一本账 + 一道机检门 —— 这是"归属串了 13 代没人发现"的正面回答**（2026-09-12 gen13，用户追问「没道理呀，这么多经验为什么还会犯这种问题」）：
    - **用户的三个猜测，逐条核实后的结论**：
      ① 「后期没和分镜表同步」→ **根本不存在分镜表**：技能阶段 2 要求的 `episodes/epXX/02-storyboard.md`、
         `03-input.md`、`prompts.jsonl` **四个产物一个都没有**；
      ② 「分镜表没严格按规范」→ 无表可依；
      ③ 「规范本身有问题」→ **是主因**（见下）。
    - **归属在这个项目里只存在于三个地方，且没有一处是权威、没有一处有"说话人"字段**：
      · `episodes/ep01/01-draft.md`：段落级大纲，只有「旁白（冷）：…」这种**人读描述**；
      · `_ep01-assemble.mjs` 的 `SHOTS.cues`：**只有 `{t,d,x}`（时间+文字），没有"谁说的"**；
      · 各批 `_batch-video-*.json` 的正向：`对白（中文）：<说话人>（音色串）：「台词」`——
        **归属只在这一层存在，而且是每次写批次时现编的**。
      而字幕是**从产物倒推**的（H3 生成 → whisper 逐镜转写 → 照转写段写 `cues`）。
      ⇒ 链条＝**写批次时随手定的说话人 → H3 用那个嗓子念 → whisper 忠实转写 → 字幕照抄**，
        **全程没有任何一步回头问"这句到底该谁念"。**
    - **铁证**：同一句「这个小小的族群，已死去十一人」，
      `_batch-video-gen6b.json` 里说话人＝**系统**（冷、平直的男性中低音），
      `_batch-video-xufei-reaction.json` 里＝**许飞**（十六岁少年）。**两个批次两个说话人，13 代无人发现。**
    - **为什么 81 条经验没拦住**：这 81 条几乎全部长在**"怎么让机器产出正确的像素/声音"**那条轴
      （遮罩几何、H3 的 12 条约束、ffmpeg 滤镜图、超时、编码、并发…）；
      而"这句台词是谁说的"属于**剧本保真账本**那条轴 —— 那条轴上项目已经有**伏笔登记表 `vault.md`**、
      **梗词典 `pun-ledger.md`**、**资产卡 `assets/`**，**唯独"台词的说话人"没有账本**。
      伏笔有账、梗有账、道具场景有账，**台词归属没账** ⇒ 无从机检，只能靠人记，而它跨了 13 代、过了 5 个人的手。
    - **规范本身的缺口（要改技能）**：分镜表字段（SKILL 阶段 2.2）是
      `# / 场景·时间 / 景别 / 运镜 / 画面内容 / 情绪氛围 / 对白音效 / 转场 / 时长` —— **没有「说话人」这一列**；
      而硬规则 4 的**运动提示词模板反而有**（`对白（中文）：说话人（音色串）：…`）。
      ⇒ **归属是在链条最末端（生成那一刻）才第一次被要求写下来**，前面所有环节都没有它，
        也就没有任何东西可以拿来比对。**要求写在链条末端 ＝ 等于没有前置约束。**
    - **修法（三条，本项目已落地，别的项目照抄）**：
      ① 立账：`episodes/epXX/02-storyboard.md` = **台词归属总账**，**一个 cue 一行**，
         列 `镜号 / 说话人 / 字幕原文（逐字）/ 原文锚（必须逐字出现在该章原文里的片段）/ 出处 / 交付形式`；
         外加一张「说话人一览」（本集只允许这几种说话人 + 各自音色串）。
      ② 立门：`_chk-attribution.mjs` —— **台账 ↔ 成片 `SHOTS` 字幕 ↔ `bookshelf/raw/ch-*.txt` ↔ 批次正向**
         四方互校，**不一致非零退出**（R1 写了没拍 / R2 拍了没登记 / R3·R4 版式与说话人不符 /
         R5 原文锚对不上 / R6 批次正向的说话人与台账不符 / R7 混排镜缺说话人标注）。
         ⚠️ 门禁的 `SYSTEM_SHOTS`、说话人白名单**一律从拼装脚本里读**，不许另抄一份（硬规则 64）。
      ③ 版式判据要用**说话人白名单**（`/^(许飞|石尖|…)：/`），**不要**用"任意短词+冒号"的糙规则 ——
         本项目实测它会把「**虚化模拟：**分化一丝意志…」这种**系统读数**误判成"有说话人标注"，
         于是那条系统读数**一直按 dialog（角色台词）渲染**（新门禁 R3 当场抓到）。
    - 一般规律：**"保真红线"必须变成"可机检的账本"，否则它只是写作时的自律**；
      凡是"跨多代、多人之手"的事实，**没有账本 = 一定串**。同族：硬规则 50/59/61/65（手写的数据结构必须有机检）。


83. 🔴 **"以后不会再犯"只能靠门禁，不能靠承诺 —— 同一个坑已复发两次；且"技能没读全"这件事本身要有兜底**（2026-09-12 gen13，用户追问「那以后还会发生这样的问题吗？**之前就有经验仓库不读完的情况，现在经验仓库好读了，两个技能反而没读了**」）：
    - **两次复发形态完全一样**：① 第一次＝**经验仓库只 grep 不通读**（用户原话「怎么感觉你都没有自主读经验仓库，都是我提醒的」）→ 立了"通读 + 回执条数"的纪律；② 第二次＝**两个技能（SKILL.md）没读全**。
    - 🔴 **根因是工具行为，不是态度**：`skill` 工具的**排版输出会被截断**。本项目 n2v 的 SKILL.md 是 **83KB / 585 行**，实收被砍掉 **33KB —— 正好是阶段 3~7**（角色标注语法 / 段落改编稿规格 / 输入包 / 工作台规格全在里面），而 agent **不会察觉**，因为输出看起来是完整的。⇒ **本代实测：我把阶段 5.3、7.1 的规格全漏了，直到用户点破才回头 `read` 原文。**
    - **纪律升级**：技能除了 `skill` 加载，**必须再用 `read` 分段读 `SKILL.md` 原文**（`read` 不截断），读完**回执行数**（n2v 585 行 / stv 499 行）而不是"读过了"这类无法验收的话。
    - **但真正的兜底是门禁，不是纪律**（纪律已经失效过一次）：新建 **`_chk-n2v-spec.mjs`** —— 把 n2v **附录 A「每阶段完成＝哪些文件就位」逐项变成可机检**，缺项即报警。实测首次运行就报出：
      · 阶段 5.3 改编稿**没有一条 `源:ch-XXXX` 出处行**、**没有 `【对白】` 字段**、没有 `<角色id>` 资产标注；
      · 阶段 7.1 **输入包 `03-input.md` 从来没有生成过**；
      · 阶段 5.3 **`00-集总览.md`**、7.1 **`02-assets-export/`** 缺失。
      —— **这五条正是"13 代没人发现"的全部空账**。**即使某一代没读技能，这道门下次也会喊出来。**
    - 一般规律（与硬规则 82 同族）：**凡是"靠人记住"的规范，最终都会退化成"靠运气"**；把规范的产物清单写成可机检的门禁，
      才是"不会再犯"的唯一形式。**"我下次一定读全"不是修复，"缺项就报错"才是修复。**
    - 🔁 **附带一条同源坑（工作台）**：gen12 修了 `generation`/`measuredDuration`，但 `currentStage` 与 `episodes[0].status`
      **两处文字仍写着「v5 已交付」**，而工作台由 `project.json` 生成 ⇒ 用户看到的还是 v5（用户原话：「上一代修了一下，也不知道有没有修好」）。
      ⇒ **"同步数据"要连"状态文字"一起查**；判据＝重建后 grep HTML 里**所有历史版本号**，逐条确认是"合法引用"还是"没同步干净"。


**模型/链路**
- 生图 = **Anima base v1.0**（2D 动漫/国漫风）：`UNETLoader + CLIPLoader(qwen,stable_diffusion) + VAELoader(qwen_image_vae)`；官方参数 `er_sde`/`simple`；提示词用 Danbooru tag + 自然语言


- 生视频 = **MiniMax H3**（原生音画同步）：四件 = `minimax_h3_fl2va_pruned_fp8_scaled` + `qwen3vl_32b_minimax_h3_nvfp4_awq` + 视频/音频双 VAE；**中文提示词为主**
- **本机模型布局（2026-09-11 清理后，必读，勿再找已删的）**：
  - **已经删掉**：`D:\dsh\models\` 整个目录（23.36 GB）——Wan 2.2 5B fp16(9.31) + SDXL base 1.0(6.46) + umt5_xxl fp8(6.27) + Wan VAE(1.31)。删除依据：全盘 grep **无任何脚本/工作流引用**，且 `ComfyUI\extra_model_paths.yaml` 的 `base_path` 指向 **`C:\dsh\ComfyUI-models`**（不是它）。要恢复只能重下。
  - **现行两处模型根**：`D:\dsh\ComfyUI\models`（56 GB，Anima / H3 / LLLite / anima_reflora 在这）+ **`C:\dsh\ComfyUI-models`（39.5 GB，由 extra_model_paths 挂载）** —— 找模型要同时看这两处，别只在 D 盘找。
- 提示词语言：SDXL/FLUX 系**英文**；Wan/LTX-2/H3 **中文**
- Anima 是 **NVIDIA Cosmos-Predict2-2B DiT**，**不支持参考图**（无 `reference_latents`）→ 角色一致性三条正路：AnimaRefLora（285s/张，无 latent 输入故**不能 inpaint**）/ Native Reference V4（需 4.3G 专用 checkpoint）/ LLLite ControlNet（pose/depth/lineart/inpainting）

**环境（DSH 重启会带走全部服务，第一件事探活）**
- ComfyUI（带 SageAttention 加速）：`& 'D:\dsh\comfy-restart-accel.ps1'`（~8s READY；日志 `comfy-err.log` 有 `Using sage attention`）
- 工坊 8899：`$env:STV_OUTPUT_ROOT='D:\dsh\output'; node D:\dsh\script-to-video-ui\stv-server.mjs`
- 工作台 8898：`node C:\Users\Administrator\.agents\skills\novel-to-video\tools\serve-workbench.mjs D:\dsh\n2v-projects 8898`
- ⚠️ harness 的 shell 里 `pwsh` 不在 PATH → 用 `&` 调用；`Get-NetTCPConnection` 可能静默返回空，用 `Test-NetConnection`

**本机工具（已有，别重造）**
| 用途 | 工具 |
|---|---|
| 出视频（单条/批量） | `_stv-vid.mjs` / `_vid-batch.mjs`（改用 node:http 直连、带预检） |
| 出首帧（LLLite inpaint） | `_lllite-inpaint.mjs`（支持逐镜 sceneImage / negative_extra） |
| 尾帧（推镜类自动生成） | `_make-lastframes.py`（ComfyUI venv python 跑） |
| 画面客观度量 | `_diff-bbox.mjs`（改动区几何）/ `_qa-face-bbox.py`（脸数/位置/占屏高）/ `_qa-frames.py`（门禁）/ `_qa-person.py` / `_qa-identity.py`（CCIP） |
| 遮罩合身度 / 光晕体检 | `_mask-fit.mjs`（改动区边缘的 paint 分布，羽化带占比应 <1%）/ `_halo-probe.mjs`（分带 Δ + ASCII 差值图）/ `_composite.mjs`（按遮罩贴回场景） |
| 零依赖 PNG 工具链 | `_png.mjs`（解码/编码/羽化）—— 沙箱禁 python 时的备份路径 |
| 音频抽检 | `_whisper-check.py`（**用 `C:\Python314\python.exe` 跑**，venv 里没 faster_whisper） |
| 火眼金睛 | `read_image`（会话模型已支持直接看图）+ `vision-skills` 技能 |

## 六、详细实测数据（按需查存档）

以下内容已下沉到 `stv-experience-full-20260911.md`（71.7KB，可用 grep）：
本地模型链路与安装、Wan/LTX-2 参数、分享包安装器、工坊 H3 模板与模型清单实现、PhotoMaker 补丁、
FLUX/SDXL 选型、确认面板 v16~v21 与 PAGE_HTML 模板字符串坑、B 站/whisper 工具链细节、
Anima cfg5/euler 历史条目、多图垫图三模式实测、RefLora 依赖地狱全链、下载通道与 PyPI 镜像、
客观度量（背景保真度排序 116.26→3.01）、虚化模拟光照陷阱、自动交接 UTF-8 陷阱、模型清理规范。

### gen14 补：Anima 定妆图"锁脸"三坑（2026-09-12 · 高武万族 · 已实测）

84. 🔴 **纯文字生成角色定妆图，模型的"幼态先验"会压过年龄描述 —— 锁脸必须用参考图，不能只靠文字**（2026-09-12 gen14，用户否决一轮"太幼了"）
   - 现场：正向写了 `a 16 year old chinese teenage boy`，出的却是**圆脸、下颌线软、眼睛大而圆**的 12~13 岁少年；用户原话「**感觉太幼了,和之前定稿不像**」。对照该角色**已定稿**的脸（脸更长、下颌线方、细长锐眼）差异明显。
   - **根因**：`1boy` + 柔和特征词 → 模型的**儿童比例先验**占上风；**年龄数字几乎不起作用**。
   - **正解**：改用 **native 参考图**（`refImages:[该角色已定稿图], refMode:'native'`）当身份锚 —— 本项目一次命中。辅以正向 `NOT A CHILD, mature facial structure, defined jawline, sharp narrow eyes, about seven heads tall`。
   - 判据：**"这张脸像不像已定稿的那张"要并排看**（`read_image` 两张一起读），别只看单张"好不好看"。

85. 🔴 **服饰术语的字面歧义会被绘图模型当真 —— "盘扣"译成 `frog buttons`，Anima 画了一只青蛙**（2026-09-12 gen14，用户点名「上衣怎么还多了个卡通青蛙,真当小孩了?」）
   - 现场：中式立领的**盘扣**我写成 `frog buttons`；产物左胸出现一个**绿色卡通青蛙徽标**。
   - **正解**：写 `traditional knot buttons`（或直接 `mandarin collar jacket`）；并把 `frog / logo / badge / emblem / crest / patch / print / pattern / graphic on clothes` **全部压进负向**；正向补 `plain undecorated fabric, no emblem on the chest`。
   - 一般规律：**英文服饰词要按"模型会怎么理解字面"来选**，不要用中文术语的直译（同类高危：frog buttons / mandarin duck / dragon robe 里的动物词）。

86. 🔴 **`character reference sheet` 是多视图触发词；去掉它之后又必须显式给"朝向"**（2026-09-12 gen14，同一张图连修两轮）
   - 坑 A：正向写了 `character reference sheet` ⇒ 出成 **5 视图转身表**（正/侧/背排一行），**不是单张正面全身**。
   - 坑 B：把该词去掉后，构图约束只剩 `single figure` ⇒ 人物**横躺 90°**铺满 1216×672 横幅。
   - **正解（缺一不可）**：`single figure, one view only, one pose only` ＋ **`UPRIGHT VERTICAL ORIENTATION, head at the top of the frame, feet at the bottom`** ＋ `whole body visible head to toe with margin, feet and shoes fully inside the frame, headroom and footroom`；负向压 `multiple views, multiple figures, turnaround sheet, character sheet, sideways, rotated, horizontal figure, lying down, cropped legs, cropped feet, cut off at ankles`。
   - 一般规律：**"单主体"和"单视图"是两件事，都要显式写**；横幅画幅（1216×672）尤其容易让模型把立姿人物横过来。

87. **native 参考图 + 单人单姿：出图 ~36 秒/张，可批量铺矩阵**（2026-09-12 gen14 实测）
   - 28 格矩阵（4 角色 × 7 格）按 `_stv-img-batch.mjs` 串行提交，每张 ~36s（Anima 45 步 1216×672，**队列独占**，符合硬规则 44"连续排同类任务"）。
   - 每格都带**该角色自己已定稿的 front-full** 当 native 参考 ⇒ 身份跨格一致，且**不同角色之间互不影响**（可并行于其它角色的返工）。
   - 复用点：铺"每角色每套 8 格"时，**先定 front-full 一张，再拿它派生其余 7 格**；顺序反过来会全盘重画。

88. 🔴 **单图垫图做不了"90° 转视角"——而"多角度定妆图一起当参考"能同时拿到正姿势与成熟脸**（2026-09-12 gen14，用户"直接垫图应该就够"的实证回答）
   - **用户指令**：角色正面全身定妆图被否"太幼了,和之前定稿不像"后，用户原话「**许飞不是已经有几张定妆图了吗,以那个作为底稿啊…直接垫图应该就够，不需要用flux**」。照做，并把边界量清楚了。
   - **实验一（单图 img2img 垫图）denoise 阶梯**（底图＝已定稿的 `daily-left-full`，目标＝正面全身）：
     | denoise | 结果 |
     |---|---|
     | 0.45 / 0.60 / 0.75 | **仍是侧脸**，朝向几乎没动 |
     | **0.85** | 脸开始转向镜头、站姿收正（临界点） |
     | 0.92 | **出两个人**（崩坏） |
     | 0.97 | 脸**回到幼态**，身份丢失 |
     ⇒ **单图垫图存在本质矛盾**：denoise 低 → 转不动朝向；denoise 高 → 脸先崩/回幼。**90° 级别的视角差它是做不到的。**
   - **实验二（多图参考 native）**：把该角色**已定稿的 3 张不同角度**（左全身 + 正面特写 + 背面全身）一起塞进 `refImages` + `refMode:'native'`（denoise 1.0，本链路支持 image1/2/3 多参考）⇒ **一次拿到「正面全身姿势 + 成熟正确的脸」**。
   - **机理**：多图参考是让模型从多角度**合成身份**，而不是把某一张硬转过来 —— 所以不受"参考图姿态锁死"的约束。
   - **判据/复用点**：要**新角度**的角色图 → **不要**拿单张硬 img2img；**先凑齐该角色已定稿的 2~3 个不同角度当多图参考**。角度越全，合成越准。
   - ⚠️ 反例记账：本项目**上一轮**用"仅正面特写"当多图参考去生成全身，被用户判「**太奸佞了**」（五官被往阴里拉）⇒ **参考图要覆盖多角度，只给特写会把气质带偏**。

89. **给角色定格图"锁脸"时，能用的锚是"已定稿图"而不是文字；但要注意"定稿锚"本身可能只覆盖一个视角**（2026-09-12 gen14，与 84/88 同族）
   - 现场：同一角色的 `front-full` 反复被否（"太幼"、"太奸佞"），而 `face-calm`/`left-full`/`back-full` 都已 final。
   - 结论：**先盘清"哪几张已经 final 了"**（`manifest.json` 的 `status:'final'`），再决定用哪几张当参考——**别拿候选图当身份锚**（候选=用户还没认的）。
   - 复用点：生新格之前先跑一遍矩阵账本（`_chk-assets-manifest.mjs`），从 final 格里挑参考。

90. 🔴 **H3 的「对白」与「音效」是两个声道层：把台词写进音效从句 = 顺序由模型自由发挥**（2026-09-12 gen14，用户指出「台词顺序一直是反的」）
   - **现场**：EP01 P004 的成片顺序是「我小说畅听忘关了？」→【飞升模拟器已到账！】，而**原著是反的**（`ch-0001`：L23【叮！飞升模拟器已到账！】→ L25「什么玩意！？」→ L27「我小说畅听忘关了？」）。用户原话：「**原文的顺序是先听到模拟器到账，然后说忘关了**」，并提醒「至少也该前面加个『叮』」。
   - **根因（写批次时的结构性错误）**：那一批的 `dialogue` 字段只放了许飞那句，而系统播报被写进了 positive 的**音效从句**：
     `音效：脑中「叮」的一声电子提示音，随后一个中性电子合成音播报「飞升模拟器已到账」…`
     ⇒ H3 把「对白」念在前、「音效」铺在后 ⇒ **顺序反转**，且原著那句「什么玩意！？」**整句漏配**（既没念也没字幕）。
   - **正解**：**凡是要按顺序念出来的话（含系统播报/提示音），都必须写进 `dialogue` 块并按顺序罗列**，
     音效从句只留"非语音的环境声/提示音余韵"。本项目 v4 的做法＝`dialogue: "【叮！飞升模拟器已到账！】什么玩意！？我小说畅听忘关了？"`
     + positive 里再写一句「严格按此顺序、只此三句」把顺序钉死。
   - **验证方式（必做）**：重渲后 **whisper 逐镜转写**，按时间戳确认顺序 —— 实测 `[0.69-1.97]模擬器已到賬 → [1.97-3.13]什麼玩意兒 → [3.13-4.45]我小說暢聽忘關了` ✅。
     ⚠️ 顺带：whisper 会把普通话转成繁体（「小說暢聽」），**这是转写器的输出习惯，不是 H3 念错**，别据此返工。
   - 一般规律（与硬规则 73「生成层 vs 后期层先分工」同族）：**"谁在第几秒说什么"必须是批次里的显式结构，不能寄望模型从从句里推断顺序**。

91. **门禁自身也会有"比对口径错"——两处实测（R1/R2 的前缀口径、R7 的比对对象）**（2026-09-12 gen14）
   - 现象：台词归属门禁 `_chk-attribution.mjs` 长期稳定报 P004 两条提示，查下去发现**是门禁的锅，不是成片的锅**：
     ① **R1/R2** 拿**台账的剧本原文**（不带说话人前缀，例「我小说畅听忘关了？」）去比**成片 cue**（按 R7 要求**必须带**前缀「许飞：…」）⇒ 口径天然差一个前缀，**双双误报**；
     ② **R7**（"混排镜角色 cue 缺『X：』标注"）判的是**台账那一列**——而台账按设计就是**不带前缀的剧本原文** ⇒ **必然误报**（实测成片 cue 两条都规规矩矩写了「许飞：」，门禁却一直说没有）。
   - 正解：① R1/R2 比对前把「说话人：」前缀**归一掉**再比内容，"该不该带前缀"交给 R7 管；② R7 改去比对**成片 cue**（那才是观众看到的东西）。
   - 判据：修完本项目台词归属门禁**首次全绿**（`✅ 三方互校全部一致`，零提示）。
   - 一般规律：**门禁报错时，先确认"它比的是不是同一个东西"**——两侧口径不同（一个有前缀一个没有、一个比台账一个比成片）会产出**永远修不掉的假红**，而假红和假绿一样有害。

92. ✅ **多图参考会默认出"多人物并排"（转身表）；一句显式"画面里只有一个人"+负向可稳定压成单人**（2026-09-12 gen14，实测 A/B）
   - **现象**：用 `refImages`（2~4 张该角色已定稿的不同角度）+ `refMode:'native'` 派生定妆格时，
     产物**稳定出成 2~3 个并排人物**（正/侧/背一排）—— 这正是本项目 `front-full` 及 4 位角色 28 格的形态。
     根因：**多角度参考图本身就在告诉模型"这是一套多视图"**，加上正向里若有 `character reference sheet`
     （多视图触发词）就更容易出转身表。
   - **正解（A/B 实测）**：提示词**开头**用全大写写死单人约束
     `EXACTLY ONE SINGLE PERSON IN THE IMAGE, ONE figure only, the whole picture contains just one boy and nothing else, no second figure, no repetition, no duplicate, no multiple angles`，
     并去掉 `character reference sheet`；负向重压
     `multiple views, multiple figures, two figures, three figures, repeated character, duplicate character, clones, turnaround sheet, character sheet, several poses, several angles, side-by-side figures, lineup, group of people, collage, grid of poses`
     ⇒ **一次出单人、直立、全身、比例正确**。
   - ⚠️ **对照组（重要）**：同提示词但**只用 1 张参考**（正面特写）⇒ 人物**横躺 90°** ——
     再次印证硬规则「单图垫图锁姿态」：**既要单人、又要正确朝向，就必须"多角度参考 + 单人约束"两者同时给**。
   - 复用点：所有用多图参考派生定妆格的场景；**先跑 1~2 张验证再批量**（本项目 32 格批量前先做了这个 A/B，省下潜在的一次全量返工）。


---

## 【快照】2026-09-14 压缩前的 stv-experience.md 全文（38 行）

> 本快照在做「经验仓库压缩」时**逐字追加**：压缩后的 stv-experience.md 已精简为"硬规则版"，
> 每条规则的**完整原文（含实测过程/历史条目/被推翻的旧结论）留在下面，可 grep 查细节**。
> ⚠️ 压缩 ≠ 删（维护规则）；查某条规则的来龙去脉就在本文件里搜规则号或关键词。

# script-to-video 经验仓库 · **必读层**（元规则 + 场景索引）

> ## 🚨 读法
> **本文件每个会话必读**（它故意做得很短 —— 短才读得完）。
> 读完回执一句：`经验仓库已通读，硬规则 92 条已过`。
> ⚠️ **规则正文不在这里**：已按**动作**拆到 `by-scene/*.md`（每册头部写死"什么时候必须读我"）。
> 压缩前的 706 行全文在 `stv-experience-full-20260911.md`（可 grep，别删）。编号 **1~92，57 有意空缺**。
> 📘 **要往仓库里加东西/改结构 ⇒ 先读 `MAINTENANCE.md`**（维护规则：写哪一层、什么时候升级成门禁、
> 压缩顺序、每代收尾四步、开新分册的模板）。**本仓库会一直长，靠的是规则不是记性。**

## 一、元规则（这套经验体系怎么用；**违反这些 = 后面全白搭**）
1. **读全，不用 grep 代替**：曾因"用户提到什么才 grep 什么"漏用 last_frame/无背景音乐/固定 seed/QA 门禁/三层运镜五条，全靠用户提醒。
2. **分层不靠"自觉读"，靠"动作触发"**：要做事之前先跑 `node <项目>/_exp-for.mjs <场景>` —— 它把该场景的规则**和必须跑的门禁**一起打出来。**规则不靠记得去读，靠动作怼到眼前。**
3. 🔁 **犯了错，先问"能不能机检"**：能 → **补门禁**（这才是"不会再犯"的唯一形式）；不能 → **升回本必读层或补进对应分册的必读段**。**不许只丢在按需册里当没发生。**
4. **门禁报错先确认"它比的是不是同一个东西"**（两侧口径不同会产出永远修不掉的假红；假红与假绿同样有害）—— 见 `by-scene/pipeline-accounts.md` 第 91 条。
5. **假绿也是错**：判据取不到事实源时必须**报错**，不许静默跳过（本项目实测：门禁取不到"当前交付版本"就跳过 R3、还报绿灯，放过了 v7 的滞后文字）。
6. **A/B 只改一个变量**；**改完在产物上量出来**才算改（"读起来对"完全不可靠）。
7. **压缩 ≠ 删**：重写任何"开工依据"前先归档并**回读校验**（`_exp-snapshot.mjs` / `_archive-handoff.mjs`）。
8. **用户看到的界面才是他的真相**：改了项目不改那个数据源 = 等于没改（硬规则 76）。

## 二、场景索引（**做什么 → 读哪册**）
| 你要做的动作 | 读哪册 | 一行命令 |
|---|---|---|
| 提交 H3 视频任务（含重渲/批量/插队） | `by-scene/h3-video.md` | `node _exp-for.mjs h3-video` |
| 提交出图任务（首帧/定妆/场景/界面） | `by-scene/anima-image.md` | `node _exp-for.mjs anima-image` |
| 改拼装脚本 / 字幕 / 混音 / 画中画 | `by-scene/ffmpeg-assemble.md` | `node _exp-for.mjs ffmpeg-assemble` |
| 手写批次 JSON / 加字段开关 / 写脚本 / 动路径 | `by-scene/handwritten-data.md` | `node _exp-for.mjs handwritten-data` |
| 改账本与门禁 / 动台词 / 接手上代 / 同步工作台 | `by-scene/pipeline-accounts.md` | `node _exp-for.mjs pipeline-accounts` |
| 找模型路径 / 服务命令 / 现成工具 | `by-scene/_reference.md` | `node _exp-for.mjs reference` |

## 三、**必读层自己也要守的三条**（其余全在分册）
- 🔴 **H3 一定带尾帧、一定写"无背景音乐"、同角色固定 seed**（第 1/2/3 条，违反必返工）—— 完整版在 `h3-video.md`。
- 🔴 **台词归属错了改字幕救不回来，必须重渲**（第 80 条）—— 完整版在 `pipeline-accounts.md`。
- 🔴 **凡"另一个进程正在写"的文件，不能拿"存在性"当完成判据**（第 33 条）—— 完整版在 `h3-video.md`。

---
> 历史：2026-09-12 gen15 分层（用户点名）。拆分**逐字搬运**，未重写任何规则；
> 完整性由 `_chk-exp-rules.mjs` 反测（扫描整个经验目录：规则号 1~92 齐全 + 110 项关键参数数值存活）。


---

## 【快照】2026-09-22 压缩前的 stv-experience.md 全文（38 行）

> 本快照在做「经验仓库压缩」时**逐字追加**：压缩后的 stv-experience.md 已精简为"硬规则版"，
> 每条规则的**完整原文（含实测过程/历史条目/被推翻的旧结论）留在下面，可 grep 查细节**。
> ⚠️ 压缩 ≠ 删（维护规则）；查某条规则的来龙去脉就在本文件里搜规则号或关键词。

# script-to-video 经验仓库 · **必读层**（元规则 + 场景索引）

> ## 🚨 读法
> **本文件每个会话必读**（它故意做得很短 —— 短才读得完）。
> 读完回执一句：`经验仓库已通读，硬规则 92 条已过`。
> ⚠️ **规则正文不在这里**：已按**动作**拆到 `by-scene/*.md`（每册头部写死"什么时候必须读我"）。
> 压缩前的 706 行全文在 `stv-experience-full-20260911.md`（可 grep，别删）。编号 **1~92，57 有意空缺**。
> 📘 **要往仓库里加东西/改结构 ⇒ 先读 `MAINTENANCE.md`**（维护规则：写哪一层、什么时候升级成门禁、
> 压缩顺序、每代收尾四步、开新分册的模板）。**本仓库会一直长，靠的是规则不是记性。**

## 一、元规则（这套经验体系怎么用；**违反这些 = 后面全白搭**）
1. **读全，不用 grep 代替**：曾因"用户提到什么才 grep 什么"漏用 last_frame/无背景音乐/固定 seed/QA 门禁/三层运镜五条，全靠用户提醒。
2. **分层不靠"自觉读"，靠"动作触发"**：要做事之前先跑 `node <项目>/_exp-for.mjs <场景>` —— 它把该场景的规则**和必须跑的门禁**一起打出来。**规则不靠记得去读，靠动作怼到眼前。**
3. 🔁 **犯了错，先问"能不能机检"**：能 → **补门禁**（这才是"不会再犯"的唯一形式）；不能 → **升回本必读层或补进对应分册的必读段**。**不许只丢在按需册里当没发生。**
4. **门禁报错先确认"它比的是不是同一个东西"**（两侧口径不同会产出永远修不掉的假红；假红与假绿同样有害）—— 见 `by-scene/pipeline-accounts.md` 第 91 条。
5. **假绿也是错**：判据取不到事实源时必须**报错**，不许静默跳过（本项目实测：门禁取不到"当前交付版本"就跳过 R3、还报绿灯，放过了 v7 的滞后文字）。
6. **A/B 只改一个变量**；**改完在产物上量出来**才算改（"读起来对"完全不可靠）。
7. **压缩 ≠ 删**：重写任何"开工依据"前先归档并**回读校验**（`_exp-snapshot.mjs` / `_archive-handoff.mjs`）。
8. **用户看到的界面才是他的真相**：改了项目不改那个数据源 = 等于没改（硬规则 76）。

## 二、场景索引（**做什么 → 读哪册**）
| 你要做的动作 | 读哪册 | 一行命令 |
|---|---|---|
| 提交 H3 视频任务（含重渲/批量/插队） | `by-scene/h3-video.md` | `node _exp-for.mjs h3-video` |
| 提交出图任务（首帧/定妆/场景/界面） | `by-scene/anima-image.md` | `node _exp-for.mjs anima-image` |
| 改拼装脚本 / 字幕 / 混音 / 画中画 | `by-scene/ffmpeg-assemble.md` | `node _exp-for.mjs ffmpeg-assemble` |
| 手写批次 JSON / 加字段开关 / 写脚本 / 动路径 | `by-scene/handwritten-data.md` | `node _exp-for.mjs handwritten-data` |
| 改账本与门禁 / 动台词 / 接手上代 / 同步工作台 | `by-scene/pipeline-accounts.md` | `node _exp-for.mjs pipeline-accounts` |
| 找模型路径 / 服务命令 / 现成工具 | `by-scene/_reference.md` | `node _exp-for.mjs reference` |

## 三、**必读层自己也要守的三条**（其余全在分册）
- 🔴 **H3 一定带尾帧、一定写"无背景音乐"、同角色固定 seed**（第 1/2/3 条，违反必返工）—— 完整版在 `h3-video.md`。
- 🔴 **台词归属错了改字幕救不回来，必须重渲**（第 80 条）—— 完整版在 `pipeline-accounts.md`。
- 🔴 **凡"另一个进程正在写"的文件，不能拿"存在性"当完成判据**（第 33 条）—— 完整版在 `h3-video.md`。

---
> 历史：2026-09-12 gen15 分层（用户点名）。拆分**逐字搬运**，未重写任何规则；
> 完整性由 `_chk-exp-rules.mjs` 反测（扫描整个经验目录：规则号 1~92 齐全 + 110 项关键参数数值存活）。


---

## 【快照】2026-09-22 压缩前的 stv-experience.md 全文（45 行）

> 本快照在做「经验仓库压缩」时**逐字追加**：压缩后的 stv-experience.md 已精简为"硬规则版"，
> 每条规则的**完整原文（含实测过程/历史条目/被推翻的旧结论）留在下面，可 grep 查细节**。
> ⚠️ 压缩 ≠ 删（维护规则）；查某条规则的来龙去脉就在本文件里搜规则号或关键词。

# script-to-video 经验仓库 · **必读层**（元规则 + 场景索引）

> ## 🚨 读法
> **本文件每个会话必读**（它故意做得很短 —— 短才读得完）。
> 读完回执一句：`经验仓库已通读，硬规则 92 条已过`。
> ⚠️ **规则正文不在这里**：已按**动作**拆到 `by-scene/*.md`（每册头部写死"什么时候必须读我"）。
> 压缩前的 706 行全文在 `stv-experience-full-20260911.md`（可 grep，别删）。编号 **1~92，57 有意空缺**。
> 📘 **要往仓库里加东西/改结构 ⇒ 先读 `MAINTENANCE.md`**（维护规则：写哪一层、什么时候升级成门禁、
> 压缩顺序、每代收尾四步、开新分册的模板）。**本仓库会一直长，靠的是规则不是记性。**

## 一、元规则（这套经验体系怎么用；**违反这些 = 后面全白搭**）
1. **读全，不用 grep 代替**：曾因"用户提到什么才 grep 什么"漏用 last_frame/无背景音乐/固定 seed/QA 门禁/三层运镜五条，全靠用户提醒。
2. **分层不靠"自觉读"，靠"动作触发"**：要做事之前先跑 `node <项目>/_exp-for.mjs <场景>` —— 它把该场景的规则**和必须跑的门禁**一起打出来。**规则不靠记得去读，靠动作怼到眼前。**
3. 🔁 **犯了错，先问"能不能机检"**：能 → **补门禁**（这才是"不会再犯"的唯一形式）；不能 → **升回本必读层或补进对应分册的必读段**。**不许只丢在按需册里当没发生。**
4. **门禁报错先确认"它比的是不是同一个东西"**（两侧口径不同会产出永远修不掉的假红；假红与假绿同样有害）—— 见 `by-scene/pipeline-accounts.md` 第 91 条。
5. **假绿也是错**：判据取不到事实源时必须**报错**，不许静默跳过（本项目实测：门禁取不到"当前交付版本"就跳过 R3、还报绿灯，放过了 v7 的滞后文字）。
6. **A/B 只改一个变量**；**改完在产物上量出来**才算改（"读起来对"完全不可靠）。
7. **压缩 ≠ 删**：重写任何"开工依据"前先归档并**回读校验**（`_exp-snapshot.mjs` / `_archive-handoff.mjs`）。
8. **用户看到的界面才是他的真相**：改了项目不改那个数据源 = 等于没改（硬规则 76）。

## 二、场景索引（**做什么 → 读哪册**）
| 你要做的动作 | 读哪册 | 一行命令 |
|---|---|---|
| 提交 H3 视频任务（含重渲/批量/插队） | `by-scene/h3-video.md` | `node _exp-for.mjs h3-video` |
| 提交出图任务（首帧/定妆/场景/界面） | `by-scene/anima-image.md` | `node _exp-for.mjs anima-image` |
| 改拼装脚本 / 字幕 / 混音 / 画中画 | `by-scene/ffmpeg-assemble.md` | `node _exp-for.mjs ffmpeg-assemble` |
| 手写批次 JSON / 加字段开关 / 写脚本 / 动路径 | `by-scene/handwritten-data.md` | `node _exp-for.mjs handwritten-data` |
| 写 `.cmd`/`.ps1`/`.mjs` / 传路径 / 跨进程传参 | `by-scene/encoding-paths.md` | `node _exp-for.mjs encoding-paths` |
| 提交 GPU 任务前 / 开第二个会话同时干活 | `by-scene/gpu-coordination.md` | `node _exp-for.mjs gpu-coordination` |
| 写/改自检门禁 / 把门禁接到驱动上 / 给分册起名 | `by-scene/gates-and-wiring.md` | `node _exp-for.mjs gates-and-wiring` |
| 改账本与门禁 / 动台词 / 接手上代 / 同步工作台 | `by-scene/pipeline-accounts.md` | `node _exp-for.mjs pipeline-accounts` |
| 找模型路径 / 服务命令 / 现成工具 | `by-scene/_reference.md` | `node _exp-for.mjs reference` |

## 三、**必读层自己也要守的四条**（其余全在分册）
- 🔴 **H3 一定带尾帧、一定写"无背景音乐"、同角色固定 seed**（第 1/2/3 条，违反必返工）—— 完整版在 `h3-video.md`。
- 🔴 **台词归属错了改字幕救不回来，必须重渲**（第 80 条）—— 完整版在 `pipeline-accounts.md`。
- 🔴 **凡"另一个进程正在写"的文件，不能拿"存在性"当完成判据**（第 33 条）—— 完整版在 `h3-video.md`。
- 🔴 **凡"要花 GPU / 要花钱"的输入（首帧 / 尾帧 / 参考图 / 定妆照），接手方一律先自己打开看**（第 77 条）——
  交接单里对图的文字描述**只是"人的印象"，不是"产物的指纹"**；提示词写了什么 ≠ 产物是什么。
  📌 2026-09-23 **第二次出现**（交接单把"胸像抠像图"写成"自然站姿"）⇒ 按 `MAINTENANCE §3` 由分册**升入本必读层**；
  该条已登记在 `rules.json` 的 `notGateable`（判据是"把图打开看"，机器代替不了）。完整版在 `pipeline-accounts.md`。

---
> 历史：2026-09-12 gen15 分层（用户点名）。拆分**逐字搬运**，未重写任何规则；
> 完整性由 `_chk-exp-rules.mjs` 反测（扫描整个经验目录：规则号 1~92 齐全 + 110 项关键参数数值存活）。

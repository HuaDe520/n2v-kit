# 分册 · 视频生成（含 H3/Wan 原生音频与配音字幕）（script-to-video）

> ## 🚩 什么时候**必须**读我：要出视频 / 选生视频平台 / 写运动提示词 / 做配音与字幕
> **怎么保证不靠记性**：跑 `node <项目>/_skill-for.mjs video`
> 本场景相关门禁：`_chk-sync.py`（音画对轴）｜ `_chk-subtiming.py`（字幕）｜ `_music-probe.py`（幻觉BGM）
> ⚠️ 本册是从 `SKILL.md` **逐字搬运**的（不重写）；原版全文在同目录 `archive/SKILL-full-*.md`。

---

## 阶段 5：视频生成（文本 + 首尾帧）

### 5.1 平台选择

支持"首尾帧生视频"的平台优先：**可灵 AI（首尾帧）**、**海螺 AI（首尾帧）**、
Vidu、Runway（首尾帧）、PixVerse 等。不支持首尾帧的平台（如部分文生视频）降级为
"首帧 + 运动提示词"。

- **原生音频（🔊）平台优先**：若指令要求配音且可用平台含原生音频模型
  （可灵 3.0、即梦 Seedance 2.0、海螺 H3、Vidu Q3），优先选它们——视频直出
  对白+音效+口型同步，省掉后期配音合成（见 5.4）；平台无原生音频则走 edge-tts 配音。

- **本地模型（ComfyUI）生视频**：当"生视频平台"选本地模型时，用 ComfyUI 的
  **Wan I2V 首尾帧工作流**：提交首帧图 + 尾帧图 + 运动提示词 → `/prompt` → 轮询
  `/history` 取视频（或走工坊桥接 `POST /api/comfy/video`，见 4.2）。
  需要原生音频则用 **MiniMax H3**（仅首帧+运动提示词直出音画同步视频，见 5.4）。
  也可用 LTX-Video / SVD 等本地视频模型（按已装节点选择）。
  本地生成无需额度，但单镜需数分钟（GPU 推理），且生成期间 GPU 繁忙。
  竖屏参数建议 480x832（9:16），Wan length 49≈3 秒 / 81≈5 秒（16fps）；H3 默认 fps 24。

### 5.2 运动提示词写作规范

```
[角色模板] + [动作：谁 用什么方式 做什么，幅度/速度] + [镜头语言] + [结果状态] + [风格] + [时长]
示例：
沈砚(…模板…) 从窗边缓步走向门口，步伐由慢转快，风衣下摆摆动；
镜头缓慢推近至面部特写，眼神由平静转为坚定；室内晨光不变；
cinematic, film grain, 5 seconds
```

要点：一个镜头一个主动作；运动动词具体（走/跑/转身/抬手/风吹动/光影移动）；
速度形容词明确（缓缓/猛地/匀速）；镜头与主体运动分开描述。

### 5.3 调用与收集

- API：按平台接口上传 `SHOT-01-first.png` + `SHOT-01-last.png` + 运动提示词，
  轮询任务直到完成，下载 `SHOT-01.mp4`。
- 网页：创作页选"图生视频/首尾帧"，分别上传两帧，粘贴运动提示词，生成后下载。
  **优先用工坊轻量浏览器桥**（`/api/browser/*`，见 4.3 网页操作节，无需 Orca）；
  CDP 桥不可用才退回 computer 工具/Orca。
  同样遵守「成本控制与省 token 约定」：快照精简、长流程丢子代理。
- 生成失败/被拦截时：检查提示词是否命中平台敏感词（回阶段 1 再改写），
  或降低运动幅度，重试同一提示词（平台偶发失败）。

### 5.4 配音与字幕（可选，按指令里的"配音/字幕"设置执行）

**先判断渠道是否支持原生音频**（指令的"调用方式"或平台会标明）：
- **支持原生音频的平台**（可灵 3.0 / 即梦 Seedance 2.0 / 海螺 H3 / Vidu Q3 / **本地 MiniMax H3** 等，带 🔊 标记）：
  **视频生成时直接出声音**（对白+音效+口型同步）。做法：
  - 把对白文本、**角色音色描述串**、环境音效描述**写进视频提示词**（与画面提示词并列）；
  - **音线一致（跨镜同角色同音色）**：按指令"角色音色表"为每角色固定一段音色描述串
    （如 `低沉磁性男声，语速慢，带沙哑`），**全部镜头逐字复用**；同角色镜头固定同一 seed；
  - **参考音频音色迁移（最稳，仅 LTX-2）**：角色卡给了参考音频路径的角色，生视频时把该音频作为
    音色参考传入（本地 LTX-2 走工坊桥接 `POST /api/comfy/video` 的 `refAudio` 参数，
    内部用 `LTXVReferenceAudio` 迁移说话人身份），保证该角色所有镜头音线一致；
    ⚠️ **H3 暂未接入参考音频**——音色一致性用「音色描述串逐字复用 + 固定 seed」实现；
  - 生成后**检查视频自带音轨**（ffmpeg 探测 `-i` 有 audio stream 即确认）；
  - **跳过 edge-tts 合成与 ffmpeg 音画合成**，字幕仍照常生成/烧录；
  - 若视频未带音轨（平台实际没开），降级回"需配音"路径。
- **需配音的渠道**（本地 Wan/SDXL、无原生音频的云端平台）：走下面的 edge-tts 流程。

**本地 MiniMax H3 原生音画同步工作流要点（工坊 `/api/comfy/video` 传 `model=minimax_h3...` 已内置）：**
- 四件齐才能跑：`diffusion_models/minimax_h3_fl2va_pruned_fp8_scaled.safetensors`(20.96G)
  + `text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors`(15.69G)
  + `vae/minimax_h3_video_vae_fp16.safetensors`(5.2G) + `vae/minimax_h3_audio_vae_fp32.safetensors`(0.6G) ≈ 42G。
  大文件可放 C 盘 extra 路径（`extra_model_paths.yaml`），工坊模型清单跨盘扫描自动收录。
- 工作流：UNETLoader(fl2va fp8) → CLIPLoader(type=minimax) → VAELoader(视频/音频双 VAE) →
  MiniMaxH3ImageToVideo(首帧+运动提示词) → RandomNoise + BasicScheduler(simple, 20步) +
  KSamplerSelect(res_multistep) + BasicGuider + SamplerCustomAdvanced → VAEDecode + VAEDecodeAudio
  → CreateVideo(fps 24, audio)——**仅首帧、无需尾帧**，对白/音效/口型原生同步；
  请求 timeoutMs 1200000。
- 参数：竖屏 480x832；fps 24（H3 建议）；length 121+ 仍在实测中；steps 20。
- 模型就绪检测：工坊 `/api/comfy/status` 的 `h3` 字段（四件齐全才 true，含 extra 路径）；
  `audioCapable` = H3 四件齐 或 LTX-2 五件齐。
- **LTX-2（已废弃，仅大磁盘机器可选装）**：本机已删（恢复需重下 ~33GB）；分享安装器仍保留
  `-LTX2` 选项。旧工作流要点：五件齐（fp4 主干 14.5G + gemma fp8 13.2G + connector 2.9G +
  视频/音频 VAE 2.7G）；**KSampler 不收 sigmas 参数（TypeError）**，必须用
  `SamplerCustom + KSamplerSelect(euler) + LTXVScheduler`；音视频 latent 用 `LTXVConcatAVLatent`
  合并、采样后 `LTXVSeparateAVLatent` 拆分，`CreateVideo` 的 `audio` 输入合成音轨；
  ⚠️ `LTXVAudioVAELoader` 从 `checkpoints/` 目录读音频 VAE（不是 vae/ 目录）；
  就绪检测看 `/api/comfy/status` 的 `ltx2` 字段。

- **配音（优先走工坊本地服务）**：调
  `POST http://127.0.0.1:8899/api/tts`，body `{ text, voice, outName }`，
  返回 `{ ok, path, url }`（mp3）。服务在无沙箱侧运行 edge-tts，绕开工具沙箱的网络限制。
  - **不同角色不同语音**：按指令里的"配音角色表"逐角色分配音色
    （如少年→`zh-CN-YunxiNeural`、少女→`zh-CN-XiaoxiaoNeural`、旁白→`zh-CN-YunxiNeural`）；
    每个镜头的对白按说话角色选用对应 voice 逐条合成，输出 `audio/SHOT-XX-角色.mp3`。
  - 常用 voice：中文女声 `zh-CN-XiaoxiaoNeural`、中文男声 `zh-CN-YunxiNeural`、
    英文女声 `en-US-JennyNeural`；角色音色映射缺失时用默认女声。
  - 拿到 mp3 后复制到 `output/<项目名>/audio/`。
  - 若本地服务未启动（连不上 8899），改用直接命令
    `python -m edge_tts --voice ... --text "..." --write-media SHOT-01.mp3`。
- **字幕**：按对白/旁白生成 `SHOT-01.srt`（时间轴对齐镜头时长）。
- **合成**：用本机 ffmpeg 把音频与字幕烧录/合入视频
  （`D:\dsh\ffmpeg\ffmpeg-9.0.1-essentials_build\bin\ffmpeg.exe`，
  PATH 里可能也有 `ffmpeg`；当前 Harness 进程 PATH 可能陈旧，优先绝对路径）：
  `ffmpeg -i SHOT-01.mp4 -i SHOT-01.mp3 -c:v copy -c:a aac -vf subtitles=SHOT-01.srt out.mp4`。
  ffmpeg 不可用时：交付视频 + 音频 + srt 三件套，并告知用户可用 ffmpeg 一键合成。
- edge-tts/ffmpeg 缺失时，先提示用户（`pip install edge-tts` / 装 ffmpeg），
  用户不装则跳过该步，不阻塞交付。

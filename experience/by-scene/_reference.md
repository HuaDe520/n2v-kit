# 参考分册 · 模型 / 环境 / 本机工具

> 🚩 什么时候读我：**要找模型路径、服务启动命令、现成工具之前**。
> 跑 `node <项目>/_exp-for.mjs reference` 可直接打印本册。

---

## 十七、模型 / 链路（查表用）

- **生图 = Anima base v1.0**（2D 动漫/国漫风）：`UNETLoader + CLIPLoader(qwen, stable_diffusion) + VAELoader(qwen_image_vae)`；官方参数 `er_sde`/`simple`；提示词用 Danbooru tag + 自然语言。⚠️ Anima 是 **NVIDIA Cosmos-Predict2-2B DiT**，**不支持参考图**（无 `reference_latents`）⇒ 角色一致性三条正路：AnimaRefLora（**285s/张**，无 latent 输入故**不能 inpaint**）/ Native Reference V4（需 **4.3G** 专用 checkpoint）/ LLLite ControlNet（pose/depth/lineart/inpainting）。
- **生视频 = MiniMax H3**（原生音画同步）：四件 = `minimax_h3_fl2va_pruned_fp8_scaled`(**20.96G**) + `qwen3vl_32b_minimax_h3_nvfp4_awq`(**15.69G**) + 视频 VAE(**5.2G**) + 音频 VAE(**0.6G**) ≈ **42G**；**中文提示词为主**。
- **本机模型布局（2026-09-11 清理后，必读，勿再找已删的）**：**已经删掉** `D:\dsh\models\` 整个目录（**23.36 GB**：Wan 2.2 5B fp16 9.31 + SDXL base 1.0 6.46 + umt5_xxl fp8 6.27 + Wan VAE 1.31；删除依据＝全盘 grep **无任何脚本/工作流引用**）。**现行两处模型根**：`D:\dsh\ComfyUI\models`（**56 GB**，Anima / H3 / LLLite / anima_reflora 在这）+ **`C:\dsh\ComfyUI-models`（39.5 GB，由 `extra_model_paths.yaml` 挂载）** ⇒ **找模型要同时看这两处**。
- **提示词语言随模型走**：SDXL / FLUX 系 **英文**；Wan / LTX-2 / H3 **中文**。

## 十八、环境（DSH 重启会带走全部服务，第一件事探活）

- ComfyUI（带 SageAttention 加速）：`& 'D:\dsh\comfy-restart-accel.ps1'`（~**8s** READY；日志 `comfy-err.log` 有 `Using sage attention`）。
- 工坊 **8899**：`$env:STV_OUTPUT_ROOT='D:\dsh\output'; node D:\dsh\script-to-video-ui\stv-server.mjs`
- 工作台 **8898**：`node C:\Users\Administrator\.agents\skills\novel-to-video\tools\serve-workbench.mjs D:\dsh\n2v-projects 8898`
  ⚠️ 要**活过 DSH 重启**就用逃逸启动：`& 'D:\dsh\script-to-video-ui\start-workbench-escaped.ps1'`（WMI 创建，见规则 38）。
- ⚠️ harness 的 shell 里 `pwsh` 不在 PATH → 用 `&` 调用；`Get-NetTCPConnection` 可能静默返回空，用 `Test-NetConnection`。

## 十九、本机工具（已有，别重造）

| 用途 | 工具 |
|---|---|
| 出视频（单条 / 批量） | `_stv-vid.mjs` / `_vid-batch.mjs`（`node:http` 直连、**带阻断式预检**；⚠️ `VID_TIMEOUT_S=10800`） |
| 出首帧（LLLite inpaint） | `_lllite-inpaint.mjs`（支持逐镜 sceneImage / negative_extra） |
| 尾帧（推镜类自动生成） | `_make-lastframes.py`（用 ComfyUI venv 的 python 跑；`cx/cy` 定裁切中心） |
| 批量出图 | `_stv-img-batch.mjs`（`node:http`、`IMG_TIMEOUT_S` 默认 7200s、**缺参考图=阻断不提交**） |
| 画面客观度量 | `_diff-bbox.mjs` / `_qa-face-bbox.py`（脸数/位置/占屏高）/ `_qa-frames.py`（门禁：背景区 ≤8、人物区 ≥25）/ `_qa-person.py` / `_qa-identity.py`（CCIP） |
| 遮罩合身度 / 光晕体检 | `_mask-fit.mjs`（羽化带占比 **<1%**）/ `_halo-probe.mjs`（分带 Δ + ASCII 差值图）/ `_composite.mjs`（按遮罩贴回场景） |
| 音频抽检 | `_whisper-check.py`（**用 `C:\Python314\python.exe` 跑**，venv 里没 faster_whisper）/ `_music-probe.py`（五判据配乐检测）/ `_chk-subtiming.py`（字幕对轴门禁，⚠️ 内含**手抄 `ORDER`**） |
| **看 / 读视频（下载+转写+抓帧）** | **`n2v_video` 工具**（优先；action=read/transcript/frames/probe/list）/ CLI 兜底 `C:\Python314\python.exe D:\dsh\n2v-kit\tools\video\videoread.py`；产物在 `D:\dsh\video-reads\<id>\`；⚠️ B 站 AI 字幕会串台，工具已做覆盖度校验（不可信回退 whisper） |
| 零依赖 PNG 工具链 | `_png.mjs`（解码/编码/羽化）—— 沙箱禁 python 时的备份路径 |
| 火眼金睛 | `read_image`（会话模型已支持直接看图）+ `vision-skills` 技能 |

## 二十、详细实测数据（按需查存档）

以下内容已下沉到 **`stv-experience-full-20260911.md`**（现 **166KB**，可用 grep 查细节）：
本地模型链路与安装、Wan/LTX-2 参数、分享包安装器、工坊 H3 模板与模型清单实现、PhotoMaker 补丁、
FLUX/SDXL 选型、确认面板 v16~v21 与 PAGE_HTML 模板字符串坑、B 站/whisper 工具链细节、
Anima cfg5/euler 历史条目、多图垫图三模式实测、RefLora 依赖地狱全链、下载通道与 PyPI 镜像、
客观度量（背景保真度排序 116.26→3.01）、虚化模拟光照陷阱、自动交接 UTF-8 陷阱、模型清理规范。

**2026-09-12 gen15 压缩快照**：本次压缩前的 **706 行全文已逐字追加**到该存档
（见文件尾 `## 【快照】2026-09-12 压缩前的 stv-experience.md 全文（706 行）`）——
要查某条规则的**来龙去脉 / 实测数字 / 被推翻的旧结论**，去那里搜规则号或关键词。

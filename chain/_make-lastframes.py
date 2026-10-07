#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""为「推镜类」镜头自动生成尾帧（last_frame）——落实经验仓库 L122「任何 H3 视频必须带 last_frame」。

原理：推近/推远这类**纯运镜**镜头，尾帧在几何上就是首帧的一个**居中于主体的裁切+放大**，
不需要重新生成模型图。脚本按给定的主体中心与缩放倍率裁切再缩放回原画幅。

对「人物动作改变」的镜头（起身/坐起/蜷缩）本脚本不适用——那类必须重新生成尾帧。

用法（用 ComfyUI venv 的 python，它带 PIL）：
  D:\\dsh\\ComfyUI\\venv\\Scripts\\python.exe _make-lastframes.py <任务json>
任务 json：[{ "src": "首帧.png", "dst": "尾帧.png", "cx": 0.25, "cy": 0.5, "zoom": 1.18 }]
  cx/cy 是**主体中心占画幅的比例**（0~1），zoom 是放大倍率（1.1~1.3 常见）。
"""
import json
import sys
from PIL import Image

job_file = sys.argv[1]
# ⚠️ `encoding="utf-8-sig"` 不是可选的美化（2026-09-12 gen9 亲踩）：
#    Windows PowerShell 的 `Set-Content -Encoding UTF8` 会写 **BOM**，
#    而普通 `encoding="utf-8"` 读 BOM 会直接抛
#    `JSONDecodeError: Unexpected UTF-8 BOM` → **尾帧静默没生成**，
#    而下游 `_vid-batch.mjs` 的预检只把它记成"提示项（不阻断）" →
#    **H3 在缺尾帧的情况下照跑**（违反硬规则 1，且当场看不出来）。
#    教训同源：凡"用 shell 写 JSON、用脚本读 JSON"的链路，读取端一律用 utf-8-sig。
jobs = json.load(open(job_file, encoding="utf-8-sig"))
for j in jobs:
    im = Image.open(j["src"]).convert("RGB")
    W, H = im.size
    zoom = float(j.get("zoom", 1.18))
    cw, ch = int(W / zoom), int(H / zoom)
    cx = int(float(j.get("cx", 0.5)) * W - cw / 2)
    cy = int(float(j.get("cy", 0.5)) * H - ch / 2)
    cx = max(0, min(W - cw, cx))
    cy = max(0, min(H - ch, cy))
    out = im.crop((cx, cy, cx + cw, cy + ch)).resize((W, H), Image.LANCZOS)
    out.save(j["dst"])
    print(f"OK {j['dst']}  crop=({cx},{cy},{cw}x{ch}) zoom={zoom}")
print("DONE", len(jobs))

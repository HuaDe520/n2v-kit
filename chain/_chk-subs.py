# -*- coding: utf-8 -*-
"""抽查成片里四种字幕版式的实际效果，位置取自 _ep01-assemble.mjs 的 cues"""
import os
import subprocess
from PIL import Image, ImageDraw, ImageFont

ROOT = r"D:\dsh\n2v-projects\高武万族我在模拟中飞升未来"
QA = os.path.join(ROOT, "_qa-clips")
FULL = os.path.join(ROOT, "videos", "ep01", "EP01-full.mp4")

# (标签, 取帧秒, 期望版式)
PICKS = [
    ("系统【】P010 转场", 67.0, "system 亮古铜金"),
    ("系统 P006 主界面", 43.0, "system"),
    ("旁白 P013 族群", 94.0, "narration 衬线暖白"),
    ("对白 P005 十六年", 34.0, "dialog 衬线白字"),
    ("对白 P014 双关", 100.0, "dialog"),
    ("注释 P015 结算", 108.0, "system"),
]

ims = []
for i, (label, t, style) in enumerate(PICKS):
    out = os.path.join(QA, f"_chk{i}.png")
    subprocess.run(["ffmpeg", "-hide_banner", "-v", "error", "-y", "-ss", str(t),
                    "-i", FULL, "-frames:v", "1", "-update", "1", out], check=False)
    if os.path.exists(out):
        ims.append((f"{label}  (t={t}s, {style})", out))
    else:
        print("抽帧失败", label)

sc = 0.62
W, H = 1216, 672
cw, ch = int(W * sc), int(H * sc)
canvas = Image.new("RGB", (cw, (ch + 30) * len(ims) + 10), (250, 249, 246))
d = ImageDraw.Draw(canvas)
try:
    f = ImageFont.truetype(r"D:\dsh\fonts\NotoSansSC-Regular.ttf", 21)
except Exception:
    f = ImageFont.load_default()
y = 5
for label, p in ims:
    canvas.paste(Image.open(p).convert("RGB").resize((cw, ch), Image.LANCZOS), (0, y))
    d.text((6, y + ch + 2), label, fill=(20, 20, 20), font=f)
    y += ch + 30
out = os.path.join(QA, "subtitle-check-full.png")
canvas.save(out)
print("OK ->", out, canvas.size)

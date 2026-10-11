# -*- coding: utf-8 -*-
# _mk-hud-preview.py —— 预览页：调用 _compose-hud-ep02.py 的**同一套算法**（不另写一份，避免两份实现漂移），
# 产出 左=原图 / 右=叠 HUD 的对照页。真落仓要跑 _compose-hud-ep02.py --apply。
import os
import sys
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from importlib import import_module
_c = import_module("_compose-hud-ep02") if False else None  # 文件名带连字符，无法 import，改用 exec

D = os.path.dirname(os.path.abspath(__file__))

# 复用 _compose-hud-ep02.py 里的 compose()（逐字同一套实现）
ns = {}
with open(os.path.join(D, "_compose-hud-ep02.py"), encoding="utf-8") as f:
    src = f.read()
# 只取函数与常量定义，不执行 main()
src = src.split("def main()")[0]
exec(compile(src, "_compose-hud-ep02.py", "exec"), ns)
compose = ns["compose"]
JOBS = ns["JOBS"]
FD = ns["FD"]
HUD_A = ns["HUD_A"]
OUT = ns["OUT"]
os.makedirs(OUT, exist_ok=True)

for base_name, hud_name, out_name in JOBS:
    base = Image.open(os.path.join(FD, base_name)).convert("RGB")
    hud = Image.open(os.path.join(HUD_A, hud_name))
    merged = compose(base, hud)
    merged.save(os.path.join(OUT, out_name))
    print("composed", base_name)

TW, TH, LAB = 620, 343, 34
rows = len(JOBS)
W, H = TW * 2, (TH + LAB) * rows
sheet = Image.new("RGB", (W, H), (18, 18, 20))
d = ImageDraw.Draw(sheet)
try:
    font = ImageFont.truetype("D:/dsh/fonts/NotoSansSC-Regular.ttf", 22)
except Exception:
    font = ImageFont.load_default()

for i, (base_name, hud_name, out_name) in enumerate(JOBS):
    y = i * (TH + LAB)
    for c, (lab, p) in enumerate([("原图 " + base_name, os.path.join(FD, base_name)),
                                  ("叠 HUD " + hud_name, os.path.join(OUT, out_name))]):
        x = c * TW
        d.rectangle([x, y, x + TW - 4, y + LAB - 2], fill=(40, 40, 46))
        d.text((x + 10, y + 6), lab, fill=(255, 220, 140), font=font)
        if os.path.exists(p):
            im = Image.open(p).convert("RGB")
            im.thumbnail((TW - 8, TH - 8), Image.LANCZOS)
            sheet.paste(im, (x + 4, y + LAB + 4))

out = os.path.join(D, "_qa-clips", "ep02-hud-compose-preview.png")
sheet.save(out)
print("OK", out, sheet.size)

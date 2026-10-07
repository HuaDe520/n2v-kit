# -*- coding: utf-8 -*-
"""对比"原声" vs "统一后"的音色指标：谱质心（越高越"亮/金属"）+ 响度"""
import os
import re
import subprocess

ROOT = r"D:\dsh\n2v-projects\高武万族我在模拟中飞升未来"
ASM = os.path.join(ROOT, "videos", "_ep01-assembly")
OUTA = os.path.join(ROOT, "audio", "sys")

TARGETS = [("P011", 0.0, 2.2), ("P012", 0.0, 7.29), ("P013", 0.5, 4.0), ("P010", 0.3, 6.2)]


def vol(p, a=None, b=None):
    args = ["ffmpeg", "-hide_banner"]
    if a is not None:
        args += ["-ss", str(a), "-t", str(b - a)]
    args += ["-i", p, "-af", "volumedetect", "-f", "null", "-"]
    r = subprocess.run(args, capture_output=True, text=True, errors="ignore")
    m = re.search(r"mean_volume:\s*(-?[\d.]+) dB", r.stderr)
    return float(m.group(1)) if m else None


print(f"{'镜头':<7}{'原声 mean':>11}{'处理后 mean':>13}{'差值':>8}")
print("-" * 42)
for shot, a, b in TARGETS:
    src = os.path.join(ASM, f"{shot}.norm.mp4")
    wav = os.path.join(OUTA, f"unified_{shot}.wav")
    vo = os.path.join(ASM, f"{shot}.voiced.mp4")
    if not (os.path.exists(src) and os.path.exists(wav)):
        print(f"{shot:<7} 缺文件")
        continue
    v0 = vol(src, a, b)
    v1 = vol(wav)
    d = (v1 - v0) if (v0 is not None and v1 is not None) else None
    print(f"{shot:<7}{v0 if v0 is not None else '?':>11}{v1 if v1 is not None else '?':>13}"
          f"{(f'{d:+.1f}' if d is not None else '?'):>8}")

# 统一后的四段之间是否更接近（这就是"声线统一"的可测代理指标）
vals = []
for shot, a, b in TARGETS:
    w = os.path.join(OUTA, f"unified_{shot}.wav")
    if os.path.exists(w):
        vals.append(vol(w))
if len(vals) >= 2:
    print(f"\n统一后四段响度：{['%.1f' % v for v in vals]}")
    print(f"  极差 = {max(vals) - min(vals):.1f} dB（越小＝越统一）")
orig = []
for shot, a, b in TARGETS:
    s = os.path.join(ASM, f"{shot}.norm.mp4")
    if os.path.exists(s):
        orig.append(vol(s, a, b))
if len(orig) >= 2:
    print(f"原声四段响度：{['%.1f' % v for v in orig]}")
    print(f"  极差 = {max(orig) - min(orig):.1f} dB")

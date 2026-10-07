# -*- coding: utf-8 -*-
"""验证旁白是否真的混进了成片：对比各镜的音频响度（有旁白应显著高于原静帧）"""
import os
import re
import subprocess

ROOT = r"D:\dsh\n2v-projects\高武万族我在模拟中飞升未来"
FULL = os.path.join(ROOT, "videos", "ep01", "EP01-full.mp4")

# 时间轴（取自拼装输出）：P001 0~14s / P002 14~18.5s / P007 ~? 需要按实际算
PICKS = [
    ("P001 世界观旁白", 2, 10),
    ("P002 承接旁白", 15, 18),
    ("P003 内心独白(原地)", 20, 24),
    ("P007 规则旁白", 55, 62),
    ("P017 购买记忆旁白", 130, 137),
    ("P014 双关对白(原声)", 112, 118),
]


def mean_vol(a, b):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-ss", str(a), "-t", str(b - a),
                        "-i", FULL, "-af", "volumedetect", "-f", "null", "-"],
                       capture_output=True, text=True, errors="ignore")
    m = re.search(r"mean_volume:\s*(-?[\d.]+) dB", r.stderr)
    p = re.search(r"max_volume:\s*(-?[\d.]+) dB", r.stderr)
    return (float(m.group(1)) if m else None, float(p.group(1)) if p else None)


print(f"{'片段':<26}{'mean dB':>10}{'peak dB':>10}")
print("-" * 46)
for label, a, b in PICKS:
    m, p = mean_vol(a, b)
    tag = ""
    if m is not None and "旁白" in label:
        tag = "  ✅有声音" if m > -45 else "  ❌几乎静音"
    print(f"{label:<26}{m if m is not None else '?':>10}{p if p is not None else '?':>10}{tag}")

# 全片静音段（确认没有 BGM 垫底）
r = subprocess.run(["ffmpeg", "-hide_banner", "-i", FULL, "-af",
                    "silencedetect=noise=-45dB:d=0.4", "-f", "null", "-"],
                   capture_output=True, text=True, errors="ignore")
n = len(re.findall(r"silence_start", r.stderr))
print(f"\n全片真静音段数（noise=-45dB, d>0.4s）: {n}")
print("（有静音段 = 没有 BGM 垫底，符合用户要求）")

# -*- coding: utf-8 -*-
"""查每段的 音频时长 vs 视频时长（音轨比画面短 = 后面几段音画错位）"""
import json
import os
import subprocess

ROOT = r"D:\dsh\n2v-projects\高武万族我在模拟中飞升未来"
ASM = os.path.join(ROOT, "videos", "_ep01-assembly")
FULL = os.path.join(ROOT, "videos", "ep01", "EP01-full.mp4")
SHOTS = ['P001', 'P002', 'P001b', 'P003', 'P004', 'P005', 'P006', 'P007', 'P008',
         'P009', 'P010', 'P011', 'P012', 'P013', 'P014', 'P015', 'P016', 'P017', 'P018']


def streams(p):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                        "stream=codec_type,duration,start_time,nb_frames",
                        "-of", "json", p], capture_output=True, text=True, errors="ignore")
    try:
        j = json.loads(r.stdout)
    except Exception:
        return None, None, None, None
    v = a = None
    for s in j.get("streams", []):
        if s.get("codec_type") == "video":
            v = s
        elif s.get("codec_type") == "audio":
            a = s
    return v, a, j.get("format", {}), r.stdout


print(f"{'镜':<7}{'视频时长':>10}{'音频时长':>10}{'音-视':>9}   判定")
print("-" * 56)
bad = []
for s in SHOTS:
    p = os.path.join(ASM, f"{s}.norm.mp4")
    if not os.path.exists(p):
        continue
    v, a, fmt, _ = streams(p)
    if not v or not a:
        print(f"{s:<7}  ⚠️ 缺流 v={bool(v)} a={bool(a)}")
        continue
    vd = float(v.get("duration") or fmt.get("duration") or 0)
    ad = float(a.get("duration") or fmt.get("duration") or 0)
    diff = ad - vd
    flag = ""
    if abs(diff) > 0.10:
        flag = "  ❌ 音轨长度不符"
        bad.append(s)
    print(f"{s:<7}{vd:>10.3f}{ad:>10.3f}{diff:>9.3f}{flag}")

print("\n=== 成片 ===")
v, a, fmt, raw = streams(FULL)
vd = float(v.get("duration") or 0)
ad = float(a.get("duration") or 0)
print(f"视频 {vd:.3f}s  音频 {ad:.3f}s  差 {ad - vd:+.3f}s")
print(f"video start_time={v.get('start_time')}  audio start_time={a.get('start_time')}")
if bad:
    print(f"\n音轨长度不符的镜: {', '.join(bad)}")

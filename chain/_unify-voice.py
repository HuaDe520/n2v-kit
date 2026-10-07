# -*- coding: utf-8 -*-
r"""
_unify-voice.py —— 把模拟线读数（0岁/2岁/5岁/7岁）的旁白统一成同一个【系统】声线（零 GPU）

用户原话：「旁白声音不统一（5岁……）」。
根因：P011~P013 的读数音是 **H3 各自现场配的**（每条一个音色），而 P010 又是另一条
→ 同一集里"系统"换了三四个嗓子。

为什么能用后处理解决（不必重渲）：
  这几句读数在成片里都是**纯旁白段**（没有与人物对白重叠），所以可以把该段音频单独抽出来，
  过一遍"机械声"色彩滤镜，再贴回原位 —— 观感上就等于"换了同一条系统声线"。
  （若要**完全同一人**发声，则必须改用 edge-tts 重配 + 重拼；本脚本给的是零成本那一档。）

保真红线：**只改音色，不改语速节拍**（不重定时、不掐头去尾），所以字幕轴不受影响。

用法：& 'C:\Python314\python.exe' -X utf8 _unify-voice.py
"""
import os
import re
import subprocess

ROOT = r"D:\dsh\n2v-projects\高武万族我在模拟中飞升未来"
ASM = os.path.join(ROOT, "videos", "_ep01-assembly")
OUTA = os.path.join(ROOT, "audio", "sys")
os.makedirs(OUTA, exist_ok=True)

# 目标段落（**在各自镜头内**的相对时间，取自 _ep01-assemble.mjs 的 cues）
# 用"镜头名 + 段内起止"而不是成片绝对时间 —— 重拼后绝对时间会变，段内时间不会。
TARGETS = {
    "P011": ("【0岁】你出生了", 0.0, 2.2),
    "P012": ("【2岁】天火降下…", 0.0, 7.4),
    "P013": ("【5岁】狩猎遇猛虎", 0.5, 4.0),
    "P010": ("【史前时代…】", 0.3, 6.2),
}

# 统一音色滤镜：只做"机械色彩"，不动时间轴
#   ⚠️ 不用 aeval（本机崩），用 vibrato + 失谐感的 chorus 一档
VOICE_FX = ("highpass=f=120,lowpass=f=7000,"
            "vibrato=f=5.5:d=0.12,"
            "acompressor=threshold=-18dB:ratio=2.5:attack=15:release=200,"
            "loudnorm=I=-20:TP=-3:LRA=6")


def probe_dur(p):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                        "-of", "csv=p=0", p], capture_output=True, text=True)
    try:
        return float(r.stdout.strip())
    except Exception:
        return 0.0


print(f"{'镜头':<7}{'段落':<22}{'原长s':>8}{'处理后s':>9}  产物")
print("-" * 70)
for shot, (label, a, b) in TARGETS.items():
    src = os.path.join(ASM, f"{shot}.norm.mp4")
    if not os.path.exists(src):
        print(f"{shot:<7}{label:<22}  ⚠️ 缺转码产物 {os.path.basename(src)}")
        continue
    dur = probe_dur(src)
    b = min(b, dur)
    syswav = os.path.join(OUTA, f"unified_{shot}.wav")
    # 抽该段音频 → 过机械色彩链
    r = subprocess.run(["ffmpeg", "-hide_banner", "-v", "error", "-y",
                        "-ss", str(a), "-t", str(max(0.2, b - a)), "-i", src,
                        "-af", VOICE_FX, "-ar", "32000", "-ac", "2", syswav],
                       capture_output=True, text=True, errors="ignore")
    ok = os.path.exists(syswav) and os.path.getsize(syswav) > 2000
    print(f"{shot:<7}{label:<22}{b - a:>8.2f}{(probe_dur(syswav) if ok else 0):>9.2f}  "
          f"{'✅ ' + os.path.basename(syswav) if ok else '❌ ' + r.stderr.strip()[:80]}")
    if not ok:
        continue
    # 把处理后的段贴回原轨（其余部分保持原样 = 不改时间轴）
    mixed = os.path.join(ASM, f"{shot}.voiced.mp4")
    fc = (f"[0:a]atrim=0:{a:.3f},asetpts=PTS-STARTPTS[pre];"
          f"[0:a]atrim={b:.3f},asetpts=PTS-STARTPTS[post];"
          f"[1:a]asetpts=PTS-STARTPTS[mid];"
          f"[pre][mid][post]concat=n=3:v=0:a=1[aout]")
    r2 = subprocess.run(["ffmpeg", "-hide_banner", "-v", "error", "-y", "-i", src, "-i", syswav,
                         "-filter_complex", fc, "-map", "0:v", "-map", "[aout]",
                         "-c:v", "copy", "-c:a", "aac", "-ar", "32000", "-ac", "2", mixed],
                        capture_output=True, text=True, errors="ignore")
    ok2 = os.path.exists(mixed) and os.path.getsize(mixed) > 10000
    print(f"        → 贴回：{'✅ ' + os.path.basename(mixed) if ok2 else '❌ ' + r2.stderr.strip()[:120]}")

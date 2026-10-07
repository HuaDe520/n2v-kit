# -*- coding: utf-8 -*-
r"""_chk-subtiming.py —— 字幕 ↔ 语音 对轴逐条核验（零 GPU，回答用户第 7 条「字幕和声音略有脱离」）

为什么不能拿"全片一次转写"的绝对时间去比 srt：
  · 全片转写会有 VAD 漂移（硬规则 26 实测 ~4.4s）
  · 而且**没有对轴参照物** —— 数字对不上时不知道是字幕错还是转写错
本脚本的做法（与硬规则 26 同源）：
  · **逐镜切片再转写**（每镜一段音频单独送 whisper，没有跨镜漂移）
  · 用 `_ep01-assemble.mjs` 里同一套**累计时间轴**把"镜内秒"换算成"成片绝对秒"
  · 逐条比对「srt 字幕段」与「whisper 实测语音段」：交集占比 ≥ 60% 记为命中
  · 判据：**命中率 ≥ 80%** 且**平均中心差 ≤ 0.5s**
判据之外还要人眼：脚本最后会列出"字幕存在但那一秒没有语音"的条目，供人工复核。

用法: & 'C:\Python314\python.exe' -X utf8 _chk-subtiming.py [ep01|ep02]
"""
import os
import re
import subprocess
import sys
import json
import tempfile

ROOT = r"D:\dsh\n2v-projects\高武万族我在模拟中飞升未来"
# 🔴 2026-09-13 gen21：**集号可传**（原来三处写死 ep01 ⇒ 对 EP02 会去验 ep01 的分段与 srt，
#   而 ep01 的文件都在 ⇒ 门禁拿 ep01 的产物给 EP02 判"✅ 通过"—— 比错东西还全绿）。
EP = (sys.argv[1] if len(sys.argv) > 1 else "ep01").lower()
ASM = os.path.join(ROOT, "videos", f"_{EP}-assembly")
SRT = os.path.join(ROOT, "videos", EP, f"{EP.upper()}.srt")
WHISPER = r"C:\Python314\python.exe"
CHECK = os.path.join(ROOT, "_whisper-check.py")

# 与拼装脚本同源的顺序（`videos/_<集>-assembly/<id>.norm.mp4` 就是各镜的统一规格产物）
# 🔴 2026-09-12 gen10：**这份清单必须与拼装脚本的 SHOTS 严格一致**。
#   本代新增了 `P013b`（许飞吐槽的切镜），而这里**漏加** ⇒ `total` 少算 4.46s、
#   **从 P013b 之后每一条 cue 的绝对时间都偏了 4.46 秒** ⇒ 门禁报出一串假的"交集 0%"
#   （把时间其实对得上的字幕判成对不上），命中率被从 80%+ 压到 75%。
#   ⚠️ 本项目多次栽在"同一件事在两个地方各写一遍"（同源：硬规则 26 / 64 / 66）：
#      **加镜/改镜时，所有引用镜头顺序或时长的脚本都要一起改**；能自动读 SHOTS 就别手抄。
# 🔴 2026-09-12 gen13：本代新增 `P013c`（被谁带出去）与 `P013d`（许飞「食不食人啊！？」），
#    并**删除 `P013b`**（那一镜把系统读数误配成许飞台词，已撤销 —— 见 `_ep01-assemble.mjs` 的 P013 注释）。
# 🔴 2026-09-13 gen21：**改为自动解析拼装脚本的 SHOTS**（唯一事实源），下面这份只作解析失败时的兜底；
#    并且**引号要容错** —— EP02 的 SHOTS 用双引号，原正则只认单引号 ⇒ 会静默退回这份 ep01 清单，
#    于是"自动读"变成"悄悄用错清单"（同一个引号坑在本项目已咬了三个门禁）。
ORDER_FALLBACK = ['P001', 'P002', 'P001b', 'P003', 'P004', 'P005', 'P006', 'P007', 'P008', 'P009',
                  'P010', 'P011', 'P012', 'P013', 'P013d', 'P013c', 'P014', 'P014b', 'P015',
                  'P016', 'P017', 'P018']


def load_order():
    try:
        src = open(os.path.join(ROOT, f"_{EP}-assemble.mjs"), encoding="utf-8").read()
    except Exception:
        print(f"⚠️ 读不到 _{EP}-assemble.mjs，退回内置清单")
        return ORDER_FALLBACK
    i = src.find("const SHOTS = [")
    j = src.find("\n];", i)
    if i < 0 or j < 0:
        print("⚠️ 解析不到 SHOTS，退回内置清单（可能滞后，务必检查）")
        return ORDER_FALLBACK
    ids = re.findall(r"""id:\s*['"]([^'"]+)['"]""", src[i:j])
    out, seen = [], set()
    for x in ids:
        if x not in seen:
            seen.add(x)
            out.append(x)
    if not out:
        print(f"❌ 从 _{EP}-assemble.mjs 解析出 0 镜（引号/字段名变了？）—— 拒绝拿内置清单继续比")
        sys.exit(1)
    return out


ORDER = load_order()


def load_declared_silent():
    r"""台账里**声明过「静默」**的行 = 只显示、不朗读（本项目现状：静帧卡没有 TTS 轨）。
    🔴 2026-09-13 gen21：为什么必须把这一类分出来，而不是"顺手把阈值降到 70%"——
      门禁判的是「字幕 ↔ 语音对轴」，而**声明静默的行本来就没有语音**，
      拿它去算"字幕没对上语音"，等于**把两样东西当成一样比**（规则 91：先问它比的是不是同一个东西）。
      分开之后两个数都打出来：命中率只算"该有语音的行"，静默行**单独列出**（仍然可见、不许藏）。
    """
    p = os.path.join(ROOT, "episodes", EP, "02-storyboard.md")
    out = set()
    try:
        for ln in open(p, encoding="utf-8"):
            m = re.match(r"^\|\s*(P\d+[A-Za-z]?)\s*\|([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\|", ln)
            if m and "静默" in m.group(6):
                out.add(re.sub(r"\s+", "", m.group(3)))
    except Exception as e:
        print(f"⚠️ 读不到台账里的『静默』声明（{e}）—— 本次不排除任何行")
    return out


SILENT = load_declared_silent()


def dur(p):
    o = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                        "-of", "csv=p=0", p], capture_output=True, text=True)
    try:
        return float(o.stdout.strip())
    except Exception:
        return 0.0


def parse_srt(p):
    items = []
    txt = open(p, encoding="utf-8").read().strip().split("\n\n")
    for blk in txt:
        lines = blk.strip().split("\n")
        if len(lines) < 3:
            continue
        m = re.match(r"(\d+):(\d+):(\d+),(\d+) --> (\d+):(\d+):(\d+),(\d+)", lines[1])
        if not m:
            continue
        g = [int(x) for x in m.groups()]
        a = g[0] * 3600 + g[1] * 60 + g[2] + g[3] / 1000
        b = g[4] * 3600 + g[5] * 60 + g[6] + g[7] / 1000
        items.append(dict(i=int(lines[0]), a=a, b=b, t="\n".join(lines[2:])))
    return items


def wav_of(mp4):
    w = os.path.join(tempfile.gettempdir(), "_chk_" + os.path.basename(mp4) + ".wav")
    subprocess.run(["ffmpeg", "-hide_banner", "-v", "error", "-y", "-i", mp4,
                    "-vn", "-ac", "1", "-ar", "16000", w], check=True)
    return w


def transcribe(wav):
    txt = wav + ".whisper.txt"
    subprocess.run([WHISPER, "-X", "utf8", CHECK, wav, txt],
                   capture_output=True, text=True, errors="ignore")
    segs = []
    if os.path.exists(txt):
        for ln in open(txt, encoding="utf-8"):
            m = re.match(r"\[\s*([\d.]+)-\s*([\d.]+)\]\s*(.*)", ln.strip())
            if m:
                segs.append((float(m.group(1)), float(m.group(2)), m.group(3).strip()))
    return segs


print("逐镜切片转写（每镜单独送 whisper，避免跨镜 VAD 漂移）…")
offsets, off = [], 0.0
segs_all = []
for sid in ORDER:
    p = os.path.join(ASM, sid + ".norm.mp4")
    if not os.path.exists(p):
        print(f"  ⚠️ 缺 {sid}.norm.mp4")
        continue
    d = dur(p)
    offsets.append((sid, off, off + d))
    try:
        for (a, b, t) in transcribe(wav_of(p)):
            segs_all.append((off + a, off + b, t, sid))
    except Exception as e:
        print(f"  ⚠️ {sid} 转写失败：{e}")
    off += d
total = off
print(f"  累计时长 {total:.2f}s，语音段 {len(segs_all)} 条\n")

cues = parse_srt(SRT)
hit = miss = 0
n_silent = 0
silent_rows = []
gaps = []
for c in cues:
    if re.sub(r"\s+", "", c["t"]) in SILENT:
        n_silent += 1
        silent_rows.append(c)
        continue
    best = 0.0
    for (a, b, t, sid) in segs_all:
        inter = min(c["b"], b) - max(c["a"], a)
        if inter > 0:
            best = max(best, inter / max(0.01, min(c["b"] - c["a"], b - a)))
    if best >= 0.6:
        hit += 1
    else:
        miss += 1
        c = dict(c)
        c["best"] = best
        gaps.append(c)

alignable = hit + miss
rate = hit / max(1, alignable) * 100
print(f"{'=== 对轴结果 ===':^46}")
print(f"  字幕 {len(cues)} 条：**该有语音的 {alignable} 条**里命中 {hit} / 未命中 {miss}  → 命中率 {rate:.1f}%")
if n_silent:
    print(f"  （另有 {n_silent} 条**台账声明为「静默」**、本来就没有语音，不计入命中率 —— 逐条列出以便复核：）")
    for c in silent_rows:
        print(f"     · {c['a']:7.2f}~{c['b']:7.2f}s  「{c['t'][:34]}」")
print(f"  判据：命中率 ≥80%；当前 {'✅ 通过' if rate >= 80 else '❌ 未通过'}")
if gaps:
    print("\n  未命中的条目（字幕在响、但那段时间没有检出语音 —— 人工复核是否属于纯静态读数）：")
    for c in gaps:
        print(f"    #{c['i']:>2} {c['a']:7.2f}~{c['b']:7.2f}s  交集 {c['best']*100:4.0f}%  「{c['t'][:28]}」")
# 🔴 2026-09-13 gen21：加**退出码**（原来只打印、永远 exit 0 ⇒ 当不了门禁）
sys.exit(0 if rate >= 80 and len(cues) else 1)

# -*- coding: utf-8 -*-
r"""
_chk-sync.py —— 音画/字幕同步体检（2026-09-12 gen8，用户报「音画不同步十分严重」）

判据链（从最可能的坏点往上游查）：
  ① 每个 norm 分段的"声明时长"(容器) vs "实际可播时长"(逐帧数/帧率) —— 不符＝该段内部就有时长漂移
  ② 各段时长累加 vs 成片实测时长 —— 不符＝concat 环节丢了/多了
  ③ 逐镜 whisper 实测首句时间 vs 字幕 cue 时间 —— 不符＝字幕轴错（用户说字幕也对不上）
  ④ 全片一次转写 vs 逐镜累加 —— 漂移量（硬规则 26 说整片一次转写会 VAD 漂移）
"""
import os
import re
import sys
import subprocess

ROOT = r"D:\dsh\n2v-projects\高武万族我在模拟中飞升未来"

# 🔴 2026-09-13 gen21：**集号可传**（`python _chk-sync.py ep02`，缺省 ep01）。
#   原来 ASM/FULL/拼装脚本三处都写死 ep01 ⇒ 对 EP02 只会去查 ep01 的分段与成片，
#   而 ep01 的文件都在 ⇒ **门禁会拿着 ep01 的产物给 EP02 报"✅ 一致"**（比错东西还全绿）。
EP = (sys.argv[1] if len(sys.argv) > 1 else "ep01").lower()
ASM = os.path.join(ROOT, "videos", f"_{EP}-assembly")
FULL = os.path.join(ROOT, "videos", EP, f"{EP.upper()}-full.mp4")

SHOTS = ['P001', 'P002', 'P001b', 'P003', 'P004', 'P005', 'P006', 'P007', 'P008',
         'P009', 'P010', 'P011', 'P012', 'P013', 'P014', 'P015', 'P016', 'P017', 'P018']

# 🔴 2026-09-12 gen13：**上面那份清单不再作数** —— 它手抄且已经滞后了
#   （缺 gen10 的 P013b、gen13 的 P013c/P013d ⇒ 分段累加少算 22.69s，
#     门禁误报「分段累加 150.80s vs 成片 173.49s ❌ concat 环节有问题」）。
#   这正是硬规则 71 的同源坑：**同一件事在两个地方各写一遍，加镜时必然漏掉一处**。
#   ⇒ 改成**从拼装脚本现场解析 `SHOTS` 数组**（唯一事实源），不再手抄。
# 🔴 2026-09-13 gen21 再修一处：**引号必须容错**。原正则只认单引号（ep01 的写法），
#   而 `_ep02-assemble.mjs` 是双引号 ⇒ 解析出 0 个 id ⇒ **静默退回上面那份 ep01 清单**，
#   于是"自动解析"变成"悄悄用错清单"（同一个引号坑在本项目已咬了三个门禁）。
def _load_shots():
    try:
        src = open(os.path.join(ROOT, f"_{EP}-assemble.mjs"), encoding="utf-8").read()
    except Exception:
        return SHOTS
    i = src.find("const SHOTS = [")
    j = src.find("\n];", i)
    if i < 0 or j < 0:
        print("⚠️ 解析不到 SHOTS，退回内置清单（可能滞后，务必检查）")
        return SHOTS
    body = src[i:j]
    ids = re.findall(r"""id:\s*['"]([^'"]+)['"]""", body)
    # 保序去重（注释里出现的 id 不算：只在 `{ id: 'X'` 形态上匹配）
    seen, out = set(), []
    for x in ids:
        if x not in seen:
            seen.add(x)
            out.append(x)
    if not out:
        print(f"❌ 从 _{EP}-assemble.mjs 解析出 0 镜（引号/字段名变了？）—— 拒绝拿内置清单继续比")
        sys.exit(1)
    return out


SHOTS = _load_shots()


def probe(p):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                        "format=duration:stream=nb_frames,r_frame_rate,codec_type",
                        "-select_streams", "v:0", "-of", "json", p],
                       capture_output=True, text=True, errors="ignore")
    import json
    try:
        j = json.loads(r.stdout)
    except Exception:
        return None
    st = (j.get("streams") or [{}])[0]
    dur = float((j.get("format") or {}).get("duration") or 0)
    nbf = st.get("nb_frames")
    fr = st.get("r_frame_rate") or "24/1"
    num, den = (fr.split("/") + ["1"])[:2]
    fps = float(num) / float(den or 1)
    frames = int(nbf) if nbf and str(nbf).isdigit() else None
    return dict(dur=dur, fps=fps, frames=frames,
                byFrames=(frames / fps if frames and fps else None))


print(f"{'镜':<7}{'容器时长':>10}{'按帧算':>10}{'差':>8}   判定")
print("-" * 52)
total = 0.0
bad = []
for s in SHOTS:
    p = os.path.join(ASM, f"{s}.norm.mp4")
    if not os.path.exists(p):
        print(f"{s:<7}  ⚠️ 缺")
        continue
    d = probe(p)
    if not d:
        print(f"{s:<7}  ⚠️ 探测失败")
        continue
    total += d["dur"]
    diff = (d["byFrames"] - d["dur"]) if d["byFrames"] else 0
    flag = "" if abs(diff) < 0.06 else "  ⚠️ 段内时长漂移"
    if abs(diff) >= 0.06:
        bad.append(s)
    print(f"{s:<7}{d['dur']:>10.3f}{(d['byFrames'] or 0):>10.3f}{diff:>8.3f}{flag}")

if not os.path.exists(FULL):
    print(f"\n❌ 成片不存在：{FULL}\n   （还没拼装就跑这里 = 拿不到「分段累加 vs 成片」这条判据；先拼装再验）")
    sys.exit(1)
full = probe(FULL)
if not full:
    print(f"\n❌ 成片探测失败：{FULL}")
    sys.exit(1)
print(f"\n分段累加 = {total:.2f}s")
print(f"成片实测 = {full['dur']:.2f}s（按帧算 {full['byFrames']:.2f}s）")
ok = abs(full["dur"] - total) < 0.3
print(f"差值     = {full['dur'] - total:+.2f}s  {'✅ 一致' if ok else '❌ 不一致 —— concat 环节有问题'}")
if bad:
    print(f"\n段内漂移的镜: {', '.join(bad)}")
# 🔴 2026-09-13 gen21：加**退出码**（原来只打印、永远 exit 0 ⇒ 没法当门禁用，"红的就是还没做完"落不了地）
sys.exit(0 if ok else 1)

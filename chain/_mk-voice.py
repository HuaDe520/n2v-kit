# -*- coding: utf-8 -*-
r"""
_mk-voice.py —— 生成旁白音频（零 GPU）

🎙 **双旁白体系**（用户 2026-09-12 纠正，全书通用，别再退回单一声线）：
  用户原话：「本书有两个旁白,一个是**读者层面**的,一个是**模拟器层面**的,
             读者层面的旁白至少要有点**说书人的活人感**啊」
  → **不能全片用同一条机械声**：
    · reader（读者层／说书人）：世界观交代、承接陈述 → **暖、有呼吸、有起伏**，**刻意不加机械色彩**
    · system（模拟器层）：【】读数、结算、死因宣告 → **冷、平直、金属感**
  ⚠️ 踩坑记录：上一版把 P001/P002 也做成了机械声，被用户当场点出「太人机了,没有一点说书人的感情」。

其他两条同期修（同一批反馈）：
  · P002 旁白原稿 7.2s，而 P002 画面只有 **4.46s** → amix 按画面截断 → 用户报「读到一半就没了」
    ⇒ **旁白时长必须 ≤ 画面时长**（本脚本把稿子精简到 ~3.4s）
  · 旁白此前**完全没有字幕**（用户：「这些都没有字幕」）⇒ 在 `_ep01-assemble.mjs` 的 SHOTS 里补 cues

⚠️ 音频滤镜铁律：**不要用 `aeval`** —— 本机 ffmpeg 上 `aeval='...*sin(2*PI*72*t)'`
   会**直接崩进程**（rc=0xC0000005），且**产物 0 字节、stderr 一行错都不打** → 极易误判成"滤镜没生效"。

用法：& 'C:\Python314\python.exe' -X utf8 _mk-voice.py
"""
import asyncio
import os
import subprocess
import sys

ROOT = r"D:\dsh\n2v-projects\高武万族我在模拟中飞升未来"
OUT = os.path.join(ROOT, "audio", "sys")
os.makedirs(OUT, exist_ok=True)

VOICE_READER = "zh-CN-YunjianNeural"   # 云健：男声偏厚、叙事感强 → 说书人
VOICE_SYSTEM = "zh-CN-YunxiNeural"     # 云希：冷静平直 → 系统播报
RATE_READER, PITCH_READER = "+4%", "+2Hz"
RATE_SYSTEM, PITCH_SYSTEM = "-12%", "-6Hz"
# 系统层·快档：P017 重做后，"原生痛呼(0.5~2.5s) + 后期系统读数(2.8s~结尾)"必须挤进 7.29s 的镜头，
# 而默认 -12% 的慢速把这条读到 5.90s（叠上去必然溢出）⇒ 快档 +18% ≈ 3.5s，正好落在窗口里。
# ⚠️ 只改 rate、**不改 voice 与 pitch** —— 声线（云希）与音高必须与其它系统层读数完全一致，
#    否则用户第 4 条「旁白声音不统一」会复发。
RATE_SYSTEM_FAST = "+18%"

# key → (文本, 层)
LINES = {
    # ── 读者层（说书人）──────────────────────────────────────────────
    # P001 开篇世界观（原 12.6s 偏拖 → 精简；并补字幕）
    "p001_world": ("诸天纪二千七百一十六年，神华，篱城。天门大开，元气显化，万族争锋——人人练武。", "reader"),
    # P002 承接（原 7.2s > 画面 4.46s 被截断 → 精简到 ~3.4s）
    "p002_next": ("可他的资质——平庸。", "reader"),
    # ── 系统层（模拟器）──────────────────────────────────────────────
    # P007 规则（用户报「这什么断句」→ 重断句）
    "p007_rule": ("武生者，第零境也，谓之伪超凡。常人极限二十点，越此，方入超凡。", "system"),
    # P017 购买记忆（用户说"莫名其妙"）
    # ⚠️ 2026-09-12 gen10：这条现在**只用于"整镜静帧卡"的旧场合**。
    #   本代把 P017 重做成 H3 视频（补用户点名的「灌记忆的惨叫声」），新链路里：
    #     · 0~2.5s ＝ H3 **原生**的痛呼（他疼得喊出来，声音与画面同源）
    #     · 2.8s~  ＝ 系统层 TTS（**只念【】里的机械读数**，见下面的 `p017_sys_only`）
    #   ⇒ 用 `p017_sys_only` 而不是这一条，否则 TTS 会把"【模拟结束。】"也念一遍、
    #     与 H3 原音里的痛呼**时间重叠**＝用户最烦的"打架"。
    "p017_memory": ("【模拟结束。已消耗一积分，购入本轮七年记忆。】", "system"),
    # P017 重做版（2026-09-12 gen10）—— 与上面同文，但走**系统层快档**：
    #   新链路＝ H3 **原生痛呼**（0.5~2.5s，用户点名的「灌记忆的惨叫声」）
    #           + 这一条**后期系统读数**（从 2.8s 叠入）。
    #   两层时间上首尾相接、不重叠 ⇒ 结构上不会"打架"（用户对这种分工的明确要求）。
    "p017_sys_fast": ("【模拟结束。已消耗一积分，购入本轮七年记忆。】", "system_fast"),
    # P014b 死因宣告（用户第 3 条「被吃的情节没交代」）
    "p014b_eaten": ("【第1次模拟·结束。死因：被同族猎杀分食。】", "system"),
    # P015 结算读数
    "p015_settle": ("【本次模拟·结算。年龄七岁。战力排行千名开外。击杀：无。"
                    "世界探索度百分之三。飞升进度：零。获得积分七。】", "system"),
    # P011~P013 读数声线统一（用户第 4 条「5岁……」）
    "v_p011": ("【0岁】你出生了。头领虎尾取名——木头。", "system"),
    "v_p012": ("【2岁】天火降下，族群幸免。你第一次尝到熟食。", "system"),
    "v_p013": ("【5岁】狩猎遇猛虎。这个小小的族群，已死去十一人。", "system"),
    # 🆕 P013c 补旁白（2026-09-12 gen14，用户原话：「**p013c加上被带出去的旁白说明,
    #   观众都不知道许飞记仇的是这个石尖呐，连个名字都没给他留怎么行**」）
    #   ⚠️ 用户点破的是一条**叙事缺口**：石尖从出场到行凶**全片没被叫过名字**——
    #      而 EP01 结尾"记仇"的对象正是他；不点名，观众记不住是谁。
    #   · 层＝system（**模拟线内容**，与 v_p011/12/13 同层，声线必须一致）
    #   · 快档＝P013c 画面只有 5.17s，默认 -12% 会读到 ~6s 溢出 ⇒ 用 system_fast（+18% ≈ 3.9s）
    #   · 依据＝原著 ch-0002：【你们二人离开大部队，石尖带你走了好一会儿，渐入一处阴湿的密林。】
    #   · 时长预算（**实测标定过**）：P013c 素材只有 **5.167s**（ffprobe 实测）。
    #     首版 33 字读出 **5.232s ⇒ 溢出**（会重现用户骂过的「读到一半就没了」）⇒ 精简到 24 字，
    #     去掉冗余的"【史前时代】"（观众已从 P010 的 HUD 与画面知道是史前段）。
    #   · 依据＝原著 ch-0002：【你们二人离开大部队，石尖带你走了好一会儿，渐入一处阴湿的密林。】
    "p013c_lead": ("同族的石尖说要带你练本事，一路走进了密林深处。", "system_fast"),
}

# 系统层：机械/合成器质感
FX_SYSTEM = (
    "highpass=f=110,lowpass=f=7200,"
    "vibrato=f=6.5:d=0.16,"
    "acompressor=threshold=-16dB:ratio=3:attack=12:release=180,"
    "loudnorm=I=-17:TP=-2:LRA=7"
)
# 读者层：**说书人**质感 —— 温润 + 近讲感，**刻意不加机械色彩**
FX_READER = (
    "highpass=f=95,lowpass=f=11000,"
    "treble=g=2.5:f=3200,"
    "acompressor=threshold=-15dB:ratio=2:attack=20:release=250,"
    "aecho=0.9:0.85:22:0.12,"
    "loudnorm=I=-18:TP=-2:LRA=9"
)


async def tts(text, path, voice, rate, pitch):
    import edge_tts
    c = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)
    await c.save(path)


def prob_dur(p):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                        "-of", "csv=p=0", p], capture_output=True, text=True)
    try:
        return float(r.stdout.strip())
    except Exception:
        return 0.0


def main():
    # 命令行可只重生成指定 key：`python _mk-voice.py p017_sys_fast`
    # （默认全量重生成——全量会把所有 wav 的 mtime 改掉，进而让拼装脚本的变更戳失效、**全部重转**，
    #   所以只想补一条时务必带 key，别顺手跑全量。）
    only = [a for a in sys.argv[1:] if not a.startswith('-')]
    todo = {k: v for k, v in LINES.items() if not only or k in only}
    if only and not todo:
        print(f'❌ 没有匹配的 key：{only}（可用：{", ".join(LINES)})')
        return
    for key, (text, layer) in todo.items():
        raw = os.path.join(OUT, f"{key}.raw.mp3")
        out = os.path.join(OUT, f"{key}.wav")
        if layer == "reader":
            voice, rate, pitch, fx = VOICE_READER, RATE_READER, PITCH_READER, FX_READER
        elif layer == "system_fast":
            # 系统层·快档：用于"必须挤进某段固定时长"的场合（例：P017 后半段要塞进 4.2s）
            voice, rate, pitch, fx = VOICE_SYSTEM, RATE_SYSTEM_FAST, PITCH_SYSTEM, FX_SYSTEM
        else:
            voice, rate, pitch, fx = VOICE_SYSTEM, RATE_SYSTEM, PITCH_SYSTEM, FX_SYSTEM
        asyncio.run(tts(text, raw, voice, rate, pitch))
        if not os.path.exists(raw) or os.path.getsize(raw) < 1000:
            print(f"❌ {key} 合成失败")
            continue
        r = subprocess.run(["ffmpeg", "-hide_banner", "-v", "error", "-y", "-i", raw,
                            "-af", fx, "-ar", "32000", "-ac", "2", out],
                           capture_output=True, text=True, errors="ignore")
        ok = os.path.exists(out) and os.path.getsize(out) > 1000
        print(f"{'✅' if ok else '❌'} {key:14s} [{layer:6s}] {prob_dur(out):>6.2f}s  "
              f"voice={voice.split('-')[-1]}")
        if not ok and r.stderr.strip():
            print("   stderr:", r.stderr.strip()[:300])


if __name__ == "__main__":
    main()

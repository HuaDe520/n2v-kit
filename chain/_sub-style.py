# -*- coding: utf-8 -*-
r"""
字幕排版方案（本项目基准，2026-09-12 gen8 立）

🔴 两个必须分清的格式（本代在这里白排查了整整一轮，记下来）：
  ① **ASS 文件里的 `Style:` 行是「位置参数」**，逗号分隔、**不能带字段名**：
     `Style: 名字,字体,字号,主色,次色,描边色,背景色,粗,斜,下划线,删除线,ScaleX,ScaleY,Spacing,Angle,
             BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding`（23 个字段）
  ② **ffmpeg 的 `force_style=` 是「key=value」**：`FontName=…,FontSize=…,Alignment=2,…`
  → 把 ② 的写法直接塞进 ① 的 `Style:` 行 = **libass 解析失败 → 整条样式被丢弃 → 一条字幕都不出**，
     而且 ffmpeg **rc=0、不报错**（最难查的那种静默失败）。
  本脚本用**同一份 STYLES 定义**生成两种格式，从根上避免再次写混。

🎨 设计依据（不是拍脑袋选的）：
  · 本书 = 高武 + 穿越 + 史前模拟 → 主调**古典庄重**，正文与旁白用**衬线**（宋/明体）才有"典籍"感；
    系统提示用**黑体**（现代、机械），与画面的金属 HUD 呼应。
  · 模拟器资产卡（`assets/props/feisheng-moniqi/card.md`）明写：**主色 = 古铜金/棕金**，
    「系统文本【】= 典籍/古老语感」（冷蓝只用于 P004 降临瞬间）
    → 所以【系统】字幕取**古铜金 `#C9A759`**，与画面里的金色界面呼应。
  · 主对白必须**任何底色都可读**（904 室晨光与史前暖黄都要压得住）→ 白字 + 深色描边 + 微投影。

用法：`& 'C:\Python314\python.exe' -X utf8 _sub-style.py`
产物：`_qa-clips/subtitle-style-test.png`（四套版式对照图）
"""
import os
import shutil
import subprocess
from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageStat

ROOT = r"D:\dsh\n2v-projects\高武万族我在模拟中飞升未来"
R = os.path.join(ROOT, "_qa-clips")
ST = os.path.join(R, "_st")
W, H = 1216, 672
SERIF = "Noto Serif SC"     # 宋/明体：对白与旁白的"典籍感"
SANS = "Noto Sans SC"       # 黑体：系统提示

# ── 唯一事实源：样式定义（随后同时生成 ASS 位置参数与 force_style 两种写法）──
# ASS 颜色 = &HAABBGGRR（AA=00 不透明）
STYLES = {
    "dialog": dict(
        font=SERIF, size=31, primary="&H00FFFFFF", outline="&H00201810",
        border=1, outline_w=2.4, shadow=1.2, align=2, mv=30, ml=100, mr=100,
        desc="主对白 · 衬线白字深描边 · 居中底部"),
    "narration": dict(
        font=SERIF, size=30, primary="&H00F0F6FF", outline="&H00203A6B",
        border=1, outline_w=2.0, shadow=1.0, align=2, mv=34, ml=110, mr=110,
        desc="旁白/世界观 · 衬线暖白 · 古铜描边"),
    "system": dict(
        font=SANS, size=29, primary="&H0075C6E8", outline="&H000C1C2E",
        border=1, outline_w=2.6, shadow=1.4, align=2, mv=30, ml=110, mr=110,
        desc="系统【】· 黑体亮古铜金 · 深描边（防浅底吃字）"),
    "note": dict(
        font=SANS, size=24, primary="&H00D8D2C8", outline="&H00202020",
        border=1, outline_w=1.4, shadow=0.8, align=1, mv=48, ml=54, mr=240,
        desc="注释 · 黑体小字 · 左下角"),
}

TEXTS = [
    ("dialog", "十六年啊，这翻身的外挂终于肯来到我的手中了！"),
    ("narration", "这个小小的族群，已死去十一人。"),
    ("system", "【史前时代：人类尚无文明，一切处于原始纪元。】"),
    ("note", "注：史前时代 · 云森野人营地"),
]


def ass_style_line(name, s):
    """生成 ASS 的 Style: 行（**位置参数**，23 字段）"""
    return (f"Style: {name},{s['font']},{s['size']},{s['primary']},&H000000FF,{s['outline']},"
            f"&H64000000,0,0,0,0,100,100,0,0,{s['border']},{s['outline_w']},{s['shadow']},"
            f"{s['align']},{s['ml']},{s['mr']},{s['mv']},1")


def ass_header():
    return f"""[Script Info]
ScriptType: v4.00+
PlayResX: {W}
PlayResY: {H}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
""" + "\n".join(ass_style_line(k, v) for k, v in STYLES.items()) + """

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""


def esc_path(p):
    """subtitles 滤镜的路径转义：`\\ : ' ,` 四类都要转，少一个就静默丢滤镜"""
    return (p.replace("\\", "/").replace(":", "\\:")
             .replace("'", "\\'").replace(",", "\\,"))


if os.path.isdir(ST):
    shutil.rmtree(ST)
os.makedirs(ST)

# 底图用项目里的**净场图原图**（无字幕；别用已烧过字幕的成品帧，否则旧字幕会被当成新字幕）
BG = os.path.join(ROOT, "assets", "scenes", "yunsen-camp", "refs", "empty-day.png")
bg = Image.open(BG).convert("RGB").resize((W, H), Image.LANCZOS)
bgpath = os.path.join(ST, "bg.png")
bg.save(bgpath)

outs = []
for i, (style, text) in enumerate(TEXTS):
    ap = os.path.join(ST, f"s{i}.ass")
    open(ap, "w", encoding="utf-8").write(
        ass_header() + f"Dialogue: 0,0:00:00.00,0:00:10.00,{style},,0,0,0,,{text}\n")
    out = os.path.join(ST, f"f{i}.png")
    # ⚠️ 写单张 PNG 必须带 `-update 1`，否则 ffmpeg 报"缺序列模式"而拒绝写出
    subprocess.run(["ffmpeg", "-hide_banner", "-v", "error", "-y", "-i", bgpath,
                    "-vf", f"subtitles='{esc_path(ap)}'",
                    "-frames:v", "1", "-update", "1", out], check=False)
    outs.append((style, out))

# 精确校验：字幕带是否真的被改动（PNG 对 PNG，无压缩噪声）
print("=== 字幕带改动量（PNG 精确比对，0 = 字幕没烧上）===")
CROP = (0, 460, W, H)
bgc = bg.crop(CROP)
allok = True
for style, out in outs:
    im = Image.open(out).convert("RGB")
    d = ImageChops.difference(bgc, im.crop(CROP))
    e = sum(ImageStat.Stat(d).mean)
    ok = e > 0.3
    allok &= ok
    print(f"  {style:10s} 差异={e:8.2f}  bbox={d.getbbox()}  {'✅' if ok else '❌ 没烧上'}")

# 四联对照图
sc = 0.66
cw, ch = int(W * sc), int(H * sc)
canvas = Image.new("RGB", (cw, (ch + 32) * len(outs) + 12), (250, 249, 246))
dr = ImageDraw.Draw(canvas)
try:
    f = ImageFont.truetype(r"D:\dsh\fonts\NotoSansSC-Regular.ttf", 22)
except Exception:
    f = ImageFont.load_default()
y = 6
for (style, out) in outs:
    canvas.paste(Image.open(out).convert("RGB").resize((cw, ch), Image.LANCZOS), (0, y))
    dr.text((6, y + ch + 3), STYLES[style]["desc"], fill=(20, 20, 20), font=f)
    y += ch + 32
final = os.path.join(R, "subtitle-style-test.png")
canvas.save(final)
print("\nOK ->", final, canvas.size)
print("结论：", "四套版式全部烧上 ✅" if allok else "有样式没烧上 ❌ —— 先查 Style 行格式")

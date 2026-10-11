# -*- coding: utf-8 -*-
r"""_mk-hud.py —— 生成「模拟中」HUD 标注图（零 GPU）

来源（2026-09-12 用户点名的 B 站调研，报告 `D:\dsh\bili-loophole-report.md`）：
  同作者姊妹作《漏洞模拟》（UP 窑籽猪，129 集 / 单集约 4 分半 / 480P）用**一圈常驻"模拟中"框**
  把**全片**框成模拟内容 —— 灭族/屠杀/死亡在框内就是"模拟数据"，
  画面只给剪影·光效·涟漪、**绝不画血**，观众完全接受（弹幕无异议）。
  报告里把它列为**"改动最省、收益最大"**的一条。
本项目题材同源（飞升模拟器），且用户第 3 条明确「加戏，只要原文有随便加」——
这圈框就是"能把死亡讲清楚又不越合规线"的那件工具（EP01 的 P014b 死因镜正需要它）。

产物：`frames/ep01/HUD-badge.png`（168×56 @2x 超采样＝336×112 → 缩回，抗锯齿）
  暗底衬条 + 古铜金描边 + 黑体金字「模拟中」，与模拟器资产卡的主色（古铜金）一致。
  ⚠️ 为什么不做进 ffmpeg 的 drawtext：滤镜串里要转义 Windows 字体路径
  （`D\:/dsh/fonts/...`），是全项目最容易**静默失败**的一处；
  出成 PNG 再 overlay，沿用"图叠图"这条已验证的路子（与小窗同款）。

用法: & 'C:\Python314\python.exe' -X utf8 _mk-hud.py [输出剧集目录名，默认 ep01]
     例：`_mk-hud.py ep02` → 写 `frames/ep02/HUD-badge.png`
     ⚠️ 「模拟中」框是**跨集一致的视觉常量**（它把整片框成"模拟内容"是合规叙事工具），
        **不是每集重新设计的东西** —— 所以这里只是把同一张图复制到别集的 frames 目录，
        不做任何按集的样式变化（2026-09-14 gen26 加这个参数就是为了 EP02 移植小窗/HUD 那件事）。
"""
import os
import sys
from PIL import Image, ImageDraw, ImageFont

ROOT = r"D:\dsh\n2v-projects\高武万族我在模拟中飞升未来"
EP = (sys.argv[1] if len(sys.argv) > 1 else "ep01").strip() or "ep01"
OUT = os.path.join(ROOT, "frames", EP)
W, H = 168, 56          # 交付尺寸（与 _ep01-assemble.mjs 的 HUD.bw/bh 一致）
S = 3                   # 超采样倍数
GOLD = (232, 198, 117)
DARK = (22, 17, 8)

# 黑体优先；逐级回退，任何一个存在即可（msyhbd=雅黑粗体 观感最像"系统 UI"）
CANDIDATES = [
    "D:/dsh/fonts/NotoSansSC-Bold.ttf",
    "D:/dsh/fonts/NotoSansSC-Regular.ttf",
    "D:/dsh/fonts/NotoSansSC-Medium.ttf",
]


def pick_font(size):
    for p in CANDIDATES:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size), os.path.basename(p)
            except Exception:
                continue
    return ImageFont.load_default(), "(default)"


def main():
    im = Image.new("RGBA", (W * S, H * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # 底衬：半透明暗块 + 金描边（浅色场景也读得出）
    d.rounded_rectangle([0, 0, W * S - 1, H * S - 1], radius=6 * S,
                        fill=DARK + (170,), outline=GOLD + (235,), width=2 * S)
    # 左侧一道金竖条（HUD 的"状态灯"感）
    d.rectangle([8 * S, 12 * S, 12 * S, (H - 12) * S], fill=GOLD + (235,))

    font, fname = pick_font(30 * S)
    text = "模拟中"
    tb = d.textbbox((0, 0), text, font=font)
    tw, th = tb[2] - tb[0], tb[3] - tb[1]
    d.text(((W * S - tw) / 2 + 8 * S, (H * S - th) / 2 - tb[1]), text, font=font, fill=GOLD + (255,))

    im = im.resize((W, H), Image.LANCZOS)
    os.makedirs(OUT, exist_ok=True)
    out = os.path.join(OUT, "HUD-badge.png")
    im.save(out)
    print(f"OK {W}x{H} -> {out}  (字体 {fname})")
    print("⚠️ 拼装脚本的 HUD.bw/bh 必须与上面尺寸一致（当前 168x56）")


if __name__ == "__main__":
    main()

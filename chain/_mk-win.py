# -*- coding: utf-8 -*-
r"""_mk-win.py —— 生成 EP01「游戏主播式角落小窗」素材（零 GPU）

用户第 5 条意见：「模拟时许飞说话应该在角落加画面（游戏主播式小窗）」。
用户 2026-09-12 面板**第二次否掉**了左右分屏版（原话）：
  「**为什么还要显示模拟的,模拟的主要画面不就是吗**,而且**现实说话时不该有点动作吗**」
  「**我说的是小窗中主角在现实说话要口型**」
  ⇒ 两处都改：
    ① **不再放"模拟实况"那一格** —— 模拟画面**就是主画面**，小窗里再放一遍＝同一内容重复出现、
       而且把 200×150 的地方又切掉一半，主角的脸只剩 100px 宽（手机上看不清）。小窗的唯一语义
       是「**这个现实中的人在看/在反应**」⇒ 只放他一个人的**特写**，占满整个小窗。
    ② **要动**：静态帧兜底改为「1.14 倍缓推 + 轻微纵向漂移」的**运动小窗**（见 `_ep01-assemble.mjs`
       的 `WIN.zoom`）。⚠️ **口型只有 H3 生成的视频素材才有**（本项目＝ P011 的
       `ep01-p011-xufei-window_00001_.mp4`，他真在那一段里说话）；静帧**没有口型概念**，
       所以**只在他真正说话的那一镜用小窗**，其余镜头不挂 —— 没有口型就不摆一张脸在那儿充数。

产物两个（都进项目，拼装脚本按固定路径引用）：
  1. `frames/ep01/WIN-xufei-reaction.png` —— 小窗画面：**现实线许飞的脸部特写**（单格，占满）。
  2. `frames/ep01/WIN-mask-rounded.png` —— 圆角 alpha 蒙版（白=不透明），
     给 ffmpeg 的 `alphamerge` 用（`alphaextract` 的标准用法）。

几何与拼装脚本 `_ep01-assemble.mjs` 的 `WIN` 常量必须一致（w/h/x/y）。
用法: & 'C:\Python314\python.exe' -X utf8 _mk-win.py
"""
import os
from PIL import Image, ImageDraw

ROOT = r"D:\dsh\n2v-projects\高武万族我在模拟中飞升未来"
# 输出尺寸＝**交付尺寸**（拼装脚本按实际像素 1:1 叠加，不做放大，避免二次插值糊掉）
# 尺寸取舍（2026-09-12 gen9 实测复盘）：第一版做成 140x126，在 1216 宽的画面上只占 11.5%，
# 手机上（≈360 逻辑宽）读出来约 40px 宽 —— **小到看不清许飞的脸**，等于白加。
# 现为 200x150（占宽 16.4%）**全部给主角的脸**（不再分屏）⇒ 脸上可用像素是第一版分屏的 2 倍。
# 位置：左上角 (28,28)（用户「小窗移到左上角」）；底边 y=178，离字幕带（墨迹上沿 ≈ y568）很远。
W, H = 400, 300          # 2 倍超采样，最后缩到 200x150（抗锯齿，避免细金边发毛）
OUT = os.path.join(ROOT, "frames", "ep01")
REACT = os.path.join(OUT, "EP01-P016-first.png")   # 许飞「……真是惨淡啊」的反应帧（已通过）
GOLD = (232, 198, 117)



def cover(im, w, h):
    """等比填充到 w×h 后居中裁切（不拉扯变形）。"""
    sw, sh = im.size
    s = max(w / sw, h / sh)
    im2 = im.resize((max(1, int(sw * s + 0.5)), max(1, int(sh * s + 0.5))), Image.LANCZOS)
    x = (im2.width - w) // 2
    y = (im2.height - h) // 2
    return im2.crop((x, y, x + w, y + h))


def main():
    r = Image.open(REACT).convert("RGB")
    rw, rh = r.size
    # ── 只取**主角的脸**：按实测脸框裁，再等比填满整个小窗 ────────────────────────────
    # 实测（`& 'D:\dsh\ComfyUI\venv\Scripts\python.exe' _qa-face-bbox.py frames\ep01\EP01-P016-first.png`，
    #   本项目既有工具，别靠肉眼猜）：脸框中心 **(309, 308)**、脸高占画面 **22.2%**、
    #   横向在**左侧 25%**、景别近景、置信 0.86。（源画幅 1216×672）
    # 裁框取 1.9 倍脸宽 × 2.5 倍脸高（含头+肩的胸像构图），并且**水平上把脸心放在裁框中央**
    #   —— 第一次我按"0.26~0.66 宽"硬编码，结果**把半张脸切在画面外**（脸根本不在那个位置）。
    #   ⇒ 教训同硬规则 49：**推进/裁切的中心要用工具量出来，不要凭印象写比例**。
    fcx, fcy = 309, 308
    fh = rh * 0.222
    cw, ch = int(fh * 1.9), int(fh * 2.5)
    x0 = max(0, min(rw - cw, int(fcx - cw / 2)))
    y0 = max(0, min(rh - ch, int(fcy - ch * 0.42)))   # 脸略偏上：下方多留一点肩
    react = r.crop((x0, y0, x0 + cw, y0 + ch))
    print(f"裁剪框 ({x0},{y0}) {cw}x{ch}  ← 脸心({fcx},{fcy}) 脸高{fh:.0f}px")

    canvas = cover(react, W, H)

    d = ImageDraw.Draw(canvas)
    # 内描边一圈古铜金（2 倍图里画 6px → 缩回去 3px）：让小窗读成"主播机位"而不是贴图
    d.rectangle([0, 0, W - 1, H - 1], outline=GOLD, width=6)
    canvas = canvas.resize((W // 2, H // 2), Image.LANCZOS)
    win = os.path.join(OUT, "WIN-xufei-reaction.png")
    canvas.save(win)

    # 圆角 alpha 蒙版（白=不透明）：超采样画圆角矩形再缩，边缘自然抗锯齿
    S = 2
    m = Image.new("L", (W // 2 * S, H // 2 * S), 0)
    md = ImageDraw.Draw(m)
    md.rounded_rectangle([2 * S, 2 * S, (W // 2 - 2) * S, (H // 2 - 2) * S],
                         radius=int((H // 2) * 0.14 * S), fill=255)
    m = m.resize((W // 2, H // 2), Image.LANCZOS)
    mask = os.path.join(OUT, "WIN-mask-rounded.png")
    m.save(mask)

    print(f"OK {canvas.size[0]}x{canvas.size[1]} -> {win}")
    print(f"OK {m.size[0]}x{m.size[1]} -> {mask}")
    print("⚠️ 拼装脚本 _ep01-assemble.mjs 的 WIN.w/h/x/y 必须与上面尺寸一致（当前 200x150 @ 28,28）")


if __name__ == "__main__":
    main()

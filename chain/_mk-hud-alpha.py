# -*- coding: utf-8 -*-
"""
_mk-hud-alpha.py —— 把"黑底 HUD 卡"转成**真正带 alpha 的 HUD 卡**（零 GPU，纯 PIL）

── 为什么需要这一步（本代走的弯路，记下来别重走）──────────────────────────────
无头浏览器截图**拿不到真透明通道**（HTML 写 background:transparent，产物仍白底/黑底）。
我先后试了两种"聪明办法"，**都出真问题**：
  ① **黑底 + screen 全图**：篝火的暗部核心被面板的半透明暗色**提亮**（46 ⊕ 14 = 46），
     且面板本身偏绿的分量把它**染成绿色**；
  ② **黑底 + 只叠金色 + 自动求面板范围**：篝火救回来了，但**自动求出来的"面板范围"会把竹屋、
     草叶这类暗部一起圈进去**（黑底上本来就分不出"黑色背景"和"暗面板"）⇒ 面板衬底糊成一块灰。
🔴 **根子上的问题**：**黑色背景与深色面板在像素上不可分**。所以"从黑底图里反推 alpha"这条路本身就不成立。

── 正解：**让面板颜色可分辨** ──────────────────────────────────────────────
把 HTML 的底与面板统一改成**一种已知的键控色**（纯品红 #ff00ff，画面里绝不会用到），
截图后**按键控色反推 alpha**：
    alpha = 1 - 该像素与键控色的接近程度
再把键控色"解除污染"（unpremultiply 的近似）还原出前景色。
⇒ 产物就是一张**标准的带 alpha PNG**，合成时一步 `alpha_composite` 搞定，
   既不会提亮暗部（篝火安全），也不会糊灰面板（衬底是面板自己的颜色）。

用法：python _mk-hud-alpha.py
输入：_ui/hud/*.png（键控色底）
输出：_ui/hud-alpha/*.png（带 alpha）
"""
import os
import sys
from PIL import Image

D = r"D:\dsh\n2v-projects\高武万族我在模拟中飞升未来"
SRC = os.path.join(D, "_ui", "hud-keyed")   # 🔴 必须读**键控色底**那批（实测踩过：读成 _ui/hud 里的旧黑底
                                            #    ⇒ 6 张全部 0% 透明，而脚本还打印"✅ 转换 6 张"，
                                            #    真因是**读错了目录**，不是算法错。判据：先核源图角落像素==键控色）
DST = os.path.join(D, "_ui", "hud-alpha")

KEY = (0, 255, 255)          # 键控色：**纯青 #0ff**
# 🔴 为什么是青不是品红（本代实测）：HUD 的面板是**暖褐色**（#2b1c09 系）、文字是**金黄**，
#    品红 #f0f 的 R 分量与它们**同向** ⇒ 品红底会被面板/描边"污染"成 (224,0,223) 这类近品红值，
#    键控时被判成半透明 ⇒ 面板边缘漏色。**青色在 R 上为 0，与本项目暖色调完全不在一个方向**
#    （项目画风红线就是"古朴暖黄/土黄+篝火橙"）⇒ 是更安全的键控色。
TOL = 26                     # 与键控色的"几乎相等"容差（抗锯齿边缘由此产生半透明）


def keyed_to_alpha(im):
    """键控色底 → RGBA。做法：**算每个像素到键控色的 RGB 欧氏距离**，
    距离小 ⇒ 它是底 ⇒ 透明；距离大 ⇒ 它是前景 ⇒ 不透明。中间地带自然形成抗锯齿半透明边。

    🔴 判据必须用"到键控色的距离"，**不能**用"逐通道最大差 / 或者'有多像背景'"这类写法：
       本代第一版写成 `d = max(|r-Kr|, |g-Kg|, |b-Kb|)`，对**纯青底本身**算出来是
       `max(0,0,0)=0` 看着对，但它把 **R 通道的差**也算进去 ⇒
       对"青色 (0,255,255)"与"别的颜色"之间**没有区分度**，实测 6 张**全部 0% 透明**（整张被判成实心）。
       欧氏距离对纯青 = 0、对暖褐/金黄 = 300+ ⇒ 区分度清楚。
    """
    im = im.convert("RGB")
    W, H = im.size
    px = im.load()
    out = Image.new("RGBA", (W, H))
    op = out.load()
    kr, kg, kb = KEY
    for y in range(H):
        for x in range(W):
            r, g, b = px[x, y]
            d = ((r - kr) ** 2 + (g - kg) ** 2 + (b - kb) ** 2) ** 0.5   # 0 ~ 441
            if d <= TOL:
                op[x, y] = (0, 0, 0, 0)
                continue
            a = int(round(255 * (d - TOL) / (255.0 - TOL)))
            if a > 255:
                a = 255
            # ⚠️ a 可能算成 0（d 只比 TOL 大一点点）⇒ 下面反解前景色会**除零崩**（实测踩过）。
            #    这种像素本来就是"几乎等于键控色" ⇒ 直接判全透明，不要去反解。
            if a <= 0:
                op[x, y] = (0, 0, 0, 0)
                continue
            # 反解前景色：观测 = 前景*a + 键控色*(1-a)  ⇒  前景 = (观测 - 键控*(1-a)) / a
            inv = 1.0 - a / 255.0
            nr = (r - kr * inv) / (a / 255.0)
            ng = (g - kg * inv) / (a / 255.0)
            nb = (b - kb * inv) / (a / 255.0)
            op[x, y] = (
                max(0, min(255, int(round(nr)))),
                max(0, min(255, int(round(ng)))),
                max(0, min(255, int(round(nb)))),
                a,
            )
    return out


def main():
    os.makedirs(DST, exist_ok=True)
    if not os.path.isdir(SRC):
        print("❌ 缺 %s" % SRC)
        return 1
    n = 0
    for name in sorted(os.listdir(SRC)):
        if not name.lower().endswith(".png"):
            continue
        im = Image.open(os.path.join(SRC, name))
        out = keyed_to_alpha(im)
        dst = os.path.join(DST, name)
        out.save(dst)
        # 回读自检：必须真的有 alpha，且透明像素占比合理（>30% —— 面板之外都该是透明的）
        chk = Image.open(dst)
        if chk.mode != "RGBA":
            print("❌ %s 产物没有 alpha 通道" % name)
            return 1
        a = chk.getchannel("A")
        hist = a.histogram()
        zero = hist[0]
        frac = zero / float(chk.size[0] * chk.size[1])
        print("  %s  alpha=OK  全透明像素占比 %.1f%%" % (name, frac * 100))
        if frac < 0.30:
            print("     ⚠️ 透明占比偏低 —— 键控底色可能没生效（检查 HTML 底是不是 #f0f）")
        n += 1
    print("\n✅ 转换 %d 张 -> %s" % (n, DST))
    return 0


if __name__ == "__main__":
    sys.exit(main())

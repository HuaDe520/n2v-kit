#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
_mk-fonts.py —— 从 Windows 自带的 **Noto CJK 可变字体**生成**静态实例**（2026-10 gen32 建）

## 为什么需要它
全库的渲染脚本已统一指向 `D:\\dsh\\fonts\\*.ttf`（OFL 许可、免费商用），
替换掉原先的**系统字体**（微软雅黑/黑体/宋体/等线 —— 版权在方正/中易，许可只限系统内使用，
渲染进对外发行的成片属超出许可）。

但 Windows 只装了**可变字体**（`NotoSansSC-VF.ttf`），而它的**默认实例是 Thin（最细档）**：
实测「只换路径不设命名实例」会让所有文字变成**旧字重的 44%**（我渲图 + 量化后才发现）。
⇒ 必须先用 fontTools 把 VF **实例化成静态 ttf**，代码只换路径就能拿到正确字重。

## 用法（换机器 / 字体文件丢了就跑一次）
    python <本脚本>            # 生成到 D:\\dsh\\fonts\\
    python <本脚本> --check    # 只检查四个文件在不在

依赖：`fontTools`（`pip install fonttools`）；源字体：`C:\\Windows\\Fonts\\NotoSansSC-VF.ttf`、
`NotoSerifSC-VF.ttf`（Windows 10/11 通常自带；缺了就去 Google Fonts 下 `Noto Sans SC`）。

## 字重选择依据（实测墨量，相对旧字体）
    msyh(雅黑 Regular)  -> NotoSansSC-Regular  ≈ 旧 89%
    msyhbd(雅黑 Bold)   -> NotoSansSC-Bold     ≈ 旧 85%
    simhei(黑体)        -> NotoSansSC-Medium   ≈ 旧 116%
    simsun(宋体)        -> NotoSerifSC-Regular
⚠️ 换完必须**渲一帧并排对比**再确认（本仓纪律：改完在产物上量出来才算改）。
"""
import os
import sys

OUT_DIR = r"D:\dsh\fonts"
JOBS = [
    (r"C:\Windows\Fonts\NotoSansSC-VF.ttf", 400, "NotoSansSC-Regular.ttf"),
    (r"C:\Windows\Fonts\NotoSansSC-VF.ttf", 500, "NotoSansSC-Medium.ttf"),
    (r"C:\Windows\Fonts\NotoSansSC-VF.ttf", 700, "NotoSansSC-Bold.ttf"),
    (r"C:\Windows\Fonts\NotoSerifSC-VF.ttf", 400, "NotoSerifSC-Regular.ttf"),
]

CHECK = "--check" in sys.argv


def main():
    if CHECK:
        miss = 0
        for _, _, name in JOBS:
            p = os.path.join(OUT_DIR, name)
            ok = os.path.exists(p)
            if not ok:
                miss += 1
            print("  %-5s %s" % ("OK" if ok else "MISS", p))
        print("[check] missing=%d" % miss)
        return 0 if miss == 0 else 1

    try:
        from fontTools.ttLib import TTFont
        from fontTools.varLib import instancer
    except ImportError:
        print("[ERR] fontTools 未安装：pip install fonttools")
        return 2

    os.makedirs(OUT_DIR, exist_ok=True)
    bad = 0
    for src, wght, name in JOBS:
        if not os.path.exists(src):
            print("[ERR] 源字体不存在:", src)
            bad += 1
            continue
        out = os.path.join(OUT_DIR, name)
        f = TTFont(src)
        inst = instancer.instantiateVariableFont(f, {"wght": wght}, inplace=False, updateFontNames=True)
        inst.save(out)
        print("  OK wght=%-3d %s  %d bytes" % (wght, out, os.path.getsize(out)))
    print("[done] out=%s" % OUT_DIR)
    return 0 if bad == 0 else 1


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""脸部 bbox QA —— 用**人脸检测的坐标**代替不可靠的 VL 判断"人在哪、多大"。

为什么需要它：本地 Qwen2.5-VL-3B 对绝对位置/关系判断自相矛盾（同一张图两次问答结论相反，
两张不同的图还会给出逐字相同的回答），不能用来验收构图。而人脸检测是确定性的：
  · 脸框中心 x → 人物在画面左/中/右（客观数字，不是模型嘴说的）
  · 脸框高度占画面高比例 → 景别是否真的是"特写/近景/中景"
  · 脸的数量 → 有没有画出多个人

用法：
  D:\\dsh\\ComfyUI\\venv\\Scripts\\python.exe _qa-face-bbox.py <图片或目录> [...]
"""
import os
import sys
import glob

os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")

from PIL import Image
from imgutils.detect import detect_faces, detect_heads


def main():
    targets = []
    for a in sys.argv[1:]:
        if os.path.isdir(a):
            targets += sorted(glob.glob(os.path.join(a, "*.png")))
        else:
            targets.append(a)
    if not targets:
        print("用法: _qa-face-bbox.py <图片或目录> ...")
        return
    print(f"{'文件':<28}{'脸':>3}{'头':>3}  {'脸框中心':>12}  {'脸高占比':>8}  {'横向位置':<10} 景别推断")
    print("-" * 96)
    for p in targets:
        name = os.path.basename(p)
        try:
            im = Image.open(p).convert("RGB")
        except Exception as e:
            print(f"{name:<28}读取失败 {e}")
            continue
        W, H = im.size
        faces = detect_faces(im)
        heads = detect_heads(im)
        if not faces:
            print(f"{name:<28}{0:>3}{len(heads):>3}  {'—':>12}  {'—':>8}  {'—':<10} " +
                  ("⚠️ 有头无脸（背身/远景）" if heads else "❌ 检测不到人"))
            continue
        best = max(faces, key=lambda x: x[2])
        (x0, y0, x1, y1) = best[0]
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        fh = (y1 - y0) / H
        pos = "左" if cx < W / 3 else ("中" if cx < 2 * W / 3 else "右")
        if fh >= 0.35:
            shot = "特写"
        elif fh >= 0.22:
            shot = "近景"
        elif fh >= 0.13:
            shot = "中景"
        else:
            shot = "全景/远景"
        print(f"{name:<28}{len(faces):>3}{len(heads):>3}  ({cx:>4.0f},{cy:>4.0f})  {fh * 100:>7.1f}%  "
              f"{pos}({100 * cx / W:>4.0f}%)   {shot}  置信 {best[2]:.2f}")


if __name__ == "__main__":
    main()

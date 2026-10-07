#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""人物存在性 QA（修正 _qa-frames.py 的假通过问题）。
背景：用户反馈 EP01-p018「没人」，但我的 _qa-frames.py 只比像素差（人物区差异 50 就放行），
      **把"背景被重绘但没画出人"误判为合格**。这里改用真正的人脸/头部检测。
用法（ComfyUI venv，需 imgutils；首次会下模型，靠 HF_ENDPOINT 走镜像）：
  set HF_ENDPOINT=https://hf-mirror.com
  D:\\dsh\\ComfyUI\\venv\\Scripts\\python.exe _qa-person.py <图片或目录> [...]
"""
import os
import sys
import glob

os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")

from PIL import Image
from imgutils.detect import detect_heads, detect_faces


def check(p):
    try:
        im = Image.open(p).convert("RGB")
    except Exception as e:
        return p, None, f"读取失败 {e}"
    heads = detect_heads(im)
    faces = detect_faces(im)
    return p, (heads, faces), None


def main():
    targets = []
    for a in sys.argv[1:]:
        if os.path.isdir(a):
            targets += sorted(glob.glob(os.path.join(a, "*.png")))
        else:
            targets.append(a)
    if not targets:
        print("用法: _qa-person.py <图片或目录> ...")
        return
    print(f"{'文件':<34}{'头':>4}{'脸':>4}   判定")
    print("-" * 76)
    bad = []
    for p in targets:
        p, res, err = check(p)
        name = os.path.basename(p)
        if err:
            print(f"{name:<34}{'—':>4}{'—':>4}   ✗ {err}")
            bad.append(name)
            continue
        heads, faces = res
        nh, nf = len(heads), len(faces)
        if nh == 0 and nf == 0:
            verdict = "❌ 检测不到人（用户说的『没人』）"
            bad.append(name)
        elif nf == 0:
            verdict = "⚠️ 有头无脸（可能背身/远景）"
        else:
            best = max(faces, key=lambda x: x[2])
            verdict = f"✅ 有人（最高脸置信 {best[2]:.2f}）"
        print(f"{name:<34}{nh:>4}{nf:>4}   {verdict}")
    print("-" * 76)
    print(f"通过 {len(targets) - len(bad)}/{len(targets)}")
    if bad:
        print("无人物（需重出）：")
        for b in bad:
            print("  - " + b)


if __name__ == "__main__":
    main()

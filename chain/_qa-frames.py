#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""首帧 QA 门禁：按批次里每个镜头自己的 maskBox，核对
  ① 背景区是否真的锁住了场景定稿（outer 差异应很小 → inpaint 生效）
  ② 人物区是否真的被画出来（inner 差异应较大 → 不是空屋子）
用法（ComfyUI venv 的 PIL，零安装）：
  D:\\dsh\\ComfyUI\\venv\\Scripts\\python.exe _qa-frames.py _batch-ep01.json
"""
import json
import os
import sys
from PIL import Image, ImageChops, ImageStat

MARGIN = 16
COMFY_OUT = r"D:\dsh\ComfyUI\output"
COMFY_OUT_ALT = r"D:\dsh\output\comfy"


def find_frame(prefix):
    for d in (COMFY_OUT_ALT, COMFY_OUT):
        p = os.path.join(d, prefix + "_00001_.png")
        if os.path.exists(p):
            return p
    return None


def load(p):
    return Image.open(p).convert("RGB")


def region_masks(size, box):
    W, H = size
    x0, y0 = box["x"], box["y"]
    x1, y1 = x0 + box["w"], y0 + box["h"]
    inner = Image.new("L", (W, H), 0)
    px = inner.load()
    for y in range(max(0, y0 + MARGIN), min(H, y1 - MARGIN)):
        for x in range(max(0, x0 + MARGIN), min(W, x1 - MARGIN)):
            px[x, y] = 255
    return inner, ImageChops.invert(inner)


def mean_diff(diff, mask):
    s = ImageStat.Stat(diff, mask)
    return sum(s.mean) / 3.0


def main():
    batch_path = sys.argv[1] if len(sys.argv) > 1 else "_batch-ep01.json"
    with open(batch_path, encoding="utf-8") as f:
        batch = json.load(f)
    common = batch.get("_common", {})
    print(f"批次: {batch_path}\n")
    print(f"{'镜头':<22}{'尺寸':>12}{'背景区':>9}{'人物区':>9}   判定")
    print("-" * 78)
    bad = []
    for job in batch["jobs"]:
        name = job["name"]
        cfg = {**common, **job}
        scene = cfg.get("sceneImage")
        box = cfg.get("maskBox")
        frame = find_frame(name)
        if not frame:
            print(f"{name:<22}{'—':>12}{'—':>9}{'—':>9}   ✗ 找不到产物")
            bad.append((name, "产物缺失"))
            continue
        im = load(frame)
        if not scene or not os.path.exists(scene):
            print(f"{name:<22}{str(im.size):>12}{'—':>9}{'—':>9}   （无场景基底，跳过比对）")
            continue
        sc = load(scene)
        if sc.size != im.size:
            sc = sc.resize(im.size, Image.LANCZOS)
        if not box:
            d = mean_diff(ImageChops.difference(sc, im), Image.new("L", im.size, 255))
            print(f"{name:<22}{str(im.size):>12}{d:>9.2f}{'—':>9}   （无 maskBox，全画比对）")
            continue
        inner, outer = region_masks(im.size, box)
        diff = ImageChops.difference(sc, im)
        om, im_ = mean_diff(diff, outer), mean_diff(diff, inner)
        ok_bg = om <= 8.0          # 背景应几乎不动（inpaint 生效）
        ok_person = im_ >= 25.0    # 人物区应被明显重绘（不是空屋子）
        verdict = "✅ 背景锁定 + 人物已绘" if (ok_bg and ok_person) else (
            "⚠️ 背景漂移" if not ok_bg else "⚠️ 人物区几乎没变（可能没画出人）")
        if not (ok_bg and ok_person):
            bad.append((name, verdict))
        print(f"{name:<22}{str(im.size):>12}{om:>9.2f}{im_:>9.2f}   {verdict}")
    print("-" * 78)
    print(f"合格 {len(batch['jobs']) - len(bad)}/{len(batch['jobs'])}")
    if bad:
        print("需人工复查：")
        for n, r in bad:
            print(f"  - {n}: {r}")


if __name__ == "__main__":
    main()

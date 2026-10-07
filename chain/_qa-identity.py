#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""角色身份一致性客观度量（AnimaRefLora 的 CCIP 余弦相似度）。
为什么需要它：模型看不到图，用户只能说"像不像"。CCIP 是动漫角色专用的身份特征
           （imgutils 内置，AnimaRefLora 自己就用它做身份注入），可以用来量化
           "生成图里的角色 与 参考定妆图 是不是同一个人"。
经验阈值（动漫角色，仅作参考，非官方）：
  >= 0.80  很可能是同一角色
  0.65~0.80 相近但可能漂移
  < 0.65   明显不是同一角色
用法（ComfyUI venv）：
  python _qa-identity.py <参考图> <候选图1> [候选图2 ...]
"""
import os
import sys

os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")

import numpy as np
from PIL import Image
from imgutils.metrics.ccip import ccip_batch_extract_features


def main():
    if len(sys.argv) < 3:
        print("用法: _qa-identity.py <参考图> <候选图...>")
        return
    ref = sys.argv[1]
    cands = sys.argv[2:]
    imgs = [Image.open(ref).convert("RGB")] + [Image.open(p).convert("RGB") for p in cands]
    feats = np.asarray(ccip_batch_extract_features(imgs), dtype=np.float64)
    # 归一化后点积 = 余弦相似度
    norm = feats / np.linalg.norm(feats, axis=1, keepdims=True)
    ref_v = norm[0]
    print(f"参考图: {os.path.basename(ref)}\n")
    print(f"{'候选':<40}{'CCIP相似度':>12}   判定")
    print("-" * 70)
    for p, v in zip(cands, norm[1:]):
        s = float(np.dot(ref_v, v))
        if s >= 0.80:
            verdict = "✅ 很可能是同一角色"
        elif s >= 0.65:
            verdict = "~ 相近，可能漂移"
        else:
            verdict = "❌ 明显不是同一角色"
        print(f"{os.path.basename(p):<40}{s:>12.4f}   {verdict}")
    print("\n注：CCIP 衡量的是『身份特征』，角度不同分数天然会降一点；同类角色间一般 <0.5。")


if __name__ == "__main__":
    main()

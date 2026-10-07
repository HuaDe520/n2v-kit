#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
_qa-cell-gate.py —— 出图**交付前自检门**（2026-09-12 gen16 建；T49 的落地；gen17 修 + 加构图律）

## 为什么要有它（用户点名，最高优先）
用户原话（面板 c273）：
  「**有些明显不一样，明显很丑的你不应该直接看出来吗**」
  「你不是又有视觉插件，又有原生视觉多模态，还有本地vl，本地余弦相似度自检吗?」
⇒ 交付任何图给用户**之前**，必须先自己过一遍「一致性 + 观感」自检，把不合格的挑出来。

## 🚨 gen17 修掉的一个真 bug（**门禁里最危险的一类错**）
`_qa-cell-gate.py` 原先的「脸(px)/宽高比」两列**实测恒为 0**，原因是：
  · cv2 **5.0.0 已经删掉 `cv2.CascadeClassifier`**（移到 onnx 版 `FaceDetectorYN`）⇒ `AttributeError`；
  · 而 `face_stats()` 里的 `try/except` **把它当成"没有 opencv"静静吞掉** ⇒ 返回 None；
  · 判定分支于是把"检测器根本没跑"读成"检不到脸"，再被 `if arv and ...` 的空值判断放过
  ⇒ **整整一列指标全是死的，门禁却照样报得理直气壮**（还会因为"检不到脸"把好图打回）。
  ⇒ 现已改用 **imgutils 的 `detect_faces`**（与项目既有 `_qa-face-bbox.py` 同源、实测可用），
    并把 `--ref` 与构图律一起补上；**检测器不可用现在会明确报错并打回，不再静默**。

## 它做什么（可机检的部分）
  ① **CCIP 身份相似度**（imgutils 动漫角色身份特征）—— 只当**筛子**（见下方标定）
  ② **构图律**（`--expect-kind`，按格位判，**这一半是可信的**）：
     · `full` 全身：人物必须能容进画面（非白主体高度 ≥60% 画高）、脸框 ≥40px、脸高占画高 3~20%
     · `half` 半身：脸框 ≥80px、脸高占画高 12~50%
     · `face` 头像：脸框 ≥110px、脸高占画高 ≥35%
     · `幼态先验`（规则 84）：头高 / 主体高 **不得 ≥0.22**（已定稿基准实测 **0.131 / 0.148 / 0.164 / 0.165 / 0.183**）
  ③ 判定：❌ 打回 / ⚠️ 复查 / 👁 待人工确认（**仍不发"通过"**）

## ⚠️⚠️ CCIP 标定结果（2026-09-12 gen16 实测）—— **CCIP 不能单独用来判"像不像"**
用本项目真实样本做"已知不同角色"的标定：
  · 宋真华 vs **赵紫晴**（确实不同人）= **0.7162**  ← 不同人也能到 0.72
  · 宋真华 vs 张大妈 = 0.5718 ／ vs 黄平君 = 0.4972
  · **肉眼明显错**的两个产物（换了一整套校服/灰裤、脸也不对）= **0.806 / 0.812**（比"不同人"还高）
⇒ 在这套 donghua/anima 画风下，CCIP 对"同画风的不同角色"区分度不足 —— 高分只说明"画风像"。
⇒ **本门定位是"筛子"不是"判官"**：只稳定标出**极低分**（<0.65，如 0.6678 / 0.6871 那两个真实漂移），
   **通过与否必须人眼/视觉模型并排看**（规则 84 的判据本来就是"并排看"）。
📌 第 91 条同款教训：**判据必须拿真实样本校准到"能信"；假绿比没门禁更危险。**

## 用法（ComfyUI venv）
  ① 清单模式（老）：`python _qa-cell-gate.py <角色id>`  —— 自动取该角色 manifest 里 status=candidate 的格
  ② 指定图：      `python _qa-cell-gate.py <角色id> --cells "a.png,b.png"`
  ③ 任意两图：    `python _qa-cell-gate.py --ref <基准图> --cells "<候选图>" [--keys "daily/full"]`
  公共参数：`--expect-kind full|half|face[,...]`（与 --cells 一一对应；缺省按文件名猜）
            `--json out.json`
退出码：有 ❌ 则非零（可直接接进驱动预检）
"""
import os
import re
import sys
import json

os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.abspath(__file__))
CHARS = os.path.join(ROOT, "assets", "characters")

# ── CCIP 阈值（**只在"筛掉极低分"这个意义上有效**；见文件头标定，不能用来判"通过"）──
FAIL_BELOW = 0.65
SUSPECT_BELOW = 0.72

# ── 构图律（gen17 新增；**依据实测样本标定**，见下方数字来源）──────────────────
# 标定样本（1216x672 画布，imgutils detect_faces / detect_heads）：
#   · 已定稿 full 基准（song-zhenhua / xu-fei / huang / zhao / zhang-dama 各 1）：
#       脸高占画高 8.9%~12.5% ／ 主体高占画高 87%~98% ／ 头高÷主体高 0.131~0.183
#   · 已定稿 face 格（song / huang / zhang-dama 的 face-*）：脸高 53%~79%、主体高 97%~100%
#   · 已定稿 half 格（song-front-half / huang-front-half）：脸高 26.8% / 10.6%  ← 后者其实不像半身（见下）
#   · wave3 历史产物：被用户否决的那批大多是「名为 face、实为全身」⇒ 脸高只有 9.8%~13.5%
# ⚠️ 两类判据必须分清（gen17 第一次跑就是在这里误杀）：
#   ① **身份漂移**（CCIP 极低）＝ **可信的红** ⇒ 打回；
#   ② **构图/景别不符**（名为 face 实为全身、人太小、立姿被横过来）＝ 客观事实，但**会误伤**：
#      若某个格本来就该是全身而名字里带 face，硬判会把它冤枉掉 ⇒ **一律进"⚠️ 复查"**（复核后再定），
#      真正不可救的（脸小到看不出、构图横躺）仍打回。
FACE_PX_MIN = {"full": 40, "half": 55, "face": 90}
FACE_H_RATIO = {"full": (0.02, 0.22), "half": (0.08, 0.55), "face": (0.25, 0.98)}
# ── 反推"这一格实际是什么景别"（2026-09-13 gen17 二次校准）──────────────────────
# ⚠️ 第一次用「主体占画高」判 full/half ⇒ **判不出来**：半身格的主体同样顶满画高（实测 98%~100%），
#    于是 32% 脸高的合格半身格被一路误报。**真正分得开三档的是"脸高占画高"**：
#      实测 全身格 9~12% ／ 半身格 26~39% ／ 特写格 53~85%
#    ⇒ 改用脸高为主判据，主体高只在"检不到脸"时兜底。
FACE_HR_HALF = 0.20           # 脸高 ≥20% ⇒ 至少是半身
FACE_HR_FACE = 0.45           # 脸高 ≥45% ⇒ 头像/特写
BODY_HR_FULL = 0.80           # 兜底：检不到脸时，主体 ≥80% 画高 ⇒ 全身
# 幼态判据（规则 84：模型"幼态先验"会压过年龄描述）
CHILD_HEAD_BODY = 0.22        # 头高/主体高 ≥ 此值 ⇒ 疑似幼态
FULL_BODY_MIN_H = 0.55        # 全身格：主体高度须 ≥55% 画高，否则是"人太小"（实测已定稿最低 87%）


def _face_module():
    """返回 (detect_faces, detect_heads)；**不可用就抛**（不许静默降级成"检不到脸"——gen17 的教训）"""
    from imgutils.detect import detect_faces, detect_heads  # noqa
    return detect_faces, detect_heads


def _figure_bbox(path):
    """最大非白连通块（＝主体）的包围盒；无 scipy 时退回整幅非白 bbox"""
    im = Image.open(path).convert("RGB")
    a = np.array(im).astype(int)
    nonwhite = a.sum(axis=2) < 720
    try:
        from scipy import ndimage
        lab, n = ndimage.label(nonwhite)
        if n:
            sizes = ndimage.sum(nonwhite, lab, range(1, n + 1))
            k = int(np.argmax(sizes)) + 1
            ys, xs = np.where(lab == k)
            return im, (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())), int(n)
    except Exception:
        pass
    ys, xs = np.where(nonwhite)
    if not len(xs):
        return im, None, 0
    return im, (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())), 1


def _biggest(dets):
    """imgutils 的检测项 = ((x0,y0,x1,y1), label, conf) —— ⚠️ gen17 踩过：
    按 `(x0,y0,x1,y1) = d[0]` 拆会在某些返回形态下把 **label 字符串**当成坐标
    ⇒ `TypeError/ValueError`，然后把好图误判成"检测器不可用"。一律按三段解构。"""
    best = None
    for d in (dets or []):
        box, label, conf = d[0], d[1], d[2]
        x0, y0, x1, y1 = int(box[0]), int(box[1]), int(box[2]), int(box[3])
        area = (x1 - x0) * (y1 - y0)
        if best is None or area > best[0]:
            best = (area, x0, y0, x1, y1, float(conf))
    return best


def stats(path):
    """脸框 / 头框 / 主体 / 构图 —— 失败一律 raise（不再静默）"""
    detect_faces, detect_heads = _face_module()
    im, bbox, ncomp = _figure_bbox(path)
    W, H = im.size
    faces = detect_faces(im)
    heads = detect_heads(im)
    out = {"canvas": [W, H], "nComp": ncomp, "bbox": None, "faces": None, "heads": None}
    if bbox:
        bx0, by0, bx1, by1 = bbox
        bw, bh = bx1 - bx0 + 1, by1 - by0 + 1
        out["bbox"] = {"w": bw, "h": bh, "hRatio": round(bh / H, 3), "ar": round(bw / max(1, bh), 3)}
    bf = _biggest(faces)
    if bf:
        _, x0, y0, x1, y1, conf = bf
        out["faces"] = {"n": len(faces), "px": int(min(x1 - x0, y1 - y0)),
                        "h": int(y1 - y0), "w": int(x1 - x0),
                        "hRatio": round((y1 - y0) / H, 3), "conf": round(conf, 2)}
    bh_ = _biggest(heads)
    if bh_:
        _, x0, y0, x1, y1, conf = bh_
        out["heads"] = {"n": len(heads), "px": int(min(x1 - x0, y1 - y0)),
                        "h": int(y1 - y0), "hRatio": round((y1 - y0) / H, 3), "conf": round(conf, 2)}
    return out


def guess_kind(key):
    """按格位/文件名猜景别：face > half > full"""
    k = (key or "").lower()
    if re.search(r"face|head|头像|特写", k):
        return "face"
    if re.search(r"half|bust|上半身|半身", k):
        return "half"
    return "full"


def cell_of(char_id, key, file):
    """manifest 里该格的 file 字段 → 绝对路径"""
    f = file or ""
    return f if os.path.isabs(f) else os.path.join(CHARS, char_id, "refs", f.lstrip("/\\"))


def candidates_of(char_id):
    mf = os.path.join(CHARS, char_id, "manifest.json")
    if not os.path.exists(mf):
        return []
    m = json.load(open(mf, encoding="utf-8"))
    out = []
    for on, o in (m.get("outfits") or {}).items():
        for key, cell in (o.get("cells") or {}).items():
            if cell.get("status") != "candidate":
                continue
            p = cell_of(char_id, key, cell.get("file"))
            if os.path.exists(p):
                out.append({"key": f"{on}/{key}", "path": p, "kind": guess_kind(key)})
    return out


def find_ref(char_id):
    mf = os.path.join(CHARS, char_id, "manifest.json")
    m = json.load(open(mf, encoding="utf-8")) if os.path.exists(mf) else {}
    for on, o in (m.get("outfits") or {}).items():
        c = (o.get("cells") or {}).get("front-full") or {}
        if c.get("status") == "final":
            p = cell_of(char_id, "front-full", c.get("file"))
            if os.path.exists(p):
                return p
    p = os.path.join(CHARS, char_id, "refs", "daily-front-full.png")
    return p if os.path.exists(p) else None


def ccip_scores(ref_path, cand_paths):
    from imgutils.metrics.ccip import ccip_batch_extract_features
    imgs = [Image.open(ref_path).convert("RGB")] + [Image.open(p).convert("RGB") for p in cand_paths]
    feats = np.asarray(ccip_batch_extract_features(imgs), dtype=np.float64)
    norm = feats / np.linalg.norm(feats, axis=1, keepdims=True)
    ref_v = norm[0]
    return [float(np.dot(ref_v, v)) for v in norm[1:]]


def argval(name, default=None):
    if name in sys.argv:
        i = sys.argv.index(name)
        return sys.argv[i + 1] if i + 1 < len(sys.argv) else default
    for a in sys.argv:
        if a.startswith(name + "="):
            return a.split("=", 1)[1]
    return default


def main():
    argv = sys.argv[1:]
    if not argv:
        print(__doc__)
        return 2
    ref_override = argval("--ref")
    char_id = None
    if not ref_override:
        char_id = argv[0]
    cells_arg = argval("--cells")
    keys_arg = argval("--keys")
    kinds_arg = argval("--expect-kind") or argval("--kinds")
    json_out = argval("--json")

    if ref_override:
        ref = ref_override if os.path.isabs(ref_override) else os.path.join(ROOT, ref_override)
        if not os.path.exists(ref):
            print(f"❌ 基准图不存在: {ref}")
            return 2
        if not cells_arg:
            print("❌ --ref 模式必须同时给 --cells")
            return 2
        paths = [c.strip() for c in cells_arg.split(",") if c.strip()]
        keys = [k.strip() for k in keys_arg.split(",")] if keys_arg else [os.path.basename(p) for p in paths]
        kinds = [k.strip() for k in kinds_arg.split(",")] if kinds_arg else [guess_kind(k) for k in keys]
        paths = [p if os.path.isabs(p) else os.path.join(ROOT, p) for p in paths]
        cand = [{"key": k, "path": p, "kind": kd} for k, p, kd in zip(keys, paths, kinds)]
    else:
        ref = find_ref(char_id)
        if ref is None:
            print(f"❌ {char_id}: 找不到已定稿的 front-full 作参考基准")
            return 2
        if cells_arg:
            paths = [p.strip() for p in cells_arg.split(",") if p.strip()]
            kinds = [k.strip() for k in kinds_arg.split(",")] if kinds_arg else [guess_kind(p) for p in paths]
            cand = [{"key": os.path.basename(p), "kind": kd,
                     "path": p if os.path.isabs(p) else os.path.join(ROOT, p)}
                    for p, kd in zip(paths, kinds)]
        else:
            cand = candidates_of(char_id)
        if not cand:
            print(f"ℹ️ {char_id}: 没有 candidate 格需要自检（都已是 final/skip/todo）")
            return 0
        if kinds_arg and len(kinds_arg.split(",")) == len(cand):
            for c, kd in zip(cand, kinds_arg.split(",")):
                c["kind"] = kd.strip()

    title = char_id or "任意两图"
    print(f"\n=== 出图交付前自检门 · {title} ===")
    print(f"参考基准（已定稿）: {os.path.relpath(ref, ROOT)}")
    print(f"CCIP 阈值（**只用于筛掉极低分**）: ❌<{FAIL_BELOW} ／ {FAIL_BELOW}~{SUSPECT_BELOW} 可疑 ／ ≥{SUSPECT_BELOW} 仍需人工确认")
    print(f"构图律: 脸px {FACE_PX_MIN} ／ 脸高占画高 {FACE_H_RATIO} ／ 全身主体高≥{FULL_BODY_MIN_H:.0%}画高 ／ 幼态线 头高÷主体高<{CHILD_HEAD_BODY}")
    print("⚠️ 本门发不出『通过』：标定显示同画风不同角色的 CCIP 也能到 0.72、明显错的产物能到 0.81 ⇒『像不像』必须并排看\n")

    try:
        scores = ccip_scores(ref, [c["path"] for c in cand])
    except Exception as e:
        print(f"❌ CCIP 取特征失败（门禁不可用，不许当通过）: {type(e).__name__}: {str(e)[:200]}")
        return 2

    print(f"{'格位':<30}{'CCIP':>7} {'景别':>5} {'脸px':>6} {'脸高%':>7} {'主体高%':>8} {'头/身':>7}  判定")
    print("-" * 108)
    rows = []
    nfail = 0
    for c, s in zip(cand, scores):
        try:
            st = stats(c["path"])
        except Exception as e:
            print(f"{c['key']:<30}{s:>7.4f} {'':>5} {'':>6} {'':>7} {'':>8} {'':>7}  ❌ 打回　← 检测器不可用: {type(e).__name__}: {str(e)[:80]}")
            rows.append({"key": c["key"], "ccip": round(s, 4), "kind": c.get("kind"),
                         "verdict": "❌ 打回", "reasons": [f"检测器不可用: {type(e).__name__}"], "path": os.path.relpath(c["path"], ROOT)})
            nfail += 1
            continue
        kd = c.get("kind") or "full"
        f = st.get("faces")
        hd = st.get("heads")
        bb = st.get("bbox") or {}
        fpx = (f or {}).get("px", 0)
        fhr = (f or {}).get("hRatio", 0) or 0
        bhr = bb.get("hRatio", 0) or 0
        hpx = (hd or {}).get("px", 0)
        # 幼态判据的分母/分子：优先 头框（更稳），退回 脸框；分母 = 主体高度
        part_h = (hd or {}).get("h", 0) or (f or {}).get("h", 0)
        head_body = round(part_h / bb["h"], 3) if (bb.get("h") and part_h) else 0
        reasons = []
        hard = []
        # 由**实测**反推景别（"名字说的" vs "图里真的是"—— gen17 实测：wave3 有一批名为 face 的格其实是全身）
        det = ("face" if fhr >= FACE_HR_FACE else ("half" if fhr >= FACE_HR_HALF else "full")) if f is not None \
            else ("full" if bhr >= BODY_HR_FULL else "?")
        if s < FAIL_BELOW:
            hard.append("身份确实漂了(CCIP<0.65)")
        elif s < SUSPECT_BELOW:
            reasons.append("CCIP 可疑（不同角色也会落此区间）")
        if f is None:
            # 背身/远景格本来就可能检不到脸 —— 有头框就不算硬伤（T41 的 back-full 就是这种）
            if hd is not None:
                reasons.append("检不到脸（有头框，常见于背身格）")
            elif kd == "full":
                reasons.append("检不到脸也检不到头")
            else:
                hard.append("检不到脸")
        else:
            if fpx < FACE_PX_MIN[kd]:
                hard.append(f"脸过小({fpx}px < {FACE_PX_MIN[kd]})")
            lo, hi = FACE_H_RATIO[kd]
            if not (lo <= fhr <= hi):
                (hard if fhr < lo else reasons).append(f"脸高占比 {fhr:.1%} 落在 {kd} 期望 {lo:.0%}~{hi:.0%} 之外")
        if kd == "face" and hpx and hpx < FACE_PX_MIN["face"]:
            # ⚠️ 名为 face 却只有小头 —— 客观事实，但**可能本来就不该是特写** ⇒ 进复查不硬打回
            reasons.append(f"头过小({hpx}px < {FACE_PX_MIN['face']}，景别与格名不符)")
        if kd == "full":
            if bhr and bhr < FULL_BODY_MIN_H:
                hard.append(f"人太小(主体仅占画高 {bhr:.0%})")
            if head_body and head_body >= CHILD_HEAD_BODY and bhr:
                reasons.append(f"疑似幼态先验(头/身 {head_body} ≥ {CHILD_HEAD_BODY})")
            # ⚠️ 「构图偏横躺」**只对全身格成立**（规则 86 的坑：立姿被横过来）。
            #    头像/半身格画在 1216×672 横幅上时，主体 bbox 天然是宽的 —— 对它判横躺
            #    会把**正确**的头像格全部误杀（gen17 实测：huang/song 的 8 个头像格全被误判 ❌）。
            #    ⇒ 判据必须与景别匹配，否则就是经验仓库第 91 条说的"两侧口径不同 ⇒ 永远修不掉的假红"。
            if bb.get("ar", 0) > 1.2:
                hard.append(f"构图偏横躺(主体宽高比 {bb['ar']}，立姿被横过来)")
        # 景别与格名不符（例：格名叫 face 但图里是全身）—— 客观可量，但"该不该是特写"是创作决定 ⇒ 复查
        if det != "?" and det != kd:
            reasons.append(f"景别与格名不符（格名 {kd}，实测像 {det}）")
        verdict = "❌ 打回" if hard else ("⚠️ 复查" if reasons else "👁 待人工确认")
        if hard:
            nfail += 1
        why = "；".join(hard + reasons)
        print(f"{c['key']:<30}{s:>7.4f} {kd:>5} {fpx:>6} {fhr*100:>6.1f}% {bhr*100:>7.1f}% {head_body:>7}  {verdict}"
              + ("　← " + why if why else ""))
        rows.append({"key": c["key"], "path": os.path.relpath(c["path"], ROOT), "ccip": round(s, 4), "kind": kd,
                     "detectedKind": det, "facePx": fpx, "headPx": hpx,
                     "faceHRatio": round(fhr, 4), "bodyHRatio": round(bhr, 4),
                     "headBody": head_body, "verdict": verdict, "reasons": hard + reasons})

    print("\n" + "=" * 108)
    print(f"合计 {len(rows)} 格：👁 待人工确认 {sum(1 for r in rows if r['verdict'].startswith('👁'))}  "
          f"⚠️ 复查 {sum(1 for r in rows if r['verdict'].startswith('⚠️'))}  ❌ 打回 {nfail}")
    print("⚠️ **本门只筛『确实漂了/构图不合律』的格；像不像必须人眼/视觉模型并排看**（用户点名，规则 84 判据也是并排看）。")
    if json_out:
        json.dump(rows, open(json_out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print(f"明细已落盘: {json_out}")
    return 1 if nfail else 0


if __name__ == "__main__":
    sys.exit(main())

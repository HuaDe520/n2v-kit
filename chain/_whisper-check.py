# -*- coding: utf-8 -*-
"""H3 出片音频抽检：转写 mp4 → txt（用于验证对白块念对否、有无指令泄漏）
用法: python _whisper-check.py <媒体文件> [输出txt]
"""
import sys, os, time
from faster_whisper import WhisperModel

MEDIA = sys.argv[1] if len(sys.argv) > 1 else "D:/dsh/output/comfy/ep01-test_00001_.mp4"
OUT_TXT = sys.argv[2] if len(sys.argv) > 2 else MEDIA.rsplit(".", 1)[0] + ".whisper.txt"
MODEL = "C:/Users/Administrator/.cache/modelscope/models/gpustack--faster-whisper-medium/snapshots/master"

def main():
    t0 = time.time()
    model = None
    for dev in ("cuda", "cpu"):
        try:
            print(f"loading on {dev}...", flush=True)
            model = WhisperModel(MODEL, device=dev, compute_type="float16" if dev == "cuda" else "int8")
            print(f"loaded on {dev}", flush=True)
            break
        except Exception as e:
            print(f"{dev} fail: {str(e)[:150]}", flush=True)
    if model is None:
        print("NO DEVICE", flush=True); sys.exit(1)
    segments, info = model.transcribe(MEDIA, language="zh", vad_filter=True, beam_size=5)
    lines = []
    for seg in segments:
        lines.append(f"[{seg.start:6.2f}-{seg.end:6.2f}] {seg.text.strip()}")
    txt = "\n".join(lines)
    with open(OUT_TXT, "w", encoding="utf-8") as f:
        f.write(txt + "\n")
    print("--- transcript ---")
    print(txt)
    print("--- end ---")
    print(f"duration={info.duration:.2f}s, segs={len(lines)}, elapsed={time.time()-t0:.1f}s -> {OUT_TXT}")

main()

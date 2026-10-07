# -*- coding: utf-8 -*-
r"""_music-probe.py —— **音乐/配乐检测器**（2026-09-12 gen12 新建，回应用户「你能不能检测到」）

为什么要单独做一个：既有的 `_bgm-probe.py` 只看"整段像不像音乐"（谱平坦度/谱质心/低频占比），
它抓得住**低频嗡鸣**型幻觉 BGM（那正是 P003 的病），但**抓不住"有调性、有节拍的配乐铺底"**——
配乐往往中频丰富、谱质心不低，于是被判成"环境音"漏过去。
用户这次点名的是「p001b 结尾，视角转入房间时，有音乐，虽然没有人声」⇒ 必须换判据。

⚠️ 校准记录（**第一版在纯粉噪上误报**，见下）：
  · 只用「音高稳定性 + 音级集中度」→ 粉噪也命中（自相关在噪声里也能找到弱峰）。
  · **加"谐波结构 + 音高持续时长"才区分得开**（见判据④⑤）。校准样本：
    静音 → 环境音 ✅／粉噪 → 环境音 ✅（修前误报配乐）／220Hz 正弦 → 配乐 ✅／三和弦 → 配乐 ✅。

五条判据（任一强命中即报警）：
  ① 有音高帧占比（自相关峰 >0.5 才算真音高）
  ② **音高持续时长**：同一音级连续保持 ≥0.4s 的段总占比（乐音"拖得住"，噪声拖不住）
  ③ 音级集中度：MIDI 音级直方图归一化熵（<0.72 像调式）
  ④ **谐波结构**：谱能量落在 f0 的 2~5 次谐波位置的占比（乐音/人声高，噪声低）
  ⑤ 节拍规律性：能量包络自相关在 0.3~1.5s 的最大峰

用法:
  & 'C:\Python314\python.exe' -X utf8 _music-probe.py <媒体> [起始秒] [时长秒]
  例: & 'C:\Python314\python.exe' -X utf8 _music-probe.py videos\ep01\EP01-full.mp4 14.3 2.8
"""
import sys, os, subprocess, tempfile
import numpy as np

def wav_of(media, start=None, dur=None):
    w = os.path.join(tempfile.gettempdir(), "_music_" + os.path.basename(media) + ".wav")
    args = ["ffmpeg", "-hide_banner", "-v", "error", "-y"]
    if start is not None:
        args += ["-ss", str(start)]
    args += ["-i", media]
    if dur is not None:
        args += ["-t", str(dur)]
    args += ["-vn", "-ac", "1", "-ar", "32000", w]
    subprocess.run(args, check=True)
    return w

def read_wav(path):
    raw = subprocess.run(["ffmpeg", "-hide_banner", "-v", "error", "-i", path,
                          "-f", "f32le", "-ac", "1", "-ar", "16000", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype="<f4"), 16000

def analyze(x, sr, win=1024, hop=256, fmin=60, fmax=1000):
    lo, hi = int(sr / fmax), int(sr / fmin)
    freqs, rmss, flats, harms = [], [], [], []
    for i in range(0, len(x) - win, hop):
        fr = x[i:i + win].astype(np.float64)
        fr = fr - fr.mean()
        r = float(np.sqrt((fr ** 2).mean()))
        rmss.append(r)
        if r < 1e-4:
            freqs.append(0.0); flats.append(1.0); harms.append(0.0); continue
        ac = np.correlate(fr, fr, mode="full")[win - 1:]
        ac = ac / (ac[0] + 1e-12)
        seg = ac[lo:min(hi, len(ac))]
        k = int(np.argmax(seg)) + lo if len(seg) else 0
        f0 = sr / k if (k and ac[k] > 0.50) else 0.0        # ① 阈值抬到 0.5
        freqs.append(f0)
        # 谱
        mag = np.abs(np.fft.rfft(fr * np.hanning(win)))
        mag = mag / (mag.sum() + 1e-12)
        nz = mag[mag > 0]
        flats.append(float(np.exp(np.log(nz).mean()) / (nz.mean() + 1e-12)))   # 谱平坦度
        if f0 > 0:                                          # ④ 谐波占比
            tot = 0.0; hsum = 0.0
            binw = sr / win
            for h in range(1, 6):
                c = f0 * h
                if c >= sr / 2: break
                b = int(round(c / binw))
                w0, w1 = max(0, b - 1), min(len(mag), b + 2)
                hsum += float(mag[w0:w1].sum())
                tot += float(mag[w0:w1].sum())
            # 分母＝全带能量（只统计 60~6000Hz）
            band = mag[int(60 / binw):int(min(6000, sr / 2) / binw)]
            harms.append(hsum / (band.sum() + 1e-12))
        else:
            harms.append(0.0)
    return (np.array(freqs), np.array(rmss), np.array(flats), np.array(harms),
            np.arange(len(freqs)) * hop / sr)

def report(media, start=None, dur=None, label=""):
    w = wav_of(media, start, dur)
    x, sr = read_wav(w)
    if len(x) < sr * 0.5:
        print(f"{label or media}: 太短，跳过"); return
    freqs, rms, flats, harms, times = analyze(x, sr)
    voiced = freqs > 0
    vrate = float(voiced.mean()) if len(voiced) else 0.0
    vf = freqs[voiced]
    med_jump = float(np.median(np.abs(np.diff(12 * np.log2(vf / 440.0) + 69)))) if len(vf) > 1 else 99.0

    # ② 音高持续：同一音级（±0.5 半音）连续保持 ≥0.4s
    hop_s = 256 / sr
    need = max(1, int(0.4 / hop_s))
    hold = 0; best = 0; prev = None
    for f in freqs:
        if f > 0 and prev is not None and abs(12 * np.log2(f / prev)) < 0.5:
            hold += 1; best = max(best, hold)
        else:
            hold = 0
        prev = f if f > 0 else None
    hold_ratio = best * hop_s / max(1e-6, len(x) / sr)

    # ③ 音级熵
    if len(vf) >= 8:
        pcs = np.round(12 * np.log2(vf / 440.0) + 69).astype(int) % 12
        h = np.bincount(pcs, minlength=12).astype(float); p = h / h.sum()
        ent = float(-(p[p > 0] * np.log2(p[p > 0])).sum() / np.log2(12))
    else:
        ent = 1.0

    # ④ 谐波占比（只在有音高帧上取中位）
    harm_med = float(np.median(harms[voiced])) if voiced.any() else 0.0
    flat_med = float(np.median(flats[voiced])) if voiced.any() else 1.0

    # ⑤ 节拍
    env = rms - rms.mean()
    if len(env) > 40 and env.std() > 1e-6:
        ae = np.correlate(env, env, mode="full")[len(env) - 1:]
        ae = ae / (ae[0] + 1e-12)
        a, b = int(0.3 / hop_s), min(int(1.5 / hop_s), len(ae) - 1)
        beat = float(ae[a:b].max()) if b > a else 0.0
    else:
        beat = 0.0

    hit = []
    # ⑥ 🆕 2026-09-12 gen13 **频谱护栏**（校准本代实测到的两类误报；硬规则 74：尺子本身要先校准）
    #   误报 A＝**低频轰鸣被当成配乐**：实测 P014 打击段 `t=1.6~2.4s` 频谱重心 **103Hz**、<120Hz 能量占 **87.6%**
    #     ⇒ 那是打击/风声的低频轰鸣（音效），不是配乐；真正的配乐重心在中频（对照 P013c 环境音 3303Hz）。
    #   误报 B＝**持续人声被当成配乐**：实测 P014b（许飞在说话）音高帧 64.6%/跳变 0.20/谐波 0.323 **三条全中**，
    #     但它的 f0 在 111~970Hz 之间抖、音级熵 0.825 ⇒ 明显是人声不是唱奏。
    #     ⇒ 给"音高稳定+有谐波"那条**加"音级集中 + f0 半音四分位距小"双护栏**。
    N = 2048
    hann = np.hanning(N)
    cents, lowr = [], []
    for i in range(0, max(1, len(x) - N), N // 2):
        S = np.abs(np.fft.rfft(x[i:i + N] * hann)) ** 2
        fr_ax = np.fft.rfftfreq(N, 1 / sr)
        if S.sum() <= 0:
            continue
        cents.append(float((fr_ax * S).sum() / S.sum()))
        lowr.append(float(S[fr_ax < 120].sum() / S.sum()))
    cent_med = float(np.median(cents)) if cents else 0.0
    sub120 = float(np.median(lowr)) if lowr else 0.0
    # ⚠️ 护栏必须**对齐它要判定的那些帧**：`hold_ratio` 判的是"音高被拖住"的帧，
    #   而低频轰鸣常常只占窗口里的一小段 ⇒ 拿"全时段中位数"当护栏会漏判
    #   （实测：P014 整条 3.42s 的 <120Hz 中位数不高，但被标记的 t=1.6~2.4s 高达 87.6%）。
    #   ⇒ 改成"**逐帧低频占比里，音高帧上的中位数**"，并同时保留"局部最大 1s 窗口"作为兜底。
    sub120_voiced = sub120
    try:
        step = N // 2
        arr = np.array(lowr)
        vr = np.array([1 if f > 0 else 0 for f in freqs[:len(arr)]])
        if len(arr) == len(vr) and vr.sum() >= 3:
            sub120_voiced = float(np.median(arr[vr == 1]))
        elif len(arr) >= 2:
            w = max(1, int(round(1.0 / (step / sr))))
            sub120_voiced = float(max(arr[i:i + w].mean() for i in range(0, len(arr) - w + 1)))
    except Exception:
        pass
    sub_bass = (cent_med < 200 and sub120 > 0.6) or (sub120_voiced > 0.6)
    # f0 的**半音四分位距**：说话的音高抖得厉害（实测 P014b 的 f0 在 111~970Hz 之间跑，IQR 很大），
    # 唱/奏则集中 ⇒ 用它与"音级熵"一起给"音高稳定+有谐波"那条加护栏（防人声误报）。
    semi_iqr = float(np.percentile(12 * np.log2(vf / 440.0), 75) - np.percentile(12 * np.log2(vf / 440.0), 25)) if len(vf) > 3 else 99.0

    if vrate > 0.40 and med_jump < 1.6 and harm_med > 0.18 and ent < 0.80 and semi_iqr < 3.0:
        hit.append("音高稳定+有谐波")
    if hold_ratio > 0.18 and not sub_bass:
        hit.append(f"音高拖得住({hold_ratio*100:.0f}%)")
    if ent < 0.72 and len(vf) >= 8 and harm_med > 0.18:
        hit.append("音级集中")
    if beat > 0.42 and not sub_bass:
        hit.append("有节拍")
    if sub_bass:
        verdict = "🔊 低频轰鸣（打击/风噪音效，非配乐）"
    else:
        verdict = "🎵 疑似配乐/BGM" if len(hit) >= 1 else "✅ 像环境音/语音"

    print(f"{label or os.path.basename(media):<38} 音高帧{vrate*100:5.1f}%  跳变{med_jump:5.2f}半音  "
          f"拖住{hold_ratio*100:5.1f}%  音级熵{ent:5.3f}  谐波{harm_med:5.3f}  平坦{flat_med:5.3f}  "
          f"节拍{beat:5.3f}  重心{cent_med:6.0f}Hz  <120Hz{sub120*100:5.1f}% → {verdict}"
          + (f"  [{'+'.join(hit)}]" if hit else ""))

if __name__ == "__main__":
    args = sys.argv[1:]
    if not args:
        print(__doc__); sys.exit(0)
    media = args[0]
    st = float(args[1]) if len(args) > 1 else None
    du = float(args[2]) if len(args) > 2 else None
    report(media, st, du)

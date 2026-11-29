#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
n2v 视频读取核心（下载 → 转写 → 抓帧）
=======================================

为什么存在：agent「看视频」时最常见的偷懒是只读标题/简介就下结论。
本工具强制走完整链路：拿视频本体 → 拿到逐句转写（带时间戳）→ 需要画面时按时间抓帧。
所有产物落盘缓存，重复调用不重复下载/转写。

用法（CLI，供 n2v_video 工具调用；也可人肉跑）：
  videoread.py read       --source <url|BV|path>           读视频：下载+转写+自动抽帧
  videoread.py probe      --source <url|BV|path>           只看元数据（不下载）
  videoread.py transcript --source <...> [--grep 词] [--start 12] [--end 45]
  videoread.py frames     --source <...> [--times "1:20,3:45"] [--grep 词]
                          [--scene 0.3] [--every 15] [--max 12] [--no-grid]
  videoread.py list                                        列出已缓存视频

设计约束（与 n2v 既有实践一致）：
- B 站：优先复用本机已登录 Edge（CDP 9223，headless 启动）拿 1080p + AI 字幕；
  失败则退回匿名 HTTP（480p）并用 faster-whisper 转写。
- 转写：有官方/AI 字幕优先用字幕（秒级、免 GPU）；没有才 faster-whisper medium（CUDA→CPU）。
- 抓帧：ffmpeg 精确定位；帧上烧时间码；多帧自动拼 3 列网格图，省 agent 读图 token。
- 输出：stdout 只输出一行 JSON（机器可读），所有进度走 stderr。
"""
import argparse
import atexit
import hashlib
import io
import json
import math
import os
import re
import shutil
import socket
import subprocess
import sys
import time
import traceback
from datetime import datetime
from urllib.parse import urlsplit, parse_qs

# ----------------------------------------------------------------------------
# 环境常量
# ----------------------------------------------------------------------------
WORK_ROOT = os.environ.get("N2V_VIDEO_DIR") or r"D:\dsh\video-reads"
PY = sys.executable

FFMPEG_CANDS = [
    os.environ.get("N2V_FFMPEG") or "",
    r"D:\dsh\ffmpeg\ffmpeg-9.0.1-essentials_build\bin\ffmpeg.exe",
    shutil.which("ffmpeg") or "",
]
FFPROBE_CANDS = [
    os.environ.get("N2V_FFPROBE") or "",
    r"D:\dsh\ffmpeg\ffmpeg-9.0.1-essentials_build\bin\ffprobe.exe",
    shutil.which("ffprobe") or "",
]
FONT_CANDS = [
    r"D:\dsh\fonts\NotoSansSC-Regular.ttf",
    r"C:\Windows\Fonts\msyh.ttc",
    r"C:\Windows\Fonts\simhei.ttf",
]
WHISPER_MODEL_CANDS = [
    r"C:\Users\Administrator\.cache\modelscope\models\gpustack--faster-whisper-medium\snapshots\master",
    r"C:\Users\Administrator\.cache\modelscope\models\AI-ModelScope--faster-whisper-medium\snapshots\master",
    r"C:\Users\Administrator\.cache\modelscope\models\keepitsimple--faster-whisper-medium\snapshots\master",
]
TORCH_LIB = r"D:\dsh\ComfyUI\venv\Lib\site-packages\torch\lib"

# B 站风控实测：带完整 "(KHTML, like Gecko)" 的 UA 从 python 直连会 412；
# 这个精简 UA 匿名可通（playurl 480p），CDN 下载也不挑 UA。
UA_API = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36"
UA_BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
EDGE_CANDS = [
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
]
CDP_PORT = 9223
CDP_PROFILE = os.path.join(os.environ.get("LOCALAPPDATA", r"C:\Users\Administrator\AppData\Local"), "dsh-edge-cdp")
BILI_REF = "https://www.bilibili.com/"
MAX_MB_DEFAULT = 600
SCHEMA = 1


# ----------------------------------------------------------------------------
# 小工具
# ----------------------------------------------------------------------------
def log(msg=""):
    print(f"[video] {msg}", file=sys.stderr, flush=True)


def now_iso():
    return datetime.now().astimezone().isoformat(timespec="seconds")


def pick(cands):
    for c in cands:
        if c and os.path.exists(c):
            return c
    return None


FFMPEG = pick(FFMPEG_CANDS)
FFPROBE = pick(FFPROBE_CANDS)
FONT = pick(FONT_CANDS)


def run(cmd, timeout=600, cwd=None):
    """跑外部命令，绝不把子进程输出打到 stdout（stdout 只留给最终 JSON）。"""
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace",
                           timeout=timeout, cwd=cwd, creationflags=flags)
        return r.returncode, (r.stdout or "") + (r.stderr or "")
    except subprocess.TimeoutExpired:
        return 124, "timeout"
    except Exception as e:  # noqa: BLE001
        return 1, str(e)


def ffmpeg(args, timeout=900):
    return run([FFMPEG, "-hide_banner", "-nostdin", *args], timeout=timeout)


def ffmpeg_filter(args, timeout=900):
    """滤镜参数里带逗号/方括号时，用 -filter_complex 路径；这里只是薄封装。"""
    return ffmpeg(["-y", *args], timeout=timeout)


def fmt_clock(sec):
    """秒 → 12:34 / 1:02:03（转写行首、帧标签用）"""
    sec = max(0.0, float(sec or 0))
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = int(sec % 60)
    return f"{h:d}:{m:02d}:{s:02d}" if h else f"{m:02d}:{s:02d}"


def fmt_srt(sec):
    sec = max(0.0, float(sec or 0))
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = int(sec % 60)
    ms = int(round((sec - int(sec)) * 1000))
    if ms >= 1000:
        s, ms = s + 1, ms - 1000
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def parse_ts(s):
    """'12' / '12.5' / '1:20' / '01:02:03.5' → 秒"""
    s = str(s).strip()
    if not s:
        return None
    if ":" in s:
        parts = [float(x) for x in s.split(":")]
        sec = 0.0
        for p in parts:
            sec = sec * 60 + p
        return sec
    return float(s)


def parse_ts_list(s):
    out = []
    for chunk in re.split(r"[,，;\s]+", str(s or "")):
        if not chunk:
            continue
        v = parse_ts(chunk)
        if v is not None and v >= 0:
            out.append(round(v, 3))
    return out


def sha1_short(s, n=10):
    return hashlib.sha1(s.encode("utf-8", "replace")).hexdigest()[:n]


def ensure_dir(p):
    os.makedirs(p, exist_ok=True)
    return p


def read_json(path, default=None):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:  # noqa: BLE001
        return default


def write_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def write_text(path, text):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    os.replace(tmp, path)


# ----------------------------------------------------------------------------
# HTTP（requests 惰性导入）
# ----------------------------------------------------------------------------
def http_session():
    import requests
    s = requests.Session()
    s.headers.update({
        "User-Agent": UA_API,
        "Referer": BILI_REF,
        "Accept": "*/*",
        "Accept-Language": "zh-CN,zh;q=0.9",
    })
    return s


_SESSION = None


def session():
    global _SESSION
    if _SESSION is None:
        _SESSION = http_session()
    return _SESSION


def http_json(url, headers=None, timeout=30):
    r = session().get(url, headers=headers or {}, timeout=timeout)
    r.raise_for_status()
    return r.json()


def download_stream(url, dest, referer=None, headers=None, timeout=300, retries=3):
    """流式下载到 dest（不带 cookie 也能下 B 站 CDN；Referer 必须）。"""
    h = {"User-Agent": UA_API, "Accept": "*/*"}
    if referer:
        h["Referer"] = referer
    if headers:
        h.update(headers)
    last = None
    for attempt in range(1, retries + 1):
        try:
            with session().get(url, headers=h, stream=True, timeout=timeout) as r:
                if r.status_code not in (200, 206):
                    raise RuntimeError(f"HTTP {r.status_code}")
                tmp = dest + ".part"
                total = 0
                with open(tmp, "wb") as f:
                    for chunk in r.iter_content(1024 * 256):
                        if not chunk:
                            continue
                        f.write(chunk)
                        total += len(chunk)
                if total < 1024:
                    raise RuntimeError(f"too small: {total}B")
                clen = r.headers.get("content-length")
                if clen and clen.isdigit() and total < int(clen) * 0.95 and r.status_code == 200:
                    raise RuntimeError(f"incomplete: {total}/{clen}")
                os.replace(tmp, dest)
                return total
        except Exception as e:  # noqa: BLE001
            last = e
            log(f"  下载重试 {attempt}/{retries}：{str(e)[:120]}")
            time.sleep(1.2 * attempt)
    raise RuntimeError(f"下载失败：{last}")


# ----------------------------------------------------------------------------
# B 站
# ----------------------------------------------------------------------------
BV_RE = re.compile(r"(BV[0-9A-Za-z]{10})")


def bv_from(s):
    m = BV_RE.search(str(s or ""))
    return m.group(1) if m else None


def bili_view(bv, headers=None):
    j = http_json(f"https://api.bilibili.com/x/web-interface/view?bvid={bv}", headers=headers)
    if j.get("code") != 0 or not j.get("data"):
        raise RuntimeError(f"view 失败 code={j.get('code')} {j.get('message')}")
    return j["data"]


def bili_playurl(bv, cid, headers=None):
    u = f"https://api.bilibili.com/x/player/playurl?bvid={bv}&cid={cid}&fnval=4048&fnver=0&fourk=1"
    j = http_json(u, headers=headers)
    if j.get("code") != 0 or not j.get("data"):
        raise RuntimeError(f"playurl 失败 code={j.get('code')} {j.get('message')}")
    return j["data"]


def codec_rank(codec):
    c = str(codec or "").lower()
    if c.startswith("avc1") or c.startswith("avc"):
        return 0  # h264 兼容性最好
    if c.startswith("hev") or c.startswith("hvc"):
        return 1
    if c.startswith("av01"):
        return 2
    return 3


def pick_streams(dash, max_height=1080, max_mb=MAX_MB_DEFAULT, duration=0):
    """按「优先 h264 / 不超清晰度上限 / 不超体积预算」挑视频流 + 最佳音频流。"""
    best = {}
    for v in dash.get("video") or []:
        h = int(v.get("height") or 0)
        if h <= 0 or h > max_height:
            continue
        key = (codec_rank(v.get("codecs")), -(int(v.get("bandwidth") or 0)))
        if h not in best or key < best[h][0]:
            best[h] = (key, v)
    if not best:
        raise RuntimeError(f"没有 ≤{max_height}p 的视频流（可能需登录/大会员）")

    def est_mb(v):
        try:
            return (int(v.get("bandwidth") or 0) / 8.0) * float(duration or 0) / 1e6
        except Exception:  # noqa: BLE001
            return 0.0

    chosen = None
    for h in sorted(best.keys(), reverse=True):
        v = best[h][1]
        if est_mb(v) <= max_mb or h <= 480:
            chosen = v
            break
    if chosen is None:
        chosen = best[min(best.keys())][1]
    au = sorted(dash.get("audio") or [], key=lambda a: int(a.get("bandwidth") or 0))
    audio = au[-1] if au else None
    return chosen, audio, est_mb(chosen)


def bili_subtitles(bv, cid, page, duration=0):
    """从当前页面（已登录）拿字幕列表 + 下载中文 JSON。

    ⚠️ 实测 B 站 AI 字幕会串台（2026-10-21：ComfyUI 教程拿到的字幕是别的视频的
    「车主给新车泼鸡血」，只有 20 段/盖到 31s）。所以必须做覆盖度校验：
    末尾时间不够长、段数明显偏少 ⇒ 判定不可用，回退 whisper。
    """
    try:
        j = page.request.get(f"https://api.bilibili.com/x/player/v2?bvid={bv}&cid={cid}").json()
    except Exception as e:  # noqa: BLE001
        log(f"  取字幕列表失败：{str(e)[:120]}")
        return None
    subs = ((j.get("data") or {}).get("subtitle") or {}).get("subtitles") or []
    if not subs:
        return None
    prefer = [s for s in subs if str(s.get("lan", "")).lower() in ("zh-cn", "ai-zh", "zh-hans")]
    target = (prefer or subs)[0]
    url = target.get("subtitle_url") or ""
    if url.startswith("//"):
        url = "https:" + url
    if not url:
        return None
    try:
        data = json.loads(page.request.get(url).text())
        body = data.get("body") or []
        segs = []
        for b in body:
            t = str(b.get("content") or "").replace("\n", " ").strip()
            if not t:
                continue
            segs.append({
                "i": len(segs) + 1,
                "start": round(float(b.get("from") or 0), 3),
                "end": round(float(b.get("to") or 0), 3),
                "text": t,
            })
        if not segs:
            return None
        last = max(s["end"] for s in segs)
        need_segs = max(6, int(float(duration or 0) / 60.0))
        if duration and (last < duration * 0.80 or len(segs) < need_segs):
            log(f"  ⚠️ 官方/AI 字幕不可信（只盖到 {last:.0f}s/{duration:.0f}s、{len(segs)} 段）→ 弃用，改 whisper")
            return None
        return {"source": "bilibili-subtitle:" + str(target.get("lan") or "?"), "segments": segs}
    except Exception as e:  # noqa: BLE001
        log(f"  字幕下载失败：{str(e)[:120]}")
        return None


# ----------------------------------------------------------------------------
# Edge CDP（复用本机已登录 profile；headless 启动，不抢前台）
# ----------------------------------------------------------------------------
_PW = None
_PWB = None
_PAGE = None


def port_open(port, timeout=1.0):
    try:
        s = socket.create_connection(("127.0.0.1", port), timeout=timeout)
        s.close()
        return True
    except OSError:
        return False


def edge_boot():
    if port_open(CDP_PORT):
        return True
    edge = pick(EDGE_CANDS)
    if not edge:
        log("  未找到 Edge，跳过浏览器通道")
        return False
    if not os.path.isdir(CDP_PROFILE):
        log(f"  CDP profile 不存在：{CDP_PROFILE}")
        return False
    args = [edge, "--headless=new", f"--remote-debugging-port={CDP_PORT}",
            "--user-data-dir=" + CDP_PROFILE, "--no-first-run", "--no-default-browser-check",
            "--disable-blink-features=AutomationControlled", "--disable-gpu", "about:blank"]
    try:
        subprocess.Popen(args, close_fds=True,
                         creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except Exception as e:  # noqa: BLE001
        log(f"  启动 Edge 失败：{str(e)[:120]}")
        return False
    for _ in range(50):
        time.sleep(0.4)
        if port_open(CDP_PORT):
            return True
    log("  Edge CDP 启动超时")
    return False


def browser_page(allow_boot=True):
    """返回一个已暖好 B 站首页的 page（复用 CDP 常驻浏览器）；失败返回 None。"""
    global _PW, _PWB, _PAGE
    if _PAGE is not None:
        return _PAGE
    if not allow_boot and not port_open(CDP_PORT):
        return None
    if not allow_boot:
        pass
    if not edge_boot():
        return None
    try:
        from playwright.sync_api import sync_playwright
        if _PW is None:
            _PW = sync_playwright().start()
        if _PWB is None:
            _PWB = _PW.chromium.connect_over_cdp(f"http://127.0.0.1:{CDP_PORT}")
        ctx = _PWB.contexts[0] if _PWB.contexts else _PWB.new_context()
        page = ctx.new_page()
        page.goto(BILI_REF, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_timeout(1200)
        _PAGE = page
        return page
    except Exception as e:  # noqa: BLE001
        log(f"  连接 Edge CDP 失败：{str(e)[:160]}")
        return None


def browser_close():
    global _PAGE, _PWB, _PW
    try:
        if _PAGE is not None:
            _PAGE.close()
    except Exception:  # noqa: BLE001
        pass
    _PAGE = None
    try:
        if _PWB is not None:
            _PWB.close()
    except Exception:  # noqa: BLE001
        pass
    _PWB = None
    try:
        if _PW is not None:
            _PW.stop()
    except Exception:  # noqa: BLE001
        pass
    _PW = None


atexit.register(browser_close)


# ----------------------------------------------------------------------------
# 源解析
# ----------------------------------------------------------------------------
def resolve_source(source):
    s = str(source or "").strip().strip('"').strip("'")
    if not s:
        raise RuntimeError("缺少 source（B 站链接/BV 号/本地视频路径/任意 URL）")
    # 1) 已读过的视频目录 / id
    for cand in (s, os.path.join(WORK_ROOT, s)):
        if os.path.isdir(cand) and os.path.exists(os.path.join(cand, "meta.json")):
            return {"kind": "cached", "dir": os.path.abspath(cand), "id": os.path.basename(os.path.abspath(cand))}
    # 2) 本地文件
    if os.path.isfile(s):
        return {"kind": "local", "path": os.path.abspath(s)}
    # 3) B 站
    bv = bv_from(s)
    if bv:
        page_no = 1
        try:
            pu = urlsplit(s)
            q = parse_qs(pu.query or "")
            if q.get("p"):
                page_no = max(1, int(q["p"][0]))
        except Exception:  # noqa: BLE001
            pass
        return {"kind": "bilibili", "bvid": bv, "page": page_no, "url": s if s.startswith("http") else f"https://www.bilibili.com/video/{bv}"}
    # 4) 任意 URL
    if re.match(r"^https?://", s, re.I):
        return {"kind": "url", "url": s}
    raise RuntimeError(f"无法识别 source：{s}（支持 B 站 BV/链接、本地视频、http(s) 链接）")


def workdir_for(res):
    if res["kind"] == "cached":
        return res["dir"]
    if res["kind"] == "bilibili":
        wid = res["bvid"] + (f"-p{res['page']}" if res.get("page", 1) > 1 else "")
    elif res["kind"] == "local":
        wid = "local-" + sha1_short(res["path"], 10)
    else:
        wid = "url-" + sha1_short(res["url"], 10)
    return os.path.join(WORK_ROOT, wid)


# ----------------------------------------------------------------------------
# 下载 / 准备视频
# ----------------------------------------------------------------------------
def ffprobe_info(path):
    if not FFPROBE:
        return {}
    code, out = run([FFPROBE, "-v", "error", "-print_format", "json",
                     "-show_format", "-show_streams", path], timeout=60)
    if code != 0:
        return {}
    try:
        j = json.loads(out)
    except Exception:  # noqa: BLE001
        return {}
    dur = 0.0
    try:
        dur = float((j.get("format") or {}).get("duration") or 0)
    except Exception:  # noqa: BLE001
        dur = 0.0
    w = h = 0
    for st in j.get("streams") or []:
        if st.get("codec_type") == "video" and not st.get("disposition", {}).get("attached_pic"):
            w = int(st.get("width") or 0)
            h = int(st.get("height") or 0)
            if not dur:
                try:
                    dur = float(st.get("duration") or 0)
                except Exception:  # noqa: BLE001
                    pass
            break
    return {"duration": round(dur, 3), "width": w, "height": h}


def ytdlp_download(url, outdir, max_height=1080):
    """通用链接下载（B 站兜底 / 其他站点）。返回视频路径。"""
    import yt_dlp
    os.makedirs(outdir, exist_ok=True)
    opts = {
        "outtmpl": os.path.join(outdir, "source.%(ext)s"),
        "format": f"bestvideo[height<={max_height}]+bestaudio/best[height<={max_height}]/best",
        "merge_output_format": "mp4",
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "concurrent_fragment_downloads": 4,
        "retries": 3,
        "noplaylist": True,
    }
    if FFMPEG:
        opts["ffmpeg_location"] = os.path.dirname(FFMPEG)
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(url, download=True)
    path = None
    for ext in ("mp4", "mkv", "webm"):
        p = os.path.join(outdir, "source." + ext)
        if os.path.exists(p):
            path = p
            break
    if not path:
        raise RuntimeError("yt-dlp 下载完成但找不到输出文件")
    return path, info


def mux_streams(v_path, a_path, out_path):
    if a_path and os.path.exists(a_path):
        code, out = ffmpeg(["-y", "-i", v_path, "-i", a_path, "-c", "copy",
                            "-map", "0:v:0", "-map", "1:a:0", out_path], timeout=900)
    else:
        code, out = ffmpeg(["-y", "-i", v_path, "-c", "copy", out_path], timeout=900)
    if code != 0 or not os.path.exists(out_path) or os.path.getsize(out_path) < 1024:
        raise RuntimeError("ffmpeg 合流失败：" + out[-400:])
    return os.path.getsize(out_path)


def prepare_bilibili(res, wd, opts):
    """下载 B 站视频 + 元数据；返回 (meta, subtitle_segments_or_None)。"""
    bv, page_no = res["bvid"], int(res.get("page") or 1)
    quality_max = {"best": 1080, "2160": 2160, "1080": 1080, "720": 720, "480": 480}.get(str(opts.quality), 1080)
    page = browser_page(allow_boot=not opts.no_browser and not opts.anon)

    headers = None
    view = None
    if page is not None:
        try:
            headers = None
            view = page.request.get(f"https://api.bilibili.com/x/web-interface/view?bvid={bv}").json()["data"]
            log("  B 站：走登录浏览器通道")
        except Exception as e:  # noqa: BLE001
            log(f"  浏览器取 view 失败，退回匿名：{str(e)[:120]}")
            view = None
    if view is None:
        view = bili_view(bv)
        log("  B 站：走匿名 HTTP 通道（≤480p，无字幕）")

    pages = view.get("pages") or []
    if page_no > len(pages) and pages:
        raise RuntimeError(f"该视频只有 {len(pages)} P，请求的是 p{page_no}")
    if pages:
        pg = pages[page_no - 1]
        cid = pg.get("cid")
        duration = float(pg.get("duration") or view.get("duration") or 0)
        part_title = pg.get("part") or ""
    else:
        cid = view.get("cid")
        duration = float(view.get("duration") or 0)
        part_title = ""

    # 选流
    if page is not None:
        try:
            pu = page.request.get(f"https://api.bilibili.com/x/player/playurl?bvid={bv}&cid={cid}&fnval=4048&fnver=0&fourk=1").json()
            dash = (pu.get("data") or {}).get("dash") or {}
        except Exception as e:  # noqa: BLE001
            log(f"  浏览器 playurl 失败，退回匿名：{str(e)[:120]}")
            page = None
    if page is None:
        quality_max = min(quality_max, 480)
        dash = bili_playurl(bv, cid).get("dash") or {}
    if not dash:
        raise RuntimeError("playurl 没有 dash 流（可能需要大会员/地区限制）")

    video, audio, est = pick_streams(dash, max_height=quality_max, max_mb=opts.max_mb, duration=duration)
    log(f"  选流：{video.get('height')}p {video.get('codecs')}（约 {est:.0f}MB）+ 音频 {audio.get('id') if audio else '无'}")

    ref = f"https://www.bilibili.com/video/{bv}"
    vp = os.path.join(wd, "_v.m4s")
    ap = os.path.join(wd, "_a.m4s")
    vbytes = download_stream(video["baseUrl"], vp, referer=ref)
    if audio:
        download_stream(audio["baseUrl"], ap, referer=ref)
    out = os.path.join(wd, "video.mp4")
    total = mux_streams(vp, ap, out)
    for p in (vp, ap):
        try:
            os.remove(p)
        except OSError:
            pass
    log(f"  视频已落盘：{total / 1e6:.1f}MB")

    segs = None
    if page is not None and opts.asr != "whisper":
        segs = bili_subtitles(bv, cid, page, duration)
        if segs:
            log(f"  拿到官方/AI 字幕：{len(segs['segments'])} 段")

    meta = {
        "schema": SCHEMA,
        "id": os.path.basename(wd),
        "kind": "bilibili",
        "source": res.get("url") or bv,
        "url": f"https://www.bilibili.com/video/{bv}" + (f"?p={page_no}" if page_no > 1 else ""),
        "bvid": bv,
        "cid": cid,
        "page": page_no,
        "pages": [{"page": i + 1, "cid": p.get("cid"), "title": p.get("part"), "duration": p.get("duration")}
                  for i, p in enumerate(pages)],
        "title": view.get("title") or "",
        "part_title": part_title,
        "uploader": (view.get("owner") or {}).get("name") or "",
        "duration": round(duration, 3),
        "desc": (view.get("desc") or "").strip(),
        "video_path": out,
        "video_bytes": total,
        "downloaded_at": now_iso(),
    }
    return meta, segs


def prepare_local(path, wd, res):
    # 本地文件不复制，直接引用；产物都写进工作目录
    info = ffprobe_info(path)
    meta = {
        "schema": SCHEMA,
        "id": os.path.basename(wd),
        "kind": "local",
        "source": path,
        "url": "",
        "title": os.path.splitext(os.path.basename(path))[0],
        "uploader": "",
        "duration": info.get("duration", 0),
        "desc": "",
        "video_path": os.path.abspath(path),
        "video_bytes": os.path.getsize(path) if os.path.exists(path) else 0,
        "downloaded_at": now_iso(),
    }
    return meta, None


def prepare_url(url, wd, opts):
    page = None
    try:
        page, info = ytdlp_download(url, wd, max_height=1080)
        meta = {
            "schema": SCHEMA,
            "id": os.path.basename(wd),
            "kind": "url",
            "source": url,
            "url": url,
            "title": (info or {}).get("title") or "",
            "uploader": (info or {}).get("uploader") or "",
            "duration": float((info or {}).get("duration") or 0),
            "desc": (info or {}).get("description") or "",
            "video_path": page,
            "video_bytes": os.path.getsize(page),
            "downloaded_at": now_iso(),
        }
        return meta, None
    except Exception as e:  # noqa: BLE001
        raise RuntimeError(f"通用链接下载失败：{str(e)[:300]}")


def ensure_video(res, wd, opts):
    """保证 wd/video.mp4 存在；返回 (meta, subtitle_segments)。"""
    ensure_dir(wd)
    meta_path = os.path.join(wd, "meta.json")
    old = read_json(meta_path, {}) or {}
    vpath = old.get("video_path") or os.path.join(wd, "video.mp4")
    have = os.path.exists(vpath) and os.path.getsize(vpath) > 1024
    if have and not opts.force:
        if not old.get("video_path"):
            old["video_path"] = vpath
        if not old.get("duration"):
            old["duration"] = ffprobe_info(vpath).get("duration", 0)
        if not old.get("id"):
            old["id"] = os.path.basename(wd)
        return old, None
    if not have and res["kind"] == "cached":
        raise RuntimeError("缓存目录里没有视频文件：%s（可换一个正常 source 重读）" % wd)

    if res["kind"] == "bilibili":
        meta, segs = prepare_bilibili(res, wd, opts)
    elif res["kind"] == "local":
        meta, segs = prepare_local(res["path"], wd, res)
    else:
        meta, segs = prepare_url(res["url"], wd, opts)

    # 清掉旧转写（换视频/强制重来时）
    if opts.force:
        for f in ("transcript.json", "transcript.txt", "transcript.md", "transcript.srt", "audio.wav"):
            p = os.path.join(wd, f)
            if os.path.exists(p):
                try:
                    os.remove(p)
                except OSError:
                    pass
        shutil.rmtree(os.path.join(wd, "frames"), ignore_errors=True)
    meta.pop("transcript", None)
    write_json(meta_path, meta)
    return meta, segs


# ----------------------------------------------------------------------------
# 转写
# ----------------------------------------------------------------------------
def transcribe_whisper(video_or_audio, wd, duration, lang="zh"):
    """faster-whisper；CUDA 优先，失败回 CPU。长视频自动分块避免 VAD 时间戳漂移。"""
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    if os.path.isdir(TORCH_LIB):
        os.environ["PATH"] = TORCH_LIB + os.pathsep + os.environ.get("PATH", "")
    from faster_whisper import WhisperModel

    model_dir = next((p for p in WHISPER_MODEL_CANDS if os.path.isdir(p)), None)
    if not model_dir:
        raise RuntimeError("找不到本地 faster-whisper medium 模型")
    t0 = time.time()
    model = None
    for dev, ct in (("cuda", "float16"), ("cpu", "int8")):
        try:
            model = WhisperModel(model_dir, device=dev, compute_type=ct)
            log(f"  whisper 已加载（{dev}/{ct}）{time.time() - t0:.1f}s")
            break
        except Exception as e:  # noqa: BLE001
            log(f"  whisper {dev} 加载失败：{str(e)[:120]}")
    if model is None:
        raise RuntimeError("whisper 模型 cuda/cpu 都加载失败")

    # 统一抽 16k 单声道 wav，分块转写
    wav = os.path.join(wd, "audio.wav")
    if not os.path.exists(wav) or os.path.getsize(wav) < 1024:
        code, out = ffmpeg(["-y", "-i", video_or_audio, "-vn", "-ac", "1", "-ar", "16000",
                            "-c:a", "pcm_s16le", wav], timeout=1200)
        if code != 0:
            raise RuntimeError("抽音轨失败：" + out[-300:])
    dur = duration or ffprobe_info(wav).get("duration") or 0

    chunk = 600.0
    use_chunks = dur > 1500
    spans = []
    if use_chunks:
        t = 0.0
        while t < dur:
            spans.append((t, min(chunk, dur - t)))
            t += chunk
    else:
        spans.append((0.0, 0.0))

    segs = []
    for (start_at, length) in spans:
        src = wav
        tmp = None
        if length:
            tmp = os.path.join(wd, f"_chunk_{int(start_at)}.wav")
            ffmpeg(["-y", "-ss", f"{start_at:.3f}", "-t", f"{length:.3f}", "-i", wav,
                    "-c:a", "pcm_s16le", tmp], timeout=600)
            src = tmp
        try:
            it, info = model.transcribe(
                src,
                language=(None if str(lang).lower() in ("auto", "") else lang),
                vad_filter=True,
                vad_parameters={"min_silence_duration_ms": 500},
                beam_size=5,
                condition_on_previous_text=False,
            )
            for s in it:
                text = (s.text or "").strip()
                if not text:
                    continue
                segs.append({
                    "i": len(segs) + 1,
                    "start": round(start_at + float(s.start or 0), 3),
                    "end": round(start_at + float(s.end or 0), 3),
                    "text": text,
                })
        finally:
            if tmp and os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except OSError:
                    pass
        if use_chunks:
            log(f"  已转写 {min(start_at + length, dur):.0f}/{dur:.0f}s（{len(segs)} 段）")
    return {"source": "whisper:medium", "segments": segs}


def build_transcript_files(wd, meta, tr):
    segs = tr.get("segments") or []
    title = meta.get("title") or meta.get("id") or ""
    head = [
        f"# {title}",
        "",
        f"- 来源：{meta.get('url') or meta.get('source') or ''}",
        f"- UP/作者：{meta.get('uploader') or '-'}",
        f"- 时长：{fmt_clock(meta.get('duration') or 0)}（{meta.get('duration') or 0:.1f}s）",
        f"- 转写来源：{tr.get('source') or '?'}",
        f"- 段数/字数：{len(segs)} / {sum(len(s['text']) for s in segs)}",
        f"- 读取时间：{now_iso()}",
        "",
        "## 逐句转写（行首 = 时间点，用于抓帧）",
        "",
    ]
    lines = [f"[{fmt_clock(s['start'])}] {s['text']}" for s in segs]
    write_text(os.path.join(wd, "transcript.md"),
               "\n".join(head) + "\n" + "\n".join(lines) + "\n")
    write_text(os.path.join(wd, "transcript.txt"), "\n".join(lines) + "\n")
    srt = []
    for n, s in enumerate(segs, 1):
        srt.append(f"{n}\n{fmt_srt(s['start'])} --> {fmt_srt(max(s['end'], s['start'] + 0.5))}\n{s['text']}\n")
    write_text(os.path.join(wd, "transcript.srt"), "\n".join(srt))
    write_json(os.path.join(wd, "transcript.json"), {"source": tr.get("source"), "segments": segs})


def ensure_transcript(wd, meta, opts, subtitle_segs=None):
    """返回 (transcript_obj, from_cache)。"""
    tpath = os.path.join(wd, "transcript.json")
    if os.path.exists(tpath) and not opts.force:
        tr = read_json(tpath, {}) or {}
        if tr.get("segments") is not None:
            return tr, True
    # 缓存里已有视频、但转写缺失（上次中断 / 只抓过帧）：B 站优先补官方/AI 字幕
    if (subtitle_segs is None and not opts.no_transcribe and getattr(opts, "asr", "auto") != "whisper"
            and str(meta.get("kind")) == "bilibili" and meta.get("bvid") and meta.get("cid")):
        page = browser_page(allow_boot=not getattr(opts, "no_browser", False) and not getattr(opts, "anon", False))
        if page is not None:
            subtitle_segs = bili_subtitles(meta["bvid"], meta["cid"], page, meta.get("duration") or 0)
    tr = None
    if subtitle_segs and subtitle_segs.get("segments"):
        tr = subtitle_segs
        log("  用官方/AI 字幕作为转写")
    if not tr or not tr.get("segments"):
        if opts.no_transcribe or getattr(opts, "asr", "auto") == "sub":
            if getattr(opts, "asr", "auto") == "sub":
                raise RuntimeError("该视频拿不到官方/AI 字幕（asr=sub），改用 asr=auto 走 whisper")
            tr = {"source": "skipped", "segments": []}
        else:
            log("  开始 whisper 转写（GPU）…")
            t0 = time.time()
            tr = transcribe_whisper(meta["video_path"], wd, meta.get("duration") or 0, lang=opts.lang)
            log(f"  转写完成：{len(tr['segments'])} 段 / {time.time() - t0:.0f}s")
    # 重新编号
    for i, s in enumerate(tr.get("segments") or [], 1):
        s["i"] = i
    build_transcript_files(wd, meta, tr)
    meta["transcript"] = {
        "source": tr.get("source"),
        "segments": len(tr.get("segments") or []),
        "chars": sum(len(s["text"]) for s in (tr.get("segments") or [])),
        "done_at": now_iso(),
    }
    write_json(os.path.join(wd, "meta.json"), meta)
    return tr, False


# ----------------------------------------------------------------------------
# 抓帧
# ----------------------------------------------------------------------------
def frame_name(seconds):
    return f"f-{seconds:07.1f}s.jpg"


def label_frame(path, text):
    if not FONT:
        return
    try:
        from PIL import Image, ImageDraw, ImageFont
        im = Image.open(path).convert("RGB")
        size = max(22, im.width // 40)
        font = ImageFont.truetype(FONT, size)
        d = ImageDraw.Draw(im, "RGBA")
        box = d.textbbox((0, 0), text, font=font)
        tw, th = box[2] - box[0], box[3] - box[1]
        pad = max(6, size // 4)
        x0, y0 = 10, im.height - th - pad * 3
        d.rectangle([x0, y0, x0 + tw + pad * 2, im.height - 8], fill=(0, 0, 0, 165))
        d.text((x0 + pad, y0 + pad // 2), text, font=font, fill=(255, 255, 255, 255))
        im.save(path, quality=90)
    except Exception as e:  # noqa: BLE001
        log(f"  帧标签失败（忽略）：{str(e)[:100]}")


def extract_at_times(video, times, outdir, label=True, max_width=1280):
    ensure_dir(outdir)
    info = ffprobe_info(video)
    vw = info.get("width") or 0
    vf = []
    if vw and vw > max_width:
        vf = ["-vf", f"scale={max_width}:-2"]
    out = []
    for t in times:
        t = round(max(0.0, float(t)), 2)
        fp = os.path.join(outdir, frame_name(t))
        code, txt = ffmpeg(["-y", "-ss", f"{t:.3f}", "-i", video, "-frames:v", "1",
                            *vf, "-q:v", "3", fp], timeout=120)
        if code == 0 and os.path.exists(fp) and os.path.getsize(fp) > 1024:
            if label:
                label_frame(fp, f"[{fmt_clock(t)}]")
            out.append({"t": t, "label": fmt_clock(t), "path": fp})
    return out


def extract_scene(video, outdir, threshold=0.3, max_frames=24, start=0.0, end=None, max_width=1280):
    ensure_dir(outdir)
    tmpdir = ensure_dir(os.path.join(os.path.dirname(outdir.rstrip("\\/")), "_scene"))
    for f in os.listdir(tmpdir):
        if f.endswith(".jpg"):
            try:
                os.remove(os.path.join(tmpdir, f))
            except OSError:
                pass
    cond = f"gt(scene,{threshold})"
    if start > 0 or end:
        cond = f"({cond})*between(t,{start:.3f},{end if end else 1e9:.3f})"
    vf = f"select='{cond}',showinfo"
    info = ffprobe_info(video)
    vw = info.get("width") or 0
    scale = f",scale={max_width}:-2" if vw > max_width else ""
    cmd = [FFMPEG, "-hide_banner", "-nostdin", "-y", "-i", video, "-vf", vf + scale,
           "-fps_mode", "vfr", "-frames:v", str(max(1, max_frames)),
           "-q:v", "3", os.path.join(tmpdir, "s-%05d.jpg")]
    code, txt = run(cmd, timeout=1800)
    times = [float(m.group(1)) for m in re.finditer(r"pts_time:([0-9.]+)", txt)]
    files = sorted(os.listdir(tmpdir))
    files = [f for f in files if f.endswith(".jpg")]
    pairs = list(zip(times, files))
    if len(pairs) > max_frames:
        step = len(pairs) / float(max_frames)
        pairs = [pairs[int(i * step)] for i in range(max_frames)]
    out = []
    for t, f in pairs:
        src = os.path.join(tmpdir, f)
        dst = os.path.join(outdir, frame_name(t))
        try:
            if os.path.exists(dst):
                os.remove(dst)
            os.replace(src, dst)
        except OSError:
            shutil.copyfile(src, dst)
        label_frame(dst, f"[{fmt_clock(t)}]")
        out.append({"t": round(t, 2), "label": fmt_clock(t), "path": dst})
    shutil.rmtree(tmpdir, ignore_errors=True)
    return out


def make_grid(frames, out_path, cols=3, cell_w=640):
    """多帧拼成一张网格图（每格已带时间码），agent 读一张图就能扫全片。"""
    if not frames or not FONT:
        return None
    try:
        from PIL import Image, ImageDraw
        ims = []
        for f in frames:
            try:
                ims.append(Image.open(f["path"]).convert("RGB"))
            except Exception:  # noqa: BLE001
                continue
        if not ims:
            return None
        ratio = ims[0].width / max(1, ims[0].height)
        cell_h = int(cell_w / ratio) if ratio else 360
        rows = int(math.ceil(len(ims) / float(cols)))
        grid = Image.new("RGB", (cols * cell_w, rows * cell_h), (18, 18, 18))
        for i, im in enumerate(ims):
            im = im.copy()
            im.thumbnail((cell_w - 6, cell_h - 6))
            x = (i % cols) * cell_w + (cell_w - im.width) // 2
            y = (i // cols) * cell_h + (cell_h - im.height) // 2
            grid.paste(im, (x, y))
        grid.save(out_path, quality=88)
        return out_path
    except Exception as e:  # noqa: BLE001
        log(f"  拼网格失败（忽略）：{str(e)[:120]}")
        return None


def auto_times(duration, n=6, edge=0.03):
    n = max(1, min(int(n or 0), 24))
    if not duration:
        return []
    lo, hi = duration * edge, duration * (1 - edge)
    span = max(0.0, hi - lo)
    if span <= 0:
        return [round(duration / 2, 1)]
    return [round(lo + span * (i + 0.5) / n, 1) for i in range(n)]


def ensure_frames(wd, meta, opts, tr=None):
    """按 opts 抓帧，返回 {frames, grid}；已有的同参数结果直接复用。"""
    fdir = ensure_dir(os.path.join(wd, "frames"))
    duration = float(meta.get("duration") or 0)
    times = []
    if opts.times:
        times = [t for t in parse_ts_list(opts.times) if duration == 0 or t <= duration]
        if opts.start:
            times = [t for t in times if t >= opts.start]
        if opts.end:
            times = [t for t in times if t <= opts.end]
        if not times:
            raise RuntimeError("--times 解析不出时间点（示例：\"1:20,3:45.5\"）")
        frames = extract_at_times(meta["video_path"], times, fdir)
    elif opts.grep:
        if tr is None:
            tr, _ = ensure_transcript(wd, meta, opts)
        kw = opts.grep.strip().lower()
        hits = [s for s in (tr.get("segments") or []) if kw in (s.get("text") or "").lower()]
        if not hits:
            raise RuntimeError(f"转写里没有匹配「{opts.grep}」的句子")
        times = [round(float(s["start"]) + 0.4, 2) for s in hits[: max(1, opts.max or 8)]]
        frames = extract_at_times(meta["video_path"], times, fdir)
    elif opts.scene:
        frames = extract_scene(meta["video_path"], fdir, threshold=float(opts.scene),
                               max_frames=opts.max or 24, start=opts.start or 0.0,
                               end=opts.end or None)
    elif opts.every:
        every = max(1.0, float(opts.every))
        start = opts.start or 0.0
        end = opts.end or duration
        span = max(0.0, (end or 0) - start)
        n = int(span // every) + 1 if span else 1
        times = [round(start + i * every, 1) for i in range(n)]
        if opts.max and len(times) > opts.max:
            step = len(times) / float(opts.max)
            times = [times[int(i * step)] for i in range(int(opts.max))]
        frames = extract_at_times(meta["video_path"], times, fdir)
    else:
        n = opts.max or 6
        times = auto_times(duration, n)
        frames = extract_at_times(meta["video_path"], times, fdir)

    # 已存在的帧不重复打标签（extract 里已打）；过滤文件不存在的
    frames = [f for f in frames if os.path.exists(f["path"])]
    grid = None
    if frames and not opts.no_grid and len(frames) > 1:
        grid = make_grid(frames, os.path.join(fdir, "grid.jpg"),
                         cols=3 if len(frames) > 4 else len(frames))
    meta["frames"] = {"count": len(frames), "grid": grid,
                      "last": [{"t": f["t"], "path": f["path"]} for f in frames[:24]],
                      "mode": ("times" if opts.times else "grep" if opts.grep else
                               "scene" if opts.scene else "every" if opts.every else "auto"),
                      "at": now_iso()}
    write_json(os.path.join(wd, "meta.json"), meta)
    return {"frames": frames, "grid": grid}


# ----------------------------------------------------------------------------
# 命令
# ----------------------------------------------------------------------------
def load_cached(wd):
    meta = read_json(os.path.join(wd, "meta.json"), {}) or {}
    return meta


def base_payload(meta, wd):
    return {
        "ok": True,
        "id": meta.get("id") or os.path.basename(wd),
        "title": meta.get("title") or "",
        "part_title": meta.get("part_title") or "",
        "uploader": meta.get("uploader") or "",
        "duration": meta.get("duration") or 0,
        "duration_text": fmt_clock(meta.get("duration") or 0),
        "url": meta.get("url") or meta.get("source") or "",
        "kind": meta.get("kind"),
        "dir": wd,
        "video": meta.get("video_path"),
        "desc": (meta.get("desc") or "")[:600],
        "pages": meta.get("pages") or [],
    }


def excerpt_text(segments, limit=4000):
    lines = [f"[{fmt_clock(s['start'])}] {s['text']}" for s in segments]
    text = "\n".join(lines)
    if len(text) > limit:
        return text[:limit] + f"\n…（截断，共 {len(text)} 字；全文见 transcript.txt）"
    return text


def cmd_read(args):
    res = resolve_source(args.source)
    wd = workdir_for(res)
    ensure_dir(wd)
    opts = args
    if res["kind"] == "cached":
        meta = load_cached(wd)
        if not meta:
            raise RuntimeError("缓存目录里没有 meta.json：%s" % wd)
        tr, cached_tr = ensure_transcript(wd, meta, opts)
    else:
        meta, sub_segs = ensure_video(res, wd, opts)
        tr, cached_tr = ensure_transcript(wd, meta, opts, subtitle_segs=sub_segs)
    segs = tr.get("segments") or []
    fr = ensure_frames(wd, meta, opts, tr=tr)
    payload = base_payload(meta, wd)
    payload.update({
        "action": "read",
        "transcript": {
            "source": tr.get("source"),
            "segments": len(segs),
            "chars": sum(len(s["text"]) for s in segs),
            "cached": cached_tr,
            "txt": os.path.join(wd, "transcript.txt"),
            "md": os.path.join(wd, "transcript.md"),
            "srt": os.path.join(wd, "transcript.srt"),
            "json": os.path.join(wd, "transcript.json"),
            "text": excerpt_text(segs, args.excerpt),
        },
        "frames": fr["frames"],
        "grid": fr["grid"],
        "cached": bool(cached_tr),
    })
    return payload


def cmd_probe(args):
    res = resolve_source(args.source)
    wd = workdir_for(res)
    meta = load_cached(wd)
    if meta and meta.get("video_path") and os.path.exists(meta.get("video_path") or ""):
        payload = base_payload(meta, wd)
        payload.update({"action": "probe", "cached": True,
                        "has_transcript": os.path.exists(os.path.join(wd, "transcript.json"))})
        return payload
    if res["kind"] == "bilibili":
        view = bili_view(res["bvid"])
        pages = view.get("pages") or []
        return {
            "ok": True, "action": "probe", "cached": False, "kind": "bilibili",
            "id": res["bvid"], "title": view.get("title") or "",
            "uploader": (view.get("owner") or {}).get("name") or "",
            "duration": float(view.get("duration") or 0),
            "duration_text": fmt_clock(view.get("duration") or 0),
            "url": f"https://www.bilibili.com/video/{res['bvid']}",
            "desc": (view.get("desc") or "")[:600],
            "pages": [{"page": i + 1, "title": p.get("part"), "duration": p.get("duration")} for i, p in enumerate(pages)],
            "hint": "action=read 可下载+转写+抽帧",
        }
    if res["kind"] == "local":
        info = ffprobe_info(res["path"])
        return {"ok": True, "action": "probe", "cached": False, "kind": "local",
                "id": os.path.basename(wd), "title": os.path.basename(res["path"]),
                "duration": info.get("duration", 0),
                "duration_text": fmt_clock(info.get("duration", 0)),
                "url": "", "pages": [], "hint": "action=read 可转写+抽帧"}
    # 通用 URL：只回显
    return {"ok": True, "action": "probe", "cached": False, "kind": "url",
            "id": os.path.basename(wd), "title": "", "url": res["url"], "duration": 0,
            "hint": "action=read 会走 yt-dlp 下载再转写"}


def cmd_transcript(args):
    res = resolve_source(args.source)
    wd = workdir_for(res)
    meta = load_cached(wd)
    if not meta:
        if res["kind"] == "cached":
            raise RuntimeError("缓存目录里没有 meta.json：%s" % wd)
        # 没读过：直接读（下载+转写）
        return cmd_read(args)
    tr, cached = ensure_transcript(wd, meta, args)
    segs = tr.get("segments") or []
    if args.grep:
        kw = args.grep.strip().lower()
        segs = [s for s in segs if kw in (s.get("text") or "").lower()]
    if args.start is not None:
        segs = [s for s in segs if float(s.get("end") or 0) >= args.start]
    if args.end is not None:
        segs = [s for s in segs if float(s.get("start") or 0) <= args.end]
    text = excerpt_text(segs, args.max_chars or 12000)
    payload = base_payload(meta, wd)
    payload.update({
        "action": "transcript", "cached": cached,
        "segments": len(segs),
        "chars": sum(len(s["text"]) for s in segs),
        "text": text,
        "txt": os.path.join(wd, "transcript.txt"),
        "md": os.path.join(wd, "transcript.md"),
    })
    return payload


def cmd_frames(args):
    res = resolve_source(args.source)
    wd = workdir_for(res)
    meta = load_cached(wd)
    if not meta or not meta.get("video_path") or not os.path.exists(meta.get("video_path") or ""):
        meta, sub = ensure_video(res, wd, args)
    tr = None
    if args.grep:
        tr, _ = ensure_transcript(wd, meta, args)
    fr = ensure_frames(wd, meta, args, tr=tr)
    payload = base_payload(meta, wd)
    payload.update({"action": "frames", "frames": fr["frames"], "grid": fr["grid"]})
    return payload


def cmd_list(args):
    items = []
    if os.path.isdir(WORK_ROOT):
        for name in sorted(os.listdir(WORK_ROOT)):
            d = os.path.join(WORK_ROOT, name)
            meta = read_json(os.path.join(d, "meta.json"), {})
            if not meta:
                continue
            tr = read_json(os.path.join(d, "transcript.json"), {}) or {}
            frames = (meta.get("frames") or {}).get("count") or 0
            items.append({
                "id": meta.get("id") or name,
                "title": meta.get("title") or "",
                "duration": fmt_clock(meta.get("duration") or 0),
                "kind": meta.get("kind"),
                "url": meta.get("url") or "",
                "segments": tr.get("segments") and len(tr["segments"]) or 0,
                "frames": frames,
                "dir": d,
                "updated": meta.get("downloaded_at") or "",
            })
    return {"ok": True, "action": "list", "count": len(items), "items": items, "root": WORK_ROOT}


# ----------------------------------------------------------------------------
# 入口
# ----------------------------------------------------------------------------
def build_parser():
    p = argparse.ArgumentParser(description="n2v 视频读取：下载 → 转写 → 抓帧")
    sub = p.add_subparsers(dest="cmd", required=True)

    def common(sp):
        sp.add_argument("--source", required=True, help="B站链接/BV号/本地视频路径/任意URL/已缓存 id")
        sp.add_argument("--force", action="store_true", help="强制重下/重转写/重抓帧")
        sp.add_argument("--no-browser", action="store_true", help="不启 Edge CDP（匿名 480p，无字幕）")
        sp.add_argument("--anon", action="store_true", help="同 --no-browser")
        sp.add_argument("--quality", default="best", choices=["best", "2160", "1080", "720", "480"])
        sp.add_argument("--max-mb", type=int, default=MAX_MB_DEFAULT, dest="max_mb")
        sp.add_argument("--page", type=int, default=None, help="B 站分P序号（默认 1）")
        sp.add_argument("--lang", default="zh", help="转写语言（zh/auto/en…）")
        sp.add_argument("--asr", default="auto", choices=["auto", "whisper", "sub"],
                        help="auto=有字幕用字幕；whisper=强制本地转写；sub=只用字幕")
        sp.add_argument("--no-transcribe", action="store_true", dest="no_transcribe")
        sp.add_argument("--times", default="", help="抓帧时间点：\"12,45.5,1:20\"")
        sp.add_argument("--grep", default="", help="按转写关键词定位后抓帧")
        sp.add_argument("--scene", type=float, default=0.0, help="镜头切换阈值（0.2-0.5，越大越少）")
        sp.add_argument("--every", type=float, default=0.0, help="每 N 秒抓一帧")
        sp.add_argument("--start", type=float, default=None)
        sp.add_argument("--end", type=float, default=None)
        sp.add_argument("--max", type=int, default=None, help="最多抓帧数（auto 默认 6，scene 默认 24）")
        sp.add_argument("--no-grid", action="store_true", dest="no_grid")
        sp.add_argument("--excerpt", type=int, default=4000, help="read 内联转写字数上限")
        sp.add_argument("--max-chars", type=int, default=12000, dest="max_chars")

    for name in ("read", "transcript", "frames", "probe"):
        common(sub.add_parser(name))
    sub.add_parser("list")
    return p


def main():
    try:
        sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
        sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")
    except Exception:  # noqa: BLE001
        pass
    args = build_parser().parse_args()
    if args.cmd != "list" and not FFMPEG:
        print(json.dumps({"ok": False, "error": "找不到 ffmpeg.exe"}, ensure_ascii=False))
        return 1
    # --page 覆盖源解析
    if getattr(args, "page", None) and getattr(args, "source", ""):
        try:
            res = resolve_source(args.source)
            if res.get("kind") == "bilibili":
                res["page"] = args.page
                args.source = res["url"] if args.page == 1 else (res["url"] + f"?p={args.page}")
        except Exception:  # noqa: BLE001
            pass
    fn = {"read": cmd_read, "probe": cmd_probe, "transcript": cmd_transcript,
          "frames": cmd_frames, "list": cmd_list}[args.cmd]
    try:
        payload = fn(args)
    except Exception as e:  # noqa: BLE001
        traceback.print_exc(file=sys.stderr)
        payload = {"ok": False, "error": str(e)[:800]}
    print(json.dumps(payload, ensure_ascii=False))
    return 0 if payload.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main())

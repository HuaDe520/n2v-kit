#!/usr/bin/env node
// _qa-clips.mjs —— 出片批次机械门禁：把经验仓库里能机器判的硬规则全部机器化，省掉"逐条看图"的 token。
//
// 为什么这么设计（2026-09-11 第 4 代，用户问"逐条看帧会不会很耗 token"）：
//   一次 read_image ≈ 1~2k token，看图本身不贵；贵的是靠眼睛去判"有没有声音/有没有 BGM/画面有没有动"，
//   而这些**机器比眼睛可靠**。所以分工：本脚本出客观表 → 我只读 1 张拼图做主观验收。
//
// 覆盖的硬规则：
//   R2  每镜必须无背景音乐  → silencedetect 找真静音段（BGM 会把间隙垫满 → 判"疑似有 BGM"）
//   R1  必须有尾帧          → 读批次 json 的 _len/帧数，并与 ffprobe 时长核对
//   R25 音频参数与 H3 一致  → 必须 aac / 32000Hz / 2ch
//   —   画面别是冻的        → 首帧 vs 尾帧 PSNR（>40dB ≈ 逐像素相同 = 没动）
//   —   H3 要真用了给的首帧 → 抽出的首帧 vs frames/ep01/EP01-P0xx-first.png 的 PSNR
//   —   前镜尾帧接后镜首帧  → 相邻镜 尾帧 vs 首帧 的 PSNR
// 用法: node _qa-clips.mjs [批次json= _batch-video-ep01-v3.json] [--ep=ep01]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const CWD = process.cwd();
const BATCH = process.argv[2] || '_batch-video-ep01-v3.json';
// 🔴 2026-09-13 gen21：**集号可传**（原来 `frames/ep01` 写死 ⇒ 对 EP02 会去 ep01 目录找首帧，
//    "H3 真用了给的首帧吗"这一项会整片静默判 n/a —— "跑了但比错东西"正是硬规则 91 的同族坑）。
//    取法：`--ep=ep02`，否则从批次文件名里的 `ep0N` 推断，缺省 ep01。
const EP = ((process.argv.find((a) => a.startsWith('--ep=')) || '').slice(5)
  || (BATCH.match(/ep0\d/i) || ['ep01'])[0]).toLowerCase();
const FFMPEG = 'ffmpeg', FFPROBE = 'ffprobe';
const OUT = path.join(CWD, '_qa-clips');
const SRC_FRAMES = path.join(CWD, 'frames', EP);
// 🔴 2026-09-13 gen22：**顺序即判据，别把 `D:\dsh\ComfyUI\output` 放前面**。
//   为什么（本代实测踩到，差点当成"我新加的判据误报"去改判据）：ComfyUI 自己会把产物**再存一份**
//   到 `D:\dsh\ComfyUI\output`，而那份**会在流水线归档后残留成旧版本**（实测 p014a：流水线侧已删旧 90 帧版，
//   而 ComfyUI 侧那份 10:44 的旧版还在）⇒ 谁放前面，谁就决定这条门禁**量的是哪一份**。
//   本流水线的**权威产物目录是 `D:\dsh\output\comfy`**（驱动/拼装/交付都按它判），
//   所以它必须排第一；ComfyUI 侧只作兜底（EP01 等老产物可能只在那儿）。
const DIRS = ['D:\\dsh\\output\\comfy', 'D:\\dsh\\ComfyUI\\output'];
fs.mkdirSync(OUT, { recursive: true });
// ⚠️ 必须用 spawnSync 并把 stdout+stderr 一起收：ffmpeg 的 silencedetect / volumedetect / psnr
// 全部打在 **stderr**，而 execFileSync 在退出码为 0 时只返回 stdout、直接丢掉 stderr
// → 会得到"静音段 0 段"这种**假阳性**（曾据此误报"疑似偷偷加了 BGM"，险些让我去追一个不存在的问题）。
const run = (bin, args) => {
  const r = spawnSync(bin, args, { encoding: 'utf8', maxBuffer: 1 << 26 });
  return (r.stdout || '') + (r.stderr || '');
};
const listDir = (d) => { try { return fs.readdirSync(d); } catch { return []; } };

function findMp4(prefix) {
  for (const d of DIRS) {
    const hit = listDir(d).filter((f) => f.startsWith(prefix + '_') && f.endsWith('.mp4'));
    if (hit.length) return path.join(d, hit[0]);
  }
  return null;
}
function probe(file) {
  const s = run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-show_entries',
    'stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels', '-of', 'json', file]);
  let j = {};
  try { j = JSON.parse(s); } catch { /* ignore */ }
  const st = (j.streams || []);
  const v = st.find((x) => x.codec_type === 'video') || {};
  const a = st.find((x) => x.codec_type === 'audio') || null;
  return {
    dur: +(Number((j.format || {}).duration) || 0).toFixed(2),
    w: v.width, h: v.height, fps: v.r_frame_rate, vcodec: v.codec_name,
    audio: a ? `${a.codec_name}/${a.sample_rate}/${a.channels}ch` : null,
    audioOK: !!(a && a.codec_name === 'aac' && Number(a.sample_rate) === 32000 && Number(a.channels) === 2),
  };
}
function silences(file) {
  const out = run(FFMPEG, ['-hide_banner', '-i', file, '-af', 'silencedetect=noise=-35dB:d=0.35', '-f', 'null', '-']);
  const starts = [...out.matchAll(/silence_start:\s*([\d.]+)/g)].map((m) => Number(m[1]));
  const durs = [...out.matchAll(/silence_duration:\s*([\d.]+)/g)].map((m) => Number(m[1]));
  return { n: starts.length, total: +durs.reduce((x, y) => x + y, 0).toFixed(2) };
}
function meanVol(file) {
  const out = run(FFMPEG, ['-hide_banner', '-i', file, '-af', 'volumedetect', '-f', 'null', '-']);
  const m = /mean_volume:\s*(-?[\d.]+) dB/.exec(out);
  return m ? Number(m[1]) : null;
}
function frame(file, which, outPng) {
  const args = which === 'first'
    ? ['-hide_banner', '-v', 'error', '-y', '-i', file, '-vf', 'select=eq(n\\,0)', '-frames:v', '1', outPng]
    : ['-hide_banner', '-v', 'error', '-y', '-sseof', '-0.1', '-i', file, '-frames:v', '1', outPng];
  run(FFMPEG, args);
  return fs.existsSync(outPng) ? outPng : null;
}
// PSNR：inf = 逐像素完全相同；越高越像。取 min 通道值做保守判据。
function psnr(a, b) {
  if (!a || !b || !fs.existsSync(a) || !fs.existsSync(b)) return null;
  const out = run(FFMPEG, ['-hide_banner', '-i', a, '-i', b, '-lavfi', 'psnr', '-f', 'null', '-']);
  const m = /average:\s*([\d.]+|inf)/.exec(out);
  if (!m) return null;
  return m[1] === 'inf' ? Infinity : Number(m[1]);
}
const fmtP = (p) => (p === null ? 'n/a' : p === Infinity ? 'inf(逐像素相同)' : p.toFixed(1) + 'dB');

const jobs = JSON.parse(fs.readFileSync(path.join(CWD, BATCH), 'utf8')).jobs || [];
// 🔴 2026-09-13 gen22：**双份产物体检**（"两份都在、但不是同一版"是静默的）。
//   契约（`stv-server.mjs` L859）：工坊把 ComfyUI 的产物 **`copyFileSync` 到 `D:\dsh\output\comfy`**，
//   返回的 `path` 也是**收集目录**那一份 ⇒ 权威目录＝`D:\dsh\output\comfy`；
//   ComfyUI 侧那份是**残留**（不会自动清）。两边同时存在**且大小不同** = 采集没跟上 / 归档只删了一侧，
//   此时 `findMp4` 挑到哪一份取决于 `DIRS` 顺序 —— 而"哪一份才算数"绝不该由顺序悄悄决定。
//   ⇒ 把这种状态**打出来**（不自动删：删产物属不可逆动作，交人判断）。
{
  const [A, B] = DIRS;
  const la = listDir(A), lb = new Set(listDir(B));
  const dup = la.filter((f) => f.endsWith('.mp4') && lb.has(f))
    .map((f) => {
      const sa = fs.statSync(path.join(A, f)).size, sb = fs.statSync(path.join(B, f)).size;
      return sa === sb ? null : `${f}（权威 ${(sa / 1024).toFixed(0)}KB ≠ ComfyUI 侧 ${(sb / 1024).toFixed(0)}KB）`;
    }).filter(Boolean);
  if (dup.length) {
    console.log(`⚠️ 双份产物且大小不同 ${dup.length} 个（权威目录=${A}，残留=${B}）—— 下面按权威目录判，但建议先清残留：`);
    for (const d of dup.slice(0, 8)) console.log(`   · ${d}`);
    if (dup.length > 8) console.log(`   …另有 ${dup.length - 8} 个`);
    console.log('');
  }
}
const rows = [];
for (const job of jobs) {
  const p = findMp4(job.prefix);
  if (!p) { rows.push({ prefix: job.prefix, missing: true }); continue; }
  const pr = probe(p);
  const sil = silences(p);
  const vol = meanVol(p);
  const f1 = frame(p, 'first', path.join(OUT, `${job.prefix}-first.png`));
  const f2 = frame(p, 'last', path.join(OUT, `${job.prefix}-last.png`));
  // 直接取批次里声明的 firstImage，别自己拼文件名（大写 EP01- 与目录名大小写不一致 → 拼错就静默 n/a）
  const srcFirst = job.firstImage && fs.existsSync(job.firstImage) ? job.firstImage : null;
  const expFrames = Number((/(\d+)\s*帧/.exec(job._len || '') || [])[1]) || null;
  rows.push({
    prefix: job.prefix, file: p, ...pr, silN: sil.n, silTotal: sil.total, vol,
    vsSrc: psnr(f1, srcFirst), frozen: psnr(f1, f2),
    expDur: expFrames ? +(expFrames / (Number((pr.fps || '24/1').split('/')[0]) || 24)).toFixed(2) : null,
    f1, f2,
  });
}
// 相邻镜连续性：前镜尾帧 vs 后镜首帧
for (let i = 1; i < rows.length; i++) {
  if (rows[i].missing || rows[i - 1].missing) continue;
  rows[i].vsPrev = psnr(rows[i - 1].f2, rows[i].f1);
}

console.log(`批次 ${BATCH}：${rows.length} 镜`);
console.log('');
const head = ['prefix', '时长', '期望', '分辨率', 'fps', '音轨', '静音段', '均值dB', '首帧vs输入', '首vs尾(冻结?)', '接前镜'];
console.log(head.join(' | '));
for (const r of rows) {
  if (r.missing) { console.log(`${r.prefix} | ❌ 还没有产物`); continue; }
  console.log([
    r.prefix, r.dur + 's', r.expDur ? r.expDur + 's' : '-', `${r.w}x${r.h}`, r.fps,
    (r.audio || '❌无音轨') + (r.audioOK ? '' : ' ⚠️'), r.silN + '段/' + r.silTotal + 's',
    r.vol === null ? '-' : r.vol, fmtP(r.vsSrc), fmtP(r.frozen), fmtP(r.vsPrev ?? null),
  ].join(' | '));
}
console.log('');
console.log('=== 判定（机器能判的部分）===');
let bad = 0;
for (const r of rows) {
  if (r.missing) { console.log(`  ⏳ ${r.prefix}: 待出`); continue; }
  const w = [];
  if (!r.audio) { w.push('❌ 没有音轨'); }
  else if (!r.audioOK) { w.push(`⚠️ 音轨参数不符（${r.audio}，应为 aac/32000/2ch）`); }
  if (r.silN === 0) w.push('⚠️ 全片无静音段 → 疑似偷偷加了 BGM');
  if (r.expDur && Math.abs(r.dur - r.expDur) > 0.6) w.push(`⚠️ 时长与期望差 ${(r.dur - r.expDur).toFixed(2)}s`);
  // 🔴 2026-09-13 gen22 新增：「改镜长没重渲」的机检（经验 124 / 清单十五）。
  //   为什么需要它：上面那条阈值是 **0.6s 绝对值**（仓库规则 53 实测 H3 出片比 length 多 0.2~0.5s ⇒ 不能再收紧），
  //   但当**镜长改动很小**时（本代实测 p014a：批次 82 → 168 帧 = 3.42s → 7.00s），
  //   若产物还是旧的 90 帧 / 3.75s，与"期望"只差 **0.33s < 0.6s** ⇒ **绝对值判据看不见它**。
  //   ⇒ 补一条**相对差**判据：产物与声明镜长差过一半就是"根本不是这一版"。
  //   ⚠️ 这条是**硬失败**（并入 bad），不是告警 —— 它命中的形态是"成片用了旧镜长"，那是内容错，不是风格问题。
  if (r.expDur && r.expDur > 0.5 && Math.abs(r.dur - r.expDur) / r.expDur > 0.5) {
    w.push(`❌ 时长 ${r.dur}s 只有声明 ${r.expDur}s 的 ${(100 * r.dur / r.expDur).toFixed(0)}% → **不是按本批镜长渲的**（旧产物未重渲？见经验 124）`);
    bad = 1;
  }
  if (r.frozen === Infinity || (r.frozen !== null && r.frozen > 40)) w.push('❌ 首尾帧几乎逐像素相同 → 画面没动');
  if (r.vsSrc !== null && r.vsSrc < 25) w.push(`⚠️ 首帧与输入首帧差异大（${fmtP(r.vsSrc)}）→ H3 可能没吃你给的首帧`);
  if (bad === 0 && w.length) bad = 1;
  console.log(w.length ? `  ${r.prefix}: ${w.join('；')}` : `  ✅ ${r.prefix}: 机械项全过`);
}
console.log('');
console.log(`抽帧与拼图目录: ${OUT}`);
console.log('（主观验收只需读 1 张拼图：把每个 prefix 的 -first/-last 拼成联络表）');

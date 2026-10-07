#!/usr/bin/env node
// Anima **官方 LLLite inpainting** 首帧驱动（直连 ComfyUI 8188）
//
// 为什么换到这条路（2026-09-10 第 3 代）：
//   用户连否 7 张首帧＝「空间关系错乱·人物半身图生硬贴在中间」。旧链路（SolidMask 矩形 +
//   SetLatentNoiseMask + KSampler）有三个结构性毛病：
//     ① 矩形遮罩**居中**（x≈388,w≈440 → 中心正好 608=画面正中）→ 人物必然"贴中间"
//     ② 提示词写 "medium shot / waist-up framing"（半身），遮罩却是**通高**矩形（h≈580/672）
//        → 模型画出"半身人填满竖框"＝用户说的"半身图生硬贴在中间"
//     ③ 纯 inpaint 只给模型**像素级 latent**，它不知道"床在哪、人该坐哪"→ 空间关系只能瞎猜
//   本链路的三处修正：
//     ① 遮罩改为**按布局定位 + 人形轮廓**（头/躯干/腿用椭圆叠出），不再居中矩形
//     ② 提示词景别与遮罩尺寸**一一对应**（脚本会检查：半身提示词配通高遮罩就报警）
//     ③ 挂 **anima-lllite-inpainting-v1** 官方 LLLite 补丁：它是专门训练来"把重绘区融进
//        周边语境"的，模型能"看到"遮罩周围的床沿/墙面 → 治"生硬拼接"
//
// ⚠️ 与 AnimaRefLora 互斥的硬约束（已读源码确认）：
//   AnimaRefLoraSampler 的 INPUT_TYPES **没有 latent_image 输入**（custom_nodes/ComfyUI-AnimaRefLora/nodes.py:248）
//   → 它只能从纯噪声生成，**做不了 img2img/inpaint**；而 AnimaLLLiteApply 吃的是标准 MODEL（UNETLoader）。
//   两条路不能叠加：本链路锁"场景+空间"，身份靠角色卡的**外貌锚点串**（RefLora 那条路留给"不需要锁背景"的镜头）。
//
// 遮罩 PNG 约定（ComfyUI LoadImage 的 MASK = 1 - alpha）：
//   要重绘的人物区写成**全透明**（alpha=0 → mask=1），其余不透明（alpha=255 → mask=0）。
//   同一张遮罩同时喂 AnimaLLLiteApply.mask 与 SetLatentNoiseMask，两边语义一致。
//
// 用法：node _lllite-inpaint.mjs <batch.json>      （批次格式见 _lllite-batch.json）
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { decodePNG } from './_png.mjs';
// 🧠 动作触发（T43 最后一公里 · gen16 补上）：出图/重绘这件事的硬规则在哪册、该跑哪些门禁 —— 开工即显示
import { hint } from './_exp-gate-hint.mjs';
hint('anima-image');
// 📘 技能侧动作触发（2026-09-13 gen19 焊进来）：见 `_skill-gate-hint.mjs` 头部说明。
import { skillHint } from './_skill-gate-hint.mjs';
skillHint('n2v/assets');

const COMFY = 'http://127.0.0.1:8188';
const OUT_DIR = 'D:\\dsh\\output\\comfy';
const OUT_DIR_ALT = 'D:\\dsh\\ComfyUI\\output';

const batchPath = process.argv[2];
if (!batchPath) { console.error('用法: node _lllite-inpaint.mjs <batch.json>'); process.exit(1); }
const batch = JSON.parse(fs.readFileSync(batchPath, 'utf8'));
const C = batch._common || {};
const W = C.width || 1216, H = C.height || 672;
const STEPS = C.steps ?? 32, CFG = C.cfg ?? 4.5;
const SAMPLER = C.sampler || 'er_sde', SCHED = C.scheduler || 'simple';
const LLLITE = C.lllite || 'anima-lllite-inpainting-v1.safetensors';
const LLLITE_STRENGTH = C.llliteStrength ?? 1.0;
const SCENE = C.sceneImage;
// 场景图可以只写在 job 里（一个批次混用多个场景）；两者都没有才报错
if (!SCENE && !(batch.jobs || []).every((j) => j.sceneImage)) {
  console.error('需要 _common.sceneImage，或每个 job 都自带 sceneImage');
  process.exit(1);
}

// 景别 ↔ 遮罩几何 的一致性护栏（治"半身人漂在中间"）：
//   真正的病根不是"框太大"，而是**旧框 y 56~636 四边都不贴画面边**——模型于是在框里画了一个
//   "完整但不完整"的截断半身，四周留下硬边 → 用户看到的"人物半身图生硬贴在中间"。
//   镜头语言常识：腰上/胸上/中景 = 人物**被画面下边缘切掉**，所以遮罩必须一直顶到画面底部；
//   特写 = 头顶/下巴也可出画；全身/床上蜷缩 = 有自然底边（脚/床面），但不许漂在半空。
const FRAMING_HINT = [
  { kw: ['face framing', 'close-up portrait', 'face closeup', '特写'], cutBottom: true, needTop: true },
  { kw: ['chest-up', 'chest up', '近景'], cutBottom: true, needTop: false },
  { kw: ['medium shot', 'waist-up', '腰上', '中景'], cutBottom: true, needTop: false },
];

async function stage(src, dstName) {
  if (!fs.existsSync(src)) { console.error('缺少文件: ' + src); process.exit(1); }
  const fd = new FormData();
  fd.append('image', new Blob([fs.readFileSync(src)], { type: 'image/png' }), dstName);
  fd.append('overwrite', 'true');
  const r = await fetch(`${COMFY}/upload/image`, { method: 'POST', body: fd });
  const j = await r.json().catch(() => ({}));
  if (!j.name) { console.error('上传失败: ' + JSON.stringify(j).slice(0, 400)); process.exit(1); }
  return j.subfolder ? `${j.subfolder}/${j.name}` : j.name;
}

// ---- 遮罩生成（写进项目目录，再 upload；不直接写 ComfyUI 目录）----
function makeMask(job, outPath) {
  const spec = job.mask || {};
  const shapes = spec.ellipses || [];
  const rects = spec.rects || [];
  const feather = spec.feather ?? 24;
  const buf = Buffer.alloc(W * H * 4, 255);      // RGBA，默认不透明=不重绘
  const inside = (x, y) => {
    for (const r of rects) if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return true;
    for (const e of shapes) {
      const dx = (x - e.cx) / e.rx, dy = (y - e.cy) / e.ry;
      if (dx * dx + dy * dy <= 1) return true;
      if (e.rx2) {  // 可选的第二组半径：叠一个更宽/更扁的椭圆（肩宽、盘腿等）
        const dx2 = (x - e.cx) / e.rx2, dy2 = (y - e.cy) / e.ry2;
        if (dx2 * dx2 + dy2 * dy2 <= 1) return true;
      }
    }
    return false;
  };
  // paint = 1 表示要重绘；alpha = 255 - paint*255（LoadImage 的 MASK = 1 - alpha）
  let paint = new Float32Array(W * H);
  let n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (inside(x, y)) { paint[y * W + x] = 1; n++; }
  }
  if (feather > 0) paint = boxBlur2(paint, W, H, Math.round(feather));
  for (let i = 0; i < W * H; i++) buf[i * 4 + 3] = Math.max(0, Math.min(255, Math.round(255 - paint[i] * 255)));
  fs.writeFileSync(outPath, encodePNG(buf, W, H));
  return { file: outPath, ratio: n / (W * H), feather };
}

// 两趟可分离盒式模糊（近似高斯）——羽化遮罩边缘，避免硬边"贴纸缝"
function boxBlur2(src, w, h, r) {
  if (r < 1) return src;
  let cur = src;
  for (let pass = 0; pass < 2; pass++) {
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      let sum = 0;
      for (let x = -r; x <= r; x++) sum += cur[y * w + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        tmp[y * w + x] = sum / (2 * r + 1);
        sum += cur[y * w + Math.min(w - 1, x + r + 1)] - cur[y * w + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let y = -r; y <= r; y++) sum += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        out[y * w + x] = sum / (2 * r + 1);
        sum += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
    cur = out;
  }
  return cur;
}

// 极简 PNG 编码（RGBA8，无过滤）——只为本脚本产遮罩用
function encodePNG(rgba, w, h) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  const chunks = [];
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  chunks.push(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  chunks.push(chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(chunks);
}
let CRC_T = null;
function crc32(buf) {
  if (!CRC_T) {
    CRC_T = new Int32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC_T[n] = c; }
  }
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_T[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return c ^ -1;
}

let seq = 0;
const nid = () => String(++seq);
function buildWorkflow(sceneName, maskName, job) {
  seq = 0;
  const unet = nid(), clip = nid(), vae = nid(), patchSlot = nid();
  const sceneImg = nid(), maskImg = nid(), llite = nid();
  const scaled = nid(), enc = nid(), nz = nid(), pos = nid(), neg = nid(), samp = nid(), dec = nid(), save = nid();
  const p = {};
  p[unet] = { class_type: 'UNETLoader', inputs: { unet_name: C.unet || 'anima-base-v1.0.safetensors', weight_dtype: 'default' } };
  p[clip] = { class_type: 'CLIPLoader', inputs: { clip_name: C.clip || 'qwen_3_06b_base.safetensors', type: 'stable_diffusion' } };
  p[vae] = { class_type: 'VAELoader', inputs: { vae_name: C.vae || 'qwen_image_vae.safetensors' } };
  p[patchSlot] = { class_type: 'ModelPatchLoader', inputs: { name: LLLITE } };
  p[sceneImg] = { class_type: 'LoadImage', inputs: { image: sceneName } };
  p[maskImg] = { class_type: 'LoadImage', inputs: { image: maskName } };
  p[llite] = {
    class_type: 'AnimaLLLiteApply',
    inputs: {
      model: [unet, 0], model_patch: [patchSlot, 0], image: [sceneImg, 0],
      strength: LLLITE_STRENGTH, start_percent: 0.0, end_percent: 1.0, mask: [maskImg, 1],
    },
  };
  // useLllite=false → 纯 inpaint 对照组（归因：生硬感是遮罩几何造成的，还是缺场景语境造成的）
  // ⚠️ 必须同时认 job 级与 _common 级：早先只读 C.useLllite，导致 job 里写的 false 被忽略，
  //    "对照组"跟实验组跑出一模一样的图（同 seed 同 prompt → 逐像素相同），差点误判 LLLite 无效。
  const useLllite = job.useLllite ?? C.useLllite ?? true;
  const modelRef = useLllite === false ? [unet, 0] : [llite, 0];
  p[scaled] = { class_type: 'ImageScale', inputs: { image: [sceneImg, 0], upscale_method: 'lanczos', width: W, height: H, crop: 'disabled' } };
  p[enc] = { class_type: 'VAEEncode', inputs: { pixels: [scaled, 0], vae: [vae, 0] } };
  p[nz] = { class_type: 'SetLatentNoiseMask', inputs: { samples: [enc, 0], mask: [maskImg, 1] } };
  p[pos] = { class_type: 'CLIPTextEncode', inputs: { text: job.positive, clip: [clip, 0] } };
  const negText = [job.negative || C.negative || '', job.negative_extra || ''].filter(Boolean).join(', ');
  p[neg] = { class_type: 'CLIPTextEncode', inputs: { text: negText, clip: [clip, 0] } };
  p[samp] = {
    class_type: 'KSampler',
    inputs: {
      seed: job.seed ?? 1, steps: job.steps ?? STEPS, cfg: job.cfg ?? CFG,
      sampler_name: job.sampler || SAMPLER, scheduler: job.scheduler || SCHED, denoise: 1.0,
      model: modelRef, positive: [pos, 0], negative: [neg, 0], latent_image: [nz, 0],
    },
  };
  p[dec] = { class_type: 'VAEDecode', inputs: { samples: [samp, 0], vae: [vae, 0] } };
  p[save] = { class_type: 'SaveImage', inputs: { filename_prefix: job.name, images: [dec, 0] } };
  return p;
}

async function run(label, prompt) {
  const t0 = Date.now();
  const r = await fetch(`${COMFY}/prompt`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, client_id: 'n2v-lllite' }),
  });
  const j = await r.json();
  if (!j.prompt_id) { console.log(`[${label}] 提交失败: ${JSON.stringify(j).slice(0, 1200)}`); return { label, ok: false }; }
  const pid = j.prompt_id;
  // 轮询上限 3600×1.5s = 90 分钟：队列里常常排着 H3 视频（单条 25~35 分钟），
  // 原来 900 次(22.5 分钟)会在排队中途就报"超时"——虽然图最终还是会出，但驱动拿不到结果、无法自动落账。
  for (let i = 0; i < 3600; i++) {
    await new Promise((s) => setTimeout(s, 1500));
    const h = await (await fetch(`${COMFY}/history/${pid}`)).json();
    const e = h[pid];
    if (!e) continue;
    if (e.status && e.status.status_str === 'error') {
      const msg = (e.status.messages || []).map((m) => m[1] && m[1].exception_message).filter(Boolean).join(' | ');
      console.log(`[${label}] 执行错误: ${msg || JSON.stringify(e.status).slice(0, 900)}`);
      return { label, ok: false };
    }
    if (e.outputs && Object.keys(e.outputs).length) {
      const outs = [];
      for (const no of Object.values(e.outputs)) for (const im of no.images || []) {
        const rel = im.subfolder ? path.join(im.subfolder, im.filename) : im.filename;
        let fp = path.join(OUT_DIR, rel);
        if (!fs.existsSync(fp)) { const alt = path.join(OUT_DIR_ALT, rel); if (fs.existsSync(alt)) fp = alt; }
        outs.push(fp);
      }
      console.log(`[${label}] ok ${Math.round((Date.now() - t0) / 1000)}s -> ${outs.join(' , ')}`);
      return { label, ok: true, files: outs };
    }
  }
  console.log(`[${label}] 超时`); return { label, ok: false };
}

// ---- 主流程 ----
// 逐镜场景图（2026-09-11 加）：一个批次里可以混用不同场景（如史前线同时用 [yunsen-camp] 与 [qunshan]）；
// 没写 job.sceneImage 时回落到 _common.sceneImage。按路径缓存，同一个场景只上传一次。
const DEFAULT_SCENE = SCENE;
const sceneCache = new Map();
async function sceneFor(job) {
  const p = job.sceneImage || DEFAULT_SCENE;
  if (!p) throw new Error('需要 _common.sceneImage 或 job.sceneImage');
  if (!sceneCache.has(p)) {
    const sc = decodePNG(p);
    if (sc.w !== W || sc.h !== H) console.log(`⚠️ ${path.basename(p)} 实际 ${sc.w}x${sc.h}，将缩放到 ${W}x${H}`);
    const name = await stage(p, `lllite-scene-${sceneCache.size}.png`);
    sceneCache.set(p, name);
  }
  return sceneCache.get(p);
}
fs.mkdirSync('_masks', { recursive: true });

const FORCE = !!process.env.LLLITE_FORCE; // 断点续跑：产物存在即 SKIP；要重跑设 LLLITE_FORCE=1
function alreadyDone(name) {
  try { return fs.readdirSync(OUT_DIR).some((f) => f.startsWith(name + '_') && f.toLowerCase().endsWith('.png')); }
  catch { return false; }
}
const results = [];
for (const job of batch.jobs) {
  // 为什么加 SKIP：看门狗要在驱动意外死掉后"原样重启整批"来续跑，没有这条就会把已出的镜全部重画一遍（本项目每张 800~1000s）
  if (!FORCE && alreadyDone(job.name)) {
    console.log(`[${job.name}] SKIP 产物已存在（断点续跑；要重跑设 LLLITE_FORCE=1）`);
    results.push({ label: job.name, ok: true, skipped: true, files: [] });
    continue;
  }
  const maskInfo = makeMask(job, path.join('_masks', `${job.name}-mask.png`));
  // 遮罩包围盒（含羽化外扩），用来自检"四边都不贴画面边"这个病根
  const ex = [...(job.mask.ellipses || [])], rc = [...(job.mask.rects || [])];
  const mTop = Math.min(H, ...ex.map((e) => e.cy - e.ry), ...rc.map((r) => r.y));
  const mBottom = Math.max(0, ...ex.map((e) => e.cy + e.ry), ...rc.map((r) => r.y + r.h));
  const mLeft = Math.min(W, ...ex.map((e) => e.cx - e.rx), ...rc.map((r) => r.x));
  const mRight = Math.max(0, ...ex.map((e) => e.cx + e.rx), ...rc.map((r) => r.x + r.w));
  for (const h of FRAMING_HINT) {
    if (!h.kw.some((k) => (job.positive || '').toLowerCase().includes(k.toLowerCase()))) continue;
    const problems = [];
    if (h.cutBottom && mBottom < H * 0.98) problems.push(`下沿只到 y=${mBottom}（画面高 ${H}）→ 会画出"漂浮的截断半身"`);
    if (h.needTop && mTop > H * 0.10) problems.push(`上沿在 y=${mTop} → 特写应从头顶出画`);
    if (mTop > 8 && mBottom < H - 8 && mLeft > 8 && mRight < W - 8) problems.push('遮罩四边都不贴画面边（旧版病根：居中悬浮矩形）');
    if (problems.length) console.log(`⚠️ [${job.name}] 景别「${h.kw[0]}」与遮罩不匹配：${problems.join('；')}`);
    break;
  }
  const maskName = await stage(maskInfo.file, `${job.name}-mask.png`);
  console.log(`[${job.name}] 遮罩面积占比 ${(maskInfo.ratio * 100).toFixed(1)}%  场景=${path.basename(job.sceneImage || DEFAULT_SCENE)}`);
  results.push(await run(job.name, buildWorkflow(await sceneFor(job), maskName, job)));
}
console.log('=== SUMMARY ===');
for (const r of results) console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${r.label} ${(r.files || []).join(' , ')}`);

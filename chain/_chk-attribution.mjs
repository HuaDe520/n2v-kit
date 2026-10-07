#!/usr/bin/env node
/**
 * _chk-attribution.mjs —— **台词归属门禁**（2026-09-12 gen13 新建）
 *
 * ## 为什么要有这个脚本（用户原话）：
 *   「为什么会有判断错误啊。这种角色归属的不应该在分镜表里写的清楚吗，是后期没有和分镜表同步，
 *     还是分镜表没有严格按照规范，还是规范本身就有问题，没道理呀，这个这么多经验为什么还会犯这种问题」
 *
 * 根因是**三处都对不上、且没有任何一处是权威**：
 *   ① `episodes/epXX/02-storyboard.md`（技能阶段 2 的产物）**从来就没产出过**；
 *   ② `_ep01-assemble.mjs` 的 `SHOTS.cues` 只有 `{t,d,x}`，**没有"说话人"字段**；
 *   ③ 说话人只写在每次现编的 H3 批次正向里（`对白（中文）：<说话人>（音色串）：「台词」`）。
 * 而字幕是"从产物倒推"的 ⇒ **写批次时定的说话人 → H3 念 → whisper 转写 → 字幕照抄**，
 * 全程**没有任何一步回头核对"这句到底该谁念"**。
 *
 * 本脚本把这件事变成**可机检**：三方互校，不一致就**非零退出**（交付门禁）。
 *
 * ## 三方
 *   A. 台账 `episodes/ep01/02-storyboard.md`（说话人 / 字幕原文 / 原文锚 / 出处）
 *   B. 成片 `_ep01-assemble.mjs` 的 `SHOTS`（每镜的 `cues` 字幕 + `SYSTEM_SHOTS` 版式集合）
 *   C. 原著 `bookshelf/raw/ch-*.txt`（`原文锚` 必须逐字出现）
 *   外挂 D. 该镜的 H3 批次正向里的 `对白（中文）：<说话人>`（能对上就必须一致）
 *
 * ## 判据
 *   R1 ❌ 台账里某条字幕在成片 cue 里找不到（写了没拍）
 *   R2 ❌ 成片 cue 在台账里找不到（拍了没登记 ⇒ 就是这次出事的形态）
 *   R3 ❌ 台账 `说话人=系统` 的 cue 没有按系统版式渲染（会被读成"角色在说话"）
 *   R4 ❌ 台账 `说话人≠系统` 的 cue 被渲染成了系统版式（会被读成"旁白/系统在说话"）
 *   R5 ❌ `原文锚` 不是 `—（改编）` 却在指定章节里找不到（出处写错 / 台词被改过）
 *   R6 ⚠️ 批次正向里的说话人与台账不一致（**这条正是当年那个 bug**）
 *   R7 ⚠️ 同一镜里系统与角色混排、但角色 cue 没有「`X：`」标注（字幕归属看着乱）
 *
 * 用法：node _chk-attribution.mjs [ep01]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const EP = (process.argv[2] || 'ep01').toLowerCase();

// ── A. 台账 ────────────────────────────────────────────────────────────────
const SB_PATH = path.join(ROOT, 'episodes', EP, '02-storyboard.md');
if (!fs.existsSync(SB_PATH)) {
  console.log(`❌ 台账缺失：episodes/${EP}/02-storyboard.md —— 没有台账就没有归属事实源（这正是 13 代前的老问题）`);
  process.exit(1);
}
const sbRows = [];
for (const line of fs.readFileSync(SB_PATH, 'utf8').split(/\r?\n/)) {
  // 🔴 2026-09-13 gen21 修：镜号后缀**大小写都要吃**（原为 `[a-z]?`）。
  //   为什么必须修：gen20 拆镜后上集镜号是**大写**后缀（`P003A/P004B/P006D`，与批次 prefix 对齐），
  //   而这里只认小写（`P013b` 那种）⇒ 带大写后缀的行**被静默丢掉**，
  //   紧接着 R2 把它们全报成"成片有 cue 但台账里整镜缺席"（13 条假红），
  //   而真相是"台账明明写了、门禁没读到"。第 91 条同族：先问"它比的是不是同一个东西"。
  const m = line.match(/^\|\s*(P\d+[A-Za-z]?)\s*\|([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\|\s*$/);
  if (!m) continue;
  const [, shot, speaker, text, anchor, src, deliver] = m;
  sbRows.push({
    shot: shot.trim(),
    speaker: speaker.trim(),
    text: text.trim(),
    anchor: anchor.trim(),
    src: src.trim(),
    deliver: deliver.trim(),
  });
}
if (!sbRows.length) { console.log('❌ 台账里一行台词都没解析到（表头/列数对不上？）'); process.exit(1); }

// ── B. 成片 SHOTS ──────────────────────────────────────────────────────────
// 🔴 2026-09-13 gen19 修：**拼装脚本按集号取**（原为硬编码 `_ep01-assemble.mjs`）。
//    为什么必须修：本门禁的用法行写着 `node _chk-attribution.mjs [ep01]` —— **集号是可传参的**，
//    但脚本名却是写死的 ⇒ 传 `ep02` 时会出现"台账读的是 ep02、SHOTS 读的却是 ep01"的**串集比对**，
//    而且**不会报错**（两边的镜号恰好都叫 P00x）⇒ 典型的"看起来在跑其实在比错东西"（第 91 条同族）。
//    ⇒ 一律跟 `EP` 走：EP02 要有自己的 `_ep02-assemble.mjs`（与 SHOTS 同源，门禁才读得到）。
const ASM_PATH = path.join(ROOT, `_${EP}-assemble.mjs`);
if (!fs.existsSync(ASM_PATH)) {
  console.log(`❌ 拼装脚本缺失：_${EP}-assemble.mjs —— 本门禁的 B 侧（成片字幕）必须与它同源；`);
  console.log(`   没有它就无法做"台账 ↔ 成片"互校（硬规则 64：同一个东西只允许有一个事实源）。`);
  process.exit(1);
}
const asm = fs.readFileSync(ASM_PATH, 'utf8');
const s0 = asm.indexOf('const SHOTS = [');
if (s0 < 0) { console.log(`❌ _${EP}-assemble.mjs 里找不到 \`const SHOTS = [\` —— 解析口径变了，先修门禁`); process.exit(1); }
const s1 = asm.indexOf('\n];', s0);
const body = asm.slice(s0 + 'const SHOTS = ['.length, s1);
const shotBlocks = [];
{
  let depth = 0, cur = '';
  for (const ch of body) {
    if (ch === '{') { depth++; if (depth === 1) { cur = '{'; continue; } }
    if (ch === '}') { depth--; if (depth === 0) { shotBlocks.push(cur + '}'); cur = ''; continue; } }
    if (depth >= 1) cur += ch;
  }
}
const shots = new Map();
for (const b of shotBlocks) {
  // 🔴 2026-09-13 gen21 修：**引号容错**（原来只认单引号）。
  //   为什么必须修：gen20 的 `_mk-ep02-assemble-shots.mjs` 生成的是**双引号**
  //   （`{ id: "P001", … x: "…" }`），而本门禁只 match `id:\s*'…'` ⇒ **B 侧解析出 0 镜**，
  //   紧接着 R1 把台账里 24 行全部判成"台账里有 N 条，但 SHOTS 里没有这个镜"——
  //   报的是 24 条**假红**，而真因是解析没吃到（第 91 条：门禁报错先问"它比的是不是同一个东西"）。
  //   ⇒ 单/双引号都吃；并在下面**见到 0 镜就硬失败**，不许拿空 B 侧继续比（假红假绿同样有害）。
  const id = (b.match(/id:\s*['"]([^'"]+)['"]/) || [])[1];
  if (!id) continue;
  // ⚠️ 只取**本镜自己**的 cues：`cues: [ ... ]` 段（注释里的 x: '…' 不算 —— 硬规则 65 同源坑）
  const ci = b.indexOf('cues:');
  const cues = [];
  if (ci >= 0) {
    const seg = b.slice(ci, b.indexOf(']', ci) + 1);
    for (const mm of seg.matchAll(/x:\s*['"]([^'"]*)['"]/g)) cues.push(mm[1]);
  }
  shots.set(id, { cues, silent: /silent\s*:\s*true/.test(b) });
}
if (!shots.size) {
  console.log(`❌ 从 _${EP}-assemble.mjs 解析出 **0 镜** —— 解析口径与拼装脚本写法对不上（引号/字段名变了？）。`);
  console.log(`   ⛔ 拒绝继续比对：拿空的成片侧去比台账，会把每一行都报成"SHOTS 里没有这个镜"（24 条假红）。`);
  console.log(`   先修解析（本文件第 92/99 行），别去改台账。`);
  process.exit(1);
}
// SYSTEM_SHOTS / NARRATION_SHOTS / 说话人白名单 —— **一律从拼装脚本里读**，
// 绝不在这里再抄一份（硬规则 64：同一个东西两套规则 = 多一个静默失败入口）。
const grabSet = (name) => {
  const m = asm.match(new RegExp(`const ${name} = new Set\\(\\[([^\\]]*)\\]\\)`));
  return new Set([...(m ? m[1] : '').matchAll(/'([^']+)'/g)].map((x) => x[1]));
};
const SYSTEM_SHOTS = grabSet('SYSTEM_SHOTS');
const NARRATION_SHOTS = grabSet('NARRATION_SHOTS');
const labelSrc = (asm.match(/const SPEAKER_LABEL = \/\^\(([^)]*)\)：\//) || [])[1] || '';
const SPEAKER_LABEL = new RegExp(`^(${labelSrc})：`);
if (!SYSTEM_SHOTS.size || !labelSrc) {
  console.log(`❌ 没能从 _${EP}-assemble.mjs 读到 SYSTEM_SHOTS / SPEAKER_LABEL —— 门禁与成片不同源，先修这个`);
  process.exit(1);
}
const roleOf = (shotId, text) => {
  if (/^【.*】/.test(text)) return 'system';
  if (SPEAKER_LABEL.test(text)) return 'dialog';
  if (SYSTEM_SHOTS.has(shotId)) return 'system';
  if (NARRATION_SHOTS.has(shotId)) return 'narration';
  return 'dialog';
};

// ── C. 原著 ────────────────────────────────────────────────────────────────
const RAW = path.join(ROOT, 'bookshelf', 'raw');
const chapterText = (ch) => {
  const p = path.join(RAW, `${ch}.txt`);
  if (!fs.existsSync(p)) return null;
  return fs.readFileSync(p, 'utf8').replace(/\s+/g, '');
};

// ── D. 批次正向里的说话人（能对上就必须一致）──────────────────────────────
const batchFiles = fs.readdirSync(ROOT)
  .filter((f) => /^_batch.*\.json$/.test(f))
  .map((f) => ({ f, mtime: fs.statSync(path.join(ROOT, f)).mtimeMs }))
  .sort((a, b) => a.mtime - b.mtime);      // 旧→新，后者覆盖前者
const speakerOfPrefix = new Map();          // prefix → { speakers:[…], file }
for (const { f } of batchFiles) {
  let j; try { j = JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^\uFEFF/, '')); } catch { continue; }
  for (const job of (j.jobs || [])) {
    if (!job.prefix || !job.positive) continue;
    const di = job.positive.indexOf('对白（中文）');
    if (di < 0) continue;
    // 格式：`<说话人>（<音色串>）：「台词」`，一镜可能有**多个说话人**（硬规则 45：H3 支持多说话人）
    // ⚠️ 只取"第一个说话人"是错的 —— 那会把 P011（系统 + 许飞）判成"说话人只有系统"，误报一片。
    const seg = job.positive.slice(di, di + 900);
    const speakers = [...seg.matchAll(/([^（(「：:，。；\s]{1,10})（[^）)]{4,}）：/g)].map((m) => m[1].trim());
    if (speakers.length) speakerOfPrefix.set(job.prefix, { speakers, file: f });
  }
}

// ── 逐条比对 ───────────────────────────────────────────────────────────────
const hard = [], warn = [];
const norm = (s) => s.replace(/\s+/g, '');
// 🔴 2026-09-12 gen14：R1/R2 比对时要**把「说话人：」前缀归一掉**。
//   为什么（本代亲踩）：台账第 3 列存的是**剧本台词原文**（不带前缀，例「我小说畅听忘关了？」），
//   而成片 cue **按 R7 的要求必须带说话人前缀**（「许飞：我小说畅听忘关了？」）
//   ⇒ 两侧口径天然差一个前缀，直接比会**双双误报**（R1 说"台账写了找不到"、R2 说"cue 没登记"），
//      而它们其实是同一条。归一后 R1/R2 比"内容"，"该不该带前缀"交给 R7，"版式"交给 R3/R4 —— 各管一段。
const stripSpeaker = (s) => s.replace(/^(许飞|石尖|木头|虎尾|牛叔|旁白|说书人|系统)\s*[:：]\s*/, '');
const key = (s) => norm(stripSpeaker(s));
const sbByShot = new Map();
for (const r of sbRows) {
  if (!sbByShot.has(r.shot)) sbByShot.set(r.shot, []);
  sbByShot.get(r.shot).push(r);
}

// R1 / R2：台账 ↔ 成片 cue
// 🔴 2026-09-13 gen21：**按"本次成片的镜域"分域判**。
//   为什么必须分：EP02 的台账是**整集（含下集）**的账（P001~P021），而拼装脚本当前只拼
//   「神童崛起」这一幕（P001/P002 静帧卡 + P003A~P007B，共 15 镜）—— 台账里 P008 起的行
//   **本来就还没渲染**。原实现把这些行一律判 R1 硬失败 ⇒ 一亮红灯就分不清
//   "台词写错了"与"这镜还没拍"（前者是 bug，后者是排产现状）。
//   ⚠️ 保护没有丢：① **镜域之内**照旧逐条硬比对（R1 写了没拍、R2 拍了没登记）；
//   ② "该拍的镜有没有漏"由 `_ep02-assemble.mjs --check`（缺产物）与批次 `__blocked` 记账兜。
const outOfScope = new Map();
// 🆕 2026-09-14 gen28：**「画面层」行不参与字幕比对**。
//   缘由：用户第 4 条硬伤「选择那里有假文字」——P014A 的两个选项原先是**字幕层（静默）**，
//   只显示 0.55s / 0.2s，且与画面上的 HUD 选项框**双写**（用户已要求把选项画在画面上：
//   「就不能像请做出选择一样弄左右两个小的框切在画面上吗，做字幕太小了吧」）。
//   ⇒ 拼装层删掉这两条 cue（真在片子里消失的是**重复的字幕**，选项文字仍由 HUD 呈现）。
//   ⇒ 台账那两行的「交付层」列改标 **画面层（HUD…）**，门禁据此把它们**显式排除**并在报告里
//      **打印排除条数** —— 排除必须看得见，绝不能变成静默跳过（经验 91/127：假绿与假红一样贵）。
const isOffSubtitle = (r) => /画面层|HUD/i.test(r.deliver);
const offSubtitleRows = [];
for (const [shot, rows] of sbByShot) {
  const sh = shots.get(shot);
  if (!sh) { outOfScope.set(shot, rows.length); continue; }
  const cues = sh.cues.map(key);
  for (const r of rows) {
    if (r.speaker === '无对白' || r.text === '—') continue;
    if (isOffSubtitle(r)) { offSubtitleRows.push(`${shot}「${r.text}」`); continue; }
    if (!cues.includes(key(r.text))) hard.push(`R1 ${shot}：台账写了「${r.text}」，成片 cue 里找不到`);
  }
  for (const c of sh.cues) {
    if (!rows.some((r) => key(r.text) === key(c))) hard.push(`R2 ${shot}：成片 cue「${c}」在台账里没有登记（＝当年出事的形态）`);
  }
}
for (const id of shots.keys()) {
  if (!sbByShot.has(id)) {
    const sh = shots.get(id);
    if (sh.cues.length) hard.push(`R2 ${id}：成片有 ${sh.cues.length} 条 cue，但台账里整镜缺席`);
  }
}

// R3 / R4：版式与说话人一致
for (const r of sbRows) {
  if (r.speaker === '无对白' || r.text === '—') continue;
  const role = roleOf(r.shot, r.text);
  if (r.speaker === '系统' && role !== 'system') {
    hard.push(`R3 ${r.shot}：「${r.text}」台账说话人=系统，但会按 **${role}** 版式渲染（会被读成角色在说话）`);
  }
  if (r.speaker !== '系统' && r.speaker !== '旁白·说书人' && role === 'system') {
    hard.push(`R4 ${r.shot}：「${r.text}」台账说话人=${r.speaker}，但会按 **system** 版式渲染（会被读成旁白/系统在说话）`);
  }
}

// R5：原文锚必须逐字出现在指定章节
for (const r of sbRows) {
  if (r.anchor === '—（改编）' || r.anchor === '—') continue;
  const ch = (r.src.match(/ch-\d{4}/) || [])[0];
  if (!ch) { warn.push(`R5 ${r.shot}：出处里没有 ch-XXXX，无法机检「${r.anchor}」`); continue; }
  const txt = chapterText(ch);
  if (txt === null) { hard.push(`R5 ${r.shot}：出处章节 ${ch} 不存在`); continue; }
  if (!txt.includes(norm(r.anchor))) hard.push(`R5 ${r.shot}：原文锚「${r.anchor}」在 ${ch} 里逐字找不到（出处错/台词被改）`);
}

// R6：批次正向里的说话人 vs 台账（**这条正是当年那个 bug**：同一句台词，两个批次两个说话人）
// 🔴 2026-09-13 gen21 修：**引号容错 + 覆盖率可见**。
//   原实现用 `id:\s*'${shot}'` 与 `src:\s*'…'` 只在**单引号**拼装脚本里取得到块；
//   ep02 是双引号 ⇒ `blk` 恒为空、`prefix` 恒为空、`rec` 恒为 undefined ⇒ **R6 整条静默跳过**
//   （这是"假绿"：本门禁里唯一能抓住"同一句台词在批次里换了说话人"的判据，被解析口径关掉了）。
//   ⇒ 双引号也吃；并在报告里打出**实际比对了几镜**，让"静默跳过"不再可能。
let r6Checked = 0, r6Eligible = 0;
for (const [shot, rows] of sbByShot) {
  const blk = shotBlocks.find((b) => new RegExp(`id:\\s*['"]${shot}['"]`).test(b)) || '';
  const src = (blk.match(/src:\s*['"]([^'"]+)['"]/) || [])[1] || '';
  const prefix = src.replace(/_\d+_?\.mp4$/, '');
  const rec = speakerOfPrefix.get(prefix);
  if (!blk) continue;
  if (!rec) continue;                              // 找不到批次就不判（老素材可能已归档）
  r6Eligible++;
  for (const r of rows) {
    if (r.speaker === '无对白' || r.text === '—') continue;
    // 交付形式是 TTS 的行**不来自 H3 批次**（说话人在 TTS 音色选择里），不参与 R6
    if (/TTS/i.test(r.deliver)) continue;
    r6Checked++;
    const want = r.speaker.replace(/（.*?）/g, '').replace('旁白·说书人', '旁白');
    const hit = rec.speakers.some((s) =>
      s.includes(want) || want.includes(s) ||
      (want === '系统' && /系统|旁白|电子/.test(s)) ||
      (want === '许飞' && /许飞/.test(s)));
    if (!hit) {
      warn.push(`R6 ${shot}/${prefix}：台账说话人=**${r.speaker}**，而批次正向里的说话人是 **${rec.speakers.join(' / ')}**（${rec.file}）`);
    }
  }
}

// R7：混排镜里角色 cue 缺「X：」标注
//   🔴 2026-09-12 gen14 修正**比对对象**：本判据管的是"**字幕里**角色台词有没有标注"，
//      而台账第 3 列存的是**剧本台词原文**（按设计**不带**前缀）⇒ 拿台账去判必然误报
//      （本代实测：P004 的两条 cue 都规规矩矩写了「许飞：」，门禁却一直报"没有标注"）。
//      ⇒ 必须去比对**成片 cue**（那才是观众看到的东西）。
for (const [shot, rows] of sbByShot) {
  const kinds = new Set(rows.filter((r) => r.text !== '—').map((r) => (r.speaker === '系统' ? 'sys' : 'chr')));
  if (kinds.size < 2) continue;
  const sh = shots.get(shot);
  if (!sh) continue;
  const chrTexts = rows.filter((r) => r.speaker !== '系统' && r.speaker !== '无对白' && r.text !== '—').map((r) => r.text);
  // 在成片 cue 里找「不含前缀」的那条角色台词
  const bad = sh.cues.find((c) => chrTexts.some((t) => key(c) === key(t)) && !/^[^：]{1,6}：/.test(c));
  if (bad) warn.push(`R7 ${shot}：系统与角色混排，但角色 cue「${bad}」没有「说话人：」标注`);
}

// ── 报告 ───────────────────────────────────────────────────────────────────
console.log(`\n=== 台词归属门禁 · ${EP} ===`);
console.log(`台账 episodes/${EP}/02-storyboard.md：${sbRows.length} 行 ｜ 成片 SHOTS：${shots.size} 镜 ｜ 原著：bookshelf/raw/`);
const bySpeaker = {};
for (const r of sbRows) bySpeaker[r.speaker] = (bySpeaker[r.speaker] || 0) + 1;
console.log('说话人分布：' + Object.entries(bySpeaker).map(([k, v]) => `${k}×${v}`).join('  '));
// 覆盖率自证（gen21 加）：R6 是唯一能抓"同一句台词在批次里换了说话人"的判据，
// 它一旦因为解析口径而空转就是**假绿** ⇒ 把"实际比了几镜"打出来，让静默跳过不可能。
console.log(`R6 批次正向互校覆盖率：${r6Checked} 条台账行实际比对（有批次可对的镜 ${r6Eligible} 个）`);
if (outOfScope.size) {
  const rows = [...outOfScope.values()].reduce((a, b) => a + b, 0);
  console.log(`\nℹ️ 本次成片镜域之外的台账行：${rows} 行 / ${outOfScope.size} 镜 —— ${[...outOfScope.keys()].join(' ')}`);
  console.log(`   （这些镜**尚未渲染/尚未拼装**，不在本次交付；出片时 SHOTS 扩到它们，本门禁会自动纳入校验。）`);
}
if (offSubtitleRows.length) {
  console.log(`\nℹ️ **画面层**行（不走字幕，按台账「交付层」标注显式排除）${offSubtitleRows.length} 条：`);
  for (const s of offSubtitleRows) console.log(`   · ${s}`);
  console.log(`   （它仍在片子里 —— 由画面上的 HUD 呈现，不是"没拍"。排除条数必须看得见。）`);
}

if (hard.length) { console.log(`\n🔴 硬失败 ${hard.length} 条（会阻断交付）：`); for (const h of hard) console.log('  ❌ ' + h); }
if (warn.length) { console.log(`\n🟠 提示 ${warn.length} 条（需人眼确认）：`); for (const w of warn) console.log('  ⚠️ ' + w); }
if (!hard.length && !warn.length) console.log('\n✅ 三方互校全部一致（台账 ↔ 成片字幕 ↔ 原著）。');

console.log(hard.length ? `\n结论：❌ 不通过（${hard.length} 条硬失败）` : `\n结论：✅ 通过${warn.length ? `（${warn.length} 条提示待人眼确认）` : ''}`);
process.exit(hard.length ? 1 : 0);

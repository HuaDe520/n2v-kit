#!/usr/bin/env node
/**
 * _chk-status-fresh.mjs —— **状态文字新鲜度门禁**（2026-09-12 gen14 新建）
 *
 * ## 为什么（同一个坑，用户已经骂过两次）
 *  · gen12 用户原话：「**上一代修了一下，也不知道有没有修好**」——`project.json` 改了 `generation`/`measuredDuration`，
 *    但 `currentStage` 与 `episodes[0].status` **两处文字仍写着「v5 已交付」** ⇒ 用户在工作台看到的还是 v5。
 *  · gen14 接手实测：gen13 明明交的是 **v7/173.49s**，而 `bookshelf/00-书目.md` 里还写着
 *    **「最新已读章(哨兵)：49/1046」「共 1046 章」**、`bookshelf/01-骨架.md` 里还写着 **「当前哨兵=1050」**，
 *    而正文其实早已抓到手 **1058 章**。⇒ 又一次"产物对了、文字没跟"。
 *
 * 硬规则 83 的结论：**"我下次一定同步"不是修复，"对不上就报错"才是修复。**
 * 本门禁把"状态文字必须等于事实"变成机检项。
 *
 * ## 判据（比值都从"产物/索引"实测，不硬编码）
 *  R1 哨兵类数字：形如「哨兵=NNN」「最新已读章 NNN/NNN」「共 NNN 章」三类写法，
 *     其数字必须等于 bookshelf/raw/_index.json 末条 num（分母/总数同样要比）
 *  R2 成片时长：同一行出现 EP01 / 成片 / 已交付，且带「NN.NNs」时，
 *     必须等于实测 mp4 时长（容差 0.05s）
 *  R3 交付版本：出现「vN 已交付」而 N 不是当前交付版本 ⇒ 报警（当前应为 v7）
 *  ⚠️ 只扫"活文件"（项目根 *.md / project.json / bookshelf 的 md），
 *     **排除**：归档文件（00-HANDOFF-archive）、速读卡 ch-cards/、正文 raw/、备份目录、历史台账。
 *     这些地方出现旧数字是**合法的历史记录**。
 *
 * 用法：node _chk-status-fresh.mjs [项目根]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = (() => {
  const a = process.argv.slice(2).find((x) => !x.startsWith('--'));
  return a ? path.resolve(a) : path.dirname(fileURLToPath(import.meta.url));
})();

// ── 事实源 ────────────────────────────────────────────────
const idx = JSON.parse(fs.readFileSync(path.join(ROOT, 'bookshelf', 'raw', '_index.json'), 'utf8').replace(/^\uFEFF/, ''));
const chapters = idx.chapters || idx;
const SENTINEL = Number(chapters[chapters.length - 1].num);
const REAL_CH = chapters.length;

/** 用 ffprobe（若可用）拿成片时长；拿不到就跳过 R2 */
const probeDuration = (p) => {
  try {
    const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p],
      { encoding: 'utf8', timeout: 20000 }).trim();
    const v = parseFloat(out);
    return Number.isFinite(v) ? v : null;
  } catch { return null; }
};

const fullMp4 = path.join(ROOT, 'videos', 'ep01', 'EP01-full.mp4');
const REAL_DUR = fs.existsSync(fullMp4) ? probeDuration(fullMp4) : null;

// ── 事实源（二）：镜数 / 字幕条数 —— 从拼装脚本的 SHOTS 实测（硬规则 64：绝不另抄一份）──
// 🔴 2026-09-13 gen21：抽成函数 + **按集**取，因为本项目已交付 **两集**（EP01 / EP02）。
//    原实现把 EP01 的 173.50s / 22 镜 / 48 字幕写死成"唯一事实"，于是 EP02 的状态文字
//    （108.54s / 15 镜 / 16 字幕）**全部被误判成"没同步"**（8 条假红）——又是"拿 A 的尺子量 B"。
const shotsOf = (asmPath) => {
  if (!fs.existsSync(asmPath)) return { shots: null, cues: null };
  const asm = fs.readFileSync(asmPath, 'utf8');
  const s0 = asm.indexOf('const SHOTS = [');
  const s1 = asm.indexOf('\n];', s0);
  if (s0 < 0 || s1 <= s0) return { shots: null, cues: null };
  const body = asm.slice(s0 + 'const SHOTS = ['.length, s1);
  const blocks = [];
  let depth = 0, cur = '';
  for (const ch of body) {
    if (ch === '{') { depth++; if (depth === 1) { cur = '{'; continue; } }
    if (ch === '}') { depth--; if (depth === 0) { blocks.push(cur + '}'); cur = ''; continue; } }
    if (depth >= 1) cur += ch;
  }
  // 引号容错（经验 127：单/双引号都吃，否则解析出 0 条还不报错；原号 122，gen24 按 §3.5 让号）
  const shots = blocks.filter((b) => /id:\s*['"]/.test(b)).length;
  let cues = 0;
  for (const b of blocks) {
    const ci = b.indexOf('cues:');
    if (ci < 0) continue;
    const seg = b.slice(ci, b.indexOf(']', ci) + 1);
    cues += [...seg.matchAll(/x:\s*['"]([^'"]*)['"]/g)].length;   // 注释里的 x: 不算
  }
  return { shots, cues };
};
const asmPath = path.join(ROOT, '_ep01-assemble.mjs');
const _e1 = shotsOf(asmPath);
const REAL_SHOTS = _e1.shots, REAL_CUES = _e1.cues;

// ── 事实源（三）：project.json（交付声明）──────────────────
//   🔴 2026-09-12 gen15 修复：旧版用 `JSON.stringify(pj).match(/v(\d+)\s*已交付/)` 取"当前交付版本"，
//      而本项目 project.json 里写的是「**v9 已重拼交付**」（中间隔了 `** 已重拼`）⇒ **正则匹配不到**
//      ⇒ `stamp === null` ⇒ **R3 整条被静默跳过、还报绿灯**（正是硬规则 65「判据没匹配上 = 没实现」的现场版）。
//      它当场放过了 `00-集总览.md` 里「v7 已交付 / 46 条字幕」的滞后文字 —— 用户骂过两次的那个坑。
//      ⇒ 修法：① 优先读**结构化字段** `delivered.ep01.version`；② 取不到就**硬失败**（不许静默跳过，硬规则 59）。
const pjPath = path.join(ROOT, 'project.json');
let pj = null;
try { pj = JSON.parse(fs.readFileSync(pjPath, 'utf8').replace(/^\uFEFF/, '')); } catch { pj = null; }
const STAMP_FAIL = [];
// ⚠️ gen15 亲踩：本项目 `delivered` 在 **`project` 里面**（`project.delivered.ep01`），我第一版写成 `pj.delivered`
//    ⇒ 取到 undefined ⇒ 悄悄退回"宽松正则"，而那个正则在整份 JSON 里**先撞上了历史待办里的 v7**
//    ⇒ 门禁把"当前版本"判成 **v7**、反过来说已交付的 v9 是旧的（**假红**，方向正好反了）。
//    教训与硬规则 65/91 同源：**"取不到就退回兜底"必须能被看见** —— 所以这里①结构化路径优先
//    ②兜底逐级收窄 ③全失败 ⇒ R0 硬失败；④交付声明找不到也算硬失败（R0c）。
const DELIV = (pj && ((pj.project && pj.project.delivered) || pj.delivered)) || null;
const dl = (DELIV && DELIV.ep01) || null;

// ── 事实源（三·补）：**已交付集的事实表**（2026-09-13 gen21 新增）──────────────
// 每集一条：{ ep, dur（成片实测）, shots, cues（拼装脚本实测）, ver（交付声明里的版本号） }。
// 判据一律**按集取值**；状态文字里指名了 EPxx 就只认那一集，没指名就"匹配任一已交付集即可"——
// 这样既不会拿 EP01 的尺子量 EP02（假红），也不会放过一个谁都不匹配的旧数字（假绿）。
const DELIVERED = [];
for (const ep of ['ep01', 'ep02', 'ep03']) {
  const mp4 = path.join(ROOT, 'videos', ep, `${ep.toUpperCase()}-full.mp4`);
  if (!fs.existsSync(mp4)) continue;
  const s = shotsOf(path.join(ROOT, `_${ep}-assemble.mjs`));
  const dv = (DELIV && DELIV[ep]) || null;
  const vm = String((dv && dv.version) || '').match(/v?(\d+)/i);
  DELIVERED.push({
    ep: ep.toUpperCase(),
    dur: probeDuration(mp4),
    shots: (s.shots !== null && s.shots > 0) ? s.shots : (dv && Number(dv.shots)) || null,
    cues: (s.cues !== null && s.cues > 0) ? s.cues : (dv && Number(dv.subtitles)) || null,
    ver: vm ? Number(vm[1]) : null,
  });
}
const stamp = (() => {
  const v = dl && dl.version;
  const m0 = String(v || '').match(/v?(\d+)/i);
  if (m0) return Number(m0[1]);
  const s = JSON.stringify(pj || {});
  const m1 = s.match(/"version"\s*:\s*"v(\d+)"/);                 // 任何 version 字段
  if (m1) return Number(m1[1]);
  const m2 = s.match(/v(\d+)\s*\**\s*已(?:重拼)?交付/);            // 只有"已交付"的措辞才算
  return m2 ? Number(m2[1]) : null;
})();
if (stamp === null) STAMP_FAIL.push('R0 取不到"当前交付版本"（`project.delivered.ep01.version` 缺失，'
  + '且 `"version":"vN"` 与「vN 已交付」两种兜底也都没命中）⇒ 旧版会在这种情况下**静默跳过 R3、报假绿**。'
  + '请先在 project.json 的 `delivered.ep01.version` 里写清交付版本。');
if (!dl) STAMP_FAIL.push('R0c 找不到交付声明 `project.delivered.ep01` ⇒ 时长/镜数/字幕数的交叉校验（R0b）**无法进行**'
  + '（⚠️ 不许"找不到就跳过" —— 那正是硬规则 65 的静默失效）。');

// R0b：交付声明本身必须与现实一致（否则"声明"会把门禁带偏）
if (dl) {
  if (REAL_DUR && Number(dl.duration) && Math.abs(Number(dl.duration) - REAL_DUR) > 0.05)
    STAMP_FAIL.push(`R0b project.json delivered.ep01.duration=${dl.duration}，实测 mp4=${REAL_DUR.toFixed(2)}s ⇒ 交付声明与现实不符`);
  if (REAL_SHOTS !== null && dl.shots !== undefined && Number(dl.shots) !== REAL_SHOTS)
    STAMP_FAIL.push(`R0b project.json delivered.ep01.shots=${dl.shots}，拼装脚本实测=${REAL_SHOTS} 镜 ⇒ 交付声明与现实不符`);
  if (REAL_CUES !== null && dl.subtitles !== undefined && Number(dl.subtitles) !== REAL_CUES)
    STAMP_FAIL.push(`R0b project.json delivered.ep01.subtitles=${dl.subtitles}，拼装脚本实测=${REAL_CUES} 条字幕 ⇒ 交付声明与现实不符`);
}

// ── 扫描范围：活文件 ──────────────────────────────────────
//   ⚠️ 排除"教训/档案"类文件是**必须的**（gen14 实测的第四类误报）：
//      `experience/` 下的经验笔记、`_STV-CHECKLIST.md` 这类"往代教训汇编"里，
//      会**引用历史状态文字作为证据**（例：本项目 gen14 在 07- 里写了
//      「gen14 实测 bookshelf/00-书目.md 还写『最新已读章(哨兵)：49/1046』」——
//      那是在**记录当时的 bug**，不是当前状态）。把它们算进来 = 门禁必然误报，
//      而**误报多的门禁会被用户学会忽略，等于没有**（本文件头部已记这条纪律）。
//   ⚠️ 分隔符写法纪律（gen14 亲踩）：正则字面量里写 \\raw\\ 是**两个字面反斜杠**，
//      而 Windows 真实路径只有一个 ⇒ 该排除项**静默失效**（本次 experience/ 就是这么漏的）。
//      统一用 [\\/]seg[\\/] 形式，兼容两种分隔符。
const EXCLUDE_DIR = [/_archive/i, /ch-cards/i, /(^|[\\/])raw([\\/]|$)/i, /_backup/i, /node_modules/i, /\.git/i,
  /(^|[\\/])experience([\\/]|$)/i];         // 经验/教训笔记 ≠ 当前状态
const EXCLUDE_FILE = [/^_STV-CHECKLIST\.md$/i];   // 往代硬规则汇编（内含历史版本号引用）
const files = [];
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (!EXCLUDE_DIR.some((r) => r.test(p))) walk(p); continue; }
    if (!/\.(md|json)$/i.test(e.name)) continue;
    if (/^00-HANDOFF-archive/i.test(e.name)) continue;      // 归档=合法历史
    if (/\.(gaps|bak.*)$/i.test(e.name)) continue;
    if (EXCLUDE_FILE.some((r) => r.test(e.name))) continue; // 往代教训汇编
    files.push(p);
  }
};
walk(ROOT);

const rel = (p) => p.replace(ROOT + path.sep, '');
const FAIL = [], WARN = [];

for (const f of files) {
  let txt;
  try { txt = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''); } catch { continue; }
  // 逐行扫，便于给出定位
  const lines = txt.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i];
    if (!L.trim()) continue;

    // R1 哨兵 / 章数
    for (const m of L.matchAll(/哨兵[=：:]\s*(\d+)/g)) {
      if (Number(m[1]) !== SENTINEL) FAIL.push(`[${rel(f)}:${i + 1}] R1 哨兵文字=${m[1]}，实际=${SENTINEL} ⇒ 没同步`);
    }
    for (const m of L.matchAll(/最新已读章[^0-9]{0,8}(\d+)\s*\/\s*(\d+)/g)) {
      if (Number(m[1]) !== SENTINEL || Number(m[2]) !== SENTINEL)
        FAIL.push(`[${rel(f)}:${i + 1}] R1 「最新已读章 ${m[1]}/${m[2]}」，实际哨兵=${SENTINEL} ⇒ 没同步`);
    }
    for (const m of L.matchAll(/共\s*(\d{3,5})\s*章/g)) {
      if (Number(m[1]) !== SENTINEL && Number(m[1]) !== REAL_CH)
        FAIL.push(`[${rel(f)}:${i + 1}] R1 「共 ${m[1]} 章」，实际 ${SENTINEL} 章（索引 ${REAL_CH} 条）⇒ 没同步`);
    }

    // R2 成片时长 / R2b 镜数与字幕条数 / R3 交付版本
    //  ⚠️ 只查"状态类"行（历史叙述里出现旧数字是合法的：待办文字「本轮补 P014b 后实测 169.8s」是在记录当时的事实）。
    //     2026-09-12 gen15 放宽：除了 JSON 的 status/currentStage/note 字段与 `| 状态 |` 行，
    //     **集总览这类"事实表格行"也算状态**（`| 实测时长 |` / `| 交付版本 |` / `| 字幕 |` / `| 镜数 |`）——
    //     旧版只认 `| 状态 |`，于是「| 实测时长 | v7 = 173.49s / 22 镜 / 46 条字幕」这种**滞后文字被整行放过**。
    const STATUS_ROW = /^\s*\|\s*\**\s*(状态|实测时长|时长|交付版本|版本|字幕|字幕条数|镜数|分镜)\s*\**\s*\|/;
    const isStatusField = /"(status|currentStage|note|gates|version|duration|shots|subtitles)"\s*:/.test(L)
      || STATUS_ROW.test(L) || /^-?\s*\*\*(状态|当前|交付)\*\*/.test(L);
    // 只查"主要断言"所在的**句首段**：`沿革/历史/此前/曾` 之后是合法的历史沿革
    // 🆕 2026-09-14 gen28：再补三个**历史指代**标记 —— `上一版` / `旧成片` / `那版` / `归档`。
    //   为什么补：交付新版本时状态里**必须**写明"旧成片已归档为 …（含旧时长）"，
    //   否则读者不知道上一版去哪了；而旧时长是**历史事实**，不是"当前成片时长"的断言。
    //   实测（gen28）：新状态里那句「旧成片已归档 …__pre-gen28-210.13s.mp4」被 R2 判成
    //   「状态里的成片时长=210.13s 与实测 163.00s 不符」——**假红**（两侧口径不同，经验 91）。
    //   注意修的是**尺子**不是正文：句首仍照旧硬比，所以"把新时长写错"照样会被抓出来。
    const head = L.split(/沿革|历史沿革|此前|先前|曾(?:是|为|经)?|上一版|旧成片|那版|归档|（gen\d|\(gen\d|\| 沿革/)[0];
    if (isStatusField) {
      // 🔴 2026-09-13 gen21：判据从"跟 EP01 一个数比"改成"**跟已交付集的取值集合比**"，
      //    并按行内是否指名 EPxx 收窄范围。理由见上面 DELIVERED 的注释（原版把 EP02 的状态全判成假红）。
      const scoped = (t) => {
        const m = t.match(/EP0(\d)/i);
        return m ? 'EP0' + m[1] : null;
      };
      const allows = (key, t) => {
        const sc = scoped(t);
        return DELIVERED.filter((d) => !sc || d.ep === sc).map((d) => d[key]).filter((v) => v !== null && v !== undefined);
      };
      if (/EP0\d|成片|已交付|重拼/i.test(head)) {
        const ok = allows('dur', head);
        if (ok.length) {
          for (const m of head.matchAll(/(\d+\.\d+)\s*s(?:ec)?\b/g)) {
            const d = Number(m[1]);
            // 🆕 gen28：**文件名里的数字不算时长断言**（如 `…__pre-gen28-210.13s.mp4` 是归档文件名）。
            //   判据＝该数字**紧贴** `.mp4`（中间无空格）⇒ 这是路径的一部分，不是"成片时长＝…"的断言。
            const tail = head.slice(m.index + m[0].length, m.index + m[0].length + 5);
            if (/^\.mp4/i.test(tail)) continue;
            if (d > 30 && !ok.some((v) => Math.abs(v - d) <= 0.05))
              FAIL.push(`[${rel(f)}:${i + 1}] R2 状态里的成片时长=${m[1]}s，已交付集实测=${ok.map((v) => v.toFixed(2)).join(' / ')}s ⇒ 没同步`);
          }
        }
      }
      // R2b 字幕条数 / 镜数（事实源＝各集拼装脚本 SHOTS，实测）
      //  ⚠️ 数字前必须是"非单词字符"：否则 `P004 字幕漏「许飞：」` 会被当成"4 条字幕"（本门禁第一版就误报过，
      //     硬规则：误报多的门禁会被用户学会忽略，等于没有）
      const okC = allows('cues', head);
      if (okC.length) {
        for (const m of head.matchAll(/(?:^|[^\w])(\d{1,4})\s*条?\s*字幕/g)) {
          if (!okC.includes(Number(m[1])))
            FAIL.push(`[${rel(f)}:${i + 1}] R2b 状态里的字幕条数=${m[1]}，已交付集实测=${okC.join(' / ')} 条 ⇒ 没同步`);
        }
      }
      const okS = allows('shots', head);
      if (okS.length) {
        for (const m of head.matchAll(/(?:^|[^\w])(\d{1,3})\s*镜\b/g)) {
          if (!okS.includes(Number(m[1])))
            FAIL.push(`[${rel(f)}:${i + 1}] R2b 状态里的镜数=${m[1]}，已交付集实测=${okS.join(' / ')} 镜 ⇒ 没同步`);
        }
      }
    }

    // R3 旧版本号：只报**状态断言**
    //    ① 状态字段/状态行里的「vN 已交付」（含「已重拼交付」）而 N 不是**任何已交付集**的版本
    //    ② 任何地方出现「vN 已交付」却**同时**在同一行里写着「vM 重拼中/返工中」（M>N）⇒ 状态没跟着新版走
    {
      const sc = (head.match(/EP0(\d)/i) || [])[0];
      const okV = DELIVERED.filter((d) => !sc || d.ep === sc.toUpperCase()).map((d) => d.ver).filter((v) => v !== null);
      if (okV.length) {
        const hasInProgress = /v(\d+)\s*(重拼中|返工中|制作中)/.exec(L);
        for (const m of head.matchAll(/v(\d+)\s*\**\s*(?:已重拼)?已?交付/g)) {
          const v = Number(m[1]);
          if (okV.includes(v)) continue;
          if (isStatusField || (hasInProgress && Number(hasInProgress[1]) > v))
            FAIL.push(`[${rel(f)}:${i + 1}] R3 状态里写着「v${v} 已交付」，已交付集的版本=${okV.map((x) => 'v' + x).join(' / ')}${hasInProgress ? `（且同行还说 v${hasInProgress[1]} 在返工中）` : ''} ⇒ 没同步`);
        }
      }
    }
  }
}

console.log(`\n=== 状态文字新鲜度门禁 · ${path.basename(ROOT)} ===`);
console.log(`事实源（全部实测）：哨兵 = ${SENTINEL}（索引 ${REAL_CH} 条）`
  + (REAL_DUR ? ` ｜ 成片 EP01-full.mp4 = ${REAL_DUR.toFixed(2)}s` : ' ｜ （ffprobe 不可用，跳过时长校验）')
  + (REAL_SHOTS !== null ? ` ｜ SHOTS = ${REAL_SHOTS} 镜 / ${REAL_CUES} 条字幕` : '')
  + ` ｜ 当前交付版本 ${stamp !== null ? 'v' + stamp : '**取不到**'}`);
console.log(`扫描活文件 ${files.length} 个（已排除归档/速读卡/正文/备份/经验笔记/往代清单）\n`);
FAIL.unshift(...STAMP_FAIL);          // R0/R0b：事实源与交付声明本身的问题，先报

if (!FAIL.length) {
  console.log('✅ 所有状态文字与产物事实一致（哨兵 / 章数 / 成片时长 / 交付版本）。');
  process.exit(0);
}
console.log(`🔴 不一致 ${FAIL.length} 条：`);
FAIL.forEach((m) => console.log('  ❌ ' + m));
console.log('\n结论：❌ 状态文字滞后于产物 —— 用户在工作台看到的就是这些旧数字。先同步再交付。');
process.exit(1);

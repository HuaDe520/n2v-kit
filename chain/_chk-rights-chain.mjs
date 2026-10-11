#!/usr/bin/env node
/**
 * _chk-rights-chain.mjs —— **授权链 / 备案门禁**（2026-10 gen32 建）
 *
 * ## 为什么要有它
 * 本仓调研与平台协议都指向同一件事：**真正的变量不是产能，是"授权链是否干净"与"是否过审"**。
 *   · B站用户协议 **4.2**：「您在哔哩哔哩上传或发布的内容，**您保证对其享有合法的著作权或相应授权**」
 *     ⇒ 投稿那一刻就是法律承诺，链子断一节 = 侵权 ＋ 违约（**两条线同时触发**）。
 *   · 番茄自 2026-08-17 起**未授权直接佣金清零**；七猫小说改编短剧案**终审判赔 61.2 万元**。
 *   · **2026-04-01 起 AI 漫剧「先备案、后上线」**，备案要填**版权方/出品方**
 *     ⇒ 授权链不干净，**备案这一关就过不去**。
 * 靠记性守不住 ⇒ 落成**可机检的登记 + 门禁**。
 *
 * ## 判据（每条都可机检，红/绿明确）
 *   ① `rights.json` 必须在位、可解析、`works` 非空
 *   ② 每部作品 `source` ∈ {public-domain, original, platform-ip, direct-license}；
 *      **不接受**"未授权/unauthorized/空"
 *   ③ `public-domain` ⇒ 必须有 `author` ＋ `death_year`，且 **今年 − death_year > 50**
 *      （自然人作品保护期＝终生＋死后 50 年；合作作品按**最后去世**者，须在 `basis` 里说明）
 *      🔴 **"看着很老"不是判据** —— 缺 death_year 一律红。
 *   ④ `platform-ip` ⇒ 必须有 `platform` / `ip_id` / `agreement_ref` / `term_years` / `exclusive`
 *   ⑤ `direct-license` ⇒ 必须有 `contract_ref` ＋ `rights` **同时含「改编权」与「信息网络传播权」** ＋ `term_years`
 *   ⑥ 每部作品必须有 `filing.status`（备案）；**`status:"未备案"` 且已发行 ⇒ 红**
 *   ⑦ 🔴 **冲突检查**：`platform-ip.exclusive === true` 而 `first_release_platform` 不是该平台
 *      ⇒ 报**冲突**（同一部作品不能既许某平台独家、又首发在别处；B站签约项目要求「完整版首发在 B 站」）
 *
 * ## 用法
 *   node _chk-rights-chain.mjs [项目根] [--json] [--template]
 *   --template  打印一份可直接改的 rights.json 骨架
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const JSON_OUT = args.includes('--json');
const TEMPLATE = args.includes('--template');
const ROOT = path.resolve(args.find((a) => !a.startsWith('--')) || path.dirname(fileURLToPath(import.meta.url)));
const FILE = path.join(ROOT, 'rights.json');
const YEAR = new Date().getFullYear();
const SOURCES = ['public-domain', 'original', 'platform-ip', 'direct-license'];

const TEMPLATE_TXT = `{
  "note": "授权链登记。每部作品一条；source 四选一。改完跑 node _chk-rights-chain.mjs",
  "works": [
    {
      "work_id": "ep01",
      "title": "（作品名）",
      "source": "public-domain",
      "public_domain": {
        "author": "（作者）",
        "death_year": 1715,
        "basis": "自然人作品，作者卒于 1715，保护期（终生+50 年）已届满",
        "edition": "（用了哪个版本；⚠️ 现代点校本/注释/译文另有著作权，须自行核对）"
      },
      "filing": { "status": "未备案", "subject": "（备案主体）", "number": "" }
    },
    {
      "work_id": "ep02",
      "title": "（作品名）",
      "source": "platform-ip",
      "platform_ip": {
        "platform": "番茄/抖音短剧版权中心",
        "ip_id": "（IP 编号）",
        "agreement_ref": "（模式二签约/申请记录）",
        "authorized_at": "2026-10",
        "term_years": 5,
        "exclusive": false,
        "first_release_platform": "bilibili"
      },
      "filing": { "status": "平台自审后报省级备案", "subject": "（备案主体）", "number": "" }
    }
  ]
}
`;

if (TEMPLATE) { console.log(TEMPLATE_TXT); process.exit(0) }

const bad = [], warn = [], ok = [];
const R = (m) => bad.push(m);
const W = (m) => warn.push(m);
const O = (m) => ok.push(m);

let j = null, parseErr = null;
if (!fs.existsSync(FILE)) {
  R(`缺 rights.json（授权链登记）—— 用 \`node _chk-rights-chain.mjs --template\` 拿骨架`);
} else {
  try { j = JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, '')) }
  catch (e) { parseErr = e.message; R(`rights.json 解析失败：${e.message}`) }
}

if (j) {
  const works = Array.isArray(j.works) ? j.works : [];
  if (!works.length) R('rights.json 里 works 为空');
  for (const w of works) {
    const id = w.work_id || '(缺 work_id)';
    // ②
    if (!SOURCES.includes(w.source)) { R(`[${id}] source 非法或缺失：${JSON.stringify(w.source)}（只认 ${SOURCES.join(' / ')}）`); continue }
    // ③ 公版：**可计算**的判据
    if (w.source === 'public-domain') {
      const pd = w.public_domain || {};
      if (!pd.author) R(`[${id}] 公版书缺 author`);
      if (typeof pd.death_year !== 'number') {
        R(`[${id}] 公版书缺 death_year（**"看着很老"不是判据**）`);
      } else {
        const years = YEAR - pd.death_year;
        if (years <= 50) R(`[${id}] 公版判定不成立：作者卒于 ${pd.death_year}，距今 ${years} 年，未满 50 年`);
        else O(`[${id}] 公版：作者卒于 ${pd.death_year}（距今 ${years} 年 > 50）`);
      }
      if (!pd.basis) W(`[${id}] 公版书建议写 basis（保护期算法/合作作品最后去世者说明）`);
      if (!pd.edition) W(`[${id}] 公版书建议写 edition —— ⚠️ 现代点校本/注释/译文**另有著作权**`);
    }
    // ④ 平台 IP
    if (w.source === 'platform-ip') {
      const pi = w.platform_ip || {};
      for (const k of ['platform', 'ip_id', 'agreement_ref', 'term_years', 'exclusive']) {
        if (pi[k] === undefined || pi[k] === '') R(`[${id}] platform-ip 缺字段 ${k}`);
      }
      if (pi.exclusive === true && pi.first_release_platform && pi.first_release_platform !== pi.platform) {
        R(`[${id}] **冲突**：声明 ${pi.platform} 独家，却把首发放在 ${pi.first_release_platform}`);
        R(`       （B站签约项目要求「完整版首发在 B 站」；同一部作品不能两边都许）`);
      }
      if (pi.term_years >= 5) W(`[${id}] 授权期 ${pi.term_years} 年 —— 确认这就是你要背的义务（不可撤销类条款尤甚）`);
    }
    // ⑤ 直接授权
    if (w.source === 'direct-license') {
      const dl = w.direct_license || {};
      if (!dl.contract_ref) R(`[${id}] direct-license 缺 contract_ref`);
      if (!Array.isArray(dl.rights) || !dl.rights.length) R(`[${id}] direct-license 缺 rights`);
      else {
        for (const need of ['改编权', '信息网络传播权']) {
          if (!dl.rights.some((x) => String(x).includes(need))) R(`[${id}] direct-license 的权利里**没有「${need}」** ⇒ 改编/上线都会侵权`);
        }
      }
      if (dl.term_years === undefined) R(`[${id}] direct-license 缺 term_years`);
    }
    // ⑥ 备案
    const st = w.filing && w.filing.status;
    if (!st) R(`[${id}] 缺 filing.status —— **2026-04-01 起 AI 漫剧先备案后上线**`);
    else if (/未备案/.test(st)) R(`[${id}] filing.status = 未备案 ⇒ **未备案上架会被下架**（走"<100 万→平台自审后报省级备案"最轻路径）`);
    else O(`[${id}] 备案状态：${st}`);
  }
}

if (JSON_OUT) {
  console.log(JSON.stringify({ root: ROOT, file: FILE, year: YEAR, bad, warn, ok }, null, 1));
  process.exit(bad.length ? 1 : 0);
}

console.log(`\n=== 授权链 / 备案门禁 · ${path.basename(ROOT)} ===`);
console.log(`登记文件：${FILE}（基准年 ${YEAR}）\n`);
for (const m of ok) console.log('  ✅ ' + m);
for (const m of warn) console.log('  ⚠️ ' + m);
for (const m of bad) console.log('  ❌ ' + m);
if (!ok.length && !warn.length && !bad.length) console.log('  （无内容）');
console.log(bad.length
  ? `\n❌ ${bad.length} 条不通过 —— 授权链/备案没理清之前**不要投出去**（B站协议 4.2 是你签的字）。`
  : `\n✅ 授权链与备案登记通过（${ok.length} 条）`);
console.log('');

process.exit(bad.length ? 1 : 0);

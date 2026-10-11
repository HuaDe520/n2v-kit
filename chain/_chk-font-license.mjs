#!/usr/bin/env node
/**
 * _chk-font-license.mjs —— **字体许可门禁**（2026-10 gen32 建）
 *
 * ## 为什么要有它（本机实测的真事）
 * 成片里**渲染了未授权字体**＝对外发行的侵权风险。本项目实测两处：
 *   · `make-shot23.py:9` → `C:\Windows\Fonts\msyh.ttc`（微软雅黑）＋ `simhei.ttf`（黑体）＋ `simsun.ttc`（宋体）
 *   · `merge-final.py:51` → `force_style=FontName=Microsoft YaHei`
 * **微软雅黑由方正为微软定制、版权在方正**，微软的许可限于 **Windows 系统内使用**；
 * 把它渲染进**对外发行的成片字幕**属超出许可范围 —— 这是国内字体索赔的经典标的。
 * ⚠️ 公允地说：字库单字是否构成美术作品、许可范围怎么解释，**主张强弱本身有争议**；
 *    但**换成开源字体的成本几乎为零**，没有任何理由去赌。
 *
 * ## 判据（三条，可机检）
 *   ① 命中 **黑名单**（系统字体／商业字库）⇒ **报红**（非零退出）
 *   ② 命中 **白名单**（开源可商用）⇒ 通过
 *   ③ 命中 **未知** ⇒ **只提示、不算失败**
 *      —— 为什么未知不判红：本仓规则 91「**误报多的门禁会被学会忽略 ＝ 等于没有**」。
 *      字体名千变万化，未知项交给人看一眼，比让门禁天天假红更有效。
 *
 * ## 扫什么
 *   · 字体文件路径（`.ttf/.ttc/.otf/.woff2`，含 `C:\Windows\Fonts\...`）
 *   · ASS/SSA 的 `Style: ...,Fontname` 行
 *   · ffmpeg `subtitles=...:force_style=...FontName=...`
 *   · PIL `ImageFont.truetype('...')`
 *   · CSS `font-family:`
 *   **排除**：node_modules / .git / _archive* / _backup* / *.min.js / webpack 分包 /
 *            tokenizer.json / vocab.json / 大于 300KB 的文件（全是噪声，实测占 220/222 行）。
 *
 * ## 用法
 *   node _chk-font-license.mjs                 # 扫脚本所在目录（部署后在项目根）
 *   node _chk-font-license.mjs <目录>          # 扫指定目录
 *   node _chk-font-license.mjs <目录> --all    # 不设深度上限
 *   node _chk-font-license.mjs --json
 *
 * 🔴 **白名单/黑名单都要以各字体自己的 LICENSE 为准**：换字体前请核对官方许可文件
 *    （OFL 类还要求**保留许可声明**）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const JSON_OUT = args.includes('--json');
const ALL = args.includes('--all');
const ROOT = path.resolve(args.find((a) => !a.startsWith('--')) || path.dirname(fileURLToPath(import.meta.url)));

/** 黑名单：系统字体 + 已知商业字库（归一化后做子串匹配） */
const BLACK = [
  // —— Windows / macOS 系统字体（许可限于系统内使用）——
  'msyh', 'microsoftyahei', 'yahei', '微软雅黑',
  'simhei', 'simsun', 'nsimsun', 'simkai', 'simfang', 'kaiti', 'fangsong',
  '黑体', '宋体', '楷体', '仿宋',
  'msjh', 'mingliu', 'pingfang', '苹方', 'hiragino',
  'sthei', 'stkaiti', 'stsong', 'sthupo', 'songti', 'heiti',
  'deng', 'dengxian', '等线', 'youyuan', '幼圆', 'lisu', 'lishu', '隶书', 'yaoti', 'fzyt', '方正姚体',
  // —— 已知商业字库（方正/汉仪/华文/文鼎/造字工房/字魂/其他）——
  'fz', 'fangzheng', '方正', 'hanyi', 'hydianying', '汉仪',
  'huawen', '华文', 'wending', '文鼎', 'zaozigongfang', '造字工房',
  'zihun', '字魂', 'ruizi', '锐字', 'yiqi', '义启', 'changcheng', '长城',
];

/** 白名单：开源/免费可商用（归一化后做子串匹配） */
const WHITE = [
  'notosans', 'notoserif', 'notosanscjk', 'notoserifcjk', 'notosanssc', 'notoserifsc', 'noto',
  'sourcehansans', 'sourcehanserif', 'sourcehan', 'siyuan', '思源',
  'lxgw', 'lxgwwenkai', 'wenkai', '霞鹜', '霞鹭',
  'smileysans', '得意黑',
  'alibabapuhuiti', 'puhuiti', '阿里巴巴普惠体', 'alimama',
  'sarasa', '更纱', 'zcool', '站酷',
  'dejavu', 'opensans', 'roboto', 'inter', 'firasans', 'lato', 'montserrat',
  'harmonyossans', '鸿蒙', 'misans', '小米', 'opposans',
  'wenquanyi', '文泉驿', 'jetbrainsmono', 'sourcecodepro', 'freeserif', 'freesans',
];

const norm = (s) => String(s).replace(/\.(ttf|ttc|otf|woff2?)$/i, '').replace(/[\s_\-'"<>]/g, '').toLowerCase();
const classify = (raw) => {
  const n = norm(path.basename(String(raw).trim()));
  if (!n) return null;
  // 白名单优先：'fz' 这类短黑名单词会误伤，所以先看白
  if (WHITE.some((w) => n.includes(w))) return { name: raw, verdict: 'white' };
  const hit = BLACK.find((b) => n.includes(b));
  if (hit) return { name: raw, verdict: 'black', rule: hit };
  return { name: raw, verdict: 'unknown' };
};

const SKIP_DIR = /(^|[\\/])(node_modules|\.git|_archive[^\\/]*|_backup[^\\/]*|__pycache__|\.venv|venv|site-packages|Default|Extensions|Cache|Code Cache|GPUCache|Local Storage|IndexedDB|Service Worker|Session Storage)([\\/]|$)/;
//   🔴 还要排除**浏览器 profile 目录**：实测 `fanqie-login-profile` 里的扩展包
//   （webpack 分包里的 CSS font-family 字体栈）会贡献 **70+ 条假阳性** ——
//   它们**不是我们渲染进产物的东西**，门禁不该管。判据：路径里出现这些名字。
//   ⚠️ 同时排除 **`_fonttest/`（字体对比实验目录）**：那里的脚本**故意引用旧字体做基线对照**
//   （`msyh.ttc` vs `NotoSansSC-VF.ttf` 并排渲一帧比可读性），把它们算成违规就是自己骗自己。
//   ⚠️ 并排除 **`_fontswap-backup-*/`**：那是替换前的**旧版本备份**，**故意保留旧字体**
//   （用来回滚与对比）⇒ 算成违规等于"把历史当现状"。
const SKIP_PATH = /(login-profile|edge-cdp|-profile[\\/]|bili-js|\.agent-browser|WebStorage|blob_storage|[\\/]_fonttest[\\/]|[\\/]_fontswap-backup)/i;
const SKIP_FILE = /(\.min\.js$|^npd\.|^chunk|^vendor|tokenizer\.json$|vocab\.json$|package-lock\.json$|\.map$)/i;
//   ⚠️ **豁免门禁自己**：它的头注释里**逐字引用了** `msyh.ttc` 作为反例
//   （本仓的规矩是判据写在头注释里），不豁免就会**每次自报一处假阳性**。
const SELF = path.basename(fileURLToPath(import.meta.url));
const MAX_BYTES = 300 * 1024;
//   默认只扫"会进产物"的那几类：脚本（可能含 ffmpeg/PIL 调用）、字幕文件。
//   `.css/.html/.json/.md/.txt` 默认不扫（多为界面/文档噪声），要扫加 `--all`。
const EXTS = new Set(['.py', '.mjs', '.js', '.ps1', '.sh', '.cmd', '.bat', '.ass', '.ssa', '.srt', '.vtt']);
const EXTS_ALL = new Set([...EXTS, '.css', '.html', '.json', '.txt', '.md']);

function looksBundled(p) {
  // 打包产物启发式：`.js` 里出现超长行（>4000 字符）＝ 压缩过的 bundle
  if (!/\.(js|mjs)$/i.test(p)) return false;
  try {
    const t = fs.readFileSync(p, 'utf8');
    const lines = t.split(/\r?\n/);
    return lines.some((l) => l.length > 4000);
  } catch { return false }
}

function walk(dir, depth = 0, acc = []) {
  if (!ALL && depth > 6) return acc;
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }) } catch { return acc }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (SKIP_PATH.test(p)) continue;
    if (e.isDirectory()) { if (!SKIP_DIR.test(p)) walk(p, depth + 1, acc); continue }
    if (e.name === SELF || SKIP_FILE.test(e.name)) continue;
    const ext = path.extname(e.name).toLowerCase();
    if (!(ALL ? EXTS_ALL : EXTS).has(ext)) continue;
    try { if (fs.statSync(p).size > MAX_BYTES) continue } catch { continue }
    if (looksBundled(p)) continue;
    acc.push(p);
  }
  return acc;
}

const PATTERNS = [
  // 字体文件路径（含绝对路径与相对路径）
  { re: /(?:[A-Za-z]:)?[\\/][^"'\s()<>|]*?\.(?:ttf|ttc|otf|woff2?)\b/gi, why: '字体文件路径' },
  { re: /Fontname\s*[:=]\s*([^,\r\n]+)/gi, why: 'ASS Style Fontname', g1: true },
  { re: /force_style=[^\r\n]*?FontName\s*=\s*([^,\\\r\n]+)/gi, why: 'ffmpeg force_style FontName', g1: true },
  { re: /ImageFont\.truetype\(\s*['"]([^'"]+)['"]/gi, why: 'PIL truetype', g1: true },
  { re: /font-family\s*:\s*([^;\r\n]+)/gi, why: 'CSS font-family', g1: true },
];

const files = walk(ROOT);
const black = [], unknown = [], white = [];
for (const p of files) {
  let t = '';
  try { t = fs.readFileSync(p, 'utf8') } catch { continue }
  const lines = t.split(/\r?\n/);
  for (const { re, why, g1 } of PATTERNS) {
    re.lastIndex = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const m = line.match(re);
      if (!m) continue;
      for (const raw0 of m) {
        const raw = g1 ? (line.match(re) || [])[1] : raw0;
        if (!raw) continue;
        const c = classify(g1 ? raw : raw0);
        if (!c) continue;
        const rec = { file: path.relative(ROOT, p), line: i + 1, name: c.name.trim().slice(0, 60), why, verdict: c.verdict, rule: c.rule };
        if (c.verdict === 'black') black.push(rec);
        else if (c.verdict === 'white') white.push(rec);
        else unknown.push(rec);
      }
      if (g1) break; // 每个模式每行只取一次组
    }
  }
}

const seen = new Set();
const uniq = (arr) => arr.filter((r) => { const k = r.file + ':' + r.line + ':' + r.name; if (seen.has(k)) return false; seen.add(k); return true });
const B = uniq(black), W = uniq(white), U = uniq(unknown);

if (JSON_OUT) {
  console.log(JSON.stringify({ root: ROOT, scanned: files.length, black: B, unknown: U, whiteCount: W.length }, null, 1));
} else {
  console.log(`\n=== 字体许可门禁 · ${ROOT} ===`);
  console.log(`扫描 ${files.length} 个文件（已排除 node_modules/_archive/分包/tokenizer 等噪声）\n`);

  if (W.length) console.log(`✅ 白名单命中 ${W.length} 处（开源可商用；仍请核各自 LICENSE）`);
  if (U.length) {
    console.log(`\n⚠️ 未知字体 ${U.length} 处 —— **不判红，请人看一眼**：`);
    for (const r of U.slice(0, 12)) console.log(`   · ${r.file}:${r.line}  「${r.name}」（${r.why}）`);
    if (U.length > 12) console.log(`   …… 还有 ${U.length - 12} 处`);
  }
  if (B.length) {
    console.log(`\n❌ **黑名单命中 ${B.length} 处（系统字体/商业字库）—— 这就是侵权风险点**：`);
    for (const r of B) console.log(`   · ${r.file}:${r.line}  「${r.name}」 ← 匹配规则 "${r.rule}"（${r.why}）`);
    console.log(`\n   ⇒ 改成开源可商用：**思源黑体 / Noto Sans SC、霞鹜文楷(LXGW)、阿里巴巴普惠体、得意黑、站酷系列**等。`);
    console.log(`   ⇒ 理由：系统字体的许可限于「系统内使用」，渲染进**对外发行的成片**属超出许可。`);
  } else {
    console.log(`\n✅ 黑名单 0 命中（未发现系统字体/商业字库被渲染进产物）`);
  }
  console.log('');
}

process.exit(B.length ? 1 : 0);

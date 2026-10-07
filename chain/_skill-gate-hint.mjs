/**
 * _skill-gate-hint.mjs —— **技能侧"动作触发"的落地点**（2026-09-13 gen19 建）
 *
 * ## 为什么要有它（这是并行插件线留给正常线的唯一一件，已挂了两代）
 * 经验侧有三层结构并且**落地了**：必读层 / 按动作分册 / 强制层（`_exp-gate-hint.mjs`，被 **5 个驱动** import）。
 * 技能侧 2026-09-13 也拆了册、也建了 `_skill-for.mjs --gates` —— 但**全项目 grep 下来 0 个驱动调用它**
 * （命中的只有它自己的源码与文档）⇒ 技能侧那句"按动作取册"一直停在**"等人记得跑"**。
 *
 * 这就是被记过两次的同一个病：
 *   · 第 83 条「以后不会再犯**只能靠门禁，不能靠承诺**」
 *   · gen17 踩坑「**建了门禁 ≠ 门禁在跑**：`_qa-cell-gate.py` 建好整整一代没接进任何驱动，判据＝它是被脚本自动调用，还是等人记得跑？」
 *   · 第 109 条「门控要"静态插件 + 规则数据 + 数据门禁"三件套才叫自动」
 * ⇒ 本模块就是那个"焊点"：**生产驱动一开工，就把"这件事的技能手册在哪、必须跑哪些门禁"打出来**。
 *
 * ## 与经验侧的分工（别把两件事混了）
 *   `_exp-gate-hint.mjs` → `D:\dsh\output\experience\by-scene\<场景>.md`（**经验**：踩过的坑 + 参数数值）
 *   本模块                → `<技能>/stages/<NN-分册>.md`（**操作手册**：这一步该怎么做）
 * 两边各自解析**同一个标记行** `本场景相关门禁：…`（实测两册头部都用这一行，口径天然一致）。
 *
 * ## 输出纪律（别把日志刷爆）
 * 只打三行：① 这一册管什么 ② 本动作门禁 ③ 想看全文的那条命令。**不**打印规则正文。
 *
 * ## 用法（在驱动脚本里两行接入）
 *   import { skillHint } from './_skill-gate-hint.mjs';
 *   skillHint('assets');      // n2v：assets / episodes / to-production / intake-read / handoff / confirm-panel
 *                             // stv：frames / video / storyboard / consistency / deliver / handoff
 *
 * ⚠️ **fail-open**：找不到技能目录（换机器 / 技能没装）时**静默返回**，绝不阻断生产。
 *    这与插件的四道门同一条准则（读数或规则读不到就放行）。
 * ⚠️ 分册短名 = 去编号去扩展名（`02-assets.md` → `assets`；`04-frames.md` → `frames`）。
 * 🔴 **路径一律走 `fileURLToPath`**，绝不用 `new URL(...).pathname`：本项目路径含中文，
 *    `.pathname` 会把中文百分号编码 ⇒ 产物落进**不存在的假目录且不报错**（经验第 40 条，
 *    本文件第一版就被插件门控当场拦下过一次）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 技能根目录候选（照 `_skill-for.mjs` 的写法；env 可覆盖，便于换机器） */
const SKILL_ROOTS = (process.env.N2V_SKILL_ROOTS
  ? process.env.N2V_SKILL_ROOTS.split(path.delimiter)
  : [
      'C:/Users/Administrator/.agents/skills/novel-to-video',
      'C:/Users/Administrator/.agents/skills/script-to-video',
    ]).filter(Boolean);

/**
 * 收集两个技能的全部分册。
 *
 * 🔴 **键必须带技能前缀**：两个技能**各有一个** `07-confirm-panel.md`（短名都是 `confirm-panel`），
 *    早先版本只按短名当 Map 键 ⇒ 后读的**静默覆盖**先读的，`skillHint('confirm-panel')` 会拿到另一个技能的手册
 *    且**没有任何报错**（正是"门禁建了却在空转"的同族病，本文件自检第一次跑就抓到了）。
 *    现在：**权威键 = `<技能短名>/<分册短名>`**（如 `n2v/confirm-panel`、`stv/confirm-panel`）；
 *    短名仍可用（唯一时），**歧义时明说取的是哪一个**，绝不静默。
 * @returns {{byKey: Map<string, object>, collisions: string[]}}
 */
function collect() {
  const byKey = new Map();
  for (const root of SKILL_ROOTS) {
    const dir = path.join(root, 'stages');
    if (!fs.existsSync(dir)) continue;
    // 技能短名：novel-to-video → n2v，script-to-video → stv（其余取首段小写）
    const full = path.basename(root);
    const skill = full === 'novel-to-video' ? 'n2v' : full === 'script-to-video' ? 'stv' : full.toLowerCase();
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.md')).sort()) {
      const abs = path.join(dir, f);
      let t = '';
      try { t = fs.readFileSync(abs, 'utf8').replace(/^\uFEFF/, ''); } catch { continue; }
      const short = f.replace(/^\d+-/, '').replace(/\.md$/, '');
      byKey.set(`${skill}/${short}`, {
        skill,
        skillFull: full,
        short,
        file: f,
        abs,
        title: (t.match(/^#\s*分册\s*·\s*(.+)/) || [])[1] || f,
        when: (t.match(/什么时候\*\*必须\*\*读我：(.+)/) || [])[1] || '',
        gates: (t.match(/本场景相关门禁：(.+)/) || [])[1] || '',
      });
    }
  }
  // 歧义短名（同名分册存在于多个技能）
  const collisions = [];
  const byShort = new Map();
  for (const c of byKey.values()) {
    if (!byShort.has(c.short)) byShort.set(c.short, []);
    byShort.get(c.short).push(c);
  }
  for (const [s, arr] of byShort) if (arr.length > 1) collisions.push(s);
  return { byKey, collisions, byShort };
}

/**
 * 打印"这件事的技能手册在哪 + 必须跑哪些门禁"。
 * @param {string} chapter 分册短名（如 `assets` / `frames`），或**带技能前缀的权威名**（`n2v/assets` / `stv/frames`）。
 *   同名分册（`confirm-panel`）**必须带前缀**，否则会打印歧义警告并取其中一个（绝不静默）。
 * @returns {{ok:boolean, key:string, resolvedKey?:string, skill?:string, title?:string, gates?:string, file?:string, ambiguous?:string[]}}
 */
export function skillHint(chapter) {
  try {
    const { byKey, byShort } = collect();
    if (!byKey.size) return { ok: false, key: chapter };            // fail-open
    const c = byKey.get(chapter);
    if (!c) {
      // 支持不带前缀的短名；歧义时**明说**取了哪一个
      const arr = byShort.get(chapter) || [];
      if (arr.length === 1) return emit(chapter, arr[0]);
      if (arr.length > 1) {
        console.log(`\n── 📘 技能（按动作触发）· ⚠️「${chapter}」在两个技能里都有，已取 ${arr[0].skillFull} ──`);
        console.log(`   要指定请用带前缀的名字：${arr.map((x) => `${x.skill}/${x.short}`).join(' ／ ')}`);
        const r = emit(chapter, arr[0]);
        return { ...r, ambiguous: arr.map((x) => `${x.skill}/${x.short}`) };
      }
      // 短名写错时**不静默**：列出可用短名（这是"配置错误"，与"技能没装"是两回事）
      console.log(`\n── 📘 技能（按动作触发）· ⚠️ 没有叫「${chapter}」的分册 ──`);
      console.log(`   可用：${[...byKey.keys()].sort().join(' / ')}`);
      console.log('────────────────────────────────────────\n');
      return { ok: false, key: chapter, reason: 'unknown-chapter' };
    }
    return emit(chapter, c);
  } catch {
    return { ok: false, key: chapter };                            // fail-open：提示不该阻断生产
  }
}

/** 真正打印一册（失败也不抛 —— 提示不该阻断生产） */
function emit(asked, c) {
  console.log(`\n── 📘 技能（按动作触发）· ${c.title} ──`);
  console.log(`   ${c.skillFull} / stages/${c.file}`);
  if (c.when) console.log(`   本册管什么：${c.when}`);
  console.log(`   ✅ 本动作门禁：${c.gates || '（无）'}`);
  console.log(`   看全文：read "${c.abs}"`);
  console.log('────────────────────────────────────────\n');
  return { ok: true, key: asked, resolvedKey: `${c.skill}/${c.short}`, skill: c.skill, title: c.title, gates: c.gates, file: c.file };
}

/** 一次性列出全部分册（供自检/调试用，驱动不必调用） */
export function skillChapters() {
  const { byKey, collisions } = collect();
  return { chapters: [...byKey.entries()].map(([k, v]) => ({ key: k, short: v.short, skillFull: v.skillFull, file: v.file, gates: v.gates })), collisions };
}

// ── 直接跑本文件时 = 自检（可当门禁用）────────────────────────────────────────
// 判据（**自校准，不写死册数** —— 写死数字会在技能升级/再拆册时变成永远修不掉的假红，同规则 91）：
//   ① 两个技能根都在；② **磁盘上有几个 .md 分册，就必须解析出几个**（少一个 = 解析口径变了，
//   驱动会静默少打一行，正是"建了门禁 ≠ 门禁在跑"的形态）；③ 每册都有「本场景相关门禁：」行；
//   ④ 同名分册必须**各自独立成键**（带技能前缀），不许互相覆盖（本项目实测：两技能各有一个
//   `07-confirm-panel.md`，早先只按短名当键 ⇒ 后读的静默盖掉先读的）。
const SELF = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(SELF)) {
  const { chapters, collisions } = skillChapters();
  const roots = SKILL_ROOTS.filter((r) => fs.existsSync(path.join(r, 'stages')));
  // 真值：直接数磁盘上的 .md（不经过任何解析逻辑）
  const onDisk = roots.flatMap((r) => fs.readdirSync(path.join(r, 'stages')).filter((x) => x.endsWith('.md')).map((x) => x));
  const bySkill = chapters.reduce((m, c) => ((m[c.skillFull] = (m[c.skillFull] || 0) + 1), m), {});
  const noGates = chapters.filter((c) => !c.gates);

  console.log('\n=== _skill-gate-hint 自检 ===');
  console.log(`技能根：${roots.join('  |  ')}`);
  console.log(`分册：磁盘 ${onDisk.length} 册 ／ 解析出 ${chapters.length} 册 ` + Object.entries(bySkill).map(([k, v]) => `（${k} ${v}）`).join(''));
  console.log(`门禁行：${chapters.length - noGates.length}/${chapters.length} 册有「本场景相关门禁：」行`);
  console.log(`同名分册（必须带前缀取用）：${collisions.length ? collisions.map((s) => `${s} → n2v/${s} ／ stv/${s}`).join(', ') : '（无）'}`);
  if (noGates.length) console.log('  ⚠️ 缺门禁行：' + noGates.map((c) => `${c.skillFull}/${c.file}`).join(', '));

  const countOk = chapters.length === onDisk.length;   // ② 解析数 == 磁盘数（合并键会少，正是本次修的 bug）
  const ok = roots.length === 2 && countOk && !noGates.length;
  console.log(ok
    ? `✅ 两个技能 ${chapters.length} 册全部独立可解析、每册都有门禁行（驱动接入不会静默失效/串册）`
    : `❌ 解析异常：技能根缺失(${roots.length}/2) / 册数不符(磁盘 ${onDisk.length} vs 解析 ${chapters.length}) / 缺门禁行(${noGates.length})`);
  process.exit(ok ? 0 : 1);
}

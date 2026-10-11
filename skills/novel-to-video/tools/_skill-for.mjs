#!/usr/bin/env node
/**
 * _skill-for.mjs —— **按动作取技能手册**（2026-09-13 gen16 建；T49 那套"动作触发"的技能侧落地）
 *
 * ## 为什么要有它（用户点名的那句话）
 * 用户问过：「**不是必须读的经验怎么保证犯过的错不再踩呢？**」——技能分册同理：
 * 光把 `SKILL.md` 拆成 `stages/` 分册，等于**把内容藏起来**（没人记得有那一册）。
 * ⇒ 必须有"动作触发"：**做事之前跑一句**，它把该册的入口与**必须跑的门禁**一起怼到眼前。
 *
 * ## 用法（在任意项目目录下跑；也随 `chain/` 铺到项目根）
 *   node <技能>/tools/_skill-for.mjs --list              # 列出两个技能全部分册
 *   node <技能>/tools/_skill-for.mjs --scan              # 自检：每册头部四件是否齐全
 *   node <技能>/tools/_skill-for.mjs <分册短名>          # 打印该册怎么读 + 本动作门禁
 *   node <技能>/tools/_skill-for.mjs <分册短名> --gates  # 只打印门禁（供驱动预检调用）
 *   node <技能>/tools/_skill-for.mjs <分册短名> --full    # 直接打印该册全文
 *
 * 分册短名 = 去编号去扩展名，如 `assets` / `to-production` / `storyboard` / `handoff`。
 *
 * ## 🔴 2026-10 gen32 修（两处，根因同一个：技能根是"猜"出来的）
 *   ① **写死本机绝对路径**（旧 L27-28 的 `C:/Users/Administrator/...`）⇒ 换机器/换用户即失效，
 *      而这个仓是**要推 GitHub 的**（`PUSH.md`）。
 *   ② **同一册被扫两遍**：旧 `SKILL_ROOTS` 同时收了「技能自带目录」与「写死的部署目录」，
 *      两份都没去重 ⇒ 从任一位置运行都输出 **19 册 ×2 = 38 册**（`--scan` 报"38 册头部四件齐"），
 *      `_skill-for.mjs storyboard` 会**打两整块**（两块内容相同，只差路径）。
 *      ⇒ 危害不止多打一遍：**两份一旦分叉，取册会同时给出两个版本的同一册**，
 *        而调用方无从判断该信哪一份 —— 与 `sync.mjs:9` 记的那次事故（"agent 读到的仍是错的"）同源。
 *
 *   **修法（两处一起，判据可机检）**：
 *   ③ 技能根改为**按容器枚举 + env 覆盖 + 按技能名去重**（先出现的优先 ⇒ 技能自带 > 部署），
 *      不再写死任何机器路径；env 名沿用 `sync.mjs:49` 已有的 `N2V_SKILLS_DIR` / `USERPROFILE` 约定；
 *   ④ **按技能名去重**（同一技能只留一个根）⇒ `--list/--scan` 各册**只出现一次**。
 *   验收：`--scan` 应报 **19 册**（n2v 8 ＋ stv 11），不再是 38；`--list` 里每个技能只出现一次。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/**
 * 技能部署根（env 可覆盖，便于换机器）—— **沿用 `sync.mjs:49` 的同一套约定**，
 * 全链只有一处定义，避免"两套路径推导必然漂移"（RUNTIME.md §8.1 的教训）。
 */
const SKILLS_DIR = process.env.N2V_SKILLS_DIR
  || path.join(process.env.USERPROFILE || os.homedir() || '.', '.agents', 'skills');

/**
 * 解析技能根（**不写死机器路径**）。
 *   ① 从 `<容器>/<技能>/tools/` 运行 ⇒ 容器 = `HERE/../..`（仓内或部署内都成立）；
 *   ② 从项目根运行（`chain/` 铺下来的那份）⇒ ① 找不到，回退 `SKILLS_DIR`。
 * 两个来源都按"子目录里有 `stages/`"判定是不是技能，最后**按技能名去重**（先出现的优先）。
 * @returns {string[]} 技能根绝对路径
 */
function skillRoots() {
  const cands = [];
  const containers = [path.resolve(HERE, '..', '..'), SKILLS_DIR];
  for (const base of containers) {
    if (!base || !fs.existsSync(base)) continue;
    let ents = [];
    try { ents = fs.readdirSync(base, { withFileTypes: true }); } catch { continue }
    for (const e of ents) {
      if (!e.isDirectory() || e.name.startsWith('.')) continue;
      const abs = path.join(base, e.name);
      if (fs.existsSync(path.join(abs, 'stages'))) cands.push(abs);
    }
  }
  // 按技能名去重：技能自带那份优先（它在容器里有更近的语义），部署那份只作回退
  const byName = new Map();
  for (const c of cands) {
    const name = path.basename(c);
    if (byName.has(name)) continue;
    let real = c;
    try { real = fs.realpathSync(c) } catch { /* 保留原路径 */ }
    byName.set(name, real);
  }
  return [...byName.values()];
}

const SKILL_ROOTS = skillRoots();

/** 收集所有分册：{skill, key, file, abs, title, when, gates} */
function collect() {
  const seen = new Set();
  const out = [];
  for (const root of SKILL_ROOTS) {
    const dir = path.join(root, 'stages');
    if (!fs.existsSync(dir) || seen.has(dir)) continue;
    seen.add(dir);
    const skill = path.basename(root);
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.md')).sort()) {
      const abs = path.join(dir, f);
      const t = fs.readFileSync(abs, 'utf8');
      const when = (t.match(/什么时候\*\*必须\*\*读我：(.+)/) || [])[1] || '';
      const gates = (t.match(/本场景相关门禁：(.+)/) || [])[1] || '';
      const title = (t.match(/^# 分册 · (.+)$/m) || [])[1] || f;
      out.push({ skill, key: f.replace(/^\d+-/, '').replace(/\.md$/, ''), file: f, abs, title, when, gates });
    }
  }
  return out;
}

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const pos = args.filter((a) => !a.startsWith('--'));
const chapters = collect();

if (!chapters.length) {
  console.error('❌ 找不到任何 stages/ 分册（技能结构可能未初始化）');
  console.error(`   已试容器：${path.resolve(HERE, '..', '..')} 与 SKILLS_DIR=${SKILLS_DIR}`);
  console.error('   可设 N2V_SKILLS_DIR=<技能部署根> 覆盖。');
  process.exit(2);
}

const skillNames = [...new Set(chapters.map((c) => c.skill))];

if (flag('--list') || (!pos.length && !flag('--scan'))) {
  console.log('\n=== 技能分册总览（做什么 → 读哪一册）===');
  console.log(`技能根：${SKILL_ROOTS.join(' ｜ ')}`);
  let cur = '';
  for (const c of chapters) {
    if (c.skill !== cur) { cur = c.skill; console.log(`\n【${cur}】`); }
    console.log(`  ${c.key.padEnd(22)} ${c.title}`);
    console.log(`     何时读：${c.when || '（未写）'}`);
    if (c.gates && c.gates !== '（无）') console.log(`     门禁：${c.gates}`);
  }
  console.log(`\n共 ${chapters.length} 册，分属 ${skillNames.length} 个技能（${skillNames.join(' / ')}）。`);
  console.log('取用：node <技能>/tools/_skill-for.mjs <分册短名>   ｜  加 --gates 只打门禁 ｜ --full 打全文\n');
  process.exit(0);
}

if (flag('--scan')) {
  let bad = 0;
  console.log('\n=== 分册自检（头部四件）===');
  console.log(`技能根：${SKILL_ROOTS.join(' ｜ ')}`);
  for (const c of chapters) {
    const t = fs.readFileSync(c.abs, 'utf8');
    const ok = {
      标题: /^# 分册 · .+/.test(t),
      触发条件: t.includes('什么时候**必须**读我'),
      取用命令: t.includes('_skill-for.mjs'),
      门禁行: t.includes('本场景相关门禁'),
    };
    const allOk = Object.values(ok).every(Boolean);
    if (!allOk) bad++;
    console.log(`  ${allOk ? '✅' : '❌'} [${c.skill}] ${c.file.padEnd(28)}` + (allOk ? '' : '  缺：' + Object.entries(ok).filter(([, v]) => !v).map(([k]) => k).join('/')));
  }
  console.log(bad ? `\n❌ ${bad} 册头部不全` : `\n✅ ${chapters.length} 册头部四件齐（${skillNames.map((s) => s + ' ' + chapters.filter((c) => c.skill === s).length).join(' ｜ ')}）`);
  process.exit(bad ? 1 : 0);
}

const key = pos[0];
const hit = chapters.filter((c) => c.key === key || c.file === key);
if (!hit.length) {
  console.error(`❌ 没有叫「${key}」的分册。可用：` + chapters.map((c) => c.key).join(', '));
  process.exit(2);
}

for (const c of hit) {
  if (flag('--gates')) { console.log(c.gates || '（无）'); continue; }
  if (flag('--full')) { console.log(fs.readFileSync(c.abs, 'utf8')); continue; }
  console.log(`\n── 📘 技能分册（按动作取用）· ${c.title} ──`);
  console.log(`   ${c.skill} / stages/${c.file}`);
  if (hit.length > 1) console.log(`   ⚠️ 短名「${key}」在两个技能里都有（本块是 ${c.skill} 的）—— 认技能名，别只看短名`);
  console.log(`   本册管什么：${c.when}`);
  console.log(`   ✅ 本动作门禁：${c.gates}`);
  console.log(`   看全文：node <技能>/tools/_skill-for.mjs ${c.key} --full`);
  console.log(`   或直接 read：${c.abs}`);
  console.log('────────────────────────────────────────\n');
}

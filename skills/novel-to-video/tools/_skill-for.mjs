#!/usr/bin/env node
/**
 * _skill-for.mjs —— **按动作取技能手册**（2026-09-13 gen16 建；T49 那套"动作触发"的技能侧落地）
 *
 * ## 为什么要有它（用户点名的那句话）
 * 用户问过：「**不是必须读的经验怎么保证犯过的错不再踩呢？**」——技能分册同理：
 * 光把 `SKILL.md` 拆成 `stages/` 分册，等于**把内容藏起来**（没人记得有那一册）。
 * ⇒ 必须有"动作触发"：**做事之前跑一句**，它把该册的入口与**必须跑的门禁**一起怼到眼前。
 *
 * ## 用法（在任意项目目录下跑）
 *   node <技能>/tools/_skill-for.mjs --list              # 列出两个技能全部分册
 *   node <技能>/tools/_skill-for.mjs --scan              # 自检：每册头部四件是否齐全
 *   node <技能>/tools/_skill-for.mjs <分册短名>          # 打印该册怎么读 + 本动作门禁
 *   node <技能>/tools/_skill-for.mjs <分册短名> --gates  # 只打印门禁（供驱动预检调用）
 *   node <技能>/tools/_skill-for.mjs <分册短名> --full    # 直接打印该册全文
 *
 * 分册短名 = 去编号去扩展名，如 `assets` / `to-production` / `storyboard` / `handoff`。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOTS = [
  path.resolve(HERE, '..'),                                            // 本技能
  path.resolve(HERE, '..', '..', 'script-to-video'),                    // 姊妹技能（同目录层级）
  'C:/Users/Administrator/.agents/skills/novel-to-video',
  'C:/Users/Administrator/.agents/skills/script-to-video',
];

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

if (!chapters.length) { console.error('❌ 找不到任何 stages/ 分册（技能结构可能未初始化）'); process.exit(2); }

if (flag('--list') || (!pos.length && !flag('--scan'))) {
  console.log('\n=== 技能分册总览（做什么 → 读哪一册）===');
  let cur = '';
  for (const c of chapters) {
    if (c.skill !== cur) { cur = c.skill; console.log(`\n【${cur}】`); }
    console.log(`  ${c.key.padEnd(22)} ${c.title}`);
    console.log(`     何时读：${c.when || '（未写）'}`);
    if (c.gates && c.gates !== '（无）') console.log(`     门禁：${c.gates}`);
  }
  console.log('\n取用：node <技能>/tools/_skill-for.mjs <分册短名>   ｜  加 --gates 只打门禁 ｜ --full 打全文\n');
  process.exit(0);
}

if (flag('--scan')) {
  let bad = 0;
  console.log('\n=== 分册自检（头部四件）===');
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
  console.log(bad ? `\n❌ ${bad} 册头部不全` : `\n✅ ${chapters.length} 册头部四件齐`);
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
  console.log(`   本册管什么：${c.when}`);
  console.log(`   ✅ 本动作门禁：${c.gates}`);
  console.log(`   看全文：node <技能>/tools/_skill-for.mjs ${c.key} --full`);
  console.log(`   或直接 read：${c.abs}`);
  console.log('────────────────────────────────────────\n');
}

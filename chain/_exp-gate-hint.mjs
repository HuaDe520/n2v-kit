/**
 * _exp-gate-hint.mjs —— **动作触发的落地点**（2026-09-12 gen15 建，T43 的最后一公里）
 *
 * ## 为什么要有它（用户那句追问的最终落实）
 * 用户问：「**不是必须读的经验怎么保证犯过的错不再踩呢？**」
 * 分层的答案是三层：必读层（元规则）→ 按动作分册（`by-scene/`）→ **强制层**。
 * 本模块就是强制层的"焊点"：**驱动脚本一开工，就把"这件事的规则在哪、该跑哪些门禁"打出来**——
 * 规则不再靠"记得去读"，而是**跟着动作一起出现在你眼前**。
 *
 * ## 输出纪律（别把日志刷爆）
 * **不**打印全部规则正文（那是 `_exp-for.mjs <场景>` 的事），只打：
 *   ① 本动作有几条规则、在哪一册；② **必须跑的门禁**；③ 想细看的那一行命令。
 *
 * ## 用法（在驱动脚本里一行接入）
 *   import { hint } from './_exp-gate-hint.mjs';
 *   hint('h3-video');        // 或 'anima-image' / 'ffmpeg-assemble' / 'handwritten-data' / 'pipeline-accounts'
 * ⚠️ 找不到经验目录（换机器/换项目）时**静默返回**，绝不阻断生产。
 */
import fs from 'node:fs';
import path from 'node:path';

const EXP = process.env.N2V_EXPERIENCE_DIR || 'D:/dsh/output/experience';

export function hint(scene) {
  try {
    const p = path.join(EXP, 'by-scene', `${scene}.md`);
    if (!fs.existsSync(p)) return;
    const t = fs.readFileSync(p, 'utf8');
    const when = (t.match(/🚩 什么时候\*\*?必须\*\*?读我：(.+)/) || [])[1] || '';
    const gates = (t.match(/本场景相关门禁：(.+)/) || [])[1] || '';
    const n = (t.match(/^\d{1,3}\.\s/gm) || []).length;
    const title = (t.match(/^# 分册 · (.+)$/m) || [])[1] || scene;
    console.log(`\n── 🧠 经验（按动作触发）· ${title} ──`);
    console.log(`   本动作有 ${n} 条硬规则：${when}`);
    if (gates) console.log(`   ✅ 本场景门禁：${gates}`);
    console.log(`   看全文：node _exp-for.mjs ${scene}`);
    console.log('────────────────────────────────────────\n');
  } catch { /* 静默：提示不该阻断生产 */ }
}

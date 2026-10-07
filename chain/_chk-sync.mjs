#!/usr/bin/env node
/**
 * _chk-sync.mjs —— 门禁：**三对同源文件是否已漂移**（技能 / 机器 / 经验仓库）
 *
 * ## 它治的是什么（2026-10-07 gen30 实测）
 * 本机这套工具链有**三对同源文件**，而此前**没有任何机制或门禁**保证它们一致。实测抓到两处：
 *   ① **部署的技能过期 592 小时**：修了仓里的 `novel-to-video/SKILL.md`，
 *      而 agent 真正读的 `%USERPROFILE%\.agents\skills\` 那份还是 09-13 的旧文件
 *      ⇒ **改对了没人读到**（正是用户那句"这个技能有没有必要改一下"背后最难发现的一种坏）；
 *   ② **仓里的驱动落后 549 小时**：项目 `_vid-batch.mjs` 已含 gen29 的"帧数/字段契约预检"（治 ComfyUI 挂起），
 *      而 `chain/` 里那份还是旧的 ⇒ 一旦有人按"仓是真相"同步，会**把治挂起的修复覆盖掉**。
 * ⇒ 判据只有一条：**逐字节比（SHA256），并且说清哪边新**。修法在 `kit/sync.mjs`（方向感知，默认只报不改）。
 *
 * ⚠️ **本脚本只报不改**（门禁不该有副作用）。要修是人工跑：
 *      `node <kit>/sync.mjs --go --dir <kit2proj|proj2kit> --only <skills|chain|experience>`
 *    方向必须人工判 —— "哪边新"不等于"哪边对"（两个方向都可能是对的）。
 *
 * 退出码：0 = 三处一致；1 = 有漂移；2 = 找不到同步器（**取不到事实源就报错，不许静默跳过**）
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const KIT_CANDS = [
  process.env.N2V_KIT_DIR,
  'D:\\dsh\\n2v-kit',
  path.resolve(process.cwd(), '..', '..', 'n2v-kit'),
].filter(Boolean);

let kit = null, sync = null;
for (const c of KIT_CANDS) {
  const s = path.join(c, 'sync.mjs');
  if (fs.existsSync(s)) { kit = c; sync = s; break }
}
if (sync === null) {
  console.error('❌ 找不到同步器 sync.mjs —— 找过：' + KIT_CANDS.map((c) => path.join(c, 'sync.mjs')).join(' ｜ '));
  console.error('   元规则 5：判据取不到事实源时必须报错，不许静默跳过（否则这道门永远是绿的）');
  process.exit(2);
}

const r = spawnSync(process.execPath, [sync, '--check'], { encoding: 'utf8', cwd: kit });
const out = (r.stdout || '') + (r.stderr || '');
// 只回关键行，避免把整页 diff 灌进主会话（省 token 硬锚点 6）
const keep = out.split(/\r?\n/).filter((l) => /漂移|一致|较新|同步|❌|✅|===\s/.test(l));
console.log(`同步器：${sync}`);
console.log(keep.join('\n'));
process.exit(r.status === 0 ? 0 : 1);

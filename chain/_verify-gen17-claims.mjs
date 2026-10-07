// _t-verify-gen17-claims.mjs —— 核对上一代交接单的"已落仓"三件事是否真在磁盘上（用完即删）
// 依据：n2v 经验「看门狗强切后交接单陈旧 ⇒ 接手方永远保留核对权，以文件为准」
import fs from 'node:fs';
import path from 'node:path';

const R = process.cwd();
let bad = 0;
const chk = (label, p, extra = '') => {
  const full = path.join(R, p);
  const ok = fs.existsSync(full);
  if (!ok) bad++;
  const size = ok ? (fs.statSync(full).size / 1024).toFixed(0) + 'KB' : '-';
  console.log(`  ${ok ? '✅' : '❌'} ${label.padEnd(46)} ${p}  ${size} ${extra}`);
  return ok;
};

console.log('\n=== gen17 交接单声称的"已落仓"，逐条对磁盘核对 ===\n');
console.log('[① 天火夜 v2 已写回 + v1 已归档]');
chk('v2 主图（用户选 B/s5512）', 'assets/scenes/yunsen-camp/refs/empty-firestorm.png');
chk('v1 被否版归档', 'assets/scenes/yunsen-camp/refs/archive/empty-firestorm__v1-rejected-20260913.png');
chk('举证页', '_qa-clips/t51-firestorm-proof.png');

console.log('\n[② T45 三张侧脸：宋真华/张大妈已落账，许飞刻意跳过]');
chk('宋真华 left-full 候选', 'assets/characters/song-zhenhua/refs/_candidates/daily-left-full__c1.png');
chk('张大妈 left-full 候选', 'assets/characters/zhang-dama/refs/_candidates/daily-left-full__c1.png');
chk('并排举证页', '_qa-clips/anglefill-compare.png');

console.log('\n[③ 漂移 4 格重做 + 旧格已"移进"归档]');
const drift = [
  ['赵紫晴 front-half', 'assets/characters/zhao-ziqing/refs/_candidates/daily-front-half__c2.png',
    'assets/characters/zhao-ziqing/refs/_candidates/daily-front-half__c1.png'],
  ['赵紫晴 face-shock', 'assets/characters/zhao-ziqing/refs/_candidates/daily-front-face-shock__c2.png',
    'assets/characters/zhao-ziqing/refs/_candidates/daily-front-face-shock__c1.png'],
  ['黄平君 front-half', 'assets/characters/huang-pingjun/refs/_candidates/daily-front-half__c2.png',
    'assets/characters/huang-pingjun/refs/_candidates/daily-front-half__c1.png'],
  ['黄平君 face-calm', 'assets/characters/huang-pingjun/refs/_candidates/daily-front-face-calm__c2.png',
    'assets/characters/huang-pingjun/refs/_candidates/daily-front-face-calm__c1.png'],
];
for (const [name, newP, oldP] of drift) {
  const hasNew = fs.existsSync(path.join(R, newP));
  // 关键判据（经验 108）：旧候选必须被"移出" _candidates，否则两个都算当前 ⇒ 影分身
  const oldGone = !fs.existsSync(path.join(R, oldP));
  if (!hasNew || !oldGone) bad++;
  console.log(`  ${hasNew ? '✅' : '❌'} ${name.padEnd(20)} 新候选在位=${hasNew} ｜ 旧候选已移出=${oldGone}${oldGone ? ' ✅' : ' ❌ (会触发 R1 影分身)'}`);
}
chk('选定页', '_qa-clips/t55-pick.png');
chk('旧格归档目录', 'assets/characters/zhao-ziqing/refs/_archive/2026-09-13-drift-redo');

console.log('\n[④ T54 许飞：本代必须"一个字都没碰"——核对面板证据与新侧脸是否已移出 refs 树]');
chk('A/B 举证页', '_qa-clips/t54-xufei-proof.png');
chk('被否新侧脸留痕处', '_qa-clips/t54-xufei/_rejected-costume-mismatch');
const xuRefs = path.join(R, 'assets/characters/xu-fei/refs');
const leftFull = path.join(xuRefs, 'daily-left-full.png');
console.log(`  ${fs.existsSync(leftFull) ? '✅' : '⚠️ '} 许飞 daily-left-full.png 仍在 refs 根（应为"已定稿、未被本代改动"）: ${fs.existsSync(leftFull)}`);

console.log(`\n${bad ? `❌ ${bad} 项对不上` : '✅ gen17 声称的三件事在磁盘上全部成立，且漂移旧格确已"移出"而非仅复制（无影分身风险）'}\n`);
process.exit(bad ? 1 : 0);

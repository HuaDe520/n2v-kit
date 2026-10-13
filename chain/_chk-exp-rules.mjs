#!/usr/bin/env node
/**
 * _chk-exp-rules.mjs —— **经验仓库压缩完整性门禁**（2026-09-12 gen15 建）
 *
 * ## 为什么必须有它
 * 「压缩 stv-experience.md（706 行 → 硬规则版）」是**重写自己开工依据**的高风险动作：
 * 写坏了下一次接手的人就再也看不到那条规则了（本项目没有 git，改坏 = 永久丢）。
 * 光靠"我小心了"不算数 —— 按本项目一贯纪律（硬规则 83：**"以后不会再犯"只能靠门禁，不能靠承诺**），
 * 压缩必须配一道**机器门**：
 *
 *   R1 ❌ 规则号缺失：`1~92`（**57 有意空缺**）逐一检查正文里有没有 `N.` 这条规则
 *   R2 ❌ 关键参数数值丢失：一份**硬编码的"必须存活"清单**（帧数/秒数/dB/百分比/尺寸/正则/hex 亮度值…），
 *         逐个在正文里查找；少一个就报出来（这些是"下次要照着调的数"，丢了等于经验没了）
 *   R3 ⚠️ 行数超预算（自定 <220 行）
 *   R4 ❌ 存档快照缺失：`stv-experience-full-20260911.md` 里必须能找到压缩前的快照标题
 *
 * ⚠️ 本门禁只证明**"号还在、数还在"**；它**不能**证明语义没写歪 —— 所以压缩动作本身仍要求
 *    "先归档（`_exp-snapshot.mjs`）→ 再改写 → 再跑本门禁"。
 *
 * 用法：node _chk-exp-rules.mjs            # 校验（任一 ❌ 即非零退出）
 */
import fs from 'node:fs';

const EXP = 'D:/dsh/output/experience';
const MAIN = `${EXP}/stv-experience.md`;
const SCENE = `${EXP}/by-scene`;
const ARCHIVE = `${EXP}/stv-experience-full-20260911.md`;
const LINE_BUDGET = 60;                // 必读层预算（2026-09-12 分层后收紧：短到"读完不心疼"）
const GAP = [57];                      // 有意空缺的编号

/** ⚠️ 2026-09-12 gen15 分层后：规则正文搬到 `by-scene/*.md` ⇒ 本门禁**扫描整个经验目录**。
 *  只看 stv-experience.md 会误判"规则全丢了" —— 结构调整后，**门禁自身的口径也要跟着改**
 *  （硬规则 91 的现场应用：先确认它比的是不是同一个东西）。 */
const readAll = () => {
  const parts = [];
  if (fs.existsSync(MAIN)) parts.push(fs.readFileSync(MAIN, 'utf8').replace(/^\uFEFF/, ''));
  if (fs.existsSync(SCENE)) {
    for (const f of fs.readdirSync(SCENE).filter((x) => x.endsWith('.md'))) {
      parts.push(fs.readFileSync(`${SCENE}/${f}`, 'utf8').replace(/^\uFEFF/, ''));
    }
  }
  return parts.join('\n');
};
const mainTxt = fs.existsSync(MAIN) ? fs.readFileSync(MAIN, 'utf8').replace(/^\uFEFF/, '') : '';
const txt = readAll();
const lines = mainTxt.split('\n').length - (mainTxt.endsWith('\n') ? 1 : 0);
const FAIL = [], WARN = [];

console.log(`\n=== 经验仓库压缩完整性门禁 ===`);
console.log(`必读层：${MAIN}（${lines} 行 / ${(Buffer.byteLength(mainTxt) / 1024).toFixed(1)}KB）`);
if (fs.existsSync(SCENE)) {
  const sc = fs.readdirSync(SCENE).filter((x) => x.endsWith('.md'));
  console.log(`按需分册：by-scene/ 共 ${sc.length} 册（${sc.join(', ')}）`);
}

// ── R1 规则号 ──────────────────────────────────────────────
// 🔴 2026-09-13 gen22 修（**这道门自己差点变成假红制造机**，值得记）：
//   原来上界**写死 92** ⇒ 之后新增的规则（gen21 的 119~122、gen22 的 123~124）**从来没被覆盖过**。
//   我第一版改成"从磁盘推全局上界 1..max" ⇒ 立刻报 **23 条假红**（93~115 说缺失）。
//   **根因**：拆册后**每册有自己的编号区间**（实测 `_exp-for.mjs --scan`：anima-image **14~92**、
//   handwritten-data **36~65**、h3-video **1~123**、ffmpeg-assemble **26~124**、pipeline-accounts **68~122**）
//   —— 93~115 属于 anima-image 的区间，扫描器却拿"全局连续"去要求它。
//   **正解（也是本仓库一贯的判据纪律：先问它比的是不是同一个东西）**：
//     ① **必读层**（`stv-experience.md`，压缩自 706 行全文）只对 **1~92** 负责 —— 这是它当初的范围，照旧查；
//     ② 每册**内部自洽**（区间内不跳号），且**区间不与他人重叠** —— 这才是"新增规则有没有漏号/撞号"的正解；
//     ③ 撞号只在**区间真的重叠**时才算错（gen22 实测 `h3-video 121` 与 `ffmpeg-assemble 121` 正是此形态）。
const numbered = new Map();   // 规则号 → 出现在哪些册
{
  const files = [];
  if (fs.existsSync(SCENE)) {
    for (const f of fs.readdirSync(SCENE).filter((x) => x.endsWith('.md'))) {
      files.push([f, fs.readFileSync(`${SCENE}/${f}`, 'utf8')]);
    }
  }
  for (const [f, t] of files) {
    // ⚠️ 先剔除 ``` 围栏内的代码块：里面的 `1. ` / `2. ` 是**示例语法**，不是规则条目
    //   （gen22 实测：不剔就把 h3-video 与 handwritten-data 的示例序号当成撞号，报 4 条假红）。
    const body = t.replace(/```[\s\S]*?```/g, '\n');
    // 🔴 2026-10 统一（P0-1）：规则号**两种写法都要认** ——
    //   ① 列表式 `34. **…`   ② 标题式 `## 128. **…`（后期追加的规则多为这一种）。
    //   本行原来只有 ①（`(\d{1,4})\.\s`）⇒ 标题式条目对本门禁**完全不可见**，
    //   于是 5 处真撞号（128 / 134 / 135 / 136 / 137）全部漏报、退出码 0、无 WARN。
    //   实测：撞号 4 处里「A 处」全是标题式（h3-video 128、pipeline-accounts 134/135/136、
    //   ffmpeg-assemble 137），而「B 处」全是列表式 ⇒ 只认一种必然看不见撞。
    //   同族三处必须同时修：本文件 R1/R1b、`_exp-for.mjs` 的 RE_RULE、`MAINTENANCE.md` §3.5 的取号命令。
    //   ⚠️ 并且**不许允许行首缩进**：正文里的缩进编号子项（`   1. **…**`）形态与规则条首一模一样，
    //      实测会把 ffmpeg-assemble:237 / gpu-coordination:50 / handwritten-data:70 的子项当成
    //      "规则 1/2/3/4 的定义"，与 h3-video:14 的真规则 1 撞号 ⇒ **4 处假红**。
    //      真规则在实测 16 册里全部从**列 0**开始 ⇒ 判据取列 0。
    for (const m of body.matchAll(/(?:^|\n)(?:#{1,4} )?\*{0,2}(\d{1,4})\.\s/g)) {
      const n = Number(m[1]);
      if (n < 1 || n > 400) continue;
      if (!numbered.has(n)) numbered.set(n, []);
      if (!numbered.get(n).includes(f)) numbered.get(n).push(f);
    }
  }
}
const missing = [];
for (let i = 1; i <= 92; i++) {
  if (GAP.includes(i)) continue;
  // 允许 `1. **…` / `**12.` / `| 34 |` / 行内 `规则 34` 等写法：只要出现过 "i." 或 "i |" 或 "规则 i"
  // 🔴 2026-10：`## N.` 标题式也必须算（与上面 numbered 的正则同口径 —— 三处必须一起统一）。
  const re = new RegExp(`(^|\\n)(?:#{1,4} )?\\*{0,2}${i}[\\.\\|]`, 'm');
  const re2 = new RegExp(`规则\\s*${i}\\b`);
  if (!re.test(txt) && !re2.test(txt)) missing.push(i);
}
if (missing.length) FAIL.push(`R1 规则号缺失 ${missing.length} 个：${missing.join(', ')}（57 是唯一允许缺的）`);

// R1b：跨册撞号。**全号段查，不设 93 下限**，理由（2026-10 修订）：
//   旧版写成"只查 93 及以上"，当时的判断是 1~92 属压缩前全文的编号空间、各册天然继承共号。
//   实测：全库最大号已是 **168**；5 处真撞号里 4 处 ≥93、1 处是 128 —— 旧下限本来能抓到那些，
//   **真正漏报的原因是上面那条正则看不见 `## N.` 标题式**（4 处撞号的「A 处」全是标题式）。
//   ⇒ 去掉下限以消除第二处盲区：1~92 若真出现跨册共号，同样是"按号取规则取到别人"，没有豁免理由。
//   判据与 `_exp-for.mjs --scan` 的撞号检测**刻意保持同一口径**（同一号在两个不同册里被定义即算错）。
const dupNums = [...numbered.entries()].filter(([n, who]) => who.length > 1);
if (dupNums.length) {
  FAIL.push(`R1b 规则号跨册撞车 ${dupNums.length} 处（同一号在多册被定义 ⇒ 引用"规则 N"时指哪条不确定）：\n      `
    + dupNums.map(([n, f]) => `${n} → ${f.join(' + ')}`).join('\n      ')
    + `\n      ⇒ 按 MAINTENANCE.md §3.5「谁后写谁让号」，把后写的那条让号并全库同步引用。`
    + `\n      （根因备忘：取号前必须认**列表式 \`N.\` 与标题式 \`## N.\` 两种写法**；只认一种会少报最大号，`
    + `按少报的号 +1 取号必然撞号 —— 2026-09-13 与 2026-10-13 两次撞号都是这条。）`);
}

// ── R2 必须存活的关键参数数值 ──────────────────────────────
const MUST = [
  // H3 基础
  '0.035', '0.345', '20260910', '0.32 + 1.5', '2.5~20s', '32kHz',
  // 工程
  '120~180s', '4 小时', '1216×672', 'VID_FORCE=1',
  // Anima / 遮罩
  '1 − alpha', 'er_sde', '30~50 步', 'cfg 4~5', '6s/张', '≤8', '≥25',
  'feather+10px', '<1%', '15.9%', '3.1%', '26→16', '0.1%', '0.03', '0.95',
  // 落盘 / 时长
  '48 字节', '10KB', '3 秒', '37W', '480 帧', '96 帧', '236 帧', '266 帧', '≤12s',
  '2771s', '46 分钟', '159W/180W', '37W/180W',
  // 脚本坑
  '4294967295', '%E9%AB%98', 'utf-8-sig', '4 个反斜杠',
  // 队列 / POV
  '808~1018s', '39~40s', '0.82', '18%', '1.45 倍', '62×70', '92×104', '50%→75%',
  // 量化修
  '23.6%→19%', '28%→41%', '13.3%→19.4%', '2.6 倍',
  // 守夜人 / 批次
  '20:30:35', '≥10KB', '0.6s',
  // H3 出帧偏差
  '124 帧 / 5.17s', '175 帧 / 7.29s', '209 帧 / 8.71s', '0.2~0.5s',
  // 超时两侧
  '300000', '14400000', '800~2000+',
  // 音频
  '−30dB', '−91dB', '−32~−38dB', '0.5s',
  // PiP
  '116', '154.5', '141.1', '116.2', '200×150', '0.26~0.66',
  // ffmpeg 表达式
  // ⚠️ 口径提示（硬规则 91 的现场实例）：这里**不要**写 '165.28→153.25s' 这种"带连接符的整串" ——
  //    正文里同一事实可以写成"从 165.28s 掉到 153.25s"，整串比对会产出**假红**（门禁第一次跑就报了这条）。
  //    要查的是"这两个数值还在不在"，不是"排版是否和我预期一致"。
  'if(gte(t,a),if(lte(t,b),1,0),0)', '165.28', '153.25s',
  // 字幕轴
  '0.25s', '[0.24-2.24]', '[2.24-4.24]',
  // 配乐检测
  '3.6s', '6.0~7.3s', '0.43', '88%', '≥0.4s', '0.3~1.5s',
  // 专名
  '8 次', '0 次',
  // 工作台同步
  '1694 行', '214KB', '110 行',
  // 模型布局
  '4.3G', '285s', '23.36', '56 GB', '39.5', '20.96G', '15.69G', '42G',
  // 定妆锁脸
  '0.45 / 0.60 / 0.75', '0.85', '0.92', '0.97', '~36s', '36~39s',
  // 台词归属
  '0.69-1.97', '1.97-3.13', '3.13-4.45', '8 分钟 GPU',
  // POV 三要素
  'first person view, pov',
];
const lost = MUST.filter((k) => !txt.includes(k));
if (lost.length) FAIL.push(`R2 关键参数数值丢失 ${lost.length} 项：\n      - ` + lost.join('\n      - '));

// ── R3 行数预算 ────────────────────────────────────────────
if (lines > LINE_BUDGET) WARN.push(`R3 行数 ${lines} > 预算 ${LINE_BUDGET}（压缩目标没达成，但不是硬失败）`);

// ── R4 存档快照 ────────────────────────────────────────────
if (!fs.existsSync(ARCHIVE)) FAIL.push(`R4 存档不存在：${ARCHIVE}（压缩前必须先跑 _exp-snapshot.mjs）`);
else {
  const a = fs.readFileSync(ARCHIVE, 'utf8').replace(/^\uFEFF/, '');
  const snap = a.match(/## 【快照】\d{4}-\d{2}-\d{2} 压缩前的 stv-experience\.md 全文（\d+ 行）/);
  if (!snap) FAIL.push('R4 存档里找不到"压缩前全文"的快照标题 ⇒ 压缩前没归档（等于永久丢原文）');
  else console.log(`快照：${snap[0]}  ｜ 存档 ${(Buffer.byteLength(a) / 1024).toFixed(1)}KB`);
}

// ── 输出 ───────────────────────────────────────────────────
console.log(`规则号：1~92（57 有意空缺）`);
console.log(`必存参数清单：${MUST.length} 项，命中 ${MUST.length - lost.length} 项`);
if (WARN.length) { console.log(`\n🟠 提示 ${WARN.length} 条：`); WARN.forEach((m) => console.log('  ⚠️ ' + m)); }
if (FAIL.length) { console.log(`\n🔴 硬失败 ${FAIL.length} 条：`); FAIL.forEach((m) => console.log('  ❌ ' + m)); }
if (!FAIL.length) console.log('\n✅ 规则号齐全、关键参数数值无丢失、压缩前全文已归档。');
console.log(FAIL.length ? `\n结论：❌ 不通过（${FAIL.length} 条硬失败）` : `\n结论：✅ 通过${WARN.length ? `（${WARN.length} 条提示）` : ''}`);
process.exit(FAIL.length ? 1 : 0);

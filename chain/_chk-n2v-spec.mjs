#!/usr/bin/env node
/**
 * _chk-n2v-spec.mjs —— **n2v 规范产物门禁**（2026-09-12 gen13 新建）
 *
 * ## 为什么要有它
 * 用户 2026-09-12 连问两次：
 *   「为什么会有判断错误啊……没道理呀，这个这么多经验为什么还会犯这种问题」
 *   「**那以后还会发生这样的问题吗**？之前就有经验仓库不读完的情况，现在经验仓库好读了，
 *     **两个技能反而没读了**；而且上一代我发现这个工作台也滞后好多，应该也是 novel2video 没有读完的缘故」
 *
 * 结论：**"要读全"是承诺，"产物齐不齐"才是机器能判的**。两次翻车的共同形态都是
 *   「规范要求的产物从来没生成过 → 后面所有人都在下游裸奔 → 没人发现，因为没有东西可对账」：
 *     · 阶段 5.3 段落改编稿规格（`源:ch-XXXX§n` 出处行 + `【对白】` 字段）→ `01-draft.md` 一条都没有；
 *     · 阶段 7.1 输入包（含**对白原文表**）→ `03-input.md` 从来没生成 ⇒ 13 代无账可对 ⇒ 台词归属串了没人知道；
 *     · 阶段 6 工作台 → `project.json` 停在三代前 ⇒ 用户看到的就是"进度滞后"。
 *
 * **本脚本把 n2v 附录 A「每阶段完成＝哪些文件就位」逐项变成可机检**，缺项就报警。
 * 它不替代"读技能"，它是**读没读全的兜底**：即使某一代没读技能，这道门也会在下一次跑的时候喊出来。
 *
 * 用法：node _chk-n2v-spec.mjs [项目根目录]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.argv[2] ? path.resolve(process.argv[2]) : path.dirname(fileURLToPath(import.meta.url));
const R = (p) => path.join(ROOT, p);
const has = (p) => fs.existsSync(R(p));
const hasAny = (dir, re) => {
  if (!has(dir)) return [];
  return fs.readdirSync(R(dir)).filter((f) => re.test(f));
};
const read = (p) => { try { return fs.readFileSync(R(p), 'utf8'); } catch { return ''; } };

const FAIL = [], WARN = [], INFO = [];
const check = (ok, level, stage, what, hint) => {
  if (ok) return;
  ({ FAIL, WARN, INFO }[level] || INFO).push({ stage, what, hint });
};

// ── 项目基本盘 ─────────────────────────────────────────────────────────────
let pj = {};
try { pj = JSON.parse(read('project.json')); } catch { FAIL.push({ stage: '—', what: 'project.json 缺失或不是合法 JSON', hint: '这是所有状态的数据源，先修它' }); }
const epDir = (ep) => `episodes/${ep}`;
const EPISODES = (pj.episodes || []).map((e) => e.id.toLowerCase());
const EP = process.argv[3] || EPISODES[0] || 'ep01';

// ── 阶段 1 阅读建档 ────────────────────────────────────────────────────────
check(has('bookshelf/00-书目.md'), 'FAIL', '1', 'bookshelf/00-书目.md 缺失', '书目卡（含连载哨兵）');
check(hasAny('bookshelf",/ch-cards'.replace('",', ''), /^ch-.*\.md$/).length > 0 || has('bookshelf/ch-cards'), 'WARN', '1', 'bookshelf/ch-cards/ 速读卡缺失', '逐章速读卡');
check(has('bookshelf/reader-notes.md') || has('bookshelf/02-读者共识.md'), 'WARN', '1', '读者共识清单缺失（1.4）', 'reader-notes.md');
check(has('episodes/vault.md'), 'FAIL', '1', 'episodes/vault.md 伏笔登记表缺失', '保真红线 ②的账本');
check(has('episodes/pun-ledger.md'), 'FAIL', '1', 'episodes/pun-ledger.md 梗词典缺失', '保真红线 ③的账本');
{
  const led = read('episodes/pun-ledger.md');
  if (led && !/说话人/.test(led)) FAIL.push({ stage: '1', what: '梗词典缺「说话人」列', hint: 'gen13 教训：梗登记了字面与双关，却没记谁说的 ⇒ P-02 被误配给石尖' });
}

// ── 阶段 2 资产库 ──────────────────────────────────────────────────────────
check(has('assets/style-anchor.md'), 'FAIL', '2', 'assets/style-anchor.md 风格锚点卡缺失', '');
for (const k of ['characters', 'scenes', 'props']) {
  const n = hasAny(`assets/${k}`, /.*/).length;
  check(n > 0, 'WARN', '2', `assets/${k}/ 是空的`, '');
}
check((pj.assets?.characters || []).length > 0, 'FAIL', '2', 'project.json 的 assets 段没登记任何角色', '');

// ── 阶段 3 描述规范 ────────────────────────────────────────────────────────
check(has('assets/glossary.md'), 'FAIL', '3', 'assets/glossary.md 术语统一表缺失', '标注语法要写在它顶部');

// ── 阶段 5 分集改编（**本次事故的震中**）────────────────────────────────────
check(has('episodes/plan.md'), 'FAIL', '5', 'episodes/plan.md 分集规划缺失', '');
const draft = read(`${epDir(EP)}/01-draft.md`);
if (!draft) FAIL.push({ stage: '5', what: `${epDir(EP)}/01-draft.md 缺失`, hint: '' });
else {
  // 5.3 规格：每段首行 `> [P0xx] 源:ch-XXXX§n | 资产:<…>`，正文分 【正文】【动作】【对白】【镜头意向】
  const nSrc = (draft.match(/源:\s*ch-\d{4}/g) || []).length;
  const nDialog = (draft.match(/【对白】/g) || []).length;
  const nBody = (draft.match(/【正文】/g) || []).length;
  const nAsset = (draft.match(/<[a-z][a-z0-9-]*>/g) || []).length;
  if (nSrc === 0) FAIL.push({ stage: '5.3', what: `${EP} 改编稿**没有一条 ` + '`源:ch-XXXX§n`' + ` 出处行**`, hint: '没有出处 ⇒ 台词归属无从回原著核对（＝本次事故的起点）' });
  if (nDialog === 0) FAIL.push({ stage: '5.3', what: `${EP} 改编稿**没有 ` + '`【对白】`' + ` 字段**`, hint: '对白没被单列 ⇒ 说话人无处登记' });
  if (nBody === 0) WARN.push({ stage: '5.3', what: `${EP} 改编稿没有 ` + '`【正文】`' + ` 字段（现在是 bullet 大纲，不是 5.3 规格的段落稿）`, hint: '' });
  if (nAsset === 0) WARN.push({ stage: '5.3', what: `${EP} 改编稿没有任何 <角色id> 资产标注`, hint: '阶段 3.3 的引用完整性校验因此无法执行' });
  check(has(`${epDir(EP)}/00-集总览.md`), 'WARN', '5.3', `${EP} 缺 00-集总览.md（钩子/梗/伏笔/资产清单）`, '');
}

// ── 阶段 6 工作台 ──────────────────────────────────────────────────────────
check(has('workbench.html'), 'FAIL', '6', 'workbench.html 缺失', '');
{
  const wb = read('workbench.html'), mtimeWb = has('workbench.html') ? fs.statSync(R('workbench.html')).mtimeMs : 0;
  const mtimePj = has('project.json') ? fs.statSync(R('project.json')).mtimeMs : 0;
  if (wb && mtimeWb < mtimePj - 2000) FAIL.push({ stage: '6', what: 'workbench.html 比 project.json 旧 ⇒ 页面是过期快照', hint: '跑 `node _workbench/build-workbench.mjs .` 重建（硬规则 76）' });
  // 交付版本号是否已同步（硬规则 76 的判据）
  for (const e of (pj.episodes || [])) {
    const st = String(e.status || '');
    const del = pj.project?.delivered?.[e.id.toLowerCase()]?.version;
    if (del && st && !st.includes(del) && e.id === 'EP01') {
      WARN.push({ stage: '6', what: `${e.id} 卡片文字里没有出现已交付版本 ${del}（用户会看到旧进度）`, hint: `status 开头写的是：${st.slice(0, 48)}…` });
    }
  }
}

// ── 阶段 7 出片（**第二震中**）──────────────────────────────────────────────
check(has(`${epDir(EP)}/03-input.md`), 'FAIL', '7.1', `${EP} 缺输入包 03-input.md`, 'n2v 阶段 7.1 明文要求；其中必须含**对白原文表（供 H3/字幕，防转写漂移）**');
check(has(`${epDir(EP)}/02-assets-export`), 'WARN', '7.1', `${EP} 缺 02-assets-export/（资产展开清单）`, '');
{
  const sb = `${epDir(EP)}/02-storyboard.md`;
  check(has(sb), 'FAIL', '7.1', `${EP} 缺台词归属总账 02-storyboard.md`, 'n2v 5.3 的分镜/归属账；没有它 ⇒ 没有人能机检"这句该谁念"');
  if (has(sb)) {
    const t = read(sb);
    for (const col of ['说话人', '原文锚', '出处', '交付形式']) {
      check(t.includes(col), 'WARN', '7.1', `02-storyboard.md 缺「${col}」列`, '');
    }
  }
}
check(has('_chk-attribution.mjs'), 'FAIL', '7.1', '缺台词归属门禁 _chk-attribution.mjs', '台账 ↔ 成片字幕 ↔ 原著 ↔ 批次正向 四方互校');
check(has(`${epDir(EP)}/01-draft.md`), 'INFO', '7.1', `${EP} 无改编稿`, '');

// ── 阶段 8 发布反馈（未发布属正常，只报 INFO）──────────────────────────────
check(has('feedback/publish.md'), 'INFO', '8', 'feedback/publish.md 未登记（未发布时正常）', '');
check(has('feedback/ledger.md'), 'INFO', '8', 'feedback/ledger.md 无采样记录（未发布时正常）', '');

// ── 阶段 9 交接 ────────────────────────────────────────────────────────────
check(has('00-HANDOFF.md'), 'FAIL', '9', '00-HANDOFF.md 缺失', '');
{
  const h = read('00-HANDOFF.md');
  const lines = h ? h.split(/\r?\n/).length : 0;
  // 硬规则 76 之二：交接单只留当前代（旧代移到 archive），否则工作台嵌进去全是旧进度
  if (lines > 400) WARN.push({ stage: '9', what: `00-HANDOFF.md 已 ${lines} 行（>400）⇒ 大概率又把旧代堆回来了`, hint: '旧代整段移到 00-HANDOFF-archive.md（`_split-handoff.mjs`）' });
  const pjUpd = String(pj.project?.updated || '');
  if (pjUpd && !h.includes(pjUpd)) WARN.push({ stage: '9', what: `交接单里没有出现 project.json 的 updated（${pjUpd}）`, hint: '两份状态可能不同步' });
}

// ── 报告 ───────────────────────────────────────────────────────────────────
const line = (x) => `  [阶段 ${x.stage}] ${x.what}${x.hint ? `\n        ↳ ${x.hint}` : ''}`;
console.log(`\n=== n2v 规范产物门禁 · ${path.basename(ROOT)}（本集 ${EP}）===`);
if (FAIL.length) { console.log(`\n🔴 硬失败 ${FAIL.length} 条（规范要求的产物不存在 ⇒ 后续环节会"没有账可对"）：`); FAIL.forEach((x) => console.log(line(x))); }
if (WARN.length) { console.log(`\n🟠 提示 ${WARN.length} 条：`); WARN.forEach((x) => console.log(line(x))); }
if (INFO.length) { console.log(`\n🔵 未到阶段/正常 ${INFO.length} 条：`); INFO.forEach((x) => console.log(line(x))); }
if (!FAIL.length && !WARN.length) console.log('\n✅ n2v 附录 A 的产物清单全部就位。');
console.log(FAIL.length ? `\n结论：❌ 不通过（${FAIL.length} 条硬失败）` : `\n结论：✅ 通过${WARN.length ? `（${WARN.length} 条提示）` : ''}`);
process.exit(FAIL.length ? 1 : 0);

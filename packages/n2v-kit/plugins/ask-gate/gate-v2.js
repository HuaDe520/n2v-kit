// @dsh-local/ask-gate/gate-v1.js —— 「别拿我定过的事再问我」静态门控（2026-09-14 gen27 建）
//
// ── 为什么需要它（用户原话，逐字）────────────────────────────────────────────
// 「**有什么问题攒着不要一有问题就来问我**，而且我记得**技能里是有条有问题先上网搜现成方案的**，
//   有很多问题**网上是有两全现成方案的还丢给我让我拍板让我两害相权取其轻**，还有很多是**项目规范，
//   技能规范，原文，用户画像中都有的让我拍板**，感觉我身为人类反而在做重复的事」
// 且项目自己的规矩是：**「以后不会再犯」只能靠门禁，不能靠承诺**（经验 83）——
// 所以这里不写"我会注意"，而是把规矩焊到**动作发生的那一刻**。
//
// ── 它拦什么、不拦什么 ──────────────────────────────────────────────────────
// 只拦一个工具：`ask_user_question`（向用户提问的那个动作）。**不拦 `confirm_submit`** ——
// 确认面板是"成批提交待复核产物"的正常渠道，用户明确要它存在。
//
// ── 三道判据（任一命中就拦一次）──────────────────────────────────────────────
//   ① **黑名单式**：问题文本命中规则数据里的 `forbidden` 模式
//      （「你上网查」「这个问题还没解决」「两害相权」「原文里怎么写的」…）⇒ 那是 agent 自己的活；
//   ② **重问式**：问题内容与本项目 `00-DECISIONS.md` 第二节「已决事项」里的条目高度重合
//      ⇒ 用户已经定过，答案就在账本里；
//   ③ **兜底式**：本会话**第一次**提问时，无论内容如何都拦一次并怼出「逐级穷尽四步 + 只能问的四种情形」。
//      为什么要有兜底：①② 是模式匹配，模式一定会有漏网（经验 133：**判据别只长在名单上**）；
//      兜底那道门保证"每次会话的第一问都会被要求自证穷尽过"。
//
// ── 设计三准则（与 @dsh-local/cost-gate 同源，缺一不可）──────────────────────
//   · **只拦一次**：同一会话只拦一次 ⇒ 原样重发即通过（不死循环、不需用户点任何东西）；
//   · **下游优先**：先 `await next()`，别人已经拒了就不重复消费自己的窗口；
//   · **fail-open**：规则读不到、账本不存在、任何异常 ⇒ **放行**。
//     门控绝不能因为自己的故障卡住生产（宁可漏问一次，也不能让 agent 连话都问不出来）。
//
// ── 规则数据在哪 ────────────────────────────────────────────────────────────
// 项目根的 `00-DECISIONS.md` 里 `<!-- ASK-GATE-BEGIN -->` 与 `<!-- ASK-GATE-END -->` 之间的 JSON 块。
// 按 **TTL 重读**（默认 15s）⇒ **改规则不必重启 DSH**；但**改本文件代码必须重启**。

/* --- 可移植根（2026-11-30）：本机绝对路径一律可被环境变量覆盖 ---
 * N2V_KIT / N2V_PROJECTS / N2V_OUTPUT / N2V_UI；未设置时回退本机默认（行为与旧版一致）。
 * install.ps1 写这四个用户级变量 ⇒ clone 到任意路径都能跑。 */
function n2vRoot(kind) {
  const d = { kit: 'D:/dsh/n2v-kit', projects: 'D:/dsh/n2v-projects', output: 'D:/dsh/output', ui: 'D:/dsh/script-to-video-ui' }
  const v = process.env['N2V_' + String(kind).toUpperCase()]
  return (v && String(v).trim()) || d[kind]
}
function n2vUrl(kind, rest) { return 'file://' + (n2vRoot(kind) + rest).replace(/\\/g, '/') }

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';   // ⚠️ 规则 40：绝不用 new URL(...).pathname（中文路径会被百分号编码）
const { featureEnabled } = await import(n2vUrl('kit', '/shared/features.mjs'));

const VERSION = 'ask-gate-v1';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const RULES_TTL_MS = Number(process.env.ASK_GATE_TTL_MS || 15000);
const MODE = String(process.env.ASK_GATE_MODE || 'deny');        // deny | warn
const DISABLED = process.env.ASK_GATE_DISABLE === '1';
const QUIET_MS = Number(process.env.ASK_GATE_QUIET_MS || 600000); // 同会话 10 分钟内不重复拦
const MAX_DENIES = Number(process.env.ASK_GATE_MAX_DENIES || 1);  // 每会话最多拦几次

// 账本候选位置：环境变量 > 当前工作目录 > 已知项目根
function ledgerCandidates() {
  const out = [];
  if (process.env.ASK_GATE_LEDGER) out.push(process.env.ASK_GATE_LEDGER);
  try { out.push(path.join(process.cwd(), '00-DECISIONS.md')); } catch { /* ignore */ }
  out.push(path.join('D:', 'dsh', 'n2v-projects', '高武万族我在模拟中飞升未来', '00-DECISIONS.md'));
  return out;
}

function findLedger() {
  for (const p of ledgerCandidates()) {
    try { if (fs.existsSync(p)) return p; } catch { /* ignore */ }
  }
  return null;
}

function parseRules(md) {
  const b = md.indexOf('<!-- ASK-GATE-BEGIN -->');
  const e = md.indexOf('<!-- ASK-GATE-END -->');
  if (b < 0 || e < 0 || e <= b) return null;
  const seg = md.slice(b, e);
  const m = seg.match(/```json\s*([\s\S]*?)```/);
  if (!m) return null;
  return JSON.parse(m[1]);
}

// 「已决事项」正文（第二节）——用于"重问式"判据：拿问题里的实词去比对
function decidedSection(md) {
  const s = md.indexOf('## 二、已决事项');
  if (s < 0) return '';
  const nxt = md.indexOf('\n## ', s + 5);
  return md.slice(s, nxt < 0 ? md.length : nxt);
}

/** 中文/英文实词切分（不依赖分词库）：连续汉字取 2-gram + 连续 ASCII 词。 */
function terms(s) {
  const out = new Set();
  const text = String(s || '');
  for (const run of text.match(/[\u4e00-\u9fa5]+/g) || []) {
    for (let i = 0; i + 2 <= run.length; i++) out.add(run.slice(i, i + 2));
  }
  for (const w of text.match(/[A-Za-z]{3,}/g) || []) out.add(w.toLowerCase());
  return out;
}

export default {
  name: VERSION,
  apply(ctx) {
    let cache = { at: 0, rules: null, decided: '', ledger: null };
    const denied = new Map();
    const lastAt = new Map();

    function load() {
      const now = Date.now();
      if (cache.rules !== null && now - cache.at < RULES_TTL_MS) return cache;
      try {
        const p = findLedger();
        if (!p) { cache = { at: now, rules: null, decided: '', ledger: null }; return cache; }
        const md = fs.readFileSync(p, 'utf8');
        cache = { at: now, rules: parseRules(md), decided: decidedSection(md), ledger: p };
      } catch {
        cache = { at: now, rules: null, decided: '', ledger: null };
      }
      return cache;
    }

    function selfReport(extra) {
      try {
        const c = load();
        fs.writeFileSync(path.join(HERE, 'last-mount.json'), JSON.stringify({
          version: VERSION, pid: process.pid, at: new Date().toISOString(),
          mode: MODE, disabled: DISABLED, ttlMs: RULES_TTL_MS, maxDenies: MAX_DENIES,
          ledger: c.ledger, rulesOk: !!c.rules,
          note: '由 @dsh-local/ask-gate 在 apply() 写入：证明本进程里这一版真的挂上了。'
              + 'version 不是期望值 ⇒ DSH 还没重启（改代码必须重启；改规则不必）。',
          ...extra,
        }, null, 2), 'utf8');
      } catch { /* fail-open：自报写不出不影响门控 */ }
    }

    selfReport();

    ctx.on('tools/pre-execute', async (exec, next) => {
      if (DISABLED || !featureEnabled('askGate')) return next();
      if (exec === null || typeof exec !== 'object') return next();
      if (String(exec.name) !== 'ask_user_question') return next();

      // 下游优先：别人已经拒了就不重复消费我的窗口
      const downstream = await next();
      if (downstream === null || typeof downstream !== 'object' || downstream.kind !== 'allow') return downstream;

      const session = exec.agent !== undefined && exec.agent.id !== undefined ? String(exec.agent.id) : '__global__';
      const last = lastAt.get(session);
      if (last !== undefined && Date.now() - last < QUIET_MS) return downstream;
      if ((denied.get(session) ?? 0) >= MAX_DENIES) return downstream;

      const args = exec.arguments !== null && typeof exec.arguments === 'object' ? exec.arguments : {};
      const qs = Array.isArray(args.questions) ? args.questions : [];
      if (!qs.length) return downstream;                            // 形状不对，交给工具自己报错

      const text = qs.map((q) => `${q && q.header ? q.header : ''} ${q && q.question ? q.question : ''}`).join('\n');

      const hits = [];
      const c = load();
      if (c.rules && Array.isArray(c.rules.forbidden)) {
        for (const f of c.rules.forbidden) {
          try {
            if (new RegExp(f.pattern, 'i').test(text)) hits.push(`「${f.pattern}」—— ${f.why}`);
          } catch { /* 规则写坏了就跳过这一条（fail-open） */ }
        }
      }
      if (c.decided) {
        const dt = terms(c.decided);
        const overlap = [...terms(text)].filter((t) => dt.has(t));
        // 阈值保守（≥6 个 2-gram 命中才算"像在重问已决事项"）⇒ 宁可漏判，不误拦
        if (overlap.length >= 6) {
          hits.push(`问题内容与「已决事项」条目重合较多（命中 ${overlap.length} 个词，如：${overlap.slice(0, 8).join('、')}）`);
        }
      }

      lastAt.set(session, Date.now());
      denied.set(session, (denied.get(session) ?? 0) + 1);

      const title = (c.rules && c.rules.onDenyTitle)
        || '⛔ 问询门控（ask-gate · 静态插件）—— 本次提问被拦下 1 次，读完原样重发即通过';
      const ladder = (c.rules && c.rules.ladder) || [
        '1 查原文', '2 查规范/经验仓库', '3 上网搜现成方案', '4 都没有且必须人定 ⇒ 攒着成批进确认面板',
      ];
      const allowed = (c.rules && c.rules.allowed) || ['不可逆', '花钱或对外发布', '纯个人审美', '用户点名'];

      const reason = [
        title,
        '',
        '【这是门控，不是错误，也不是工具被禁用】',
        '· 读完下面这段，把**同一次调用原样重发**即通过（同一会话只拦一次）。',
        '· 若判据确实不适用 —— 按下面的"该先做什么"改写，而不是重发。',
        '',
        '【为什么拦】用户 2026-09-14 原话：「**有什么问题攒着不要一有问题就来问我**……有很多问题**网上是有两全',
        '现成方案的还丢给我让我拍板让我两害相权取其轻**，还有很多是**项目规范，技能规范，原文，用户画像中都有的**',
        '让我拍板，感觉我身为人类反而在做重复的事」。本项目规矩：**「以后不会再犯」只能靠门禁，不能靠承诺**（经验 83）。',
        '',
        '【提问前必须逐级穷尽，走到第 4 级才允许问】',
        ...ladder.map((x) => '  ' + x),
        '',
        '【只能问的四种情形（其余一律自己定 + 记进账本）】',
        ...allowed.map((x) => '  · ' + x),
        '',
        '【先做这三件事，再决定要不要问】',
        '  · 读账本已决事项：`read 00-DECISIONS.md`（本项目根的决策账本，只增不删）',
        '  · 搜一遍关键词：同一组关键词同时打在 `00-DECISIONS.md` 与 `output/experience/**` 上',
        '  · 判据是「原文里怎么写的」⇒ 回 `bookshelf/raw/` 逐字核；判据是「有没有现成方案」⇒ `web_search`',
        '',
        '【问题该放哪里】**不要**塞在交接单末尾（用户不知道在旧会话还是新会话回）。',
        '  · 成批待复核的产物 ⇒ `confirm_submit`（面板，用户打开就看到）',
        '  · 用户已给的裁决 ⇒ **逐字**记进 `00-DECISIONS.md`，别只写在会被下一代重写的交接单里',
        '',
        hits.length ? '【本次命中的判据】\n' + hits.map((h) => '  · ' + h).join('\n')
                    : '【本次命中的判据】兜底门（本会话第一次提问 ⇒ 要求自证穷尽）',
        '',
        '判据：**动手提问前先写下"我查了哪三处、各自的结论是什么"** —— 写不出来就是没穷尽。',
        c.ledger ? `（规则数据来源：${c.ledger}）` : '（⚠️ 没找到 00-DECISIONS.md，本次按兜底门处理）',
      ].join('\n');

      const line = `[ask-gate] GATE ask tool=${exec.name} mode=${MODE} session=${session} hits=${hits.length}`;
      if (MODE === 'warn') { console.log(line + ' (warn: 只记录，不拦)'); return downstream; }
      console.log(line);
      return { kind: 'deny', reason };
    });
  },
};

// ── 复用点：任何"别拿我定过的事再问我"的需求。判据三条 ──────────────────────────
//   ① 拦在**动作发生的那一刻**（不是写在文档里等人记得）；
//   ② **只拦一次、能自己解除**（reason 里明说原样重发即通过）；
//   ③ 规则数据与代码分离 + **自报安装**（last-mount.json），改规则不必重启、改代码必须重启。
// ⚠️ **它的边界（如实记）**：它只盖得住 `ask_user_question` 这个工具。
//    agent 若把问题**写在正文里**，门控看不见 —— 那条只能靠账本 + 交接纪律，
//    别把这个门控当成"以后不会再犯"的完整保证（经验 133：判据不能只长在名单上）。

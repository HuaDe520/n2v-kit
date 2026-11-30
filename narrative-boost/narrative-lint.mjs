// 零 token 叙事检查器：只判定「能用规则判定」的项，语义维度留给 judge 或人。
// 用法：
//   node narrative-lint.mjs <file.md|file.txt>          → 人类可读报告
//   node narrative-lint.mjs <file> --json               → JSON（可接 CI / 门禁）
//   node narrative-lint.mjs <file> --strict             → 有 veto 项即以 exit 1 退出
// 退出码：0 = 通过（含 warn），1 = 命中 veto（仅 --strict），2 = 用法错误

import { readFileSync } from 'node:fs';

// ---------------------------------------------------------------- 词典
const RULES = {
  enumMarker:
    /(首先|其次|再次|另外|此外|值得注意的是|综上所述|总的来说|接下来|于是我们看到|第一[，,、]|第二[，,、]|最后[，,])/g,
  moralEnding:
    /(这就是[^。！？]{0,12}[。！]|有些[^。！？]{0,10}(只能|终究|总是)|他终于明白|她终于明白|她忽然明白|我们都[^。！？]{0,10}(学会|懂得)|这大概就是)/g,
  emotionWord:
    /(愤怒|悲伤|害怕|恐惧|难过|紧张|焦虑|痛苦|欣喜|激动|绝望|委屈|愧疚|羞愧|感到|觉得|意识到|明白了)/g,
  physiologyKit: /(心跳加速|心跳漏了[一]?拍|呼吸一滞|呼吸一窒|攥紧拳头|喉咙发紧|喉头一紧|眼眶发热|眼眶一热)/g,
  dialogueAdverb: /(愤怒地说|冷冷地说|淡淡地说|轻轻地说|痛苦地说|激动地说|苦笑着说|低声地说)/g,
  fillerWord: /(不禁|顿时|瞬间|缓缓|微微|深深|默默地|一丝|一抹|几分|不由得)/g,
  abstractTrailing:
    /(代价|宿命|距离|选择|意义|答案|真相|孤独|自由|一切|过往|沉默|时间|命运)[。！？…]?\s*$/,
};

// 段落末句 = 该段最后一句；抽象名词收尾与格言收尾都在这里判。
const SENTENCE_SPLIT = /(?<=[。！？…!?])|\n+/;

function countAll(re, text) {
  const hits = [];
  re.lastIndex = 0;
  for (const m of text.matchAll(re)) {
    hits.push({ text: m[0], index: m.index ?? 0 });
  }
  return hits;
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

function snippet(text, index, len = 18) {
  return text.slice(Math.max(0, index - 4), index + len).replace(/\s+/g, ' ').trim();
}

function splitSentences(text) {
  return text
    .split(SENTENCE_SPLIT)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

// 汉字计数：剔除空白、标点、Markdown 标记
function cjkLen(text) {
  const body = text
    .replace(/```[\s\S]*?```/g, '')
    .replace(/[#>*_\-`|[\]()]/g, '')
    .replace(/\s+/g, '');
  return Math.max(1, body.length);
}

// ---------------------------------------------------------------- 检查项
// sev: 'veto' = 命中即打回；'warn' = 扣分但放行
const CHECKS = [
  {
    id: 'enum_marker',
    name: '反清单腔：枚举标记',
    weight: 1.4,
    sev: 'veto',
    limit: 0,
    hint: '删掉枚举词，用时间/空间/动作承接',
    run: (text) => countAll(RULES.enumMarker, text).map((h) => ({ ...h, at: lineOf(text, h.index), q: snippet(text, h.index) })),
  },
  {
    id: 'moral_ending',
    name: '反清单腔：段末格言/总结句',
    weight: 1.4,
    sev: 'veto',
    limit: 0,
    hint: '段末落在具体动作或物件上，删掉升华句',
    run: (text) => {
      const out = [];
      for (const para of text.split(/\n{2,}|\n/)) {
        const p = para.trim();
        if (!p || p.startsWith('#') || p.startsWith('|')) continue;
        const tail = p.split(/(?<=[。！？…])/).filter(Boolean).slice(-1)[0] ?? p;
        RULES.moralEnding.lastIndex = 0;
        if (RULES.moralEnding.test(tail)) {
          out.push({ text: tail.slice(0, 24), at: 0, q: tail.slice(0, 24) });
        }
      }
      return out;
    },
  },
  {
    id: 'emotion_density',
    name: '情绪直写：情绪词密度',
    weight: 1.2,
    sev: 'warn',
    limit: 2, // 每千字
    perThousand: true,
    hint: '改成具体动作/物件操作/空间距离',
    run: (text) => countAll(RULES.emotionWord, text).map((h) => ({ ...h, at: lineOf(text, h.index), q: snippet(text, h.index) })),
  },
  {
    id: 'physiology_kit',
    name: '情绪直写：生理四件套',
    weight: 1.2,
    sev: 'warn',
    limit: 0,
    hint: '换成不准确的、可见的小动作',
    run: (text) => countAll(RULES.physiologyKit, text).map((h) => ({ ...h, at: lineOf(text, h.index), q: snippet(text, h.index) })),
  },
  {
    id: 'dialogue_adverb',
    name: '千人一腔：对话状语区分',
    weight: 1.0,
    sev: 'warn',
    limit: 0,
    hint: '用句式与用词区分角色，不用"冷冷地说"',
    run: (text) => countAll(RULES.dialogueAdverb, text).map((h) => ({ ...h, at: lineOf(text, h.index), q: snippet(text, h.index) })),
  },
  {
    id: 'parallel_run',
    name: '语体节律：连续同构句',
    weight: 1.0,
    sev: 'warn',
    limit: 0, // 出现一次「连续 3 句同构」即违规
    hint: '打断同构：改句长、换主语、加一次抢话',
    run: (text) => {
      const sents = splitSentences(text).filter((s) => /[\u4e00-\u9fa5]/.test(s));
      const out = [];
      for (let i = 0; i + 2 < sents.length; i += 1) {
        const trio = [sents[i], sents[i + 1], sents[i + 2]];
        const head = trio.map((s) => s.replace(/^[\s“"'‘]/, '').slice(0, 2));
        const lenBucket = trio.map((s) => Math.min(9, Math.floor(s.length / 6)));
        const sameHead = head[0] === head[1] && head[1] === head[2];
        const sameLen = lenBucket[0] === lenBucket[1] && lenBucket[1] === lenBucket[2];
        if (sameHead || sameLen) out.push({ text: trio.join(' / ').slice(0, 40), at: 0, q: trio[0].slice(0, 20) });
      }
      return out;
    },
  },
  {
    id: 'length_flat',
    name: '语体节律：句长过渡均匀',
    weight: 0.8,
    sev: 'warn',
    limit: 0,
    hint: '每 5 句内至少一次 ≤6 字短句、一次 ≥30 字长句',
    // 用全篇分布判，而不是「每个 5 句窗口都必须同时有长短句」——后者对正常文笔过严。
    run: (text) => {
      const body = text.replace(/^#{1,6} .*$/gm, ''); // 标题行不参与句长统计
      const sents = splitSentences(body).filter((s) => s.length > 1 && /[\u4e00-\u9fa5]/.test(s));
      if (sents.length < 12) return [];
      const lens = sents.map((s) => s.length);
      const shortRatio = lens.filter((l) => l <= 6).length / lens.length;
      const longRatio = lens.filter((l) => l >= 30).length / lens.length;
      const mean = lens.reduce((a, b) => a + b, 0) / lens.length;
      const sd = Math.sqrt(lens.reduce((a, b) => a + (b - mean) ** 2, 0) / lens.length);
      const out = [];
      if (shortRatio < 0.08) out.push({ text: `短句（≤6 字）占比 ${(shortRatio * 100).toFixed(0)}% < 8%`, at: 0, q: '全篇缺少短句' });
      if (longRatio < 0.08) out.push({ text: `长句（≥30 字）占比 ${(longRatio * 100).toFixed(0)}% < 8%`, at: 0, q: '全篇缺少长句' });
      if (sd < 6) out.push({ text: `句长标准差 ${sd.toFixed(1)} < 6（匀速）`, at: 0, q: `均长 ${mean.toFixed(1)} 字` });
      return out;
    },
  },
  {
    id: 'filler',
    name: '库存词：水词密度',
    weight: 0.8,
    sev: 'warn',
    limit: 3,
    perThousand: true,
    hint: '删掉不禁/顿时/微微/一丝一抹',
    run: (text) => countAll(RULES.fillerWord, text).map((h) => ({ ...h, at: lineOf(text, h.index), q: snippet(text, h.index) })),
  },
  {
    id: 'abstract_tail',
    name: '落点：抽象名词收尾',
    weight: 1.0,
    sev: 'warn',
    limit: 0,
    hint: '最后一句换成具体动作或物件状态',
    run: (text) => {
      const out = [];
      for (const para of text.split(/\n{2,}|\n/)) {
        const p = para.trim();
        if (!p || p.startsWith('#') || p.startsWith('|')) continue;
        if (RULES.abstractTrailing.test(p)) out.push({ text: p.slice(-20), at: 0, q: p.slice(-20) });
      }
      return out;
    },
  },
];

// ---------------------------------------------------------------- 打分
export function lint(text) {
  const chars = cjkLen(text);
  const per1000 = (n) => (n / chars) * 1000;
  const results = [];
  let weighted = 0;
  let weightSum = 0;

  for (const c of CHECKS) {
    const hits = c.run(text);
    const n = hits.length;
    const measured = c.perThousand ? per1000(n) : n;
    const over = measured > c.limit;

    let score = 3;
    if (over) {
      if (c.limit === 0) score = n <= 1 ? 2 : n <= 3 ? 1 : 0;
      else score = measured <= c.limit * 1.5 ? 2 : measured <= c.limit * 3 ? 1 : 0;
    }
    weighted += score * c.weight;
    weightSum += 3 * c.weight;

    results.push({
      id: c.id,
      name: c.name,
      severity: c.sev,
      score,
      count: n,
      measured: Number(measured.toFixed(2)),
      limit: c.limit,
      unit: c.perThousand ? '次/千字' : '次',
      hint: c.hint,
      samples: hits.slice(0, 5),
    });
  }

  const vetoes = results.filter((r) => r.severity === 'veto' && r.score < 3);
  const total = Math.round((weighted / weightSum) * 100);

  return {
    chars,
    total,
    veto: vetoes.length > 0,
    veto_ids: vetoes.map((r) => r.id),
    items: results,
    // 这三项规则判不了，必须 judge 或人工：
    needsJudge: ['视点纪律（4）', '潜文本承载（2）', '场景价值翻转（6）', '话语辨识度（1）'],
  };
}

// ---------------------------------------------------------------- CLI
function fmt(report, file) {
  const lines = [];
  lines.push(`叙事检查 ${file}  |  ${report.chars} 字  |  总分 ${report.total}/100${report.veto ? '  ⛔ 命中否决项' : ''}`);
  lines.push('─'.repeat(64));
  for (const r of report.items) {
    const mark = r.score === 3 ? 'PASS' : r.score === 2 ? 'WARN' : r.score === 1 ? 'WARN' : 'FAIL';
    const detail = r.count === 0 ? '—' : `${r.measured} ${r.unit}（阈值 ${r.limit}）`;
    lines.push(`${mark.padEnd(4)} ${r.name.padEnd(22)} ${String(detail).padEnd(22)} ${r.score}/3`);
    for (const s of r.samples.slice(0, 3)) {
      lines.push(`       · ${s.at ? `L${s.at} ` : ''}「${s.q}」`);
    }
    if (r.count > 0) lines.push(`       → ${r.hint}`);
  }
  lines.push('─'.repeat(64));
  lines.push(`规则判不了、需 judge/人工：${report.needsJudge.join('、')}`);
  return lines.join('\n');
}

const isMain = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('narrative-lint.mjs');
if (isMain) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--'));
  if (!file) {
    console.error('用法: node narrative-lint.mjs <file.md> [--json] [--strict]');
    process.exit(2);
  }
  const text = readFileSync(file, 'utf8');
  const report = lint(text);
  if (args.includes('--json')) console.log(JSON.stringify(report, null, 2));
  else console.log(fmt(report, file));
  if (args.includes('--strict') && report.veto) process.exit(1);
}

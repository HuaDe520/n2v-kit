// deobfuscate-fanqie.mjs — 番茄小说 PUA 密文还原（2026-09-10）
// 番茄网页正文把常用字替换为私用区(PUA)码位（区间 0xE3E8 起，两套 mode），
// 真实字由固定码表 fanqie-charset.json 按"码位-区间起点"偏移索引给出。
// 码表来源：github.com/ckenkuo/fanqie-cdp-downloader（MIT，charset.json + decoder.py 思路），
// 本文件为 node 移植（decode_best：两套 mode 都试，取残留 PUA 少者）。
// ⚠️ 若番茄更换码表，本解码会残留 PUA>5%——健康检查见 decodeFanqie 返回的 residual，
//    残留过高时需重新抓码表（方法：对照网页正文同段落人工抽样配对，或重取上游 charset.json）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RANGES = [
  { mode: 0, lo: 0xe3e8, hi: 0xe57b },
  { mode: 1, lo: 0xe3e9, hi: 0xe57c },
];
let CHARSET = null;
function loadCharset() {
  if (CHARSET) return CHARSET;
  const p = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fanqie-charset.json');
  CHARSET = JSON.parse(fs.readFileSync(p, 'utf-8'));
  return CHARSET;
}

export function hasPua(text) {
  for (const ch of String(text || '')) {
    const c = ch.codePointAt(0);
    for (const r of RANGES) if (c >= r.lo && c <= r.hi) return true;
  }
  return false;
}

function decodeOne(text, mode) {
  const r = RANGES.find((x) => x.mode === mode);
  const arr = loadCharset()[mode];
  let out = '';
  let residual = 0;
  for (const ch of String(text || '')) {
    const c = ch.codePointAt(0);
    if (c >= r.lo && c <= r.hi) {
      const bias = c - r.lo;
      const rep = bias >= 0 && bias < arr.length ? arr[bias] : '?';
      if (rep && rep !== '?') out += rep;
      else { out += ch; residual++; }
    } else {
      out += ch;
    }
  }
  return { text: out, residual };
}

// 从一段较长密文中选出正确 mode（短文可能两 mode 残留都为 0，应挂在长文本上选）
export function pickMode(text) {
  const a = decodeOne(text, 0);
  const b = decodeOne(text, 1);
  if (a.residual !== b.residual) return a.residual < b.residual ? 0 : 1;
  const score = (t) => {
    let s = 0;
    for (const ch of t) {
      const c = ch.codePointAt(0);
      if (c >= 0x4e00 && c <= 0x9fff) s += 2;           // CJK 加分
      else if (c < 0x80) s -= 3;                          // ASCII 可疑
    }
    return s;
  };
  return score(a.text) >= score(b.text) ? 0 : 1;
}
export function decodeWithMode(text, mode) {
  return mode === 1 ? decodeOne(text, 1).text : decodeOne(text, 0).text;
}

// 返回 { text, mode, residual }；文本无 PUA 时原样返回
export function decodeFanqie(text) {
  if (!hasPua(text)) return { text: String(text || ''), mode: -1, residual: 0 };
  const mode = pickMode(text);
  const d = decodeOne(text, mode);
  return { text: d.text, mode, residual: d.residual };
}

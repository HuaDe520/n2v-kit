// verify-workbench.mjs <html路径> — 校验生成的工作台：占位符清零 / JS 可编译 / 数据 JSON 可解析
import fs from 'node:fs';
import vm from 'node:vm';

const file = process.argv[2];
if (!file) { console.error('用法: node verify-workbench.mjs <workbench.html>'); process.exit(1); }
const html = fs.readFileSync(file, 'utf-8');
const left = [...new Set([...html.matchAll(/__[A-Z0-9_]+__/g)].map((m) => m[0]))];
console.log('leftover tokens:', JSON.stringify(left));
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
scripts.forEach((s, i) => { new vm.Script(s, { filename: 'script' + i + '.js' }); });
console.log('compiled scripts ok:', scripts.length);
const m = html.match(/<script id="n2v-data" type="application\/json">([\s\S]*?)<\/script>/);
if (!m) { console.error('no data script found'); process.exit(1); }
const data = JSON.parse(m[1]);
console.log('data ok:', data.projectTitle, '| status:', data.book.status, '| sentinel:', data.book.sentinelChapter, '| episodes:', data.episodes.length, '| chars:', data.chars.length, '| media:', data.media.length);

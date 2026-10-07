#!/usr/bin/env node
// 通过工坊桥（8899）出图：node _stv-img.mjs <json文件路径>  或  直接参数
// JSON 字段：positive, negative?, width, height, ckpt(anima|flux2|flux...), steps?, cfg?, seed?, prefix?, refImage?, denoise?
// 用法示例：node _stv-img.mjs job.json
import fs from 'node:fs';

const arg = process.argv[2];
if (!arg) { console.log('用法: node _stv-img.mjs <job.json>'); process.exit(1); }
const body = JSON.parse(fs.readFileSync(arg, 'utf-8'));
const t0 = Date.now();
const r = await fetch('http://127.0.0.1:8899/api/comfy/img', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
const j = await r.json();
console.log(JSON.stringify({ ok: j.ok, error: j.error, seed: j.seed, ckpt: j.ckpt, files: j.files, first: j.first, sec: Math.round((Date.now() - t0) / 1000) }, null, 1));

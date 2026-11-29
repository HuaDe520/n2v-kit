/**
 * state-store.mjs —— 统一状态写入（原子替换 + 跨进程锁）
 *
 * 为什么：confirm-state.json 有两个写者（工作台直写、confirm-panel 插件），
 * 都是"整文件读-改-写"。没有锁时并发会丢更新；没有原子替换时面板可能读到半截 JSON。
 *
 * 用法（同进程同步）：
 *   withLock(file + '.lock', () => { const st = readJson(file, {}); ...; writeJsonAtomic(file, st); });
 * 用法（跨 async）：
 *   await withLockAsync(file + '.lock', async () => { ... });
 */
import fs from 'node:fs';
import path from 'node:path';

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STALE_MS = 30_000;

export function readJson(file, fallback) {
  try {
    const txt = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(txt);
  } catch { return fallback; }
}

export function writeJsonAtomic(file, obj) {
  const dir = path.dirname(file);
  try { fs.mkdirSync(dir, { recursive: true }); } catch { }
  const tmp = `${file}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function tryLock(lockFile) {
  try {
    const fd = fs.openSync(lockFile, 'wx');
    try { fs.writeSync(fd, String(process.pid)); } finally { fs.closeSync(fd); }
    return true;
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    // 陈旧锁（进程崩了没删）：30s 后视为失效
    try {
      const st = fs.statSync(lockFile);
      if (Date.now() - st.mtimeMs > STALE_MS) { try { fs.unlinkSync(lockFile); } catch { } return true; }
    } catch { }
    return false;
  }
}

function unlock(lockFile) {
  try { fs.unlinkSync(lockFile); } catch { }
}

export function withLock(lockFile, fn, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (!tryLock(lockFile)) {
    if (Date.now() > deadline) throw new Error(`lock timeout: ${lockFile}`);
    sleepSync(50);
  }
  try { return fn(); } finally { unlock(lockFile); }
}

export async function withLockAsync(lockFile, fn, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (!tryLock(lockFile)) {
    if (Date.now() > deadline) throw new Error(`lock timeout: ${lockFile}`);
    await sleep(50);
  }
  try { return await fn(); } finally { unlock(lockFile); }
}

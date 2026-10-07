#!/usr/bin/env node
// _t31-sync-dirtest.mjs —— 给 `kit/sync.mjs` 的**方向语义**做坏样本反测（gen31 事故后建）
//
// 🔴 为什么必须有它：2026-10-07 gen31 实测 —— 在**工作副本**写好经验后跑
//    `--go --dir proj2kit --only experience --force`，工具打印「✅ 同步 2｜跳过 0｜校验失败 0」，
//    而**实际是把仓里的旧镜像覆盖回了工作副本** ⇒ 刚写的内容没了、mtime 还倒退。
//    教训：**"同步器报成功"不能当"方向对"的依据** ⇒ 必须用**沙箱对拷**证明方向，再碰真数据。
//
// 判据（每条都是"改了会红"的断言）：
//   ① `--dir proj2kit --only experience` ⇒ **仓侧**变成活侧的内容（而不是反过来）
//   ② `--dir kit2proj --only experience` ⇒ **活侧**变成仓侧的内容
//   ③ 缺省（不带 --dir）跑 --go ⇒ 直接拒绝（exit 2），不许猜方向
//   ④ 安全性：**源在拷贝前后 SHA 不变**（事故的直接特征就是"源被改"）
//   ⑤ 安全性：往"真相侧"覆盖（experience 的活侧 / skills 的仓侧）必须被拒
//
// 跑法：node _t31-sync-dirtest.mjs   （全在 os.tmpdir 下做，不碰真数据）
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SYNC = path.join(HERE, 'sync.mjs')
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 12)

let pass = 0, fail = 0
const ok = (n, cond, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? '✅' : '❌'} ${n}${extra ? ' — ' + extra : ''}`) }

function mkSandbox(tag) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `synctest-${tag}-`))
  const kit = path.join(root, 'kit')          // 假的"仓"
  const live = path.join(root, 'live')        // 假的"工作副本 / 活部署"
  fs.mkdirSync(path.join(kit, 'experience', 'by-scene'), { recursive: true })
  fs.mkdirSync(path.join(kit, 'skills', 'novel-to-video'), { recursive: true })
  fs.mkdirSync(path.join(kit, 'chain'), { recursive: true })
  fs.mkdirSync(path.join(kit, 'plugins'), { recursive: true })
  fs.mkdirSync(path.join(live, 'by-scene'), { recursive: true })
  fs.writeFileSync(path.join(kit, 'experience', 'X.md'), 'KIT-OLD\n', 'utf8')
  fs.writeFileSync(path.join(live, 'by-scene', 'X.md').replace('by-scene', ''), 'LIVE-NEW\n', 'utf8')
  fs.writeFileSync(path.join(kit, 'skills', 'novel-to-video', 'SKILL.md'), 'KIT-SKILL\n', 'utf8')
  fs.mkdirSync(path.join(live, 'skills', 'novel-to-video'), { recursive: true })
  fs.writeFileSync(path.join(live, 'skills', 'novel-to-video', 'SKILL.md'), 'LIVE-SKILL\n', 'utf8')
  return { root, kit, live }
}

function run(sandbox, args) {
  const env = {
    ...process.env,
    N2V_KIT_DIR: sandbox.kit,
    N2V_EXP_DIR: sandbox.live,
    N2V_SKILLS_DIR: path.join(sandbox.live, 'skills'),
    N2V_CHAIN_DIR: path.join(sandbox.kit, 'chain'),
  }
  try {
    const out = execFileSync(process.execPath, [SYNC, ...args], { encoding: 'utf8', env, cwd: sandbox.kit })
    return { code: 0, out }
  } catch (e) { return { code: e.status ?? 1, out: String(e.stdout ?? '') + String(e.stderr ?? '') } }
}

// ① proj2kit ⇒ 仓侧应变成活侧的内容
{
  const s = mkSandbox('proj2kit')
  const kitFile = path.join(s.kit, 'experience', 'X.md')
  const liveFile = path.join(s.live, 'X.md')
  const liveBefore = sha(liveFile)
  const r = run(s, ['--go', '--dir', 'proj2kit', '--only', 'experience'])
  ok('① --dir proj2kit：仓侧被更新成活侧内容', fs.readFileSync(kitFile, 'utf8').trim() === 'LIVE-NEW', `exit=${r.code} kit=${fs.readFileSync(kitFile, 'utf8').trim()}`)
  ok('④ --dir proj2kit：**源（活侧）拷贝前后 SHA 不变**', sha(liveFile) === liveBefore, `${liveBefore} → ${sha(liveFile)}`)
  fs.rmSync(s.root, { recursive: true, force: true })
}

// ② experience 的真相侧在**活侧** ⇒ `kit2proj` 默认必须被拒；要覆盖真相侧得显式加开关
{
  const s = mkSandbox('kit2proj')
  const kitFile = path.join(s.kit, 'experience', 'X.md')
  const liveFile = path.join(s.live, 'X.md')
  const kitBefore = sha(kitFile)
  const r = run(s, ['--go', '--dir', 'kit2proj', '--only', 'experience'])
  ok('② experience：`kit2proj` 默认被拒（拿镜像覆盖工作副本＝丢数据）',
    fs.readFileSync(liveFile, 'utf8').trim() === 'LIVE-NEW' && /拒绝/.test(r.out),
    `exit=${r.code} live=${fs.readFileSync(liveFile, 'utf8').trim()}`)
  ok('④ --dir kit2proj：**源（仓侧）拷贝前后 SHA 不变**', sha(kitFile) === kitBefore)
  // 显式开关才允许覆盖真相侧（真需求：工作副本被写坏了要用镜像恢复）
  const r2 = run(s, ['--go', '--dir', 'kit2proj', '--only', 'experience', '--allow-truth-overwrite'])
  ok('②-b 加 `--allow-truth-overwrite` 后：确实把活侧恢复成仓侧内容', fs.readFileSync(liveFile, 'utf8').trim() === 'KIT-OLD', `exit=${r2.code} live=${fs.readFileSync(liveFile, 'utf8').trim()}`)
  fs.rmSync(s.root, { recursive: true, force: true })
}

// ③ 不给方向 ⇒ 必须拒绝（不许猜）
{
  const s = mkSandbox('nodir')
  const r = run(s, ['--go', '--only', 'experience'])
  ok('③ --go 不带 --dir ⇒ 拒绝（exit 2，绝不猜方向）', r.code === 2, `exit=${r.code}`)
  const stillKit = fs.readFileSync(path.join(s.kit, 'experience', 'X.md'), 'utf8').trim()
  ok('③ 拒绝时**一个文件都没动**', stillKit === 'KIT-OLD', `kit=${stillKit}`)
  fs.rmSync(s.root, { recursive: true, force: true })
}

// ⑤ skills 链：kit2proj 是正常方向（仓是真相侧，往活侧写是允许的）
{
  const s = mkSandbox('skills')
  const liveSkill = path.join(s.live, 'skills', 'novel-to-video', 'SKILL.md')
  const r = run(s, ['--go', '--dir', 'kit2proj', '--only', 'skills'])
  ok('⑤ skills：kit2proj 把仓的技能下发到活部署（允许的"往活侧写"）', fs.readFileSync(liveSkill, 'utf8').trim() === 'KIT-SKILL', `exit=${r.code}`)
  // 反向：拿旧部署覆盖仓里的技能 = 往真相侧写 ⇒ 必须拒
  fs.writeFileSync(liveSkill, 'LIVE-SKILL-EDIT\n', 'utf8')
  const kitSkill = path.join(s.kit, 'skills', 'novel-to-video', 'SKILL.md')
  const before = sha(kitSkill)
  const r2 = run(s, ['--go', '--dir', 'proj2kit', '--only', 'skills'])
  ok('⑤ 反向覆盖"真相侧（仓里的技能）"被拒，且仓侧 SHA 不变', sha(kitSkill) === before && /拒绝/.test(r2.out), `exit=${r2.code} kit=${fs.readFileSync(kitSkill, 'utf8').trim()}`)
  fs.rmSync(s.root, { recursive: true, force: true })
}

console.log(`\n结果：${pass}/${pass + fail} 反测通过`)
if (fail) { console.log('❌ sync.mjs 的方向语义还不能信 —— 修好之前别碰真数据（尤其是经验仓库的工作副本）'); process.exitCode = 1 }
else console.log('✅ 方向语义已被沙箱反测证明：proj2kit/kit2proj 都按角色走，且绝不动真相侧')

# 一分钟上手

## 加了什么

| 东西 | 是什么 | 在哪 |
|---|---|---|
| **右侧栏「✍ 叙事」tab** | 开关 / 验稿 / 复制 brief，点一下就开 | DSH 右侧栏，或右侧栏 guide 里点「叙事补偿」 |
| **自动派子代理** | 要写叙事时主代理先派一个叙事子代理（默认 `kimi-k3`），回来只做复核 | 开关在 tab 顶部，写进全局 prompt-inject |
| `narrative-lint.mjs` | 零 token 检查器，9 项形态检查，两项一票否决 | ``<narrative-boost>`` |
| `narrative.mjs` | 开关 CLI：`status/on/off/set/prompt/brief/dispatch/route/lint` | 同上 |
| `narrative.config.json` | 六层开关 + 自动派活 + 默认值 + 每层的利弊 | 同上 |
| `subagent-brief.md` | 给子代理的派活模板（`narrative.mjs dispatch` 会打印） | 同上 |
| 预设「叙事模式」 | 整场会话都在写作时用；平时不用 | 新会话预设下拉 |
| dsh-novel-forge | 中文长篇硬约束（账本/细纲门禁/去 AI 味） | 已装，`novel_*` 工具 |
| n2v / s2v 联动 | 两个技能各加一节：「只对台词与旁白生效，画面提示词不套」 | 技能 SKILL.md |

## 能干什么

- **写完就验**：给一段稿打分 0–100，列出枚举腔、段末格言、四件套、同构句、抽象名词收尾在哪一句。
- **自动分活**：写章节/台词/旁白这类「真要动笔」的任务，主代理跑到 `narrative.mjs dispatch` 拿 GO，就派子代理写，自己只复核分数；短稿（<500 字）和讨论类不派。
- **一处调硬度**：tab 里六个开关 + 档位，保存即生效。
- **子代理不读文件也能照做**：brief 只有 9 行 615 字，贴进任务描述即可。

判不了的：视点纪律、潜文本、场景价值翻转、话语辨识度 —— 这四项要人或 `judge`（默认关）。

## 怎么用

**打开 tab**：右侧栏点「✍ 叙事」；没有就从右侧栏 guide 里点「叙事补偿」。

**命令行（等价入口）**：

```bash
cd <clone>/narrative-boost
node narrative.mjs dispatch             # 自动派活判据：GO / NO-GO + 子代理 brief
node narrative-lint.mjs 稿子.md          # 检查（人看）
node narrative-lint.mjs 稿子.md --strict # 命中否决项 → exit 1，可进 CI
node narrative.mjs status               # 看六层开关 + 自动派活状态
```

**主代理派活一步到位**：

```
node narrative.mjs dispatch  →  DISPATCH: GO ... <<<BRIEF ... BRIEF>>>
→ subagent(provider=opencode-go, model=kimi-k3, prompt=任务 + BRIEF 原文)
→ 回来后跑 narrative-lint.mjs --strict 复核，把分数报给用户
```

## 什么时候别用

分镜表、画面/运动提示词、资产卡、manifest、报告、需求文档 —— **结构化文本不要套叙事文风**，检查器会误报，人也会写歪。**这类任务也不会触发自动派活。**


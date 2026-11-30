# n2v-kit

**novel-to-video 工具链的统一版本库**：两个改编/生视频技能 ＋ 一套配套插件 ＋ 双层经验仓库。

## 为什么有这个仓库（一句话）

这套东西跑了 **30 代**，一直**没有版本控制** —— 技能、经验仓库、确认面板、门控、看门狗散在 5 个目录里，
改坏了就是永久丢失，出了问题只能靠"记得备份"。
这个仓库把它们收进一个 git 里，**从此每一次改动都可回溯、可回滚、可 diff**。

## 快速开始（clone 到任意路径都能跑）

前置：Windows + **Node 20+** + 已安装 DeepSeek Harness（DSH 0.1.x，提供 `session/list` 等 RPC）。

```powershell
git clone https://github.com/HuaDe520/n2v-kit.git D:\src\n2v-kit
cd D:\src\n2v-kit
powershell -ExecutionPolicy Bypass -File install.ps1 -Patch
# 插件是按进程 import 一次的 —— 装完要重启一次 DSH
node kit.mjs status
node kit.mjs start workbench
```

`install.ps1`（纯 ASCII，PS 5.1 兼容）做四件事：

1. 写**用户级**环境变量 `N2V_KIT` / `N2V_PROJECTS` / `N2V_OUTPUT` / `N2V_UI`；
2. 把 `packages/n2v-kit/plugins/*` 以 junction 挂到 `<profile>\node_modules\@dsh-local\`；
3. 把四个 skill 挂到 `%USERPROFILE%\.agents\skills\`；
4. `-Patch` 时把 profile 的 `cordis.patch.yml` 里 n2v-tools 行指向 `index-v18.js`（不传则只打印提示，不动你的配置）。

**路径可移植**：代码里所有本机默认路径（`D:\dsh\...`）都能被上面四个环境变量覆盖；不设就等同作者本机布局。
`index-v1..v17` 是历史版本，留着可一行回滚；当前生效的是 `index-v18.js`。

**个人画像**：`experience/user-profile.md` 只有模板。真实偏好放
`experience/user-profile.local.md`（已 gitignore），由你自己维护。

## 叙事修复技能（narrative-boost）

写叙事文本（章节/台词/独白/情绪场）之前先跑门控，写完再跑零 token 检查：

```powershell
node <KIT>\narrative-boost\narrative.mjs dispatch          # 回执 GO 才派子代理（附 subagent-brief.md 的段落）
node <KIT>\narrative-boost\narrative-lint.mjs <稿子> --strict   # 9 项形态检查，两项一票否决
node <KIT>\narrative-boost\narrative.mjs status            # 看各层开关（hud/sceneCard/rules/lint/judge）
```

- 目录**自包含**（脚本用自身所在目录推根），可整目录搬走；
- `preset/`（`@local/dsh-narrative-preset`）是 agent preset 片段：叙事模式砍掉把稿子拖回"任务交付"的工具；
- `tab-plugin/`（`@local/dsh-narrative-boost-tab`）是可选侧栏面板，按其 `package.json` 的 `dsh.client` 挂载；
- `_probe-*.md` / `_demo/` 含真实作品正文，**不入库**（.gitignore）。

## 布局

| 目录 | 内容 | 来源（重构前） |
|---|---|---|
| [`skills/novel-to-video/`](skills/novel-to-video) | 网文→漫剧改编管线技能（核心 SKILL.md ＋ 8 册 `stages/` ＋ tools/templates/archive） | `~/.agents/skills/novel-to-video` |
| [`skills/script-to-video/`](skills/script-to-video) | 剧本→分镜→首尾帧→视频技能（核心 ＋ 11 册 `stages/`） | `~/.agents/skills/script-to-video` |
| [`plugins/`](plugins) | **历史快照（只读）**：bundle 化之前的裸插件镜像（见其 README） | `~/.dsh/profiles/node_modules/@dsh-local/*` |
| [`packages/n2v-kit/`](packages/n2v-kit) | 把上面 4 个插件规范成**一个可安装 bundle**（含 `SWITCH.md` 切换/回滚步骤） | 本代新建 |
| [`experience/`](experience) | **双层经验仓库**：必读层 ＋ 按动作分册 ＋ 全量存档 ＋ 维护规则 | `D:/dsh/output/experience` |
| [`narrative-boost/`](narrative-boost) | **叙事修复技能**：dispatch 门控 ＋ `narrative-lint.mjs` 零 token 检查器（9 项形态检查、2 项一票否决）＋ agent preset ＋ 侧栏面板插件 | `~/narrative-boost` |

## 三个必须知道的约定

1. **`.ps1` 一律纯 ASCII。**
   本机是 Windows PowerShell **5.1**（没有 pwsh 7），它把无 BOM 的 UTF-8 当 GBK 读 ⇒
   含中文的 `.ps1` 必崩，而且**报错位置指不到真凶**。

2. **不要用 PowerShell 写 JSON。**
   `Set-Content -Encoding UTF8` 会写 BOM，而 Node 的 `JSON.parse` 不容忍 BOM。
   写文件用编辑器的写文件工具（无 BOM），或 `[System.IO.File]::WriteAllText(..., UTF8Encoding($false))`。

3. **本仓库禁止行尾转换。**
   `core.autocrlf=false` ＋ `.gitattributes: * -text`。
   因为项目的门禁**按字节比对**（缓存戳、回读校验），git 一改 CRLF 就会破坏判据 —— 这是踩过的坑。

## 经验仓库怎么读

```powershell
# 核心（必读，短）：experience/stv-experience.md  +  experience/n2v-experience.md  +  experience/user-profile.md
# 按动作取册（做事之前跑）：
node <项目>/_exp-for.mjs <场景>      # 场景名见 stv-experience.md 的「场景索引」表
# 维护规则（要动仓库本身之前必读）：
experience/MAINTENANCE.md
```

## 配套插件的管理

**改造前**：4 个插件是**裸目录**，`plugin_manager list_bundles` 里完全看不见 ——
没版本、没启用/禁用入口、"卸"只能靠手删目录。

**改造后**：[`packages/n2v-kit/`](packages/n2v-kit) 是一个规范 bundle（`dsh.bundle.patch` ＋ `dshhub` 元数据），
和市集里的 `dsh-cost-meter` 同一个形态。
**切换步骤、验证四项、30 秒回滚**都写在 [`packages/n2v-kit/SWITCH.md`](packages/n2v-kit/SWITCH.md)。

⚠️ **原始裸目录一直没被删**（本次重构只复制、不移动），所以切换随时可退。

## 仓库体检

体系层面（门控精度、经验仓库膨胀、看门狗可关性、产物杂乱）的实测数据与重构提案：
[`experience/SYSTEM-REVIEW-2026-10-07.md`](experience/SYSTEM-REVIEW-2026-10-07.md)

## 版本控制纪律

- 本项目此前**没有 git**，所以"先归档再改写"是硬规矩（`MAINTENANCE.md` §4）。
  **有了 git 之后这条仍然有效** —— 归档是给人读的，git 是给机器 diff 的，两者不互相替代。
- 改任何"开工依据"（SKILL.md / 经验分册 / 维护规则）之前：
  **先 commit 当前状态**，改动单独一个 commit，commit message 写清"为什么改"。

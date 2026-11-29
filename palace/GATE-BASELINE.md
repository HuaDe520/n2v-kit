# 门禁基线（P1/P2 验收用）

> 环境：2026-10-18 · 项目 `D:/dsh/n2v-projects/聊斋志异` · 目的：证明宫殿改造**没有引入新红**，
> 并如实记录项目遗留红与宫殿无关。

## 1. 知识层 / 宫殿层（全绿）

| 门禁 | 结果 | 说明 |
|---|---|---|
| `node _chk-exp-rules.mjs` | ✅ 0 | 规则号 1~92 + 110 项参数存活 |
| `node _chk-skills-read.mjs` | ✅ 0 | 技能 2 份 + 仓库 4 份内容指纹一致 |
| `node _chk-skill-split.mjs` | ✅ 0 | 6 册头/锚点/逐行还原/表册一致 |
| `node _chk-sync.mjs` | ✅ 0 | 三处部署一致（含 experience 22 项） |
| `node _exp-for.mjs --scan` | ✅ 0 | 分册头部要素 + 规则号覆盖 |
| `node _chk-gate-rules.mjs` | ✅ 52/52 | chain 镜像逐字节一致 |
| `node _chk-n2v-spec.mjs` | ✅ 0 | 阶段产物规格 |
| `node _chk-attribution.mjs ep01` | ✅ 0 | 台词归属 |
| `node _chk-pitfall-data.mjs` | ✅ 0 | pitfall 规则数据完整 |
| `node _chk-gpu-owner.mjs` | ✅ 0 | GPU 占用 |
| `node _chk-ask-gate.mjs` | ✅ 0 | 门控数据可解析 |
| `node _chk-font-license.mjs` | ✅ 0 | 字体许可 |
| `node _chk-ai-label.mjs` | ✅ 0 | AI 标识 |
| `node _chk-rights-chain.mjs` | ✅ 0 | 授权链 |
| `node n2v-kit/palace/_chk-palace.mjs` | ✅ 0 | 200 桩 / 17 路线 / 0 问题 |
| `node n2v-kit/palace/build-palace.mjs --check` | ✅ 0 | 索引与源文件哈希一致 |
| `node n2v-kit/palace/palace-diff.mjs` | ✅ 16/16 | 与旧 `_exp-for.mjs` 逐字节等价 |

## 2. 项目遗留红（与宫殿无因果关系）

这些门禁**不读** `D:/dsh/n2v-kit/palace/`，失败原因是项目数据/运行时状态，早于本次改造：

| 门禁 | 失败 | 证据（本次会话读到的现场） |
|---|---|---|
| `_chk-workbench-fresh.mjs` | 工作台 139.1 小时未重建 | `workbench.html` mtime **2026-10-13 04:31**，早于本次会话（10-18） |
| `_chk-skill-driver-wire.mjs` | `_ep01-assemble.mjs` 缺 `_skill-gate-hint` / `_exp-gate-hint` import | 该文件 mtime **2026-10-12 12:37**；`grep gate-hint` 无命中 |
| `_chk-assets-manifest.mjs` | 8 个角色有图但无 `manifest.json` | `assets/characters/*/manifest.json` 共 **0** 个（9 个角色目录） |
| `_chk-costgate-mount.mjs` | 挂载自报里 workflow/pitfalls/branch 缺失 | `last-mount.json` mtime **2026-10-18 12:23**（本次会话开始前） |
| `_chk-patch-yaml.mjs` | profile 层没有 4 个插件的活动挂载行 | `cordis.patch.yml` 里这些行已注释为 `[gen30 切到 bundle]`，当前走 bundle 挂载 |

结论：**宫殿改造新增失败 = 0**；上表 5 项是项目当前状态（未重建/未补图/未接线/未重启挂载），
不在 P1/P2 范围内，P3 切换前也不会因宫殿而变红或变绿。

## 3. 本次为跑通门禁做的两处部署修正（非宫殿内容）

1. `_chk-skills-read.mjs`：项目里的旧版（158 行）与 **chain 新版（218 行，sha 判据）** 不一致，
   旧版把回执里的 `{sha,lines}` 读成 `[object Object]`。已用 chain 版覆盖并 `--write` 重落回执（技能 2 + 仓库 4，指纹一致）。
2. `_chk-gate-rules.mjs`：项目旧版（302 行，10-07）落后 chain（375 行，10-13），其「chain 镜像一致」检查因此红。
   已用 chain 版覆盖，52/52 绿。
3. `n2v-kit/experience/by-scene/script-adapt.md`：仓镜像落后真相侧（少 178 条），按 `proj2kit` 方向同步；
   **真相侧 `D:/dsh/output/experience/by-scene/script-adapt.md` 未改**。

# @dsh-local/n2v-kit

`n2v-kit` 的**配套插件 bundle**。把原先"手工丢进 `node_modules/@dsh-local/`"的 4 个插件，
规范成一个**可安装、可版本管理、可启用/禁用**的 DSH bundle 包 —— 和市集里那些插件（`dsh-cost-meter`、`dshmarket`…）同一个形态。

## 为什么要有这个包（用户 2026-10-07 原话）

> 「**确认面板,门控,看门狗这些没有统一管理**,之前不是都可以下下来看的吗」

改造前的状态：4 个插件是**裸目录**，在 `plugin_manager list_bundles` 里**完全看不见** ——
没有 bundle 声明、没有版本、没有启用/禁用入口，改一次代码靠手改文件，卸一次靠手删目录。

改造后：`plugin_manager` 能列到它、能启停它、能按版本管理；仓库在 GitHub 上，别人也能 `clone` 下来看。

## 里面有什么

| 子插件 | 挂载路径（文件级） | 作用 |
|---|---|---|
| `confirm-panel` | `plugins/confirm-panel/index.js` | **确认面板静态 host**：`confirm_submit` 工具 + `/confirm3` 页面/API/图片 |
| `confirm-panel-client` | `plugins/confirm-panel-client/lib/index.js` | **确认面板静态客户端**： composer 小面板（浏览器半边） |
| `cost-gate` | `plugins/cost-gate/gate-v5.js` | **省 token 门控**：一道插件五道门（dispatch / context / pitfall / branch / tpl） |
| `ask-gate` | `plugins/ask-gate/gate-v1.js` | **问询门控**：向用户提问之前拦一次 |

规则数据在 `plugins/cost-gate/rules.json`（TTL 15 秒重读，**改规则不必重启**）
与**项目根 `00-DECISIONS.md` 的 `ASK-GATE-BEGIN/END` 之间**（ask-gate）。

## 为什么挂载用的是**文件级路径**而不是包根

本 profile 的热重组**只重组成行、不重新 import 同一路径**（ESM 按 URL 缓存）
⇒ 改代码要重启；**指向新文件名则当场生效**。所以：

- patch 里一律写 `.../plugins/cost-gate/gate-v5.js` 这种**文件级**写法；
- 以后改门控代码，**改成 `gate-v6.js` 并更新 patch**，就能热生效（`gate-v4.js` 保留作回滚）；
- `package.json` 的 `exports` **逐个声明**了这些子路径，否则 `exports` 会挡住深层路径。

## 安装

见 **[SWITCH.md](./SWITCH.md)** —— 从"裸目录"切到"bundle"是**改活 profile** 的一步，
那份文档写了**前置快照 → 切换顺序 → 验证 → 回滚**四段，**不要跳着做**。

## 目录结构

```
packages/n2v-kit/
├── package.json          # dsh.bundle.patch + dshhub 元数据（市集展示用）
├── cordis.patch.yml      # bundle 层：insert 那 4 行
├── lib/index.js          # 根入口（占位：本 bundle 靠 patch 挂子插件，根行故意不挂）
├── plugins/              # 4 个子插件源码（与 @dsh-local 下的原目录同源）
├── README.md
└── SWITCH.md
```

## 维护约定

- **改插件代码改这里**，不要再直接改 `profiles/node_modules/@dsh-local/` 下的裸目录（那是切换前的旧位置）。
- `cost-gate` 的 `index.js.v1-bak-*` / `rules.json.bak-*` 是历史备份，**保留在包内**（它们记录了几次规则大改的来龙去脉）。
- 版本号：改行为 → `0.x.0`；只改规则数据（`rules.json`）→ 不必升版本（它本来就支持热重读）。

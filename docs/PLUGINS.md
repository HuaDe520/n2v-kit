# n2v-kit/plugins —— 插件唯一源（2026-10-18 整理）

## 三处位置

| 角色 | 路径 | 说明 |
|---|---|---|
| **源**（git） | `D:\dsh\n2v-kit\plugins\` | 只改这里 |
| bundle 镜像 | `D:\dsh\n2v-kit\packages\n2v-kit\plugins\` | 由 `profiles/web/node_modules/@dsh-local/n2v-kit` 符号链接指向 |
| 活挂载 | `C:\Users\Administrator\.dsh\profiles\node_modules\@dsh-local\` | DSH 当前实际加载的那份 |

方向固定：源 → bundle/活挂载（`sync.mjs --go --dir kit2proj --only plugins`）。
`last-mount.json` 是插件运行时自写的；`rules.json.bak*` / `*.bak-*` 是历史备份——两者都不参与镜像比较。

## 组合行映射（`cordis.patch.yml` 的活动挂载）

| id | name |
|---|---|
| `ask-gate-local` | `@dsh-local/ask-gate/gate-v1.js` |
| `cost-gate-local` | `@dsh-local/cost-gate/gate-v5.js` |
| `confirm-panel-host-local` | `@dsh-local/confirm-panel` |
| `confirm-panel-client-local` | `@dsh-local/confirm-panel-client` |

`cost-gate/index.js` 是薄壳，已改为转发 `gate-v5.js`（此前转发 v4）。**改代码只改 `gate-v5.js`**；
再要"换文件即生效"时才新增 vN 并改组合行，同时把旧版移进 `_legacy/plugins/`。

## 命令

```bash
node D:/dsh/n2v-kit/kit.mjs plugins status   # 三处哈希 + 待归档清单
node D:/dsh/n2v-kit/kit.mjs plugins check    # 有漂移/待归档则 exit 1
node D:/dsh/n2v-kit/kit.mjs plugins sync     # 源 → bundle/活挂载，再复核
node D:/dsh/n2v-kit/kit.mjs plugins clean --go  # 归档 gate-v4 / *.bak-* / index.js.v*-bak-*
```

管理器 `http://127.0.0.1:8890/` 的「插件体检」按钮调同一套逻辑。

## 纪律

- **改插件必须重启 DSH**（ESM 按 URL 缓存；组合行换新文件名才可免重启）。
- 不手工改 bundle/活挂载；`sync --go --only plugins` 后跑 `plugins check`。
- 归档目标：`D:\dsh\n2v-kit\_legacy\plugins\<时间戳>\{source,bundle,active}\...`，不直接删。
- 当前基线：19 个文件三处一致、0 漂移、0 待归档（新增 `gate-v2.js` / `gate-v6.js` / `index-v22.js` / `n2v-tools` 等活文件）。

## 统一开关：`config/features.json`

- 唯一开关文件：`D:\dsh\n2v-kit\config\features.json`。
- 键：`askGate` / `costGate` / `confirmPanel` / `confirmPanelClient` / `toolManager` / `skillPalace`。
- UI：工具管理器面板顶部「插件与门控」，支持单项 + 全部启用/停用；API `/api/features`（GET/POST）。
- 行为：门控每次调用读文件（即时生效）；confirm-panel 关闭后 `/confirm3` 返回 503、工具返回禁用；
  侧栏入口开关在客户端加载时读取 `config/features.json`，**刷新页面后图标隐藏/出现**（不是即时卸载）。
- 挂载：开关只控制运行行为，不卸载 Cordis 行；行已全部收进 `@dsh-local/n2v-kit` bundle
  （plugin_manager 只有这一个 bundle entry；关 bundle = 全部卸载）。
- ⚠️ `confirm-panel/index.js` 通过 `file:///D:/dsh/n2v-kit/shared/state-store.mjs` 引用跨进程锁；
  移动 kit 目录时这条 import 必须一起改（否则插件加载失败）。

## agent 工具插件：`n2v-tools`

- 源：`D:\dsh\n2v-kit\plugins\n2v-tools\`（`index.js` / `index-v16.js`，host 半边）。
- 部署：`profiles/node_modules/@dsh-local/n2v-tools/`；**两处**都要指到当前版本：bundle 行 `id: n2v-tools`
  与 `profiles/web/cordis.patch.yml` 里的 `- id: n2v-tools` 覆盖行（后者优先级更高，漏改会把版本钉回旧文件）。
  当前 = `index-v16.js`（新文件名避开 ESM 缓存；改工具代码后复制成新版本号文件并改这两行）。⚠️ 本 profile 实测：改组合行**不会当场重载**
  （`Config.listConfigs` 仍显示旧入口，plugin_manager 报 restart-required）⇒ **加/换工具要重启一次 DSH**。
- 工具（12 个）：`n2v_service` / `n2v_watchdog` / `n2v_sync` / `n2v_features` / `n2v_send` /
  `n2v_handoff` / `n2v_ctx` / `n2v_comfy` / `n2v_check` / `n2v_palace` / `n2v_prefs` / `n2v_video`；
  另注册聊天框命令 **`/handoff`**（默认预览，`/handoff run` 才交接；复用 `n2v_handoff` 同一套逻辑），
  以及给 composer「⇄ 交接」按钮用的同源路由 **`POST /n2v/handoff`**（body `{action, sessionId?}`，同样复用工具逻辑）。
  **管理器自动拉起**（2026-10-26，用户原话「n2v的工具管理器不会自动拉起」）：**`POST|GET /n2v/manager/ensure`**
  —— 8890 没在听就先 `kit.mjs start manager`（WMI 启动，脱离 DSH job object，DSH 退出后管理器仍在），
  等端口就绪再回 `{ok, up, started, out}`；并发请求共用同一个 job（不会拉起一堆）。浏览器侧由
  `plugin-tools-ui` 的面板轮询失败时调用 + 打开 Web UI 时顺手调用，见下节。
  安全约束：
  `n2v_service` 拒绝 `stop manager` 与 `start all`；`n2v_sync` 默认只读，run 必须显式方向；
  `n2v_watchdog target=watchdog` 只续跑、`comfywatch` 只自愈 ComfyUI/工坊、`all` 才会都启动；
  `n2v_handoff` 的 `preview` 零副作用、`run` 才会真换代（会拉起新会话开干）；**不给 `project` 时走通用会话模式**
  （任意会话可用：按同 cwd 建新一代、旧会话改名存档；n2v 项目的绑定会话会被拦下并提示改用项目模式，防绑定漂移）；
  `n2v_send` 的 `project=` 按绑定表发当前代（旧代在干活时报告只走它）；
  `n2v_palace` 经 manager 8890：`check` 专抓"改了分册没重建索引"（宫殿 vs 源文件双份漂移），`rebuild` 才写索引；
  `n2v_prefs` 的 `add` 一次写全新真源 + 镜像 `user-profile.md` + 重建 `prefs-inject.md`（防三处只改一个）。
  `n2v_video` 的**转写可信度**：B 站官方/AI 字幕先验覆盖度（末段 ≥80% 时长、段数 ≥ 时长/60），不可信自动回退 whisper；
  1080p 走 **headless Edge + CDP 9223 登录 profile**（匿名只有 480p 且无字幕）；抓帧带时间码、多帧自动拼网格图。
  `n2v_check` 跑项目门禁后**顺带核**宫殿索引与偏好注入新鲜度，把双份漂移纳入交付门禁。

## 侧栏 UI 插件：`plugin-tools-ui`

- 源：`D:\dsh\n2v-kit\plugin-tools-ui\`（`client.js` 注册两个 `sidebar.panellist` 入口：
  `tool-manager` 工具管理器、`skill-palace` 技能宫殿；两个 `main` 面板都是原生 React，
  使用 DSH 主题 token，不再 iframe）。
- 部署：`C:\Users\Administrator\.dsh\profiles\web\node_modules\@local\n2v-tools-ui\`。
- 挂载：`packages/n2v-kit/cordis.patch.yml` 的 `insert` 列表里 `id: n2v-tools-ui`（bundle 内行）。
- 数据：管理器走 `127.0.0.1:8890/api/*`（已加 CORS `http://127.0.0.1:3080`）；
  **8890 不再需要人肉起飞**（2026-10-26）：面板轮询失败 → 自动 `POST /n2v/manager/ensure` 让宿主拉起，
  错误条上有「立即拉起」按钮；打开 Web UI 时也会先 ensure 一次（管理器在跑就只是一次端口探测）。
  客户端 15s 冷却 + 单飞，避免 5s 轮询或多标签页把管理器拉成一堆。
  技能宫殿走 `/api/palace`、`/api/palace/route`、`/api/palace/room|slot|search|check|rebuild`、
  `/api/palace/preferences`（GET/POST）与 `/preferences/review|confirm|inject`；
  偏好真源 = `output/experience/prefs/user/pref-*.md`，注入文件 = `output/experience/prefs-inject.md`。
- 命令：`node kit.mjs ui-plugin status|check|sync --go`（hash 校验 + 复制 + 补 patch 行）。
- 例外：`plugin_manager install_bundle` 因 profile 依赖 `@dsh-ops/bash-win32-x64@0.2.1`
  在镜像源缺失/网络超时而失败，所以这里走本地安装；升/重装 profile 后重跑 `ui-plugin sync`。
- 热载边界（2026-10-26 实测）：**host 半边**（`index.js` / `index-vN.js`，以及组合行版本号）改完要重启 DSH
  （旧 Cordis 行不重新 import 同一路径；实测改 bundle/覆盖行也不当场重载）——所以要"换文件名 + 重启"。
  **client 半边（`client.js`）例外**：`dsh-client-modules` 由 HMR 盯 artifact 元数据，mtime/size 一变就重新打包并广播新 rev。
  验证方法：`curl -N http://127.0.0.1:3080/plugins/events` 看 graph 里该包的 `rev`，再抓
  `http://127.0.0.1:3080/plugins/??<包名>/client.js&rev=<rev>` 直接读产物（本次就是这么确认新面板已上线的）⇒ 刷新页面即可，不必重启。
  旧包 `plugin-tool-manager`（iframe 版）已被本包替换，保留源码作回滚。



# 分册 · 确认面板（会话隔离机制）（script-to-video）

> ## 🚩 什么时候**必须**读我：要提交/改确认面板 / 动面板插件代码 / 排面板样式
> **怎么保证不靠记性**：跑 `node <项目>/_skill-for.mjs confirm-panel`
> 本场景相关门禁：（改面板插件后须重启 DSH + 编译校验）
> ⚠️ 本册是从 `SKILL.md` **逐字搬运**的（不重写）；原版全文在同目录 `archive/SKILL-full-*.md`。

---

## 确认面板（confirm_submit，会话隔离）

分步确认用的**会话隔离确认面板**。2026-08-19 起为 v20，2026-08 v21（v17 两层架构 + 文本/视频可视化升级）：

- **host 层 = 静态插件（重启长效，无需恢复）**：`confirm_submit` 工具、`/confirm3` 页面/API/图片路由由部署组合里的静态插件 `@dsh-local/confirm-panel` 随 DSH 启动自动挂载（组合：`profiles/web/cordis.patch.yml` 行 `confirm-panel-host`；代码：`profiles/node_modules/@dsh-local/confirm-panel/`）——**任何会话/任何预设**重启后直接可用。
- **客户端 composer 面板 = 静态客户端插件（v21 起持久化，重启不丢、无需恢复）**：挂在 `conversation.input.dock`（id=`confirm-panel-v18`），由组合行 `confirm-panel-client`（`profiles/web/cordis.patch.yml`，包 `profiles/node_modules/@dsh-local/confirm-panel-client/`）随 `window.__DSH_BOOT__` 启动自动加载（`/plugins/@dsh-local/confirm-panel-client/client.js`）——**任何会话/任何预设/任何重启都自动有面板**，不再需要 cordis_define/cordis_run 恢复（旧动态恢复流程作废，存档 `_confirm-plugin-v21.json` 备用）。⚠️ 静态客户端无沙箱：面板直接 `fetch('/confirm3/api')` 读写状态（GET 全量 / POST action=`item`|`comment`|`presence`|`hidden`）；改面板代码后只需重启 DSH。
- **工具**：`confirm_submit(title, question, items=[{id,label,text?,image?}], stage?)`——提交确认产物到**当前对话自己的列表**（按 sessionId 分桶），其他对话看不到。**`text` 可选正文**：剧本/分镜表/提示词全文等文本项**务必带上**，大面板直接展示正文（可展开全文），纯 label 文本项在面板上几乎看不到内容；**`image` 可选文件路径**：图片（png/jpg/webp/gif），也支持**视频 mp4/webm/mov 与音频 mp3/m4a/wav**（面板自动渲染 `<video>/<audio>` 控件预览，用于视频镜头/成片确认）；`stage`（环节：剧本/分镜/角色/首尾帧/视频/配音字幕/成片/其他）缺省按标题关键词自动归类。
- **逐项确认（重要）**：面板/大界面是**每项独立确认**——每项有独立的 ✅通过/❌不通过 按钮，点击**立即保存**；未确认的项显示「⏳ 未确认」，没有整组确认按钮；一组内**全部项确认后自动完成**：全过=approve、任一不过=reject。agent 读结果看每项 `ok`/`comment`/`decided`，状态离开 pending 才算确认完。
- **返回**：`{ ok, confirmId, sessionId, mode, note, pending }`——`mode` 为本会话用户状态：`active`=需等确认（确认前暂停推进）；`away/asleep`=用户不在，可免确认继续。
- **浏览器大界面**：`http://127.0.0.1:3080/confirm3`——**按环节分组**的大页面（每个环节一个区块，跨会话确认按环节归集，会话标签标注），逐项确认 + 逐项意见，自动刷新；composer 面板标题栏有「🖥 大面板」按键直接打开。**v21 可视化**：带 `text` 的文本项渲染为**通栏富文本卡片**（pre-wrap 正文块，超长折叠 + 「▾ 展开全文/▴ 收起」，展开状态跨刷新记忆）；`image` 传视频/音频时渲染**播放控件**（视频带黑底居中、最大 640px 宽、340px 高，object-fit contain）；媒体项显示文件名小字提示，加载失败自动隐藏；**播放中的视频/音频暂停自动刷新**（避免 5s 轮询打断播放）。图片项保持**一行两张占满宽度**；**输入意见时自动暂停 5s 刷新**（activeElement 带 data-comment 时跳过本轮，失焦恢复，不丢字）。
- **面板交互**：只显示待确认项（pending）；「📚 历史记录 (N) ▸」默认折叠可展开；「▾ 收起/▸ 展开」可整面板折叠成一行；「🔔 在线/🚪 出门/😴 睡觉」切换用户状态（非在线显示免确认提示）。
- **持久化**：`D:\dsh\output\confirm-state.json`（按 sessionId 分桶，跨重启保留）。
- **⚠️ 面板样式规则（v20/v21，重要）**：只使用 DSH 真实主题 token `--dsw-alias-*`（bg-base/layer-1/layer-2/overlay、border-l1/l2、brand-primary、label-primary/secondary、state-success/error/warn-primary；用 `cordis_inspect_query client Theme listTokens` 查）；**禁用** `var(--text-1)`/`var(--border-2)`/`var(--bg-2)`/`var(--success-7)` 等旧抄变量（在 GUI 里 undefined → 落到硬编码 #333/#444 黑框，劣质）；边框/背景 fallback 用柔和半透明 rgba（`rgba(128,128,128,0.35)` 级别），`fontFamily:'inherit'` 继承 DSH 字体。
- **⚠️ 大界面页面 bug 历史（2026-08-19 已修，重要机制）**：静态插件 PAGE_HTML 是 **Node 模板字符串**，内嵌 `<script>` 的 JS 里**任何转义引号（`\'`/`\"`）都会被模板求值变成裸引号**（`\'` → `'`），导致浏览器收到的 JS 字符串边界被破坏、整个 script 语法错误、页面空白。两层坑：① 转义引号求值后成裸引号（`onclick=\'...` → `onclick='...` 提前截断字符串）；② 验证必须**对模板求值后的 HTML 编译**（`eval('`' + raw + '`')` 再提取 script 用 vm.Script），只编译模板源码会漏检（`\'` 在源码里是合法转义）。**正确做法：内嵌 JS 彻底不写转义引号**——按钮事件用**事件委托 + `data-*` 属性**（`data-act="item" data-sid="..." data-ok="1"` + `document.addEventListener("click", …)` 从 dataset 读参数调 saveItem/postSession；textarea 意见用 `data-comment` + input 委托）。JS 字符串统一单引号、HTML 属性双引号、属性值不含引号（sid 先 `safe()` 去引号）。**v21 新坑（同类机制）：内嵌 JS 同样禁止出现反斜杠**——模板求值会把 `\.`/`\\` 等变成裸转义破坏 JS（如 `/\.png$/` 正则、`'\\'` 字符串都会坏）——反斜杠一律用免转义写法（`String.fromCharCode(92)`、`lastIndexOf('.')` 取扩展名、`lastIndexOf('/')` 取 basename）。改完必须：`node --check` + 模板求值后编译（`verify-page-html.cjs`）+ ⚠️ 静态插件改动需重启 DSH，重启后抓 `/confirm3` 页面再编译确认一次。
- **⚠️ 旧版**：`confirm_show`/confir-2（全局共享、v15 网页页有脚本 bug）已废弃，重启后消失；一律用 `confirm_submit`。

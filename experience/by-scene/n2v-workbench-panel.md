# 分册 · 工作台 · 确认面板（novel-to-video）

> ## 🚩 什么时候**必须**读我：要建/重建工作台 / 改确认面板 / 出现"点了不通过意见就没了"或"产物没进项目"时
> **怎么保证不靠记性**：跑 `node <项目>/_exp-for.mjs n2v-workbench-panel`
> 本场景相关门禁：`_chk-status-fresh.mjs`（页面与文件不一致＝以文件为准并重建）
> 规则来源：从 `n2v-experience.md` 拆出（2026-10-07 gen30，逐字搬运）（本册含 3 条场景；压缩前全文在 `n2v-experience-full-20261007.md`，可 grep，别删）

---
## 场景：工作台重建与反馈路由（工具经验）
- 2026-09-10 / 工具实测（CDP 验证通过）
- 现象：workbench.html 由 project.json+目录扫描生成；段落 id 是用户意见的稳定定位锚
- 对策：init-project.mjs 建骨架 → 每里程碑 `node _workbench/build-workbench.mjs .` 重建 → 页面与文件不一致以文件为准；段落 id 格式 `EP01 P012` 跨修订稳定
- 效果：骨架/渲染/逐段交互/搜索全部验证通过
- 复用点：阶段 6；新会话验证"工作台最新"三步：文件在不在→build 一次→浏览器打开

## 场景：工作台/启动器确认面板「点了不通过，意见就没了」（2026-09-10 三修·根因定位）
- 现象：在工作台资产矩阵 ❌ 退回并写意见后，面板里看不到这条意见；且每次就地确认都整页刷新跳回总览，用着卡手
- **根因（真 bug）**：DSH host 插件 `/confirm3/api` GET 返回的 `sessions` 是**数组** `[{sessionId,presence,confirms}]`，而启动器/工作台前端按**对象**遍历 `Object.keys(sessions)` → 拿到的是数组下标（"0","27"…）当作 sessionId；POST 提交时 `sessionId="27"` → host 用 `touch()` 新建了一个垃圾桶、在桶里找不到该确认项 → **静默无操作但返回 ok:true**（前端还显示"已提交"）；同时 confirm-state.json 里堆积 `"0"/"16"/"27"/"session-none"` 等空桶
- 对策（三层）：
  ① 服务端反代归一化：`/confirm3/api` GET 一律把 sessions 转成 `{真实sessionId: 会话}` 映射（兼容数组/对象两种入参），前端与 POST 都用真 id
  ② 前端兼容：`cfSessMap()` 同样归一化；顺手清理历史垃圾桶（下标键 + session-none，且仅有 0 条确认时才删）
  ③ **提交后回读自检** `cfVerifySaved()`：1.5s 后重新拉 `/confirm3/api`，核对 `decided=true` 且 `comment` 一致；不一致就在面板顶部弹红条——从此"看起来成功其实被丢"不可能再悄悄发生
- 配套交互修复：
  • **就地确认不整页刷新**：资产格/段落 ✅❌ 改为就地改写该行 DOM（原来 `location.reload()` → 跳回总览丢位置）；已确认工作台与启动器里 `location.reload` 归零
  • **🆕 刚提交标记**：提交成功的项写 `n2v-just`（localStorage，30 分钟），该组即使已确认完也留在最上面展开显示"你的意见"；会话级同样豁免折叠（否则"最后一项确认完 → 整个会话被折叠 → 意见像丢了"）
  • 启动器「我的意见」汇总跨会话可搜索，是权威兜底
- 同步（两地一份数据）：工作台 `/api/review`、`/api/review-episode` 在写 manifest/review.json 之外，再往该**项目绑定会话**的 confirm-state 追加 `🖥 工作台就地确认 · <书名>` 组（item: label=`角色 · 服装/格位`，comment=意见，decided=true）→ 面板/我的意见/历史都能看到
- ⚠️ 写 confirm-state.json 只能**无 BOM** 原子写（临时文件+rename）：host 用 `JSON.parse` 读，PowerShell `Set-Content -Encoding UTF8` 带 BOM 会让整个面板读空
- 自检脚本：`tools/verify-inplace.mjs`（CDP 无头 Edge，验证：不刷新 / 意见留存 / 🆕 标记 / 服务端落库 / 面板同步），跑法见 SKILL 附录
- 复用点：**前端把"接口形状"当契约时，先断言形状**（`Array.isArray`）；凡"提交成功"必须回读校验；就地确认一律不 reload

## 场景：就地确认里没有"生成的首帧"（2026-09-10 四修）
- 现象：用户在工作台就地确认里找不到已生成的首帧
- 查因：① 生成的首帧只落在 ComfyUI 输出目录 `D:\dsh\output\comfy\ep01-p005-first-test_00001_.png`，**没进项目** `frames/`（项目 frames/ 为 0 文件）；② 工作台模板从来没有"帧"视图——只有角色/场景/道具矩阵 + 分集，首帧确认只能去 DSH 大面板，位置不"就地"
- 对策（三处一起改）：
  ① `build-workbench.mjs` 新增 `scanFrames(root)`：扫 `frames/**` 图片（含子目录），按「集/镜头」分组，产出 `{rel,ep,name,kind(首帧/尾帧),url,size,mtime,ok,comment}`（读 `frames/review.json` 回填确认状态），挂到 `DATA.frames`
  ② 模板新增「🎬 首尾帧 (N)」侧栏页 `renderFrames()`：按集分组的卡片网格（缩略图可点开放大 + 状态徽标 + 意见框 + ✅/❌），点完**就地标记不跳页**（与资产格同一纪律）
  ③ 服务端新增 `POST /api/review-frame {name,file,ok,comment}`：写 `frames/review.json` + `assets/review-log.md` + 同步进确认面板（组 `🖥 工作台首尾帧确认 · <书名>`，**阶段=首尾帧**，item 带图片绝对路径）
- 命名/落盘纪律（写进 SKILL 7.2）：出图完成**立刻**把首尾帧复制到 `<项目>/frames/<集号>/<镜头>-first.png|-last.png`，不许留在 ComfyUI 输出目录
- 实测：侧栏入口出现；卡片图 1216×672 正常加载；❌ 就地标记不跳页；`review.json` 落库；面板同步（阶段=首尾帧+图）；无 JS 报错
- 复用点：**"产物在不在项目里"要和"界面有没有这个环节"成对检查**——生成了却没落盘、落盘了却没视图，用户看到的都是"没有首帧"

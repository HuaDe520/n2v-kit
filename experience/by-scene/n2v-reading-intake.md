# 分册 · 读书 · 导入 · 连载策略（novel-to-video）

> ## 🚩 什么时候**必须**读我：要导入正文 / 抓番茄 / 判断连载还是完结 / 处理"只有 170 字残章"时
> **怎么保证不靠记性**：跑 `node <项目>/_exp-for.mjs n2v-reading-intake`
> 本场景相关门禁：`_chk-n2v-spec.mjs`（阶段 1 建档段）
> 规则来源：从 `n2v-experience.md` 拆出（2026-10-07 gen30，逐字搬运）（本册含 4 条场景；压缩前全文在 `n2v-experience-full-20261007.md`，可 grep，别删）

---
## 场景：完结 vs 连载读取（策略骨架）
- 2026-09-10 / 设计定稿
- 现象：连载书若按完结书"一次建档再改编"会反复返工（作者新章改设定/回收伏笔会波及已排集）
- 对策：完结=全书骨架一次成型；连载=存量首读 + 新章增量协议（速读卡回填→哨兵号更新→波及集检查→规划重估），护栏=规划不越过"最新章-N"
- 效果：待项目实测（首跑后回填甜点 N 值与增量批耗时）
- 复用点：阶段 1.1-b；交接单交接重点必须带哨兵号

## 场景：番茄正文自动爬取（2026-09-10 实测通过）
- 现象：番茄网页正文是 PUA 字体密文（区间 0xE3E8 起两套 mode），直接抓是乱码；正文接口 `/api/reader/full?itemId=<章id>` 带 a_bogus 签名无法外部构造
- 对策（工具 `tools/crawl-novel.mjs`，实测 351 章书连抓 2 章 100% 还原）：
  ① CDP 复用 Edge（无痕即可抓免费书），打开阅读页让页面**自己发签名请求**，用 Network 域捕获 directory/detail（拿全书 allItemIds 章序）与 reader/full（拿 chapterData.title/content/nextItemId/needPay）
  ② 密文还原用**固定码表**（`fanqie-charset.json`，移植自 ckenkuo/fanqie-cdp-downloader MIT 项目；两 mode 各试取残留少者）——不要试图解析每章随机 woff2 字体（cmap 只含 PUA、无明文通道）
  ③ 断点续爬=已抓 itemId 跳过；付费锁定章 needPay 停止；章间 0.4-1s 随机延时
- 效果：成功（免费书免登录；还原率 100%，残留 0）
- 复用点：阶段 1.1 自动导入；连载增量=重跑同命令；码表残留>5% 警告时更新码表
- 反哺技能：SKILL 阶段 1.1/自带工具表已收录（2026-09-10）

## 场景：番茄搜书接口（2026-09-10 实测，工作台 Launcher 内置）
- 现象：搜索接口 `/api/author/search/search_book/v1?query_word=…` 同样要 a_bogus 签名；无痕 headless 首次访问返回**空 body**（风控），书名/简介字段也走 PUA 密文
- 对策：**先暖首页种 cookie 再进搜索页**（同一 CDP 会话），捕获页面自发的签名搜索响应即成功（10 条/页，字段：book_name/book_abstract(密文)/book_id/author/category/creation_status/word_count/read_count/last_chapter_title(明文)/thumb_url 封面）；书名简介还原时**先对长文本 blob 选 mode 再统一解码**（短字段两 mode 都可能零残留会选错，如"部族荣光"→"比族荣y"）
- 效果：成功（title 还原正确；一键建+后台爬 3 章全链路通过）
- 复用点：Launcher 搜书→一键建项目；其它番茄签名接口（若现）同套路=暖cookie+CDP 捕获
- 反哺技能：SKILL 阶段 6 Launcher 描述已更新（2026-09-10）

## 场景：番茄「App免费·网页SVIP」类书正文获取（2026-09-10 高武万族 实测）
- 现象：某些番茄书 App 登录可免费读全本，但网页端（即使登录）第 11 章起只返回 ~170 字试读；爬虫无痕 profile 会把试读当全文落盘（每章 177 字半句截断、误标 ok=true，污染断点续爬与速读卡）
- 对策：
  ① **SSR 探测锁类型**（免登录）：`fetch https://fanqienovel.com/reader/<章id>` 后 grep `"isChapterLock"` 与 `"chapterWordNumber"`——lock=true 但 isPaidPublication/isPaidStory=false、needPay=0 → "登录/权益墙"而非付费墙；前 N 章 lock=false 即公开免费
  ② 网页 SVIP 权益墙的书：用户 App 开短期 SVIP（本案例 7 天 8 元）→ 同账号网页立即解锁 → crawl-novel.mjs 带 `--profile <已登录Edge用户目录>` 重跑即得完整章（177→2181 字）；SVIP 到期不影响已落盘正文
  ③ 残章清理：保留完整免费章（num<=10），删 num>10 文件与 _index 条目后重爬（序号从 written 续）
  ④ ⚠️ serve-workbench Launcher 网页「续爬」按钮 spawn 的爬虫不带 --profile（会再次抓残章）——全量抓取用自己后台命令带 --profile，勿点 Launcher 按钮
  ⑤ 探测脚本模式：`node <项目>/_probe-lock.mjs <章id>…`（读 SSR 三字段）与 `_check-login.mjs <profile> <章id>`（CDP 查登录态+正文长度+SVIP 横幅）已沉淀为本会话可复用脚本
- 效果：SVIP 开通后 ch-0011 恢复 2181 字全文，1046 章全量续爬中
- 复用点：任何番茄书开工前先 SSR 探测第 1/11 章锁状态；登录墙书一律 --profile 复用；无痕 profile 只适合纯免费书
- 反哺技能：SKILL 阶段 1.1 补充——爬虫报"字数 ~170 且半句截断"=登录/权益墙信号，勿当正常

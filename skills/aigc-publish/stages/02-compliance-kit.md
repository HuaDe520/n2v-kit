# 分册 · 合规四件套（aigc-publish）

> ## 🚩 什么时候**必须**读我：一集要交付 / 门禁红了不知道怎么改 / 要过审前自查 / 要加新门禁
> **怎么保证不靠记性**：跑 `node <项目>/_skill-for.mjs compliance-kit`
> 本场景相关门禁：`_chk-font-license.mjs` ｜ `_chk-ai-label.mjs` ｜ `_chk-rights-chain.mjs` ｜ `_mk-asset-ledger.mjs --check`

---

## 0. 四件套是什么、为什么是这四件

它们只回答一个问题：**"这东西能不能合法发出去？"** —— 不碰创作，只堵四个真实存在的漏洞：

| # | 门禁 | 堵什么 | 依据 |
|---|---|---|---|
| ① | `_chk-font-license.mjs` | **字体**：系统字体（微软雅黑/黑体/宋体/等线）的许可**只限系统内使用**，渲染进成片属超出许可 | 国内字体索赔是经典标的（"一个字赔上万"） |
| ② | `_chk-ai-label.mjs` | **AI 标识**：显式（画面）＋ 隐式（元数据） | B站协议 **5.7** ＋ 公约「请添加【含AI生成内容】」＋《标识办法》2025-09-01 |
| ③ | `_chk-rights-chain.mjs` | **授权链/备案**：来源不清、权利缺项、独家冲突、未备案 | B站协议 **4.2** ＋ 2026-04-01 先备案后上线 |
| ④ | `_mk-asset-ledger.mjs --check` | **素材来源**：参考图/垫图/BGM/音效/风格图**每一项都可能另有权利人** | 肖像权（民法典 1018-/1023 声音参照）＋ 著作权 |

> 📌 四道都**随 `chain/` 铺到项目根**，无需安装；也都能独立跑（`--json` 供脚本消费）。

---

## 1. 一次跑完（交付前必做）

```powershell
cd <项目>
node .\_chk-font-license.mjs .
node .\_chk-ai-label.mjs .
node .\_chk-rights-chain.mjs .
node .\_mk-asset-ledger.mjs . --check
```
四道全绿 ⇒ 可以进 03 册（平台事实核实）与 04 册（投稿包）。

## 2. 每道红了怎么改（**照这个改，别自己发明**）

### ① 字体红了
1. 判据：命中**黑名单**（系统字体/商业字库）才红；**未知字体只提示不判红**（本仓规则 91：误报多的门禁会被学会忽略）。
2. 改法：把路径/字体名换成**开源可商用**的：
   ```powershell
   python D:\dsh\n2v-kit\chain\_mk-fonts.py --check   # 本机静态实例在不在（4/4 应 OK）
   python D:\dsh\n2v-kit\chain\_mk-fonts.py           # 不在就重建
   ```
   映射（按**旧字体原本的字重**选，实测墨量最接近）：
   `msyh*`→`NotoSansSC-Regular` ｜ `msyhbd*`→`NotoSansSC-Bold` ｜ `simhei`→`NotoSansSC-Medium` ｜ `simsun*`→`NotoSerifSC-Regular`
3. 🔴 **换完必须渲一帧并排对比、人工看一眼**（本仓硬规则 77 的同族）。
   **踩过的坑**：`NotoSansSC-VF.ttf` 的**默认实例是 `Thin`**（墨量仅旧字重的 44%）——
   "只换路径"会让全库文字变最细体，而**门禁当时是绿的**。所以**必须用静态实例**，不是 VF。

### ② AI 标识红了
1. **隐式标识**（元数据，可机检）：
   ```powershell
   ffmpeg -i in.mp4 -c copy -metadata comment="含AI生成内容" -metadata description="本片含AI生成内容" out.mp4
   ```
   ⇒ 交付用 `out.mp4`。**只写在文案里不算隐式标识。**
2. **显式标识**（画面）：项目根放 `ai-label.json`（门禁会查），最少写：
   ```json
   { "explicit": { "enabled": true, "text": "含AI生成内容", "corner": "upper-right", "since": "2026-10" },
     "implicit": { "metadata_fields": ["comment", "description"] }, "platforms": ["bilibili"] }
   ```
3. ⚠️ **门禁明说它管不了"标识是否真画进画面"** ⇒ 交付前**人工打开看**（显著、可读、不挡剧情）。
   **门禁绿 ≠ 标识做全了。**
4. 文本用 **`含AI生成内容`**（B站公约的确切写法），别自创"AI制作"之类。

### ③ 授权链红了
- 缺 `rights.json` ⇒ `node .\_chk-rights-chain.mjs --template` 拿骨架（详见 01 册）；
- 公版年限不足 ⇒ 换书或补 `death_year`（**门禁会算**）；
- 独家冲突 ⇒ 改 `exclusive` 或改 `first_release_platform`（**同一部作品不能两边都许**）；
- 未备案 ⇒ 见 05 册（走"<100 万 → 平台自审后报省级备案"最轻路径）。

### ④ 素材台账红了
```powershell
node .\_mk-asset-ledger.mjs .          # 生成/刷新（按路径合并，已填内容不覆盖）
# 打开 assets-ledger.json 给每条补 source / license
node .\_mk-asset-ledger.mjs . --check  # 必须为 0
```
- 默认只扫**输入类目录**（assets/refs/pose-refs/identity/style/bgm/audio/music/fonts）——那才是来源风险面；
- 参考值：`source` = 自摄/自绘/公开素材站(写站名与链接)/作者授权/AI生成/**不确定(＝先别用)**；
  `license` = CC0/OFL/已购授权/自有/**待核(＝先别用)**；
- 🔴 **真人照片**：作参考图/垫图生成动漫角色，**只要可识别就是肖像风险** ⇒ 在 `note` 写明来源与授权。

---

## 3. 加新门禁时的纪律（**照本仓已有的做法**，别自创）

1. **判据写在脚本头注释里**（为什么 / 判据 / 用法 / 已知坑）；
2. **入选判据只有一条**：命中一次必须阻止一个「昂贵且不可逆」的动作；
3. 🔴 **建完必须拿"已知坏样本"反测一次**，且坏样本要包含**对手**（工具自己的调用环境），
   不能只包含"良性失败"—— 不做反测 = 只是"会亮绿的门禁"；
4. **误报多的门禁会被学会忽略 ＝ 等于没有**（规则 91）：宁可**未知只提示**，也别天天假红；
   排除项要**在注释里写清为什么**（如：浏览器扩展包的 CSS 字体栈不是我们的产物、
   `_fonttest/` 故意引旧字体作基线、备份目录故意含旧字体）；
5. 接入：`chain/MANIFEST.txt` 登记 + 在**对应分册头部的「本场景相关门禁」行**列出
   （否则没人知道它该在什么时候跑）。

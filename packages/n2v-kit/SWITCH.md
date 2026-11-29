# 切换：从"裸目录"切到 bundle（**四段，别跳**）

> **2026-10-19 已完成**：5 行（ask/cost/confirm host/client/tools-ui）全部在 `@dsh-local/n2v-kit`
> bundle 内；profile patch 不再单独挂载。本文件保留为当时的迁移/回滚记录。
> 日常开关请用工具管理器「插件与门控」或 `config/features.json`。

> ⚠️ 这一步**改的是活 profile**（`C:\Users\Administrator\.dsh\profiles\web\`），
> 会影响正在跑的 DSH Web 的**确认面板 / 省 token 门控 / 问询门控**。
> 所以：**先快照 → 再切 → 再验 → 不行就回滚**。全程约 5 分钟。

---

## 0. 前置快照（**必做，30 秒**）

```powershell
Copy-Item "C:\Users\Administrator\.dsh\profiles\web\cordis.patch.yml" `
          "C:\Users\Administrator\.dsh\profiles\web\cordis.patch.yml.bak-before-n2v-kit"
```

再留一份"切换前"的插件清单（用于对比）：

```powershell
# 用 plugin_manager 的 list_bundles，把结果贴进本文件末尾的"切换记录"
```

---

## 1. 装 bundle

`plugin_manager` 的 `install_bundle` 接受一个安装 spec。用**本地路径**装（先不推 GitHub）：

```
plugin_manager action=install_bundle target="D:\dsh\n2v-kit\packages\n2v-kit"
```

装完 `list_bundles` 里应出现 `@dsh-local/n2v-kit`。

> ⚠️ **注意**：如果 `install_bundle` 只接受 npm registry 的包名而不接受本地路径，
> 退路是手工做等价的事 —— 把 `packages/n2v-kit` 整个拷进
> `C:\Users\Administrator\.dsh\profiles\web\node_modules\@dsh-local\n2v-kit\`，
> 然后在 profile 的 `cordis.patch.yml` 顶部 `insert` 里加一行 `- id: n2v-kit-bundle` / `name: '@dsh-local/n2v-kit'`
> （bundle 的 patch 会随之被加载）。**这两条路都要在"切换记录"里写明实际走了哪条。**

---

## 2. 删掉 profile patch 里的旧 4 行（**否则双挂**）

打开 `C:\Users\Administrator\.dsh\profiles\web\cordis.patch.yml`，
**注释掉或删掉**第一个 `insert:` 列表里的这 4 行（它们现在由 bundle 层提供）：

```yaml
    - id: confirm-panel-host      # ← 删
      name: '@dsh-local/confirm-panel'
    - id: confirm-panel-client    # ← 删
      name: '@dsh-local/confirm-panel-client'
    - id: cost-gate               # ← 删
      name: '@dsh-local/cost-gate/gate-v5.js'
    - id: ask-gate                # ← 删
      name: '@dsh-local/ask-gate/gate-v1.js'
```

**大段注释（第 5~22 行那些"为什么有这道门"的说明）建议保留** —— 那是有价值的设计记录。
只删/注释掉挂载行本身。

---

## 3. 验证（**四项，缺一不可**）

1. `plugin_manager list_plugins` —— 4 个 row（`confirm-panel-host` / `confirm-panel-client` / `cost-gate` / `ask-gate`）
   **都在、且 `enabled`**。
2. **确认面板还活着**：浏览器里提交一条确认项，能出现在面板里（面板是本套里最容易静默坏掉的一件）。
3. **省 token 门控还活着**：故意发一条会被 pitfall 门拦的命令（例如 `Get-Content x | ... .Count`），
   应被拦一次并给出修法。
4. **问询门控还活着**：`ask_user_question` 第一次提问应被拦一次。

> 🔴 **任一项不通过 ⇒ 立刻执行第 4 段回滚**，别在现场 debug。

---

## 4. 回滚（**30 秒**）

```powershell
Copy-Item "C:\Users\Administrator\.dsh\profiles\web\cordis.patch.yml.bak-before-n2v-kit" `
          "C:\Users\Administrator\.dsh\profiles\web\cordis.patch.yml" -Force
```

然后 `plugin_manager` 里把 `@dsh-local/n2v-kit` **disable 或 remove**。
**原始 4 个裸目录一直没被删**（本次重构只复制、不移动），所以回滚后一切照旧。

---

## 5. 为什么回滚成本是 30 秒（设计约定）

- **原目录一个字节没动**：`profiles/node_modules/@dsh-local/{ask-gate,cost-gate,confirm-panel,confirm-panel-client}`
  仍在原位，profile patch 的备份也在。
- **bundle 是"新增一层"，不是"替换"**：真正的切换动作只有"删 4 行 + 加 1 个 bundle"。
- ⇒ 因此**这一次切换可以放心试**；出问题就回滚，不会有半吊子状态。

---

## 切换记录（执行时填）

| 日期 | 执行人 | 走的哪条安装路径 | 四项验证结果 | 是否回滚 |
|---|---|---|---|---|
| | | | | |

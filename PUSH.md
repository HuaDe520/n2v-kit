# 推到 GitHub（**不需要把密钥交给任何 agent**）

> 用户 2026-10-07 说「我整个 github 密钥给你」。
> **不要那样做**：粘进对话的 token 会留在会话记录里；而且"整个密钥"如果是 PAT，就是全权限。
> 更关键的是 —— **建仓库和提交都不需要密钥，只有 `push` 需要**。
> 所以：本地仓库已经建好了（见 `git log`），推送这一步由你自己授一次权即可。

---

## 方案 A（推荐）：`gh` CLI 登录一次

```powershell
gh auth login          # 选 GitHub.com → HTTPS → 浏览器授权
gh repo create n2v-kit --private --source=. --remote=origin --push
```

`gh` 会把凭据交给系统的凭据管理器，**密钥不进对话、也不进 git 配置明文**。

## 方案 B：用 Git Credential Manager（`git` 自带）

```powershell
cd D:\dsh\n2v-kit
git remote add origin https://github.com/<你的账号>/n2v-kit.git
git push -u origin main      # 第一次会弹窗让你登录/授权
```

Windows 版 Git 自带 `credential-manager`，弹窗授权后凭据存进 Windows 凭据管理器。

## 方案 C：SSH（如果你已有 SSH key）

```powershell
git remote add origin git@github.com:<你的账号>/n2v-kit.git
git push -u origin main
```

---

## 推之前建议做的两件事

1. **确认没有敏感文件进库**：
   ```powershell
   git ls-files | Select-String -Pattern "credential|secret|token|\.env|key\.json"
   ```
   （本仓库的 `.gitignore` 已排除 `last-mount.json` / `confirm-state.json` / `*.log` / 大二进制。）

2. **确认行尾策略已生效**（本项目门禁按字节比对）：
   ```powershell
   git config --get core.autocrlf     # 应为 false
   Get-Content .gitattributes         # 应为 * -text
   ```

---

## 推到公开库之前想清楚一件事

`experience/` 里有**用户画像、读者共识、平台授权状态**这些内容（`user-profile.md`）。
如果要**公开**这个库，建议先决定：
- 把 `experience/user-profile.md` 移出（或改成 `.example` 模板），
- `experience/` 里的项目专属经验（含书名、平台链接）是否要一并清理。

**私有库没这个问题。** 本仓库默认建议先建 **private**。

# 部署侧 .bak 清理证据（2026-10 gen32 · 工单 P0-4）

生成时间：2026-10-11T10:28:52.881Z

## 为什么删得掉（可逆性证明）

这 5 份是 **部署侧**（`%USERPROFILE%\.agents\skills`）的备份。`sync.mjs` **只拷贝不删**
（全文无 `unlink`/`rmSync`/`prune`，见其 §「只报源有而副本缺/不同，不管副本多出来的」），
所以仓侧清理过后它们**永久残留**在部署侧。

删除前已逐项验证内容可追回，两条独立判据：

1. **两个 `SKILL.md.bak-20260913`**：逐行反查 —— 632 / 657 个非空行**全部**能在
   `skills/*/archive/SKILL-full-2026-09-12.md` 或现行文件里找到，**未覆盖 0 行**（0.00%）。
2. **全部 5 份**：都已作为**删除对象存在于 n2v-kit 的 git 历史**中，可按下面的 `gitPath` 取回：
   `git show <commit>:<gitPath>`（`git log --all --diff-filter=D --name-only` 可定位 commit）。

## 清单（删除前实测）

| 文件 | 字节 | sha256 | git 历史路径 |
|---|---|---|---|
| `C:\Users\Administrator\.agents\skills\novel-to-video\SKILL.md.bak-20260913` | 90408 | `f031303708e1dcd6172fbbac61f47a629f6e9f47708f1d6a8752527a936b8627` | `skills/novel-to-video/SKILL.md.bak-20260913` |
| `C:\Users\Administrator\.agents\skills\novel-to-video\templates\workbench.template.html.bak-20260913` | 49441 | `a18a95631596291e0eeedf22c705d1e728239b40d2985b2445f576745e34abe0` | `skills/novel-to-video/templates/workbench.template.html.bak-20260913` |
| `C:\Users\Administrator\.agents\skills\novel-to-video\tools\serve-workbench.mjs.bak-20260912-gen10` | 103934 | `f5d70f949fe6a89058d07eb62b0cc7f17f80f4f2dd108f9707eacafc7e4fca43` | `skills/novel-to-video/tools/serve-workbench.mjs.bak-20260912-gen10` |
| `C:\Users\Administrator\.agents\skills\novel-to-video\tools\serve-workbench.mjs.bak-20260913-gen19` | 108214 | `5ee56674e892d0199aa97b7b4cfbef665f6724eb91b28348a0e7a050c6b0d3f2` | `skills/novel-to-video/tools/serve-workbench.mjs.bak-20260913-gen19` |
| `C:\Users\Administrator\.agents\skills\script-to-video\SKILL.md.bak-20260913` | 69933 | `c3dd823c5239fc31c7bc6477b63f458138d1258e8ad2703ee303955f8b51d162` | `skills/script-to-video/SKILL.md.bak-20260913` |

## 顺带修的机制问题

`sync.mjs` 新增 `--prune`（**默认关**）：只清**镜像侧**「源没有、镜像有」的文件，
真相侧一个不碰，且命中各 target 的 `skip` 正则（`last-mount.json` / `*.bak` 等运行态文件）一律跳过。
不加 `--prune` 时行为与旧版**完全一致**。

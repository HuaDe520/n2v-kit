# 插件挂载排错备忘（2026-11-11 实录）

> 背景：user-quotes 面板连续 5 次重启都是 404。这份文档记录**为什么**，以及下次怎么一次做对。

## 结论：DSH 的行名解析走的是「profile 解析表」，不是 Node 的 node_modules

链路（源码位置）：

1. `@deepseek-ai/cordis-plugin-loader/lib/index.js:129` —— 解析只有一句
   `export default (specifier) => import.meta.resolve(specifier)`；
2. `@deepseek-ai/dsh-app-boot/lib/worker/profile-resolution-bootstrap.js:91` —— 真正生效的是它构建的
   `entries: new Map(resolution.entries.map(entry => [entry.name, {...}]))`；
3. 这张表的来源是 **profile 的 `package.json` 依赖**（install_bundle 写的那份），不是目录里有没有软链。

⇒ `@dsh-local/xxx` 能不能用，取决于 xxx 是否作为依赖登记在 `%DSH_HOME%/profiles/web/package.json`。
**未登记的名字会被静默跳过**：没有报错、没有日志、工具不出现、路由 404。

## 这次踩过的四个假判据（别再重复）

| 假判据 | 为什么错 |
|---|---|
| `node -e "import('@dsh-local/...')"` 成功 | 走的是 Node 默认解析，**绕过** DSH 解析表；成功不代表运行时能加载 |
| `node_modules/@dsh-local/xxx` 软链存在 | 软链只是 pnpm 的中间产物；`package.json` 里没依赖照样不登记 |
| 改了 `packages/n2v-kit/cordis.patch.yml` | 在线配置只读 profile 的 `cordis.patch.yml`；bundle 补丁不进运行时 |
| `apply()` 里写 `mount.json` 做证据 | `selftest` 的 fake ctx 也会调 `apply()`，标记被污染（本次真的被污染过一次） |

## 一次做对的顺序

1. 插件包要有 `package.json`：`main`/`exports`（host）、`exports['./client']` + `dsh.client`（Web 面板）；
2. **用 `plugin_manager install_bundle` 安装**，让它做两件事：写 profile 依赖、写 patch 行；
   - 若失败于 `ERR_PNPM_IGNORED_BUILDS`（例：dsh-purge 的安装脚本未批准），**它不会写 `package.json`**，
     必须人工补齐依赖后重来；
3. 确认 `%DSH_HOME%/profiles/web/package.json` 的 `dependencies` 里有 `"@dsh-local/<name>": "link:<绝对路径>"`；
4. 确认 profile 的 `cordis.patch.yml` 有行，且行名与依赖名一致（包根即可）；
5. 重启后 `node plugins/user-quotes/verify.mjs`：路由 / 入口 / 台账 / 门禁 / 自测五项一把过。

## 当前这次的具体状态（2026-11-11 01:47）

- 已补：`dependencies["@dsh-local/user-quotes"] = "link:D:/dsh/n2v-kit/plugins/user-quotes"`；
- 已补：profile 补丁两行（`@dsh-local/user-quotes/index.js`、`@dsh-local/user-quotes`）；
- 未验证：需一次重启让解析表重建（运行中进程 PID 23164 是 01:41 起的，早于补依赖）。
- 若重启仍 404：读 profile-resolution 的持久化条目确认是否含该键；仍无则重跑 `install_bundle`
  （需先处理 dsh-purge 的构建脚本审批）。

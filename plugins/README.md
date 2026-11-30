# plugins/ · 历史快照（重构前）

本目录是 **2026-10-18 bundle 化之前的裸插件镜像**，千源是
`~/.dsh/profiles/node_modules/@dsh-local/*` 的原样拷贝。

- **只作回滚参考，不再更新**（这里的 `n2v-tools` 停在 `index-v15`）；
- **权威版本在 [`packages/n2v-kit/plugins/`](../packages/n2v-kit/plugins)**，当前生效的是
  `n2v-tools/index-v18.js`；
- 要改插件请改 `packages/n2v-kit/plugins/...`，然后跑 `install.ps1`（junction 挂载，改一处即生效）。

保留它的理由：README §配套插件的管理 里写明「原始裸目录一直没被删，切换随时可退」。

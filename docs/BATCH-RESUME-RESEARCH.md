# 续跑标准调研（2026-10-19，子代理只读）

> 结论：**旧的“队列空 3 分钟就重启”不安全**。已拆分续跑/ComfyUI 自愈，并加“驱动进程存活 + 重启预算/退避 + paused/noRestart + 通知重试”。
> 仍未做：驱动写 `_state/<key>.driver.json` 心跳（需要改各个批次驱动，下一步）。

## 1. 旧行为（watch-batches.mjs 385 行版）

- 单实例锁 `:41-60`；自愈块 5 次 Comfy 失败拉起、3 次 8899 失败拉起。
- 扫描项目只看 `D:\dsh\n2v-projects\*\_batches.json`（当前只有 1 个注册项目；聊斋有 20 个 `_batch-*.json` 但无 `_batches.json` ⇒ 不可见）。
- 完成 = 产物存在（前缀+扩展名+≥10KB）；`safeCopy` 处理未写完文件。
- 死亡判据 = **全局** `idleRounds`（队列空 3 分钟）；重启是 detached spawn，**不看退出码**。

## 2. 为什么旧标准会错

1. 驱动可能活着但不可见：`_lllite-inpaint.mjs` 轮询 `/history` 最长 90 分钟；`_vid-batch.mjs` 等 8899 最长 `VID_TIMEOUT_S=7200`。ComfyUI 重启丢 `/history` 后，驱动空等 2h，旧看门狗每 3–4 分钟重启一次 → 最多约 40 次重复烧 GPU。
2. 8899 预提交阶段也“队列空”。
3. 全局队列：别的项目在渲染时，死驱动永远不会被重启。
4. 驱动自身 retry sleep（20s × VID_RETRY）可能超过 3 分钟。
5. 没有重启预算：preflight 永远失败的批次每 3 分钟重生，12h 约 180 次。
6. `p005v7last` 这种只收集任务被误重启。
7. 完成通知失败时仍 `break`，交接丢失。

## 3. 已落地（2026-10-19）

`watch-batches.mjs`：
- `HEAL` 默认由 kit 传 `--no-heal` ⇒ 只续跑，不拉 ComfyUI/8899。
- `RESUME=0` 观察模式（只看不重启）。
- `driverAlive()`：PowerShell 一次取所有 node 进程 CommandLine，按批次文件名匹配（15s 缓存，失败 **fail-open 按活着**）。
- 重启条件：有剩余 ∧ 非 `collectOnly/noRestart` ∧ 驱动不在 ∧ ComfyUI 在线 ∧ 预算/冷却允许。
- 预算：`MAX_RESTARTS=3` / 6h，退避 5/15/45 分钟，状态落 `_watch-batches-restarts.json`；超预算只通知一次人工。
- `_batches.json` 支持 `"paused": true`；任务支持 `collectOnly`/`noRestart`。
- 完成通知失败不再退出，保留 pending 下轮重试。
- 状态文件增加 `mode{heal,resume}`、每任务 `driverAlive/attempts/nextAt`。
- 共享 `_comfy-start.lock`（3 分钟冷却），避免快捷方式/看护/续跑同时拉起 ComfyUI。

`watch-services.mjs`（新，comfywatch）：
- 只做 ComfyUI/8899 自愈，不扫批次；独立锁 `_watch-services.lock`，EPERM 视为活着，不抢运行中的实例。
- 与续跑共享 `_comfy-start.lock`。

`kit.mjs`：
- `watchdog` → `watch-batches.mjs --no-heal`；
- `comfywatch` → `watch-services.mjs`；`monitor` 不变；`status` 显示 7 个服务。

## 4. 仍建议的下一步

1. **驱动心跳**：`_vid-batch/_lllite/_stv-img-batch` 每 15–20s 写 `_state/<key>.driver.json`（pid/runId/phase/job/updatedAt）；看门狗用 pid+心跳替代进程表命令行检查，更稳。
2. **per-job sidecar** `{state,promptId,ts}` + `/history` 里 promptId 仍存在 ⇒ 算 working；解决 ComfyUI 重启丢 history 的误判。
3. status 暴露到工作台/管理器（现在只有 agent 通知）。
4. 把 `聊斋志异` 的 20 个 `_batch-*.json` 注册进 `_batches.json`（或明确不注册，避免“看着有批次但看门狗不管”）。
5. 交接：通知加 `notifyPending:true` 与重试计数落盘，跨重启不丢。

## 5. 风险

- 进程检查依赖 PowerShell/WMI；失败时 fail-open 会少重启，不会重复烧 GPU（刻意取舍）。
- 重启预算可能让真正需要第 4 次重启的批次停住 → 会通知人工，不会静默。
- ComfyUI 不在时续跑只等待，不擅自拉起；要恢复服务用 `comfywatch` 或手动 `kit.mjs start comfy`。

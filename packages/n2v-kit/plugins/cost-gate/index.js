// @dsh-local/cost-gate —— 入口（**薄壳**）
//
// 真正的实现是 `gate-v5.js`（当前组合行 `@dsh-local/cost-gate/gate-v5.js` 直接指向它）。
// 本文件只做转发，保持"包子路径/主入口"两条路都能用。
//
// 2026-10-18 统一整理：入口从 v4 改为 v5；v4 已退役到 `n2v-kit/_legacy/plugins/`。
// ⚠️ 改代码请改 `gate-v5.js`（组合行指的就是它），不要再新增 vN 副本。
export { default } from './gate-v5.js'

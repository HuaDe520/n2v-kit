// @dsh-local/n2v-kit 根入口。
//
// 本 bundle 的实际内容在 cordis.patch.yml 里 —— 它以**文件级路径**挂 4 个子插件：
//   plugins/confirm-panel/index.js          确认面板静态 host
//   plugins/confirm-panel-client/index.js   确认面板静态客户端
//   plugins/cost-gate/gate-v5.js            省 token 门控
//   plugins/ask-gate/gate-v1.js             问询门控
//
// 根行**故意不挂载**（原 profile 里也没有根行）。这里导出的是一个什么都不做的合法
// cordis 插件，纯粹为了让 package.json 的 main/exports 有一个真文件指向，避免解析器报错。
export const name = 'n2v-kit-root'
export function apply() {
  // intentionally empty — see cordis.patch.yml
}
export default { name, apply }

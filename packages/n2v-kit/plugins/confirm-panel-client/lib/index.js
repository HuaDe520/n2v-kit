// 确认面板 v21 静态客户端 — node 半边（纯 UI 插件，无 host 行为）
// 浏览器半边经 package.json 的 dsh.client 声明 + exports["./client"] 提供，
// 由 dsh-client-modules 在 /plugins/<id>/client.js 伺服、浏览器启动自动加载。
// 状态读写由浏览器半边直接 fetch 静态 host 的 /confirm3/api（无 RPC、无 fs）。
function apply() {}

export { apply };

// @local/n2v-tool-manager —— host 半边（纯 UI 插件，无 host 行为）
// 浏览器半边由 package.json 的 dsh.client 声明 + exports["./client"] 提供；
// 侧栏图标与 main 面板都在 client.js 里注册。管理器本身是 127.0.0.1:8890 的独立进程。
export function apply() {}

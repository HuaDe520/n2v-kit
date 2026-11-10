// n2v-kit bundle 的客户端总入口。
//
// 为什么需要它：DSH 的 Web 客户端按**包**加载（package.json 的 dsh.client + exports['./client']），
// 不是按 cordis 行里那个文件路径加载。bundle 内的 client 模块必须在包级入口里显式引入，
// 否则行挂着、host 工具能跑，但槽位永远不会注册（现象：侧栏没有图标，也没有报错）。
//
// 目前只有一个客户端模块：user-quotes 面板。加载用动态 import，单个模块失败不影响其它模块。
const MODULES = ['@dsh-local/n2v-kit/plugins/user-quotes/client']

export async function apply() {
  const loaded = []
  for (const id of MODULES) {
    try {
      await import(id)
      loaded.push(id)
    } catch (e) {
      // 客户端失败只记录，不抛：bundle 里别的模块不该被一个坏模块拖死
      console.warn('[n2v-kit] 客户端模块加载失败：' + id, e && e.message)
    }
  }
  return loaded
}

export default { apply }

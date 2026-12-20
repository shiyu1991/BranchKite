import { App } from '@modelcontextprotocol/ext-apps'
import { followHostTheme } from './theme.js'

const app = new App({ name: 'gittoolbox', version: '0.2.0' }, {}, { autoResize: false })
let session
export async function connect(ready, fail) {
  const theme = followHostTheme()
  app.onhostcontextchanged = theme
  app.ontoolresult = async (result) => {
    const key = result._meta?.gittoolbox?.session
    if (!key) return
    session = key
    ready()
  }
  app.ontoolcancelled = () => fail('打开面板的操作已取消。')
  await app.connect()
  theme(app.getHostContext())
  setTimeout(() => {
    if (!session) fail('没有收到会话信息，请从侧边面板重新打开 GitToolBox。')
  }, 9000)
}
export async function rpc(op, data = {}) {
  const result = await app.callServerTool(
    { name: 'gittoolbox_panel', arguments: { session, op, data } },
    { timeout: 65000 },
  )
  if (result.isError || !result._meta?.gittoolbox)
    throw Error(result.content?.[0]?.text || '无法读取 Git 数据，请重新打开面板。')
  return result._meta.gittoolbox
}

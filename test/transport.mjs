import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { resolve, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'

export async function launch(f, { GTB_TEST_SERVER = process.env.GTB_TEST_SERVER, ...environment } = {}) {
  const threadId = randomUUID()
  const mcp = spawn(
    process.execPath,
    [GTB_TEST_SERVER || resolve('plugins/gittoolbox/server.mjs')],
    {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'inherit'],
      cwd: f.dir,
      env: { ...process.env, ...environment, CODEX_HOME: f.dir, PLUGIN_DATA: join(f.dir, 'testdata') },
    },
  )
  let seq = 0
  const promises = new Map()
  createInterface({ input: mcp.stdout }).on('line', (line) => {
    const { id, result, error } = JSON.parse(line)
    const p = promises.get(id)
    if (p) {
      promises.delete(id)
      error ? p.reject(Error(error.message)) : p.done(result)
    }
  })
  function request(method, params = {}) {
    return new Promise((done, reject) => {
      const id = ++seq
      promises.set(id, { done, reject })
      mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  }
  const meta = { threadId, cwd: f.cwd }
  const call = (name, args = {}, info = meta) => request('tools/call', { name, arguments: args, _meta: info })
  await request('initialize', {
    protocolVersion: '2025-11-25',
    clientInfo: { name: 'test', version: '1' },
    capabilities: {},
  })
  mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
  const { tools } = await request('tools/list')
  const entry = tools.find((t) => t.name === 'open_branchkite')
  const uri = entry._meta.ui.resourceUri
  const { contents } = await request('resources/read', { uri })
  const open = await call(entry.name)
  const session = open._meta.branchkite.session
  async function close() {
    if (mcp.exitCode !== null) return
    const exit = once(mcp, 'exit')
    mcp.stdin.end()
    await exit
  }
  return { html: contents[0].text, entry, meta, tools, open, request, call, session, close }
}

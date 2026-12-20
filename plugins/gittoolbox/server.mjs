import { redact } from './safety.mjs'
import { invokeCLI } from './draft.mjs'
import { updates } from './updates.mjs'
import { tasks } from './tasks.mjs'
import { projects } from './policy.mjs'
import { team } from './team.mjs'
import { studio, diagnose } from './studio.mjs'
import { organize } from './organize.mjs'
import { lists } from './lists.mjs'
import { flow } from './flow.mjs'
import { treeTool, associate } from './worktrees.mjs'
import { queryLog, details, health } from './log.mjs'
import { commitTool } from './commit.mjs'
import { readFileSync, existsSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { Repository, rootOf } from './git.mjs'

const version = '1.1.0'
const uri = 'ui://gittoolbox/branches-' + version + '.html'
const icon = {
  src: 'data:image/svg+xml;base64,' + readFileSync(new URL('mark.svg', import.meta.url)).toString('base64'),
  mimeType: 'image/svg+xml',
}
const resource = { uri, name: 'GitToolBox', mimeType: 'text/html;profile=mcp-app', icons: [icon] }
const tools = [
  {
    name: 'open_gittoolbox',
    title: 'GitToolBox',
    description:
      'Open the local GitToolBox branch panel in this Codex thread. Visible panels fetch configured remotes by default unless disabled.',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    icons: [icon],
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    _meta: {
      ui: { resourceUri: uri, visibility: ['app', 'model'] },
      'openai/ui': { entrypoints: [{ type: 'thread' }] },
    },
  },
  {
    name: 'gittoolbox_panel',
    title: 'GitToolBox 操作',
    description: 'Private operations from the GitToolBox panel.',
    inputSchema: {
      type: 'object',
      properties: {
        session: { type: 'string' },
        op: { type: 'string' },
        data: { type: 'object', additionalProperties: true },
      },
      required: ['session', 'op'],
      additionalProperties: false,
    },
    _meta: { ui: { visibility: ['app'] } },
  },
]
const sessions = new Map()
function codexHome() {
  // The stdio host may omit CODEX_HOME when launching a cached plugin.
  const folder = import.meta.dirname
  const candidate = resolve(folder, '../../../../..')
  if (folder.startsWith(join(candidate, 'plugins', 'cache'))) return candidate
  return process.env.CODEX_HOME || join(homedir(), '.codex')
}
function workspace(meta, thread) {
  for (const key of ['cwd', 'workspaceRoot', 'codex/cwd']) {
    if (typeof meta[key] === 'string' && meta[key]) return meta[key]
  }
  // Some hosts only provide a thread id. Read only this workspace path during panel initialization.
  if (thread && /^[\da-f-]{32,40}$/i.test(thread)) {
    const location = join(codexHome(), 'state_5.sqlite')
    if (existsSync(location)) {
      let db
      try {
        const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
        db = new DatabaseSync(location, { readOnly: true })
        const row = db.prepare('SELECT cwd FROM threads WHERE id=? LIMIT 1').get(thread)
        if (row?.cwd) return row.cwd
      } catch {
        /* manual selection is always available */
      } finally {
        db?.close()
      }
    }
  }
  return ''
}
const response = (value) => ({ content: [], _meta: { gittoolbox: value } })
async function invoke({ name, arguments: a = {}, _meta: meta = {} }) {
  const thread = meta.threadId || meta['codex/threadId'] || ''
  if (name === 'open_gittoolbox') {
    const session = randomUUID()
    const suggested = workspace(meta, thread)
    if (sessions.size >= 64) sessions.delete(sessions.keys().next().value)
    sessions.set(session, { thread, suggested })
    return {
      content: [{ type: 'text', text: 'GitToolBox 已打开，请在面板中检查仓库和操作。' }],
      _meta: { gittoolbox: { session } },
    }
  }
  const slot = sessions.get(a.session)
  if (name !== 'gittoolbox_panel' || !slot || slot.thread !== thread)
    throw Error('会话失效，请重新打开 GitToolBox。')
  const data = a.data || {}
  if (a.op === 'open') {
    const path = data.path || slot.suggested
    if (!path) return response({ select: true })
    const root = await rootOf(path)
    const repo = new Repository(root)
    const initial = await repo.state()
    slot.repo = repo
    return response(initial)
  }
  const r = slot.repo
  if (!r || data.root !== r.root) throw Error('工作区已切换，请重新选择项目。')
  if (a.op.startsWith('updates.'))
    return response(await updates(r, process.env.CODEX_HOME || codexHome(), a.op.slice(8), data))
  if (a.op.startsWith('tasks.'))
    return response(
      await tasks(
        r,
        { thread: slot.thread, suggested: slot.suggested, home: codexHome() },
        a.op.slice(6),
        data,
      ),
    )
  if (a.op.startsWith('projects.'))
    return response(
      await projects(
        process.env.PLUGIN_DATA || join(process.env.CODEX_HOME || codexHome(), 'gittoolbox'),
        a.op.slice(9),
        data.path || r.root,
      ),
    )
  if (a.op.startsWith('team.')) return response(await team(r, a.op.slice(5), data))
  if (a.op === 'console') return response({ events: r.events })
  if (a.op === 'testAI' && data.confirm === true) {
    const answer = await invokeCLI('不使用任何工具，不读取文件，仅回复 GTB_OK 。')
    return response({ ok: answer.trim() === 'GTB_OK' })
  }
  if (a.op === 'diagnose') return response(await diagnose(r, version))
  if (a.op.startsWith('studio.')) return response(await studio(r, a.op.slice(7), data))
  if (a.op.startsWith('organize.')) return response(await organize(r, a.op.slice(9), data))
  if (a.op === 'lists')
    return response(
      await lists(
        process.env.PLUGIN_DATA || join(process.env.CODEX_HOME || codexHome(), 'gittoolbox'),
        r,
        thread,
        data,
      ),
    )
  if (a.op.startsWith('flow.')) return response(await flow(r, a.op.slice(5), data))
  if (a.op.startsWith('trees.'))
    return response(
      await treeTool(
        r,
        { thread: slot.thread, suggested: slot.suggested, home: codexHome() },
        a.op.slice(6),
        data,
      ),
    )
  if (a.op.startsWith('commit.')) return response(await commitTool(r, a.op.slice(7), data))
  switch (a.op) {
    case 'state':
      return response(await r.state())
    case 'fetch':
      return response(await r.fetch(data.auto === true))
    case 'prepare': {
      const preview = await r.prepare(data)
      if (['switch', 'create', 'rebase', 'merge', 'cherryPick', 'revert', 'update'].includes(data.action)) {
        const row = { path: r.root }
        associate([row], { home: codexHome(), suggested: slot.suggested, thread: slot.thread })
        preview.shared = row.chats.filter((c) => !c.archived && !c.current).length
      }
      return response(preview)
    }
    case 'apply':
      return response(await r.apply(data.ticket))
    case 'log':
      return response(await queryLog(r, data))
    case 'details':
      return response(await details(r, data))
    case 'health':
      return response(await health(r))
    case 'history':
      return response(await r.history(data))
    case 'working':
      return response(await r.working(data))
    case 'compare':
      return response(await r.compare(data))
    case 'files':
      return response(await r.files(data))
    case 'file':
      return response(await r.file(data))
    default:
      throw Error('未知操作。')
  }
}
async function dispatch(method, p) {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: p.protocolVersion,
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: 'gittoolbox', version, icons: [icon] },
      }
    case 'ping':
      return {}
    case 'tools/list':
      return { tools }
    case 'resources/list':
      return { resources: [resource] }
    case 'resources/templates/list':
      return { resourceTemplates: [] }
    case 'resources/read': {
      if (p.uri !== uri) throw Error('资源不存在。')
      const text = readFileSync(new URL('panel.html', import.meta.url), 'utf8')
      return {
        contents: [
          {
            ...resource,
            text,
            _meta: { ui: { prefersBorder: false, csp: { connectDomains: [], resourceDomains: [] } } },
          },
        ],
      }
    }
    case 'tools/call':
      try {
        return await invoke(p)
      } catch (e) {
        return { isError: true, content: [{ type: 'text', text: redact(e.message) }] }
      }
    default:
      throw Object.assign(Error('Unknown method'), { code: -32601 })
  }
}
const send = (obj) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\n')
createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', async (line) => {
  let id = null
  try {
    const packet = JSON.parse(line)
    if (packet.id === undefined || !packet.method) return
    id = packet.id
    send({ id, result: await dispatch(packet.method, packet.params || {}) })
  } catch (e) {
    send({ id, error: { code: e.code === -32601 ? -32601 : -32603, message: redact(e.message) } })
  }
})

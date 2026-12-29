import { tr, withLocale } from './i18n.mjs'
import { redact } from './safety.mjs'
import { invokeCLI } from './draft.mjs'
import { tools as updateTools, updates } from './updates.mjs'
import { manage, manualSwitch, watchUpdates } from './update-manager.mjs'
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
import { draftRoot } from './draft-project.mjs'
import { panelBuild, servePanel } from './panel.mjs'

const version = '1.4.7'
const build = panelBuild(import.meta.dirname, version)
const armUpdate = watchUpdates(codexHome(), version)
const uri = 'ui://branchkite-codex/branches-' + version + '-' + build.digest + '.html'
const icon = {
  src: 'data:image/svg+xml;base64,' + readFileSync(new URL('mark.svg', import.meta.url)).toString('base64'),
  mimeType: 'image/svg+xml',
}
const resource = { uri, name: 'BranchKite for Codex', mimeType: 'text/html;profile=mcp-app', icons: [icon] }
const tools = [
  {
    name: 'open_branchkite',
    title: 'BranchKite for Codex',
    description:
      'Open the local BranchKite for Codex branch panel in this Codex thread. Visible panels fetch configured remotes by default unless disabled.',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    icons: [icon],
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    _meta: {
      ui: { resourceUri: uri, visibility: ['app', 'model'] },
      'openai/ui': { entrypoints: [{ type: 'thread' }] },
    },
  },
  {
    name: 'branchkite_panel',
    title: 'BranchKite for Codex',
    description: 'Private operations from the BranchKite for Codex panel.',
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
  if (!meta || typeof meta !== 'object') return ''
  for (const key of ['cwd', 'workspaceRoot', 'codex/cwd']) {
    if (typeof meta[key] === 'string' && meta[key]) return meta[key]
  }
  // Only resolve identifiers supplied for this panel. Global selection may refer to a different window.
  const project = meta.projectId || meta['codex/projectId']
  const valid = (id) => typeof id === 'string' && /^[\da-f-]{32,40}$/i.test(id)
  if (valid(thread) || valid(project)) {
    const location = join(codexHome(), 'state_5.sqlite')
    if (existsSync(location)) {
      let db
      try {
        const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
        db = new DatabaseSync(location, { readOnly: true })
        if (valid(thread)) {
          const row = db.prepare('SELECT cwd FROM threads WHERE id=? LIMIT 1').get(thread)
          if (row?.cwd) return row.cwd
        }
        if (valid(project)) {
          const roots = db.prepare('SELECT path FROM project_roots WHERE project_id=? LIMIT 2').all(project)
          if (roots.length === 1) return roots[0].path
        }
      } catch {
        /* manual selection is always available */
      } finally {
        db?.close()
      }
    }
  }
  return ''
}
const response = (value) => ({ content: [], _meta: { branchkite: value } })
const verifyProject = new Set([
  'project.check', 'fetch', 'apply', 'trees.apply', 'commit.apply', 'flow.prepare', 'flow.execute', 'flow.suggestMerge',
  'tasks.execute', 'tasks.tick', 'team.execute', 'organize.execute', 'projects.pin', 'projects.unpin',
  'updates.mode', 'updates.later', 'updates.stage', 'updates.install', 'updates.download', 'updates.downloadLatest',
  'commit.draftGenerate', 'studio.review',
])

async function openRepository(slot, meta, data, epoch) {
  // Rebinding detaches the previous Repository, including all its confirmation tickets.
  // A slow lookup for an old project must never replace a later selection.
  if (epoch !== slot.epoch) {
    slot.epoch = epoch
    slot.repo = null
  }
  const opening = Symbol()
  slot.opening = opening
  const observed = workspace(meta, slot.thread)
  const context = workspace(data.context)
  const automatic = data.contextChanged ? context : observed || slot.suggested || context
  let path = data.path || automatic
  const detect = !path && !data.contextChanged && slot.marker && data.marker === slot.marker
  if (detect) path = await draftRoot(codexHome(), slot.marker)
  if (slot.opening !== opening || !path) return response({ select: true })
  const root = await rootOf(path)
  if (detect && root !== path) return response({ select: true })
  const repo = new Repository(root)
  const initial = await repo.state()
  if (slot.opening !== opening) throw Error(tr('项目已切换，请重新识别。'))
  slot.repo = repo
  slot.observed = observed
  slot.watchWindow = !!detect
  if (!data.path) slot.suggested = automatic
  return response(detect ? { ...initial, watchWindow: true } : initial)
}

async function invoke({ name, arguments: a = {}, _meta: meta = {} }) {
  const thread = meta.threadId || meta['codex/threadId'] || meta.thread_id || ''
  if (name === 'open_branchkite') {
    const session = randomUUID()
    const suggested = workspace(meta, thread)
    // This public window marker is never the private session key.
    const marker = !suggested && process.platform === 'win32' ? randomUUID() : undefined
    if (sessions.size >= 64) sessions.delete(sessions.keys().next().value)
    sessions.set(session, { thread, suggested, marker, epoch: 0 })
    return {
      content: [{ type: 'text', text: tr('BranchKite for Codex 已打开，请在面板中检查仓库和操作。') }],
      _meta: { branchkite: { session, marker } },
    }
  }
  const slot = sessions.get(a.session)
  if (name !== 'branchkite_panel' || !slot || slot.thread !== thread)
    throw Error(tr('会话失效，请重新打开 BranchKite for Codex。'))
  const { uiLocale, uiVersion, ...data } = a.data || {}
  if (uiVersion != null && uiVersion !== version)
    throw Error(tr('面板版本已变化，请关闭并重新打开 BranchKite for Codex。'))
  const epoch = data.epoch ?? 0
  if (!Number.isSafeInteger(epoch) || epoch < slot.epoch) throw Error(tr('旧项目请求已失效。'))
  if (a.op === 'open') return openRepository(slot, meta, data, epoch)
  const r = slot.repo
  if (epoch !== slot.epoch || !r || data.root !== r.root) throw Error(tr('工作区已切换，请重新选择项目。'))
  if (verifyProject.has(a.op) || (a.op === 'prepare' && data.action === 'updateBranch') ||
      (a.op === 'lists' && data.groups !== undefined)) {
    const observed = workspace(meta, thread)
    const confirmed = !slot.watchWindow || (await draftRoot(codexHome(), slot.marker)) === r.root
    if (slot.repo !== r) throw Error(tr('工作区已切换，请重新选择项目。'))
    if (!confirmed || observed !== slot.observed) {
      slot.repo = null
      slot.suggested = observed
      return response({ reopen: true })
    }
    if (a.op === 'project.check') return response({ ok: true })
  }
  if (['updates.status', 'updates.mode', 'updates.later', 'updates.poll', 'updates.refresh',
    'updates.stage', 'updates.downloadLatest'].includes(a.op)) {
    const info = await manage(codexHome(), 'v' + version, a.op.slice(8), data)
    if (info.queued && armUpdate) {
      await armUpdate()
      return response(await manage(codexHome(), 'v' + version, 'status', data))
    }
    return response(info)
  }
  if (a.op.startsWith('updates.')) {
    const home = codexHome()
    return response(await updates(r, home, a.op.slice(8), data, { ...updateTools(home), manualSwitch }))
  }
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
    const answer = await invokeCLI(tr('不使用任何工具，不读取文件，仅回复 GTB_OK 。'))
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
      if (['switch', 'switchUpdate', 'switchRebase', 'create', 'rebase', 'merge', 'cherryPick', 'revert', 'update'].includes(data.action)) {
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
    case 'authors':
      return response(await r.authors(data))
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
      throw Error(tr('未知操作。'))
  }
}
async function dispatch(method, p) {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: p.protocolVersion,
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: 'branchkite-codex', version, icons: [icon] },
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
      if (p.uri !== uri) throw Error(tr('资源不存在。'))
      const text = await servePanel(import.meta.dirname, codexHome(), build)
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
        return { isError: true, content: [{ type: 'text', text: redact(e.message) }],
          ...(e.mergeConflict ? { _meta: { mergeConflict: true } } : {}) }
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
    const p = packet.params || {}
    const language = p.arguments?.data?.uiLocale ?? p._meta?.['openai/locale'] ?? p._meta?.locale
    send({ id, result: await withLocale(language, () => dispatch(packet.method, p)) })
  } catch (e) {
    send({ id, error: { code: e.code === -32601 ? -32601 : -32603, message: redact(e.message) } })
  }
})

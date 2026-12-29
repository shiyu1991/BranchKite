import { spawn, execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { dirname, join, resolve } from 'node:path'
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { nextPlugin } from './update-fixture.mjs'
import { setTimeout as wait } from 'node:timers/promises'
import { validate } from '../plugins/gittoolbox/updates.mjs'
import { DatabaseSync } from 'node:sqlite'
import { once } from 'node:events'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
import pkg from '../package.json' with { type: 'json' }

const fixtureRepo = fixture(true)
const codex = process.env.CODEX_EXE || 'codex'
const home = join(fixtureRepo.dir, 'test-codex')
mkdirSync(home)
const root = resolve(process.env.GTB_MARKET || '.')
const env = {
  ...process.env,
  CODEX_HOME: home,
  GIT_ALLOW_PROTOCOL: 'file',
  GIT_TERMINAL_PROMPT: '0',
  CODEX_DISABLE_TELEMETRY: '1',
  OPENAI_API_KEY: '',
  CODEX_API_KEY: '',
}
const opts = { env, cwd: root, windowsHide: true, encoding: 'utf8' }
let server
try {
  const cli = (...a) => execFileSync(codex, a, opts)
  cli('plugin', 'marketplace', 'add', root)
  console.log(cli('plugin', 'add', 'branchkite-codex@branchkite-local').split('\n')[0])
  const entry = JSON.parse(cli('mcp', 'list', '--json')).find((x) => x.name === 'branchkite-codex')
  assert.ok(entry?.enabled && entry.transport.args[0].startsWith(home))
  const installed = join(home, 'plugins', 'cache', 'branchkite-local', 'branchkite-codex', pkg.version)
  assert.equal(resolve(entry.transport.args[0]), join(installed, 'server.mjs'))
  const cachedPanel = join(installed, 'panel.html')
  const expectedPanel = readFileSync(join(root, 'plugins', 'gittoolbox', 'panel.html'), 'utf8')
  assert.ok(readFileSync(cachedPanel, 'utf8') === expectedPanel, 'Installed panel differs from source')
  // Simulate a client which cached the old UI while its marketplace was being updated.
  writeFileSync(cachedPanel, '<!doctype html><title>BranchKite for Codex stale panel</title>')
  server = spawn(codex, ['app-server', '--stdio'], { ...opts, stdio: ['pipe', 'pipe', 'pipe'] })
  const requests = new Map()
  let seq = 0
  createInterface({ input: server.stdout }).on('line', (line) => {
    const res = JSON.parse(line),
      cb = requests.get(res.id)
    if (cb) {
      requests.delete(res.id)
      cb(res)
    }
  })
  server.stderr.on('data', () => {})
  const send = (method, params = {}, id) =>
    server.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params, id }) + '\n')
  const req = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq
      const isUpdate = params.tool === 'branchkite_panel' && params.arguments?.op?.startsWith('updates.')
      const timeout = setTimeout(() => reject(Error('Timeout ' + method)), isUpdate ? 80000 : 16000)
      requests.set(id, (res) => {
        clearTimeout(timeout)
        if (res.error) reject(Error(method + ' ' + res.error.message))
        else resolve(res.result)
      })
      send(method, params, id)
    })
  await req('initialize', {
    clientInfo: { name: 'branchkite_test', version: '1.0.0' },
    capabilities: { experimentalApi: true },
  })
  send('initialized')
  const start = await req('thread/start', {
    cwd: fixtureRepo.cwd,
    approvalPolicy: 'never',
    ephemeral: false,
    sandbox: 'read-only',
  })
  const inventory = await req('skills/list', { cwds: [fixtureRepo.cwd], forceReload: true })
  const skill = inventory.data
    .flatMap((d) => d.skills)
    .find((s) => s.name === 'branchkite-codex' || s.name.endsWith(':branchkite-codex'))
  console.log('Skill discovery:', skill?.name, skill?.enabled)
  assert.ok(skill?.enabled, 'BranchKite for Codex skill not found')
  assert.equal(inventory.data.flatMap(d => d.skills).some(s => s.name === 'gittoolbox' || s.name.endsWith(':gittoolbox')), false)
  const threadId = start.thread.id
  await req('thread/inject_items', {
    threadId,
    items: [
      {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: 'Local fixture. No model turn.' }],
      },
    ],
  })
  const info = await req('mcpServerStatus/list', { threadId, serverName: 'branchkite-codex' })
  const registered = info.data.find((x) => x.name === 'branchkite-codex')
  assert.ok(registered, 'No MCP registration')
  const tool = registered.tools.open_branchkite
  assert.equal(tool._meta['openai/ui'].entrypoints[0].type, 'thread')
  // app-server requires an ID even for a transient, unpersisted workspace.
  await req('project/create', {
    name: 'atlas-web',
    roots: [{ path: fixtureRepo.cwd }],
    idempotencyKey: crypto.randomUUID(),
  })
  const transient = await req('thread/start', {
    cwd: fixtureRepo.cwd,
    approvalPolicy: 'never',
    ephemeral: true,
    sandbox: 'read-only',
  })
  const blankCall = (tool, args) =>
    req('mcpServer/tool/call', { server: 'branchkite-codex', threadId: transient.thread.id, tool, arguments: args })
  const blank = await blankCall('open_branchkite', {})
  const picker = await blankCall('branchkite_panel', {
    session: blank._meta.branchkite.session,
    op: 'open',
    data: {},
  })
  assert.deepEqual(picker._meta.branchkite, { select: true })
  console.log('PASS · transient thread does not reveal an unrelated repository')
  if (process.platform === 'win32') {
    // Only the isolated copy gets a simulated accessible project label. Exercise
    // the real compiler, marker handoff, project lookup and Git repository open.
    const adapter = join(dirname(entry.transport.args[0]), 'ProjectContext.cs')
    const original = readFileSync(adapter)
    const { marker, session } = blank._meta.branchkite
    assert.match(marker, /^[0-9a-f-]{36}$/)
    assert.notEqual(marker, session)
    const probe = (value) => blankCall('branchkite_panel', { session, op: 'open', data: { marker: value } })
    try {
      writeFileSync(adapter, `class ProjectContext {
        static void Main(string[] args) {
          if (args.Length == 1 && args[0] == "${marker}") System.Console.Write("atlas-web");
        }
      }`)
      assert.deepEqual((await probe(crypto.randomUUID()))._meta.branchkite, { select: true })
      const opened = (await probe(marker))._meta.branchkite
      assert.equal(opened.root, fixtureRepo.cwd)
      assert.equal(opened.watchWindow, true)
      const verify = () => blankCall('branchkite_panel', {
        session, op: 'project.check', data: { root: opened.root },
      })
      assert.ok((await verify())._meta.branchkite.ok)
      writeFileSync(adapter, 'class ProjectContext { static void Main() { System.Console.Write("other"); } }')
      assert.ok((await verify())._meta.branchkite.reopen)
      console.log('PASS · Windows selector opens a registered root and invalidates it when selection changes')
    } finally {
      writeFileSync(adapter, original)
    }
  }
  const call = (name, args) =>
    req('mcpServer/tool/call', { server: 'branchkite-codex', threadId, tool: name, arguments: args })
  const dbPath = join(home, 'state_5.sqlite')
  let persisted = false
  if (existsSync(dbPath)) {
    const db = new DatabaseSync(dbPath, { readOnly: true })
    persisted = !!db.prepare('SELECT cwd FROM threads WHERE id=?').get(threadId)
    console.log('Thread materialized by host:', persisted)
    db.close()
  }
  const panel = await call('open_branchkite', {})
  const session = panel._meta.branchkite.session
  const html = await req('mcpServer/resource/read', {
    server: 'branchkite-codex',
    uri: tool._meta.ui.resourceUri,
    threadId,
  })
  assert.ok(html.contents[0].text === expectedPanel, 'Codex served stale HTML from the new plugin cache')
  assert.ok(readFileSync(cachedPanel, 'utf8') === expectedPanel, 'The stale cached file was not repaired')
  console.log('PASS · stale cached UI recovered from the matching marketplace build')
  console.log(
    'PASS · actual Codex app-server discovered the thread entry and loaded',
    html.contents[0].text.length,
    'characters',
  )
  const get = async (data) => call('branchkite_panel', { session, op: 'open', data })
  const auto = await get({})
  console.log('Codex thread auto-detected:', auto._meta?.branchkite?.root === fixtureRepo.cwd)
  if (persisted) assert.equal(auto._meta?.branchkite?.root, fixtureRepo.cwd)
  const state = await get({ path: fixtureRepo.cwd })
  if (state.isError) throw Error(JSON.stringify(state.content))
  assert.equal(state._meta.branchkite.refs.length, 133)
  console.log('PASS · private panel tool received all 133 references via Codex')
  const query = async (op, data) => {
    const result = await call('branchkite_panel', { session, op, data: { root: fixtureRepo.cwd, ...data } })
    if (result.isError) throw Error(result.content[0].text)
    return result._meta.branchkite
  }
  const linked = await query('trees.list', {})
  assert.ok(linked.available)
  const primary = linked.items.find((x) => x.current && x.main)
  assert.ok(primary.chats.some((c) => c.current && c.id === threadId))
  assert.equal(
    (await query('trees.link', { path: primary.path, id: threadId })).url,
    'codex://threads/' + threadId,
  )
  console.log('PASS · real Codex thread mapped to primary worktree and verified deep link')
  const syncState = await query('flow.poll', {})
  assert.equal(syncState.state.refs.length, 133)
  assert.deepEqual((await query('flow.stashes', {})).list, [])
  console.log('PASS · local refresh and stash listing via Codex')
  const branch = syncState.state.current
  const lists = await query('lists', { branch })
  assert.equal(lists.thread, threadId)
  assert.equal(
    (
      await query('lists', {
        branch,
        rev: lists.rev,
        groups: [{ name: '样例', paths: ['README.md'], thread: threadId }],
      })
    ).groups.length,
    1,
  )
  assert.ok(
    (await query('flow.discover', { remote: 'origin' })).list.some((r) => r.name === 'feature/remote-only'),
  )
  assert.ok((await query('flow.recovery', {})).list.length)
  console.log('PASS · changelists, server branches and recovery via Codex')
  assert.equal((await query('team.info', {})).remotes[0].name, 'origin')
  console.log('PASS · team inventory in installed package')
  assert.ok((await query('tasks.board', {})).items.some((x) => x.here))
  assert.ok((await query('projects.pin', {})).items.length)
  const versions = await query('updates.local', {})
  assert.equal(versions.current, 'v' + pkg.version)
  assert.ok(versions.local.includes(versions.current))
  console.log('PASS · task overview, pinned projects and local version detection')
  const diagnosis = await query('diagnose', {})
  assert.equal(diagnosis.version, pkg.version)
  assert.equal(diagnosis.manifest, diagnosis.version)
  assert.ok((await query('studio.compare', { from: 'refs/heads/main', to: 'HEAD' })).files.length)
  assert.ok((await query('organize.list', {})).list.length)
  console.log('PASS · diagnostics, comparison and local history in installed package')
  const history = await query('log', { ref: 'HEAD', query: '收藏' })
  assert.equal(history.list.length, 1)
  const detail = await query('details', { oid: history.list[0].oid })
  assert.ok(detail.files.some((f) => f.path === '界面.ts'))
  console.log('PASS · Codex log and details lookup')

  // A real app-server shutdown can terminate its MCP children without delivering
  // stdin EOF. Only closing the plugin directly would miss that case.
  const folder = join(home, 'gittoolbox-releases')
  const { dir, next, tag: version, destination } = nextPlugin(root, { releases: folder })
  const nextPanel = readFileSync(join(dir, 'panel.html'))
  const latest = { version, oid: fixtureRepo.run('rev-parse', 'HEAD') }
  const staged = { ...latest, current: versions.current, root, digest: await validate(destination, version) }
  const stateFile = join(folder, 'updates.json')
  const queue = () => writeFileSync(stateFile, JSON.stringify({
    mode: 'auto', latest, checked: Date.now(), staged, pending: { ...staged, once: false },
  }))
  async function verifyWaiting() {
    const start = Date.now()
    const info = await query('updates.status')
    const { installStep } = JSON.parse(readFileSync(stateFile))
    console.log('Update readiness', { elapsedMs: Date.now() - start, queued: info.queued,
      problem: info.problem, installStep })
    assert.ok(info.queued, 'The update helper did not confirm readiness')
  }
  queue()
  await verifyWaiting()
  assert.equal((await query('updates.mode', { mode: 'notify' })).queued, false)
  await wait(1000)
  assert.equal(JSON.parse(readFileSync(stateFile)).pending, undefined)
  queue()
  await verifyWaiting()
  const closed = once(server, 'exit', { signal: AbortSignal.timeout(15000) })
  server.stdin.end()
  const [code] = await closed
  assert.equal(code, 0)
  for (let i = 0; i < 100 && JSON.parse(readFileSync(stateFile)).pending; i++) await wait(200)
  const selected = JSON.parse(cli('plugin', 'list', '--marketplace', 'branchkite-local', '--json'))
    .installed.find(p => p.pluginId === 'branchkite-codex@branchkite-local')
  assert.equal(selected?.version, next, 'Codex exited but the queued update was not installed')
  assert.ok(selected.enabled)
  assert.deepEqual(readFileSync(join(dirname(installed), next, 'panel.html')), nextPanel)
  assert.equal(JSON.parse(readFileSync(stateFile)).pending, undefined)
  console.log('PASS · actual Codex shutdown installed the queued version', next)
} finally {
  if (server && server.exitCode == null) {
    const done = once(server, 'exit')
    server.stdin.end()
    const timer = setTimeout(() => server.kill(), 2400)
    await done
    clearTimeout(timer)
  }
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 500))
    try {
      fixtureRepo.clean()
      break
    } catch (e) {
      if (i === 9 || e.code !== 'EBUSY') throw e
    }
  }
}

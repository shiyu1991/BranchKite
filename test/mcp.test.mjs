import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
import { launch } from './transport.mjs'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { draftRoot } from '../plugins/gittoolbox/draft-project.mjs'
test('Windows 空白页只接受同一面板的唯一可见本机项目', async (t) => {
  const f = fixture()
  const db = new DatabaseSync(join(f.dir, 'state_5.sqlite'))
  t.after(() => {
    db.close()
    f.clean()
  })
  db.exec('CREATE TABLE projects(id TEXT, name TEXT); CREATE TABLE project_roots(project_id TEXT, path TEXT)')
  const register = db.prepare('INSERT INTO projects VALUES (?,?)')
  const addRoot = db.prepare('INSERT INTO project_roots VALUES (?,?)')
  register.run('one', 'atlas-web')
  addRoot.run('one', f.cwd)
  register.run('other', 'previous')
  addRoot.run('other', join(f.dir, 'other'))
  const marker = randomUUID()
  const detect = (name) => draftRoot(f.dir, marker, async (id) => {
    assert.equal(id, marker)
    return name
  })
  assert.equal(await detect('atlas-web'), f.cwd)
  assert.equal(await detect(''), '')
  assert.equal(await detect('previous'), '')
  assert.equal(await detect('unknown'), '')
  assert.equal(await draftRoot(f.dir, '', async () => 'atlas-web'), '')
  register.run('duplicate', 'atlas-web')
  addRoot.run('duplicate', join(f.dir, 'duplicate'))
  assert.equal(await detect('atlas-web'), '')
  db.exec("DELETE FROM projects WHERE id='duplicate'")
  addRoot.run('one', join(f.dir, 'second-root'))
  assert.equal(await detect('atlas-web'), '')
})
test('空白页只认当前上下文，不能泄露或自动打开其他项目', async (t) => {
  const f = fixture()
  const m = await launch(f)
  const state = new DatabaseSync(join(f.dir, 'state_5.sqlite'))
  const settings = new DatabaseSync(join(f.dir, '.codex-global-state.sqlite'))
  t.after(async () => {
    state.close()
    settings.close()
    await m.close()
    f.clean()
  })
  state.exec('CREATE TABLE project_roots(project_id TEXT, path TEXT)')
  const id = randomUUID(), stale = randomUUID()
  const add = state.prepare('INSERT INTO project_roots VALUES (?,?)')
  add.run(stale, join(f.dir, 'branchkite-codex'))
  add.run(id, f.cwd)
  settings.exec('CREATE TABLE settings(scope TEXT,key TEXT,value TEXT)')
  settings.prepare("INSERT INTO settings VALUES ('global',?,?)").run(
    'electron-owner-value:selected-project:test', JSON.stringify({ type: 'local', projectId: stale }),
  )
  const open = async (meta = {}, data = {}) => {
    const start = await m.call('open_branchkite', {}, meta)
    const session = start._meta.branchkite.session
    const result = await m.call('branchkite_panel', { session, op: 'open', data }, meta)
    return result._meta.branchkite
  }
  assert.deepEqual(await open(), { select: true })
  assert.deepEqual(await open({ threadId: randomUUID() }), { select: true })
  assert.equal((await open({ projectId: id })).root, f.cwd)
  assert.equal((await open({}, { context: { projectId: id } })).root, f.cwd)
  assert.equal((await open({}, { context: { cwd: f.cwd } })).root, f.cwd)
  assert.equal((await open({ cwd: f.cwd }, { context: { cwd: f.dir } })).root, f.cwd)
  add.run(id, join(f.dir, 'second'))
  assert.deepEqual(await open({ projectId: id }), { select: true })
  assert.deepEqual(await open({ projectId: randomUUID() }), { select: true })
  assert.equal((await open({}, { path: f.cwd })).root, f.cwd)
})
test('复用面板时旧请求、旧票据和已过期的宿主目录不能继续写入', async (t) => {
  const f = fixture()
  const other = join(f.dir, 'other')
  f.run('worktree', 'add', other, 'main')
  const m = await launch(f)
  t.after(async () => {
    await m.close()
    f.clean()
  })
  const call = (op, data, meta = m.meta) =>
    m.call('branchkite_panel', { session: m.session, op, data }, meta)
  const original = (await call('open', { epoch: 1 }))._meta.branchkite
  const item = original.refs.find(x => x.name === 'develop')
  const request = { epoch: 1, root: original.root, action: 'switch', stamp: original.stamp, ref: item.ref, oid: item.oid }
  const { ticket } = (await call('prepare', request))._meta.branchkite
  const changed = { ...m.meta, cwd: other }
  const refused = await call('apply', { ...request, ticket }, changed)
  assert.equal(refused._meta?.branchkite?.reopen, true)
  assert.equal(f.run('branch', '--show-current'), 'feature/search')
  const next = await call('open', { epoch: 2, contextChanged: true, context: { cwd: other } })
  assert.equal(next._meta.branchkite.root, other)
  assert.ok((await call('open', { epoch: 1 })).isError)
  assert.ok((await call('apply', { ...request, ticket })).isError)
  await call('open', { epoch: 3, contextChanged: true, context: { cwd: f.cwd } })
  assert.ok((await call('apply', { ...request, epoch: 3, ticket })).isError)
  const missing = await call('open', { epoch: 4, contextChanged: true, context: {} })
  assert.deepEqual(missing._meta.branchkite, { select: true })
  assert.ok((await call('state', { root: f.cwd, epoch: 4 })).isError)
})
test('MCP 面板协议与权限边界', async (t) => {
  const f = fixture(),
    m = await launch(f)
  t.after(async () => {
    await m.close()
    f.clean()
  })
  assert.ok(m.html.includes('BranchKite for Codex'))
  const { createHash } = await import('node:crypto')
  const hash = createHash('sha256').update(m.html).digest('hex')
  assert.ok(m.entry._meta.ui.resourceUri.endsWith('-' + hash + '.html'))
  assert.equal(m.entry._meta['openai/ui'].entrypoints[0].type, 'thread')
  assert.deepEqual(m.tools[1]._meta.ui.visibility, ['app'])
  const args = { session: m.session, op: 'open', data: {} }
  const panel = (over, ctx) => m.call('branchkite_panel', { ...args, ...over }, ctx)
  assert.equal((await panel({ session: 'wrong' })).isError, true)
  assert.equal((await panel({ data: { uiVersion: '0.1.0' } })).isError, true)
  assert.equal((await panel({}, { threadId: 'other' })).isError, true)
  const result = await panel({})
  assert.deepEqual(result.content, [])
  assert.equal(result._meta.branchkite.root, f.cwd)
  assert.equal((await panel({ op: 'state', data: { root: 'changed' } })).isError, true)
  assert.equal((await panel({ op: 'apply', data: { root: f.cwd, ticket: 'bad' } })).isError, true)
  const db = new DatabaseSync(join(f.dir, 'state_5.sqlite'))
  db.exec('create table threads (id text primary key,cwd text)')
  const ctx = { threadId: randomUUID() }
  db.prepare('insert into threads values (?,?)').run(ctx.threadId, f.cwd)
  db.close()
  const state = result._meta.branchkite
  const ref = state.refs.find((r) => r.name === 'main')
  const pre = await panel({
    op: 'prepare',
    data: { root: f.cwd, action: 'switch', ref: ref.ref, oid: ref.oid, stamp: state.stamp },
  })
  assert.equal(pre._meta.branchkite.shared, 1)
  const start = await m.call('open_branchkite', {}, ctx)
  assert.equal(
    (await panel({ session: start._meta.branchkite.session }, ctx))._meta.branchkite.project,
    'atlas-web',
  )
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
import { launch } from './transport.mjs'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
test('MCP 面板协议与权限边界', async (t) => {
  const f = fixture(),
    m = await launch(f)
  t.after(async () => {
    await m.close()
    f.clean()
  })
  assert.ok(m.html.includes('GitToolBox'))
  assert.equal(m.entry._meta['openai/ui'].entrypoints[0].type, 'thread')
  assert.deepEqual(m.tools[1]._meta.ui.visibility, ['app'])
  const args = { session: m.session, op: 'open', data: {} }
  const panel = (over, ctx) => m.call('gittoolbox_panel', { ...args, ...over }, ctx)
  assert.equal((await panel({ session: 'wrong' })).isError, true)
  assert.equal((await panel({}, { threadId: 'other' })).isError, true)
  const result = await panel({})
  assert.deepEqual(result.content, [])
  assert.equal(result._meta.gittoolbox.root, f.cwd)
  assert.equal((await panel({ op: 'state', data: { root: 'changed' } })).isError, true)
  assert.equal((await panel({ op: 'apply', data: { root: f.cwd, ticket: 'bad' } })).isError, true)
  const db = new DatabaseSync(join(f.dir, 'state_5.sqlite'))
  db.exec('create table threads (id text primary key,cwd text)')
  const ctx = { threadId: randomUUID() }
  db.prepare('insert into threads values (?,?)').run(ctx.threadId, f.cwd)
  db.close()
  const state = result._meta.gittoolbox
  const ref = state.refs.find((r) => r.name === 'main')
  const pre = await panel({
    op: 'prepare',
    data: { root: f.cwd, action: 'switch', ref: ref.ref, oid: ref.oid, stamp: state.stamp },
  })
  assert.equal(pre._meta.gittoolbox.shared, 1)
  const start = await m.call('open_gittoolbox', {}, ctx)
  assert.equal(
    (await panel({ session: start._meta.gittoolbox.session }, ctx))._meta.gittoolbox.project,
    'atlas-web',
  )
})

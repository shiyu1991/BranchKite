import test from 'node:test'
import assert from 'node:assert/strict'
import { Repository } from '../plugins/gittoolbox/git.mjs'
import { fixture } from './fixture.mjs'

test('分支操作只写隔离工作区和临时裸仓库', async (t) => {
  const f = fixture()
  t.after(f.clean)
  const repo = new Repository(f.cwd)
  async function prepare(action, ref, name) {
    const s = await repo.state()
    const r = s.refs.find((r) => r.ref === ref)
    return repo.prepare({ ref, oid: r.oid, stamp: s.stamp, action, name })
  }
  async function run(...args) {
    const p = await prepare(...args)
    await repo.apply(p.ticket)
    return p
  }
  await t.test('多个面板共享刚刚抓取的结果', async () => {
    const fetched = await repo.fetch()
    assert.deepEqual(await new Repository(f.cwd).fetch(true), fetched)
  })
  await t.test('推送到已跟踪的本地裸远程', async () => {
    await run('push', 'refs/heads/feature/search')
    assert.equal(f.run('rev-parse', 'HEAD'), f.run('rev-parse', 'origin/feature/search'))
  })
  await t.test('重命名、设置上游与已合并删除', async () => {
    await run('rename', 'refs/heads/fix/dialog', 'fix/modal')
    await run('track', 'refs/heads/fix/modal', 'refs/remotes/origin/main')
    assert.equal(f.run('rev-parse', '--abbrev-ref', 'fix/modal@{upstream}'), 'origin/main')
    await run('delete', 'refs/heads/fix/modal')
    await assert.rejects(prepare('delete', 'refs/heads/main'))
    await assert.rejects(prepare('delete', 'refs/heads/feature/search'))
  })
  await t.test('新工作树不改变原 HEAD', async () => {
    const p = await run('worktree', 'refs/heads/main', 'feature/sandbox')
    assert.equal(f.run('-C', p.path, 'branch', '--show-current'), 'feature/sandbox')
    assert.equal(f.run('branch', '--show-current'), 'feature/search')
    await assert.rejects(prepare('rename', 'refs/heads/feature/sandbox', 'oops'))
  })
  await t.test('从已抓取上游快进并合并', async () => {
    f.run('switch', '-c', 'old', f.first)
    f.run('branch', '--set-upstream-to=origin/main', 'old')
    await run('update', 'refs/heads/old')
    assert.equal(f.run('rev-parse', 'HEAD'), f.run('rev-parse', 'main'))
    await assert.rejects(prepare('delete', 'refs/heads/feature/search'))
    await run('merge', 'refs/heads/feature/search')
    assert.equal(f.run('rev-parse', 'HEAD'), f.run('rev-parse', 'feature/search'))
  })
  await t.test('变基和工作区差异', async () => {
    f.run('switch', '-c', 'replay', 'main')
    f.change('note.txt', 'new')
    f.run('add', 'note.txt')
    f.run('commit', '-m', 'sample')
    await run('rebase', 'refs/heads/feature/search')
    assert.equal(f.run('rev-parse', 'HEAD^'), f.run('rev-parse', 'feature/search'))
    f.change('note.txt', 'next')
    const result = await repo.working({ ref: 'refs/heads/main' })
    assert.ok(result.files.some((x) => x.path === 'note.txt'))
    assert.match((await repo.file({ ...result, path: 'note.txt' })).text, /next/)
    await assert.rejects(prepare('merge', 'refs/heads/main'))
  })
})

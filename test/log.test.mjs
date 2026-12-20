import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
import { Repository } from '../plugins/gittoolbox/git.mjs'
import { queryLog, details, health } from '../plugins/gittoolbox/log.mjs'

test('日志查询与历史操作', async (t) => {
  const f = fixture(true)
  t.after(f.clean)
  const repo = new Repository(f.cwd)
  const log = (v = {}) => queryLog(repo, v)
  const start = await repo.state()
  const all = (await log()).list
  const top = all.find((c) => c.oid === start.oid)
  const merge = all.find((c) => c.parents.length > 1)
  const plan = async (action, oid) => repo.prepare({ action, oid, stamp: (await repo.state()).stamp })
  await t.test('分页、完整分支与本地和远程独有提交', async () => {
    const p = await log({ limit: 2 })
    assert.ok(p.more)
    assert.deepEqual((await log({ limit: 2, skip: 2 })).list, all.slice(2, 4))
    assert.deepEqual(
      (await log({ range: 'out' })).list.map((c) => c.oid),
      [top.oid],
    )
    assert.equal((await log({ range: 'in' })).list.length, 0)
    assert.ok(!(await log({ ref: 'refs/remotes/origin/main' })).list.some((c) => c.oid === top.oid))
    assert.ok((await health(repo)).merged.includes('refs/heads/legacy/topic-120'))
    assert.equal((await repo.state()).current, start.current)
  })
  await t.test('按说明、哈希、作者、日期、路径和重命名查询', async () => {
    assert.equal((await log({ query: '收藏' })).list[0].oid, top.oid)
    assert.equal((await log({ query: top.oid.slice(0, 10) })).list[0].oid, top.oid)
    assert.equal((await log({ author: '林晓' })).list.length, all.length)
    assert.equal((await log({ author: 'missing' })).list.length, 0)
    assert.equal((await log({ to: '2010-01-01' })).list.length, 0)
    assert.equal((await log({ path: '界面.ts', follow: true, ref: 'HEAD' })).list[0].oid, top.oid)
    await assert.rejects(log({ path: '../other' }))
    await assert.rejects(log({ ref: '--all' }))
    await assert.rejects(log({ from: '2026-03-05', to: '2026-01-01' }))
  })
  await t.test('合并父提交切换、根提交与归属', async () => {
    const left = await details(repo, { oid: merge.oid }),
      right = await details(repo, { oid: merge.oid, parent: 1 })
    assert.notDeepEqual(left.files, right.files)
    assert.equal(left.email, 'test@example.invalid')
    assert.ok((await details(repo, { oid: f.first })).files.length)
    await assert.rejects(details(repo, { oid: merge.oid, parent: 2 }))
    await assert.rejects(plan('revert', merge.oid))
    await assert.rejects(plan('cherryPick', top.oid))
    await assert.rejects(details(repo, { oid: '--help' }))
  })
  await t.test('重命名前的历史和中文路径', async () => {
    f.run('mv', '界面.ts', '新界面.ts')
    f.run('commit', '-m', 'rename component')
    const history = await log({ ref: 'HEAD', path: '新界面.ts', follow: true })
    assert.ok(history.list.some((c) => c.oid === start.oid))
    const h = await log({ ref: 'HEAD', query: '收藏', author: '林晓' })
    assert.equal(h.list.length, 1)
  })
  await t.test('拣选、还原、工作区拒绝和一次性确认', async () => {
    f.run('switch', '-c', 'pick-source')
    f.change('one.md', 'sample')
    f.run('add', 'one.md')
    f.run('commit', '-m', 'picked sample')
    const target = f.run('rev-parse', 'HEAD')
    f.run('switch', 'feature/search')
    await assert.rejects(plan('revert', target))
    const first = await plan('cherryPick', target)
    await repo.apply(first.ticket)
    assert.equal(f.run('show', 'HEAD:one.md'), 'sample')
    await assert.rejects(repo.apply(first.ticket))
    const reverse = await plan('revert', f.run('rev-parse', 'HEAD'))
    await repo.apply(reverse.ticket)
    assert.equal(f.run('ls-files', 'one.md'), '')
    assert.equal(f.run('branch', '--show-current'), 'feature/search')
    f.change('local.txt', 'untracked')
    await assert.rejects(plan('revert', start.oid))
  })
})

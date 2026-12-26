import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { Repository, rootOf } from '../plugins/gittoolbox/git.mjs'
import { fixture } from './fixture.mjs'
import { queryLog } from '../plugins/gittoolbox/log.mjs'

test('提交人筛选按仓库身份匹配，支持同名、跨页和分支范围', async (t) => {
  const f = fixture()
  t.after(f.clean)
  const repo = new Repository(f.cwd)
  const original = f.run('rev-parse', 'HEAD')
  f.run('commit', '--allow-empty', '--author=林晓 <second+dev@example.invalid>', '-m', '同名')
  f.run('commit', '--allow-empty', '--author=Leo <leo@example.invalid>', '-m', '其他作者')
  const mine = await repo.history({ all: true, mine: true, limit: 1 })
  assert.equal(mine.list[0].oid, original)
  assert.equal(mine.more, true)
  assert.equal((await repo.history({ all: true, author: 'SECOND+dev' })).list[0].subject, '同名')
  const authors = await repo.authors({ all: true })
  assert.deepEqual(authors.map((a) => a.count).sort(), [1, 1, 6])
  assert.equal((await repo.authors({ ref: 'refs/heads/main' })).length, 1)
  const selected = authors.filter((a) => a.count === 1)
  for (const query of [(d) => repo.history({ all: !d.ref, ...d }), (d) => queryLog(repo, d)]) {
    assert.deepEqual((await query({ authors: selected })).list.map((c) => c.subject), ['其他作者', '同名'])
    assert.equal((await query({ mine: true })).list.length, 6)
    assert.equal((await query({ ref: 'refs/heads/main', author: 'Leo' })).list.length, 0)
    assert.equal((await query({ author: '--all' })).list.length, 0)
  }
  f.run('config', '--unset', 'user.email')
  await assert.rejects(repo.history({ all: true, mine: true }), /邮箱/)
})
const req = (s, ref, action = 'switch', name = '') => ({
  ref,
  action,
  name,
  stamp: s.stamp,
  oid: s.refs.find((r) => r.ref === ref)?.oid,
})
test('真实 Git 仓库，含空格和中文路径', async (t) => {
  const f = fixture(true)
  t.after(f.clean)
  const repo = new Repository(await rootOf(f.cwd))
  let s = await repo.state()
  await t.test('完整分支、同名远程、跟踪、最近检出', () => {
    assert.equal(s.refs.filter((r) => !r.remote).length, 127)
    assert.equal(s.refs.filter((r) => r.remote).length, 6)
    assert.ok(s.refs.find((r) => r.name === 'origin/main'))
    assert.equal(s.refs.find((r) => r.ref === s.current).ahead, 1)
    assert.equal(s.recent[0], 'main')
  })
  await t.test('提交与比较、首个提交、文件差异、逐行归属', async () => {
    const h = await repo.history({ all: true })
    assert.ok(h.list.some((r) => r.parents.length === 2))
    const v = await repo.compare({ ref: 'refs/heads/main' })
    assert.deepEqual([v.left, v.right], [2, 0])
    assert.ok(v.files.some((f) => f.path === '界面.ts'))
    assert.match((await repo.file({ ...v, path: '界面.ts' })).text, /-export const star/)
    const base = await repo.files({ oid: f.first })
    assert.match((await repo.file({ ...base, path: '界面.ts' })).text, /\+export/)
    assert.match((await repo.file({ ...base, path: '界面.ts', blame: true })).text, /林晓/)
  })
  await t.test('其他工作树占用、名称冲突和非法分支名', async () => {
    f.run('worktree', 'add', join(f.dir, '分支工作树'), 'develop')
    s = await repo.state()
    await assert.rejects(repo.prepare(req(s, 'refs/heads/develop')), /工作树/)
    await assert.rejects(repo.prepare(req(s, 'refs/remotes/origin/fix/dialog')), /同名/)
    for (const name of ['--orphan', 'a..b', 'HEAD', 'bad name', 'a\nb'])
      await assert.rejects(repo.prepare(req(s, s.current, 'create', name)))
  })
  await t.test('过期预览、原生冲突保护和重复确认', async () => {
    const p = await repo.prepare(req(s, 'refs/heads/main'))
    f.change('界面.ts', '保留我的文件\n')
    await assert.rejects(repo.apply(p.ticket), /工作区状态/)
    const dirty = await repo.prepare(req(await repo.state(), 'refs/heads/main'))
    assert.equal(dirty.dirty, 1)
    await assert.rejects(repo.apply(dirty.ticket), /overwritten|would be/)
    await assert.rejects(repo.apply(dirty.ticket), /失效/)
    assert.equal(f.run('branch', '--show-current'), 'feature/search')
    assert.ok(f.run('diff').includes('保留我的文件'))
    f.run('restore', '界面.ts')
  })
  await t.test('检出已跟踪分支、远程独有分支、创建新分支和抓取', async () => {
    async function perform(ref, action, name) {
      const p = await repo.prepare(req(await repo.state(), ref, action, name))
      return (await repo.apply(p.ticket)).name
    }
    assert.equal(await perform('refs/remotes/origin/main'), 'main')
    assert.equal(await perform('refs/remotes/origin/feature/remote-only'), 'feature/remote-only')
    assert.equal(f.run('rev-parse', '--abbrev-ref', '@{u}'), 'origin/feature/remote-only')
    assert.equal(await perform('refs/heads/main', 'create', '功能/测试'), '功能/测试')
    await repo.fetch()
    assert.equal(f.run('branch', '--show-current'), '功能/测试')
  })
  await t.test('外部变更会使目标预览失效，游离状态仍可恢复', async () => {
    const before = await repo.state()
    const p = await repo.prepare(req(before, 'refs/heads/feature/recent'))
    f.run('branch', '-f', 'feature/recent', 'HEAD')
    await assert.rejects(repo.apply(p.ticket), /目标分支已更新/)
    f.run('switch', '--detach', f.first)
    const detached = await repo.state()
    assert.equal(detached.current, '')
    const q = await repo.prepare(req(detached, 'refs/heads/main'))
    await repo.apply(q.ticket)
    assert.equal(f.run('branch', '--show-current'), 'main')
  })
  await t.test('上游领先与远端同名记录分别计算', async () => {
    f.run('switch', '-c', 'old-tip', f.first)
    f.run('branch', '--set-upstream-to=origin/main', 'old-tip')
    const data = await repo.state()
    const here = data.refs.find((x) => x.ref === data.current)
    assert.ok(here.behind > 0)
    assert.equal(here.ahead, 0)
  })
})

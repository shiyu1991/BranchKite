import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { Repository } from '../plugins/gittoolbox/git.mjs'
import { writeSetting } from '../plugins/gittoolbox/policy.mjs'
import { fixture } from './fixture.mjs'

function updateFixture(t) {
  const f = fixture()
  t.after(f.clean)
  const repo = new Repository(f.cwd)
  const oid = (ref) => f.run('rev-parse', ref)
  // Push by path so the local remote-tracking refs stay stale, as after a teammate's push.
  const remote = f.run('remote', 'get-url', 'origin')
  async function prepare(ref, upstream) {
    const s = await repo.state()
    const r = s.refs.find((x) => x.ref === ref)
    return repo.prepare({ action: 'updateBranch', ref, oid: r.oid, stamp: s.stamp, upstream: upstream ?? r.upstream })
  }
  return { ...f, repo, oid, remote, prepare }
}

test('更新其他分支会抓取实际跟踪的异名上游，确认后只快进所选分支', async (t) => {
  const { run, change, repo, oid, remote, prepare } = updateFixture(t)
  const ref = 'refs/heads/local-copy'
  run('branch', '--track', 'local-copy', 'origin/main')
  const before = oid(ref), head = oid('HEAD'), develop = oid('origin/develop')
  const next = run('commit-tree', 'main^{tree}', '-p', before, '-m', 'upstream only')
  run('push', remote, next + ':refs/heads/main', 'HEAD:refs/heads/develop')
  assert.equal(oid('origin/main'), before)
  change('theme.css', 'staged\n')
  run('add', 'theme.css')
  change('theme.css', 'unstaged\n')
  const staged = run('diff', '--cached'), unstaged = run('diff')
  const p = await prepare(ref)
  assert.ok(p.ticket)
  assert.equal(oid(ref), before)
  assert.equal(oid('origin/main'), next)
  assert.equal(oid('origin/develop'), develop)
  await repo.apply(p.ticket)
  assert.equal(oid(ref), next)
  assert.equal(oid('main'), before)
  assert.equal(run('branch', '--show-current'), 'feature/search')
  assert.equal(oid('HEAD'), head)
  assert.equal(run('diff', '--cached'), staged)
  assert.equal(run('diff'), unstaged)
  await assert.rejects(repo.apply(p.ticket))
  run('update-ref', '-d', 'refs/remotes/origin/main', next)
  const synced = await prepare(ref)
  assert.equal(synced.outcome, 'current')
  assert.ok(!synced.ticket)
  assert.equal(oid('origin/main'), next)
})

test('更新其他分支拒绝无效目标、分叉和已删除的上游', async (t) => {
  const { run, repo, oid, remote, prepare } = updateFixture(t)
  const main = 'refs/heads/main', before = oid(main)
  const target = { remote: 'origin', branch: 'main' }
  await assert.rejects(prepare('refs/heads/feature/search'))
  await assert.rejects(prepare('refs/remotes/origin/main', target))
  await assert.rejects(prepare('refs/heads/fix/dialog', target))
  await assert.rejects(prepare(main, { ...target, branch: 'develop' }))
  const divergent = run('commit-tree', 'main^{tree}', '-p', before, '-m', 'local only')
  run('branch', 'divergent', divergent)
  run('branch', '--set-upstream-to=origin/main', 'divergent')
  run('push', remote, 'HEAD:refs/heads/main', ':refs/heads/develop')
  await assert.rejects(prepare('refs/heads/divergent'), /分叉/)
  assert.equal(oid('divergent'), divergent)
  await assert.rejects(prepare('refs/heads/develop'), /远程/)
  await writeSetting(repo, 'policy', { protected: 'main' })
  await assert.rejects(prepare(main), /保护/)
  assert.equal(oid(main), before)
})

test('确认更新时复核服务器、跟踪关系和其他工作树占用', async (t) => {
  const { run, repo, oid, remote, prepare, dir } = updateFixture(t)
  const main = 'refs/heads/main', before = oid(main)
  run('push', remote, 'HEAD^:refs/heads/main')
  const first = await prepare(main)
  assert.ok(first.ticket)
  run('push', remote, 'HEAD:refs/heads/main')
  await assert.rejects(repo.apply(first.ticket))
  const second = await prepare(main)
  assert.ok(second.ticket)
  run('branch', '--set-upstream-to=origin/develop', 'main')
  await assert.rejects(repo.apply(second.ticket))
  run('branch', '--set-upstream-to=origin/main', 'main')
  const third = await prepare(main)
  assert.ok(third.ticket)
  run('worktree', 'add', join(dir, 'other'), 'main')
  await assert.rejects(repo.apply(third.ticket))
  await assert.rejects(prepare(main), /占用/)
  assert.equal(oid(main), before)
})

test('组合检出绑定原基线和目标上游，沿用本地保护和干净工作区限制', async (t) => {
  const { run, repo, change } = updateFixture(t)
  const state = await repo.state()
  function checkout(action, name) {
    const { ref, oid, upstream } = state.refs.find((r) => r.name === name)
    return repo.prepare({ action, ref, oid, upstream, stamp: state.stamp })
  }
  await assert.rejects(checkout('switchRebase', 'main'), /主分支/)
  await assert.rejects(checkout('switchUpdate', 'fix/dialog'), /上游/)
  await assert.rejects(checkout('switchRebase', 'origin/main'), /本地分支/)
  const rebase = await checkout('switchRebase', 'develop')
  assert.deepEqual(rebase.next, { ref: state.current, oid: state.oid })
  await writeSetting(repo, 'policy', { protected: 'develop' })
  await assert.rejects(repo.apply(rebase.ticket), /保护/)
  await writeSetting(repo, 'policy', { protected: '' })
  const update = await checkout('switchUpdate', 'develop')
  assert.deepEqual(update.next, { remote: 'origin', branch: 'develop' })
  run('branch', '--set-upstream-to=origin/main', 'develop')
  await assert.rejects(repo.apply(update.ticket), /上游/)
  change('draft.ts', '// work in progress')
  const dirty = await repo.state()
  await assert.rejects(repo.prepare({ action: 'switchRebase', ref: 'refs/heads/develop',
    oid: run('rev-parse', 'develop'), stamp: dirty.stamp }), /清理工作区/)
  assert.equal(run('branch', '--show-current'), state.label)
})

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

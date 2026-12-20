import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { fixture } from './fixture.mjs'
import { Repository } from '../plugins/gittoolbox/git.mjs'
import { queryLog } from '../plugins/gittoolbox/log.mjs'
import { commitTool } from '../plugins/gittoolbox/commit.mjs'
import { tasks } from '../plugins/gittoolbox/tasks.mjs'
import { defaults } from '../plugins/gittoolbox/policy.mjs'
import { redact, secret } from '../plugins/gittoolbox/safety.mjs'
import { conflictFile, conflictPlan, resolveFile } from '../plugins/gittoolbox/conflicts.mjs'
function setup(t) {
  const f = fixture()
  t.after(f.clean)
  const repo = new Repository(f.cwd)
  const api = (op, d) => tasks(repo, { home: f.dir }, op, d)
  const action = async (action, d = {}) => api('execute', await api('preview', { action, ...d }))
  return { ...f, repo, api, action }
}
test('同仓库多个面板和工作树的写入互斥，失败后释放', async (t) => {
  const f = setup(t)
  const path = join(f.dir, 'other')
  f.run('worktree', 'add', path, 'main')
  await assert.rejects(
    f.repo.exclusive(async () => {
      for (const root of [path, f.cwd])
        await assert.rejects(
          new Repository(root).exclusive(async () => {}),
          /面板/,
        )
      throw Error('模拟失败')
    }),
    /模拟失败/,
  )
  assert.equal(await new Repository(path).exclusive(async () => 1), 1)
})
test('已暂存版本保护、标题规则和同路径重建', async (t) => {
  const f = setup(t),
    path = 'theme.css'
  const prepare = async (action, options = {}) =>
    commitTool(f.repo, 'prepare', {
      action,
      stamp: (await f.repo.state()).stamp,
      items: [{ path }],
      message: 'fix: #2 title',
      ...options,
    })
  f.change(path, 'unique staged\n')
  f.run('add', path)
  f.change(path, 'unstaged\n')
  await assert.rejects(prepare('stage'), /不同版本/)
  assert.equal(f.run('show', ':theme.css'), 'unique staged')
  await f.action('policy', { policy: { ...defaults, issue: true } })
  await assert.rejects(prepare('commit', { staged: true, message: 'title\n\n#24' }), /标题/)
  f.run('restore', '--staged', path)
  f.run('rm', '-f', path)
  f.change(path, 'rebuilt\n')
  const s = await f.repo.state()
  assert.equal(s.changes.length, 1)
  assert.equal(s.changes[0].recreated, true)
  assert.match((await commitTool(f.repo, 'file', { path })).text, /rebuilt/)
  const p = await prepare('commit')
  await commitTool(f.repo, 'apply', p)
  assert.equal(f.run('show', 'HEAD:theme.css'), 'rebuilt')
})
test('异址推送拦截及哈希查询分页', async (t) => {
  const f = setup(t)
  f.run('remote', 'set-url', '--push', 'origin', join(f.dir, 'elsewhere.git'))
  const s = await f.repo.state()
  await assert.rejects(
    f.repo.prepare({ action: 'push', ref: s.current, oid: s.oid, stamp: s.stamp }),
    /推送和抓取/,
  )
  for (let n = 0; n < 4; n++) f.run('commit', '--allow-empty', '-m', 'deadbeef ' + n)
  const first = await queryLog(f.repo, { query: 'DEADBEEF', limit: 2 })
  assert.equal(first.more, true)
  const last = await queryLog(f.repo, { query: 'deadbeef', skip: 2, limit: 2 })
  assert.equal(last.more, false)
  assert.equal(last.list[0].subject, 'deadbeef 1')
})
test('工作树切换分支后快照仍阻止清理', async (t) => {
  const f = setup(t)
  const path = join(f.dir, 'extra')
  f.run('worktree', 'add', path, 'main')
  const r = new Repository(path)
  const p = await tasks(r, { home: f.dir }, 'preview', { action: 'snapshot' })
  await tasks(r, { home: f.dir }, 'execute', p)
  f.run('-C', path, 'switch', 'develop')
  const row = (await f.api('board')).items.find((t) => t.path === path)
  assert.equal(row.snapshots, 1)
})
test('冲突保存前发现覆盖，拒绝写入', async (t) => {
  const f = setup(t)
  const path = 'theme.css'
  f.run('switch', '-c', 'other')
  f.change(path, 'another')
  f.run('commit', '-am', 'other')
  f.run('switch', 'feature/search')
  f.change(path, 'here')
  f.run('commit', '-am', 'local')
  assert.throws(() => f.run('merge', 'other'))
  const prior = await conflictFile(f.repo, path)
  const p = await conflictPlan(f.repo, await f.repo.state(), {
    action: 'resolve',
    path,
    version: prior.version,
    text: 'selected',
  })
  f.change(path, 'external')
  await assert.rejects(resolveFile(f.repo, p), /改变/)
  assert.equal((await conflictFile(f.repo, path)).text, 'external')
})
test('草稿阻止敏感差异并过滤历史标题，日志去除凭据', async (t) => {
  const f = setup(t)
  const token = 'Bearer ' + 'a'.repeat(22)
  assert.ok(secret(token))
  assert.ok(!redact('authorization: ' + token).includes('aaaaaaaaa'))
  f.run('commit', '--allow-empty', '-m', token)
  const preview = async () =>
    commitTool(f.repo, 'draftPreview', {
      stamp: (await f.repo.state()).stamp,
      items: [{ path: 'theme.css' }],
    })
  f.change('theme.css', 'not sensitive')
  assert.ok(!(await preview()).examples.includes(token))
  f.change('theme.css', token)
  await assert.rejects(preview(), /敏感/)
})

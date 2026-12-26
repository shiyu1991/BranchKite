import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
import { Repository } from '../plugins/gittoolbox/git.mjs'
import { flow } from '../plugins/gittoolbox/flow.mjs'
import { commitTool } from '../plugins/gittoolbox/commit.mjs'
const setup = (t) => {
  const f = fixture()
  t.after(f.clean)
  const r = new Repository(f.cwd)
  const api = (op, d = {}) => flow(r, op, d)
  const prepare = async (action, d = {}) => api('prepare', { action, stamp: (await r.state()).stamp, ...d })
  const execute = (p) => api('execute', { ticket: p.ticket })
  const perform = async (a, d) => execute(await prepare(a, d))
  return { ...f, r, api, prepare, execute, perform }
}
test('首次发布、上游、快进、分叉和变基', async (t) => {
  const { run, change, prepare, perform, execute, api } = setup(t)
  const remote = { remote: 'origin', branch: 'topic/new', track: true }
  run('switch', '-c', 'topic/base')
  const p = await prepare('push', remote)
  assert.ok(!p.remoteOid)
  await execute(p)
  assert.equal(run('rev-parse', '--abbrev-ref', '@{u}'), 'origin/topic/new')
  await assert.rejects(execute(p))
  run('switch', '-c', 'other')
  change('r.md', 'r')
  run('add', '.')
  run('commit', '-m', 'remote addition')
  run('push', 'origin', 'HEAD:topic/new')
  run('switch', 'topic/base')
  await assert.rejects(prepare('push', remote), /远程/)
  const beforePull = run('rev-parse', 'HEAD')
  await perform('pull', remote)
  const recovery = (await api('recovery')).list.find(x => x.name)
  assert.equal(recovery.name, 'topic/base')
  assert.equal(recovery.oid, beforePull)
  assert.equal(run('show', 'HEAD:r.md'), 'r')
  run('switch', 'other')
  change('r.md', 'r2')
  run('commit', '-am', 'r2')
  run('push', 'origin', 'HEAD:topic/new')
  run('switch', 'topic/base')
  change('mine', 'mine')
  run('add', '.')
  run('commit', '-m', 'mine')
  await assert.rejects(prepare('pull', remote), /分叉/)
  await perform('pull', { ...remote, mode: 'rebase' })
  assert.equal(run('show', 'HEAD:r.md'), 'r2')
  assert.equal(run('log', '-1', '--format=%s'), 'mine')
  await assert.rejects(prepare('push', { ...remote, branch: '--all' }))
})
test('冲突三方预览，过期保护、手工编辑、继续及中止', async (t) => {
  const { run, change, prepare, perform, execute, api, r } = setup(t)
  const path = '界面.ts'
  run('switch', '-c', 'other')
  change(path, 'left\n')
  run('commit', '-am', 'left')
  run('switch', 'feature/search')
  change(path, 'right\n')
  run('commit', '-am', 'right')
  run('push', 'origin', 'other:refs/heads/incoming')
  const remote = { remote: 'origin', branch: 'incoming', mode: 'merge' }
  await assert.rejects(perform('pull', remote))
  assert.deepEqual((await r.state()).conflicts, [path])
  const file = await api('conflict', { path })
  assert.equal(file.ours.text, 'right\n')
  assert.equal(file.theirs.text, 'left\n')
  await assert.rejects(prepare('continue'))
  await assert.rejects(prepare('resolve', { path, version: file.version, text: file.text }))
  const expired = await prepare('ours', { path, version: file.version })
  change(path, 'external\n')
  await assert.rejects(execute(expired))
  await perform('abort')
  assert.equal(run('show', 'HEAD:' + path), 'right')
  await assert.rejects(perform('pull', remote))
  const current = await api('conflict', { path })
  await perform('resolve', { path, version: current.version, text: 'both\n' })
  await perform('continue')
  assert.equal(run('show', 'HEAD:' + path), 'both')
  assert.equal(run('status', '--porcelain'), '')
})
test('储藏列表、差异、序号过期、Apply、Pop、分支和删除', async (t) => {
  const { run, change, api, perform, prepare, execute, r } = setup(t)
  change('theme.css', 'custom')
  const p = await commitTool(r, 'prepare', {
    action: 'stash',
    stamp: (await r.state()).stamp,
    message: '自定义储藏',
    items: [{ path: 'theme.css' }],
  })
  await commitTool(r, 'apply', { ticket: p.ticket })
  const [first] = (await api('stashes')).list
  assert.match(first.title, /自定义储藏/)
  assert.match((await api('stashDiff', first)).text, /custom/)
  const stale = await prepare('drop', first)
  change('note.txt', 'sample')
  run('stash', 'push', '-u', '-m', 'second')
  await assert.rejects(execute(stale))
  const [newest, older] = (await api('stashes')).list
  await perform('apply', older)
  assert.match(run('diff'), /custom/)
  run('restore', 'theme.css')
  await perform('pop', newest)
  assert.ok(run('status', '--short').includes('note.txt'))
  run('add', 'note.txt')
  run('commit', '-m', 'note')
  await perform('branch', { ...first, name: 'saved/one' })
  assert.equal(run('branch', '--show-current'), 'saved/one')
  await perform('drop', first)
  assert.equal((await api('stashes')).list.length, 0)
})
test('自动刷新检测远程配置和未改变文件的合并操作', async (t) => {
  const { api, run, remote } = setup(t)
  const first = await api('poll')
  run('remote', 'add', 'extra', remote)
  const added = await api('poll', first)
  assert.ok(added.state?.remotes.includes('extra'))
  run('remote', 'set-url', 'extra', remote + '.new')
  const changed = await api('poll', added)
  assert.ok(changed.state)
  run('remote', 'remove', 'extra')
  assert.deepEqual((await api('poll', changed)).state.remotes, ['origin'])
  run('switch', '-c', 'empty-merge', 'main')
  run('commit', '--allow-empty', '-m', 'empty')
  run('switch', 'feature/search')
  const old = await api('poll')
  run('merge', '--no-ff', '--no-commit', 'empty-merge')
  const merging = await api('poll', old)
  assert.equal(merging.state?.operation, '合并')
  assert.equal((await api('poll', merging)).state, null)
  run('merge', '--abort')
  const done = await api('poll', merging)
  assert.ok(done.state && !done.state.operation)
})

test('自动刷新识别外部修改、二次编辑和切分支', async (t) => {
  const { api, change, run } = setup(t)
  const { key } = await api('poll')
  assert.equal((await api('poll', { key })).state, null)
  change('draft', 'one')
  const p = await api('poll', { key })
  assert.equal(p.state.changes[0].path, 'draft')
  change('draft', 'another change')
  assert.ok((await api('poll', p)).state)
  run('switch', 'main')
  assert.equal((await api('poll', p)).state.label, 'main')
})

test('变基中使用阶段 3，继续操作保留本地提交', async (t) => {
  const { run, change, api, perform, r } = setup(t)
  const path = '界面.ts'
  run('switch', '-c', 'target')
  change(path, 'target version\n')
  run('commit', '-am', 'target')
  run('switch', 'feature/search')
  change(path, 'local version\n')
  run('commit', '-am', 'local')
  assert.throws(() => run('rebase', 'target'))
  assert.equal((await r.state()).operation, '变基')
  const file = await api('conflict', { path })
  assert.equal(file.ours.text, 'target version\n')
  assert.equal(file.theirs.text, 'local version\n')
  await perform('theirs', { path, version: file.version })
  await perform('continue')
  assert.equal(run('show', 'HEAD:' + path), 'local version')
  assert.equal(run('branch', '--show-current'), 'feature/search')
})
test('远程在确认后更新时停止推送', async (t) => {
  const { run, change, prepare, execute } = setup(t)
  const plan = await prepare('push', { remote: 'origin', branch: 'feature/search' })
  run('push', 'origin', 'HEAD:feature/search')
  await assert.rejects(execute(plan))
})

test('限制抓取时发现远端全部分支并检出、后续可跟踪', async (t) => {
  const { run, api, prepare, execute } = setup(t)
  run('config', '--replace-all', 'remote.origin.fetch', '+refs/heads/main:refs/remotes/origin/main')
  run('update-ref', '-d', 'refs/remotes/origin/feature/remote-only')
  const x = (await api('discover', { remote: 'origin' })).list.find((x) => x.name === 'feature/remote-only')
  assert.ok(x)
  const p = await prepare('downloadSwitch', { remote: 'origin', ...x })
  assert.ok(p.extend)
  await execute(p)
  assert.equal(run('branch', '--show-current'), x.name)
  assert.equal(run('rev-parse', '--abbrev-ref', '@{u}'), 'origin/' + x.name)
  await assert.rejects(execute(p))
})
test('过期远程预览不切换，单独抓取不影响本地分支', async (t) => {
  const { run, api, prepare, execute, perform } = setup(t)
  const remote = 'origin',
    item = (await api('discover', { remote })).list.find((x) => x.name === 'feature/remote-only')
  const p = await prepare('downloadSwitch', { remote, ...item })
  run('push', remote, 'HEAD:refs/heads/' + item.name)
  await assert.rejects(execute(p), /变化/)
  await perform('download', { remote, name: item.name, oid: run('rev-parse', 'HEAD') })
  assert.equal(run('branch', '--show-current'), 'feature/search')
  await assert.rejects(api('discover', { remote: '--help' }))
})
test('撤销保留索引、恢复点可重建分支，禁止撤销已发布提交', async (t) => {
  const { run, api, prepare, perform } = setup(t)
  const oid = run('rev-parse', 'HEAD')
  await perform('undo')
  assert.equal(run('-c', 'core.quotePath=false', 'diff', '--cached', '--name-only'), '界面.ts')
  assert.equal(run('diff'), '')
  const point = (await api('recovery')).list[0]
  assert.equal(point.oid, oid)
  await perform('recover', { oid, name: 'restored' })
  assert.equal(run('rev-parse', 'restored'), oid)
  await assert.rejects(prepare('recover', { oid, name: 'restored' }))
  run('restore', '--source=HEAD', '--staged', '--worktree', '--', '界面.ts')
  await assert.rejects(prepare('undo'), /远程跟踪/)
})
test('从插件删除本地分支后可恢复，且不覆盖已有分支', async (t) => {
  const { r, run, api, perform } = setup(t)
  const s = await r.state(),
    item = s.refs.find((x) => x.name === 'fix/dialog')
  await r.apply((await r.prepare({ action: 'delete', stamp: s.stamp, ref: item.ref, oid: item.oid })).ticket)
  const point = (await api('recovery')).list.find((x) => x.name === item.name)
  await perform('recover', { oid: point.oid, name: point.name })
  assert.equal(run('rev-parse', point.name), item.oid)
})
test('草稿包含所选暂存差异，过期预览拦截，状态统计排除未跟踪文件', async (t) => {
  const { r, api, run, change } = setup(t)
  change('theme.css', 'selected\n')
  run('add', 'theme.css')
  change('theme.css', 'not included\n')
  change('omit', 'other content')
  const p = await commitTool(r, 'draftPreview', {
    items: [{ path: 'theme.css' }],
    stamp: (await r.state()).stamp,
    staged: true,
  })
  assert.match(p.text, /selected/)
  assert.doesNotMatch(p.text, /not included|other content/)
  const { generateDraft } = await import('../plugins/gittoolbox/draft.mjs')
  const draft = await generateDraft(p, 'en', async (prompt) => {
    assert.match(prompt, /selected/)
    assert.doesNotMatch(prompt, /not included/)
    return '  Update stylesheet  '
  })
  assert.equal(draft.message, 'Update stylesheet')
  const stats = await api('summary')
  assert.deepEqual([stats.plus, stats.minus, stats.untracked], [1, 1, 1])
  run('add', 'theme.css')
  await assert.rejects(commitTool(r, 'draftGenerate', { ticket: p.ticket, style: 'zh' }), /变化/)
  change('.env', 'password=x')
  await assert.rejects(
    commitTool(r, 'draftPreview', { items: [{ path: '.env' }], stamp: (await r.state()).stamp }),
    /敏感/,
  )
})

test('变更列表跨面板持久化、分支隔离和并发覆盖保护', async (t) => {
  const { lists } = await import('../plugins/gittoolbox/lists.mjs')
  const { dir, r, run } = setup(t)
  const data = {
    branch: 'refs/heads/feature/search',
    rev: 0,
    groups: [{ name: '主题', paths: ['theme.css'], thread: 'test' }],
  }
  await lists(dir, r, 'test', data)
  assert.deepEqual((await lists(dir, r, 'another', { branch: data.branch })).groups, data.groups)
  await assert.rejects(lists(dir, r, 'test', data), /其他面板/)
  run('switch', 'main')
  await assert.rejects(lists(dir, r, 'test', data), /分支已变化/)
  assert.deepEqual((await lists(dir, r, 'test', { branch: 'refs/heads/main' })).groups, [])
})

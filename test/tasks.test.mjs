import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { readFileSync, existsSync } from 'node:fs'
import { fixture } from './fixture.mjs'
import { Repository } from '../plugins/gittoolbox/git.mjs'
import { tasks } from '../plugins/gittoolbox/tasks.mjs'
import { projects, defaults } from '../plugins/gittoolbox/policy.mjs'
import { commitTool } from '../plugins/gittoolbox/commit.mjs'
function setup(t) {
  const f = fixture()
  t.after(f.clean)
  const db = new DatabaseSync(join(f.dir, 'state_5.sqlite'))
  db.exec('CREATE TABLE threads(id TEXT PRIMARY KEY,cwd TEXT,title TEXT,updated_at INTEGER,archived INTEGER)')
  db.close()
  const repo = new Repository(f.cwd),
    ctx = { home: f.dir }
  const api = (op, d = {}) => tasks(repo, ctx, op, d)
  const plan = (action, d = {}) => api('preview', { action, ...d })
  const run = (p) => api('execute', { ticket: p.ticket, confirmPath: p.path })
  const apply = async (a, d) => run(await plan(a, d))
  const create = () =>
    apply('create', { name: 'task/demo', title: '任务一', ref: 'HEAD', oid: f.run('rev-parse', 'HEAD') })
  return { ...f, repo, api, plan, execute: run, apply, create }
}
test('独立任务与未提交冲突预警，预演不改写分支', async (t) => {
  const f = setup(t),
    { path } = await f.create()
  assert.equal((await f.api('board')).items.find((x) => x.path === path).task.title, '任务一')
  const before = f.run('rev-parse', 'HEAD')
  f.change('theme.css', 'red\n')
  f.change('../' + path.split(/[\\/]/).at(-1) + '/theme.css', 'green\n')
  const data = await f.api('compare', { right: path })
  assert.ok(data.same.includes('theme.css'))
  assert.ok(data.conflicts.includes('theme.css'))
  assert.equal(f.run('rev-parse', 'HEAD'), before)
  assert.equal(f.run('diff', '--cached'), '')
  await assert.rejects(f.plan('merge', { right: path, oid: before, target: before }))
})
test('合并、恢复点、清理前推送与目录保护', async (t) => {
  const f = setup(t),
    { path } = await f.create()
  const target = f.run('rev-parse', 'HEAD')
  f.run('-C', path, 'commit', '--allow-empty', '-m', 'task')
  const oid = f.run('-C', path, 'rev-parse', 'HEAD')
  const p = await f.plan('merge', { right: path, oid, target })
  await f.execute(p)
  assert.equal(f.run('rev-parse', 'HEAD'), oid)
  assert.match(
    f.run('for-each-ref', '--format=%(objectname)', 'refs/gittoolbox/recovery'),
    new RegExp(target),
  )
  await assert.rejects(f.plan('clean', { path }))
  f.run('push', 'origin', 'task/demo')
  await assert.rejects(
    f.api('execute', { ticket: (await f.plan('clean', { path })).ticket, confirmPath: f.cwd }),
  )
  await f.apply('clean', { path })
  assert.equal(existsSync(path), false)
  assert.equal(f.run('rev-parse', 'task/demo'), oid)
})
test('快照排除敏感路径，单文件及完整恢复，保留索引，拦截过期确认', async (t) => {
  const f = setup(t)
  f.change('theme.css', 'blue\n')
  f.run('add', 'theme.css')
  f.change('theme.css', 'green\n')
  f.change('.env', 'SECRET=untouched')
  f.change('new.md', 'new')
  const snap = await f.plan('snapshot', { title: '起点' })
  assert.ok(snap.excluded.includes('.env'))
  await f.execute(snap)
  const first = (await f.api('board')).timeline[0]
  assert.equal(f.run('show', first.oid + ':theme.css'), 'green')
  await f.apply('rescue', first)
  assert.equal(f.run('rev-parse', 'restore/snapshot-' + first.at), first.oid)
  assert.equal(f.run('ls-tree', first.oid, '.env'), '')
  f.change('theme.css', 'yellow\n')
  const p = await f.plan('restore', { ref: first.ref, oid: first.oid })
  f.change('theme.css', 'brown\n')
  await assert.rejects(f.execute(p), /变化/)
  f.change('extra.md', 'later')
  await f.apply('restore', { ref: first.ref, oid: first.oid, file: 'theme.css' })
  assert.equal(readFileSync(join(f.cwd, 'theme.css'), 'utf8'), 'green\n')
  assert.equal(f.run('show', ':theme.css'), 'blue')
  await f.apply('restore', { ref: first.ref, oid: first.oid })
  assert.equal(existsSync(join(f.cwd, 'extra.md')), false)
  assert.ok(existsSync(join(f.cwd, '.env')))
  assert.equal((await f.api('board')).timeline.length, 3)
  await f.apply('policy', { policy: { ...defaults, limit: 1 } })
  await f.apply('trim')
  assert.equal((await f.api('board')).timeline.length, 1)
})
test('分支保护、提交规范、定时去重与多项目', async (t) => {
  const f = setup(t)
  await f.apply('policy', { policy: { ...defaults, protected: 'feature/*', snapshotMinutes: 5 } })
  f.change('theme.css', 'change')
  const data = {
    action: 'commit',
    stamp: (await f.repo.state()).stamp,
    items: [{ path: 'theme.css' }],
    message: 'oops',
  }
  await assert.rejects(commitTool(f.repo, 'prepare', data), /保护/)
  assert.ok((await f.api('tick')).oid)
  assert.ok((await f.api('tick')).skip)
  await f.apply('policy', { policy: { ...defaults, conventional: true, issue: true } })
  await assert.rejects(commitTool(f.repo, 'prepare', data), /Conventional/)
  assert.ok((await commitTool(f.repo, 'prepare', { ...data, message: 'fix: #1 修正' })).ticket)
  assert.equal((await projects(f.dir, 'pin', f.cwd)).items[0].branch, 'feature/search')
  assert.equal((await projects(f.dir, 'unpin', f.cwd)).items.length, 0)
})

test('升级失败恢复旧市场', async () => {
  const { switchMarket } = await import('../plugins/gittoolbox/updates.mjs')
  const calls = []
  const cli = async (...args) => {
    calls.push(args)
    if (args[2] === 'bad') throw Error('fail')
  }
  await assert.rejects(switchMarket(cli, 'previous', 'bad'), /回退/)
  assert.deepEqual(calls.at(-2), ['marketplace', 'add', 'previous'])
  assert.equal(calls.at(-1)[0], 'add')
})
test('面板校验失败时不能报告安装成功，恢复原市场', async () => {
  const { switchMarket } = await import('../plugins/gittoolbox/updates.mjs')
  const calls = []
  await assert.rejects(switchMarket(async (...args) => calls.push(args), 'previous', 'target', () => {
    throw Error('stale panel')
  }), /回退/)
  assert.deepEqual(calls.at(-2), ['marketplace', 'add', 'previous'])
})
test('从隔离标签安装包校验下载与过期保护', async (t) => {
  const { updates } = await import('../plugins/gittoolbox/updates.mjs')
  const { execFileSync } = await import('node:child_process')
  const f = setup(t)
  const { mkdirSync } = await import('node:fs')
  for (const dir of ['.agents/plugins', 'plugins/gittoolbox'])
    mkdirSync(join(f.cwd, dir), { recursive: true })
  f.change(
    '.agents/plugins/marketplace.json',
    JSON.stringify({
      name: 'branchkite-local',
      plugins: [{ name: 'branchkite-codex', source: { path: './plugins/gittoolbox' } }],
    }),
  )
  for (const name of ['server.mjs', 'panel.html', 'mcp.json']) f.change('plugins/gittoolbox/' + name, 'test')
  f.change('plugins/gittoolbox/plugin.json', JSON.stringify({ name: 'branchkite-codex', version: '1.0.0' }))
  f.run('add', '.')
  f.run('commit', '-m', 'release')
  f.run('tag', '-a', 'v1.0.0', '-m', 'annotated')
  f.run('push', 'origin', 'v1.0.0')
  const mirror = f.run('remote', 'get-url', 'origin')
  let root = f.cwd
  f.change('plugins/gittoolbox/plugin.json', JSON.stringify({ name: 'branchkite-codex', version: '1.0.1' }))
  const service = {
    cli: async (cmd, op, path) => {
      if (cmd === 'marketplace' && op === 'add') root = path
      return JSON.stringify({ marketplaces: [{ name: 'branchkite-local', root }] })
    },
    git: async (...args) =>
      execFileSync(
        'git',
        args.map((a) => {
          if (!a.startsWith('https://')) return a
          assert.equal(a, 'https://github.com/shiyu1991/BranchKiteForCodex.git')
          return mirror
        }),
        { encoding: 'utf8', cwd: f.dir, env: { ...process.env, GIT_ALLOW_PROTOCOL: 'file' } },
      ),
  }
  const api = (op, d = {}) => updates(f.repo, f.dir, op, d, service)
  assert.deepEqual(await api('local'), { current: 'v1.0.1', local: ['v1.0.1'] })
  const check = await api('check')
  assert.equal(check.current, 'v1.0.1')
  const release = check.releases[0]
  assert.equal(release.version, 'v1.0.0')
  await api('download', release)
  const preview = await api('preview', release)
  f.change('../gittoolbox-releases/v1.0.0/plugins/gittoolbox/panel.html', 'changed')
  await assert.rejects(api('install', preview), /变化/)
  f.change('../gittoolbox-releases/v1.0.0/plugins/gittoolbox/panel.html', 'test')
  await api('install', await api('preview', release))
  assert.deepEqual(await api('local'), { current: 'v1.0.0', local: ['v1.0.1', 'v1.0.0'] })
  await api('install', await api('preview', { version: 'v1.0.1' }))
  assert.equal(root, f.cwd)
  assert.equal((await api('local')).current, 'v1.0.1')
})

test('压缩只暂存，拣选只引入指定提交', async (t) => {
  const f = setup(t),
    { path } = await f.create(),
    target = f.run('rev-parse', 'HEAD')
  const add = (name) => {
    f.change('../' + path.split(/[\\/]/).at(-1) + '/' + name, name)
    f.run('-C', path, 'add', name)
    f.run('-C', path, 'commit', '-m', name)
    return f.run('-C', path, 'rev-parse', 'HEAD')
  }
  const first = add('part1.txt'),
    oid = add('part2.txt')
  await f.apply('pick', { right: path, oid, target, ids: [first] })
  assert.equal(f.run('ls-files', 'part2.txt'), '')
  const current = f.run('rev-parse', 'HEAD')
  await f.apply('squash', { right: path, oid, target: current })
  assert.equal(f.run('rev-parse', 'HEAD'), current)
  assert.equal(f.run('diff', '--cached', '--name-only'), 'part2.txt')
})

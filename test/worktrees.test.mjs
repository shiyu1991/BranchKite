import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { existsSync, mkdirSync, writeFileSync, unlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { fixture } from './fixture.mjs'
import { Repository } from '../plugins/gittoolbox/git.mjs'
import { treeTool } from '../plugins/gittoolbox/worktrees.mjs'

test('工作树管理和 Codex 会话', async (t) => {
  const f = fixture(),
    repo = new Repository(f.cwd)
  const db = new DatabaseSync(join(f.dir, 'state_5.sqlite'))
  t.after(() => {
    db.close()
    f.clean()
  })
  db.exec(
    'CREATE TABLE threads (id TEXT PRIMARY KEY,cwd TEXT,name TEXT,title TEXT,updated_at INTEGER,archived INTEGER)',
  )
  function chat(cwd, name, archive = 0) {
    const id = randomUUID()
    db.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?)').run(id, cwd, name, '样例', 1737000000, archive)
    return id
  }
  const ctx = { thread: chat(f.cwd, '当前开发'), suggested: f.cwd, home: f.dir }
  const api = (op, data = {}) => treeTool(repo, ctx, op, data)
  const ask = (action, r) => api('prepare', { action, path: r.path, oid: r.oid })
  const apply = (p) => api('apply', { ticket: p.ticket, confirmPath: p.path })
  const list = async () => (await api('list')).items
  const oid = f.run('rev-parse', 'HEAD')
  let other
  await t.test('创建后原工作区不变，禁止越界与重名', async () => {
    const input = {
      action: 'create',
      mode: 'branch',
      ref: 'HEAD',
      oid,
      name: 'topic/功能',
      folder: '第二 工作树',
    }
    await assert.rejects(api('prepare', { ...input, folder: '../bad' }))
    const p = await api('prepare', input)
    await apply(p)
    await assert.rejects(apply(p))
    other = (await list()).find((r) => r.branch === input.name)
    assert.equal(other.path, join(f.dir, input.folder))
    assert.equal(f.run('branch', '--show-current'), 'feature/search')
    await assert.rejects(api('prepare', input))
    await assert.rejects(ask('remove', (await list())[0]))
  })
  await t.test('子目录关联、归档与同名前缀隔离', async () => {
    const sub = join(other.path, '子目录')
    mkdirSync(sub)
    const id = chat(sub, '检查接口')
    chat(other.path, '第二个任务')
    chat(other.path, '旧任务', 1)
    chat(other.path + '2', '不相关项目')
    const nested = join(other.path, 'nested')
    mkdirSync(nested)
    mkdirSync(join(nested, '.git'))
    chat(nested, '其他仓库')
    const all = await list(),
      r = all.find((r) => r.path === other.path)
    assert.equal(r.activeCount, 2)
    assert.equal(r.chats.length, 3)
    assert.equal(all[0].here, true)
    assert.equal(r.chats.find((c) => c.id === id).subdir, '子目录')
    assert.equal((await api('link', { path: r.path, id })).url, 'codex://threads/' + id)
    assert.equal(
      (await api('link', { path: r.path })).url,
      'codex://threads/new?path=' + encodeURIComponent(r.path),
    )
    await assert.rejects(api('link', { path: r.path, id: ctx.thread }))
    await assert.rejects(ask('remove', r), /会话/)
  })
  await t.test('锁定与解锁，复核状态', async () => {
    await apply(await ask('lock', other))
    assert.ok((await list())[1].locked)
    await assert.rejects(ask('remove', other), /锁定/)
    await apply(await ask('unlock', other))
    assert.equal((await list())[1].locked, false)
  })
  await t.test('新建游离与已有分支工作树，拒绝重复检出', async () => {
    const source = {
      action: 'create',
      mode: 'existing',
      ref: 'refs/heads/main',
      oid: f.run('rev-parse', 'main'),
      folder: '旧分支',
    }
    await apply(await api('prepare', source))
    await assert.rejects(api('prepare', { ...source, folder: '重复' }))
    const p = await api('prepare', { ...source, mode: 'detached', folder: '无分支' })
    await apply(p)
    const tree = (await list()).find((r) => r.path === p.path)
    assert.equal(tree.branch, '')
    f.run('-C', tree.path, 'commit', '--allow-empty', '-m', 'only in detached worktree')
    const orphan = (await list()).find((t) => t.path === tree.path)
    await assert.rejects(ask('remove', orphan), /游离提交/)
    f.run('-C', tree.path, 'branch', 'preserved-head', orphan.oid)
    tree.oid = orphan.oid
    await apply(await ask('remove', tree))
    assert.equal(existsSync(tree.path), false)
  })
  await t.test('忽略文件、工作区改动、移除预览过期和保留分支', async () => {
    const r = (await list()).find((r) => r.branch === 'main')
    const p = await ask('remove', r)
    writeFileSync(join(r.path, 'local'), 'untracked')
    await assert.rejects(apply(p), /改动/)
    assert.equal((await list()).find((t) => t.path === r.path).dirty, 1)
    f.change('.git/info/exclude', 'local\n')
    await assert.rejects(ask('remove', r), /忽略/)
    unlinkSync(join(r.path, 'local'))
    const clean = await ask('remove', r)
    await assert.rejects(api('apply', { ticket: clean.ticket }), /路径/)
    await apply(await ask('remove', r))
    assert.equal(existsSync(r.path), false)
    assert.ok(f.run('rev-parse', 'main'))
  })
})

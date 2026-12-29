import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
import { Repository } from '../plugins/gittoolbox/git.mjs'
import { commitTool } from '../plugins/gittoolbox/commit.mjs'
import { chmodSync, writeFileSync, mkdirSync, unlinkSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileStatus } from '../ui/file-status.js'

test('文件名状态区分完整改动、仅暂存、提交记录和冲突', () => {
  for (const [xy, expected] of [
    ['??', 'untracked'], ['A ', 'added'], ['AM', 'added'], [' M', 'modified'], ['MM', 'modified'],
    [' T', 'modified'], ['MD', 'deleted'], ['AD', 'deleted'], ['RM', 'renamed'], ['RD', 'deleted'],
    ['A', 'added'], ['M', 'modified'], ['D', 'deleted'], ['R100', 'renamed'], ['C', 'copied'],
  ]) assert.equal(fileStatus({ xy }), expected, xy)
  for (const xy of ['AA', 'DD', 'AU', 'UA', 'UD', 'DU', 'UU']) {
    assert.equal(fileStatus({ xy }), 'conflict', xy)
    assert.equal(fileStatus({ xy }, true), 'conflict', xy)
  }
  assert.equal(fileStatus({ xy: 'AD' }, true), 'added')
  assert.equal(fileStatus({ xy: 'MD' }, true), 'modified')
  const rebuilt = { xy: 'D ', recreated: true }
  assert.equal(fileStatus(rebuilt), 'recreated')
  assert.equal(fileStatus(rebuilt, true), 'deleted')
})

test('改名后重建原路径，单选改名不得带入重建的文件', async (t) => {
  const f = fixture(), repo = new Repository(f.cwd)
  t.after(f.clean)
  f.run('mv', 'theme.css', 'layout.css')
  f.change('theme.css', 'unselected\n')
  const prepare = async (action, paths) => commitTool(repo, 'prepare', {
    action, items: paths.map(path => ({ path })), message: 'rename', stamp: (await repo.state()).stamp,
  })
  await assert.rejects(prepare('commit', ['theme.css']), /重命名/)
  for (const action of ['stage', 'commit']) {
    const plan = await prepare(action, ['layout.css'])
    assert.doesNotMatch(plan.text, /unselected/)
    await commitTool(repo, 'apply', { ticket: plan.ticket })
    assert.equal(f.run('ls-files', 'theme.css'), '')
    assert.equal(readFileSync(join(f.cwd, 'theme.css'), 'utf8'), 'unselected\n')
  }
  assert.equal(f.run('status', '--short'), '?? theme.css')
  assert.equal(f.run('ls-tree', '--name-only', 'HEAD', '--', 'theme.css'), '')
  assert.equal(f.run('show', 'HEAD:layout.css'), f.run('show', 'HEAD^:theme.css'))
  f.run('mv', 'layout.css', 'new.css')
  f.change('layout.css', 'explicitly selected\n')
  const plan = await prepare('commit', ['layout.css', 'new.css'])
  await commitTool(repo, 'apply', { ticket: plan.ticket })
  assert.equal(f.run('show', 'HEAD:layout.css'), 'explicitly selected')
})

test('新增后删除的 AD 文件可以取消暂存，工作区不复建文件', async (t) => {
  const f = fixture(), repo = new Repository(f.cwd)
  t.after(f.clean)
  for (const orphan of [false, true]) {
    if (orphan) f.run('switch', '--orphan', 'orphan')
    f.change('ad.txt', 'only in index\n')
    f.run('add', 'ad.txt')
    unlinkSync(join(f.cwd, 'ad.txt'))
    const state = await repo.state()
    assert.equal(state.changes[0].xy, 'AD')
    const data = { items: [{ path: 'ad.txt' }], stamp: state.stamp }
    const plan = await commitTool(repo, 'prepare', { ...data, action: 'unstage' })
    assert.match(plan.summary, /删除/)
    assert.match(plan.text, /only in index/)
    await commitTool(repo, 'apply', { ticket: plan.ticket })
    assert.equal(f.run('status', '--short'), '')
  }
})

test('提交管理使用隔离的工作树和本地远程', async (t) => {
  const f = fixture(),
    repo = new Repository(f.cwd)
  t.after(f.clean)
  const file = (path) => commitTool(repo, 'file', { path })
  const prepare = async (paths, opts = {}) =>
    commitTool(repo, 'prepare', {
      action: 'commit',
      message: '选择提交',
      items: paths.map((path) => ({ path })),
      stamp: (await repo.state()).stamp,
      ...opts,
    })
  const apply = (plan) => commitTool(repo, 'apply', { ticket: plan.ticket })
  const perform = async (paths, opts) => apply(await prepare(paths, opts))
  await t.test('不混入其他暂存、未暂存和未跟踪内容', async () => {
    f.change('note one.txt', 'only this\n')
    f.change('界面.ts', 'other\n')
    f.run('add', '界面.ts')
    f.change('theme.css', 'body{color:red}\n')
    f.change('other.txt', 'not included')
    await perform(['note one.txt'])
    assert.equal(f.run('show', '--pretty=', '--name-only', 'HEAD'), 'note one.txt')
    assert.match(f.run('diff', '--cached'), /other/)
    assert.match(f.run('diff'), /body/)
    assert.equal(f.run('ls-files', 'other.txt'), '')
  })
  await t.test('旧内容与确认重放被拦截', async () => {
    const p = await prepare(['theme.css'])
    f.change('theme.css', 'newer\n')
    await assert.rejects(apply(p), /更新/)
    await assert.rejects(apply(p), /失效/)
  })
  await t.test('仅提交已暂存版本，保留同文件未暂存修改', async () => {
    f.change('界面.ts', 'newer\n')
    await assert.rejects(prepare(['界面.ts']), /部分暂存/)
    await perform(['界面.ts'], { staged: true })
    assert.equal(f.run('show', 'HEAD:界面.ts'), 'other')
    assert.match(f.run('diff'), /newer/)
  })
  await t.test('按行选择并暂存、取消暂存', async () => {
    f.change('界面.ts', 'other\nsecond\nthird\n')
    const p = await file('界面.ts')
    const lines = [p.text.split('\n').indexOf('+second')]
    const items = [{ path: '界面.ts', lines, hash: p.hash }]
    await perform([], { items, action: 'stage' })
    assert.equal(f.run('show', ':界面.ts'), 'other\nsecond')
    await perform(['界面.ts'], { action: 'unstage' })
    assert.equal(f.run('diff', '--cached'), '')
    await perform([], { items })
    assert.equal(f.run('show', 'HEAD:界面.ts'), 'other\nsecond')
    assert.match(f.run('diff'), /third/)
  })
  await t.test('修正提交、推送预览与目标核对', async () => {
    const old = f.run('rev-parse', 'HEAD^')
    await perform([], { amend: true, message: '修正标题' })
    assert.equal(f.run('log', '-1', '--format=%s'), '修正标题')
    assert.equal(f.run('rev-parse', 'HEAD^'), old)
    const state = await repo.state(),
      p = await repo.prepare({ ref: state.current, oid: state.oid, action: 'push', stamp: state.stamp })
    assert.match(p.outgoing, /修正标题/)
    assert.match(p.outgoing, /选择提交/)
    await repo.apply(p.ticket)
    assert.equal(f.run('rev-parse', '@{u}'), state.oid)
  })
  await t.test('撤销保留备份，未选文件保持不变', async () => {
    await perform(['theme.css'], { action: 'restore' })
    assert.equal(f.run('diff', '--', 'theme.css'), '')
    assert.match(f.run('diff', '--', '界面.ts'), /third/)
    assert.match(f.run('status', '--short'), /other.txt/)
    await perform(['界面.ts', 'other.txt'], { action: 'stash' })
    assert.equal(f.run('status', '--short'), '')
    await perform([], { action: 'applyStash' })
    assert.match(f.run('status', '--short'), /other.txt/)
    assert.match(f.run('diff'), /third/)
  })
  await t.test('新文件预览、暂存、删除提交', async () => {
    const p = await file('other.txt')
    assert.match(p.text, /not included/)
    await perform(['other.txt'], { action: 'stage' })
    await perform(['other.txt'], { staged: true })
    f.run('rm', 'other.txt')
    await perform(['other.txt'])
    assert.equal(f.run('ls-files', 'other.txt'), '')
    f.change('other.txt', 'still here')
  })
  await t.test('敏感路径需要额外确认', async () => {
    f.change('.env', 'DEMO=true')
    const p = await prepare(['.env'])
    assert.deepEqual(p.risks, ['.env'])
    await assert.rejects(apply(p), /敏感/)
  })
  await t.test('提交钩子拒绝时原暂存区和 HEAD 不变', async () => {
    const hooks = join(f.dir, 'test-hooks')
    mkdirSync(hooks)
    const path = join(hooks, 'pre-commit')
    writeFileSync(path, '#!/bin/sh\nexit 1\n')
    chmodSync(path, 0o755)
    f.run('config', 'core.hooksPath', hooks)
    f.run('add', 'other.txt')
    const before = f.run('write-tree'),
      oid = f.run('rev-parse', 'HEAD')
    await assert.rejects(perform(['界面.ts']))
    assert.equal(before, f.run('write-tree'))
    assert.equal(oid, f.run('rev-parse', 'HEAD'))
  })
})

test('首次提交与多块选取', async (t) => {
  const f = fixture()
  t.after(f.clean)
  const repo = new Repository(f.cwd)
  f.run('switch', '--orphan', 'initial')
  const lines = Array.from({ length: 32 }, (_, i) => String(i))
  f.change('sample.txt', lines.join('\n') + '\n')
  async function submit(item) {
    const p = await commitTool(repo, 'prepare', {
      action: 'commit',
      message: 'first',
      items: [item],
      stamp: (await repo.state()).stamp,
    })
    await commitTool(repo, 'apply', { ticket: p.ticket })
  }
  await submit({ path: 'sample.txt' })
  lines[1] = 'skip'
  lines[26] = 'keep'
  f.change('sample.txt', lines.join('\n') + '\n')
  const patch = await commitTool(repo, 'file', { path: 'sample.txt' })
  const rows = patch.text.split('\n')
  await submit({ path: 'sample.txt', hash: patch.hash, lines: [rows.indexOf('-26'), rows.indexOf('+keep')] })
  assert.match(f.run('show', 'HEAD:sample.txt'), /keep/)
  assert.doesNotMatch(f.run('show', 'HEAD:sample.txt'), /skip/)
})

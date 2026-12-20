import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
import { Repository } from '../plugins/gittoolbox/git.mjs'
import { organize } from '../plugins/gittoolbox/organize.mjs'
import { studio, runReview } from '../plugins/gittoolbox/studio.mjs'
function setup(t) {
  const f = fixture()
  t.after(f.clean)
  const r = new Repository(f.cwd)
  const list = async () => (await organize(r, 'list', {})).list.map(({ oid }) => ({ oid, mode: 'pick' }))
  const preview = async (steps, message = '', action = 'rewrite') =>
    organize(r, 'preview', { steps, message, action, stamp: (await r.state()).stamp })
  const apply = (p) => organize(r, 'execute', { ticket: p.ticket })
  const add = (name) => {
    f.change(name, name)
    f.run('add', name)
    f.run('commit', '-m', name)
  }
  return { ...f, r, list, preview, apply, add }
}
test('标签、短哈希、合并基点、工作区和空白过滤', async (t) => {
  const { r, run, change, first } = setup(t)
  run('tag', '-a', 'v1', '-m', 'release', first)
  const a = await studio(r, 'compare', { from: 'refs/tags/v1', to: 'HEAD' })
  assert.ok(a.files.some((x) => x.path === 'theme.css'))
  assert.equal(a.from, first)
  const b = await studio(r, 'compare', { from: first.slice(0, 9), to: 'refs/heads/main', mergeBase: true })
  assert.equal(b.from, first)
  await assert.rejects(studio(r, 'compare', { from: '--help', to: 'HEAD' }))
  change('theme.css', 'body   { color: #224; }\n')
  const c = await studio(r, 'compare', { from: 'HEAD', to: 'WORK' })
  assert.equal(c.files.length, 1)
  assert.match((await r.file({ ...c, path: 'theme.css' })).text, /@@/)
  assert.equal((await r.file({ ...c, path: 'theme.css', space: 'all' })).text, '')
  const args = { pair: a.pair, path: 'theme.css' }
  const p = await r.file(args)
  assert.equal(p, await r.file(args))
})
test('整理本地提交，合并与改写说明，保存恢复点，阻止重放', async (t) => {
  const { list, preview, apply, run, add } = setup(t)
  add('second.txt')
  const before = run('rev-parse', 'HEAD')
  const steps = await list()
  assert.equal(steps.length, 2)
  steps[0].mode = 'reword'
  steps[1].mode = 'fixup'
  const p = await preview(steps, '整理功能与说明')
  await apply(p)
  assert.equal(run('log', '-1', '--format=%s'), '整理功能与说明')
  assert.equal(run('rev-list', '--count', '@{u}..HEAD'), '1')
  assert.equal(run('diff', before, 'HEAD'), '')
  assert.match(run('for-each-ref', '--format=%(objectname)', 'refs/gittoolbox/recovery'), new RegExp(before))
  await assert.rejects(apply(p))
})
test('重排与移除、过期预览、已发布保护', async (t) => {
  const { list, preview, apply, run, add, change } = setup(t)
  add('A.txt')
  add('B.txt')
  const steps = await list()
  steps[1].mode = 'drop'
  steps.reverse()
  const stale = await preview(steps)
  change('changed.txt', 'x')
  await assert.rejects(apply(stale))
  run('add', 'changed.txt')
  run('commit', '-m', 'more')
  const next = await list()
  await apply(await preview([...steps, next.at(-1)]))
  assert.equal(run('ls-files', 'A.txt'), '')
  assert.equal(run('log', '-1', '--format=%s', 'HEAD~2'), 'B.txt')
  run('push', 'origin', 'HEAD:refs/heads/published')
  assert.equal((await list()).length, 0)
  await assert.rejects(preview(next))
})
test('按顺序批量拣选', async (t) => {
  const { run, add, preview, apply } = setup(t)
  run('switch', '-c', 'source')
  add('one')
  const a = run('rev-parse', 'HEAD')
  add('two')
  const b = run('rev-parse', 'HEAD')
  run('switch', 'feature/search')
  await apply(await preview([{ oid: a }, { oid: b }], '', 'batch'))
  assert.equal(run('log', '-2', '--format=%s'), 'two\none')
})
test('AI 审查范围、过期检查、敏感内容与结果校验', async (t) => {
  const { r, change, run } = setup(t)
  change('theme.css', 'selected\n')
  change('omit.txt', 'hidden')
  const p = await studio(r, 'preview', { items: [{ path: 'theme.css' }], stamp: (await r.state()).stamp })
  assert.match(p.text, /selected/)
  assert.doesNotMatch(p.text, /hidden/)
  const rows = [{ path: 'theme.css', line: 1, severity: '中', issue: '测试', fix: '建议' }]
  assert.deepEqual(await runReview(p, async () => JSON.stringify(rows)), { rows })
  await assert.rejects(runReview(p, async () => JSON.stringify([{ ...rows[0], path: 'omit.txt' }])))
  change('theme.css', 'updated\n')
  await assert.rejects(studio(r, 'review', { ticket: p.ticket }), /变化/)
  change('.env', 'token=test')
  run('add', '.env')
  await assert.rejects(studio(r, 'preview', { from: 'HEAD', to: 'WORK' }), /敏感/)
})

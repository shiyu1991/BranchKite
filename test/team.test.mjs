import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
import { Repository } from '../plugins/gittoolbox/git.mjs'
import { team } from '../plugins/gittoolbox/team.mjs'
import { parseRemote, connect, redact, transport } from '../plugins/gittoolbox/forge.mjs'
const sha = 'a'.repeat(40),
  base = 'b'.repeat(40),
  patch = '@@ -1 +1 @@\n-a\n+b'
test('SSH、企业域名与嵌套项目识别，临时日志链接不传认证', async () => {
  assert.equal(parseRemote('git@gitlab.example.invalid:org/g/repo.git').project, 'org/g/repo')
  assert.equal(
    parseRemote('ssh://git@github.example.invalid:2222/user/app.git').host,
    'github.example.invalid',
  )
  assert.equal(
    parseRemote('https://gitlab.example.invalid:8443/team/project.git').host,
    'gitlab.example.invalid:8443',
  )
  assert.equal(parseRemote('file:///tmp/repo'), null)
  assert.doesNotMatch(redact('token=example123\nhttps://u:pass@test.invalid/'), /example123|pass/)
  const req = transport(
    { kind: 'github', project: 'org/repo', host: 'github.com' },
    'fake-secret',
    async (url, opts) => {
      if (url.includes('api.github.com'))
        return new Response(null, { status: 302, headers: { location: 'https://download.invalid/path' } })
      assert.equal(opts.headers, undefined)
      return new Response('log fake-secret')
    },
  )
  assert.equal(await req('/actions/jobs/1/logs'), 'log ***')
})
for (const gh of [true, false])
  test((gh ? 'GitHub' : 'GitLab') + ' 创建、评论、审批、合并、运行重试、AI 和过期保护', async (t) => {
    const f = fixture()
    t.after(f.clean)
    const repo = new Repository(f.cwd),
      kind = gh ? 'github' : 'gitlab',
      calls = []
    f.run(
      'remote',
      'add',
      'web',
      gh ? 'git@github.com:team/app.git' : 'https://gitlab.example.invalid/g/team/app.git',
    )
    let tip = sha
    const platform = async (url, opts) => {
      const path = new URL(url).pathname
      assert.equal(opts.headers.Authorization, 'Bearer fake')
      assert.ok(
        gh
          ? url.startsWith('https://api.github.com/')
          : url.startsWith('https://gitlab.example.invalid/api/v4/'),
      )
      if (!gh && path !== '/api/v4/user') assert.ok(path.includes('g%2Fteam%2Fapp'))
      const mr = gh
        ? {
            number: 7,
            title: 'change',
            state: 'open',
            head: { ref: 'dev', sha: tip },
            base: { ref: 'main', sha: base },
            user: { login: 'alex' },
          }
        : {
            iid: 7,
            title: 'change',
            state: 'opened',
            sha: tip,
            source_branch: 'dev',
            target_branch: 'main',
            author: { username: 'alex' },
            diff_refs: { head_sha: tip, base_sha: base, start_sha: base },
          }
      const ci = {
        id: 12,
        sha: tip,
        head_sha: tip,
        status: gh ? 'failure' : 'failed',
        ref: 'dev',
        head_branch: 'dev',
      }
      const files = [{ new_path: 'a.ts', old_path: 'a.ts', filename: 'a.ts', patch, diff: patch }]
      let result = { id: 1, default_branch: 'main' }
      if (opts.method !== 'GET') {
        calls.push({ path, method: opts.method, body: opts.body && JSON.parse(opts.body) })
        result = { number: 7, iid: 7, merged: true }
      } else if (path.endsWith('/user')) result = { username: 'alex', login: 'alex' }
      else if (/\/(pulls|merge_requests)$/.test(path)) result = [mr]
      else if (/\/(pulls|merge_requests)\/7$/.test(path)) result = mr
      else if (/\/(diffs|files)$/.test(path)) result = files
      else if (path.endsWith('/discussions')) result = [{ id: 'thread', notes: [{ id: 4, body: 'note' }] }]
      else if (path.endsWith('/comments')) result = [{ id: 4, path: 'a.ts', body: 'note' }]
      else if (path.endsWith('/approvals')) result = { approved_by: [] }
      else if (/\/(reviews|commits)$/.test(path)) result = []
      else if (path.endsWith('/issues')) result = [{ number: 2, iid: 2, title: 'work' }]
      else if (path.includes('/branches/'))
        result = {
          commit: { sha: path.endsWith('main') ? base : tip, id: path.endsWith('main') ? base : tip },
        }
      else if (path.includes('/compare')) result = { files, diffs: files }
      else if (/\/(runs|pipelines)$/.test(path)) result = gh ? { workflow_runs: [ci] } : [ci]
      else if (path.endsWith('/12')) result = ci
      else if (path.endsWith('/jobs')) result = gh ? { jobs: [{ id: 88 }] } : [{ id: 88 }]
      else if (/\/(trace|logs)$/.test(path)) return new Response('failure\nTOKEN=secret-value')
      return Response.json(result)
    }
    const model = async (prompt) =>
      prompt.includes('数组')
        ? '[{"severity":"低","path":"a.ts","line":1,"issue":"x","fix":"y"}]'
        : prompt.includes('构建日志')
          ? 'analysis'
          : '新标题\n验证建议'
    let key
    const api = (op, d = {}) =>
      team(repo, op, { key, ...d }, (x) => connect(x, platform, async () => 'fake'), model)
    key = (await api('info')).remotes.find((r) => r.name === 'web').key
    await api('connect', { kind, remote: 'web' })
    const board = await api('board')
    assert.equal((await api('issues')).items[0].id, 2)
    assert.equal((await api('watch', { branch: 'dev' })).focus.prs[0].source, 'dev')
    assert.equal((await api('search', { query: 'dev' })).prs.length, 1)
    assert.equal((await api('pipeline', { id: 12 })).jobs[0].id, 88)
    assert.equal(board.prs[0].source, 'dev')
    assert.equal(board.runs[0].id, 12)
    const preview = (action, d = {}) => api('preview', { id: 7, sha, action, ...d })
    const execute = (p) => api('execute', { ticket: p.ticket })
    const go = async (a, d) => execute(await preview(a, d))
    const pair = { source: 'dev', target: 'main' }
    const draft = await go('draft', pair)
    assert.equal(draft.title, '新标题')
    await go('create', { ...pair, ...draft, draft: true })
    assert.ok(gh ? calls.at(-1).body.draft : calls.at(-1).body.title.startsWith('Draft: '))
    assert.equal((await go('review')).rows.length, 1)
    await go('inline', { path: 'a.ts', line: 1, body: 'note' })
    assert.equal(gh ? calls.at(-1).body.line : calls.at(-1).body.position.new_line, 1)
    await assert.rejects(preview('inline', { path: 'a.ts', line: 12, body: 'bad' }))
    await go('reply', { reply: gh ? 4 : 'thread', body: 'ok' })
    await go('changes', { body: 'fix' })
    await go('comment', { body: 'message' })
    const snapshot = await api('detail', { id: 7 })
    await assert.rejects(preview('edit', { previous: 'mismatch', title: 'new', body: 'updated' }), /已变化/)
    await go('edit', { previous: snapshot.previous, title: 'updated', body: 'details' })
    assert.equal(calls.at(-1).body.title, 'updated')
    await go('approve')
    await go('merge', { squash: true })
    assert.equal(calls.at(-1).body.sha, sha)
    await go('close')
    assert.equal((await go('analyze', { id: 12, job: 88 })).analysis, 'analysis')
    assert.doesNotMatch((await api('trace', { id: 12, job: 88 })).trace, /secret-value/)
    const retry = await preview('retry', { id: 12 })
    await execute(retry)
    await assert.rejects(execute(retry))
    const p = await preview('merge')
    tip = 'c'.repeat(40)
    await assert.rejects(execute(p), /变化/)
    f.run('remote', 'remove', 'web')
    await assert.rejects(api('board'), /变更/)
  })
test('本地远程配置和标签写入使用隔离裸仓库，禁止覆盖与泄露凭据', async (t) => {
  const f = fixture()
  t.after(f.clean)
  const repo = new Repository(f.cwd)
  const preview = async (action, d) =>
    team(repo, 'preview', { stamp: (await repo.state()).stamp, action, ...d })
  const go = async (action, d) => team(repo, 'execute', await preview(action, d))
  await assert.rejects(
    preview('remoteAdd', { remote: 'web', url: 'https://user:pass@gitlab.invalid/a/b.git' }),
  )
  await go('remoteAdd', { remote: 'web', url: 'https://gitlab.invalid/a/b.git' })
  await go('remoteEdit', { remote: 'web', url: 'git@github.com:team/example.git' })
  await go('remoteRemove', { remote: 'web' })
  f.run('update-ref', 'refs/remotes/origin/obsolete', f.first)
  await go('remotePrune', { remote: 'origin' })
  assert.equal(f.run('for-each-ref', 'refs/remotes/origin/obsolete'), '')
  await go('tagCreate', { tag: 'v1', message: '发布' })
  const args = { remote: 'origin', tag: 'v1', oid: f.run('rev-parse', 'refs/tags/v1') }
  await go('tagPush', args)
  await assert.rejects(preview('tagPush', args))
  await go('tagRemove', args)
  await go('tagCheckout', args)
  assert.equal(f.run('branch', '--show-current'), '')
  await go('tagDelete', args)
  assert.equal(f.run('tag'), '')
})

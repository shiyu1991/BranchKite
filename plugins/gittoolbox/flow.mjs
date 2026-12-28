import { tr } from './i18n.mjs'
import { backup } from './navigator.mjs'
import { enforce } from './policy.mjs'
import { navigationPlan, navigate, recovery, discover, summary } from './navigator.mjs'
import { randomUUID, createHash } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { checkDirectPull, syncPlan } from './sync.mjs'
import { conflictFile, conflictPlan, resolveFile, suggestMerge } from './conflicts.mjs'
const pending = new WeakMap()
function check(ok, msg) {
  if (!ok) throw Error(msg)
}
const sha = (s) => createHash('sha256').update(s).digest('hex')
export async function stashList(repo) {
  const raw = await repo.run(['stash', 'list', '--format=%H%x00%gd%x00%ct%x00%gs'])
  return raw
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [oid, ref, at, title] = line.split('\0')
      return { oid, ref, at: Number(at), title }
    })
}
async function locate(repo, d) {
  const all = await stashList(repo)
  const item = all.find((x) => x.ref === d.ref && x.oid === d.oid)
  check(item, tr('储藏列表已变化，请重新选择。'))
  return item
}
async function plan(repo, d, verify) {
  const s = await repo.state()
  check(s.stamp === d.stamp, tr('工作区状态已变化，请刷新后再试。'))
  if (d.action === 'undo') await enforce(repo, s.label)
  const base = { stamp: s.stamp, root: s.root, branch: s.label, action: d.action }
  if (['undo', 'recover', 'download', 'downloadSwitch'].includes(d.action))
    return { ...base, ...(await navigationPlan(repo, s, d)) }
  if (['pull', 'push'].includes(d.action)) return { ...base, ...(await syncPlan(repo, s, d, verify)) }
  if (['continue', 'abort', 'resolve', 'mark', 'ours', 'theirs'].includes(d.action))
    return { ...base, ...(await conflictPlan(repo, s, d)) }
  check(!s.operation && !s.conflicts.length && s.oid && s.current, tr('请先结束当前操作并检出本地分支。'))
  const item = await locate(repo, d)
  const p = { ...base, ...item }
  if (d.action === 'drop') {
    p.summary = tr('永久删除 ') + item.ref + ' · ' + item.title
    p.args = ['stash', 'drop', item.ref]
  } else {
    check(!s.changes.length, tr('先提交或储藏当前改动，再恢复。'))
    if (d.action === 'branch') {
      const name = String(d.name || '').trim()
      check(
        name && !name.startsWith('-') && name !== 'HEAD' && !s.refs.some((r) => r.name === name),
        tr('分支名称无效或已存在。'),
      )
      await repo.run(['check-ref-format', 'refs/heads/' + name])
      p.summary = tr('从储藏原始提交创建 ') + name + tr(' 并应用，保留储藏')
      p.args = ['stash', 'branch', name, item.oid]
    } else {
      check(['apply', 'pop'].includes(d.action), tr('不支持的操作。'))
      p.summary = (d.action === 'pop' ? tr('恢复成功后移除 ') : tr('恢复并保留 ')) + item.ref + ' · ' + item.title
      p.args = ['stash', d.action, '--index', d.action === 'pop' ? item.ref : item.oid]
    }
  }
  p.stat = (await repo.run(['stash', 'show', '--include-untracked', '--stat', item.oid])).slice(0, 6000)
  return p
}
// Local-only poll. A changed tracked file may still have the same porcelain status.
async function poll(repo, previous) {
  const [status, refs, operation, remoteConfig] = await Promise.all([
    repo.run(['status', '--porcelain=v2', '--branch', '--show-stash', '-z', '--untracked-files=all']),
    repo.run([
      'for-each-ref',
      '--format=%(refname) %(objectname) %(upstream) %(worktreepath)',
      'refs/heads',
      'refs/remotes',
      'refs/stash',
    ]),
    repo.operation(),
    repo.run(['config', '--null', '--get-regexp', '^remote[.]'], { allow: [1] }),
  ])
  const paths = status
    .split('\0')
    .filter((v) => /^[12u?] /.test(v))
    .map((v) => v.split(' ').slice({ 1: 8, 2: 9, u: 10, '?': 1 }[v[0]]).join(' '))
  const times = []
  for (let i = 0; i < paths.length; i += 32)
    times.push(
      ...(await Promise.all(
        paths.slice(i, i + 32).map(async (p) => {
          const stat = await lstat(join(repo.root, p)).catch(() => null)
          return [stat?.mtimeMs, stat?.size]
        }),
      )),
    )
  const key = sha(JSON.stringify([status, refs, times, operation, remoteConfig]))
  return { key, state: key !== previous ? await repo.state() : null }
}
export async function flow(repo, op, d) {
  if (op === 'local') return {}
  if (op === 'summary') return summary(repo, d.hint)
  if (op === 'discover') return discover(repo, d.remote)
  if (op === 'recovery') return recovery(repo)
  if (op === 'poll') return poll(repo, d.key)
  if (op === 'stashes') return { list: await stashList(repo) }
  if (op === 'stashDiff') {
    const item = await locate(repo, d)
    const patch = await repo.run([
      'stash',
      'show',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      '--include-untracked',
      '-p',
      item.oid,
    ])
    return { text: patch.slice(0, 180000), shortened: patch.length > 180000 }
  }
  if (op === 'conflict') return conflictFile(repo, d.path)
  if (op === 'suggestMerge') return suggestMerge(repo, d)
  return repo.exclusive(
    async () => {
      if (op === 'prepare') {
        const p = await plan(repo, d, false)
        if (p.outcome) {
          pending.delete(repo)
          return p
        }
        const ticket = randomUUID()
        pending.set(repo, { p, d, ticket, until: Date.now() + 90000 })
        const { args, text, ...summary } = p
        return { ...summary, ticket }
      }
      check(op === 'execute', tr('不支持的操作。'))
      const saved = pending.get(repo)
      check(saved && saved.ticket === d.ticket && saved.until > Date.now(), tr('确认已失效，请重新预览。'))
      pending.delete(repo)
      const p = await plan(repo, saved.d, true)
      check(JSON.stringify(p) === JSON.stringify(saved.p), tr('远程或本地状态已变化，请重新预览。'))
      if (['push', 'pull'].includes(p.action)) {
        const now = await repo.state()
        check(now.stamp === p.stamp, tr('网络检查期间工作区已改变。'))
        if (saved.d.direct) checkDirectPull(now, saved.d)
      }
      if (p.action === 'pull') await backup(repo, p.source, p.oid)
      if (['undo', 'download', 'downloadSwitch'].includes(p.action)) await navigate(repo, p)
      else if (p.args) await repo.run(p.args, { write: true, timeout: 45000 })
      else await resolveFile(repo, p)
      return { action: p.action }
    },
    op === 'execute' || ['push', 'pull'].includes(d.action),
  )
}

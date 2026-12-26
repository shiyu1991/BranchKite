import { tr } from './i18n.mjs'
import { enforce } from './policy.mjs'
import { backup } from './navigator.mjs'
import { randomUUID } from 'node:crypto'
const pending = new WeakMap()
const check = (ok, msg) => {
  if (!ok) throw Error(msg)
}
const valid = (id) => typeof id === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(id)
async function local(repo, s) {
  check(s.current && s.oid && !s.operation && !s.changes.length, tr('需要干净的本地分支，请先提交或储藏改动。'))
  check(!['main', 'master'].includes(s.label.toLowerCase()), tr('主分支禁止整理历史。'))
  const head = s.refs.find((r) => r.ref === s.current)
  check(head && !head.gone && (!head.up || !head.behind), tr('上游失效或分支落后，请先核对远程状态。'))
  const raw = await repo.run([
    'log',
    '--first-parent',
    '-n',
    '30',
    '--format=%H%x00%P%x00%s',
    s.oid,
    '--not',
    '--remotes',
    '--tags',
    '--',
  ])
  const list = []
  for (const l of raw.trimEnd().split('\n').filter(Boolean)) {
    const [oid, parent, subject] = l.split('\0')
    if (!valid(parent) || oid !== (list.at(-1)?.parent || s.oid)) break
    list.push({ oid, parent, subject })
  }
  return list.reverse()
}
async function plan(repo, d) {
  const s = await repo.state()
  check(
    s.stamp === d.stamp && s.current && s.oid && !s.changes.length && !s.operation,
    tr('工作区已变化或尚未清理。'),
  )
  await enforce(repo, s.label)
  const steps = d.steps
  check(
    Array.isArray(steps) &&
      steps.length &&
      steps.length <= 30 &&
      steps.every((x) => valid(x.oid)) &&
      new Set(steps.map((x) => x.oid)).size === steps.length,
    tr('请选择 1–30 个不同的提交。'),
  )
  const base = { stamp: s.stamp, branch: s.label, oid: s.oid }
  if (d.action === 'batch') {
    const records = []
    for (const { oid } of steps) {
      const row = (await repo.run(['show', '-s', '--format=%H%x00%P%x00%s', oid, '--'])).trimEnd().split('\0')
      check(row[0] === oid && !row[1].includes(' '), tr('不支持拣选合并提交。'))
      check(
        (await repo.run(['rev-list', '--count', oid, '--not', s.oid, '--'])).trim() !== '0',
        tr('当前分支已包含 ') + oid.slice(0, 8),
      )
      records.push({ oid, subject: row[2] })
    }
    return { ...base, action: 'batch', steps: records }
  }
  check(d.action === 'rewrite', tr('无效操作。'))
  const source = (await local(repo, s)).slice(-steps.length)
  check(source.length === steps.length, tr('请选择从 HEAD 开始连续、未合并、未发布的本地提交。'))
  let kept = 0,
    edits = 0
  const sequence = steps.map(({ mode, oid }) => {
    const item = source.find((x) => x.oid === oid)
    check(item && ['pick', 'fixup', 'reword', 'drop'].includes(mode), tr('提交不在可整理范围内。'))
    if (mode === 'fixup') check(kept, tr('首个保留的提交不能并入前一条。'))
    if (mode === 'reword') edits++
    if (mode === 'pick' || mode === 'reword') kept++
    return { ...item, mode }
  })
  check(kept && edits <= 1, tr('至少保留一条提交，每次只能改写一条提交说明。'))
  const message = edits ? String(d.message || '').trim() : ''
  check(
    !edits || (message && !message.includes('\0') && Buffer.byteLength(message) <= 6000),
    tr('请填写有效的新提交说明。'),
  )
  check(
    sequence.some((x, i) => x.mode !== 'pick' || x.oid !== source[i].oid),
    tr('请先修改操作或顺序。'),
  )
  return { ...base, action: 'rewrite', steps: sequence, message, parent: source[0].parent }
}
export async function organize(repo, op, d) {
  if (op === 'list') return { list: await local(repo, await repo.state()) }
  return repo.exclusive(async () => {
    if (op === 'preview') {
      const p = await plan(repo, d),
        ticket = randomUUID()
      pending.set(repo, { ticket, d, p, until: Date.now() + 90000 })
      return { ...p, ticket }
    }
    const saved = pending.get(repo)
    check(
      op === 'execute' && saved && saved.ticket === d.ticket && saved.until > Date.now(),
      tr('确认已过期，请重新预览。'),
    )
    pending.delete(repo)
    const p = await plan(repo, saved.d)
    check(JSON.stringify(p) === JSON.stringify(saved.p), tr('提交已变化，请重新预览。'))
    await backup(repo, p.branch, p.oid)
    check((await repo.state()).stamp === p.stamp, tr('工作区已改变，操作已取消。'))
    if (p.action === 'batch')
      await repo.run(['cherry-pick', '--no-edit', ...p.steps.map((x) => x.oid)], {
        write: true,
        timeout: 55000,
      })
    else
      await repo.run(
        [
          '-c',
          'rebase.abbreviateCommands=false',
          '-c',
          'core.commentChar=#',
          'rebase',
          '-i',
          '--no-autosquash',
          '--no-autostash',
          '--no-update-refs',
          '--no-rebase-merges',
          '--reapply-cherry-picks',
          '--empty=stop',
          p.parent,
        ],
        {
          write: true,
          timeout: 55000,
          sequence: { steps: p.steps.map(({ oid, mode }) => ({ oid, mode })), message: p.message },
        },
      )
    return { ok: true }
  }, op === 'execute')
}

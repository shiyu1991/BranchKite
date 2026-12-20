import { isAbsolute } from 'node:path'
const check = (ok, reason) => {
  if (!ok) throw Error(reason)
}
const valid = (id) => typeof id === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(id)
const text = (v) => (typeof v === 'string' ? v.trim() : '')
const lines = (s) => s.split(/\r?\n/).filter(Boolean)

export async function queryLog(repo, d) {
  const take = Math.min(200, Math.max(1, Math.trunc(+d.limit || 80)))
  const skip = Math.max(0, Math.trunc(+d.skip || 0))
  check(Number.isSafeInteger(skip), '无效的分页位置。')
  const q = text(d.query),
    path = text(d.path),
    author = text(d.author)
  const head = (await repo.run(['rev-parse', '-q', '--verify', 'HEAD'], { allow: [1] })).trim()
  let target = ['--branches', '--remotes', '--tags', ...(head ? ['HEAD'] : [])]
  if (d.ref === 'HEAD') {
    if (!head) return { list: [], more: false }
    target = [head]
  } else if (d.ref) {
    target = [(await repo.resolve(d.ref)).oid]
  }
  if (d.range) {
    const s = await repo.state(),
      active = s.refs.find((r) => r.ref === s.current),
      up = s.refs.find((r) => r.ref === active?.up)
    check(active && up, '当前分支没有可用的上游。')
    target = [d.range === 'in' ? active.oid + '..' + up.oid : up.oid + '..' + active.oid]
  }
  const args = [
    'log',
    '--topo-order',
    '--decorate=short',
    '--format=%H%x00%P%x00%an%x00%ct%x00%s%x00%D',
    '--fixed-strings',
    '--regexp-ignore-case',
  ]
  if (author) args.push('--author=' + author)
  if (path) {
    check(
      !isAbsolute(path) && !path.split(/[\\/]/).includes('..') && !path.includes('\0'),
      '路径应相对于仓库。',
    )
    if (d.follow) args.push('--follow')
  }
  for (const k of ['from', 'to'])
    if (d[k]) {
      check(/^\d{4}-\d{2}-\d{2}$/.test(d[k]), '日期格式无效。')
      args.push(k === 'from' ? '--since-as-filter=' + d[k] + ' 00:00:00' : '--until=' + d[k] + ' 23:59:59')
    }
  check(!d.from || !d.to || d.from <= d.to, '结束日期不能早于起始日期。')
  const hash = /^[0-9a-f]{4,64}$/i.test(q)
  if (q && !hash) args.push('--grep=' + q)
  if (!hash) args.push('--skip=' + skip, '-n', String(take + 1))
  const [raw, me] = await Promise.all([
    repo.run([...args, ...target, '--', ...(path ? [path] : [])]),
    repo.run(['config', '--get', 'user.name'], { allow: [1] }),
  ])
  const rows = lines(raw).map((l) => {
    const [oid, parents, author, at, subject, labels] = l.split('\0')
    return {
      oid,
      parents: parents.split(' ').filter(Boolean),
      author,
      mine: !!author && author === me.trim(),
      at: Number(at),
      subject,
      labels,
    }
  })
  const result = hash
    ? rows
        .filter((r) => r.oid.startsWith(q.toLowerCase()) || r.subject.toLowerCase().includes(q.toLowerCase()))
        .slice(skip)
    : rows
  return { list: result.slice(0, take), more: result.length > take }
}
async function describe(repo, oid) {
  check(valid(oid), '无效的提交编号。')
  const [id, parents, author, email, authored, committer, committed, message] = (
    await repo.run([
      'show',
      '--no-patch',
      '--no-show-signature',
      '--format=%H%x00%P%x00%an%x00%ae%x00%at%x00%cn%x00%ct%x00%B',
      oid,
      '--',
    ])
  )
    .trimEnd()
    .split('\0')
  check(id === oid, '指定对象不是提交。')
  return {
    oid,
    parents: parents.split(' ').filter(Boolean),
    author,
    email,
    authored: +authored,
    committer,
    committed: +committed,
    message,
  }
}
export async function details(repo, { oid, parent = 0 }) {
  const meta = await describe(repo, oid)
  check(
    Number.isInteger(parent) && parent >= 0 && parent < Math.max(meta.parents.length, 1),
    '父提交不存在。',
  )
  const files = await repo.files({ oid, parent })
  return { ...meta, ...files }
}
export async function health(repo) {
  const merged = lines(
    await repo.run(['for-each-ref', '--merged=HEAD', '--format=%(refname)', 'refs/heads/']),
  )
  return { merged }
}
export async function historyPlan(repo, state, input) {
  const { action, oid } = input
  check(state.oid && state.current && !state.changes.length, '请先检出分支并清理工作区。')
  const meta = await describe(repo, oid)
  check(meta.parents.length <= 1, '合并提交需要指定主线，请使用 Git 手动操作。')
  const reverse = action === 'revert'
  const reachable = (await repo.run(['rev-list', '--count', oid, '--not', state.oid, '--'])).trim() === '0'
  check(reverse ? reachable : !reachable, reverse ? '只能还原当前历史中的提交。' : '该提交已包含在当前分支。')
  return {
    action,
    root: repo.root,
    name: state.label,
    from: state.label,
    source: oid.slice(0, 10),
    targetOid: oid,
    summary:
      (reverse ? '在 ' + state.label + ' 创建反向提交，保留原历史' : '将此提交拣选到 ' + state.label) +
      '。冲突时停止，不自动推送。\n' +
      meta.message.split('\n')[0],
    args: [reverse ? 'revert' : 'cherry-pick', '--no-edit', oid],
  }
}

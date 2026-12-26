import { tr } from './i18n.mjs'
import { isAbsolute } from 'node:path'
const check = (ok, reason) => {
  if (!ok) throw Error(reason)
}
const valid = (id) => typeof id === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(id)
const text = (v) => (typeof v === 'string' ? v.trim() : '')
const lines = (s) => s.split(/\r?\n/).filter(Boolean)

async function logTarget(repo, d, preview) {
  const head = (await repo.run(['rev-parse', '-q', '--verify', 'HEAD'], { allow: [1] })).trim()
  let target = ['--branches', '--remotes', ...(preview ? [] : ['--tags']), ...(head ? ['HEAD'] : [])]
  if (d.ref === 'HEAD') {
    if (!head) return []
    target = [head]
  } else if (d.ref) {
    target = [(await repo.resolve(d.ref)).oid]
  }
  if (d.range) {
    const s = await repo.state(),
      active = s.refs.find((r) => r.ref === s.current),
      up = s.refs.find((r) => r.ref === active?.up)
    check(active && up, tr('当前分支没有可用的上游。'))
    target = [d.range === 'in' ? active.oid + '..' + up.oid : up.oid + '..' + active.oid]
  }
  return target
}

// Read identities on demand, across the entire selected history, not just the visible page.
export async function listAuthors(repo, d) {
  const target = await logTarget(repo, d, !d.log)
  if (!target.length) return []
  const raw = await repo.run(['shortlog', '-ns', '--group=format:%an <%ae>', ...target, '--'])
  return lines(raw).flatMap((line) => {
    const match = /^\s*(\d+)\t(.*) <([^<>]*)>$/.exec(line)
    return match ? [{ name: match[2], email: match[3], count: +match[1] }] : []
  })
}

export async function queryLog(repo, d, preview = false) {
  const take = Math.min(preview ? 1500 : 200, Math.max(1, Math.trunc(+d.limit || 80)))
  const skip = Math.max(0, Math.trunc(+d.skip || 0))
  check(Number.isSafeInteger(skip), tr('无效的分页位置。'))
  const q = text(d.query), path = text(d.path), author = text(d.author)
  const [target, email] = await Promise.all([
    logTarget(repo, d, preview),
    repo.run(['config', '--get', 'user.email'], { allow: [1] }),
  ])
  const me = email.trim().toLowerCase()
  if (!target.length) return { list: [], more: false }
  const args = [
    'log',
    '--topo-order',
    '--decorate=short',
    '--format=%H%x00%P%x00%an%x00%ct%x00%s%x00%D%x00%ae',
    '--fixed-strings',
    '--regexp-ignore-case',
  ]
  if (d.mine) {
    check(me, tr('当前仓库未配置 Git 邮箱，请输入作者或邮箱。'))
    args.push('--author=<' + me + '>')
  } else if (author) {
    check(!/[\0\r\n]/.test(author) && author.length <= 512, tr('作者筛选条件无效。'))
    args.push('--author=' + author)
  } else if (d.authors?.length) {
    check(Array.isArray(d.authors) && d.authors.length <= 20, tr('最多选择 20 位作者。'))
    for (const a of d.authors) {
      check(typeof a?.name === 'string' && typeof a.email === 'string' &&
        a.name.length + a.email.length <= 1024 && !/[<>\0\r\n]/.test(a.name + a.email), tr('无效的提交人。'))
      args.push('--author=' + a.name + ' <' + a.email + '>')
    }
  }
  if (path) {
    check(
      !isAbsolute(path) && !path.split(/[\\/]/).includes('..') && !path.includes('\0'),
      tr('路径应相对于仓库。'),
    )
    if (d.follow) args.push('--follow')
  }
  for (const k of ['from', 'to'])
    if (d[k]) {
      check(/^\d{4}-\d{2}-\d{2}$/.test(d[k]), tr('日期格式无效。'))
      args.push(k === 'from' ? '--since-as-filter=' + d[k] + ' 00:00:00' : '--until=' + d[k] + ' 23:59:59')
    }
  check(!d.from || !d.to || d.from <= d.to, tr('结束日期不能早于起始日期。'))
  const hash = /^[0-9a-f]{4,64}$/i.test(q)
  if (q && !hash) args.push('--grep=' + q)
  if (!hash) args.push('--skip=' + skip, '-n', String(take + 1))
  const command = [...args, ...target, '--', ...(path ? [path] : [])]
  const raw = hash ? await repo.matchingLog(command, q.toLowerCase(), skip, take + 1) : await repo.run(command)
  const rows = lines(raw).map((l) => {
    const [oid, parents, author, at, subject, labels, address] = l.split('\0')
    return {
      oid,
      parents: parents.split(' ').filter(Boolean),
      author,
      mine: !!me && address?.toLowerCase() === me,
      at: Number(at),
      subject,
      labels,
    }
  })
  return { list: rows.slice(0, take), more: rows.length > take }
}
async function describe(repo, oid) {
  check(valid(oid), tr('无效的提交编号。'))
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
  check(id === oid, tr('指定对象不是提交。'))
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
    tr('父提交不存在。'),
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
  check(state.oid && state.current && !state.changes.length, tr('请先检出分支并清理工作区。'))
  const meta = await describe(repo, oid)
  check(meta.parents.length <= 1, tr('合并提交需要指定主线，请使用 Git 手动操作。'))
  const reverse = action === 'revert'
  const reachable = (await repo.run(['rev-list', '--count', oid, '--not', state.oid, '--'])).trim() === '0'
  check(reverse ? reachable : !reachable, reverse ? tr('只能还原当前历史中的提交。') : tr('该提交已包含在当前分支。'))
  return {
    action,
    root: repo.root,
    name: state.label,
    from: state.label,
    source: oid.slice(0, 10),
    targetOid: oid,
    summary:
      (reverse ? tr('在 ') + state.label + tr(' 创建反向提交，保留原历史') : tr('将此提交拣选到 ') + state.label) +
      tr('。冲突时停止，不自动推送。\n') +
      meta.message.split('\n')[0],
    args: [reverse ? 'revert' : 'cherry-pick', '--no-edit', oid],
  }
}

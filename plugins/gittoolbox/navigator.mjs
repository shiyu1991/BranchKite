import { tr } from './i18n.mjs'
import { randomUUID, createHash } from 'node:crypto'
const prefix = 'refs/gittoolbox/recovery/'
function check(ok, msg) {
  if (!ok) throw Error(msg)
}
const lines = (s) => s.split(/\r?\n/).filter(Boolean)
const hash = (s) => createHash('sha256').update(s).digest('hex')
export async function backup(repo, name, oid) {
  const ref = prefix + Date.now() + '-' + randomUUID() + '/' + name
  await repo.run(['update-ref', ref, oid, ''], { write: true })
}
export async function recovery(repo) {
  const [saved, log] = await Promise.all([
    repo.run(['for-each-ref', '--sort=-refname', '--format=%(objectname)%00%(refname)%00%(subject)', prefix]),
    repo.run(['reflog', '-n', '250', '--format=%H%x00%gd%x00%gs', 'HEAD'], { allow: [128] }),
  ])
  return {
    list: [
      ...lines(saved).map((l) => {
        const [oid, ref, title] = l.split('\0')
        return {
          oid,
          name: ref.slice(prefix.length).split('/').slice(1).join('/'),
          title,
          at: Number(ref.slice(prefix.length).split('-')[0]),
        }
      }),
      ...lines(log).map((l) => {
        const [oid, ref, title] = l.split('\0')
        return { oid, ref, title }
      }),
    ],
  }
}
export async function discover(repo, remote) {
  check(
    typeof remote === 'string' &&
      remote &&
      !remote.startsWith('-') &&
      lines(await repo.run(['remote'])).includes(remote),
    tr('请选择已配置的远程。'),
  )
  const raw = await repo.run(['ls-remote', '--heads', '--', remote])
  return {
    list: lines(raw).map((line) => {
      const [oid, ref] = line.split('\t')
      return { oid, name: ref.slice(11) }
    }),
  }
}
export async function summary(repo, hint) {
  // The panel already knows its HEAD and file counts. Never trust these hints for writes.
  if (!hint) {
    const s = await repo.state()
    hint = {
      oid: s.oid,
      conflict: s.conflicts.length,
      dirty: s.changes.length,
      untracked: s.changes.filter((f) => f.xy === '??').length,
    }
  }
  const result = { plus: 0, minus: 0, binary: 0, untracked: hint.untracked }
  if (!hint.oid || hint.conflict) return { ...result, unavailable: true }
  if (hint.dirty === hint.untracked) return { ...result, files: [] }
  const entries = (
    await repo.run([
      'diff',
      '--no-ext-diff',
      '--no-textconv',
      '--numstat',
      '--no-renames',
      '-z',
      'HEAD',
      '--',
    ])
  )
    .split('\0')
    .filter(Boolean)
  result.files = entries.map((l) => {
    const [a, b, ...path] = l.split('\t')
    if (a === '-') result.binary++
    else {
      result.plus += Number(a)
      result.minus += Number(b)
    }
    return { a, b, path: path.join('\t') }
  })
  return result
}
async function valid(repo, s, name) {
  check(
    typeof name === 'string' &&
      name &&
      !name.startsWith('-') &&
      name !== 'HEAD' &&
      !s.refs.some((r) => !r.remote && r.name.toLowerCase() === name.toLowerCase()),
    tr('本地分支名称不可用或已存在。'),
  )
  await repo.run(['check-ref-format', 'refs/heads/' + name])
}
export async function navigationPlan(repo, s, d) {
  check(!s.operation && !s.conflicts.length, tr('请先完成进行中的 Git 操作。'))
  if (d.action === 'recover') {
    await valid(repo, s, d.name)
    const item = (await recovery(repo)).list.find((x) => x.oid === d.oid)
    check(item, tr('恢复点已变化，请重新选择。'))
    return {
      summary: tr('从 {0} 恢复为本地分支 {1}，保留当前工作区', item.oid.slice(0, 10), d.name),
      stat: item.title,
      args: ['branch', '--no-track', '--', d.name, item.oid],
    }
  }
  if (d.action === 'undo') {
    check(
      s.oid && s.current && !['main', 'master'].includes(s.label.toLowerCase()) && !s.changes.length,
      tr('只允许在干净的非主分支撤销提交。'),
    )
    const parents = (await repo.run(['show', '-s', '--format=%P', s.oid])).trim().split(' ')
    check(parents.length === 1 && parents[0], tr('首次提交或合并提交不能直接撤销。'))
    const publicRefs = await repo.run([
      'for-each-ref',
      '--contains=' + s.oid,
      '--format=%(refname)',
      'refs/remotes/',
    ])
    check(!publicRefs.trim(), tr('远程跟踪记录已包含此提交，请使用日志页的还原操作。'))
    const head = s.refs.find((r) => r.ref === s.current)
    check(head && !head.gone && (!head.up || (head.ahead > 0 && !head.behind)), tr('请先核对上游和分叉状态。'))
    return {
      summary:
        tr('撤销 {0} 的 {1}，保留暂存内容并创建恢复点。仅检查本地远程记录，请确认尚未发布。', s.label, s.oid.slice(0, 10)),
      stat: (await repo.run(['show', '--format=%s', '--stat', s.oid])).slice(0, 6000),
      oid: s.oid,
      parent: parents[0],
      ref: s.current,
    }
  }
  const { remote, name, oid } = d
  const target = (await discover(repo, remote)).list.find((x) => x.name === name && x.oid === oid)
  check(target, tr('服务器分支已变化，请重新查询。'))
  check(name !== 'HEAD' && !name.startsWith('-'), tr('不支持此名称。'))
  const ref = 'refs/remotes/' + remote + '/' + name
  await repo.run(['check-ref-format', ref])
  check(!(await repo.run(['symbolic-ref', '-q', ref], { allow: [1] })).trim(), tr('不能覆盖远程符号引用。'))
  const local = s.refs.find((x) => x.ref === ref)?.oid || ''
  const cfg = lines(await repo.run(['config', '--get-all', 'remote.' + remote + '.fetch'], { allow: [1] }))
  const mapped =
    cfg.map((x) => x.replace(/^\+/, '')).includes('refs/heads/*:refs/remotes/' + remote + '/*') ||
    cfg.map((x) => x.replace(/^\+/, '')).includes('refs/heads/' + name + ':' + ref)
  const checkout = d.action === 'downloadSwitch'
  if (checkout) {
    await valid(repo, s, name)
    check(!s.changes.length, tr('检出前请先提交或储藏改动，也可以只抓取。'))
    check(!cfg.some((x) => x.startsWith('^')), tr('有排除规则，请只抓取后核对远程配置。'))
  }
  return {
    remote,
    name,
    oid,
    ref,
    local,
    checkout,
    extend: checkout && !mapped,
    config: hash(JSON.stringify([cfg, await repo.run(['remote', 'get-url', remote])])),
    summary:
      tr('抓取 ') +
      remote +
      '/' +
      name +
      ' · ' +
      oid.slice(0, 10) +
      (checkout ? tr(' 并新建同名本地跟踪分支、切换工作区') : tr('，保持当前工作区')) +
      (checkout && !mapped ? tr('。将此分支加入该远程的抓取范围。') : ''),
  }
}
export async function navigate(repo, p) {
  const run = (args) => repo.run(args, { write: true, timeout: 45000 })
  check((await repo.state()).stamp === p.stamp, tr('工作区已变化。'))
  if (p.action === 'undo') {
    await backup(repo, p.branch, p.oid)
    await run(['update-ref', '-m', 'BranchKite for Codex undo: ' + p.oid, p.ref, p.parent, p.oid])
    return
  }
  await run([
    'fetch',
    '--no-tags',
    '--no-prune',
    '--no-recurse-submodules',
    '--refmap=',
    '--',
    p.remote,
    'refs/heads/' + p.name,
  ])
  check(
    (await repo.run(['rev-parse', '--verify', 'FETCH_HEAD'])).trim() === p.oid,
    tr('抓取期间分支已变化，请重新查询。'),
  )
  await run(['update-ref', p.ref, p.oid, p.local])
  if (p.checkout) {
    check((await repo.state()).stamp === p.stamp, tr('已抓取，工作区变化导致检出中止。'))
    if (p.extend) await run(['remote', 'set-branches', '--add', p.remote, p.name])
    await run(['switch', '--no-overwrite-ignore', '--track', '-c', p.name, p.ref])
  }
}

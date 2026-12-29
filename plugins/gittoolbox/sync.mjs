import { tr } from './i18n.mjs'
import { enforce } from './policy.mjs'
import { createHash } from 'node:crypto'
const hash = (v) => createHash('sha256').update(v).digest('hex')
function check(ok, msg) {
  if (!ok) throw Error(msg)
}
const remoteURLs = async (repo, remote, push = false) =>
  (await repo.run(['remote', 'get-url', ...(push ? ['--push'] : []), '--all', remote])).trim().split('\n')
const remoteInfo = async (repo, s, d, expectedURL) => {
  const remote = d.remote,
    branch = String(d.branch || '').trim()
  check(s.remotes.includes(remote) && !remote.startsWith('-'), tr('请选择已配置的远程仓库。'))
  check(
    branch && !branch.startsWith('-') && branch !== 'HEAD' && !branch.startsWith('refs/'),
    tr('请填写远程分支的短名称。'),
  )
  const dest = 'refs/heads/' + branch
  await repo.run(['check-ref-format', dest]).catch(() => {
    throw Error(tr('无效的远程分支名。'))
  })
  const fetchURLs = await remoteURLs(repo, remote)
  const urlHash = hash(JSON.stringify(fetchURLs))
  check(!expectedURL || expectedURL === urlHash, tr('远程地址已变化或不受支持。'))
  const push = d.action === 'push'
  if (push)
    check(
      JSON.stringify(fetchURLs) === JSON.stringify(await remoteURLs(repo, remote, true)) && fetchURLs.length === 1,
      tr('推送和抓取地址不同或有多个地址，请在终端核对目标。'),
    )
  const refs = await repo.run(['ls-remote', '--heads', remote, dest])
  const remoteOid = refs.split(/\r?\n/).find((line) => line.endsWith('\t' + dest))?.split('\t')[0] || ''
  check(remoteOid || push, tr('远程分支不存在，请刷新。'))
  return { remote, dest, branch, push, remoteOid, urlHash }
}
async function fetchBranch(repo, remote, dest, tracking) {
  // A targeted update must not let additional configured fetch mappings move other refs.
  if (tracking) {
    check(tracking.startsWith('refs/remotes/'), tr('上游配置已变化或不可用，请刷新后重试。'))
    check(!(await repo.run(['symbolic-ref', '-q', tracking], { allow: [1] })).trim(), tr('不能覆盖远程符号引用。'))
  }
  const target = tracking ? '+' + dest + ':' + tracking : dest
  await repo.run(
    ['fetch', '--no-tags', '--no-prune', '--no-recurse-submodules', '--no-write-fetch-head', '--refmap=', remote, target],
    { write: true, timeout: 30000 },
  )
}
export async function branchUpstream(repo, state, src, saved) {
  const { remote, branch, dest, remoteOid, urlHash } = await remoteInfo(repo, state, src.upstream, saved?.urlHash)
  if (!saved) await fetchBranch(repo, remote, dest, src.up)
  check(urlHash === hash(JSON.stringify(await remoteURLs(repo, remote))), tr('远程地址已变化或不受支持。'))
  return { remote, branch, remoteOid, urlHash }
}
export function checkDirectPull(s, d) {
  const upstream = s.refs.find(r => r.ref === s.current)?.upstream
  check(d.action === 'pull' && (!d.mode || d.mode === 'ff') && upstream &&
    d.remote === upstream.remote && d.branch === upstream.branch,
    tr('直接拉取仅支持当前分支的上游，且只能快进。请刷新或预览拉取。'))
  check(!s.changes.length, tr('请先提交或储藏本地改动再拉取。'))
}
export async function syncPlan(repo, s, d, verify) {
  if (d.direct) checkDirectPull(s, d)
  check(s.current && s.oid && !s.operation, tr('请先检出本地分支并完成进行中的操作。'))
  const { remote, dest, branch, push, remoteOid, urlHash } = await remoteInfo(repo, s, d)
  if (push) {
    await enforce(repo, branch)
    await enforce(repo, s.label)
  } else await enforce(repo, s.label)
  const label = remote + '/' + branch,
    source = s.label
  if (remoteOid && !verify) {
    const head = s.refs.find(r => r.ref === s.current)
    const tracked = head?.upstream?.remote === remote && head.upstream.branch === branch
    await fetchBranch(repo, remote, dest, tracked ? head.up : undefined)
  }
  let ahead = 0,
    behind = 0
  if (remoteOid) {
    const counts = await repo.run(['rev-list', '--left-right', '--count', s.oid + '...' + remoteOid, '--'])
    ;[ahead, behind] = counts.trim().split(/\s+/).map(Number)
  }
  const action = d.action,
    mode = d.mode || 'ff'
  const p = { source, label, remote, branch, remoteOid, urlHash, action, ahead, behind, oid: s.oid }
  let range
  if (push) {
    check(!behind, tr('远程有未整合的提交，已阻止推送。请先拉取并检查。'))
    check(!remoteOid || ahead || d.track, tr('远程已经同步。'))
    p.summary =
      tr('推送 ') +
      source +
      ' → ' +
      label +
      (remoteOid ? '' : tr('（新建远程分支）')) +
      (d.track ? tr('，同时设置上游') : '')
    p.args = [
      '-c',
      'remote.' + remote + '.mirror=false',
      'push',
      '--no-follow-tags',
      '--recurse-submodules=no',
      ...(d.track ? ['--set-upstream'] : []),
      remote,
      s.current + ':' + dest,
    ]
    range = remoteOid ? [remoteOid + '..' + s.oid] : [s.oid, '--not', '--remotes=' + remote]
  } else {
    check(!s.changes.length, tr('请先提交或储藏本地改动再拉取。'))
    if (d.direct && (!behind || ahead))
      return { ...p, outcome: behind ? 'diverged' : 'current' }
    check(behind, tr('当前分支已包含目标的全部提交。'))
    check(['ff', 'merge', 'rebase'].includes(mode), tr('不支持的拉取策略。'))
    check(!ahead || mode !== 'ff', tr('历史已分叉。请明确选择合并或变基。'))
    check(
      !(mode === 'rebase' && ahead && ['main', 'master'].includes(source)),
      tr('不允许改写主分支，请选择合并。'),
    )
    p.summary =
      tr('拉取 ') +
      label +
      ' → ' +
      source +
      ' · ' +
      { ff: tr('仅快进'), merge: tr('合并'), rebase: tr('变基，可能改写本地提交') }[mode]
    p.args =
      mode === 'rebase'
        ? ['rebase', '--no-autostash', '--no-update-refs', remoteOid]
        : [
            'merge',
            mode === 'ff' ? '--ff-only' : '--ff',
            '--no-edit',
            '--no-autostash',
            '--no-overwrite-ignore',
            remoteOid,
          ]
    range = [s.oid + '..' + remoteOid]
  }
  if (d.direct) return p
  p.commits = (await repo.run(['log', '-100', '--format=%h %s', ...range, '--'])).trim()
  p.stat = remoteOid
    ? (
        await repo.run([
          'diff',
          '--no-ext-diff',
          '--no-textconv',
          '--stat',
          push ? remoteOid + '..' + s.oid : s.oid + '...' + remoteOid,
          '--',
        ])
      )
        .trim()
        .slice(0, 8000)
    : tr('新分支将发布本地提交及其可达历史。')
  if (remoteOid) {
    const patch = await repo.run([
      'diff',
      '--no-ext-diff',
      '--no-textconv',
      push ? remoteOid + '..' + s.oid : s.oid + '...' + remoteOid,
      '--',
    ])
    p.patch = patch.slice(0, 120000) + (patch.length > 120000 ? tr('\n…已截断') : '')
  }
  return p
}

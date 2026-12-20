import { enforce } from './policy.mjs'
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { createHash } from 'node:crypto'

function requireState(ok, msg) {
  if (!ok) throw Error(msg)
}
export async function branchPlan(repo, state, src, { action, name }) {
  if (['delete', 'rename', 'push', 'update'].includes(action)) await enforce(repo, src.name)
  if (['merge', 'rebase'].includes(action)) await enforce(repo, state.label)
  const local = !src.remote,
    current = src.ref === state.current
  const up = state.refs.find((r) => r.ref === src.up && r.remote)
  const plan = {
    action,
    root: state.root,
    source: src.name,
    from: state.label,
    name: src.name,
    targetOid: src.oid,
    up: src.up,
  }
  function writable() {
    requireState(local && !src.name.startsWith('-'), '只允许操作本地分支。')
    requireState(current || !src.occupied, '分支被其他工作树占用。')
  }
  async function ancestor(a, b) {
    const count = await repo.run(['rev-list', '--count', a, '--not', b, '--'])
    requireState(count.trim() === '0', '包含未合入的提交，无法安全执行。')
  }
  switch (action) {
    case 'rename':
    case 'worktree': {
      const next = String(name ?? '').trim()
      requireState(
        next && !next.startsWith('-') && next !== 'HEAD' && !next.startsWith('@{') && !/[\s\\:]/.test(next),
        '请填写有效的新分支名。',
      )
      await repo.run(['check-ref-format', 'refs/heads/' + next]).catch(() => {
        throw Error('分支名无效。')
      })
      requireState(!state.refs.some((r) => !r.remote && r.name === next), '本地已有同名分支。')
      plan.name = next
      if (action === 'rename') {
        writable()
        plan.summary = '将本地 ' + src.name + ' 重命名为 ' + next + '，保留原跟踪关系。'
        plan.args = ['branch', '-m', src.name, next]
      } else {
        const path = join(dirname(state.root), state.project + '-' + next.replaceAll('/', '-'))
        requireState(!existsSync(path), '目标目录已存在，请换一个名称。')
        plan.summary = '基于 ' + src.name + ' 创建分支 ' + next + ' 和独立工作树。当前目录保持不变。'
        plan.path = path
        plan.args = ['worktree', 'add', '-b', next, path, src.oid]
      }
      break
    }
    case 'track': {
      writable()
      const dest = state.refs.find((r) => r.remote && r.ref === name)
      requireState(dest, '请选择有效的远程分支。')
      plan.summary = '将 ' + src.name + ' 的上游设为 ' + dest.name + '，不会合并代码。'
      plan.args = ['branch', '--set-upstream-to=' + dest.ref, src.name]
      break
    }
    case 'delete':
      writable()
      requireState(
        !current && state.current && !['main', 'master'].includes(src.name),
        '禁止删除当前分支或主分支。',
      )
      await ancestor(src.oid, state.oid)
      plan.summary =
        '删除已合入 ' +
        state.label +
        ' 的本地分支 ' +
        src.name +
        '，先保存恢复点，原分支日志将移除。远程不变。'
      plan.args = ['branch', '-d', '--', src.name]
      break
    case 'merge':
    case 'rebase':
      requireState(
        state.current && state.oid && !current && !state.changes.length,
        '请先检出本地分支并清理工作区。',
      )
      if (action === 'merge') {
        plan.summary =
          '把 ' + src.name + ' 合入当前分支 ' + state.label + '。可能生成合并提交或留下待解决冲突。'
        plan.args = ['merge', '--no-edit', '--no-autostash', '--no-overwrite-ignore', src.oid]
      } else {
        requireState(!['main', 'master'].includes(state.label), '不对主分支执行变基。')
        plan.summary =
          '将当前分支 ' + state.label + ' 变基到 ' + src.name + '，会改写本地提交历史。冲突时停止。'
        plan.args = ['rebase', '--no-autostash', '--no-update-refs', src.oid]
      }
      break
    case 'update':
      writable()
      requireState(up && src.behind && !src.ahead, '需要有可快进的远程上游，请先抓取。')
      await ancestor(src.oid, up.oid)
      if (current) requireState(!state.changes.length, '请先清理工作区。')
      plan.summary = '按已抓取的 ' + up.name + ' 快进 ' + src.name + '，前进 ' + src.behind + ' 个提交。'
      plan.args = current
        ? ['merge', '--ff-only', '--no-overwrite-ignore', up.oid]
        : ['update-ref', '-m', 'gittoolbox fast-forward', src.ref, up.oid, src.oid]
      break
    case 'push': {
      writable()
      requireState(up && src.ahead && !src.behind, '需要设置上游且仅领先远端，请先抓取。')
      const info = (
        await repo.run(['for-each-ref', '--format=%(upstream:remotename)%00%(upstream:remoteref)', src.ref])
      ).split('\n')[0]
      const [remote, dest] = info.split('\0')
      requireState(
        state.remotes.includes(remote) && !remote.startsWith('-') && dest?.startsWith('refs/heads/'),
        '无效的推送目标。',
      )
      const urls = (await repo.run(['remote', 'get-url', '--push', '--all', remote])).trim().split('\n')
      const sources = (await repo.run(['remote', 'get-url', '--all', remote])).trim().split('\n')
      requireState(
        urls.length === 1 && sources.length === 1 && sources[0] === urls[0],
        '推送和抓取地址不同或有多个地址，请在终端核对目标。',
      )
      plan.destination = createHash('sha256').update(urls[0]).digest('hex')
      plan.summary =
        '推送 ' +
        src.name +
        ' 的 ' +
        src.ahead +
        ' 个提交到 ' +
        remote +
        '/' +
        dest.slice(11) +
        '。不强制覆盖。'
      plan.args = [
        '-c',
        'remote.' + remote + '.mirror=false',
        'push',
        '--no-follow-tags',
        '--recurse-submodules=no',
        remote,
        src.oid + ':' + dest,
      ]
      await enforce(repo, dest.slice(11))
      plan.upstreamOid = up.oid
      plan.outgoing = (await repo.run(['log', '--format=%h %s', up.oid + '..' + src.oid, '--']))
        .trim()
        .slice(0, 12000)
      break
    }
    default:
      throw Error('不支持的操作。')
  }
  return plan
}

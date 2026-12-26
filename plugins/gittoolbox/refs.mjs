import { tr } from './i18n.mjs'
import { check, remotes, parseRemote } from './forge.mjs'
export async function inventory(repo) {
  const [list, raw] = await Promise.all([
    remotes(repo),
    repo.run([
      'for-each-ref',
      '--sort=-creatordate',
      '--format=%(refname:strip=2)%00%(objectname)%00%(subject)%00%(creatordate:unix)',
      'refs/tags/',
    ]),
  ])
  return {
    remotes: list,
    tags: raw
      .split('\n')
      .filter(Boolean)
      .map((row) => {
        const [name, oid, subject, at] = row.split('\0')
        return { name, oid, subject, at: +at }
      }),
  }
}
export async function refPlan(repo, d) {
  const s = await repo.state(),
    { remotes, tags } = await inventory(repo)
  check(!s.operation && s.stamp === d.stamp, tr('工作区状态已变化，请刷新。'))
  const { action, remote, url, tag } = d
  const dest = remotes.find((x) => x.name === remote)
  const plan = { stamp: s.stamp, action, root: s.root, remote: dest }
  if (action.startsWith('remote')) {
    check(typeof remote === 'string' && /^[a-zA-Z0-9_][\w.-]*$/.test(remote), tr('远程名称无效。'))
    check(action === 'remoteAdd' ? !dest : !!dest, tr('远程名称已变化或不存在。'))
    if (action === 'remoteRemove') {
      return {
        ...plan,
        summary: tr('移除远程 ') + remote + tr(' 和本地跟踪记录，服务器上的仓库不会删除。'),
        args: ['remote', 'remove', remote],
      }
    }
    if (action === 'remotePrune') {
      const specs = (await repo.run(['config', '--get-all', 'remote.' + remote + '.fetch']))
        .trim()
        .split('\n')
      check(
        specs.every((x) => x.includes(':refs/remotes/' + remote + '/')),
        tr('仅可清理当前远程命名空间内的跟踪引用。'),
      )
      const output = await repo.run(['remote', 'prune', '--dry-run', remote])
      check(output.includes('[would prune]'), tr('没有待清理的远程跟踪引用。'))
      const refs = output
        .split('\n')
        .filter((l) => l.includes('[would prune]'))
        .map((l) => l.split('[would prune] ')[1])
      check(
        refs.every((x) => x && x.startsWith(remote + '/')),
        tr('不支持清理自定义引用。'),
      )
      const tracked = new Map(s.refs.filter((x) => x.remote).map((x) => [x.name, x.oid]))
      check(
        refs.every((x) => tracked.has(x) && !/[\s\x00]/.test(x)),
        tr('引用已变化或为符号引用，请刷新。'),
      )
      const input = refs.map((x) => 'delete refs/remotes/' + x + ' ' + tracked.get(x) + '\n').join('')
      return {
        ...plan,
        summary: tr('清理失效远程记录\n') + refs.join('\n'),
        args: ['update-ref', '--no-deref', '--stdin'],
        input,
      }
    }
    check(action === 'remoteAdd' || action === 'remoteEdit', tr('不支持的远程操作。'))
    check(!dest?.multi, tr('多地址远程请在终端维护。'))
    check(
      typeof url === 'string' &&
        parseRemote(url) &&
        !/^http:\/\//i.test(url) &&
        !/^https:\/\/[^/]*@/i.test(url) &&
        !/^ssh:\/\/[^/]*:[^/]*@/i.test(url),
      tr('请使用不含密码或令牌的 HTTPS 或 SSH 仓库地址。'),
    )
    return {
      ...plan,
      summary: (dest ? tr('修改远程 ') : tr('添加远程 ')) + remote + ' → ' + url + tr('\n后续自动抓取会访问该地址。'),
      args: ['remote', dest ? 'set-url' : 'add', remote, url],
    }
  }
  check(typeof tag === 'string' && tag && !tag.startsWith('-') && tag !== 'HEAD', tr('标签名无效。'))
  const ref = 'refs/tags/' + tag
  await repo.run(['check-ref-format', ref])
  const item = tags.find((x) => x.name === tag)
  if (action === 'tagCreate') {
    check(!item, tr('本地标签已存在。'))
    const oid = d.oid || s.oid
    check(
      typeof oid === 'string' &&
        /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(oid) &&
        (await repo.run(['cat-file', '-t', oid])).trim() === 'commit',
      tr('请指定有效提交。'),
    )
    const message = String(d.message || '').trim()
    check(message.length <= 4000, tr('标签说明过长。'))
    return {
      ...plan,
      summary: (message ? tr('创建附注标签 ') : tr('创建轻量标签 ')) + tag + ' → ' + oid + '\n' + message,
      args: ['tag', ...(message ? ['-a', '-m', message] : []), '--', tag, oid],
    }
  }
  check(item && d.oid === item.oid, tr('标签已变化，请刷新。'))
  const label = tag + ' · ' + item.oid.slice(0, 10)
  if (action === 'tagDelete')
    return { ...plan, summary: tr('删除本地标签 ') + label, args: ['update-ref', '-d', ref, item.oid] }
  if (action === 'tagCheckout') {
    check(!s.changes.length, tr('请先提交或储藏当前改动。'))
    return {
      ...plan,
      summary: tr('以游离 HEAD 检出 ') + label,
      args: ['switch', '--no-overwrite-ignore', '--detach', item.oid],
    }
  }
  check(['tagPush', 'tagRemove'].includes(action) && dest && !dest.multi, tr('请选择单一地址的远程。'))
  const current = (await repo.run(['ls-remote', '--tags', '--refs', remote, ref])).trim().split(/\s+/)[0]
  if (action === 'tagRemove') {
    check(current === item.oid, tr('远程标签与本地不一致或不存在。'))
    return {
      ...plan,
      summary: tr('永久删除 {0} 上的标签 {1}，保留本地标签。', remote, label),
      args: [
        '-c',
        'remote.' + remote + '.mirror=false',
        'push',
        '--recurse-submodules=no',
        '--no-follow-tags',
        '--force-with-lease=' + ref + ':' + current,
        remote,
        ':' + ref,
      ],
    }
  }
  check(!current, tr('远程已存在同名标签，不覆盖。'))
  return {
    ...plan,
    summary: tr('推送标签 ') + label + tr(' 到 ') + remote + tr('，可能触发部署。'),
    args: [
      '-c',
      'remote.' + remote + '.mirror=false',
      'push',
      '--recurse-submodules=no',
      '--no-follow-tags',
      remote,
      item.oid + ':' + ref,
    ],
  }
}

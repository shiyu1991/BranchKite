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
  check(!s.operation && s.stamp === d.stamp, '工作区状态已变化，请刷新。')
  const { action, remote, url, tag } = d
  const dest = remotes.find((x) => x.name === remote)
  const plan = { stamp: s.stamp, action, root: s.root, remote: dest }
  if (action.startsWith('remote')) {
    check(typeof remote === 'string' && /^[a-zA-Z0-9_][\w.-]*$/.test(remote), '远程名称无效。')
    check(action === 'remoteAdd' ? !dest : !!dest, '远程名称已变化或不存在。')
    if (action === 'remoteRemove') {
      return {
        ...plan,
        summary: '移除远程 ' + remote + ' 和本地跟踪记录，服务器上的仓库不会删除。',
        args: ['remote', 'remove', remote],
      }
    }
    if (action === 'remotePrune') {
      const specs = (await repo.run(['config', '--get-all', 'remote.' + remote + '.fetch']))
        .trim()
        .split('\n')
      check(
        specs.every((x) => x.includes(':refs/remotes/' + remote + '/')),
        '仅可清理当前远程命名空间内的跟踪引用。',
      )
      const output = await repo.run(['remote', 'prune', '--dry-run', remote])
      check(output.includes('[would prune]'), '没有待清理的远程跟踪引用。')
      const refs = output
        .split('\n')
        .filter((l) => l.includes('[would prune]'))
        .map((l) => l.split('[would prune] ')[1])
      check(
        refs.every((x) => x && x.startsWith(remote + '/')),
        '不支持清理自定义引用。',
      )
      const tracked = new Map(s.refs.filter((x) => x.remote).map((x) => [x.name, x.oid]))
      check(
        refs.every((x) => tracked.has(x) && !/[\s\x00]/.test(x)),
        '引用已变化或为符号引用，请刷新。',
      )
      const input = refs.map((x) => 'delete refs/remotes/' + x + ' ' + tracked.get(x) + '\n').join('')
      return {
        ...plan,
        summary: '清理失效远程记录\n' + refs.join('\n'),
        args: ['update-ref', '--no-deref', '--stdin'],
        input,
      }
    }
    check(action === 'remoteAdd' || action === 'remoteEdit', '不支持的远程操作。')
    check(!dest?.multi, '多地址远程请在终端维护。')
    check(
      typeof url === 'string' &&
        parseRemote(url) &&
        !/^http:\/\//i.test(url) &&
        !/^https:\/\/[^/]*@/i.test(url) &&
        !/^ssh:\/\/[^/]*:[^/]*@/i.test(url),
      '请使用不含密码或令牌的 HTTPS 或 SSH 仓库地址。',
    )
    return {
      ...plan,
      summary: (dest ? '修改' : '添加') + '远程 ' + remote + ' → ' + url + '\n后续自动抓取会访问该地址。',
      args: ['remote', dest ? 'set-url' : 'add', remote, url],
    }
  }
  check(typeof tag === 'string' && tag && !tag.startsWith('-') && tag !== 'HEAD', '标签名无效。')
  const ref = 'refs/tags/' + tag
  await repo.run(['check-ref-format', ref])
  const item = tags.find((x) => x.name === tag)
  if (action === 'tagCreate') {
    check(!item, '本地标签已存在。')
    const oid = d.oid || s.oid
    check(
      typeof oid === 'string' &&
        /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(oid) &&
        (await repo.run(['cat-file', '-t', oid])).trim() === 'commit',
      '请指定有效提交。',
    )
    const message = String(d.message || '').trim()
    check(message.length <= 4000, '标签说明过长。')
    return {
      ...plan,
      summary: '创建' + (message ? '附注' : '轻量') + '标签 ' + tag + ' → ' + oid + '\n' + message,
      args: ['tag', ...(message ? ['-a', '-m', message] : []), '--', tag, oid],
    }
  }
  check(item && d.oid === item.oid, '标签已变化，请刷新。')
  const label = tag + ' · ' + item.oid.slice(0, 10)
  if (action === 'tagDelete')
    return { ...plan, summary: '删除本地标签 ' + label, args: ['update-ref', '-d', ref, item.oid] }
  if (action === 'tagCheckout') {
    check(!s.changes.length, '请先提交或储藏当前改动。')
    return {
      ...plan,
      summary: '以游离 HEAD 检出 ' + label,
      args: ['switch', '--no-overwrite-ignore', '--detach', item.oid],
    }
  }
  check(['tagPush', 'tagRemove'].includes(action) && dest && !dest.multi, '请选择单一地址的远程。')
  const current = (await repo.run(['ls-remote', '--tags', '--refs', remote, ref])).trim().split(/\s+/)[0]
  if (action === 'tagRemove') {
    check(current === item.oid, '远程标签与本地不一致或不存在。')
    return {
      ...plan,
      summary: '永久删除 ' + remote + ' 上的标签 ' + label + '，保留本地标签。',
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
  check(!current, '远程已存在同名标签，不覆盖。')
  return {
    ...plan,
    summary: '推送标签 ' + label + ' 到 ' + remote + '，可能触发部署。',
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

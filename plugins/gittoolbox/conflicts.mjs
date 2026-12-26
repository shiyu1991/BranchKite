import { tr } from './i18n.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { lstat, readFile, realpath, open, rename, unlink, link } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { TextDecoder } from 'node:util'
const hash = (b) => createHash('sha256').update(b).digest('hex')
const check = (x, msg) => {
  if (!x) throw Error(msg)
}
const markers = (s) => /^(?:<{7,}|={7,}|>{7,}|\|{7,})(?:\s|$)/m.test(s)
export async function stages(repo) {
  const raw = await repo.run(['ls-files', '--unmerged', '-z'])
  const files = new Map()
  for (const line of raw.split('\0').filter(Boolean)) {
    const split = line.indexOf('\t'),
      path = line.slice(split + 1)
    const [mode, oid, n] = line.slice(0, split).split(' ')
    if (!files.has(path)) files.set(path, { path })
    files.get(path)[n] = { mode, oid }
  }
  return [...files.values()]
}
async function disk(repo, path) {
  const abs = resolve(repo.root, path)
  check(
    abs === join(repo.root, path) && !path.split(/[\\/]/).some((x) => x === '.' || x === '..' || !x),
    tr('无效路径。'),
  )
  check((await realpath(dirname(abs))) === dirname(abs), tr('目录是链接或已改变。'))
  const info = await lstat(abs).catch((e) => {
    if (e.code !== 'ENOENT') throw e
  })
  if (!info) return { abs, hash: 'missing', text: '' }
  check(info.isFile() && info.nlink === 1, tr('链接、子模块等特殊文件请在外部处理。'))
  check(info.size <= 8 * 1024 * 1024, tr('文件过大，请在外部处理。'))
  const raw = await readFile(abs)
  let text = null
  if (raw.length <= 500000 && !raw.includes(0)) {
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw)
    } catch {}
  }
  return { abs, hash: hash(raw), text, mode: info.mode }
}
export async function conflictFile(repo, path) {
  const f = (await stages(repo)).find((f) => f.path === path)
  check(f, tr('该冲突已经变化，请刷新。'))
  const data = await disk(repo, path)
  const side = async (part) => {
    if (!part) return null
    if (!/^100(644|755)$/.test(part.mode)) return { binary: true }
    const size = Number(await repo.run(['cat-file', '-s', part.oid]))
    if (size > 500000) return { binary: true }
    const text = await repo.run(['cat-file', 'blob', part.oid])
    return text.includes('\0') || text.includes('\uFFFD') ? { binary: true } : { text }
  }
  const [ours, theirs] = await Promise.all([side(f[2]), side(f[3])])
  return { ours, theirs, diskHash: data.hash, text: data.text, version: hash(JSON.stringify([f, data.hash])) }
}
const commands = { 合并: 'merge', 变基: 'rebase', 拣选提交: 'cherry-pick', 还原提交: 'revert' }
export async function conflictPlan(repo, s, d) {
  const action = d.action
  const entries = await stages(repo)
  const [target, index, dirty] = await Promise.all([
    repo.run(
      [
        'rev-parse',
        '--verify',
        '-q',
        { 合并: 'MERGE_HEAD', 变基: 'REBASE_HEAD', 拣选提交: 'CHERRY_PICK_HEAD', 还原提交: 'REVERT_HEAD' }[
          s.operation
        ] || 'HEAD',
      ],
      { allow: [1, 128] },
    ),
    repo.run(['ls-files', '--stage', '-z']),
    repo.run(['diff', '--binary', '--no-textconv', '--no-ext-diff', '--']),
  ])
  const signature = hash(target + '\0' + index + '\0' + dirty)
  if (action === 'continue' || action === 'abort') {
    const cmd = commands[s.operation]
    check(cmd, tr('当前没有支持的 Git 操作。'))
    check(action === 'abort' || !entries.length, tr('还有未解决的文件。'))
    return {
      action,
      signature,
      summary:
        (action === 'abort' ? tr('中止并放弃此次冲突处理的改动 · ') : tr('继续并使用当前暂存内容 · ')) + tr(s.operation),
      stat: (await repo.run(['diff', '--cached', '--stat', '--no-ext-diff', '--'])).slice(0, 5000),
      args: ['-c', 'core.editor=true', cmd, '--' + action],
    }
  }
  const f = entries.find((f) => f.path === d.path)
  check(f, tr('冲突列表已变化。'))
  check(
    [f[1], f[2], f[3]].every((x) => !x || /^100(644|755)$/.test(x.mode)),
    tr('子模块或符号链接冲突请在外部处理。'),
  )
  const file = await conflictFile(repo, d.path)
  check(file.version === d.version, tr('文件已改变，请重新打开。'))
  const plan = {
    action,
    signature,
    path: f.path,
    version: file.version,
    diskHash: file.diskHash,
    summary: tr('标记已解决并暂存 · ') + f.path,
  }
  if (action === 'resolve') {
    check(
      typeof d.text === 'string' && file.text !== null && !file.ours?.binary && !file.theirs?.binary,
      tr('仅支持 UTF-8 文本。'),
    )
    check(
      !markers(d.text) && !d.text.includes('\0') && d.text.length <= 1000000,
      tr('请清除冲突标记或检查文本大小。'),
    )
    plan.text = d.text
  } else if (action === 'mark') {
    check(typeof file.text === 'string' && !markers(file.text), tr('文件仍含冲突标记或为二进制。'))
  } else {
    check(['ours', 'theirs'].includes(action), tr('无效的解决方式。'))
    const side = action === 'ours' ? 2 : 3
    plan.remove = !f[side]
    plan.summary =
      (plan.remove ? tr('按所选版本删除文件') : tr('采用 Git 阶段 ') + side + tr(' 的完整文件')) + tr(' 并暂存 · ') + f.path
  }
  return plan
}
export async function resolveFile(repo, plan) {
  const run = (args) => repo.run(args, { write: true })
  const current = await disk(repo, plan.path)
  check(current.hash === plan.diskHash, tr('文件已改变，请重新打开。'))
  if (plan.remove) return run(['rm', '--', plan.path])
  if (plan.action === 'resolve') {
    const path = join(dirname(current.abs), '.gittoolbox-' + randomUUID() + '.tmp')
    const handle = await open(path, 'wx', 0o600)
    try {
      try {
        await handle.writeFile(Buffer.from(plan.text))
        if (current.mode !== undefined) await handle.chmod(current.mode & 0o777)
        await handle.sync()
      } finally {
        await handle.close()
      }
      check((await disk(repo, plan.path)).hash === plan.diskHash, tr('文件已改变，请重新打开。'))
      if (plan.diskHash === 'missing') await link(path, current.abs)
      else await rename(path, current.abs)
    } finally {
      await unlink(path).catch(() => {})
    }
    check((await disk(repo, plan.path)).hash === hash(Buffer.from(plan.text)), tr('内容被外部修改，未暂存。'))
  } else if (plan.action !== 'mark') await run(['checkout', '--' + plan.action, '--', plan.path])
  await run(['add', '-A', '--', plan.path])
}

import { tr } from './i18n.mjs'
import { sensitive, secret } from './safety.mjs'
import { mkdtemp, unlink, rmdir, lstat, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, isAbsolute } from 'node:path'
import { randomUUID } from 'node:crypto'
import { key, check, rules } from './policy.mjs'
export const workspacePrefix = (path) => 'refs/gittoolbox/snapshots/' + key(path) + '/'
export const namespace = (path, branch) => workspacePrefix(path) + key(branch) + '/'
export const legacyPrefix = (path, branch) =>
  'refs/gittoolbox/snapshots/' + key(JSON.stringify([path, branch])) + '/'
const parts = (s) => s.split('\0').filter(Boolean)
export const validPath = (p) =>
  p &&
  !isAbsolute(p) &&
  !p.split(/[\\/]/).some((v) => ['..', '.git', ''].includes(v.toLowerCase())) &&
  !/[\0\r\n]/.test(p)
async function temp(r, fn) {
  const dir = await mkdtemp(join(tmpdir(), 'gtb-')),
    index = join(dir, 'index')
  try {
    return await fn((args) => r.run(args, { index, write: true }))
  } finally {
    for (const p of [index, index + '.lock']) await unlink(p).catch(() => {})
    await rmdir(dir).catch(() => {})
  }
}
async function safeFile(r, p) {
  if (!validPath(p) || sensitive.test(p)) return false
  let file = r.root
  for (const part of p.split(/[\\/]/)) {
    file = join(file, part)
    const st = await lstat(file).catch((e) => {
      if (e.code !== 'ENOENT') throw e
    })
    if (!st) return true
    if (st.isSymbolicLink()) return false
  }
  const st = await lstat(file)
  return st.isFile() && st.size <= 8 * 1024 * 1024 && !secret((await readFile(file)).toString('utf8'))
}
export async function capture(r) {
  const s = await r.state()
  check(s.oid && !s.operation, tr('请先完成首次提交及进行中的 Git 操作。'))
  const paths = parts(
    await r.run(['status', '--porcelain=v1', '--no-renames', '--untracked-files=all', '-z']),
  ).map((v) => v.slice(3))
  check(paths.length <= 2500, tr('改动超过 2500 项，请缩小范围。'))
  const selected = [],
    excluded = []
  for (const p of paths) ((await safeFile(r, p)) ? selected : excluded).push(p)
  const base = (await r.run(['rev-parse', s.oid + '^{tree}'])).trim()
  const tree = selected.length
    ? await temp(r, async (run) => {
        await run(['read-tree', s.oid])
        for (let i = 0; i < selected.length; i += 50) {
          const group = selected.slice(i, i + 50)
          const known = new Set(parts(await run(['ls-files', '-z', '--', ...group])))
          const files = []
          for (const p of group)
            if (known.has(p) || (await lstat(join(r.root, p)).catch(() => null))) files.push(p)
          if (files.length) await run(['add', '-A', '--', ...files])
        }
        return (await run(['write-tree'])).trim()
      })
    : base
  const branch = s.current ? s.label : '@detached'
  return { tree, base, oid: s.oid, branch, path: r.root, stamp: s.stamp, excluded, selected }
}
export async function materialize(r, c, title) {
  if (!title && c.tree === c.base) return c.oid
  return (
    await r.run(
      [
        '-c',
        'user.name=BranchKite for Codex',
        '-c',
        'user.email=snapshot@local.invalid',
        'commit-tree',
        c.tree,
        '-p',
        c.oid,
        '-m',
        title || 'BranchKite for Codex preview',
      ],
      { write: true },
    )
  ).trim()
}
export async function snapshots(r, path, branch) {
  const raw = await r.run([
    'for-each-ref',
    '--sort=-refname',
    '--format=%(refname)%00%(objectname)%00%(parent)%00%(tree)%00%(subject)',
    namespace(path, branch),
    legacyPrefix(path, branch),
  ])
  return raw
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [ref, oid, parent, tree, title] = line.split('\0')
      const [time, bytes] = ref.split('/').at(-1).split('-')
      return { ref, oid, parent, tree, title, at: +time, size: +bytes || 0 }
    })
    .sort((x, y) => y.at - x.at || y.ref.localeCompare(x.ref))
}
export async function save(r, c, title) {
  check(c.path === r.root && c.tree, tr('快照目标不符。'))
  const oid = await materialize(r, c, title.slice(0, 120))
  const changed = parts(await r.run(['diff', '--name-only', '--no-renames', '-z', c.oid, c.tree, '--']))
  let bytes = 0
  for (const path of changed) bytes += (await lstat(join(r.root, path)).catch(() => null))?.size || 0
  const ref = namespace(r.root, c.branch) + Date.now() + '-' + bytes + '-' + randomUUID()
  await r.run(['update-ref', ref, oid, ''], { write: true })
  return { ref, oid }
}
export async function snapshotPlan(r, d) {
  const c = await capture(r),
    all = await snapshots(r, r.root, c.branch),
    p = await rules(r)
  if (d.action === 'snapshot') {
    const title =
      String(d.title || tr('手动快照'))
        .trim()
        .slice(0, 110) || tr('手动快照')
    return {
      c,
      title,
      summary:
        tr('保存「') + title + tr('」 · ') + c.selected.length + tr(' 个工作区文件，排除 ') + c.excluded.length + tr(' 项。'),
    }
  }
  if (d.action === 'trim') {
    let size = 0
    const drop = all.filter((x, i) => {
      size += x.size
      return i > 0 && (i >= p.limit || size > p.mb * 1048576 || Date.now() - x.at > p.days * 86400000)
    })
    check(drop.length, tr('没有超过保留策略的快照。'))
    return {
      drop,
      summary:
        tr('移除 ') +
        drop.length +
        tr(' 个快照引用，保留最新一份。Git 对象占用不会立即释放。\n') +
        drop.map((x) => x.title + ' · ' + x.oid.slice(0, 9)).join('\n'),
    }
  }
  const snap = all.find((x) => x.ref === d.ref && x.oid === d.oid)
  check(snap, tr('快照已变化。'))
  if (d.action === 'forget')
    return { drop: [snap], summary: tr('删除快照引用 ') + snap.title + ' · ' + snap.oid.slice(0, 9) }
  check(
    d.action === 'restore' && snap.parent === c.oid,
    tr('当前 HEAD 与快照基线不同，请先比较或在独立分支恢复。'),
  )
  let paths = parts(await r.run(['diff', '--name-only', '--no-renames', '-z', c.tree, snap.tree, '--']))
  if (d.file) paths = paths.filter((p) => p === d.file)
  check(paths.length && paths.join(' ').length < 20000, tr('没有可恢复差异或路径过多，请逐文件恢复。'))
  const ignored = new Set(
    parts(await r.run(['ls-files', '--others', '--ignored', '--exclude-standard', '-z', '--', ...paths])),
  )
  for (const p of paths)
    check(
      !ignored.has(p) && !c.excluded.includes(p) && (await safeFile(r, p)),
      tr('检测到忽略文件、敏感内容或特殊路径，停止恢复。'),
    )
  const stat = await r.run(['diff', '--no-renames', '--name-status', c.tree, snap.tree, '--', ...paths])
  return {
    c,
    snap,
    paths,
    summary: tr('恢复 ') + snap.title + tr('。先备份当前工作区，保留暂存区。D 表示将移除的文件。\n') + stat,
  }
}
export async function applySnapshot(r, p) {
  if (p.drop) {
    for (const x of p.drop) await r.run(['update-ref', '-d', x.ref, x.oid], { write: true })
    return
  }
  await save(r, p.c, p.title || tr('恢复前自动备份'))
  if (!p.snap) return
  const now = await capture(r)
  check(now.tree === p.c.tree && now.stamp === p.c.stamp, tr('工作区已变化，请重新预览。'))
  await temp(r, async (run) => {
    await run(['read-tree', p.c.tree])
    await run(['restore', '--worktree', '--source=' + p.snap.tree, '--', ...p.paths])
  })
}
export async function automatic(r) {
  const p = await rules(r)
  if (!p.snapshotMinutes) return { skip: true }
  const s = await r.state()
  if (s.operation || !s.current || !s.changes.length) return { skip: true }
  const all = await snapshots(r, r.root, s.label)
  if (all.length >= p.limit || all.reduce((n, x) => n + x.size, 0) >= p.mb * 1048576)
    return { skip: true, full: true }
  if (Date.now() - (all[0]?.at || 0) < p.snapshotMinutes * 60000) return { skip: true }
  const c = await capture(r)
  if (c.tree === c.base || c.tree === all[0]?.tree) return { skip: true }
  return save(r, c, tr('定时快照'))
}

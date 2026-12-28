import { tr } from './i18n.mjs'
import { existsSync } from 'node:fs'
import { isAbsolute, dirname, join, resolve, basename } from 'node:path'
import { randomUUID } from 'node:crypto'
import { git, rootOf } from './git.mjs'
const tickets = new WeakMap()
const check = (ok, message) => {
  if (!ok) throw Error(message)
}
const safeId = (id) => typeof id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)
function canonical(path) {
  if (!path || !isAbsolute(path)) return ''
  const p = resolve(path)
    .replace(/^\\\\\?\\UNC\\/i, '\\\\')
    .replace(/^\\\\\?\\/, '')
    .replaceAll('\\', '/')
    .replace(/\/+$/, '')
  return process.platform === 'win32' ? p.toLowerCase() : p
}
function owner(roots, cwd) {
  const key = canonical(cwd)
  return roots.find((r) => key === r.key || key.startsWith(r.key + '/'))
}
export function parseTrees(raw) {
  const rows = []
  for (const record of raw.split('\0\0')) {
    if (!record) continue
    const item = { main: rows.length === 0, branch: '', oid: '', locked: false, prunable: false, bare: false }
    for (const str of record.split('\0')) {
      const [k, ...rest] = str.split(' '),
        v = rest.join(' ')
      if (k === 'worktree') item.path = resolve(v)
      if (k === 'HEAD') item.oid = v
      if (k === 'branch') item.branch = v.replace(/^refs\/heads\//, '')
      if (k === 'bare') item.bare = true
      if (k === 'locked') {
        item.locked = true
        item.reason = v
      }
      if (k === 'prunable') {
        item.prunable = true
        item.reason = v
      }
    }
    if (item.path) rows.push(item)
  }
  return rows
}
function nestedRepository(base, cwd) {
  let dir = resolve(cwd)
  while (canonical(dir) !== base) {
    if (existsSync(join(dir, '.git'))) return true
    const up = dirname(dir)
    if (up === dir) break
    dir = up
  }
  return false
}
export function associate(items, ctx) {
  const roots = items
    .map((row) => ({ row, key: canonical(row.path) }))
    .filter((r) => r.key && !r.row.bare)
    .sort((a, b) => b.key.length - a.key.length)
  for (const row of items) row.chats = []
  let db,
    available = false
  const attach = (t) => {
    const match = owner(roots, t.cwd)
    if (!match || nestedRepository(match.key, t.cwd)) return
    match.row.chats.push({
      id: t.id,
      title: String(t.name || t.title || tr('未命名会话'))
        .split(/\r?\n/)[0]
        .slice(0, 100),
      updated: Number(t.updated_at || 0),
      archived: !!t.archived,
      current: t.id === ctx.thread,
      subdir: canonical(t.cwd).slice(match.key.length + 1),
    })
  }
  try {
    const file = join(ctx.home, 'state_5.sqlite')
    if (existsSync(file)) {
      const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
      db = new DatabaseSync(file, { readOnly: true })
      const columns = new Set(
        db
          .prepare('PRAGMA table_info(threads)')
          .all()
          .map((r) => r.name),
      )
      const fields = ['id', 'cwd', 'name', 'title', 'updated_at', 'archived'].filter((c) => columns.has(c))
      // Only return metadata for paths in this repository. Never read message bodies.
      db.function('in_worktree', (path) => (owner(roots, path) ? 1 : 0))
      for (const t of db
        .prepare('SELECT ' + fields.join(',') + ' FROM threads WHERE in_worktree(cwd)=1')
        .iterate()) {
        if (safeId(t.id)) attach(t)
      }
      available = true
    }
  } catch {
    available = false
  } finally {
    db?.close()
  }
  if (ctx.suggested && !items.some((r) => r.chats.some((t) => t.current)))
    attach({ id: ctx.thread, title: tr('当前会话'), cwd: ctx.suggested })
  for (const r of items) {
    r.chats.sort(
      (a, b) =>
        Number(b.current) - Number(a.current) ||
        Number(a.archived) - Number(b.archived) ||
        b.updated - a.updated,
    )
    r.activeCount = r.chats.filter((c) => !c.archived).length
    r.here = r.chats.some((c) => c.current)
  }
  return available
}
async function list(repo, ctx, full = false) {
  const [raw, refs] = await Promise.all([
    repo.run(['worktree', 'list', '--porcelain', '-z']),
    repo.run([
      'for-each-ref',
      '--format=%(refname)%00%(upstream:short)%00%(upstream:track,nobracket)',
      'refs/heads',
    ]),
  ])
  const tracking = new Map(
    refs
      .trimEnd()
      .split(/\r?\n/)
      .map((s) => {
        const [ref, up, track = ''] = s.split('\0')
        return [
          ref,
          {
            up,
            ahead: +(track.match(/ahead (\d+)/)?.[1] || 0),
            behind: +(track.match(/behind (\d+)/)?.[1] || 0),
          },
        ]
      }),
  )
  const common = canonical(
    (await repo.run(['rev-parse', '--path-format=absolute', '--git-common-dir'])).trimEnd(),
  )
  const items = parseTrees(raw)
  let next = 0
  async function inspect() {
    while (next < items.length) {
      const r = items[next++]
      r.current = canonical(r.path) === canonical(repo.root)
      Object.assign(r, tracking.get('refs/heads/' + r.branch))
      if (r.bare) {
        r.error = tr('裸仓库')
        continue
      }
      try {
        check(existsSync(join(r.path, '.git')), tr('工作树目录或 Git 记录缺失'))
        const root = await rootOf(r.path)
        check(canonical(root) === canonical(r.path), tr('工作树路径已变化'))
        check(
          canonical(
            (await git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir'])).trimEnd(),
          ) === common,
          tr('目录属于另一个仓库。'),
        )
        const status = await git(root, [
          'status',
          '--porcelain=v1',
          '-z',
          '--no-renames',
          '--untracked-files=all',
        ])
        const entries = status.split('\0').filter(Boolean)
        r.dirty = entries.length
        r.files = (full ? entries : entries.slice(0, 20)).map((s) => ({
          xy: s.slice(0, 2),
          path: s.slice(3),
        }))
        if (r.oid && !/^0+$/.test(r.oid))
          r.subject = (await git(root, ['log', '-1', '--format=%s', r.oid, '--'])).trim()
      } catch (e) {
        r.error = e.message
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, inspect))
  const available = associate(items, ctx)
  for (const r of items) {
    r.blocked = r.main
      ? tr('主工作树不可移除')
      : r.current
        ? tr('请先切换面板目录')
        : r.error ||
          (r.locked
            ? tr('请先解除锁定')
            : r.dirty
              ? tr('工作区有改动')
              : r.here || r.activeCount
                ? tr('存在关联的未归档会话')
                : !available
                  ? tr('无法核对会话关联')
                  : '')
  }
  return { items, available }
}
export async function treePlan(repo, ctx, d) {
  const data = await list(repo, ctx)
  const r = data.items.find((t) => t.path === d.path)
  const action = d.action
  if (action === 'create') {
    const state = await repo.state()
    const src = state.refs.find((a) => a.ref === d.ref)
    const existing = d.mode === 'existing',
      detached = d.mode === 'detached'
    check(['existing', 'detached', 'branch'].includes(d.mode), tr('未知创建方式'))
    const id = d.ref === 'HEAD' ? state.oid : src?.oid
    check(id && id === d.oid, tr('基准已改变，请刷新后重试。'))
    if (existing) check(src && !src.remote && !src.occupied, tr('本地分支已被检出或不可用。'))
    const name = existing ? src.name : detached ? '' : String(d.name || '').trim()
    if (!detached) {
      check(name && !name.startsWith('-') && name !== 'HEAD' && !name.includes('\\'), tr('分支名无效。'))
      await repo.run(['check-ref-format', 'refs/heads/' + name]).catch(() => {
        throw Error(tr('分支名无效。'))
      })
      check(existing || !state.refs.some((a) => !a.remote && a.name === name), tr('同名分支已存在。'))
    }
    const folder =
      String(d.folder || '').trim() ||
      basename(repo.root) + '-' + (name.replaceAll('/', '-') || id.slice(0, 8))
    check(
      !/[/\\:*?"<>|\x00-\x1f]/.test(folder) && !folder.endsWith('.') && folder !== '.git',
      tr('请输入同级目录名称，不能包含路径符号。'),
    )
    const path = join(dirname(repo.root), folder)
    check(
      !existsSync(path) && !data.items.some((t) => canonical(t.path) === canonical(path)),
      tr('目录已存在或已登记。'),
    )
    return {
      action,
      path,
      name,
      oid: id,
      summary:
        existing ? tr('从 {0} 创建已有分支的工作树', src.name)
          : detached ? tr('从 {0} 创建游离工作树', src?.name || 'HEAD')
            : tr('从 {0} 创建新分支 {1} 的工作树', src?.name || 'HEAD', name),
      args: [
        'worktree',
        'add',
        ...(existing ? [] : detached ? ['--detach'] : ['-b', name]),
        path,
        existing ? name : id,
      ],
    }
  }
  check(r && !r.main && !r.error && r.oid === d.oid, tr('目标工作树不可用或已改变。'))
  const base = { action, path: r.path, oid: r.oid, name: r.branch }
  if (action === 'lock' || action === 'unlock') {
    check(r.locked === (action === 'unlock'), tr('锁定状态已改变。'))
    const reason = String(d.reason || 'BranchKite for Codex')
      .trim()
      .slice(0, 160)
    return {
      ...base,
      summary: action === 'lock' ? tr('锁定此工作树，防止被移除或清理。') : tr('解除工作树锁定。') + (r.reason || ''),
      args: ['worktree', action, ...(action === 'lock' ? ['--reason', reason] : []), r.path],
    }
  }
  check(action === 'remove', tr('未知操作。'))
  check(!r.blocked, r.blocked)
  check(
    !data.items.some((t) => t !== r && canonical(t.path).startsWith(canonical(r.path) + '/')),
    tr('其中包含其他工作树。'),
  )
  check(
    !(await git(r.path, ['status', '--ignored', '--porcelain', '--untracked-files=normal'])).length,
    tr('有改动或被忽略的文件，不能移除。'),
  )
  if (!r.branch)
    check(
      (await repo.run(['for-each-ref', '--contains=' + r.oid, '--format=%(refname)', 'refs/heads/'])).trim(),
      tr('游离提交尚未保存在本地分支，请先创建分支。'),
    )
  const directory = (await git(r.path, ['rev-parse', '--absolute-git-dir'])).trimEnd()
  for (const name of [
    'MERGE_HEAD',
    'REVERT_HEAD',
    'CHERRY_PICK_HEAD',
    'rebase-merge',
    'rebase-apply',
    'sequencer',
    'index.lock',
    'BISECT_LOG',
  ])
    check(!existsSync(join(directory, name)), tr('工作树中有未完成的 Git 操作。'))
  return {
    ...base,
    summary: tr('移除此工作树目录及其中的文件。保留本地分支和会话记录。'),
    args: ['worktree', 'remove', r.path],
  }
}
export async function treeTool(repo, ctx, op, d) {
  if (op === 'list') return list(repo, ctx, d?.full === true)
  if (op === 'link') {
    const tree = (await list(repo, ctx)).items.find((r) => r.path === d.path)
    check(tree && !tree.error, tr('工作树不可用。'))
    if (d.id) check(safeId(d.id) && tree.chats.some((c) => c.id === d.id), tr('会话不属于该工作树。'))
    const url = d.id ? 'codex://threads/' + d.id : 'codex://threads/new?path=' + encodeURIComponent(tree.path)
    return { url }
  }
  if (op === 'prepare') {
    const p = await treePlan(repo, ctx, d),
      ticket = randomUUID()
    tickets.set(repo, { ticket, p, d, until: Date.now() + 90000 })
    const { args, ...summary } = p
    return { ...summary, ticket }
  }
  check(op === 'apply', tr('未知的工作树操作。'))
  return repo.exclusive(async () => {
    const saved = tickets.get(repo)
    check(saved && saved.ticket === d.ticket && saved.until > Date.now(), tr('确认已失效，请重新预览。'))
    tickets.delete(repo)
    const p = await treePlan(repo, ctx, saved.d)
    check(JSON.stringify(p) === JSON.stringify(saved.p), tr('工作树状态已改变，请重新确认。'))
    if (p.action === 'remove') check(d.confirmPath === p.path, tr('移除路径不匹配。'))
    await repo.run(p.args, { write: true, timeout: 55000 })
    return { path: p.path, action: p.action }
  })
}

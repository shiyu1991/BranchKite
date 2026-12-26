import { tr } from './i18n.mjs'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

export async function lists(dir, repo, thread, d) {
  const { DatabaseSync } = await import('node:sqlite')
  const branch = (await repo.run(['symbolic-ref', '-q', 'HEAD'], { allow: [1] })).trim()
  if (branch !== d.branch) throw Error(tr('分支已变化，请刷新变更列表。'))
  const key = createHash('sha256')
    .update(JSON.stringify([repo.root, branch]))
    .digest('hex')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(dir, 'changelists.sqlite'))
  try {
    db.exec(
      'PRAGMA busy_timeout=1500; CREATE TABLE IF NOT EXISTS lists(k TEXT PRIMARY KEY, rev INTEGER, body TEXT)',
    )
    const read = () => db.prepare('SELECT rev,body FROM lists WHERE k=?').get(key)
    if (d.groups !== undefined) {
      const groups = d.groups
      const body = JSON.stringify(groups)
      if (
        !Array.isArray(groups) ||
        body.length > 2000000 ||
        groups.some(
          (g) =>
            !g ||
            typeof g.name !== 'string' ||
            !g.name.trim() ||
            g.name.length > 56 ||
            !Array.isArray(g.paths) ||
            g.paths.some((p) => typeof p !== 'string') ||
            (g.thread != null && typeof g.thread !== 'string'),
        )
      )
        throw Error(tr('变更列表格式无效或过大。'))
      const paths = groups.flatMap((g) => g.paths)
      if (new Set(paths).size !== paths.length || new Set(groups.map((g) => g.name)).size !== groups.length)
        throw Error(tr('列表名称或文件重复。'))
      db.exec('BEGIN IMMEDIATE')
      if ((read()?.rev || 0) !== d.rev) throw Error(tr('其他面板已修改分组，已刷新，请重新操作。'))
      db.prepare('INSERT OR REPLACE INTO lists VALUES(?,?,?)').run(key, d.rev + 1, body)
      db.exec('COMMIT')
    }
    const row = read()
    return { thread, groups: JSON.parse(row?.body || '[]'), rev: row?.rev || 0 }
  } finally {
    db.close()
  }
}

import { tr } from './i18n.mjs'
import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { Repository, rootOf } from './git.mjs'
export const check = (ok, msg) => {
  if (!ok) throw Error(msg)
}
export const key = (s) => createHash('sha256').update(s).digest('hex').slice(0, 32)
export async function readSetting(repo, k) {
  const raw = await repo.run(['config', '--local', '--get', 'gittoolbox.' + k], { allow: [1] })
  return decodeSetting(raw)
}
export function decodeSetting(raw) {
  if (!raw?.trim()) return {}
  try {
    return JSON.parse(Buffer.from(raw.trim(), 'base64').toString())
  } catch {
    throw Error(tr('无法解析本地 BranchKite for Codex 设置。'))
  }
}
export function writeSetting(repo, k, value) {
  return repo.run(
    ['config', '--local', 'gittoolbox.' + k, Buffer.from(JSON.stringify(value)).toString('base64')],
    { write: true },
  )
}
export const defaults = {
  protected: '',
  conventional: false,
  issue: false,
  snapshotMinutes: 0,
  limit: 30,
  days: 30,
  mb: 200,
}
export function sanitize(d) {
  const value = {
    protected: String(d.protected || '').trim(),
    conventional: !!d.conventional,
    issue: !!d.issue,
    snapshotMinutes: +d.snapshotMinutes,
    limit: +d.limit,
    days: +d.days,
    mb: +d.mb,
  }
  check(
    value.protected.length < 1000 && [0, 5, 15, 30, 60].includes(value.snapshotMinutes),
    tr('分支规则或间隔无效。'),
  )
  for (const k of ['limit', 'days', 'mb'])
    check(Number.isInteger(value[k]) && value[k] >= 1 && value[k] <= 5000, tr('请输入 1–5000 的整数。'))
  return value
}
export async function rules(repo) {
  return sanitize({ ...defaults, ...(await readSetting(repo, 'policy')) })
}
export async function enforce(repo, branch, msg) {
  const p = await rules(repo)
  const hit = p.protected
    .split(/[,\s，]+/)
    .filter(Boolean)
    .some((x) => (x.endsWith('*') ? branch.startsWith(x.slice(0, -1)) : branch === x))
  check(!hit, tr('分支 ') + branch + tr(' 已受本地策略保护，请通过任务分支和合并请求操作。'))
  if (msg !== undefined) {
    const title = msg.split(/\r?\n/, 1)[0]
    if (p.conventional)
      check(
        /^[a-z]+(?:\([^\r\n()]+\))?!?: .+\S/.test(title) || /^[a-z]+(?:\([^\r\n()]+\))?!?: \S/.test(title),
        tr('提交说明需符合 Conventional Commits，例如 feat(ui): 增加筛选。'),
      )
    if (p.issue)
      check(/(?:#\d+|\b[A-Z][A-Z0-9]+-\d+\b)/.test(title), tr('提交标题需包含 #123 或 ABC-123 一类任务编号。'))
  }
}
export async function projects(home, op, path) {
  const { DatabaseSync } = await import('node:sqlite')
  mkdirSync(home, { recursive: true })
  const db = new DatabaseSync(join(home, 'projects.sqlite'))
  try {
    db.exec('PRAGMA busy_timeout=1500; CREATE TABLE IF NOT EXISTS projects(path TEXT PRIMARY KEY)')
    if (op === 'pin') db.prepare('INSERT OR IGNORE INTO projects VALUES(?)').run(await rootOf(path))
    else if (op === 'unpin') db.prepare('DELETE FROM projects WHERE path=?').run(path)
    else check(op === 'list', tr('未知项目操作。'))
    const items = db.prepare('SELECT path FROM projects ORDER BY path').all()
    let i = 0
    async function inspect() {
      while (i < items.length) {
        const row = items[i++]
        try {
          const root = await rootOf(row.path)
          check(root === row.path, tr('仓库已移动'))
          const raw = await new Repository(root).run(['status', '--porcelain=v2', '--branch', '-z'])
          const lines = raw.split('\0')
          row.branch = lines.find((v) => v.startsWith('# branch.head '))?.slice(14)
          row.delta = lines.find((v) => v.startsWith('# branch.ab '))?.slice(12)
          row.dirty = lines.filter((v) => /^[12u?] /.test(v)).length
        } catch (e) {
          row.error = e.message
        }
      }
    }
    await Promise.all([inspect(), inspect(), inspect()])
    return { items }
  } finally {
    db.close()
  }
}

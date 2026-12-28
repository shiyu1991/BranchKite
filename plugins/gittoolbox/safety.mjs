import { tr } from './i18n.mjs'
import { join } from 'node:path'
import { lstat } from 'node:fs/promises'

// The SQLite transaction is an OS-backed mutex. On process exit the OS releases it.
// No worktree data or Git credentials are persisted here.
export async function withWriter(directory, fn) {
  const { DatabaseSync } = await import('node:sqlite')
  const file = join(directory, 'gittoolbox-writer.sqlite')
  const st = await lstat(file).catch((e) => {
    if (e.code !== 'ENOENT') throw e
  })
  if (st && (!st.isFile() || st.nlink !== 1)) throw Error(tr('写入锁路径异常，已停止操作。'))
  const db = new DatabaseSync(file)
  try {
    try {
      db.exec('PRAGMA busy_timeout=0; BEGIN IMMEDIATE')
    } catch (e) {
      if (e.errcode === 5 || e.errcode === 6) throw Error(tr('其他 BranchKite for Codex 面板正在写入，请稍后刷新重试。'))
      throw e
    }
    return await fn()
  } finally {
    db.close()
  }
}

export const sensitive =
  /(^|\/)(\.env($|\.)|\.npmrc$|\.netrc$|id_(rsa|ed25519|ecdsa|dsa)($|\.)|credentials(\.|$)|secrets?(\.|$))|\.(pem|pfx|key|p12)$/i
const credential =
  /(?:gh[pousr]_|github_pat_|glpat-|\bsk-)[\w-]{8,}|AKIA[A-Z0-9]{16}|(?:https?|ssh):\/\/[^/\s]+:[^/\s]*@|\bBearer\s+[a-z0-9._~+/-]{8,}/i
export const secret = (s) =>
  credential.test(s) ||
  /BEGIN [\w ]*PRIVATE KEY|(?:password|api[_-]?key|token|secret|authorization)\s*["']?\s*[:=]\s*["']?[^\s"']{8,}/i.test(
    s,
  )
export function redact(s) {
  return String(s)
    .replace(/\x1b\[[0-9;]*m/g, '')
    .replace(/([a-z][a-z+.-]*:\/\/)[^\s/]+@/gi, '$1***@')
    .replace(new RegExp(credential, 'ig'), '***')
    .replace(/((?:token|secret|password|authorization|api[_-]?key)[\w.-]*["']?\s*[:=]\s*)[^\r\n]+/gi, '$1***')
    .replace(
      /-----BEGIN [\w ]*PRIVATE KEY-----[\s\S]*?(?:-----END [\w ]*PRIVATE KEY-----|$)/gi,
      tr('[已隐藏私钥]'),
    )
}

import { tr } from './i18n.mjs'
import { readFile, open, unlink, writeFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

// The common Git directory is shared by sibling worktrees and MCP processes.
export async function fetchRemote(repo, auto) {
  const dir = (await repo.run(['rev-parse', '--path-format=absolute', '--git-common-dir'])).trimEnd()
  const mark = join(dir, 'gittoolbox-fetch-time'),
    lock = mark + '.lock'
  let file
  try {
    file = await open(lock, 'wx')
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
    const age = Date.now() - (await stat(lock)).mtimeMs
    if (age < 120000) throw Error(tr('另一个面板正在抓取，请稍后刷新。'))
    await unlink(lock)
    file = await open(lock, 'wx')
  }
  try {
    const previous = Number(await readFile(mark, 'utf8').catch(() => 0))
    if (auto && Date.now() - previous < 60000 && previous <= Date.now()) return { at: previous }
    await repo.run(['fetch', '--all', '--no-prune', '--no-recurse-submodules'], {
      write: true,
      timeout: 55000,
    })
    const at = Date.now()
    await writeFile(mark, String(at))
    return { at }
  } finally {
    await file.close()
    await unlink(lock)
  }
}

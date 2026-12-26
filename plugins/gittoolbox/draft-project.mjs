import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { lstatSync, realpathSync } from 'node:fs'
import { mkdtemp, rmdir, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'

const run = promisify(execFile)
const markerPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/

// Compile the bundled read-only adapter in a fresh directory. Never run a cached
// executable from a repository or try to change desktop accessibility settings.
async function readWindow(marker) {
  if (process.platform !== 'win32') return ''
  const fw = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319')
  const temp = await mkdtemp(join(tmpdir(), 'gittoolbox-window-'))
  const exe = join(temp, 'ProjectContext.exe')
  try {
    const opts = { cwd: temp, windowsHide: true, timeout: 4000, maxBuffer: 8192, encoding: 'utf8' }
    const libs = ['WindowsBase', 'UIAutomationClient', 'UIAutomationTypes']
    await run(
      join(fw, 'csc.exe'),
      [
        '/nologo',
        '/codepage:65001',
        '/target:exe',
        '/out:' + exe,
        ...libs.map((lib) => '/reference:' + join(fw, 'WPF', lib + '.dll')),
        join(import.meta.dirname, 'ProjectContext.cs'),
      ],
      opts,
    )
    const { stdout } = await run(exe, [marker], opts)
    return stdout.trim()
  } finally {
    await unlink(exe).catch(() => {})
    await rmdir(temp).catch(() => {})
  }
}

// The project label is never a filesystem path. Only use a unique local project
// and a unique registered root, and don't let Git walk up into a parent repo.
export async function draftRoot(home, marker, read = readWindow) {
  if (typeof marker !== 'string' || !markerPattern.test(marker)) return ''
  let db
  try {
    const label = await read(marker)
    if (!label || label.length > 255 || /[\0\r\n]/.test(label)) return ''
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
    db = new DatabaseSync(join(home, 'state_5.sqlite'), { readOnly: true })
    const matches = db.prepare(
      'SELECT r.path FROM projects p LEFT JOIN project_roots r ON r.project_id = p.id WHERE p.name = ? LIMIT 2',
    ).all(label)
    if (matches.length !== 1) return ''
    const path = matches[0].path
    if (!path || !isAbsolute(path) || (process.platform === 'win32' && !/^[A-Za-z]:[\\/]/.test(path))) return ''
    const root = realpathSync(path)
    const git = lstatSync(join(root, '.git'))
    return git.isFile() || git.isDirectory() ? root : ''
  } catch {
    return ''
  } finally {
    db?.close()
  }
}

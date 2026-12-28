import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tr } from './i18n.mjs'
import { check } from './policy.mjs'
import { withWriter } from './safety.mjs'
import { available, downloadVersion, installVersion, tools, validate } from './updates.mjs'

const hour = 3600000
const day = 24 * hour
const newer = (a, b) => a.localeCompare(b, 'en', { numeric: true }) > 0
const stable = /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/
const modes = ['manual', 'notify', 'download', 'auto']
const directory = (home) => join(home, 'gittoolbox-releases')
const filename = (home) => join(directory(home), 'updates.json')
const same = (a, b) => !!a && a.version === b?.version && a.oid === b?.oid

// A tag can exist while CI is still running, or after a failed build. Only
// the public stable release can authorize an unattended download.
export async function latestRelease(request = fetch) {
  const res = await request('https://api.github.com/repos/shiyu1991/BranchKiteForCodex/releases/latest', {
    redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'BranchKite' },
  }).catch(() => { throw Error(tr('无法检查正式版本，请稍后重试。')) })
  if (!res.ok) throw Error(tr('无法检查正式版本，请稍后重试。'))
  const release = await res.json()
  const { tag_name: version, target_commitish: oid } = release
  check(release.draft === false && release.prerelease === false && release.published_at &&
    stable.test(version) && /^[0-9a-f]{40}$/.test(oid) &&
    release.html_url === 'https://github.com/shiyu1991/BranchKiteForCodex/releases/tag/' + version &&
    ['BranchKite-windows.zip', 'BranchKite-demo.html', 'SHA256SUMS.txt'].every((name) =>
      release.assets?.some((a) => a.name === name && a.state === 'uploaded' && /^sha256:[0-9a-f]{64}$/.test(a.digest))),
    tr('正式版信息不完整，已停止更新。'))
  return { version, oid }
}

function read(home) {
  try {
    check(lstatSync(directory(home)).isDirectory(), tr('不是有效的更新目录。'))
    const st = lstatSync(filename(home))
    if (!st.isFile() || st.nlink !== 1 || st.size > 65536) throw Error()
    const state = JSON.parse(readFileSync(filename(home), 'utf8'))
    if (!state || typeof state !== 'object' || Array.isArray(state)) throw Error()
    return state
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw Error(tr('更新设置无法读取，已暂停自动更新。'))
  }
}

async function save(home, state) {
  const dir = directory(home)
  mkdirSync(dir, { recursive: true })
  check(lstatSync(dir).isDirectory(), tr('不是有效的更新目录。'))
  const temp = join(dir, randomUUID() + '.tmp')
  await writeFile(temp, JSON.stringify(state), { flag: 'wx' })
  await rename(temp, filename(home))
}

// The explicit setting applies across all projects in one Codex installation.
// Old per-project preferences can never opt the user into unattended installs.
function mode(state, legacy) {
  if (modes.includes(state.mode)) return state.mode
  return ['manual', 'download'].includes(legacy) ? legacy : 'notify'
}

function status(s, running, legacy) {
  const latest = s.latest?.version
  const update = stable.test(latest) && newer(latest, running)
  return {
    mode: mode(s, legacy), latest, checked: s.checked, next: s.next || 0,
    update, problem: s.problem, snooze: s.snooze || 0,
    downloaded: update && same(s.staged, s.latest),
    queued: update && (s.mode === 'auto' || s.pending?.once === true) && same(s.pending, s.latest),
  }
}

// Called inside the manual install's writer lock. A rollback must not be
// undone by an earlier scheduled install or a download still in progress.
export async function manualSwitch(home, current, target) {
  const s = read(home)
  delete s.pending
  delete s.staged
  delete s.problem
  s.revision = randomUUID()
  if (newer(current, target) && s.mode === 'auto') s.mode = 'notify'
  await save(home, s)
}

export async function manage(home, running, op, data = {}, service = {}) {
  const { legacy } = data
  const view = () => status(read(home), running, legacy)
  if (op === 'status') return view()
  if (op === 'mode' || op === 'later') {
    return withWriter(home, async () => {
      const s = read(home)
      if (op === 'mode') {
        check(modes.includes(data.mode) && (data.mode !== 'auto' || data.confirm === true),
          tr('请选择更新方式并确认自动安装。'))
        s.mode = data.mode
        s.revision = randomUUID()
        delete s.pending
        delete s.problem
        s.next = 0
        s.snooze = 0
      } else s.snooze = Date.now() + day
      await save(home, s)
      return view()
    })
  }
  check(['poll', 'refresh', 'stage'].includes(op), tr('未知操作。'))
  const initial = view()
  const auto = op === 'poll'
  if (op === 'stage') check(data.confirm === true && data.version === initial.latest && initial.update, tr('确认已过期。'))
  if (auto && (initial.mode === 'manual' || initial.next > Date.now())) return initial
  const folder = directory(home)
  mkdirSync(folder, { recursive: true })
  check(lstatSync(folder).isDirectory(), tr('不是有效的更新目录。'))
  // Separate the network lock from the short preferences lock. Users may
  // disable automatic installation at any point during a download.
  return withWriter(folder, async () => {
    // Another panel may have finished the daily check before us.
    const before = read(home)
    const selected = mode(before, legacy)
    if (auto && (selected === 'manual' || before.next > Date.now())) return view()
    let latest
    try {
      latest = await (service.latest || latestRelease)()
      if (op === 'stage') check(data.version === latest.version && same(before.latest, latest), tr('版本已下载或标签发生变化，请重新检查。'))
      const shouldDownload = newer(latest.version, running) &&
        (op === 'stage' || ['download', 'auto'].includes(selected))
      let staged
      if (shouldDownload && mode(read(home), legacy) === selected) {
        const { cli, git } = service.cli ? service : tools(home)
        const { current, root } = await available(home, cli)
        check(current === running, tr('已安装版本已变化，请重启 Codex 后重试。'))
        const path = join(folder, latest.version)
        const file = same(before.staged, latest) && before.staged.digest ===
          await validate(path, latest.version).catch(() => null)
          ? before.staged : await downloadVersion(folder, latest, git, true)
        staged = { ...latest, root, current, digest: file.digest }
      }
      return await withWriter(home, async () => {
        const s = read(home)
        if (selected !== mode(s, legacy) || s.revision !== before.revision) return view()
        if (!same(s.latest, latest)) {
          delete s.staged
          delete s.pending
          s.snooze = 0
        }
        s.latest = latest
        s.checked = Date.now()
        s.next = s.checked + day
        if (op === 'refresh') s.snooze = 0
        delete s.problem
        if (staged) s.staged = staged
        if (staged && (s.mode === 'auto' || op === 'stage')) s.pending = { ...staged, once: op === 'stage' }
        await save(home, s)
        return view()
      })
    } catch (error) {
      await withWriter(home, async () => {
        const s = read(home)
        if (selected !== mode(s, legacy) || s.revision !== before.revision) return
        s.next = Date.now() + hour
        if (latest) {
          // A changed release or failed verification invalidates any previous
          // permission to install the old files, including a one-time request.
          delete s.pending
          delete s.staged
          if (!same(s.latest, latest)) s.snooze = 0
          s.latest = latest
          s.checked = Date.now()
        }
        s.problem = latest ? 'download' : 'check'
        await save(home, s)
      })
      if (!auto) throw error
      return view()
    }
  })
}

// Shared read transactions last exactly as long as each cached MCP process.
// A short-lived installer can take an exclusive lock only after the last one exits.
export function lease(home, exclusive) {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  mkdirSync(directory(home), { recursive: true })
  check(lstatSync(directory(home)).isDirectory(), tr('不是有效的更新目录。'))
  const file = join(directory(home), 'active.sqlite')
  const st = lstatSync(file, { throwIfNoEntry: false })
  check(!st || (st.isFile() && st.nlink === 1), tr('写入锁路径异常，已停止操作。'))
  const db = new DatabaseSync(file)
  try {
    db.exec('PRAGMA busy_timeout=' + (exclusive ? 0 : 8000))
    db.exec(exclusive ? 'BEGIN EXCLUSIVE' : 'BEGIN; SELECT count(*) FROM sqlite_schema')
    return db
  } catch (error) {
    db.close()
    if (exclusive && error.errcode === 5) return null
    throw error
  }
}

export async function finishUpdate(home, service = tools(home)) {
  const active = lease(home, true)
  if (!active) return false
  try {
    return await withWriter(home, async () => {
      const s = read(home), p = s.pending
      if (!p || (s.mode !== 'auto' && p.once !== true)) return false
      try {
        const state = await available(home, service.cli)
        const plugins = JSON.parse(await service.cli('list', '--marketplace', 'branchkite-local', '--json'))
        const installed = plugins.installed?.find(x => x.pluginId === 'branchkite-codex@branchkite-local')
        check(installed?.enabled && installed.installed && 'v' + installed.version === state.current &&
          resolve(installed.source.path) === resolve(state.root, 'plugins', 'gittoolbox'), tr('确认已过期。'))
        check(same(p, s.latest) && stable.test(p.version) && newer(p.version, state.current) &&
          p.current === state.current && p.root === state.root && Date.now() - s.checked < 7 * day,
          tr('确认已过期。'))
        const path = join(state.folder, p.version)
        check(await validate(path, p.version) === p.digest, tr('安装文件已经变化。'))
        await installVersion(state, { ...p, path }, home, service.cli)
        delete s.problem
      } catch {
        s.problem = 'install'
        if (s.mode === 'auto') s.mode = 'notify'
        s.next = Date.now() + day
      }
      delete s.pending
      await save(home, s)
      return !s.problem
    })
  } finally {
    active.close()
  }
}

export function watchUpdates(home, version) {
  const installed = join(home, 'plugins', 'cache', 'branchkite-local', 'branchkite-codex', version)
  if (resolve(installed) !== import.meta.dirname) return
  let active
  try { active = lease(home, false) } catch { return }
  process.once('exit', (code) => {
    active.close()
    if (code !== 0) return
    try {
      const s = read(home)
      if (!s.pending || (s.mode !== 'auto' && s.pending.once !== true)) return
      const child = spawn(process.execPath, [import.meta.filename, '--finish-update'], {
        cwd: home, env: { ...process.env, CODEX_HOME: home }, detached: true,
        windowsHide: true, stdio: 'ignore',
      })
      child.unref()
    } catch {}
  })
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url &&
    process.argv[2] === '--finish-update') {
  await finishUpdate(process.env.CODEX_HOME)
}

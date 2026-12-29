import { tr } from './i18n.mjs'
import { withWriter } from './safety.mjs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join, dirname, basename, resolve } from 'node:path'
import { readFile, readdir, mkdir, mkdtemp, rename, lstat, writeFile, rm } from 'node:fs/promises'
import { randomUUID, createHash } from 'node:crypto'
import { cliPath } from './draft.mjs'
import { check } from './policy.mjs'
import { needsPanelBuild, panelBuild, readPanel, installedBuildMatches } from './panel.mjs'
const origin = 'https://github.com/shiyu1991/BranchKiteForCodex.git'
const exec = promisify(execFile)
const valid = (v) => /^v\d+\.\d+\.\d+$/.test(v)
const newest = (a, b) => b.localeCompare(a, 'en', { numeric: true })
const pending = new WeakMap()
const market = 'branchkite-local',
  id = 'branchkite-codex@' + market
export function tools(home) {
  const opts = {
    cwd: home,
    timeout: 28000,
    maxBuffer: 8000000,
    windowsHide: true,
    env: { ...process.env, CODEX_HOME: home, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' },
  }
  return {
    cli: async (...args) => (await exec(cliPath(), ['plugin', ...args], opts)).stdout,
    git: async (...args) => (await exec('git', args, opts)).stdout,
  }
}
export async function validate(root, version) {
  const dir = join(root, 'plugins', 'gittoolbox')
  for (const p of [root, join(root, '.agents'), join(root, '.agents', 'plugins'), join(root, 'plugins'), dir])
    check((await lstat(p)).isDirectory(), tr('不是有效的更新目录。'))
  const config = JSON.parse(await readFile(join(dir, 'plugin.json'), 'utf8'))
  check('v' + config.version === version && config.name === 'branchkite-codex', tr('目录与插件版本不匹配。'))
  const digest = createHash('sha256')
  async function visit(path) {
    const st = await lstat(path)
    check(!st.isSymbolicLink(), tr('更新包不能包含符号链接。'))
    if (st.isDirectory()) for (const name of (await readdir(path)).sort()) await visit(join(path, name))
    else {
      check(st.isFile() && st.size <= 8000000, tr('更新文件不是普通文件或过大。'))
      digest.update(JSON.stringify([path.slice(root.length), st.size])).update(await readFile(path))
    }
  }
  await visit(join(root, '.agents', 'plugins'))
  await visit(join(root, 'plugins'))
  const configMarket = JSON.parse(
    await readFile(join(root, '.agents', 'plugins', 'marketplace.json'), 'utf8'),
  )
  check(
    configMarket.name === market &&
      configMarket.plugins?.length === 1 &&
      configMarket.plugins[0].name === 'branchkite-codex' &&
      configMarket.plugins[0].source?.path === './plugins/gittoolbox',
    tr('市场入口不匹配。'),
  )
  for (const name of ['server.mjs', 'panel.html', 'mcp.json'])
    check((await lstat(join(dir, name))).isFile(), tr('缺少安装文件'))
  // Releases through 1.2.1 have no panel fingerprint. Keep rollback to them available.
  if (needsPanelBuild(config.version)) {
    check((await lstat(join(dir, 'panel.mjs'))).isFile(), tr('缺少安装文件'))
    readPanel(dir, panelBuild(dir, config.version))
  }
  return digest.digest('hex')
}
export async function switchMarket(cli, old, target, verify) {
  async function add(root) {
    await cli('marketplace', 'add', root)
    await cli('add', id)
  }
  // Keep the plugin enabled while switching marketplace sources. Codex replaces
  // its versioned cache when adding the selected version.
  try {
    await cli('marketplace', 'remove', market)
    await add(target)
    await verify?.()
  } catch {
    try {
      await cli('marketplace', 'remove', market).catch(() => {})
      await add(old)
    } catch {
      throw Error(tr('安装失败且自动回退未完成，请用保留目录重新安装：') + old)
    }
    throw Error(tr('安装失败，已回退到之前版本。'))
  }
}
async function marketVersion(root) {
  const file = join(root, 'plugins', 'gittoolbox', 'plugin.json')
  const manifest = JSON.parse(await readFile(file, 'utf8'))
  const version = 'v' + manifest.version
  check(manifest.name === 'branchkite-codex' && valid(version), tr('BranchKite for Codex 市场的插件清单无效。'))
  return version
}
export async function available(home, cli) {
  const data = JSON.parse(await cli('marketplace', 'list', '--json'))
  const root = data.marketplaces.find((x) => x.name === market)?.root
  check(root, tr('当前没有本地 BranchKite for Codex 市场。'))
  const folder = join(home, 'gittoolbox-releases')
  const records = await readFile(join(folder, 'previous.json'), 'utf8')
    .then(JSON.parse)
    .catch(() => [])
  const previous = Array.isArray(records) ? records : []
  const current = await marketVersion(root)
  const map = new Map([[current, { path: root }]])
  // Legacy entries hold parent directories. Source installations need their exact path.
  const dirs = new Set([dirname(root), folder])
  for (const item of previous) {
    if (typeof item === 'string') dirs.add(item)
    else if (typeof item?.path === 'string' && valid(item.version) && !map.has(item.version)) {
      if ((await marketVersion(item.path).catch(() => null)) === item.version)
        map.set(item.version, { path: item.path })
    }
  }
  for (const dir of dirs) {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (!entry.isDirectory() || !valid(entry.name)) continue
      const path = join(dir, entry.name)
      if (!map.has(entry.name) && (await marketVersion(path).catch(() => null)) === entry.name)
        map.set(entry.name, { path })
    }
  }
  return { root, folder, map, current, previous }
}
export async function updates(repo, home, op, d, service = tools(home)) {
  const { git, cli } = service
  const { root, folder, map, current, previous } = await available(home, cli)
  const local = [...map.keys()].sort(newest)
  if (op === 'local') return { local, current }
  if (op === 'install')
    return withWriter(home, async () => {
      const p = pending.get(repo)
      check(p && d.ticket === p.ticket && p.until > Date.now() && p.root === root &&
        p.current === current && map.get(p.version)?.path === p.path, tr('确认已过期。'))
      pending.delete(repo)
      check((await validate(p.path, p.version)) === p.digest, tr('安装文件已经变化。'))
      await service.manualSwitch?.(home, current, p.version)
      await installVersion({ root, current, previous, folder }, p, home, cli)
      return { ok: true }
    })
  if (op === 'preview') {
    const item = map.get(d.version)
    check(item && item.path !== root, tr('请选择另一个已下载的版本。'))
    const digest = await validate(item.path, d.version)
    const ticket = randomUUID()
    pending.set(repo, { ...item, digest, ticket, version: d.version, root, current, until: Date.now() + 90000 })
    return {
      ticket,
      summary: tr('切换插件市场到 ') + item.path + tr('，重新安装后请重启 Codex。\n包指纹 ') + digest,
    }
  }
  const raw = await git('ls-remote', '--tags', origin, 'refs/tags/v*')
  const peeled = new Map(
    raw
      .trim()
      .split(/\r?\n/)
      .filter((l) => l.endsWith('^{}'))
      .map((line) => {
        const [oid, ref] = line.split('\t')
        return [ref.slice(0, -3), oid]
      }),
  )
  const releases = raw
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [oid, ref] = line.split('\t')
      return { version: ref?.slice(10), oid: peeled.get(ref) || oid }
    })
    .filter((x) => valid(x.version) && /^[0-9a-f]{40}$/.test(x.oid))
    .sort((a, b) => newest(a.version, b.version))
  if (op === 'check') return { local, releases, current }
  const release = releases.find((x) => x.version === d.version && x.oid === d.oid)
  check(op === 'download' && release && !map.has(d.version), tr('版本已下载或标签发生变化，请重新检查。'))
  await downloadVersion(folder, release, git)
  return { ok: true }
}

export async function installVersion({ root, current, previous, folder }, p, home, cli) {
  await mkdir(folder, { recursive: true })
  if (dirname(root) !== folder || basename(root) !== current) {
    const saved = [{ path: root, version: current }, ...previous.filter((item) => item?.path !== root)]
    await writeFile(join(folder, 'previous.json'), JSON.stringify(saved))
  }
  const dir = join(p.path, 'plugins', 'gittoolbox')
  const build = needsPanelBuild(p.version.slice(1))
    ? panelBuild(dir, p.version.slice(1)) : null
  await switchMarket(cli, root, p.path, async () => {
    if (!build) return
    const plugins = JSON.parse(await cli('list', '--marketplace', market, '--json'))
    const selected = plugins.installed?.find(item => item.pluginId === id)
    check(installedBuildMatches(dir, home, build, selected), tr('目录与插件版本不匹配。'))
  })
}

export async function downloadVersion(folder, release, git, reuse = false) {
  await mkdir(folder, { recursive: true })
  check(valid(release.version) && /^[0-9a-f]{40}$/.test(release.oid), tr('版本已下载或标签发生变化，请重新检查。'))
  const stage = await mkdtemp(join(folder, 'download-'))
  try {
    const cache = join(stage, 'source')
    await git('clone', '--quiet', '--no-checkout', '--depth=1', '--branch', release.version, origin, cache)
    const oid = (await git('-C', cache, 'rev-parse', 'HEAD')).trim()
    check(oid === release.oid, tr('下载提交与标签不符。'))
    const packageRoot = join(stage, 'release')
    const entries = (
      await git('-C', cache, 'ls-tree', '-r', '-z', oid, '--', '.agents/plugins', 'plugins/gittoolbox')
    )
      .split('\0')
      .filter(Boolean)
    for (const item of entries) {
      const match = /^100(?:644|755) blob ([\da-f]+)\t([a-zA-Z0-9_.\/-]+)$/.exec(item)
      check(match && !match[2].split('/').includes('..'), tr('不支持的包内容。'))
      const path = join(packageRoot, match[2])
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, await git('-C', cache, 'cat-file', 'blob', match[1]), { flag: 'wx' })
    }
    const digest = await validate(packageRoot, release.version)
    const path = join(folder, release.version)
    if (reuse && await lstat(path).catch((e) => {
      if (e.code !== 'ENOENT') throw e
    })) {
      check(await validate(path, release.version) === digest, tr('安装文件已经变化。'))
    } else {
      await rename(packageRoot, path)
    }
    return { path, digest }
  } finally {
    if (dirname(resolve(stage)) === resolve(folder) && basename(stage).startsWith('download-'))
      await rm(stage, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }
}

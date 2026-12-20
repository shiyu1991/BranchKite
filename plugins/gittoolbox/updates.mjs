import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join, dirname, basename } from 'node:path'
import { readFile, readdir, mkdir, mkdtemp, rename, lstat, writeFile } from 'node:fs/promises'
import { randomUUID, createHash } from 'node:crypto'
import { cliPath } from './draft.mjs'
import { check } from './policy.mjs'
const origin = 'https://github.com/shiyu1991/gittoolbox.git'
const exec = promisify(execFile)
const valid = (v) => /^v\d+\.\d+\.\d+$/.test(v)
const newest = (a, b) => b.localeCompare(a, 'en', { numeric: true })
const pending = new WeakMap()
const market = 'gittoolbox-local',
  id = 'gittoolbox@' + market
function tools(home) {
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
async function validate(root, version) {
  const dir = join(root, 'plugins', 'gittoolbox')
  const config = JSON.parse(await readFile(join(dir, 'plugin.json'), 'utf8'))
  check('v' + config.version === version && config.name === 'gittoolbox', '目录与插件版本不匹配。')
  const digest = createHash('sha256')
  async function visit(path) {
    const st = await lstat(path)
    check(!st.isSymbolicLink(), '更新包不能包含符号链接。')
    if (st.isDirectory()) for (const name of (await readdir(path)).sort()) await visit(join(path, name))
    else digest.update(path.slice(root.length)).update(await readFile(path))
  }
  await visit(join(root, '.agents', 'plugins'))
  await visit(join(root, 'plugins'))
  for (const name of ['server.mjs', 'panel.html', 'mcp.json'])
    check((await lstat(join(dir, name))).isFile(), '缺少安装文件')
  return digest.digest('hex')
}
export async function switchMarket(cli, old, target) {
  async function add(root) {
    await cli('marketplace', 'add', root)
    await cli('add', id)
  }
  await cli('remove', id)
  try {
    await cli('marketplace', 'remove', market)
    await add(target)
  } catch {
    try {
      await cli('marketplace', 'remove', market).catch(() => {})
      await add(old)
    } catch {
      throw Error('安装失败且自动回退未完成，请用保留目录重新安装：' + old)
    }
    throw Error('安装失败，已回退到之前版本。')
  }
}
async function available(home, cli) {
  const data = JSON.parse(await cli('marketplace', 'list', '--json'))
  const root = data.marketplaces.find((x) => x.name === market)?.root
  check(root, '当前没有本地 GitToolBox 市场。')
  const folder = join(home, 'gittoolbox-releases')
  const previous = await readFile(join(folder, 'previous.json'), 'utf8')
    .then(JSON.parse)
    .catch(() => [])
  const map = new Map()
  for (const dir of [dirname(root), folder, ...previous.filter((x) => typeof x === 'string')]) {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (!entry.isDirectory() || !valid(entry.name)) continue
      const path = join(dir, entry.name)
      try {
        map.set(entry.name, { path, digest: await validate(path, entry.name) })
      } catch {}
    }
  }
  return { root, folder, map }
}
export async function updates(repo, home, op, d, service = tools(home)) {
  const { git, cli } = service
  const { root, folder, map } = await available(home, cli)
  const local = [...map.keys()].sort(newest)
  if (op === 'local') return { local, current: basename(root) }
  if (op === 'install')
    return repo.exclusive(async () => {
      const p = pending.get(repo)
      check(p && d.ticket === p.ticket && p.until > Date.now() && p.root === root, '确认已过期。')
      pending.delete(repo)
      check((await validate(p.path, p.version)) === p.digest, '安装文件已经变化。')
      await mkdir(folder, { recursive: true })
      if (dirname(root) !== folder)
        await writeFile(join(folder, 'previous.json'), JSON.stringify([dirname(root)]))
      await switchMarket(cli, root, p.path)
      return { ok: true }
    })
  if (op === 'preview') {
    const item = map.get(d.version)
    check(item && item.path !== root, '请选择另一个已下载的版本。')
    const ticket = randomUUID()
    pending.set(repo, { ...item, ticket, version: d.version, root, until: Date.now() + 90000 })
    return {
      ticket,
      summary: '切换插件市场到 ' + item.path + '，重新安装后请重启 Codex。\n包指纹 ' + item.digest,
    }
  }
  const raw = await git('ls-remote', '--tags', '--refs', origin, 'refs/tags/v*')
  const releases = raw
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [oid, ref] = line.split('\t')
      return { version: ref?.slice(10), oid }
    })
    .filter((x) => valid(x.version) && /^[0-9a-f]{40}$/.test(x.oid))
    .sort((a, b) => newest(a.version, b.version))
  if (op === 'check') return { local, releases, current: basename(root) }
  const release = releases.find((x) => x.version === d.version && x.oid === d.oid)
  check(op === 'download' && release && !map.has(d.version), '版本已下载或标签发生变化，请重新检查。')
  await mkdir(folder, { recursive: true })
  const stage = await mkdtemp(join(folder, 'download-'))
  const cache = join(stage, 'source')
  await git('clone', '--quiet', '--no-checkout', '--depth=1', '--branch', release.version, origin, cache)
  const oid = (await git('-C', cache, 'rev-parse', 'HEAD')).trim()
  check(oid === release.oid, '下载提交与标签不符。')
  const packageRoot = join(stage, 'release')
  const entries = (
    await git('-C', cache, 'ls-tree', '-r', '-z', oid, '--', '.agents/plugins', 'plugins/gittoolbox')
  )
    .split('\0')
    .filter(Boolean)
  for (const item of entries) {
    const match = /^100(?:644|755) blob ([\da-f]+)\t([a-zA-Z0-9_.\/-]+)$/.exec(item)
    check(match && !match[2].split('/').includes('..'), '不支持的包内容。')
    const path = join(packageRoot, match[2])
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, await git('-C', cache, 'cat-file', 'blob', match[1]), { flag: 'wx' })
  }
  await validate(packageRoot, release.version)
  await rename(packageRoot, join(folder, release.version))
  return { ok: true }
}

import { createHash, randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { lstatSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { cliPath } from './draft.mjs'
import { tr } from './i18n.mjs'

const market = 'branchkite-local'
const extension = 'org.branchkite.build'
export const needsPanelBuild = (version) => version.localeCompare('1.2.1', 'en', { numeric: true }) > 0
export const panelDigest = (bytes) => createHash('sha256').update(bytes).digest('hex')
export const versionMarker = (version) => '<meta name="branchkite-version" content="' + version + '">'
const cacheDir = (home, version) => join(home, 'plugins', 'cache', market, 'branchkite-codex', version)
const mismatch = () => Error(tr('面板与插件版本不匹配。请重新安装完整的 BranchKite for Codex 安装包并重启 Codex。'))

// The manifest is the last file published by the builder. Never infer the UI
// version from visible text (the changelog contains many older version numbers).
export function panelBuild(dir, version) {
  const manifest = JSON.parse(readFileSync(join(dir, 'plugin.json'), 'utf8'))
  const digest = manifest.extensions?.[extension]?.panelSha256
  if (manifest.name !== 'branchkite-codex' || typeof manifest.version !== 'string' ||
      !/^\d+\.\d+\.\d+$/.test(manifest.version) || (version && manifest.version !== version) ||
      typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) throw mismatch()
  return { version: manifest.version, digest }
}

export function readPanel(dir, build) {
  const path = join(dir, 'panel.html')
  if (!lstatSync(path).isFile()) throw mismatch()
  const bytes = readFileSync(path)
  if (panelDigest(bytes) !== build.digest || !bytes.subarray(0, 256).includes(versionMarker(build.version)))
    throw mismatch()
  return bytes.toString('utf8')
}

function repair(dir, source, build) {
  if (!lstatSync(dir).isDirectory() || !lstatSync(join(dir, 'plugin.json')).isFile() ||
      panelBuild(dir, build.version).digest !== build.digest ||
      panelBuild(source, build.version).digest !== build.digest) throw mismatch()
  const html = readPanel(source, build)
  const path = join(dir, 'panel.html')
  const tmp = path + '.' + randomUUID() + '.tmp'
  writeFileSync(tmp, html, { flag: 'wx' })
  try {
    if (panelBuild(dir, build.version).digest !== build.digest) throw mismatch()
    renameSync(tmp, path)
  } finally {
    try { unlinkSync(tmp) } catch {}
  }
  return readPanel(dir, build)
}

// An interrupted source checkout can leave the previous panel in a new
// version's cache. Consult only this Codex home's registered marketplace.
export async function servePanel(dir, home, build) {
  try {
    return readPanel(dir, build)
  } catch {
    if (resolve(dir) !== resolve(cacheDir(home, build.version))) throw mismatch()
  }
  try {
    const { stdout } = await promisify(execFile)(cliPath(), ['plugin', 'marketplace', 'list', '--json'], {
      cwd: home, env: { ...process.env, CODEX_HOME: home }, windowsHide: true, timeout: 8000,
    })
    const root = JSON.parse(stdout).marketplaces.find((m) => m.name === market)?.root
    if (root) return repair(dir, join(root, 'plugins', 'gittoolbox'), build)
  } catch {}
  throw mismatch()
}

export function verifyInstalledPanel(source, home, build) {
  const dir = cacheDir(home, build.version)
  if (panelBuild(dir, build.version).digest !== build.digest) throw mismatch()
  try {
    readPanel(dir, build)
  } catch {
    repair(dir, source, build)
  }
}

// A running MCP can lock the version directory on Windows. Only skip a
// redundant reinstall when Codex already enabled this exact source and build.
async function alreadyInstalled(source, home, build) {
  const { stdout } = await promisify(execFile)(cliPath(), ['plugin', 'list', '--marketplace', market, '--json'], {
    env: { ...process.env, CODEX_HOME: home }, windowsHide: true, timeout: 8000,
  })
  const current = JSON.parse(stdout).installed?.find((p) => p.pluginId === 'branchkite-codex@' + market)
  return installedBuildMatches(source, home, build, current)
}

export function installedBuildMatches(source, home, build, current) {
  if (!current?.enabled || !current.installed || current.version !== build.version ||
      current.source?.source !== 'local' || !current.source.path || resolve(current.source.path) !== resolve(source))
    return false
  return cacheMatches(source, home, build)
}

function cacheMatches(source, home, build) {
  const dest = cacheDir(home, build.version)
  for (const name of readdirSync(source, { recursive: true })) {
    const file = join(source, name)
    if (name === 'panel.html' || lstatSync(file).isDirectory()) continue
    if (!lstatSync(file).isFile() || !readFileSync(file).equals(readFileSync(join(dest, name)))) return false
  }
  verifyInstalledPanel(source, home, build)
  return true
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const home = process.env.CODEX_HOME || join(homedir(), '.codex')
    const build = panelBuild(import.meta.dirname)
    readPanel(import.meta.dirname, build)
    if (process.argv[2] === '--current' && !await alreadyInstalled(import.meta.dirname, home, build))
      process.exit(1)
    if (process.argv[2] === '--installed' && !cacheMatches(import.meta.dirname, home, build))
      throw mismatch()
    console.log('BranchKite for Codex UI verified', build.version, build.digest.slice(0, 12))
  } catch {
    if (process.argv[2] === '--current') process.exit(1)
    console.error('Panel verification failed. Reinstall the complete BranchKite for Codex package and restart Codex.')
    console.error(mismatch().message)
    process.exitCode = 1
  }
}

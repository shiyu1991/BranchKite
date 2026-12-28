// One-time Windows installer migration. Old and new versions share the
// update lock and data paths, but have different Codex registrations.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { lease } from '../plugins/gittoolbox/update-manager.mjs'
import { switchMarket, tools, validate } from '../plugins/gittoolbox/updates.mjs'
import { withWriter } from '../plugins/gittoolbox/safety.mjs'
import { panelBuild, readPanel, verifyInstalledPanel } from '../plugins/gittoolbox/panel.mjs'

const home = process.env.CODEX_HOME || join(homedir(), '.codex')
const legacy = 'gittoolbox-local'
const dir = join(home, 'plugins', 'cache', legacy, 'gittoolbox')
const read = path => JSON.parse(readFileSync(path, 'utf8'))
function knownInstallation() {
  if (!existsSync(dir)) return false
  return readdirSync(dir, { withFileTypes: true }).some(entry => {
    if (!entry.isDirectory() || !/^\d+\.\d+\.\d+$/.test(entry.name)) return false
    const path = join(dir, entry.name, 'plugin.json')
    if (!existsSync(path)) return false
    const manifest = read(path)
    return manifest.name === 'gittoolbox' && manifest.version === entry.name &&
      ['BranchKite', 'GitToolBox'].includes(manifest.extensions?.['com.openai']?.interface?.displayName)
  })
}

// An extracted ZIP may now live in a different folder but use the same marketplace ID.
// Only replace our own single-plugin market. Keep its source available for rollback.
async function relocate() {
  const { cli } = tools(home)
  const root = resolve(import.meta.dirname, '..')
  const markets = JSON.parse(await cli('marketplace', 'list', '--json')).marketplaces
  const old = markets.find(m => m.name === 'branchkite-local')
  if (!old || resolve(old.root) === root) return
  const installed = async () => JSON.parse(await cli('list', '--marketplace', 'branchkite-local', '--json'))
    .installed.find(item => item.pluginId === 'branchkite-codex@branchkite-local')
  const previous = await installed()
  if (!previous?.installed || previous.source?.source !== 'local' ||
      resolve(previous.source.path) !== resolve(old.root, 'plugins/gittoolbox'))
    throw Error('Unexpected marketplace source. 插件来源不匹配，未更改原安装。')
  const source = join(root, 'plugins', 'gittoolbox')
  const build = panelBuild(source)
  await validate(old.root, 'v' + previous.version)
  await validate(root, 'v' + build.version)
  await switchMarket(cli, old.root, root, async () => {
    const current = await installed()
    if (!current?.enabled || current.version !== build.version || resolve(current.source.path) !== source)
      throw Error('New installation not verified. 尚未验证新安装。')
    verifyInstalledPanel(source, home, build)
  })
}

async function migrate() {
  const mode = process.argv[2]
  const currentCache = join(home, 'plugins', 'cache', 'branchkite-local', 'branchkite-codex')
  const canRelocate = mode !== '--finish' && existsSync(currentCache)
  if (!canRelocate && !knownInstallation()) return
  const exclusive = lease(home, true)
  if (!exclusive) throw Error('Exit BranchKite for Codex after active tasks finish, then retry. 请等任务结束并退出旧版后重试。')
  try {
    if (mode === '--relocate' && canRelocate) return await withWriter(home, relocate)
    if (mode !== '--finish') return
    const { cli } = tools(home)
    const source = resolve(import.meta.dirname, '../plugins/gittoolbox')
    const build = panelBuild(source)
    const current = JSON.parse(await cli('list', '--marketplace', 'branchkite-local', '--json')).installed
      .find(item => item.pluginId === 'branchkite-codex@branchkite-local')
    if (!current?.enabled || current.version !== build.version || resolve(current.source.path) !== source)
      throw Error('New installation not verified. 尚未验证新安装。')
    readPanel(join(home, 'plugins', 'cache', 'branchkite-local', 'branchkite-codex', build.version), build)
    const markets = JSON.parse(await cli('marketplace', 'list', '--json')).marketplaces
    const old = markets.find(m => m.name === legacy)
    // An in-place upgrade already advertises the new name at the old path.
    const inPlace = !old && markets.some(m => m.name === 'branchkite-local' &&
      resolve(m.root, 'plugins/gittoolbox') === source)
    const config = old && read(join(old.root, '.agents', 'plugins', 'marketplace.json'))
    if (old && (config.name !== legacy || config.plugins.length !== 1 ||
        config.plugins[0].name !== 'gittoolbox' || config.plugins[0].source?.path !== './plugins/gittoolbox'))
      throw Error('Unexpected old marketplace. 旧市场内容有变化，请手动检查。')
    if (!old && !inPlace) return
    await cli('remove', 'gittoolbox@gittoolbox-local')
    if (old) await cli('marketplace', 'remove', legacy)
    else await cli('marketplace', 'remove', legacy).catch(() => {})
    console.log('Migrated to BranchKite for Codex. 已迁移旧插件。')
  } finally {
    exclusive.close()
  }
}

try { await migrate() } catch (error) {
  console.error(error.message)
  process.exitCode = 1
}

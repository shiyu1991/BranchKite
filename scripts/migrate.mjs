// One-time Windows installer migration. Old and new versions share the
// update lock and data paths, but have different Codex registrations.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { lease } from '../plugins/gittoolbox/update-manager.mjs'
import { tools } from '../plugins/gittoolbox/updates.mjs'
import { panelBuild, readPanel } from '../plugins/gittoolbox/panel.mjs'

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

async function migrate() {
  if (!knownInstallation()) return
  const exclusive = lease(home, true)
  if (!exclusive) throw Error('Exit BranchKite after active tasks finish, then retry. 请等任务结束并退出旧版后重试。')
  try {
    if (process.argv[2] !== '--finish') return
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

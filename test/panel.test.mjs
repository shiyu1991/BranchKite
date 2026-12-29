import test from 'node:test'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { lease } from '../plugins/gittoolbox/update-manager.mjs'
import { join, resolve } from 'node:path'
import { panelBuild, panelDigest, readPanel, servePanel, verifyInstalledPanel, versionMarker } from '../plugins/gittoolbox/panel.mjs'
import pkg from '../package.json' with { type: 'json' }

function fixture(t) {
  const folder = resolve('test-results')
  mkdirSync(folder, { recursive: true })
  const home = mkdtempSync(join(folder, 'panel-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const source = join(home, 'source')
  const active = join(home, 'plugins', 'cache', 'branchkite-local', 'branchkite-codex', pkg.version)
  const html = versionMarker(pkg.version) + '<title>BranchKite for Codex</title>'
  function stage(dir, content) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'panel.html'), content)
    writeFileSync(join(dir, 'plugin.json'), JSON.stringify({
      name: 'branchkite-codex', version: pkg.version,
      extensions: { 'org.branchkite.build': { panelSha256: panelDigest(content) } },
    }))
  }
  stage(source, html)
  stage(active, html)
  return { source, home, active, html, stage, build: panelBuild(source, pkg.version) }
}

test('the Codex marketplace, skill, CLI, MCP and UI share the new plugin identity', () => {
  const market = JSON.parse(readFileSync('.agents/plugins/marketplace.json'))
  assert.equal(market.name, 'branchkite-local')
  assert.equal(market.plugins.length, 1)
  assert.equal(market.plugins[0].name, 'branchkite-codex')
  const src = market.plugins[0].source.path
  const plugin = JSON.parse(readFileSync(join(src, 'plugin.json')))
  assert.equal(plugin.name, market.plugins[0].name)
  assert.equal(plugin.extensions['com.openai'].interface.displayName, 'BranchKite for Codex')
  const mcp = JSON.parse(readFileSync(join(src, 'mcp.json')))
  assert.deepEqual(Object.keys(mcp.mcpServers), [plugin.name])
  assert.match(readFileSync(join(src, 'skills', 'gittoolbox', 'SKILL.md'), 'utf8'), /^name: branchkite-codex$/m)
  assert.ok(readFileSync('Install.cmd', 'utf8').includes(plugin.name + '@' + market.name))
})

test('Windows installer migrates the old plugin only after the new one is ready', {
  skip: process.platform !== 'win32' || !process.env.CODEX_EXE,
}, (t) => {
  const { home, source } = fixture(t)
  const opts = { env: { ...process.env, CODEX_HOME: home }, windowsHide: true, encoding: 'utf8' }
  const cli = (...args) => execFileSync(process.env.CODEX_EXE, ['plugin', ...args], opts)
  const dir = join(source, 'plugins', 'gittoolbox')
  mkdirSync(dir, { recursive: true })
  mkdirSync(join(source, '.agents', 'plugins'), { recursive: true })
  writeFileSync(join(source, '.agents', 'plugins', 'marketplace.json'), JSON.stringify({
    name: 'gittoolbox-local', plugins: [{ name: 'gittoolbox', source: { source: 'local', path: './plugins/gittoolbox' } }],
  }))
  const old = JSON.parse(readFileSync('plugins/gittoolbox/plugin.json'))
  old.name = 'gittoolbox'
  old.version = '1.3.0'
  old.extensions['com.openai'].interface.displayName = 'BranchKite'
  writeFileSync(join(dir, 'plugin.json'), JSON.stringify(old))
  cli('marketplace', 'add', source)
  cli('add', 'gittoolbox@gittoolbox-local')
  const installed = () => JSON.parse(cli('list', '--json')).installed.map(item => item.pluginId)
  assert.ok(installed().includes('gittoolbox@gittoolbox-local'))
  const install = () => execFileSync('cmd.exe', ['/d', '/c', 'Install.cmd', '--quiet'], opts)
  install()
  assert.deepEqual(installed().filter(id => id.endsWith('-local')), ['branchkite-codex@branchkite-local'])
  assert.equal(JSON.parse(cli('marketplace', 'list', '--json')).marketplaces.some(m => m.name === 'gittoolbox-local'), false)
  install()
  assert.ok(installed().includes('branchkite-codex@branchkite-local'))
  const cached = join(home, 'plugins/cache/branchkite-local/branchkite-codex', pkg.version, 'server.mjs')
  writeFileSync(cached, 'stale service')
  const verify = () => execFileSync(process.execPath, ['plugins/gittoolbox/panel.mjs', '--installed'],
    { ...opts, stdio: 'pipe' })
  assert.throws(verify, /verification failed/)
  install()
  verify()
  assert.deepEqual(readFileSync(cached), readFileSync('plugins/gittoolbox/server.mjs'))
})

test('a renamed ZIP folder can replace a known marketplace only after the last service exits', {
  skip: process.platform !== 'win32' || !process.env.CODEX_EXE,
}, (t) => {
  const { home, source } = fixture(t)
  const opts = { env: { ...process.env, CODEX_HOME: home }, windowsHide: true, encoding: 'utf8', stdio: 'pipe' }
  const cli = (...args) => execFileSync(process.env.CODEX_EXE, ['plugin', ...args], opts)
  const registered = () => JSON.parse(cli('marketplace', 'list', '--json')).marketplaces
    .find(m => m.name === 'branchkite-local').root
  for (const dir of ['.agents/plugins', 'plugins/gittoolbox']) cpSync(dir, join(source, dir), { recursive: true })
  cli('marketplace', 'add', source)
  cli('add', 'branchkite-codex@branchkite-local')
  const install = () => execFileSync('cmd.exe', ['/d', '/c', 'Install.cmd', '--quiet'], opts)
  const active = lease(home, false)
  try {
    assert.throws(install, /Exit BranchKite for Codex/)
    assert.equal(registered(), source)
  } finally { active.close() }
  install()
  assert.equal(registered(), resolve('.'))
  assert.ok(readFileSync(join(source, 'plugins/gittoolbox/plugin.json'), 'utf8').includes('branchkite-codex'))
})

test('the checked-in panel, plugin manifest and package version agree', () => {
  const dir = resolve('plugins/gittoolbox')
  const build = panelBuild(dir, pkg.version)
  assert.ok(readPanel(dir, build).includes(versionMarker(pkg.version)))
  assert.throws(() => panelBuild(dir, '0.1.0'))
})

test('a matching digest alone cannot make an old panel with a new changelog valid', (t) => {
  const { active, stage } = fixture(t)
  stage(active, versionMarker('1.2.0') + '<p>' + pkg.version + '</p>')
  assert.throws(() => readPanel(active, panelBuild(active)))
})

test('installation recovers missing and stale cache files but rejects tampered or different sources', (t) => {
  const { source, active, build, home, html, stage } = fixture(t)
  const path = join(active, 'panel.html')
  rmSync(path)
  verifyInstalledPanel(source, home, build)
  assert.equal(readFileSync(path, 'utf8'), html)
  writeFileSync(path, html + 'corrupt')
  verifyInstalledPanel(source, home, build)
  assert.equal(readFileSync(path, 'utf8'), html)
  writeFileSync(path, 'old')
  writeFileSync(join(source, 'panel.html'), 'bad source')
  assert.throws(() => verifyInstalledPanel(source, home, build))
  stage(source, html + 'different build')
  assert.throws(() => verifyInstalledPanel(source, home, build))
  assert.equal(readFileSync(path, 'utf8'), 'old')
})

test('a damaged checkout cannot invoke cache recovery or serve stale HTML', async (t) => {
  const { home, source, build } = fixture(t)
  writeFileSync(join(source, 'panel.html'), 'old')
  await assert.rejects(servePanel(source, home, build))
  assert.equal(readFileSync(join(source, 'panel.html'), 'utf8'), 'old')
})

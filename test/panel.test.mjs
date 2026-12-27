import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { panelBuild, panelDigest, readPanel, servePanel, verifyInstalledPanel, versionMarker } from '../plugins/gittoolbox/panel.mjs'
import pkg from '../package.json' with { type: 'json' }

function fixture(t) {
  const folder = resolve('test-results')
  mkdirSync(folder, { recursive: true })
  const home = mkdtempSync(join(folder, 'panel-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const source = join(home, 'source')
  const active = join(home, 'plugins', 'cache', 'gittoolbox-local', 'gittoolbox', pkg.version)
  const html = versionMarker(pkg.version) + '<title>BranchKite</title>'
  function stage(dir, content) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'panel.html'), content)
    writeFileSync(join(dir, 'plugin.json'), JSON.stringify({
      name: 'gittoolbox', version: pkg.version,
      extensions: { 'org.branchkite.build': { panelSha256: panelDigest(content) } },
    }))
  }
  stage(source, html)
  stage(active, html)
  return { source, home, active, html, stage, build: panelBuild(source, pkg.version) }
}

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

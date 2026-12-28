import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { checkPrivacy } from './release.mjs'
import { panelBuild, readPanel } from '../plugins/gittoolbox/panel.mjs'

const read = (file) => readFileSync(file, 'utf8')
const { version } = JSON.parse(read('package.json'))
assert.match(version, /^\d+\.\d+\.\d+$/)
const plugin = 'plugins/gittoolbox/'
const manifest = JSON.parse(read(plugin + 'plugin.json'))
assert.equal(manifest.version, version)
assert.equal(manifest.name, 'branchkite-codex')
// Keep the skill path stable for in-place ZIP upgrades, and check its published ID.
assert.match(read(plugin + 'skills/gittoolbox/SKILL.md'), /^name: branchkite-codex$/m)
assert.equal(JSON.parse(read('package-lock.json')).packages[''].version, version)
for (const file of ['Install.cmd', 'ui/bridge.js', plugin + 'server.mjs',
  plugin + 'panel.html', 'docs/release-notes.md', 'test-results/BranchKite.html']) {
  assert.ok(read(file).includes(version), file + ' does not include ' + version)
}
// GitHub resolves the release tag, but the asset names must stay the same.
const archive = 'BranchKite-windows.zip'
const demo = 'BranchKite-demo.html'
const latest = 'https://github.com/shiyu1991/BranchKiteForCodex/releases/latest'
for (const file of ['README.md', 'README.en.md']) {
  const text = read(file)
  for (const url of [latest, latest + '/download/' + archive, latest + '/download/' + demo]) {
    assert.ok(text.includes('](' + url + ')'), file + ' is missing ' + url)
  }
  assert.doesNotMatch(text, /\/releases\/(?:download|tag)\/v\d|BranchKite-v\d/, file + ' pins a release')
}
assert.equal(read(plugin + 'LICENSE'), read('LICENSE'), 'Run npm run build before packaging')
const offline = read('test-results/BranchKite.html')
const encodedPanel = JSON.stringify(readPanel(plugin, panelBuild(plugin, version))).replaceAll('<', '\\u003c')
assert.ok(offline.includes(encodedPanel) && offline.includes('MIT License'), 'Rebuild the offline demo')

// Do not collect arbitrary files from the local marketplace or the developer's checkout.
const modules = [
  'en', 'messages', 'i18n', 'commit', 'conflicts', 'draft-project', 'draft', 'fetch', 'flow', 'forge', 'git', 'lists',
  'log', 'merge-text', 'navigator', 'operations', 'organize', 'panel', 'policy', 'refs', 'safety', 'sequence',
  'server', 'snapshots', 'studio', 'sync', 'tasks', 'team', 'update-manager', 'updates', 'worktrees',
]
const files = [
  'scripts/migrate.mjs',
  '.agents/plugins/marketplace.json', 'Install.cmd', 'README.md', 'README.en.md',
  'LICENSE', 'CONTRIBUTING.md', 'SECURITY.md', 'docs/guide.zh-CN.md', 'docs/installation.md',
  'docs/release-notes.md', 'docs/review-1.1.0.md', 'docs/git-coverage.md', 'docs/media/branchkite-for-codex.svg', 'docs/media/tour.gif',
  'docs/media/history-en.png', 'docs/media/worktrees-en.png', 'docs/media/tour-en.gif',
  'docs/media/history.png', 'docs/media/worktrees.png', 'BranchKite.html',
  ...[
    ...modules.map((name) => name + '.mjs'),
    'LICENSE', 'THIRD-PARTY-NOTICES.txt', 'mark.svg', 'mcp.json', 'panel.html', 'plugin.json',
    'ProjectContext.cs', 'skills/gittoolbox/SKILL.md', 'skills/gittoolbox/agents/openai.yaml',
  ].map((file) => plugin + file),
]
const out = resolve('dist')
mkdirSync(out, { recursive: true })
const stage = mkdtempSync(resolve('test-results', 'package-'))
const tar = (args) => execFileSync('tar.exe', args, { cwd: stage, encoding: 'utf8', windowsHide: true })
try {
  for (const file of files) {
    const source = file === 'BranchKite.html' ? 'test-results/' + file : file
    assert.ok(lstatSync(source).isFile(), source)
    checkPrivacy(read(source))
    const target = join(stage, 'BranchKite', file)
    mkdirSync(dirname(target), { recursive: true })
    copyFileSync(source, target)
  }
  const staged = join(stage, 'BranchKite', plugin)
  assert.equal(readPanel(staged, panelBuild(staged, version)), read(plugin + 'panel.html'))
  tar(['-a', '-cf', archive, 'BranchKite'])
  const contents = tar(['-tf', archive]).split(/\r?\n/).filter((name) => name && !name.endsWith('/'))
  assert.deepEqual(contents.sort(), files.map((file) => 'BranchKite/' + file).sort())
  copyFileSync(join(stage, archive), join(out, archive))
  copyFileSync(join(stage, 'BranchKite', 'BranchKite.html'), join(out, demo))
  const hashes = [archive, demo].map((file) =>
    createHash('sha256').update(readFileSync(join(out, file))).digest('hex') + '  ' + file)
  writeFileSync(join(out, 'SHA256SUMS.txt'), hashes.join('\n') + '\n')
  console.log('Packaged', contents.length, 'files in', join(out, archive))
} finally {
  if (dirname(stage) === resolve('test-results')) rmSync(stage, { recursive: true, force: true })
}

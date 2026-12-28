import { build } from 'esbuild'
import { readFileSync, writeFileSync, existsSync, renameSync, unlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import pkg from '../package.json' with { type: 'json' }
import { panelDigest, versionMarker } from '../plugins/gittoolbox/panel.mjs'
import path from 'node:path'
const out = 'plugins/gittoolbox/'
const { version } = pkg
const manifest = JSON.parse(readFileSync(out + 'plugin.json', 'utf8'))
assert.match(version, /^\d+\.\d+\.\d+$/)
for (const file of ['ui/bridge.js', out + 'server.mjs']) {
  const declared = readFileSync(file, 'utf8').match(/^(?:export )?const version = '([^']+)'/m)
  assert.equal(declared?.[1], version, file + ' version must match package.json')
}
function publish(file, contents) {
  const target = path.resolve(out, file)
  if (existsSync(target) && readFileSync(target).equals(Buffer.from(contents))) return
  // Stage outside the plugin so Codex cannot copy an unfinished file.
  const tmp = path.resolve(out, '..', '.' + file + '.' + randomUUID())
  writeFileSync(tmp, contents, { flag: 'wx' })
  try {
    renameSync(tmp, target)
  } catch (error) {
    unlinkSync(tmp)
    throw error
  }
}
const mark = 'data:image/svg+xml;base64,' + readFileSync(out + 'mark.svg').toString('base64')
const bundle = await build({
  entryPoints: ['ui/main.jsx'],
  jsx: 'automatic',
  jsxImportSource: 'preact',
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome116',
  define: { __MARK__: JSON.stringify(mark) },
  write: false,
  minify: true,
  metafile: true,
  legalComments: 'inline',
})
const js = bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const css = [
  'ui/panel.css',
  'ui/commit.css',
  'ui/log.css',
  'ui/trees.css',
  'ui/flow.css',
  'ui/studio.css',
  'ui/team.css',
  'ui/tasks.css',
]
  .map((f) => readFileSync(f, 'utf8'))
  .join('\n')
const html =
  '<!doctype html><html lang="und"><head><meta charset="utf-8">' + versionMarker(version) +
  '<meta name="viewport" content="width=device-width,initial-scale=1"><title>BranchKite for Codex</title><style>' +
  css +
  '</style></head><body><div id="app"></div><script>' +
  js +
  '</script></body></html>'
const packages = new Set()
for (const input of Object.keys(bundle.metafile.inputs)) {
  const match = input.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)/)
  if (match) packages.add(match[1])
}
const licenses = [...packages].map((name) => {
  const folder = path.join('node_modules', name)
  const file = [
    'LICENSE',
    'LICENSE.md',
    'LICENSE.txt',
    'LICENSE-MIT',
    'LICENSE.MIT',
    'LICENSE-MIT.md',
    'LICENSE.BSD',
  ].find((f) => existsSync(path.join(folder, f)))
  if (!file) throw Error('License not found: ' + name)
  return name + '\n\n' + readFileSync(path.join(folder, file), 'utf8')
})
publish('THIRD-PARTY-NOTICES.txt', licenses.join('\n\n----------------\n\n'))
publish('LICENSE', readFileSync('LICENSE'))
publish('panel.html', html)
// Changing the manifest version can immediately trigger a Codex cache refresh.
manifest.version = version
manifest.extensions['org.branchkite.build'] = { panelSha256: panelDigest(html) }
publish('plugin.json', JSON.stringify(manifest, null, 2) + '\n')
console.log('BranchKite for Codex UI', Buffer.byteLength(html), 'bytes', ...packages)

import { build } from 'esbuild'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import path from 'node:path'
const out = 'plugins/gittoolbox/'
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
  '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BranchKite</title><style>' +
  css +
  '</style></head><body><div id="app"></div><script>' +
  js +
  '</script></body></html>'
writeFileSync(out + 'panel.html', html)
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
writeFileSync(out + 'THIRD-PARTY-NOTICES.txt', licenses.join('\n\n----------------\n\n'))
writeFileSync(out + 'LICENSE', readFileSync('LICENSE'))
console.log('BranchKite UI', Buffer.byteLength(html), 'bytes', ...packages)

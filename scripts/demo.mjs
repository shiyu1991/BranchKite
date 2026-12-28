import { demoPage } from '../plugins/gittoolbox/release-assets.mjs'
import { details, health } from '../plugins/gittoolbox/log.mjs'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fixture } from '../test/fixture.mjs'
import { Repository } from '../plugins/gittoolbox/git.mjs'
import pkg from '../package.json' with { type: 'json' }
const f = fixture()
try {
  const repo = new Repository(f.cwd)
  f.change('theme.css', 'body { color: #416; }\n')
  f.change('draft.ts', '// draft')
  const data = {
    version: pkg.version,
    mark: 'data:image/svg+xml;base64,' + readFileSync('plugins/gittoolbox/mark.svg').toString('base64'),
    state: await repo.state(),
    log: (await repo.history({ all: true })).list,
    changes: {},
    pairs: {},
    files: {},
    patches: {},
  }
  const state = data.state
  state.root = 'D:\\Demo\\atlas-web'
  for (const row of state.refs) if (row.occupied) row.occupied = state.root
  const ids = [...new Set(state.refs.map((r) => r.oid))]
  for (const a of ids)
    for (const b of ids) {
      const count = f
        .run('rev-list', '--left-right', '--count', a + '...' + b, '--')
        .split(/\s+/)
        .map(Number)
      const files = f
        .run('diff', '--name-status', '--no-renames', a, b, '--')
        .split('\n')
        .filter(Boolean)
        .map((v) => {
          const [xy, c] = v.split('\t')
          return { xy, path: c.startsWith('"') ? '界面.ts' : c }
        })
      data.pairs[a + '_' + b] = { files, left: count[0], right: count[1], pair: [a, b] }
    }
  data.merged = (await health(repo)).merged
  data.secondary = {}
  for (const c of data.log) {
    data.files[c.oid] = await details(repo, { oid: c.oid })
    if (c.parents.length > 1) data.secondary[c.oid] = await details(repo, { oid: c.oid, parent: 1 })
  }
  for (const files of [
    ...Object.values(data.files),
    ...Object.values(data.secondary),
    ...Object.values(data.pairs),
    { files: state.changes },
  ]) {
    for (const entry of files.files) {
      if (entry.xy === '??') continue
      for (const blame of [false, true]) {
        if (blame && entry.xy.includes('D')) continue
        const path = entry.path,
          pair = files.pair
        const key = [pair?.join('_') || 'work', path, blame].join('|')
        if (!data.patches[key]) data.patches[key] = await repo.file({ path, pair, blame })
      }
    }
  }
  const template = readFileSync('scripts/demo-template.html', 'utf8')
  const html = readFileSync('plugins/gittoolbox/panel.html', 'utf8')
  const notices = ['LICENSE', 'THIRD-PARTY-NOTICES.txt']
    .map((file) => readFileSync('plugins/gittoolbox/' + file, 'utf8'))
    .join('\n\n')
  const app = template
    .replace('/*SAMPLE*/', () => JSON.stringify({ html, ...data }).replace(/</g, '\\u003c'))
    .replace('<!--LICENSES-->', () => notices.replaceAll('&', '&amp;').replaceAll('<', '&lt;'))
  mkdirSync('test-results', { recursive: true })
  writeFileSync('test-results/' + demoPage, app)
} finally {
  f.clean()
}

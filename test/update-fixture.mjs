import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { relative, join } from 'node:path'
import { createHash } from 'node:crypto'

// Build a local successor of the plugin without fetching a real release.
export function nextPlugin(root, { checkout, releases }) {
  const pkg = JSON.parse(readFileSync(join(root, 'plugins/gittoolbox/plugin.json'), 'utf8'))
  const next = pkg.version.replace(/\d+$/, (n) => String(Number(n) + 1))
  const destination = checkout ?? join(releases, 'v' + next)
  for (const name of ['.agents/plugins', 'plugins/gittoolbox']) {
    mkdirSync(join(destination, name), { recursive: true })
    for (const entry of readdirSync(join(root, name), { recursive: true, withFileTypes: true })) {
      const source = join(entry.parentPath, entry.name)
      const path = relative(root, source)
      if (entry.isDirectory()) mkdirSync(join(destination, path), { recursive: true })
      else writeFileSync(join(destination, path), readFileSync(source))
    }
  }
  const dir = join(destination, 'plugins', 'gittoolbox')
  const manifest = JSON.parse(readFileSync(join(dir, 'plugin.json')))
  manifest.version = next
  for (const file of ['panel.html', 'server.mjs']) {
    const path = join(dir, file)
    writeFileSync(path, readFileSync(path, 'utf8').replaceAll(pkg.version, next))
  }
  manifest.extensions['org.branchkite.build'].panelSha256 =
    createHash('sha256').update(readFileSync(join(dir, 'panel.html'))).digest('hex')
  writeFileSync(join(dir, 'plugin.json'), JSON.stringify(manifest))
  return { dir, destination, next, tag: 'v' + next }
}

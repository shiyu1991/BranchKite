import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, mkdtempSync, rmSync, realpathSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
const base = resolve(fileURLToPath(new URL('../test-results/', import.meta.url)))
mkdirSync(base,{recursive:true})
export function fixture(large = false) {
  const dir = mkdtempSync(join(base, '验证 仓库-'))
  const remote = join(dir, '测试 remote.git')
  let cwd = join(dir, 'atlas-web')
  mkdirSync(cwd)
  cwd = realpathSync(cwd)
  const cmd = (args, input) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      windowsHide: true,
      input,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, GIT_CONFIG_GLOBAL: 'NUL', GIT_CONFIG_SYSTEM: 'NUL' },
    }).trim()
  const run = (...args) => cmd(args)
  const change = (path, text) => writeFileSync(join(cwd, path), text)
  const commit = (title, txt) => {
    change('界面.ts', txt)
    run('add', '.')
    run('commit', '-m', title)
  }
  run('init', '-b', 'main')
  for (const [key, value] of Object.entries({
    'user.name': '林晓',
    'user.email': 'test@example.invalid',
    'core.autocrlf': 'false',
    'commit.gpgsign': 'false',
    'core.hooksPath': join(dir, 'empty'),
  }))
    run('config', key, value)
  run('init', '--bare', '-b', 'main', remote)
  run('remote', 'add', 'origin', remote)
  commit('初始化项目与本地开发配置', 'export const search = false\n')
  const first = run('rev-parse', 'HEAD')
  run('branch', 'release/1.0')
  run('switch', '-c', 'develop')
  commit('整理筛选逻辑，保留上次搜索条件', 'export const search = true\n')
  run('branch', 'feature/recent')
  run('switch', 'main')
  change('theme.css', 'body { color: #224; }\n')
  run('add', '.')
  run('commit', '-m', '调整侧栏的选中颜色')
  run('merge', '--no-ff', 'develop', '-m', '合并搜索和筛选优化')
  run('branch', 'fix/dialog')
  run('push', '-u', 'origin', 'main', 'develop', 'release/1.0')
  run('push', 'origin', 'HEAD:refs/heads/feature/remote-only', 'HEAD:refs/heads/fix/dialog')
  run('switch', '-c', 'feature/search')
  change('search.ts', 'export const limit = 50\n')
  run('add', '.')
  run('commit', '-m', '搜索框增加键盘导航')
  run('push', '-u', 'origin', 'feature/search')
  commit('为分支列表增加收藏筛选', 'export const search = true\nexport const star = true\n')
  if (large) {
    let batch = ''
    for (let i = 0; i < 121; i++)
      batch += 'create refs/heads/legacy/topic-' + String(i).padStart(3, '0') + ' ' + first + '\n'
    cmd(['update-ref', '--stdin'], batch)
  }
  const clean = () => {
    if (resolve(dir).startsWith(base + sep + '验证 仓库-'))
      rmSync(dir, { recursive: true, force: true, maxRetries: 4 })
  }
  function seedHistory(count) {
    let stream = ''
    for (let i = 0; i < count; i++) {
      const subject = 'virtual-row-' + i
      stream += 'commit refs/heads/long-history\ncommitter Test <history@example.invalid> '+(1700000000+i)+' +0000\ndata '+subject.length+'\n'+subject+'\n\n'
    }
    cmd(['fast-import','--quiet'], stream)
  }
  // Updating the bare repo from its side leaves the client tracking ref untouched,
  // even when Git recognizes a push URL as the configured origin.
  function advanceRemote(branch, revision) {
    const oid = run('rev-parse', '--verify', revision + '^{commit}')
    run('-C', remote, 'fetch', '--no-tags', '--no-write-fetch-head', cwd, oid + ':refs/heads/' + branch)
  }
  return { dir, cwd, change, run, clean, first, seedHistory, advanceRemote }
}

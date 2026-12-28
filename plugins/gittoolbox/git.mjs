import { tr, locale } from './i18n.mjs'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { redact, withWriter } from './safety.mjs'
import { enforce } from './policy.mjs'
import { backup } from './navigator.mjs'
import { historyPlan, queryLog, listAuthors } from './log.mjs'
import { branchPlan, updateBranchPlan } from './operations.mjs'
import { fetchRemote } from './fetch.mjs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, realpathSync } from 'node:fs'
import { isAbsolute, join, basename } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'

const exec = promisify(execFile)
const env = {
  ...process.env,
  GIT_TERMINAL_PROMPT: '0',
  GCM_INTERACTIVE: 'Never',
  LC_ALL: 'C',
  LANG: 'C',
  GIT_PAGER: 'cat',
  GIT_LITERAL_PATHSPECS: '1',
}
for (const key of [
  'GTB_ACCOUNTS',
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_COMMON_DIR',
  'GIT_OBJECT_DIRECTORY',
  'GIT_NAMESPACE',
  'GIT_PREFIX',
])
  delete env[key]
const display = (s) => redact(s).trim().slice(0, 1500)
export async function git(
  cwd,
  args,
  { allow = [], input, index, sequence, write = false, timeout = 25000, limit = 64 * 1024 * 1024 } = {},
) {
  try {
    const operation = exec(
      'git',
      [
        '--no-pager',
        ...(!write ? ['--no-optional-locks'] : []),
        '-c',
        'color.ui=false',
        '-c',
        'core.quotePath=false',
        ...args,
      ],
      {
        cwd,
        env: sequence
          ? {
              ...env,
              GTB_NODE: process.execPath.replaceAll('\\', '/'),
              GTB_HELPER: join(import.meta.dirname, 'sequence.mjs').replaceAll('\\', '/'),
              GTB_SEQUENCE_LOCALE: locale(),
              GTB_SEQUENCE: Buffer.from(JSON.stringify(sequence)).toString('base64'),
              GIT_SEQUENCE_EDITOR: '"$GTB_NODE" "$GTB_HELPER" todo',
              GIT_EDITOR: '"$GTB_NODE" "$GTB_HELPER" message',
            }
          : index
            ? { ...env, GIT_INDEX_FILE: index }
            : env,
        windowsHide: true,
        shell: false,
        maxBuffer: limit,
        timeout,
        encoding: 'utf8',
      },
    )
    if (input !== undefined) {
      operation.child.stdin.on('error', () => {})
      operation.child.stdin.end(input)
    }
    return (await operation).stdout
  } catch (e) {
    if (e.code === 1 && args.includes('--no-index') && e.stdout) return e.stdout
    if (e.code === 1 && args[0] === 'merge-tree' && e.stdout) return e.stdout
    if (allow.includes(e.code)) return ''
    if (e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw Error(tr('结果过大，请缩小范围后重试。'))
    if (e.killed) throw Error(tr('操作超时，请检查网络或仓库状态后刷新。'))
    const error = Error(display(e.stderr || e.message))
    // A rejected ticket or an unrelated external conflict must not trigger AI.
    if (write && e.code === 1 && ['merge', 'rebase'].includes(args[0]) && /CONFLICT\b/.test(e.stdout))
      error.mergeConflict = true
    throw error
  }
}
export async function rootOf(input) {
  if (!input || !isAbsolute(input) || !existsSync(input)) throw Error(tr('请输入本机 Git 项目的完整目录路径。'))
  let result
  try {
    result = (await git(realpathSync(input), ['rev-parse', '--show-toplevel'])).trimEnd()
  } catch {
    throw Error(tr('该目录不是可用的 Git 工作区，请检查路径、权限和 Git 安装。'))
  }
  if (!result) throw Error(tr('需要包含工作区的 Git 仓库。'))
  return realpathSync(result)
}
const lines = (s) => s.split(/\r?\n/).filter(Boolean)
const terms = (s) => s.split('\0').filter(Boolean)
const oidPattern = /^[0-9a-f]{40,64}$/
const stripRef = (s) => s.replace(/^refs\/(heads|remotes)\//, '')
const refFormat = [
  'refname',
  'objectname',
  'symref',
  'upstream',
  'upstream:remotename',
  'upstream:remoteref',
  'upstream:track,nobracket',
  'committerdate:unix',
  'authorname',
  'subject',
  'worktreepath',
]
  .map((x) => '%(' + x + ')')
  .join('%00')
async function listRefs(cwd) {
  const data = await git(cwd, [
    'for-each-ref',
    '--sort=refname',
    '--format=' + refFormat,
    'refs/heads/',
    'refs/remotes/',
  ])
  return lines(data).flatMap((line) => {
    const [ref, oid, sym, up, remoteName, remoteRef, track, at, author, subject, occupied] = line.split('\0')
    if (sym) return []
    return [
      {
        ref,
        oid,
        name: stripRef(ref),
        remote: ref.startsWith('refs/remotes/'),
        up,
        upstream: up && remoteName && remoteName !== '.' && remoteRef?.startsWith('refs/heads/')
          ? { remote: remoteName, branch: remoteRef.slice(11) } : undefined,
        occupied,
        subject,
        author,
        at: Number(at),
        ahead: Number(track.match(/ahead (\d+)/)?.[1] || 0),
        behind: Number(track.match(/behind (\d+)/)?.[1] || 0),
        gone: track === 'gone',
      },
    ]
  })
}
function parseChanges(raw) {
  const parts = terms(raw),
    out = []
  for (let i = 0; i < parts.length; i++) {
    const xy = parts[i].slice(0, 2),
      path = parts[i].slice(3)
    const from = /[RC]/.test(xy) ? parts[++i] : undefined
    out.push({ path, xy, from })
  }
  // A staged deletion followed by recreation appears twice in porcelain v1.
  const untracked = new Set(out.filter((x) => x.xy === '??').map((x) => x.path))
  const rebuilt = new Set(out.filter((x) => x.xy === 'D ' && untracked.has(x.path)).map((x) => x.path))
  if (!rebuilt.size) return out
  return out
    .filter((x) => !rebuilt.has(x.path) || x.xy !== '??')
    .map((x) => (rebuilt.has(x.path) ? { ...x, recreated: true } : x))
}
function recent(raw, current, refs) {
  const known = new Set(refs.filter((r) => !r.remote).map((r) => r.name)),
    seen = new Set()
  for (const line of lines(raw)) {
    const m = /^checkout: moving from (\S+) to (\S+)$/.exec(line)
    if (m) for (const n of [m[2], m[1]]) if (n !== current && known.has(n)) seen.add(n)
  }
  return [...seen].slice(0, 5)
}
const fileList = (raw) =>
  terms(raw).reduce((a, v, i, p) => {
    if (i % 2 === 0) a.push({ xy: v, path: p[i + 1] })
    return a
  }, [])
const diffArgs = ['diff', '--no-ext-diff', '--no-textconv', '--no-renames']
const summaryDiff = ['--name-status', '-z']
const messages = {
  'rebase-merge': '变基',
  'rebase-apply': '变基',
  MERGE_HEAD: '合并',
  CHERRY_PICK_HEAD: '拣选提交',
  REVERT_HEAD: '还原提交',
  sequencer: '连续操作',
  BISECT_LOG: '二分查找',
  'index.lock': '其他 Git 操作',
}
const human = (s) => (s ? stripRef(s) : 'HEAD')
function ensure(ok, msg) {
  if (!ok) throw Error(msg)
}
export class Repository {
  #gitDir
  #patches = new Map()
  #ticket
  #busy = false
  constructor(root) {
    this.root = root
  }
  events = []
  async run(args, opts) {
    const start = Date.now()
    let ok = false
    try {
      const result = await git(this.root, args, opts)
      ok = true
      return result
    } finally {
      const offset = args[0] === '-c' ? 2 : 0
      const cmd = args[offset]
      if (!ok || opts?.write || ['fetch', 'ls-remote', 'merge-tree'].includes(cmd)) {
        const flags = args
          .slice(offset + 1)
          .filter((v) => typeof v === 'string' && /^--[a-z-]+$/.test(v))
          .slice(0, 5)
        this.events.unshift({
          label: 'git ' + cmd + ' ' + flags.join(' '),
          ok,
          ms: Date.now() - start,
          time: new Date(start).toLocaleTimeString(locale()),
        })
        this.events.length = Math.min(80, this.events.length)
      }
    }
  }
  async matchingLog(args, query, skip, take) {
    const child = spawn(
      'git',
      ['--no-pager', '--no-optional-locks', '-c', 'color.ui=false', '-c', 'core.quotePath=false', ...args],
      { cwd: this.root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: 25000 },
    )
    const done = new Promise((resolve) => {
      child.on('error', () => resolve(-1))
      child.on('close', (code) => resolve(code))
    })
    let error = '',
      size = 0
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk) => {
      if (error.length < 1500) error += chunk
    })
    const rows = []
    const input = createInterface({ input: child.stdout, crlfDelay: Infinity })
    try {
      for await (const line of input) {
        if (!line.startsWith(query) && !line.split('\0', 5)[4]?.toLowerCase().includes(query)) continue
        if (skip > 0) {
          skip--
          continue
        }
        size += line.length
        ensure(size < 8000000, tr('日志过大，请缩小范围。'))
        rows.push(line)
        if (rows.length >= take) break
      }
    } finally {
      input.close()
      if (rows.length >= take || size >= 8000000) child.kill()
    }
    const code = await done
    ensure(rows.length >= take || code === 0, display(error) || tr('日志查询中断或超时。'))
    return rows.join('\n')
  }
  async operation(refresh = false) {
    if (refresh || !this.#gitDir)
      this.#gitDir = (await this.run(['rev-parse', '--absolute-git-dir'])).trimEnd()
    return Object.entries(messages).find(([file]) => existsSync(join(this.#gitDir, file)))?.[1]
  }
  async state() {
    const [refs, branch, head, operation, status, log, remotes] = await Promise.all([
      listRefs(this.root),
      this.run(['symbolic-ref', '-q', 'HEAD'], { allow: [1] }),
      this.run(['rev-parse', '-q', '--verify', 'HEAD'], { allow: [1] }),
      this.operation(true),
      this.run(['status', '--porcelain=v1', '-z', '--untracked-files=all']),
      this.run(['reflog', '-n', '125', '--format=%gs', 'HEAD'], { allow: [128] }),
      this.run(['remote']),
    ])
    const current = branch.trim(),
      oid = head.trim(),
      changes = parseChanges(status)
    return {
      root: this.root,
      project: basename(this.root),
      refs,
      current,
      oid,
      label: current ? human(current) : oid.slice(0, 9) || tr('空仓库'),
      changes,
      conflicts: changes.filter((f) => /U|AA|DD/.test(f.xy)).map((f) => f.path),
      remotes: lines(remotes),
      operation,
      recent: recent(log, human(current), refs),
      stamp: createHash('sha256').update([current, oid, status, operation].join('\0')).digest('hex'),
    }
  }
  async fetch(auto = false) {
    return this.exclusive(() => fetchRemote(this, auto))
  }
  async exclusive(fn, writing = true) {
    ensure(!this.#busy, tr('已有 Git 操作正在进行。'))
    this.#busy = true
    try {
      if (!writing) return await fn()
      const dir = (await this.run(['rev-parse', '--path-format=absolute', '--git-common-dir'])).trimEnd()
      return await withWriter(dir, fn)
    } finally {
      this.#busy = false
    }
  }
  async plan(input, state, saved) {
    const { ref, oid, action, stamp } = input
    ensure(state.stamp === stamp, tr('工作区状态已改变，请刷新后重试。'))
    ensure(!state.operation, tr('请先完成正在进行的 Git 操作。'))
    ensure(!state.changes.some((c) => /U|AA|DD/.test(c.xy)), tr('请先处理冲突。'))
    if (['cherryPick', 'revert'].includes(action)) {
      await enforce(this, state.label)
      return historyPlan(this, state, input)
    }
    const src = state.refs.find((r) => r.ref === ref)
    ensure(src && src.oid === oid, tr('目标分支已更新，请刷新后重新选择。'))
    if (action === 'updateBranch') return updateBranchPlan(this, state, src, input.upstream, saved)
    const combined = action === 'switchUpdate' || action === 'switchRebase'
    if (!combined && !['create', 'switch'].includes(action)) return branchPlan(this, state, src, input)
    const local = state.refs.filter((r) => !r.remote)
    const base = ['switch', '--no-overwrite-ignore', '--no-guess']
    let name, args, track, existing, summary, next
    if (combined) {
      ensure(!src.remote, tr('只允许操作本地分支。'))
      ensure(state.current && state.oid && !state.changes.length, tr('请先检出本地分支并清理工作区。'))
      await enforce(this, src.name)
      if (action === 'switchUpdate') {
        const up = src.upstream
        ensure(up && up.remote === input.upstream?.remote && up.branch === input.upstream?.branch,
          tr('上游配置已变化或不可用，请刷新后重试。'))
        next = up
        summary = tr('检出 {0} 后从 {1} 更新。仅允许快进，分叉时打开拉取预览。', src.name, up.remote + '/' + up.branch)
      } else {
        ensure(!['main', 'master'].includes(src.name), tr('不对主分支执行变基。'))
        next = { ref: state.current, oid: state.oid }
        summary = tr('检出 {0} 后预览将它变基到 {1} 的操作。变基需再次确认。', src.name, state.label)
      }
    }
    if (action === 'create') {
      name = String(input.name ?? '').trim()
      ensure(
        name &&
          !name.startsWith('-') &&
          name !== 'HEAD' &&
          !name.startsWith('@{') &&
          !/[\x00-\x20\x7f]/.test(name),
        tr('分支名称不合法。'),
      )
      await this.run(['check-ref-format', 'refs/heads/' + name]).catch(() => {
        throw Error(tr('分支名称不符合 Git 规则。'))
      })
      ensure(!local.some((r) => r.name === name), tr('本地已经有同名分支。'))
      args = [...base, '--no-track', '-c', name, src.oid]
    } else if (src.remote) {
      const remote = state.remotes
        .filter((n) => src.name.startsWith(n + '/'))
        .sort((a, b) => b.length - a.length)[0]
      ensure(remote, tr('未找到远程配置，请刷新。'))
      name = src.name.slice(remote.length + 1)
      ensure(name && !name.startsWith('-') && name !== 'HEAD', tr('请使用“新建分支”指定其他名称。'))
      const tracked = local.filter((r) => r.up === src.ref)
      existing = tracked.find((r) => r.name === name)
      if (!existing && tracked.length === 1) existing = tracked[0]
      if (!existing) {
        ensure(!tracked.length, tr('多个本地分支跟踪此远端，请直接选择本地分支。'))
        ensure(
          !local.some((r) => r.name === name),
          tr('本地同名分支跟踪关系不同，请选择本地分支或新建其他名称。'),
        )
        track = src.ref
        args = [...base, '--track', '-c', name, src.ref]
      }
    } else existing = src
    if (existing) {
      ensure(existing.ref !== state.current, tr('已在该分支上。'))
      ensure(!existing.occupied, tr('此分支已在其他工作树检出。'))
      ensure(!existing.name.startsWith('-'), tr('无法安全检出此名称。'))
      name = existing.name
      args = [...base, name]
    }
    ensure(!existing || !existing.occupied, tr('目标已被其他工作树占用。'))
    return {
      args,
      name,
      root: this.root,
      from: state.label,
      source: src.name,
      targetOid: existing?.oid || src.oid,
      track,
      action,
      summary,
      next,
      existing: !!existing,
      dirty: state.changes.length,
    }
  }
  async prepare(input) {
    const preview = async () => this.plan(input, await this.state())
    const plan = input.action === 'updateBranch' ? await this.exclusive(preview) : await preview()
    if (plan.outcome) {
      this.#ticket = null
      return plan
    }
    const ticket = randomUUID()
    this.#ticket = { ticket, input, plan, until: Date.now() + 90000 }
    const { args, ...summary } = plan
    return { ...summary, ticket }
  }
  async apply(ticket) {
    return this.exclusive(async () => {
      const saved = this.#ticket
      ensure(saved && saved.ticket === ticket && saved.until > Date.now(), tr('确认已失效，请重新选择分支。'))
      this.#ticket = null
      const plan = await this.plan(saved.input, await this.state(), saved.plan)
      ensure(JSON.stringify(plan) === JSON.stringify(saved.plan), tr('目标已变化，请重新确认。'))
      if (['merge', 'rebase', 'cherryPick', 'revert'].includes(saved.input.action)) {
        const now = await this.state()
        ensure(now.stamp === saved.input.stamp, tr('工作区已改变。'))
        await backup(this, now.label, now.oid)
      }
      if (plan.action === 'delete') await backup(this, plan.name, plan.targetOid)
      await this.run(plan.args, { write: true, timeout: 55000 })
      return { name: plan.name }
    })
  }
  async history({ ref, limit = 60, all = false, author, mine, authors }) {
    return queryLog(this, { ref: all ? '' : ref || 'HEAD', limit, author, mine, authors }, true)
  }
  async authors(options) {
    return listAuthors(this, options)
  }
  async resolve(ref) {
    const item = (await listRefs(this.root)).find((r) => r.ref === ref)
    ensure(item, tr('分支不存在，请刷新。'))
    return item
  }
  async working({ ref }) {
    const src = await this.resolve(ref)
    const raw = await this.run([...diffArgs, ...summaryDiff, src.oid, '--'])
    return { files: fileList(raw), working: src.oid }
  }
  async compare({ ref }) {
    const src = await this.resolve(ref)
    const head = (await this.run(['rev-parse', '--verify', 'HEAD'])).trim()
    const pair = [head, src.oid]
    const [raw, count] = await Promise.all([
      this.run([...diffArgs, ...summaryDiff, ...pair, '--']),
      this.run(['rev-list', '--left-right', '--count', pair.join('...'), '--']),
    ])
    const [left, right] = count.trim().split(/\s+/).map(Number)
    return { files: fileList(raw), left, right, pair }
  }
  async files({ oid, parent = 0 }) {
    ensure(oidPattern.test(oid), tr('无效的提交。'))
    const parents = (await this.run(['show', '--no-patch', '--format=%P', oid, '--'])).trim().split(' ')
    ensure(Number.isInteger(parent) && parent >= 0 && parent < parents.length, tr('父提交不存在。'))
    const pair = parents[parent] ? [parents[parent], oid] : [oid]
    const raw = await this.run([...this.diffCommand(pair), ...summaryDiff, '--'])
    return { files: fileList(raw), pair }
  }
  diffCommand(pair) {
    ensure(
      Array.isArray(pair) &&
        [1, 2].includes(pair.length) &&
        pair.every((v) => typeof v === 'string' && oidPattern.test(v)),
      tr('无效的比较范围。'),
    )
    return pair.length === 1
      ? [
          'diff-tree',
          '--root',
          '--no-commit-id',
          '-r',
          '--no-renames',
          '--no-ext-diff',
          '--no-textconv',
          pair[0],
        ]
      : [...diffArgs, ...pair]
  }
  async file({ path, pair, working, blame = false, staged = false, space = '', context = 3 }) {
    ensure(
      typeof path === 'string' &&
        path &&
        !isAbsolute(path) &&
        !path.split(/[\\/]/).includes('..') &&
        !path.includes('\0'),
      tr('路径无效。'),
    )
    if (working) ensure(typeof working === 'string' && oidPattern.test(working), tr('无效提交。'))
    const base = working
      ? [...diffArgs, working]
      : pair
        ? this.diffCommand(pair)
        : [...diffArgs, ...(staged ? ['--cached'] : [])]
    ensure(['', 'eol', 'all'].includes(space) && [0, 3, 10, 100000].includes(context), tr('差异选项无效。'))
    const options = [
      '-U' + context,
      ...(space === 'all' ? ['-w'] : space === 'eol' ? ['--ignore-cr-at-eol'] : []),
    ]
    const args = blame
      ? ['blame', '--date=short', pair?.at(-1) || 'HEAD', '--', path]
      : [...base, '-p', ...options, '--', path]
    const key = pair && !working && !blame ? JSON.stringify(args) : null
    if (key && this.#patches.has(key)) return this.#patches.get(key)
    const raw = await this.run(args, { limit: 6 * 1024 * 1024 })
    const result = { text: raw.slice(0, 220000), shortened: raw.length > 220000 }
    if (key) {
      if (this.#patches.size >= 20) this.#patches.delete(this.#patches.keys().next().value)
      this.#patches.set(key, result)
    }
    return result
  }
}

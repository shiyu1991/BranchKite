import { execFile } from 'node:child_process'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
export const hash = (s) => createHash('sha256').update(s).digest('hex')
export const check = (ok, message) => {
  if (!ok) throw Error(message)
}
export const enc = encodeURIComponent
export function number(n) {
  check(/^[1-9]\d{0,15}$/.test(String(n)) && Number.isSafeInteger(+n), '编号无效。')
  return +n
}
export function parseRemote(raw) {
  const scp = /^(?:[\w.-]+@)?([\w.-]+):([^/].*)$/.exec(raw)
  const url = scp ? 'ssh://' + scp[1] + '/' + scp[2] : raw
  if (!/^(https?|ssh):\/\//i.test(url) || /[?#\\\s]/.test(url)) return null
  try {
    const u = new URL(url),
      host = u.protocol === 'ssh:' ? u.hostname : u.host
    const project = u.pathname.replace(/^\/|\/$/g, '').replace(/\.git$/i, '')
    if (
      !host ||
      !project.includes('/') ||
      project.split('/').some((x) => !/^[-\w.]+$/.test(x) || ['.', '..'].includes(x))
    )
      return null
    const kind = /github/i.test(host) ? 'github' : 'gitlab'
    return { host, project, kind }
  } catch {
    return null
  }
}
export function cleanURL(url) {
  try {
    const u = new URL(url)
    u.username = ''
    u.password = ''
    u.search = ''
    u.hash = ''
    return u.toString()
  } catch {
    return url.replace(/^[^/]*@/, '').split(/[?#]/)[0]
  }
}
export async function remotes(repo) {
  const names = (await repo.run(['remote'])).split(/\r?\n/).filter(Boolean)
  return Promise.all(
    names.map(async (name) => {
      check(!name.startsWith('-'), '请在终端修正远程名称。')
      const raw = (await repo.run(['remote', 'get-url', '--all', name])).trim()
      const push = (await repo.run(['remote', 'get-url', '--push', '--all', name])).trim()
      return {
        name,
        url: cleanURL(raw.split('\n')[0]),
        multi: raw !== push || raw.includes('\n'),
        key: hash(raw + '\0' + push),
        ...parseRemote(raw),
      }
    }),
  )
}
function readAuth(program, args, input = '') {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never', GH_PROMPT_DISABLED: '1' }
  for (const k of [
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'GITLAB_TOKEN',
    'GITLAB_ACCESS_TOKEN',
    'GITLAB_OAUTH_TOKEN',
    'GH_ENTERPRISE_TOKEN',
    'GITHUB_ENTERPRISE_TOKEN',
    'GTB_ACCOUNTS',
  ])
    delete env[k]
  return new Promise((resolve) => {
    const child = execFile(
      program,
      args,
      { cwd: tmpdir(), env, windowsHide: true, timeout: 8000 },
      (err, out) => resolve(err ? '' : out.trim()),
    )
    child.stdin?.on('error', () => {})
    child.stdin?.end(input)
  })
}
export function profiles(host) {
  try {
    const values = JSON.parse(process.env.GTB_ACCOUNTS || '{}')?.[host]
    if (values && typeof values === 'object')
      return Object.keys(values).filter((k) => typeof values[k] === 'string' && k.length <= 80 && k)
  } catch {}
  return []
}
async function credential({ kind, host, project, profile }) {
  check(host && !host.startsWith('-') && !/[\s\/]/.test(host), '无效主机。')
  const gh = kind === 'github'
  let conf
  try {
    conf = JSON.parse(process.env.GTB_ACCOUNTS || '{}')
  } catch {
    throw Error('GTB_ACCOUNTS 应为按主机配置的 JSON。')
  }
  if (profile) {
    check(profiles(host).includes(profile), '该主机没有此账号配置。')
    return conf[host][profile]
  }
  if (conf && Object.hasOwn(conf, host) && typeof conf[host] === 'string') return conf[host]
  const token =
    host === 'github.com'
      ? process.env.GH_TOKEN || process.env.GITHUB_TOKEN
      : host === 'gitlab.com'
        ? process.env.GITLAB_TOKEN
        : ''
  if (token) return token
  const cli = await readAuth(gh ? 'gh' : 'glab', ['auth', 'token', '--hostname', host])
  if (cli) return cli
  const value = await readAuth(
    'git',
    ['credential', 'fill'],
    'protocol=https\nhost=' + host + '\npath=' + project + '.git\n\n',
  )
  return value.match(/^password=([^\r\n]+)/m)?.[1] || ''
}
export function redact(s) {
  return String(s)
    .replace(/\x1b\[[0-9;]*m/g, '')
    .replace(/(https?:\/\/)[^\s/]+@/gi, '$1***@')
    .replace(/(?:gh[pousr]_|github_pat_|glpat-|sk-)[\w-]{8,}/g, '***')
    .replace(/((?:token|secret|password|authorization|api[_-]?key)[\w.-]*\s*[:=]\s*)[^\r\n]+/gi, '$1***')
}
async function read(res, tail) {
  if (!res.body) return ''
  const chunks = []
  let total = 0
  for await (const chunk of res.body) {
    total += chunk.length
    chunks.push(chunk)
    if (!tail) check(total <= 10 * 1024 * 1024, '平台响应超过 10 MB，请缩小范围。')
    else while (chunks.length > 1 && total - chunks[0].length >= 120000) total -= chunks.shift().length
  }
  return Buffer.concat(chunks).toString('utf8')
}
export function transport(target, token, send = fetch) {
  const { kind, host, project } = target,
    gh = kind === 'github'
  check(
    ['github', 'gitlab'].includes(kind) && !host.startsWith('-') && (!gh || project.split('/').length === 2),
    '请检查平台类型、主机和项目路径。',
  )
  check((host !== 'github.com' || gh) && (host !== 'gitlab.com' || !gh), '平台类型与主机不符。')
  const root = gh
    ? host === 'github.com'
      ? 'https://api.github.com'
      : 'https://' + host + '/api/v3'
    : 'https://' + host + '/api/v4'
  const base = gh ? '/repos/' + project : '/projects/' + enc(project)
  const headers = {
    'User-Agent': 'GitToolBox',
    Accept: gh ? 'application/vnd.github+json' : 'application/json',
  }
  if (token) {
    check(!/[\r\n]/.test(token), '凭据格式无效。')
    headers.Authorization = 'Bearer ' + token
  }
  return async (path, method = 'GET', body) => {
    const log = /\/(logs|trace)$/.test(path)
    const options = {
      method,
      headers: { ...headers },
      signal: AbortSignal.timeout(18000),
      redirect: 'manual',
    }
    if (body !== undefined) {
      options.body = JSON.stringify(body)
      options.headers['Content-Type'] = 'application/json'
    }
    try {
      let res = await send(root + (path === '/user' ? path : base + path), options)
      if (log && gh && res.status === 302) {
        const url = new URL(res.headers.get('location'))
        check(url.protocol === 'https:' && !url.username && !url.password, '无效的日志下载链接。')
        res = await send(url.href, { redirect: 'error', signal: options.signal })
      }
      if (!res.ok) {
        const hint = {
          401: '登录无效或已过期',
          403: '权限不足或请求受限',
          404: '资源不存在或当前账号无权访问',
          409: '版本冲突，请刷新',
          422: '参数无效、已有请求或不满足合并条件',
          429: '请求过于频繁，请稍后重试',
        }
        throw Error('HTTP ' + res.status + ' · ' + (hint[res.status] || '平台拒绝操作，请在网页核对'))
      }
      const text = await read(res, log)
      if (log) return redact(token ? text.replaceAll(token, '***') : text).slice(-60000)
      return text ? JSON.parse(text) : {}
    } catch (e) {
      if (/^HTTP \d+ · |^平台响应|^无效的日志/.test(e.message)) throw e
      throw Error('访问 ' + host + ' 失败，请检查网络、证书和平台类型。写操作请先核对结果再重试。')
    }
  }
}
const normalize = (x, gh) =>
  gh
    ? {
        id: x.number,
        title: x.title,
        body: x.body || '',
        author: x.user?.login,
        source: x.head.ref,
        target: x.base.ref,
        sha: x.head.sha,
        base: x.base.sha,
        draft: x.draft,
        state: x.merged || x.merged_at ? 'merged' : x.state,
        merge: x.mergeable_state,
        url: x.html_url,
        reviewers: x.requested_reviewers?.map((v) => v.login) || [],
        fork: x.head.repo?.id !== x.base.repo?.id,
      }
    : {
        id: x.iid,
        title: x.title,
        body: x.description || '',
        author: x.author?.username,
        source: x.source_branch,
        target: x.target_branch,
        sha: x.sha,
        base: x.diff_refs?.start_sha,
        refs: x.diff_refs,
        draft: x.draft,
        state: x.state === 'opened' ? 'open' : x.state,
        merge: x.detailed_merge_status,
        url: x.web_url,
        reviewers: x.reviewers?.map((v) => v.username) || [],
        fork: x.source_project_id !== x.target_project_id,
      }
const ci = (x, gh) => ({
  id: x.id,
  name: x.name || x.ref,
  branch: gh ? x.head_branch : x.ref,
  sha: gh ? x.head_sha : x.sha,
  status: x.conclusion || x.status,
  url: x.html_url || x.web_url,
  at: x.updated_at || x.started_at,
  attempt: x.run_attempt,
})
const files = (a, gh) =>
  a.map((x) => ({
    path: gh ? x.filename : x.new_path,
    old: gh ? x.previous_filename || x.filename : x.old_path,
    patch: gh ? x.patch : x.diff,
  }))
export async function connect(target, send = fetch, secrets = credential) {
  const gh = target.kind === 'github',
    token = await secrets(target)
  const req = transport(target, token, send)
  const [project, user] = await Promise.all([req(''), token ? req('/user') : null])
  const info = {
    ...target,
    account: user?.login || user?.username || '匿名',
    authenticated: !!user,
    defaultBranch: project.default_branch || 'main',
    id: project.id,
  }
  const pulls = gh ? '/pulls' : '/merge_requests',
    runs = gh ? '/actions/runs' : '/pipelines'
  const item = async (id) => normalize(await req(pulls + '/' + number(id)), gh)
  const pipeline = async (id) => ci(await req(runs + '/' + number(id)), gh)
  async function board(state = 'open', page = 1, branch = '') {
    check(['open', 'closed', 'merged', 'all'].includes(state), '筛选条件无效。')
    check(typeof branch === 'string' && branch.length < 1024, '分支参数无效。')
    const suffix = 'per_page=50&page=' + number(page)
    const focus = branch
      ? gh
        ? '&head=' + enc(target.project.split('/')[0] + ':' + branch)
        : '&source_branch=' + enc(branch)
      : ''
    const query = gh ? (state === 'merged' ? 'closed' : state) : state === 'open' ? 'opened' : state
    const [prs, builds] = await Promise.allSettled([
      req(pulls + '?state=' + query + '&' + suffix + focus + (gh ? '' : '&scope=all')),
      req(runs + '?' + suffix + (branch ? (gh ? '&branch=' : '&ref=') + enc(branch) : '')),
    ])
    const raw = prs.value || [],
      jobs = gh ? builds.value?.workflow_runs || [] : builds.value || []
    return {
      prs: raw.map((x) => normalize(x, gh)).filter((x) => state === 'all' || x.state === state),
      runs: jobs.map((x) => ci(x, gh)),
      more: raw.length === 50 || jobs.length === 50,
      warning: [prs.reason?.message, builds.reason?.message].filter(Boolean).join(' · '),
    }
  }
  async function detail(id) {
    const mr = await item(id),
      p = pulls + '/' + number(id)
    const errors = []
    const optional = (path) =>
      req(path).catch((e) => {
        errors.push(e.message)
        return []
      })
    const [diff, commits, comments, inline, reviews] = await Promise.all([
      optional(p + (gh ? '/files' : '/diffs') + '?per_page=100'),
      optional(p + '/commits?per_page=100'),
      optional(gh ? '/issues/' + id + '/comments?per_page=100' : p + '/discussions?per_page=100'),
      gh ? optional(p + '/comments?per_page=100') : [],
      optional(p + (gh ? '/reviews?per_page=100' : '/approvals')),
    ])
    const latest = await item(id)
    check(
      latest.sha === mr.sha && latest.base === mr.base && latest.state === mr.state,
      '加载期间合并请求已变化，请重新打开。',
    )
    const notes = gh
      ? [...comments, ...inline, ...reviews].map((n) => ({
          id: n.id,
          author: n.user?.login,
          body: n.body || n.state,
          path: n.path,
          line: n.line,
          reply: n.path ? n.in_reply_to_id || n.id : null,
        }))
      : comments.flatMap((t) =>
          t.notes
            .filter((n) => !n.system)
            .map((n) => ({
              id: n.id,
              reply: t.id,
              body: n.body,
              author: n.author?.username,
              path: n.position?.new_path,
              line: n.position?.new_line,
            })),
        )
    const approvals = gh
      ? [
          ...new Map(
            reviews
              .filter(
                (x) => x.user?.login && ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(x.state),
              )
              .map((x) => [x.user.login, x.state]),
          ).entries(),
        ]
          .filter(([, state]) => state === 'APPROVED')
          .map(([login]) => login)
      : reviews.approved_by?.map((x) => x.user.username) || []
    return {
      mr,
      files: files(diff, gh),
      commits: commits.map((c) => ({
        oid: c.sha || c.id,
        title: c.title || c.commit?.message?.split('\n')[0],
      })),
      notes,
      approvals,
      warning: errors.join(' · '),
    }
  }
  async function branches(source, target) {
    const path = gh ? '/branches/' : '/repository/branches/'
    const [a, b] = await Promise.all([source, target].map((x) => req(path + enc(x))))
    return { sha: a.commit.sha || a.commit.id, base: b.commit.sha || b.commit.id }
  }
  async function compare({ sha, base }) {
    const data = await req(
      gh ? '/compare/' + base + '...' + sha : '/repository/compare?from=' + base + '&to=' + sha,
    )
    return files(gh ? data.files : data.diffs, gh)
  }
  async function jobs(id) {
    const r = await req(runs + '/' + number(id) + '/jobs?per_page=100')
    return (gh ? r.jobs : r).map((x) => ci(x, gh))
  }
  const trace = (id) => req((gh ? '/actions/jobs/' : '/jobs/') + number(id) + (gh ? '/logs' : '/trace'))
  return { req, info, gh, pulls, runs, item, pipeline, board, detail, branches, compare, jobs, trace }
}

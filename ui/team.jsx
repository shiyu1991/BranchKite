import { tr, locale } from './i18n.js'
import { useConfirmation } from './dialog.js'
import { useState, useEffect, useRef } from 'preact/hooks'
import {
  RefreshCw,
  GitPullRequest,
  CircleDot,
  Tag,
  Cloud,
  ArrowLeft,
  PlayCircle,
  Sparkles,
  X,
  CheckCircle2,
  AlertCircle,
  Clock,
} from 'lucide-preact'
import { Icon, when } from './views.jsx'
import { openForge } from './bridge.js'
const failed = (x) => ['failure', 'failed', 'canceled', 'cancelled', 'timed_out'].includes(x)
const states = {
  success: '通过',
  failure: '失败',
  failed: '失败',
  in_progress: '运行中',
  running: '运行中',
  pending: '等待',
  queued: '排队',
  open: '待合并',
  closed: '已关闭',
  merged: '已合并',
  canceled: '已取消',
  cancelled: '已取消',
}
function Status({ value }) {
  const done = ['success', 'merged'].includes(value),
    IconType = done ? CheckCircle2 : failed(value) ? AlertCircle : Clock
  return (
    <span class={'tStatus ' + (done ? 'good' : failed(value) ? 'minus' : 'muted')}>
      <IconType size={14} />
      {tr(states[value]) || value}
    </span>
  )
}
export function Association({ r, hub, go }) {
  if (!hub?.info) return null
  const { info, board } = hub
  const prefix = info.name + '/'
  const name = r.remote
    ? r.name.startsWith(prefix)
      ? r.name.slice(prefix.length)
      : ''
    : r.up?.startsWith('refs/remotes/' + prefix)
      ? r.up.slice(('refs/remotes/' + prefix).length)
      : r.name
  if (!name) return null
  const mr =
    (hub.focus?.prs || []).find((x) => !x.fork && x.source === name && x.state === 'open') ||
    board?.prs.find((x) => !x.fork && x.source === name && x.state === 'open')
  const run = hub.focus?.runs.find((x) => x.branch === name) || board?.runs.find((x) => x.branch === name)
  function jump(e, data) {
    e.stopPropagation()
    go(data)
  }
  return (
    <span class="assoc" onDblClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {mr && (
        <button title={mr.title} onClick={(e) => jump(e, { mr })}>
          {info.kind === 'github' ? '#' : '!'}
          {mr.id}
        </button>
      )}
      {run && (
        <button title={tr('流水线 #') + run.id + ' · ' + run.sha?.slice(0, 8)} onClick={(e) => jump(e, { run })}>
          <Status value={run.status} />
        </button>
      )}
    </span>
  )
}
const tabs = [
  ['requests', '合并请求', GitPullRequest],
  ['ci', '流水线', PlayCircle],
  ['remote', '远程', Cloud],
  ['tag', '标签', Tag],
  ['issues', '议题', CircleDot],
]
function Board({ info, data, mode, load, open, create, busy, scan }) {
  const [q, search] = useState(''),
    [filter, select] = useState('all')
  const ci = mode === 'ci',
    state = data?.state || 'open',
    page = data?.page || 1
  const [found, report] = useState(null)
  const rows = (ci ? (found || data)?.runs : (found || data)?.prs) || []
  function lookup(page) {
    scan(state, q, page, (r) =>
      report(page === 1 ? r : { ...r, prs: [...found.prs, ...r.prs], runs: [...found.runs, ...r.runs] }),
    )
  }
  const list = rows.filter(
    (x) =>
      [x.name, x.id, x.title, x.author, x.source, x.target, x.branch, x.sha]
        .join(' ')
        .toLowerCase()
        .includes(q.toLowerCase()) &&
      (ci ||
        filter === 'all' ||
        (filter === 'mine' ? x.author === info.account : x.reviewers?.includes(info.account))),
  )
  return (
    <>
      <div class="tbar">
        <input
          placeholder={ci ? tr('搜索分支、任务或哈希') : tr('搜索标题、分支、作者或编号')}
          value={q}
          onInput={(e) => {
            search(e.target.value)
            report(null)
          }}
        />
        {q.trim() && (
          <button class="link" onClick={() => lookup(1)}>
            {tr('跨页搜索')}
          </button>
        )}
        {found && (
          <button class="link" onClick={() => report(null)}>
            {tr('返回当前页')}
          </button>
        )}
        {!ci && (
          <>
            <select
              aria-label={tr("合并状态")}
              value={state}
              onChange={(e) => {
                report(null)
                load(e.target.value, 1)
              }}
            >
              <option value="open">{tr('待合并')}</option>
              <option value="merged">{tr('已合并')}</option>
              <option value="closed">{tr('已关闭')}</option>
              <option value="all">{tr('全部')}</option>
            </select>
            <select aria-label={tr("参与方式")} value={filter} onChange={(e) => select(e.target.value)}>
              <option value="all">{tr('所有人')}</option>
              <option value="mine">{tr('我创建的')}</option>
              <option value="review">{tr('待我审查')}</option>
            </select>
            <button class="link" disabled={busy || !info.authenticated} onClick={create}>
              {tr('＋ 新建')}{info.kind === 'github' ? ' PR' : ' MR'}
            </button>
          </>
        )}
      </div>
      {data?.warning && <p class="warn">{data.warning}</p>}
      {list.map((x) => (
        <button key={x.id} class="teamRow" onClick={() => open(x)}>
          <div class="tGrow">
            <b>
              {ci ? '#' : info.kind === 'github' ? '#' : '!'}
              {x.id} {x.draft ? tr('[草稿] ') : ''}
              {ci ? x.name || x.branch : x.title}
            </b>
            <small>
              {ci
                ? [x.branch, x.sha?.slice(0, 8), x.at && when(Date.parse(x.at) / 1000)]
                    .filter(Boolean)
                    .join(' · ')
                : x.source + ' → ' + x.target + ' · ' + x.author}
            </small>
          </div>
          {!ci && data.runs.find((y) => y.sha === x.sha) && (
            <Status value={data.runs.find((y) => y.sha === x.sha).status} />
          )}
          <Status value={ci ? x.status : x.state} />
        </button>
      ))}
      {!list.length && !busy && <p class="empty">{tr('当前页没有匹配记录')}</p>}
      <div class="tbar muted">
        <span>
          {found ? tr('已查至第 {0} 页', found.next - 1) : tr('第 {0} 页', page)} · {list.length}{tr(' 项')}
        </span>
        <i />
        <button class="link" disabled={busy || page === 1 || !!found} onClick={() => load(state, page - 1)}>
          {tr('上一页')}
        </button>
        <button
          class="link"
          disabled={busy || !(found || data)?.more}
          onClick={() => (found ? lookup(found.next) : load(state, page + 1))}
        >
          {tr('下一页')}
        </button>
      </div>
    </>
  )
}
function NewRequest({ repo, info, initial, prepare, back }) {
  const prefix = info.name + '/'
  const active = repo.refs.find((x) => x.ref === repo.current)?.up
  const [source, src] = useState(
      initial?.source ||
        (active?.startsWith('refs/remotes/' + prefix)
          ? active.slice(('refs/remotes/' + prefix).length)
          : repo.label),
    ),
    [target, dst] = useState(info.defaultBranch),
    [draft, flag] = useState(false)
  const [form, set] = useState({ title: '', body: '' })
  const input = { source, target, expected: form.expected }
  return (
    <>
      <div class="tbar">
        <Icon title={tr("返回列表")} icon={ArrowLeft} onClick={back} />
        <b>{tr('创建')}{info.kind === 'github' ? ' PR' : ' MR'}</b>
        <i />
        <label>
          <input type="checkbox" checked={draft} onChange={() => flag(!draft)} />{tr(' 草稿')}
        </label>
      </div>
      <div class="tPair">
        <label>
          {tr('来源分支')}
          <input
            list="teamRefs"
            value={source}
            onInput={(e) => {
              src(e.target.value)
              set({ ...form, expected: null })
            }}
          />
        </label>
        <label>
          {tr('目标分支')}
          <input
            list="teamRefs"
            value={target}
            onInput={(e) => {
              dst(e.target.value)
              set({ ...form, expected: null })
            }}
          />
        </label>
      </div>
      <datalist id="teamRefs">
        {repo.refs
          .filter((r) => r.remote && r.name.startsWith(prefix))
          .map((r) => (
            <option value={r.name.slice(prefix.length)} />
          ))}
      </datalist>
      <p class="muted">{tr('仅使用已推送的远程分支。请核对方向与目标项目。')}</p>
      <div class="tbar">
        <strong>{tr('标题与描述')}</strong>
        <i />
        <button class="link" disabled={source === target} onClick={() => prepare('draft', input, set)}>
          <Sparkles size={14} />{tr(' AI 生成')}
        </button>
      </div>
      <input
        placeholder={tr("合并请求标题")}
        maxLength={240}
        value={form.title}
        onInput={(e) => set({ ...form, title: e.target.value })}
      />
      <textarea
        class="tLong"
        placeholder={tr("说明改动、风险和验证情况")}
        maxLength={24000}
        value={form.body}
        onInput={(e) => set({ ...form, body: e.target.value })}
      />
      <div class="buttons right">
        <button
          class="primary"
          disabled={!form.title.trim() || source === target}
          onClick={() => prepare('create', { ...input, ...form, draft })}
        >
          {tr('预览创建')}
        </button>
      </div>
    </>
  )
}
function FileRows({ file, comment }) {
  let line = 0
  return (
    <div class="tPatch">
      {(file.patch || tr('平台未提供文本差异')).split('\n').map((row) => {
        const h = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(row)
        if (h) line = +h[1]
        const n = !h && /^[+ ]/.test(row) ? line++ : null
        return (
          <div class={h ? 'hunk' : row.startsWith('+') ? 'add' : row.startsWith('-') ? 'del' : ''}>
            {n && row.startsWith('+') ? (
              <button
                aria-label={tr('评论第 {0} 行', n)}
                title={tr('评论第 {0} 行', n)}
                onClick={() => comment({ path: file.path, line: n })}
              >
                ＋{n}
              </button>
            ) : (
              <small>{n || ''}</small>
            )}
            <span>{row || ' '}</span>
          </div>
        )
      })}
    </div>
  )
}
function Detail({ data, info, prepare, back, visit }) {
  const { mr, files, notes, commits, approvals, warning } = data
  const [tab, show] = useState('概览'),
    [context, choose] = useState({}),
    [body, write] = useState(''),
    [squash, toggle] = useState(false),
    [report, results] = useState(null)
  const ref = useRef(null)
  const [editing, edit] = useState(null)
  const editable = mr.state === 'open',
    gh = info.kind === 'github'
  function act(action, extra = {}, cb) {
    prepare(action, { id: mr.id, sha: mr.sha, base: mr.base, ...extra }, cb)
  }
  function comment(value, content = '') {
    choose(value)
    write(content)
    setTimeout(() => {
      ref.current?.focus()
      ref.current?.scrollIntoView({ block: 'center' })
    }, 0)
  }
  return (
    <>
      <div class="tbar">
        <Icon title={tr("返回列表")} icon={ArrowLeft} onClick={back} />
        <strong class="tGrow">
          {gh ? '#' : '!'}
          {mr.id} {mr.title}
        </strong>
        <Status value={mr.state} />
        <button class="link" onClick={() => visit(mr.url)}>
          {tr('网页')}
        </button>
      </div>
      <p class="muted">
        {mr.source} → {mr.target} · {mr.author} · {mr.sha?.slice(0, 9)} · {mr.merge}
      </p>
      {warning && <p class="warn">{tr('部分内容不可用 · ')}{warning}</p>}
      <div class="tbar tsub">
        {['概览', '文件', '提交', '讨论'].map((name, i) => (
          <button class={tab === name ? 'tActive' : ''} onClick={() => show(name)}>
            {tr(name)} {i ? [files, commits, notes][i - 1].length : ''}
          </button>
        ))}
      </div>
      {tab === '概览' && (
        <>
          {editing ? (
            <>
              <input
                value={editing.title}
                aria-label={tr("修改标题")}
                onInput={(e) => edit({ ...editing, title: e.target.value })}
              />
              <textarea
                class="tLong"
                value={editing.body}
                aria-label={tr("修改描述")}
                onInput={(e) => edit({ ...editing, body: e.target.value })}
              />
              <div class="buttons right">
                <button onClick={() => edit(null)}>{tr('取消编辑')}</button>
                <button
                  onClick={() => act('edit', { ...editing, previous: data.previous }, () => edit(null))}
                >
                  {tr('预览修改')}
                </button>
              </div>
            </>
          ) : (
            <p class="tText">{mr.body || tr('暂无描述')}</p>
          )}
          {mr.state === 'closed' && (
            <button class="link" onClick={() => act('reopen')}>
              {tr('重新打开请求')}
            </button>
          )}
          <div class="muted">
            {tr('审查人 · ')}{mr.reviewers.join(tr('、')) || tr('未指定')}{tr('　批准记录 · ')}{approvals.join(tr('、')) || tr('无')}
          </div>
          {editable && (
            <div class="buttons tbar">
              {!editing && <button onClick={() => edit({ title: mr.title, body: mr.body })}>{tr('编辑')}</button>}
              <button onClick={() => act('approve')}>{tr('批准')}</button>
              <button onClick={() => act('close')}>{tr('关闭请求')}</button>
              <i />
              <label>
                <input type="checkbox" checked={squash} onChange={() => toggle(!squash)} /> Squash
              </label>
              <button class="primary" disabled={mr.draft} onClick={() => act('merge', { squash })}>
                {tr('合并…')}
              </button>
            </div>
          )}
        </>
      )}
      {tab === '文件' &&
        files.map((file, i) => (
          <details key={file.path} open={i === 0}>
            <summary>{file.path}</summary>
            <FileRows file={file} comment={comment} />
          </details>
        ))}
      {tab === '提交' &&
        commits.map((c) => (
          <p>
            <code>{c.oid.slice(0, 9)}</code>　{c.title}
          </p>
        ))}
      {tab === '讨论' &&
        notes.map((n) => (
          <div class="tnote">
            <b>{n.author}</b>{' '}
            <small>
              {n.path} {n.line}
            </small>
            <div class="tText">{n.body}</div>
            {editable && (
              <button
                class="link"
                onClick={() =>
                  comment(
                    n.reply ? { reply: n.reply, author: n.author } : {},
                    n.reply ? '' : '@' + n.author + ' ',
                  )
                }
              >
                {tr('回复')}
              </button>
            )}
          </div>
        ))}
      {tab !== '概览' && (
        <small class="muted">{tr('展示平台返回的首批记录，每类最多 100 条。完整信息见网页。')}</small>
      )}
      {editable && (
        <>
          <div class="tbar">
            <strong>
              {context.path
                ? context.path + ' · L' + context.line
                : context.reply
                  ? tr('回复 ') + context.author
                  : tr('发表评论')}
            </strong>
            {(context.path || context.reply) && (
              <Icon title={tr("取消回复")} icon={X} onClick={() => comment({})} />
            )}
            <i />
            <button class="link" onClick={() => act('review', {}, (r) => results(r.rows))}>
              <Sparkles size={14} />{tr(' AI 审查')}
            </button>
          </div>
          {report && (
            <div>
              {!report.length && <p>{tr('模型未报告问题，仍需人工核查。')}</p>}
              {report.map((x) => (
                <div class="tnote">
                  <b>
                    {tr(x.severity)} · {x.path} L{x.line}
                  </b>
                  <p>{x.issue}</p>
                  <p>{x.fix}</p>
                  <button
                    class="link"
                    onClick={() => comment({ path: x.path, line: x.line }, x.issue + '\n' + x.fix)}
                  >
                    {tr('填入行评')}
                  </button>{' '}
                  <button
                    class="link"
                    onClick={() => comment({}, x.path + ':' + x.line + ' ' + x.issue + '\n' + x.fix)}
                  >
                    {tr('填入普通评论')}
                  </button>
                </div>
              ))}
            </div>
          )}
          <textarea ref={ref} placeholder={tr("审查意见")} value={body} onInput={(e) => write(e.target.value)} />
          <div class="buttons right">
            {!context.path && !context.reply && (
              <button disabled={!body.trim()} onClick={() => act('changes', { body })}>
                {gh ? tr('请求修改') : tr('发送修改建议')}
              </button>
            )}
            <button
              disabled={!body.trim()}
              class="primary"
              onClick={() =>
                act(context.path ? 'inline' : context.reply ? 'reply' : 'comment', { body, ...context })
              }
            >
              {tr('预览评论')}
            </button>
          </div>
        </>
      )}
    </>
  )
}
function Pipeline({ run, jobs, back, perform, api, prepare, visit }) {
  const [trace, set] = useState(''),
    [job, pick] = useState(null),
    [analysis, explain] = useState('')
  return (
    <>
      <div class="tbar">
        <Icon icon={ArrowLeft} title={tr("返回列表")} onClick={back} />
        <strong>
          #{run.id} {run.branch}
        </strong>
        <Status value={run.status} />
        <i />
        <button class="link" onClick={() => visit(run.url)}>
          {tr('网页')}
        </button>
      </div>
      <div class="tbar">
        <code>{run.sha?.slice(0, 10)}</code>
        <i />
        {failed(run.status) && (
          <button class="link" onClick={() => prepare('retry', { id: run.id, sha: run.sha })}>
            {tr('重试失败任务…')}
          </button>
        )}
      </div>
      {jobs.map((x) => (
        <button
          class="teamRow"
          onClick={() =>
            perform(async () => {
              const r = await api('trace', { id: run.id, job: x.id })
              pick(x)
              set(r.trace)
              explain('')
            })
          }
        >
          <b class="tGrow">{x.name}</b>
          <Status value={x.status} />
          <span class="link">{tr('日志')}</span>
        </button>
      ))}
      {!jobs.length && <p class="empty">{tr('暂无任务')}</p>}
      {job && (
        <>
          <div class="tbar">
            <strong>{job.name}{tr(' · 日志末尾')}</strong>
            <i />
            <button
              class="link"
              onClick={() =>
                prepare('analyze', { id: run.id, job: job.id, sha: run.sha }, (r) => explain(r.analysis))
              }
            >
              {tr('AI 分析')}
            </button>
          </div>
          {analysis && <p class="tText">{analysis}</p>}
          <pre class="tTrace">{trace || tr('暂无日志')}</pre>
        </>
      )}
    </>
  )
}
function Manage({ tags, remote, mode, prepare, repo, launch }) {
  const [name, rename] = useState(''),
    [url, address] = useState(''),
    [editing, edit] = useState(false),
    [tag, write] = useState(''),
    [message, note] = useState(''),
    [q, filter] = useState('')
  if (mode === 'remote')
    return (
      <>
        <div class="tPair">
          <input
            disabled={editing}
            placeholder={tr("远程名称")}
            value={name}
            onInput={(e) => rename(e.target.value)}
          />
          <input placeholder={tr("HTTPS 或 SSH 地址")} value={url} onInput={(e) => address(e.target.value)} />
        </div>
        <div class="buttons right tbar">
          {editing && (
            <button
              onClick={() => {
                edit(false)
                rename('')
                address('')
              }}
            >
              {tr('取消编辑')}
            </button>
          )}
          <button
            disabled={!name || !url}
            class="primary"
            onClick={() =>
              prepare(editing ? 'remoteEdit' : 'remoteAdd', { remote: name, url }, () => {
                rename('')
                address('')
                edit(false)
              })
            }
          >
            {editing ? tr('修改地址') : tr('添加远程')}
          </button>
        </div>
        {tags.remotes.map((x) => (
          <div class="tnote">
            <b>{x.name}</b>
            <p>{x.url}</p>
            <div class="buttons">
              <button
                disabled={x.multi}
                onClick={() => {
                  rename(x.name)
                  address(x.url)
                  edit(true)
                }}
              >
                {tr('编辑')}
              </button>
              <button onClick={() => prepare('remotePrune', { remote: x.name })}>{tr('清理失效引用')}</button>
              <button onClick={() => prepare('remoteRemove', { remote: x.name })}>{tr('移除远程')}</button>
            </div>
          </div>
        ))}
      </>
    )
  return (
    <>
      <div class="tPair">
        <input placeholder={tr("标签名，如 v1.0.0")} value={tag} onInput={(e) => write(e.target.value)} />
        <input placeholder={tr("附注（可选）")} value={message} onInput={(e) => note(e.target.value)} />
      </div>
      <div class="buttons right tbar">
        <button
          class="primary"
          disabled={!tag || !repo.oid}
          onClick={() =>
            prepare('tagCreate', { tag, message, oid: repo.oid }, () => {
              write('')
              note('')
            })
          }
        >
          {tr('从 HEAD 创建')}
        </button>
      </div>
      <input placeholder={tr("搜索本地标签")} value={q} onInput={(e) => filter(e.target.value)} />
      {tags.tags
        .filter((x) => x.name.toLowerCase().includes(q.toLowerCase()))
        .map((x) => {
          const args = { tag: x.name, oid: x.oid, remote }
          return (
            <div class="tnote">
              <b>{x.name}</b> · <code>{x.oid.slice(0, 9)}</code>
              <p>{x.subject}</p>
              <div class="buttons">
                <button onClick={() => launch({ type: 'compare', from: 'refs/tags/' + x.name, to: 'HEAD' })}>
                  {tr('比较')}
                </button>
                <button onClick={() => prepare('tagCheckout', args)}>{tr('检出')}</button>
                <button disabled={!remote} onClick={() => prepare('tagPush', args)}>
                  {tr('推送')}
                </button>
                <button onClick={() => prepare('tagDelete', args)}>{tr('删本地')}</button>
                <button disabled={!remote} onClick={() => prepare('tagRemove', args)}>
                  {tr('删远程')}
                </button>
              </div>
            </div>
          )
        })}
      {!tags.tags.length && <p class="empty">{tr('暂无本地标签')}</p>}
    </>
  )
}

function Issues({ api, perform, issueTask, visit }) {
  const [result, set] = useState({ items: [] }),
    [page, select] = useState(1)
  useEffect(() => {
    perform(async () => set(await api('issues', { page })))
  }, [page])
  return (
    <>
      <div class="tbar">
        {tr('待处理 Issue · 第 {0} 页', page)}<i />
        <button class="link" disabled={page === 1} onClick={() => select(page - 1)}>
          {tr('上一页')}
        </button>
        <button class="link" disabled={!result.more} onClick={() => select(page + 1)}>
          {tr('下一页')}
        </button>
      </div>
      {result.items.map((x) => (
        <div class="taskRow">
          <b>
            #{x.id} {x.title}
          </b>
          <div class="tbar">
            {x.author}
            <i />
            <button class="link" onClick={() => visit(x.url)}>
              {tr('网页')}
            </button>
            <button class="link" onClick={() => issueTask(x)}>
              {tr('创建任务…')}
            </button>
          </div>
        </div>
      ))}
      {!result.items.length && <p class="empty">{tr('本页暂无议题')}</p>}
    </>
  )
}
export function Team({ watch, issueTask, repo, call, reload, hub, store, initial, launch }) {
  const [profile, accountChoice] = useState(hub?.info?.profile || '')
  const [tags, inventory] = useState({ remotes: [], tags: [] }),
    [remote, pick] = useState(initial?.remote || hub?.info?.name || ''),
    [kind, platform] = useState(hub?.info?.kind || 'gitlab')
  const [mode, select] = useState(initial?.run ? 'ci' : 'requests'),
    [view, show] = useState(null),
    [plan, preview] = useState(null),
    [busy, lock] = useState(false),
    [error, fail] = useState(''),
    [notice, tell] = useState('')
  const guard = useRef(false),
    after = useRef(null),
    active = useRef(true)
  const server = tags.remotes.find((x) => x.name === remote)
  const info = hub?.info?.name === remote && hub?.info?.key === server?.key ? hub.info : null
  const confirmDialog = useConfirmation(plan, preview)
  const api = (op, d = {}, key = info?.key) => call('team.' + op, { ...d, key, root: repo.root })
  async function perform(fn) {
    if (guard.current) return
    guard.current = true
    lock(true)
    fail('')
    tell('')
    try {
      await fn()
    } catch (e) {
      fail(e.message)
    } finally {
      lock(false)
      guard.current = false
    }
  }
  async function load(state = 'open', page = 1, identity = info) {
    const board = await api('board', { state, page }, identity.key)
    if (active.current) store({ info: identity, board: { ...board, state, page, at: Date.now() } })
  }
  function selectRemote(x) {
    accountChoice('')
    pick(x?.name || '')
    platform(x?.kind || 'gitlab')
    show(null)
  }
  async function refresh(first = false) {
    const data = await api('info')
    inventory(data)
    const x = data.remotes.find((x) => x.name === remote) || data.remotes[0]
    if (!x || x.name !== hub?.info?.name || x.key !== hub?.info?.key) {
      selectRemote(x)
      if (!x && first) select('remote')
    } else {
      pick(x.name)
      if (first && initial?.mr) show(await api('detail', { id: initial.mr.id }, x.key))
      else if (first && initial?.run)
        show({ run: initial.run, ...(await api('jobs', { id: initial.run.id }, x.key)) })
      else if (first && initial?.create) show({ create: true })
      else if (!first || (watch && Date.now() - hub.board.at > 60000))
        await load(hub.board.state, hub.board.page, hub.info)
    }
  }
  useEffect(() => {
    perform(() => refresh(true))
    return () => {
      active.current = false
    }
  }, [])
  useEffect(() => {
    if (
      !watch ||
      !view?.run ||
      !info ||
      !['running', 'in_progress', 'queued', 'pending', 'waiting'].includes(view.run.status)
    )
      return
    let closed = false,
      requesting = false
    const timer = setInterval(async () => {
      if (!closed && !requesting && !guard.current && !document.hidden && !plan) {
        requesting = true
        try {
          const result = await api('pipeline', { id: view.run.id })
          if (!closed && !guard.current) show(result)
        } catch (e) {
          if (!closed) fail(e.message)
        } finally {
          requesting = false
        }
      }
    }, 20000)
    return () => {
      closed = true
      clearInterval(timer)
    }
  }, [view, info, plan, busy, watch])
  function link() {
    perform(async () => {
      store(null)
      const account = await api('connect', { remote, kind, profile }, server.key)
      if (!active.current) return
      await load('open', 1, account)
      if (initial?.create && initial.remote === remote) show({ create: true })
    })
  }
  function prepare(action, data = {}, cb) {
    perform(async () => {
      const p = await api('preview', { ...data, action, stamp: repo.stamp })
      after.current = cb
      preview(p)
    })
  }
  function execute() {
    const p = plan
    perform(async () => {
      preview(null)
      const result = await api('execute', { ticket: p.ticket })
      if (!active.current) return
      after.current?.(result)
      if (p.text) return
      show(null)
      tell(tr('操作已提交') + (result.id ? ' · #' + result.id : ''))
      if (/^(tag|remote)/.test(p.action)) {
        if (p.action.startsWith('remote')) store(null)
        await reload()
        const fresh = await api('info')
        inventory(fresh)
        if (p.action.startsWith('remote'))
          selectRemote(fresh.remotes.find((x) => x.name === remote) || fresh.remotes[0])
      } else {
        await load(hub.board.state, hub.board.page)
        if (
          view?.mr &&
          ['comment', 'changes', 'reply', 'inline', 'approve', 'edit', 'reopen'].includes(p.action)
        )
          show(await api('detail', { id: view.mr.id }))
      }
    })
  }
  function visit(url) {
    perform(() => openForge(url, info.host))
  }
  const back = () => {
    show(null)
    fail('')
  }
  const online = mode === 'ci' || mode === 'requests' || mode === 'issues'
  return (
    <section class="team flexcol">
      <div class="tbar teamHead">
        {tabs.map(([key, label, Glyph]) => (
          <button
            class={mode === key ? 'tActive' : ''}
            onClick={() => {
              select(key)
              back()
              tell('')
            }}
            disabled={busy}
          >
            <Glyph size={14} />
            {tr(label)}
          </button>
        ))}
        <i />
        <Icon
          icon={RefreshCw}
          title={tr("刷新协作数据")}
          disabled={busy}
          onClick={() =>
            perform(async () => {
              show(null)
              await refresh()
            })
          }
        />
      </div>
      <div class="scroll tBody" key={mode}>
        <div class="tContent">
          <div class="tbar">
            <select
              aria-label={tr("协作远程")}
              disabled={busy || !!view}
              value={remote}
              onChange={(e) => {
                selectRemote(tags.remotes.find((x) => x.name === e.target.value))
                fail('')
              }}
            >
              {tags.remotes.map((r) => (
                <option value={r.name}>{r.name}</option>
              ))}
            </select>
            {online && info ? (
              <>
                <span class="muted tGrow">
                  {info.kind === 'github' ? 'GitHub' : 'GitLab'} · {info.account} · {info.project}
                </span>
                <button
                  class="link"
                  disabled={busy}
                  onClick={() =>
                    perform(async () => {
                      await api('disconnect')
                      store(null)
                      show(null)
                    })
                  }
                >
                  {tr('断开')}
                </button>
              </>
            ) : online ? (
              <>
                <select
                  aria-label={tr("托管平台")}
                  value={kind}
                  disabled={busy}
                  onChange={(e) => platform(e.target.value)}
                >
                  <option value="github">GitHub</option>
                  <option value="gitlab">GitLab</option>
                </select>
                {!!server?.profiles?.length && (
                  <select
                    aria-label={tr("平台账号")}
                    value={profile}
                    onChange={(e) => accountChoice(e.target.value)}
                  >
                    <option value="">{tr('系统默认账号')}</option>
                    {server.profiles.map((x) => (
                      <option value={x}>{x}</option>
                    ))}
                  </select>
                )}
                <button class="link" disabled={!server?.host || busy} onClick={link}>
                  {tr('连接项目')}
                </button>
              </>
            ) : (
              <span class="muted">{mode === 'tag' ? tr('标签推送及远程删除使用此目标') : tr('配置及跟踪记录')}</span>
            )}
          </div>
          {info && online && (
            <div class="muted">
              {tr('最近刷新 ')}{new Date(hub.board.at).toLocaleTimeString(locale())} {hub.warning}
            </div>
          )}
          {busy && (
            <div class="tBanner" role="status">
              {tr('正在处理…')}
            </div>
          )}
          {error && <div class="failure tBanner">{error}</div>}
          {notice && <div class="good">{notice}</div>}
          <fieldset disabled={busy} inert={busy ? true : undefined}>
            {online && info && !info.authenticated && (
              <p class="warn">{tr('匿名只读。请配置平台凭据后重新连接。')}</p>
            )}
            {online && !info ? (
              <div class="tIntro">
                <GitPullRequest size={28} />
                <h3>{server?.host ? server.host + '/' + server.project : tr('请选择 HTTPS 或 SSH 远程')}</h3>
                <p>
                  {tr('核对主机与项目后再连接。自动尝试按主机配置的访问令牌、gh / glab 或 Git 凭据助手。私有 GitLab 使用服务器根地址的 HTTPS API。')}
                </p>
                <p>{tr('连接后自动检查远程状态。可选择系统默认凭据或为此主机配置的账号。')}</p>
                <button class="link" onClick={() => select('remote')}>
                  {tr('管理远程仓库')}
                </button>
              </div>
            ) : !online ? (
              <Manage {...{ tags, remote, mode, prepare, repo, launch }} />
            ) : mode === 'issues' ? (
              <Issues {...{ api, perform, issueTask, visit }} />
            ) : view?.create ? (
              <NewRequest {...{ repo, info, initial, prepare, back }} />
            ) : view?.mr ? (
              <Detail key={view.mr.id} {...{ info, prepare, back, visit }} data={view} />
            ) : view?.run ? (
              <Pipeline {...{ ...view, perform, api, prepare, back, visit }} />
            ) : (
              <Board
                key={mode}
                {...{ info, mode, busy }}
                scan={(state, query, page, cb) =>
                  perform(async () => cb(await api('search', { state, query, page })))
                }
                data={hub.board}
                load={(s, p) => perform(() => load(s, p))}
                open={(x) =>
                  perform(async () =>
                    show(
                      mode === 'ci'
                        ? { run: x, ...(await api('jobs', { id: x.id })) }
                        : await api('detail', { id: x.id }),
                    ),
                  )
                }
                create={() => show({ create: true })}
              />
            )}
          </fieldset>
        </div>
      </div>
      {plan && (
        <div class="mask">
          <section
            class="flowWindow"
            role="dialog"
            ref={confirmDialog}
            aria-modal="true"
            aria-label={tr("确认协作操作")}
          >
            <div class="flowline top">
              <b>{plan.text ? tr('确认发送给模型') : tr('核对操作')}</b>
              <i />
              <Icon title={tr("关闭")} icon={X} onClick={() => preview(null)} />
            </div>
            <div class="studioBody scroll">
              <small class="muted">
                {plan.host ? plan.account + ' · ' + plan.host + '/' + plan.project : plan.root}
              </small>
              {plan.remote?.url && (
                <p>
                  {plan.remote.name} · {plan.remote.url}
                </p>
              )}
              <p class="tText">{plan.summary}</p>
              {plan.text && (
                <>
                  <p>
                    {tr('确认后将以下内容发送给 Codex 模型，消耗账号额度。请检查敏感信息，平台可能省略部分内容。')}
                  </p>
                  <pre class="reviewText">{plan.text}</pre>
                </>
              )}
              <div class="buttons right">
                <button onClick={() => preview(null)}>{tr('取消')}</button>
                <button class="primary" onClick={execute}>
                  {plan.text ? tr('确认发送') : tr('确认执行')}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </section>
  )
}

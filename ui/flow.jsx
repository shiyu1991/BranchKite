import { activityLabel, tr, locale } from './i18n.js'
import { Divider } from './columns.jsx'
import { BranchBrowser, Recovery, Stats } from './navigation.jsx'
import { useState, useEffect, useRef } from 'preact/hooks'
import { X, RefreshCw, Sparkles } from 'lucide-preact'
import { Icon, when } from './views.jsx'
import { askConflict } from './bridge.js'
import { conflictBlocks, hasMarkers } from '../plugins/gittoolbox/merge-text.mjs'

export function MergeOption({ checked, change }) {
  return (
    <div class="mergeOption">
      <label>
        <input type="checkbox" checked={checked} onChange={e => change(e.currentTarget.checked)} />
        {tr('优先使用 Codex 智能合并')}
      </label>
      <small class="muted">{tr('仅在冲突时向 Codex 发送文件相对路径、冲突块和附近代码，可能消耗额度。不可用时手动合并。')}</small>
    </div>
  )
}

export function useLocalRefresh({ repo, call, live, gate, fetching, update, notify }) {
  const previous = useRef({})
  useEffect(() => {
    if (!repo) return
    let closed = false,
      running = false,
      lastKey = previous.current.root === repo.root ? previous.current.key : '',
      failed = false
    const blocked = () =>
      closed ||
      document.hidden ||
      gate.current ||
      fetching.current ||
      live.current.quick ||
      live.current.menu ||
      live.current.dialog ||
      document.querySelector('[role=dialog]') ||
      document.activeElement?.matches('input,textarea,select')
    async function tick() {
      if (running || blocked()) return
      running = true
      try {
        const result = await call('flow.poll', { key: lastKey })
        if (blocked()) return
        failed = false
        if (
          result.state &&
          live.current.repo === repo &&
          (lastKey || JSON.stringify(result.state) !== JSON.stringify(repo))
        ) {
          update(result.state)
        }
        previous.current = { root: repo.root, key: result.key }
        lastKey = result.key
      } catch {
        if (!failed && !closed) {
          notify(tr('自动刷新失败，可手动刷新'))
          failed = true
        }
      } finally {
        running = false
      }
    }
    const timer = setInterval(tick, 5000)
    const init = setTimeout(tick, 400)
    window.addEventListener('focus', tick)
    document.addEventListener('visibilitychange', tick)
    return () => {
      closed = true
      clearTimeout(init)
      clearInterval(timer)
      window.removeEventListener('focus', tick)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [repo])
}
function useData(load, deps) {
  const [data, set] = useState()
  useEffect(() => {
    let ignore = false
    set(undefined)
    load().then(
      (v) => {
        if (!ignore) set(v)
      },
      (e) => {
        if (!ignore) set({ error: e.message })
      },
    )
    return () => {
      ignore = true
    }
  }, deps)
  return data
}
const labels = {
  discover: '全部分支',
  recovery: '撤销与恢复',
  stats: '行数统计',
  undo: '撤销提交',
  recover: '恢复分支',
  download: '抓取',
  downloadSwitch: '抓取并检出',
  pull: '拉取',
  push: '推送',
  stash: '储藏',
  conflict: '解决冲突',
  activity: '操作记录',
  apply: '恢复并保留',
  pop: '恢复并移除',
  branch: '从储藏创建分支',
  drop: '删除储藏',
  continue: '继续',
  abort: '中止操作',
  ours: '采用阶段 2',
  theirs: '采用阶段 3',
  resolve: '保存并暂存',
  mark: '标记已解决',
}
function SyncForm({ repo, mode, prepare, busy, quickPull, diverged }) {
  const head = repo.refs.find((r) => r.ref === repo.current)
  const up = head?.up?.replace(/^refs\/remotes\//, '') || ''
  const first = head?.upstream?.remote || repo.remotes.filter((x) => up.startsWith(x + '/')).sort((a, b) => b.length - a.length)[0]
  const [remote, select] = useState(first || repo.remotes[0] || ''),
    [branch, write] = useState(head?.upstream?.branch || (first ? up.slice(first.length + 1) : repo.label))
  const [method, strategy] = useState('ff'),
    [track, setTrack] = useState(!first)
  const push = mode === 'push'
  const upstream = !push && head?.upstream?.remote === remote && head.upstream.branch === branch
  const why = repo.operation
    ? tr('请先结束当前 Git 操作。')
    : !head
      ? tr('需要有提交的本地分支。')
      : !remote
        ? tr('请先配置远程仓库。')
        : !push && repo.changes.length
          ? tr('请先提交或储藏本地改动。')
          : ''
  return (
    <form
      class="syncForm"
      onSubmit={(e) => {
        e.preventDefault()
        prepare(mode, { remote, branch, mode: method, track })
      }}
    >
      <div class="flowdir">
        <b>{push ? repo.label : remote + '/' + branch}</b> →{' '}
        <b>{push ? remote + '/' + branch : repo.label}</b>
      </div>
      {upstream && diverged && (
        <p class="warn" role="status">{tr('分支已分叉，工作区未改动。请选择合并或变基后预览。')}</p>
      )}
      {!push && head && !head.upstream && !why && (
        <p class="muted">{tr('当前分支未设置远程上游，请先核对拉取来源。')}</p>
      )}
      <label>
        {tr('远程仓库')}
        <select value={remote} onChange={(e) => select(e.target.value)}>
          {repo.remotes.map((x) => (
            <option>{x}</option>
          ))}
        </select>
      </label>
      <label>
        {tr('远程分支名')}
        <input
          required
          list="remoteList"
          placeholder={tr("输入分支名称")}
          value={branch}
          onInput={(e) => write(e.target.value)}
        />
      </label>
      <datalist id="remoteList">
        {repo.refs
          .filter((x) => x.remote && x.name.startsWith(remote + '/'))
          .map((x) => (
            <option value={x.name.slice(remote.length + 1)} />
          ))}
      </datalist>
      {push ? (
        <label class="choice">
          <input type="checkbox" checked={track} onChange={() => setTrack(!track)} />
          {tr('设置为当前分支的上游')}
        </label>
      ) : (
        <label>
          {tr('整合方式')}
          <select value={method} onChange={(e) => strategy(e.target.value)}>
            <option value="ff">{tr('仅快进 · 分叉时停止')}</option>
            <option value="merge">{tr('合并 · Merge')}</option>
            <option value="rebase">{tr('变基 · Rebase')}</option>
          </select>
        </label>
      )}
      <p class={why ? 'warn' : 'muted'}>
        {why || (push
          ? tr('预览将查询远程并抓取目标提交，确认后才会推送。')
          : tr('预览将查询远程并抓取目标提交，确认后才会整合到工作区。'))}
      </p>
      <div class="buttons right">
        <button class={upstream && method === 'ff' && !diverged ? '' : 'primary'}
          disabled={!!why || busy || !branch.trim() || (upstream && diverged && method === 'ff')}>
          {tr('预览{0}', tr(labels[mode]))}
        </button>
        {upstream && method === 'ff' && !diverged && (
          <button class="primary" type="button" disabled={!!why || busy} onClick={quickPull}>
            {tr('直接拉取')}
          </button>
        )}
      </div>
    </form>
  )
}
function StashPane({ repo, call, prepare, busy }) {
  const data = useData(() => call('flow.stashes'), [repo])
  const [id, select] = useState(''),
    [name, branch] = useState(''),
    [q, search] = useState('')
  const rows =
    data?.list?.filter((x) => (x.ref + ' ' + x.title).toLowerCase().includes(q.toLowerCase())) || []
  const item = rows.find((x) => x.oid === id) || rows[0]
  const files = useData(
    async () => (item ? call('flow.stashDiff', { ref: item.ref, oid: item.oid }) : null),
    [item?.oid, item?.ref],
  )
  const off = busy || repo.changes.length > 0 || !!repo.operation
  if (!data || data.error) return <div class="empty">{data?.error || tr('读取储藏…')}</div>
  return (
    <div class="stashBody">
      <section class="flexcol">
        <div class="pads">
          <input placeholder={tr("筛选储藏")} value={q} onInput={(e) => search(e.target.value)} />
        </div>
        <div class="scroll">
          {rows.map((x) => (
            <button key={x.oid} class={'stashRow ' + (x === item ? 'on' : '')} onClick={() => select(x.oid)}>
              <small>
                {x.ref} · {when(x.at)}
              </small>
              <b class="clip">{x.title}</b>
            </button>
          ))}
          {!rows.length && (
            <div class="empty">{q ? tr('无匹配项') : tr('在「提交」页勾选文件，点击储藏图标保存。')}</div>
          )}
        </div>
      </section>
      {item && <Divider name="stashLeft" label={tr("储藏列表")} />}
      {item && (
        <section class="flexcol stashContent">
          <div class="buttons">
            <button disabled={off} onClick={() => prepare('apply', item)}>
              {tr('恢复 · Apply')}
            </button>
            <button disabled={off} onClick={() => prepare('pop', item)}>
              {tr('弹出 · Pop')}
            </button>
            <button class="minus" disabled={busy} onClick={() => prepare('drop', item)}>
              {tr('删除')}
            </button>
          </div>
          <form
            class="line pads"
            onSubmit={(e) => {
              e.preventDefault()
              prepare('branch', { ...item, name })
            }}
          >
            <input placeholder={tr("新分支名称")} value={name} onInput={(e) => branch(e.target.value)} />
            <button class="link" disabled={off || !name.trim()}>
              {tr('创建分支')}
            </button>
          </form>
          {off && <small class="warn pads">{tr('恢复前需要干净的工作区。')}</small>}
          <div class="scroll patch">
            {files?.text ? (
              files.text
                .split('\n')
                .map((line) => (
                  <div
                    class={
                      line.startsWith('+')
                        ? 'add'
                        : line.startsWith('-')
                          ? 'del'
                          : line.startsWith('@@')
                            ? 'hunk'
                            : ''
                    }
                  >
                    {line || ' '}
                  </div>
                ))
            ) : (
              <p>{files?.error || tr('读取差异…')}</p>
            )}
            {files?.shortened && <p>{tr('差异已截断')}</p>}
          </div>
        </section>
      )}
    </div>
  )
}
function Resolver({ file, path, repo, call, busy, prepare, drafts, auto }) {
  const cacheKey = path + '|' + file.version
  const [text, change] = useState(drafts.current.get(cacheKey) ?? file.text ?? '')
  const [cursor, move] = useState(0)
  const [undo, remember] = useState(null)
  const [status, report] = useState('')
  const [focused, focusBlock] = useState(true)
  const editor = useRef()
  const request = useRef(0)
  const blocks = conflictBlocks(text)
  const current = Math.min(cursor, Math.max(0, blocks.length - 1))
  const block = blocks[current]
  const rebase = repo.operation === '变基'
  const sides = [
    ['ours', rebase ? tr('变基目标 / 已重放内容') : tr('当前版本')],
    ['theirs', rebase ? tr('正在重放的提交') : tr('引入版本')],
  ]
  const data = { path, version: file.version }
  const editable = file.text !== null && !file.ours?.binary && !file.theirs?.binary
  const canSuggest = editable && !!file.ours && !!file.theirs && !!block && text === file.text
  const running = status === 'running'
  const unresolved = hasMarkers(text)
  function edit(next, saveUndo = false) {
    request.current++
    remember(saveUndo ? { text, current } : null)
    report('')
    change(next)
    drafts.current.set(cacheKey, next)
  }
  function manual() {
    request.current++
    auto.current.enabled = false
    report('manual')
  }
  async function suggest() {
    if (!canSuggest || busy || running) return
    const id = ++request.current
    auto.current.attempted.add(path)
    report('running')
    try {
      const proposal = await call('flow.suggestMerge', { ...data, confirmed: true })
      if (request.current !== id) return
      if (proposal.version !== file.version || typeof proposal.text !== 'string' || hasMarkers(proposal.text))
        return manual()
      edit(proposal.text, true)
      report('suggested')
    } catch {
      if (request.current === id) manual()
    }
  }
  useEffect(() => {
    if (auto.current.enabled && !auto.current.attempted.has(path) && !drafts.current.has(cacheKey))
      suggest()
    return () => { request.current++ }
  }, [])
  useEffect(() => {
    if (!block || !editor.current) return
    const box = editor.current
    const line = text.slice(0, block.start).split('\n').length
    box.scrollTop = Math.max(0, (line - 3) * parseFloat(getComputedStyle(box).lineHeight))
  }, [current, blocks.length])
  function take(value) {
    edit(text.slice(0, block.start) + value + text.slice(block.end), true)
    move(Math.min(current, Math.max(0, blocks.length - 2)))
  }
  function side([key, title], index) {
    const part = file[key]
    const snippet = focused && block && editable && part
    const content = snippet ? (index === 0 ? block.left : block.right) : part?.text
    return (
      <section class="sideview">
        <div class="flowline">
          <strong>{title}</strong>
          <i />
          <button class="link" disabled={busy} onClick={() => prepare(key, data)}>
            {part ? tr('采用整份') : tr('按此侧删除')}
          </button>
        </div>
        <pre key={snippet ? block.start : -1} class={snippet ? (index ? 'incomingBlock' : 'localBlock') : ''}>
          {!part ? tr('此侧文件已删除') : part.binary ? tr('二进制或超大文件') : content || tr('（空）')}
        </pre>
      </section>
    )
  }
  return (
    <>
      <div class="flowline mergeAssist">
        {running ? (
          <>
            <RefreshCw class="spin" size={14} />
            <span role="status">{tr('Codex 正在合并…')}</span>
            <button class="link" onClick={manual}>{tr('改用手动合并')}</button>
          </>
        ) : (
          <>
            {canSuggest && <button class="link" disabled={busy} onClick={suggest}>
              <Sparkles size={14} />{tr('智能合并')}
            </button>}
            <span role="status" class={status === 'suggested' ? 'good' : 'muted'}>
              {status === 'manual' ? tr('已切换到手动合并，原内容已保留。')
                : status === 'suggested' ? tr('已生成合并草稿，请核对后保存。')
                  : canSuggest ? tr('发送相对路径、冲突块和附近代码，可能消耗额度。')
                    : editable && !unresolved ? tr('冲突标记已清除，请核对结果。') : ''}
            </span>
          </>
        )}
        <i />
        {undo && <button class="link" disabled={busy} onClick={() => {
          move(undo.current)
          edit(undo.text)
        }}>{tr('撤销选择')}</button>}
      </div>
      {block && editable && (
        <div class="flowline blocknav">
          <button aria-label={tr('上一个冲突')} disabled={!current} onClick={() => move(current - 1)}>‹</button>
          <span class="muted">{tr('冲突 ')}{current + 1}/{blocks.length}</span>
          <button aria-label={tr('下一个冲突')} disabled={current + 1 === blocks.length} onClick={() => move(current + 1)}>›</button>
          <button class="link" disabled={busy} onClick={() => take(block.left)}>{tr('采用左侧')}</button>
          <button class="link" disabled={busy} onClick={() => take(block.right)}>{tr('采用右侧')}</button>
          <button class="link" disabled={busy} onClick={() => take(block.left + block.right)}>{tr('两者保留')}</button>
          <i />
          <button class="link" onClick={() => focusBlock(!focused)}>
            {focused ? tr('查看整份文件') : tr('仅看当前冲突块')}
          </button>
        </div>
      )}
      <div class="merger">
        {side(sides[0], 0)}
        <Divider name="mergeLeft" label={tr("左侧版本")} />
        <section class="mergeEditor">
          <div class="flowline">
            <strong>{tr('合并结果')}</strong>
            <i />
            <button class="link" title={tr("将文件路径发给当前会话，请 Codex 只读分析，不改文件")}
              disabled={busy || running} onClick={() => prepare('ai', { path })}>
              {tr('AI 分析')}
            </button>
          </div>
          {editable ? (
            <textarea ref={editor} wrap="off" aria-label={tr("合并结果")} spellcheck={false}
              value={text} readOnly={busy} onInput={(e) => {
                const next = e.currentTarget.value
                edit(file.text.includes('\r\n') && !/(^|[^\r])\n/.test(file.text)
                  ? next.replaceAll('\n', '\r\n') : next)
              }} />
          ) : <p>{tr('请采用完整版本或在外部编辑器处理。')}</p>}
        </section>
        <Divider name="mergeRight" label={tr("右侧版本")} right />
        {side(sides[1], 1)}
      </div>
      {file.base?.text !== undefined && <details class="mergeBase">
        <summary>{tr('共同祖先')}</summary>
        <pre>{file.base.text}</pre>
      </details>}
      <div class="buttons right pads mergeSave">
        <button disabled={busy || running || unresolved || text !== file.text || !editable}
          title={tr("将磁盘上的当前内容标记为已解决")} onClick={() => prepare('mark', data)}>
          {tr('标记已解决')}
        </button>
        <button class="primary" disabled={!editable || unresolved || busy || running}
          onClick={() => prepare('resolve', { ...data, text })}>
          {tr('保存并暂存')}
        </button>
      </div>
    </>
  )
}
function ConflictPane(props) {
  const { repo, call, busy, prepare } = props
  const drafts = useRef(new Map())
  const auto = useRef({ enabled: props.autoResolve, attempted: new Set() })
  const [id, select] = useState(''),
    [rev, refresh] = useState(0)
  const paths = repo.conflicts || [],
    path = paths.includes(id) ? id : paths[0]
  const file = useData(async () => (path ? call('flow.conflict', { path }) : null), [path, repo, rev])
  const resumable = ['合并', '拣选提交', '还原提交', '变基'].includes(repo.operation)
  return (
    <div class="conflictBody">
      <div class="flowline">
        <b>
          {tr(repo.operation) || tr('文件冲突')} · {paths.length}{tr(' 待解决')}
        </b>
        <i />
        {resumable && (
          <>
            <button class="link" disabled={busy} onClick={() => prepare('abort')}>
              {tr('中止')}
            </button>
            <button class="link" disabled={busy || !!paths.length} onClick={() => prepare('continue')}>
              {tr('继续')}
            </button>
          </>
        )}
      </div>
      {path ? (
        <>
          <div class="flowline">
            <select aria-label={tr("冲突文件")} value={path} onChange={(e) => select(e.target.value)}>
              {paths.map((p) => (
                <option>{p}</option>
              ))}
            </select>
            <Icon title={tr("重新加载磁盘版本")} icon={RefreshCw} onClick={() => refresh(rev + 1)} />
          </div>
          {file && !file.error ? (
            <Resolver key={path + file.version + rev} {...props} file={file} path={path} drafts={drafts} auto={auto} />
          ) : (
            <p class="pads">{file?.error || tr('读取版本…')}</p>
          )}
        </>
      ) : (
        <div class="empty">{resumable ? tr('冲突均已解决，核对暂存内容后可继续。') : tr('当前没有冲突')}</div>
      )}
    </div>
  )
}
export function Flow({
  collaborate,
  quickPull,
  diverged,
  preferSmart,
  autoResolve,
  openConflict,
  launch,
  act,
  mode,
  setMode,
  repo,
  call,
  task,
  reload,
  notify,
  busy,
  events,
}) {
  const [plan, preview] = useState(null),
    [smart, setSmart] = useState(preferSmart),
    [error, fail] = useState(''),
    [confirm, ack] = useState(false)
  const close = () => {
    if (!busy) {
      if (plan) preview(null)
      else setMode('')
    }
  }
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    document.addEventListener('keydown', key, true)
    return () => document.removeEventListener('keydown', key, true)
  }, [plan, busy])
  function prepare(action, data = {}) {
    fail('')
    ack(false)
    if (action === 'ai')
      return preview({
        action,
        summary: tr('将文件路径发送到当前 Codex 会话，分析磁盘上的冲突并给出建议。不会自动改写文件。'),
        path: data.path,
      })
    task(
      ['预览 · ', labels[action]],
      async () => preview(await call('flow.prepare', { ...data, stamp: repo.stamp, action })),
      fail,
    )
  }
  function execute(create = false) {
    const p = plan
    task(
      labels[p.action] || '请求 Codex 分析',
      async () => {
        if (p.action === 'ai') {
          await askConflict(repo.root, p.path)
          preview(null)
          notify(tr('已请求 Codex 分析'))
          return
        }
        let error
        try {
          await call('flow.execute', { ticket: p.ticket })
        } catch (e) {
          error = e
        }
        preview(null)
        const state = await reload(p.action === 'downloadSwitch')
        if (p.action === 'pull' && error?.mergeConflict && state?.conflicts?.length)
          return openConflict(smart && p.ahead > 0)
        if (error) throw error
        notify(tr('{0}已完成', tr(labels[p.action])))
        if (create === true && p.action === 'push')
          collaborate({ create: true, remote: p.remote, source: p.branch })
        if (!['conflict', 'stash'].includes(mode) || ['continue', 'abort', 'branch'].includes(p.action))
          setMode('')
      },
      (msg) => {
        preview(null)
        fail(msg)
      },
    )
  }
  const commands = useData(
    () => (mode === 'activity' ? call('console') : Promise.resolve({ events: [] })),
    [mode],
  )
  const risk = ['abort', 'drop'].includes(plan?.action) || plan?.remove === true
  const conflict = repo.conflicts?.length > 0
  return (
    <div class="mask">
      <section class={'flowWindow flow-' + mode} role="dialog" aria-modal="true" aria-label={tr(labels[mode])}>
        <div class="flowline top">
          <strong>{tr(labels[mode])}</strong>
          <span class="muted clip" title={repo.root}>
            {repo.label}
          </span>
          <i />
          <Icon icon={X} disabled={busy} title={tr("关闭")} onClick={close} />
        </div>
        {!!error && (
          <div class="failure">
            {error}
            {conflict && mode !== 'conflict' && (
              <button
                class="link"
                onClick={() => {
                  openConflict()
                  fail('')
                }}
              >
                {tr('处理冲突')}
              </button>
            )}
          </div>
        )}
        {plan && (
          <div class="flowPreview scroll">
            <strong>{plan.summary}</strong>
            <p class="path">{repo.root}</p>
            {plan.path && <p class="path">{plan.path}</p>}
            {plan.action === 'pull' && plan.ahead > 0 && <MergeOption checked={smart} change={setSmart} />}
            {plan.commits && (
              <>
                <b>{tr('提交范围 · 最多列出 100 条')}</b>
                <pre>{plan.commits}</pre>
              </>
            )}
            {plan.action === 'push' && plan.remoteOid && plan.ahead > 0 && (
              <button
                class="link"
                onClick={() => {
                  setMode('')
                  launch({ type: 'review', from: plan.remoteOid, to: plan.oid })
                }}
              >
                {tr('AI 审查待推送差异')}
              </button>
            )}
            {plan.stat && <pre>{plan.stat}</pre>}
            {plan.patch && (
              <details>
                <summary>{tr('查看文件差异')}</summary>
                <pre>{plan.patch}</pre>
              </details>
            )}
            {risk && (
              <label>
                <input type="checkbox" checked={confirm} onChange={() => ack(!confirm)} />
                {tr('确认放弃上述内容')}
              </label>
            )}
            <div class="buttons right">
              <button disabled={busy} onClick={() => preview(null)}>
                {tr('返回')}
              </button>
              {plan.action === 'push' && (
                <button disabled={busy} onClick={() => execute(true)}>
                  {tr('推送后新建 PR / MR')}
                </button>
              )}
              <button
                disabled={busy || (risk && !confirm)}
                class={risk ? 'primary destructive' : 'primary'}
                onClick={execute}
              >
                {tr('确认{0}', tr(labels[plan.action]) || tr('发送'))}
              </button>
            </div>
          </div>
        )}
        <div class="flowMain" hidden={!!plan}>
          {['pull', 'push'].includes(mode) && <SyncForm {...{ repo, mode, prepare, busy, quickPull, diverged }} />}
          {mode === 'discover' && <BranchBrowser {...{ repo, call, busy, prepare, act }} />}
          {mode === 'recovery' && <Recovery {...{ repo, call, busy, prepare }} />}
          {mode === 'stats' && <Stats {...{ repo, call }} />}
          {mode === 'stash' && <StashPane {...{ repo, call, prepare, busy }} />}
          {mode === 'conflict' && <ConflictPane {...{ repo, call, prepare, busy, autoResolve }} />}
          {mode === 'activity' && (
            <div class="pads">
              {!!commands?.events?.length && (
                <details>
                  <summary>{tr('Git 命令 · 已省略参数值')}</summary>
                  {commands.events.map((x) => (
                    <div class="flowline">
                      <small>{x.time}</small>
                      <code class="clip" title={x.label}>
                        {x.label}
                      </code>
                      <i />
                      <small class={x.ok ? 'good' : 'minus'}>
                        {x.ok ? tr('成功') : tr('失败')} · {x.ms} ms
                      </small>
                    </div>
                  ))}
                </details>
              )}
              {events.length ? (
                events.map((e) => (
                  <div class="flowline">
                    <small>{new Date(e.time).toLocaleTimeString(locale())}</small>
                    <span class="clip">{activityLabel(e.label)}</span>
                    <i />
                    <span class={e.ok ? 'good' : 'minus'}>{e.ok ? tr('成功') : tr('失败')}</span>
                    <small>{e.ms} ms</small>
                  </div>
                ))
              ) : (
                <div class="empty">{tr('本次面板会话暂无操作')}</div>
              )}
            </div>
          )}
        </div>
        {busy && <small class="pads muted">{tr('正在处理…')}</small>}
      </section>
    </div>
  )
}

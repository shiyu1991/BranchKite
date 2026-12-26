import { activityLabel, tr, locale } from './i18n.js'
import { Divider } from './columns.jsx'
import { BranchBrowser, Recovery, Stats } from './navigation.jsx'
import { useState, useEffect, useRef } from 'preact/hooks'
import { X, RefreshCw, Sparkles } from 'lucide-preact'
import { Icon, when } from './views.jsx'
import { askConflict } from './bridge.js'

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
function SyncForm({ repo, mode, prepare, busy }) {
  const head = repo.refs.find((r) => r.ref === repo.current)
  const up = head?.up?.replace(/^refs\/remotes\//, '') || ''
  const first = repo.remotes.filter((x) => up.startsWith(x + '/')).sort((a, b) => b.length - a.length)[0]
  const [remote, select] = useState(first || repo.remotes[0] || ''),
    [branch, write] = useState(first ? up.slice(first.length + 1) : repo.label)
  const [method, strategy] = useState('ff'),
    [track, setTrack] = useState(!first)
  const push = mode === 'push'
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
        <button class="primary" disabled={!!why || busy || !branch.trim()}>
          {tr('预览{0}', tr(labels[mode]))}
        </button>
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
const findBlockPattern = /^(<{7,})[^\n]*\n([\s\S]*?)^={7,}[ \t]*\r?\n([\s\S]*?)^>{7,}[^\n]*(?:\n|$)/m.source
function Resolver({ file, path, repo, busy, prepare, drafts }) {
  const cacheKey = path + '|' + file.version
  const [text, change] = useState(drafts.current.get(cacheKey) ?? file.text ?? '')
  function edit(v) {
    change(v)
    drafts.current.set(cacheKey, v)
  }
  const [cursor, move] = useState(0),
    editor = useRef()
  const blocks = [...text.matchAll(new RegExp(findBlockPattern, 'gm'))],
    current = Math.min(cursor, Math.max(0, blocks.length - 1))
  const block = blocks[current],
    rebase = repo.operation === '变基'
  const sides = [
    ['ours', rebase ? tr('变基目标 / 已重放内容') : tr('当前版本')],
    ['theirs', rebase ? tr('正在重放的提交') : tr('引入版本')],
  ]
  const data = { path, version: file.version }
  const editable = file.text !== null && !file.ours?.binary && !file.theirs?.binary
  useEffect(() => {
    if (!block || !editor.current) return
    const box = editor.current
    const line = text.slice(0, block.index).split('\n').length
    box.scrollTop = Math.max(0, (line - 3) * 19)
  }, [current, block?.index, blocks.length])
  function take(i) {
    const ours = block[2].split(/^\|{7,}[^\n]*\n/m)[0]
    const replacement = [ours, block[3], ours + block[3]][i]
    edit(text.slice(0, block.index) + replacement + text.slice(block.index + block[0].length))
  }
  function side([key, title], index) {
    return (
      <section class="sideview">
        <div class="flowline">
          <strong>
            {index + 2} · {title}
          </strong>
          <i />
          <button class="link" disabled={busy} onClick={() => prepare(key, data)}>
            {file[key] ? tr('采用整份') : tr('按此侧删除')}
          </button>
        </div>
        <pre>{file[key] ? (file[key].binary ? tr('二进制或超大文件') : file[key].text) : tr('此侧文件已删除')}</pre>
      </section>
    )
  }
  return (
    <>
      <div class="merger">
        {side(sides[0], 0)}
        <Divider name="mergeLeft" label={tr("左侧版本")} />
        <section class="mergeEditor">
          <div class="flowline">
            <strong>{tr('合并结果')}</strong>
            <i />
            <button
              class="link"
              title={tr("将文件路径发给当前会话，请 Codex 只读分析，不改文件")}
              onClick={() => prepare('ai', { path })}
            >
              <Sparkles size={13} />
              {tr('AI 分析')}
            </button>
          </div>
          {editable ? (
            <textarea
              ref={editor}
              wrap="off"
              aria-label={tr("合并结果")}
              spellcheck={false}
              value={text}
              onInput={(e) => edit(e.target.value)}
            />
          ) : (
            <p>{tr('请采用完整版本或在外部编辑器处理。')}</p>
          )}
        </section>
        <Divider name="mergeRight" label={tr("右侧版本")} right />
        {side(sides[1], 1)}
      </div>
      {block && (
        <div class="flowline blocknav">
          <button disabled={!current} onClick={() => move(current - 1)}>
            ‹
          </button>
          <span class="muted">
            {tr('冲突 ')}{current + 1}/{blocks.length}
          </span>
          <button disabled={current + 1 === blocks.length} onClick={() => move(current + 1)}>
            ›
          </button>
          {[tr('采用 2'), tr('采用 3'), tr('两者保留')].map((s, i) => (
            <button class="link" onClick={() => take(i)}>
              {s}
            </button>
          ))}
        </div>
      )}
      <div class="buttons right pads">
        <button
          disabled={busy || text !== file.text || !editable}
          title={tr("将磁盘上的当前内容标记为已解决")}
          onClick={() => prepare('mark', data)}
        >
          {tr('标记已解决')}
        </button>
        <button
          class="primary"
          disabled={!editable || !!block || busy}
          onClick={() => prepare('resolve', { ...data, text })}
        >
          {tr('保存并暂存')}
        </button>
      </div>
    </>
  )
}
function ConflictPane(props) {
  const { repo, call, busy, prepare } = props
  const drafts = useRef(new Map())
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
            <Resolver key={path + file.version + rev} {...props} file={file} path={path} drafts={drafts} />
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
        let success = false
        try {
          await call('flow.execute', { ticket: p.ticket })
          success = true
        } finally {
          preview(null)
          await reload(p.action === 'downloadSwitch')
        }
        if (success) {
          notify(tr('{0}已完成', tr(labels[p.action])))
          if (create === true && p.action === 'push')
            collaborate({ create: true, remote: p.remote, source: p.branch })
          if (!['conflict', 'stash'].includes(mode) || ['continue', 'abort', 'branch'].includes(p.action))
            setMode('')
        }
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
                  setMode('conflict')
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
          {['pull', 'push'].includes(mode) && <SyncForm {...{ repo, mode, prepare, busy }} />}
          {mode === 'discover' && <BranchBrowser {...{ repo, call, busy, prepare, act }} />}
          {mode === 'recovery' && <Recovery {...{ repo, call, busy, prepare }} />}
          {mode === 'stats' && <Stats {...{ repo, call }} />}
          {mode === 'stash' && <StashPane {...{ repo, call, prepare, busy }} />}
          {mode === 'conflict' && <ConflictPane {...{ repo, call, prepare, busy, task, notify }} />}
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

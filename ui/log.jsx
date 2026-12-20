import { ArrowLeftRight, ListOrdered, Sparkles } from 'lucide-preact'
import { useLayoutEffect, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  ChevronDown,
  Search,
  GitBranch,
  ArrowLeft,
  Copy,
  PanelLeft,
  PanelRight,
  History,
  GitFork,
  FileText,
  Filter,
  X,
  GitCommitHorizontal,
  RotateCcw,
  ArrowDown,
  ArrowUp,
  FolderClock,
} from 'lucide-preact'
import { BranchTree, Icon, layout, Graph, Patch, when } from './views.jsx'
const browsing = new Map()
const empty = { author: '', path: '', from: '', to: '', follow: false, query: '' }
const short = (s) => s.replace(/^refs\/(heads|remotes)\//, '')
const date = (ts) => new Date(ts * 1000).toLocaleString('zh-CN', { hour12: false })
function useLoad(fn, deps, delay = 0) {
  const [value, set] = useState(null)
  useEffect(() => {
    let active = true
    set(null)
    const id = setTimeout(
      () =>
        fn()
          .then((v) => {
            if (active) set(v)
          })
          .catch((e) => {
            if (active) set({ error: e.message })
          }),
      delay,
    )
    return () => {
      active = false
      clearTimeout(id)
    }
  }, deps)
  return value
}
function Separator({ resize, side }) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      tabIndex="0"
      class="divider"
      onKeyDown={(e) => {
        if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
          e.preventDefault()
          resize((x) => Math.max(200, Math.min(420, x + side * (e.key === 'ArrowLeft' ? -15 : 15))))
        }
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          resize((x) => Math.max(200, Math.min(420, x + side * e.movementX)))
      }}
    />
  )
}
function FileDiff({ call, file, info, close }) {
  const [blame, toggle] = useState(false)
  const result = useLoad(
    () => call('file', { pair: info.pair, path: file.path, blame }),
    [blame, file.path, info.oid],
  )
  return (
    <div class="logpatch flexcol" role="dialog" aria-label="文件差异">
      {result && !result.error ? (
        <Patch
          call={call}
          model={{ ...result, pair: info.pair, path: file.path, canBlame: !file.xy.includes('D'), blame }}
          back={close}
          blame={() => toggle(!blame)}
        />
      ) : (
        <div class="subhead">
          <Icon icon={ArrowLeft} title="返回" onClick={close} />
          {result?.error || '读取中…'}
        </div>
      )}
    </div>
  )
}
function Inspect({ call, row, back, filter, command, copy, openDiff, repo }) {
  const [parent, choose] = useState(0)
  const info = useLoad(() => call('details', { oid: row.oid, parent }), [row.oid, parent])
  const merge = row.parents.length > 1
  const disabled = !!(repo.operation || !repo.current || repo.changes.length || merge)
  return (
    <>
      <div class="logbar">
        <Icon icon={ArrowLeft} title="返回列表" onClick={back} />
        <b>提交详情</b>
        <i />
        <button class="sha" title={row.oid} onClick={() => copy(row.oid)}>
          {row.oid.slice(0, 8)} <Copy size={13} />
        </button>
      </div>
      {!info || info.error ? (
        <p class="empty">{info?.error || '加载更改…'}</p>
      ) : (
        <>
          <div class="flist scroll">
            {merge && (
              <label class="parentselect">
                比较父提交
                <select value={parent} onChange={(e) => choose(+e.target.value)}>
                  {row.parents.map((p, i) => (
                    <option value={i}>
                      {i + 1} · {p.slice(0, 8)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div class="filescount">
              更改的文件 <span class="count">{info.files.length}</span>
            </div>
            {info.files.map((f) => (
              <div class="lfile" key={f.path}>
                <button title={f.path} onClick={() => openDiff({ file: f, info })}>
                  <span class={'filetype ' + f.xy}>{f.xy}</span>
                  <span class="clip">{f.path.split('/').pop()}</span>
                  <small class="clip muted">{f.path.split('/').slice(0, -1).join('/')}</small>
                </button>
                <Icon icon={History} title={'查看文件历史 ' + f.path} onClick={() => filter(f.path)} />
              </div>
            ))}
            {!info.files.length && <div class="empty">此提交没有文件差异</div>}
          </div>
          <div class="logmeta scroll">
            <div
              class="fullsha mono"
              title="双击选择完整提交编号"
              onDblClick={(e) => window.getSelection()?.selectAllChildren(e.currentTarget)}
            >
              {row.oid}
            </div>
            <strong>{row.subject}</strong>
            {info.message?.includes('\n') && <p>{info.message.slice(info.message.indexOf('\n')).trim()}</p>}
            <div class="line">
              <button
                title={'筛选作者 ' + row.author}
                class="link clip"
                onClick={() => filter('', row.author)}
              >
                {row.author}
              </button>
              <span class="muted clip">{info.email}</span>
            </div>
            <div class="muted">{date(info.authored || row.at)}</div>
            {info.committer && info.committer !== row.author && (
              <div class="muted">提交者 {info.committer}</div>
            )}
            <div class="refs">
              {row.labels
                ?.split(', ')
                .filter(Boolean)
                .map((x) => (
                  <span class="ref">{x}</span>
                ))}
            </div>
          </div>
          <div class="logbar ops">
            <button disabled={disabled} onClick={() => command('cherryPick', row)}>
              <GitFork size={14} />
              拣选
            </button>
            <button disabled={disabled} onClick={() => command('revert', row)}>
              <RotateCcw size={14} />
              还原
            </button>
          </div>
          {disabled && (
            <small class="why">
              {merge
                ? '合并提交需手动指定主线'
                : repo.changes.length
                  ? '工作区有改动，暂不可拣选或还原'
                  : '请先结束 Git 操作并检出分支'}
            </small>
          )}
        </>
      )}
    </>
  )
}

export function LogPanel({
  launch,
  repo,
  call,
  initial,
  prefs,
  setPrefs,
  context,
  act,
  busy,
  notify,
  command,
}) {
  const memoKey = JSON.stringify([repo.root, initial || ''])
  const remember = useRef(browsing.get(memoKey) || {})
  const resume = useRef(remember.current.scroll || 0)
  const [marked, mark] = useState([]),
    [multi, toggleMulti] = useState(false)
  const [windowRows, windowSet] = useState({ start: 0, end: 90, height: 36 })
  const rowHeight = useRef(36)
  const start = windowRows.start
  function scrollWindow() {
    const el = box.current
    if (!el || !el.clientHeight) return
    const h = parseInt(getComputedStyle(el).getPropertyValue('--log-row-height'), 10) || rowHeight.current
    rowHeight.current = h
    const first = Math.max(0, Math.floor(el.scrollTop / h) - 12)
    const last = Math.ceil((el.scrollTop + el.clientHeight) / h) + 12
    windowSet((v) =>
      v.start === first && v.end === last && v.height === h ? v : { start: first, end: last, height: h },
    )
  }
  const [scope, setScope] = useState(remember.current.scope ?? initial ?? ''),
    [filters, set] = useState(remember.current.filters || empty),
    [advanced, advancedSet] = useState(false)
  const [rows, update] = useState([]),
    [more, hasMore] = useState(false),
    [loading, wait] = useState(true),
    [error, fail] = useState('')
  const [id, select] = useState(remember.current.id || ''),
    [page, go] = useState('list'),
    [diff, patch] = useState(null),
    [popup, menu] = useState(null)
  const [showLeft, left] = useState(true),
    [showRight, right] = useState(true),
    [lw, resizeLeft] = useState(prefs.logLeft || 245),
    [rw, resizeRight] = useState(prefs.logRight || 295)
  const [width, measure] = useState(innerWidth),
    [review, audit] = useState(''),
    [retry, refresh] = useState(0)
  const box = useRef(),
    epoch = useRef(0),
    search = useRef()
  const wide = width >= 880
  const head = repo.refs.find((r) => r.ref === repo.current)
  const target = repo.refs.find((r) => r.ref === scope)
  const range = ['in', 'out'].includes(scope) ? scope : ''
  const title = range
    ? range === 'in'
      ? '待拉取'
      : '待推送'
    : scope === 'HEAD'
      ? 'HEAD · ' + repo.label
      : short(scope) || '所有分支'
  const refKey = useMemo(() => repo.refs.map((x) => x.ref + ' ' + x.oid).join('\n'), [repo.refs])
  const filtered = Object.values(filters).some(Boolean)
  const graph = useMemo(() => (filtered ? [] : layout(rows)), [rows, filtered])
  const gw = useMemo(() => Math.min(108, Math.max(1, ...graph.map((n) => n.count)) * 12 + 9), [graph])
  const current = rows.find((r) => r.oid === id) || rows[0]
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const observer = new ResizeObserver(scrollWindow)
    observer.observe(el)
    if (rows.length && resume.current) {
      el.scrollTop = resume.current
      resume.current = 0
    }
    scrollWindow()
    return () => observer.disconnect()
  }, [rows, width, page])
  useEffect(() => {
    if (lw === (prefs.logLeft || 245) && rw === (prefs.logRight || 295)) return
    const timer = setTimeout(() => setPrefs({ ...prefs, logLeft: lw, logRight: rw }), 300)
    return () => clearTimeout(timer)
  }, [lw, rw, prefs])
  function chooseRow(e, c, i) {
    if (!multi && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      mark([])
      inspect(c)
      return
    }
    const anchor = rows.findIndex((x) => x.oid === (marked[0]?.oid || current?.oid))
    if (e.shiftKey && anchor >= 0) mark(rows.slice(Math.min(anchor, i), Math.max(anchor, i) + 1))
    else {
      const base = !multi && !marked.length && current && current !== c ? [current] : marked
      mark(base.includes(c) ? base.filter((x) => x !== c) : [...base, c])
    }
    select(c.oid)
  }
  useEffect(() => {
    Object.assign(remember.current, { filters, id, scope })
    browsing.delete(memoKey)
    if (browsing.size >= 12) browsing.delete(browsing.keys().next().value)
    browsing.set(memoKey, remember.current)
  }, [filters, id, scope, memoKey])
  const health = useLoad(
    () => (review ? call('health') : Promise.resolve(null)),
    [review, repo.oid, repo.refs],
  )
  const subset = useMemo(() => {
    if (!review || !health?.merged) return repo
    const merged = new Set(health.merged)
    return {
      ...repo,
      refs: repo.refs.filter(
        (r) =>
          !r.remote &&
          r.ref !== repo.current &&
          !r.occupied &&
          !['main', 'master'].includes(r.name) &&
          (review === 'merged'
            ? merged.has(r.ref)
            : !merged.has(r.ref) && Date.now() / 1000 - r.at > 90 * 86400),
      ),
    }
  }, [repo, review, health])
  async function load(append = false) {
    const n = ++epoch.current
    wait(true)
    fail('')
    try {
      const data = await call('log', {
        ref: range ? '' : scope,
        range,
        ...filters,
        skip: append ? rows.length : 0,
        limit:
          !append && resume.current ? Math.min(200, Math.max(80, Math.ceil(resume.current / 36) + 30)) : 80,
      })
      if (n !== epoch.current) return
      update(append ? [...rows, ...data.list] : data.list)
      hasMore(data.more)
    } catch (e) {
      if (n === epoch.current) fail(e.message)
    } finally {
      if (n === epoch.current) wait(false)
    }
  }
  useEffect(() => {
    const resize = () => measure(innerWidth)
    addEventListener('resize', resize)
    return () => removeEventListener('resize', resize)
  }, [])
  useEffect(() => {
    const stop = () => menu(null)
    function key(e) {
      if (e.key === 'Escape') {
        if (popup) stop()
        else if (diff) patch(null)
        else if (page !== 'list') go('list')
        else advancedSet(false)
      }
    }
    document.addEventListener('click', stop)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('click', stop)
      document.removeEventListener('keydown', key)
    }
  }, [diff, page, popup])
  useLayoutEffect(() => {
    epoch.current++
    wait(true)
    mark([])
    windowSet({ start: 0, end: 90, height: rowHeight.current })
    update([])
    hasMore(false)
    fail('')
    patch(null)
    menu(null)
    if (box.current) box.current.scrollTop = 0
    const h = setTimeout(() => load(), filtered ? 210 : 0)
    return () => {
      clearTimeout(h)
      epoch.current++
    }
  }, [scope, filters, repo.oid, refKey, retry])
  function scopeTo(s) {
    resume.current = 0
    setScope(s)
    select('')
    go('list')
    right(true)
  }
  function fields(f) {
    resume.current = 0
    select('')
    set({ ...filters, ...f })
    go('list')
  }
  function inspect(c) {
    select(c.oid)
    right(true)
    go('detail')
  }
  async function copy(v) {
    try {
      await navigator.clipboard.writeText(v)
      notify('已复制提交编号')
    } catch {
      menu(null)
      select(v)
      right(true)
      go('detail')
      notify('请双击详情中的完整编号复制')
    }
  }
  function menuAt(e, r) {
    e.preventDefault()
    e.stopPropagation()
    select(r.oid)
    menu({
      row: r,
      left: Math.max(4, Math.min(innerWidth - 202, e.clientX)),
      top: Math.max(4, Math.min(innerHeight - 300, e.clientY)),
    })
  }
  function navigate(path, author) {
    set({ ...empty, path, follow: !!path, author: author || '' })
    advancedSet(true)
    select('')
    go('list')
  }
  const buttons = [
    ['', '所有分支', GitFork],
    ['HEAD', 'HEAD · ' + repo.label, GitBranch],
  ]
  if (head?.up && !head.gone)
    buttons.push(['in', '待拉取  ↓' + head.behind, ArrowDown], ['out', '待推送  ↑' + head.ahead, ArrowUp])
  return (
    <section
      class={'logview ' + (wide ? 'desktop' : 'mobile')}
      style={{ '--lw': Math.min(lw, width * 0.285) + 'px', '--rw': Math.min(rw, width * 0.32) + 'px' }}
    >
      {(wide ? showLeft : page === 'branches') && (
        <>
          <aside class="lbranches flexcol">
            <div class="logbar">
              <GitBranch size={15} />
              <strong>分支</strong>
              <i />
              {!wide && <Icon icon={X} title="关闭分支树" onClick={() => go('list')} />}
            </div>
            <div class="lscope">
              {buttons.map(([k, label, I]) => (
                <button class={scope === k ? 'on' : ''} title={label} onClick={() => scopeTo(k)}>
                  <I size={14} />
                  <span class="clip">{label}</span>
                </button>
              ))}
            </div>
            <div class="lhealth">
              <FolderClock size={14} />
              <select aria-label="分支整理" value={review} onChange={(e) => audit(e.target.value)}>
                <option value="">全部本地和远程分支</option>
                <option value="merged">已合入 HEAD 的本地分支</option>
                <option value="stale">未合入且超 90 天未提交</option>
              </select>
            </div>
            {review && (!health || health.error) ? (
              <div class="empty">{health?.error || '检查分支…'}</div>
            ) : (
              <BranchTree
                repo={subset}
                prefs={prefs}
                setPrefs={setPrefs}
                selected={target}
                context={context}
                onSelect={(r) => scopeTo(r.ref)}
                onAction={act}
                blocked={busy}
                browsing
              />
            )}
          </aside>
          {wide && <Separator resize={resizeLeft} side={1} />}
        </>
      )}
      <section class="lcenter flexcol" hidden={!wide && page !== 'list'}>
        <div class="logbar">
          <Icon
            icon={PanelLeft}
            title="分支树"
            active={wide && showLeft}
            onClick={() => (wide ? left(!showLeft) : go('branches'))}
          />
          <button class="scopeTitle" title={title} onClick={() => (wide ? left(!showLeft) : go('branches'))}>
            <b class="clip">{title}</b>
            <ChevronDown size={12} />
          </button>
          {scope && <Icon icon={X} title="取消分支筛选" onClick={() => scopeTo('')} />}
          <i />
          <Icon
            title="筛选条件"
            active={advanced || filtered}
            icon={Filter}
            onClick={() => advancedSet(!advanced)}
          />
          {wide && (
            <Icon
              icon={PanelRight}
              title="显示提交详情"
              active={showRight}
              onClick={() => right(!showRight)}
            />
          )}
        </div>
        <div class="historyActions">
          <button
            title="任意版本比较"
            onClick={() =>
              launch({
                type: 'compare',
                from: marked.at(-1)?.oid || current?.oid || 'HEAD',
                to: marked.length > 1 ? marked[0].oid : 'WORK',
              })
            }
          >
            <ArrowLeftRight size={14} />
            比较
          </button>
          <button title="整理本地提交" onClick={() => launch({ type: 'organize' })}>
            <ListOrdered size={14} />
            整理
          </button>
          <button
            disabled={!current}
            title="AI 审查当前提交"
            onClick={() => launch({ type: 'review', oid: current.oid })}
          >
            <Sparkles size={14} />
            审查
          </button>
          <i />
          <button
            class="link"
            onClick={() => {
              mark([])
              toggleMulti(!multi)
            }}
          >
            {multi ? '退出多选' : '多选'}
          </button>
        </div>
        {marked.length > 0 && (
          <div class="historyActions">
            <span>已选 {marked.length}</span>
            <i />
            {marked.length > 1 && (
              <button onClick={() => launch({ type: 'compare', from: marked.at(-1).oid, to: marked[0].oid })}>
                比较两端
              </button>
            )}
            <button
              onClick={() =>
                launch({ type: 'organize', batch: rows.filter((r) => marked.includes(r)).reverse() })
              }
            >
              批量拣选
            </button>
            <Icon icon={X} title="清除多选" onClick={() => mark([])} />
          </div>
        )}
        <div class="logsearch">
          <label class="search">
            <Search size={14} />
            <input
              ref={search}
              placeholder="提交说明或哈希"
              value={filters.query}
              onInput={(e) => fields({ query: e.target.value })}
            />
            {filters.query && <Icon icon={X} title="清空关键词" onClick={() => fields({ query: '' })} />}
          </label>
          {filtered && (
            <button
              class="link"
              onClick={() => {
                set(empty)
                select('')
              }}
            >
              重置
            </button>
          )}
        </div>
        {advanced && (
          <div class="lfilters">
            <input
              placeholder="作者或邮箱"
              value={filters.author}
              onInput={(e) => fields({ author: e.target.value })}
            />
            <input
              placeholder="文件或目录路径"
              value={filters.path}
              onInput={(e) => fields({ path: e.target.value, follow: false })}
            />
            {['from', 'to'].map((k, i) => (
              <label>
                {i ? '至' : '从'}
                <input type="date" value={filters[k]} onInput={(e) => fields({ [k]: e.target.value })} />
              </label>
            ))}
            {filters.path && (
              <label>
                <input
                  type="checkbox"
                  checked={filters.follow}
                  onChange={() => fields({ follow: !filters.follow })}
                />
                跟随单文件重命名
              </label>
            )}
          </div>
        )}
        <div
          class="scroll logrows"
          ref={box}
          onScroll={() => {
            menu(null)
            scrollWindow()
            remember.current.scroll = box.current.scrollTop
          }}
        >
          <div style={{ height: start * windowRows.height }} />
          {rows.slice(start, windowRows.end).map((c, j) => {
            const i = start + j
            return (
              <button
                data-oid={c.oid}
                key={c.oid}
                class={
                  'lrow ' +
                  (current === c ? 'on ' : '') +
                  (marked.includes(c) ? 'marked ' : '') +
                  (c.mine ? 'mine' : '')
                }
                onClick={(e) => chooseRow(e, c, i)}
                onContextMenu={(e) => menuAt(e, c)}
                title={c.subject + '\n' + c.author + ' · ' + date(c.at) + '\n' + c.oid}
                onKeyDown={(e) => {
                  if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
                    e.preventDefault()
                    const n = i + (e.key === 'ArrowUp' ? -1 : 1)
                    if (rows[n]) {
                      select(rows[n].oid)
                      box.current.querySelectorAll('.lrow')[n - start]?.focus()
                    }
                  }
                }}
              >
                {filtered ? (
                  <GitCommitHorizontal size={16} class="muted" />
                ) : (
                  <Graph node={graph[i]} width={gw} />
                )}
                <span class="lsubject clip">
                  {multi || marked.includes(c) ? (marked.includes(c) ? '☑ ' : '☐ ') : ''}
                  {c.subject || '（无标题）'}
                </span>
                {c.labels && (
                  <span class={'ref clip ' + (c.labels.includes('tag: ') ? 'tagged' : '')} title={c.labels}>
                    {c.labels.replace('HEAD -> ', '')}
                  </span>
                )}
                <span class="lhash mono">{c.oid.slice(0, 7)}</span>
                <span class="lauthor clip">{c.author}</span>
                <span class="ltime">{when(c.at)}</span>
              </button>
            )
          })}
          <div style={{ height: Math.max(0, rows.length - windowRows.end) * windowRows.height }} />
          {loading ? (
            <div class="empty">正在加载日志…</div>
          ) : error ? (
            <div class="empty">
              {error}
              <button class="link" onClick={() => refresh(retry + 1)}>
                重试
              </button>
            </div>
          ) : !rows.length ? (
            <div class="empty">没有匹配的提交</div>
          ) : (
            more && (
              <button class="load link" onClick={() => load(true)}>
                加载更多提交
              </button>
            )
          )}
        </div>
      </section>
      {(wide ? showRight : page === 'detail') && (
        <>
          {wide && <Separator resize={resizeRight} side={-1} />}
          <aside class="linspect flexcol">
            {current ? (
              <Inspect
                key={current.oid}
                row={current}
                {...{ repo, call, copy, command }}
                back={() => (wide ? right(false) : go('list'))}
                openDiff={patch}
                filter={navigate}
              />
            ) : (
              <div class="empty">
                {!wide && (
                  <button class="link" onClick={() => go('list')}>
                    返回列表
                  </button>
                )}
                选择要查看的提交
              </div>
            )}
          </aside>
        </>
      )}
      {diff && <FileDiff {...diff} call={call} close={() => patch(null)} />}
      {popup && (
        <div class="menu lmenu" role="menu" style={{ left: popup.left, top: popup.top }}>
          {[
            ['查看变更', FileText, () => inspect(popup.row)],
            ['复制提交哈希', Copy, () => copy(popup.row.oid)],
            ['按作者筛选', Filter, () => navigate('', popup.row.author)],
            [
              '与工作区比较',
              ArrowLeftRight,
              () => launch({ type: 'compare', from: popup.row.oid, to: 'WORK' }),
            ],
            [
              '与 HEAD 比较',
              ArrowLeftRight,
              () => launch({ type: 'compare', from: popup.row.oid, to: 'HEAD' }),
            ],
            ['AI 审查此提交', Sparkles, () => launch({ type: 'review', oid: popup.row.oid })],
            ['拣选到当前分支', GitFork, () => command('cherryPick', popup.row)],
            ['还原此提交', RotateCcw, () => command('revert', popup.row)],
          ].map(([label, I, fn], i) => (
            <button
              role="menuitem"
              disabled={
                i >= 6 &&
                (busy ||
                  !!repo.operation ||
                  repo.changes.length > 0 ||
                  popup.row.parents.length > 1 ||
                  !repo.current)
              }
              onClick={fn}
            >
              <I size={14} />
              {label}
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

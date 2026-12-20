import { render } from 'preact'
import { useState, useEffect, useRef } from 'preact/hooks'
import {
  RefreshCw,
  CloudDownload,
  ChevronDown,
  Settings2,
  GitBranch,
  GitCompareArrows,
  X,
  Plus,
  History,
  ArrowRight,
  Check,
  Clock,
  TriangleAlert,
  Star,
  LoaderCircle,
} from 'lucide-preact'
import { connect, rpc } from './bridge.js'
import { Icon, BranchTree, Details, HistoryList, Files, Patch, Sync, toggle } from './views.jsx'

const emptyPrefs = { stars: [], flat: false, interval: 0 }
const load = (root) => {
  try {
    return { ...emptyPrefs, ...JSON.parse(localStorage.getItem('gtb:' + root)) }
  } catch {
    return emptyPrefs
  }
}
const titles = {
  project: '打开本地仓库',
  settings: '面板设置',
  create: '新建并检出分支',
  confirm: '确认切换',
  error: '操作没有完成',
}
function Modal({ state: x, close, submit, busy }) {
  const field = useRef(),
    box = useRef(),
    hero = x.kind === 'confirm'
  useEffect(() => {
    const current = document.activeElement
    field.current?.focus()
    if (!field.current) box.current?.focus()
    return () => current?.focus()
  }, [x.kind])
  return (
    <div
      class="mask"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <form
        class="modal"
        ref={box}
        role="dialog"
        aria-modal="true"
        tabIndex="-1"
        aria-label={titles[x.kind]}
        onKeyDown={(e) => {
          if (e.key !== 'Tab') return
          const items = [...box.current.querySelectorAll('button:enabled,input,select')],
            start = items[0],
            end = items.at(-1)
          if (e.shiftKey && document.activeElement === start) {
            e.preventDefault()
            end?.focus()
          }
          if (!e.shiftKey && document.activeElement === end) {
            e.preventDefault()
            start?.focus()
          }
        }}
        onSubmit={(e) => {
          e.preventDefault()
          submit(field.current?.value)
        }}
      >
        <div class="dialog-title">
          {hero ? <GitBranch size={18} /> : null}
          {titles[x.kind]}
          <span class="spacer" />
          {x.cancel && <Icon icon={X} title="关闭" onClick={close} />}
        </div>
        {x.kind === 'project' && (
          <>
            <label>
              可信任的本地项目或工作树路径
              <input ref={field} required placeholder="D:\workspace\my-project" defaultValue={x.root || ''} />
            </label>
            <p class="faint">选择后会读取 Git 状态。检出和抓取可能触发该仓库配置的 Git 钩子或凭据助手。</p>
          </>
        )}
        {x.kind === 'settings' && (
          <>
            <label>
              自动抓取远程分支
              <select ref={field} defaultValue={String(x.interval)}>
                {[0, 5, 15, 30, 60].map((m) => (
                  <option value={m}>{m ? m + ' 分钟一次' : '关闭'}</option>
                ))}
              </select>
            </label>
            <p class="faint">仅在此面板可见时运行。抓取所有配置的远程，不拉取或合并代码。</p>
            <div class="path">{x.root}</div>
          </>
        )}
        {x.kind === 'create' && (
          <>
            <p>
              基于 <strong>{x.row.name}</strong> · {x.row.oid.slice(0, 8)}
            </p>
            <label>
              新分支名称
              <input ref={field} required autoComplete="off" placeholder="feature/branch-name" />
            </label>
          </>
        )}
        {hero && (
          <>
            <div class="switch-summary">
              <span>{x.from}</span>
              <ArrowRight size={16} />
              <strong>{x.name}</strong>
            </div>
            <p>
              {x.action === 'create'
                ? '从 ' + x.source + ' 新建本地分支'
                : x.track
                  ? '新建本地分支并跟踪 ' + x.source
                  : '检出已有本地分支'}{' '}
              · <span class="mono">{x.targetOid.slice(0, 8)}</span>
            </p>
            <div class="path">{x.root}</div>
            {x.dirty > 0 && (
              <div class="callout">
                <TriangleAlert size={16} />有 {x.dirty} 项未提交改动。兼容的改动会一起带到新分支，Git
                检测到覆盖冲突时会中止。请确保没有其他任务正在修改此目录。
              </div>
            )}
          </>
        )}
        {x.error && (
          <div role="alert" class="failure">
            {x.error}
          </div>
        )}
        <div class="buttons right">
          {x.cancel && (
            <button type="button" onClick={close} disabled={busy}>
              取消
            </button>
          )}
          <button class="primary" type="submit" disabled={busy}>
            {busy
              ? '正在处理…'
              : { confirm: '确认检出', create: '下一步', project: '打开', error: '知道了', settings: '保存' }[
                  x.kind
                ]}
          </button>
        </div>
      </form>
    </div>
  )
}
function Panel() {
  const [repo, update] = useState(null),
    [prefs, preferences] = useState(emptyPrefs),
    [selected, select] = useState(''),
    [tab, setTab] = useState('branches')
  const [screen, setScreen] = useState(null),
    [busy, working] = useState('连接 GitToolBox…'),
    [notice, notify] = useState(''),
    [menu, popup] = useState(null),
    [dialog, modal] = useState(null)
  const [fetched, time] = useState(0),
    [wide, resize] = useState(innerWidth >= 760),
    [revision, bump] = useState(0)
  const [history, setLog] = useState({ list: [], title: '所有分支', limit: 60 })
  const gate = useRef(false),
    last = useRef(0),
    next = useRef(0),
    live = useRef({})
  const head = repo?.refs.find((r) => r.ref === repo.current)
  const row = repo?.refs.find((r) => r.ref === selected) || head || repo?.refs[0]
  live.current = { repo, dialog, menu, busy, tab, screen }
  const call = (op, data = {}) => rpc(op, { root: live.current.repo?.root, ...data })
  function settings(p) {
    preferences(p)
    try {
      localStorage.setItem('gtb:' + repo.root, JSON.stringify(p))
    } catch {
      notify('当前环境只保存本次会话的偏好')
    }
  }
  function project(error = '') {
    modal({ kind: 'project', root: live.current.repo?.root, cancel: !!live.current.repo, error })
  }
  function close() {
    if (!gate.current && repo) modal(null)
  }
  function setRepo(r, reset = false) {
    update(r)
    if (reset) {
      select(r.current)
      time(0)
      setScreen(null)
      setTab('branches')
      preferences(load(r.root))
      setLog({ list: [], title: '所有分支', limit: 60 })
      last.current = Date.now()
    }
  }
  async function task(label, fn, onerror) {
    if (gate.current) return
    gate.current = true
    working(label)
    popup(null)
    try {
      await fn()
    } catch (e) {
      const reason = e.message || String(e)
      if (onerror) onerror(reason)
      else modal({ kind: 'error', error: reason, cancel: false })
    } finally {
      gate.current = false
      working('')
    }
  }
  function open(path) {
    return task(
      '读取本地仓库…',
      async () => {
        const r = await rpc('open', { path })
        if (r.select) return project()
        modal(null)
        setRepo(r, true)
      },
      project,
    )
  }
  async function reload(reset = false) {
    const r = await call('state')
    setRepo(r)
    if (reset) {
      select(r.current)
      setScreen(null)
      setTab('branches')
      bump((n) => n + 1)
    }
    setLog({ list: [], title: '所有分支', limit: 60 })
  }
  const refresh = () =>
    task('刷新分支…', async () => {
      await reload()
      setScreen(null)
      notify('已刷新本地状态')
    })
  const fetchAll = (auto = false) =>
    task(
      '正在抓取…',
      async () => {
        const before = head?.behind || 0
        const result = await call('fetch')
        time(result.at)
        last.current = Date.now()
        const r = await call('state')
        setRepo(r)
        const behind = r.refs.find((x) => x.ref === r.current)?.behind || 0
        setLog({ list: [], title: '所有分支', limit: 60 })
        notify(behind > before ? '已抓取，当前分支落后 ' + behind + ' 个提交' : '已更新远程分支')
      },
      auto ? (msg) => notify('自动抓取失败 · ' + msg) : undefined,
    )
  useEffect(() => {
    function size() {
      resize(innerWidth >= 760)
    }
    addEventListener('resize', size)
    const fail = (error) => {
      working('')
      modal({ kind: 'error', error: String(error), cancel: false })
    }
    connect(() => open(), fail).catch((e) => fail(e.message))
    return () => removeEventListener('resize', size)
  }, [])
  useEffect(() => {
    function key(e) {
      if (e.key === 'Escape') {
        if (menu) popup(null)
        else if (dialog) close()
        else if (screen) setScreen(screen.parent || null)
      }
    }
    function clear(e) {
      if (!e.target.closest?.('.menu')) popup(null)
    }
    document.addEventListener('keydown', key)
    document.addEventListener('pointerdown', clear)
    return () => {
      document.removeEventListener('keydown', key)
      document.removeEventListener('pointerdown', clear)
    }
  }, [dialog, menu, screen, repo])
  useEffect(() => {
    if (!prefs.interval || !repo?.remotes.length) return
    const timer = setInterval(() => {
      const v = live.current
      if (
        !document.hidden &&
        !v.dialog &&
        !v.screen &&
        !v.menu &&
        !v.busy &&
        !repo.operation &&
        Date.now() - last.current >= prefs.interval * 60000
      ) {
        last.current = Date.now()
        fetchAll(true)
      }
    }, 15000)
    return () => clearInterval(timer)
  }, [prefs.interval, repo])
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => notify(''), 3500)
      return () => clearTimeout(t)
    }
  }, [notice])
  async function log(ref = '', limit = 60) {
    const id = ++next.current
    const result = await call('history', { ref, all: !ref, limit })
    if (next.current === id)
      setLog({ ...result, ref, limit, title: ref ? ref.replace(/^refs\/(heads|remotes)\//, '') : '所有分支' })
  }
  useEffect(() => {
    if (
      repo &&
      !busy &&
      !screen &&
      (tab === 'log' || (wide && tab === 'branches')) &&
      !history.list.length &&
      !history.loaded
    ) {
      task(
        '读取历史…',
        () => log().then(() => setLog((x) => ({ ...x, loaded: true }))),
        (msg) => {
          setLog((x) => ({ ...x, loaded: true }))
          notify(msg)
        },
      )
    }
  }, [repo, wide, tab, busy, screen, history])
  function context(e, r) {
    e.preventDefault()
    e.stopPropagation()
    if (busy) return
    select(r.ref)
    const rect = e.currentTarget.getBoundingClientRect()
    popup({
      row: r,
      x: Math.max(5, Math.min(e.clientX || rect.left, innerWidth - 200)),
      y: Math.max(5, Math.min(e.clientY || rect.bottom, innerHeight - 213)),
    })
  }
  const chooseTab = (t) => {
    setTab(t)
    setScreen(null)
    popup(null)
  }
  function plan(r, action, name) {
    task(
      '检查分支…',
      async () => {
        const p = await call('prepare', { ref: r.ref, oid: r.oid, stamp: repo.stamp, action, name })
        modal({ ...p, kind: 'confirm', cancel: true })
      },
      (reason) => {
        if (action === 'create') modal({ ...dialog, error: reason })
        else modal({ kind: 'error', error: reason })
      },
    )
  }
  function act(action, r) {
    if (!r || busy) return
    popup(null)
    if (action === 'switch') {
      if (r.ref !== repo.current) plan(r, 'switch')
    }
    if (action === 'create') modal({ kind: 'create', row: r, cancel: true })
    if (action === 'star') settings({ ...prefs, stars: toggle(prefs.stars, r.ref) })
    if (action === 'history')
      task('读取历史…', async () => {
        await log(r.ref)
        chooseTab('log')
      })
    if (action === 'compare')
      task('比较分支…', async () => {
        const result = await call('compare', { ref: r.ref })
        setScreen({ ...result, title: repo.label + ' → ' + r.name, type: 'compare' })
      })
  }
  function submit(value) {
    if (busy) return
    if (dialog.kind === 'project') return open(value.trim().replace(/^"|"$/g, ''))
    if (dialog.kind === 'settings') {
      last.current = Date.now()
      settings({ ...prefs, interval: Number(value) })
      modal(null)
    }
    if (dialog.kind === 'create') plan(dialog.row, 'create', value)
    if (dialog.kind === 'confirm')
      task('检出中…', async () => {
        let out
        try {
          out = await call('apply', { ticket: dialog.ticket })
        } finally {
          modal(null)
          await reload(true)
        }
        notify('已切换至 ' + out.name)
      })
    if (dialog.kind === 'error') {
      if (!repo) location.reload()
      else modal(null)
    }
  }
  function showFile(file, staged = false, blame = false, parent = screen) {
    task('读取文件…', async () => {
      const data = { pair: parent?.pair, path: file.path, blame, staged }
      const result = await call('file', data)
      setScreen({
        ...result,
        ...data,
        file,
        parent,
        type: 'patch',
        canBlame:
          (!file.xy.includes('D') && !file.xy.includes('A')) || (!!parent?.pair && !file.xy.includes('D')),
      })
    })
  }
  const logPane = (
    <HistoryList
      model={history}
      select={(c) =>
        task('查看提交…', async () =>
          setScreen({
            ...(await call('files', { oid: c.oid })),
            type: 'commit',
            title: c.oid.slice(0, 7) + ' · ' + c.subject,
          }),
        )
      }
      reset={() => task('读取历史…', () => log())}
      more={() => task('读取更多…', () => log(history.ref, history.limit + 60))}
    />
  )
  return (
    <main
      onContextMenu={(e) => {
        if (!e.target.closest('input,.patch')) e.preventDefault()
      }}
    >
      {repo ? (
        <>
          <header>
            <div class="toolbar">
              <button
                class="project"
                title={repo.root + '\n选择其他仓库'}
                disabled={!!busy}
                onClick={() => project()}
              >
                <img src={__MARK__} />
                <strong class="clip">{repo.project}</strong>
                <ChevronDown size={14} />
              </button>
              <span class="spacer" />
              <button
                class="fetch"
                title="抓取全部远程分支（Fetch）"
                disabled={!!busy || !repo.remotes.length}
                onClick={() => fetchAll()}
              >
                <CloudDownload size={16} />
                抓取
              </button>
              <Icon title="刷新本地状态" icon={RefreshCw} disabled={!!busy} onClick={refresh} />
              <Icon
                title="设置"
                icon={Settings2}
                disabled={!!busy}
                onClick={() =>
                  modal({ kind: 'settings', interval: prefs.interval, root: repo.root, cancel: true })
                }
              />
            </div>
            <div class="checkout">
              <GitBranch size={16} />
              <strong title={repo.label} class="clip">
                {repo.current ? repo.label : '游离 · ' + repo.label}
              </strong>
              <Sync row={head} detail />
              <span class="spacer" />
              <button class="status" title="查看工作区" onClick={() => chooseTab('changes')}>
                {repo.operation ? (
                  <span class="warn">{repo.operation}中</span>
                ) : repo.changes.length ? (
                  <span class="warn">{repo.changes.length} 项改动</span>
                ) : (
                  <>
                    <Check size={14} />
                    干净
                  </>
                )}
              </button>
            </div>
            <nav>
              {[
                ['branches', '分支', repo.refs.length],
                ['log', '提交历史'],
                ['changes', '工作区', repo.changes.length],
              ].map(([id, text, n]) => (
                <button class={tab === id && !screen ? 'chosen' : ''} onClick={() => chooseTab(id)}>
                  {text}
                  {n != null && <small>{n}</small>}
                </button>
              ))}
              <span class="spacer" />
              {head && (
                <Icon
                  icon={Plus}
                  title="从当前分支新建"
                  disabled={!!busy || !!repo.operation}
                  onClick={() => act('create', head)}
                />
              )}
            </nav>
          </header>
          <div class="body">
            {screen?.type === 'patch' ? (
              <Patch
                model={screen}
                back={() => setScreen(screen.parent)}
                blame={() => showFile(screen.file, screen.staged, !screen.blame, screen.parent)}
              />
            ) : screen || tab === 'changes' ? (
              <Files
                model={screen || { type: 'changes', files: repo.changes, title: '工作区改动' }}
                back={() => setScreen(null)}
                show={showFile}
              />
            ) : tab === 'log' ? (
              logPane
            ) : (
              <>
                <div class="main-col flexcol">
                  <BranchTree
                    key={repo.root + revision}
                    {...{ repo, selected: row, prefs, context }}
                    onSelect={(r) => select(r.ref)}
                    onAction={act}
                    setPrefs={settings}
                    blocked={!!busy}
                  />
                  <Details {...{ repo, row }} onAction={act} busy={!!busy} />
                </div>
                {wide && logPane}
              </>
            )}
          </div>
          <footer title={repo.root}>
            {busy ? (
              <>
                <LoaderCircle class="spin" size={13} />
                {busy}
              </>
            ) : notice ? (
              <span role="status" class="clip">
                {notice}
              </span>
            ) : (
              <>
                <span class="clip">
                  {repo.refs.filter((x) => !x.remote).length} 本地 ·{' '}
                  {repo.refs.filter((x) => x.remote).length} 远程
                </span>
                <span class="spacer" />
                {prefs.interval > 0 ? (
                  <>
                    <Clock size={12} />
                    {prefs.interval} 分钟
                  </>
                ) : null}
                <span>
                  {fetched
                    ? '抓取于 ' +
                      new Date(fetched).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
                    : '本地记录'}
                </span>
              </>
            )}
          </footer>
        </>
      ) : (
        <div class="welcome">
          <img src={__MARK__} />
          <h2>GitToolBox</h2>
          <p>{busy || '选择项目'}</p>
        </div>
      )}
      {menu && (
        <div class="menu" role="menu" style={{ left: menu.x, top: menu.y }}>
          {[
            [GitBranch, '检出', 'switch'],
            [Plus, '从此处新建分支', 'create'],
            [GitCompareArrows, '与当前分支比较', 'compare'],
            [History, '查看提交历史', 'history'],
            [Star, prefs.stars.includes(menu.row.ref) ? '取消收藏' : '收藏分支', 'star'],
          ].map(([G, title, id]) => (
            <button
              role="menuitem"
              disabled={
                (['switch', 'compare'].includes(id) && repo.current === menu.row.ref) ||
                (id === 'switch' && !!menu.row.occupied) ||
                (id === 'compare' && !repo.oid)
              }
              onClick={() => act(id, menu.row)}
            >
              <G size={15} />
              {title}
            </button>
          ))}
        </div>
      )}
      {dialog && <Modal key={dialog.kind} state={dialog} close={close} submit={submit} busy={!!busy} />}
    </main>
  )
}
render(<Panel />, document.getElementById('app'))

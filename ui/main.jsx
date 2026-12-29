import { activityLabel, quantity, tr, locale, preference, chooseLanguage, useLanguage } from './i18n.js'
import { Tasks } from './tasks.jsx'
import { UpdatePreferences, usePluginUpdates } from './updates.jsx'
import { ColumnSettings, Divider } from './columns.jsx'
import { useBackground } from './background.js'
import { Team } from './team.jsx'
import { Studio, Diagnostics } from './studio.jsx'
import { Delta } from './navigation.jsx'
import { Cloud, History as RecoveryIcon } from 'lucide-preact'
import { Flow, MergeOption, useLocalRefresh } from './flow.jsx'
import { Archive, Terminal, ArrowDown, ArrowUp } from 'lucide-preact'
import { Trees } from './trees.jsx'
import { LogPanel } from './log.jsx'
import { CommitPane } from './commit.jsx'
import { BranchMenu, Quick, names } from './branches.jsx'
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
import { connect } from './bridge.js'
import { Icon, BranchTree, HistoryList, Files, Patch, Sync, toggle } from './views.jsx'

const emptyPrefs = { stars: [], flat: false, interval: 5 }
const load = (root) => {
  try {
    return { ...emptyPrefs, ...JSON.parse(localStorage.getItem('gtb:' + root)) }
  } catch {
    return emptyPrefs
  }
}
const titles = {
  ...names,
  project: '打开本地仓库',
  settings: '面板设置',
  create: '新建并检出分支',
  confirm: '确认切换',
  error: '操作没有完成',
}
function LanguagePicker() {
  const [temporary, setTemporary] = useState(false)
  return (
    <div class="languagePicker">
      <label>
        {tr('界面语言')}
        <select
          aria-label={tr('界面语言')}
          value={preference()}
          onChange={(event) => setTemporary(!chooseLanguage(event.currentTarget.value))}
        >
          <option value="auto">{tr('跟随 Codex')}</option>
          <option value="zh-CN" lang="zh-CN">简体中文</option>
          <option value="en-US" lang="en-US">English</option>
        </select>
      </label>
      <small class="muted">{temporary ? tr('仅在此面板中保留语言选择') : tr('语言设置自动保存')}</small>
    </div>
  )
}
function Modal({ state: x, close, submit, busy, call, updater, preferSmart }) {
  const [smart, setSmart] = useState(preferSmart)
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
        class={x.kind === 'settings' ? 'modal settingsModal' : 'modal'}
        ref={box}
        role="dialog"
        aria-modal="true"
        tabIndex="-1"
        aria-label={x.summary ? tr(names[x.action]) : tr(titles[x.kind])}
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
          submit(field.current?.value, smart)
        }}
      >
        <div class="dialog-title">
          {hero ? <GitBranch size={18} /> : null}
          {x.summary ? tr(names[x.action]) : tr(titles[x.kind])}
          <span class="spacer" />
          {x.cancel && <Icon icon={X} title={tr("关闭")} onClick={close} />}
        </div>
        {x.kind === 'project' && (
          <>
            <LanguagePicker />
            <label>
              {tr('可信任的本地项目或工作树路径')}
              <input ref={field} required placeholder="D:\workspace\my-project" defaultValue={x.root || ''} />
            </label>
            <p class="faint">{tr('选择后会读取 Git 状态。检出和抓取可能触发该仓库配置的 Git 钩子或凭据助手。')}</p>
          </>
        )}
        {x.kind === 'settings' && (
          <div class="settingsBody">
            <label>
              {tr('自动抓取远程分支')}
              <select aria-label={tr('自动抓取远程分支')} ref={field} defaultValue={String(x.interval)}>
                {[0, 5, 15, 30, 60].map((m) => (
                  <option value={m}>{m ? tr('每 {0} 分钟', m) : tr('关闭自动抓取')}</option>
                ))}
              </select>
            </label>
            <p class="faint">{tr('仅在此面板可见时运行。抓取所有配置的远程，不拉取或合并代码。')}</p>
            <LanguagePicker />
            <MergeOption checked={smart} change={setSmart} />
            <UpdatePreferences model={updater} />
            <Diagnostics call={call} />
            <div class="path">{x.root}</div>
          </div>
        )}
        {x.kind === 'track' && (
          <label>
            {tr('上游分支')}
            <select required ref={field} defaultValue={x.row.up}>
              {x.options.map((o) => (
                <option value={o.ref}>{o.name}</option>
              ))}
            </select>
          </label>
        )}
        {['create', 'rename', 'worktree'].includes(x.kind) && (
          <>
            <p>
              {tr('基于 ')}<strong>{x.row.name}</strong> · {x.row.oid.slice(0, 8)}
            </p>
            <label>
              {tr('新分支名称')}
              <input ref={field} required autoComplete="off" placeholder="feature/branch-name" />
            </label>
          </>
        )}
        {hero && x.shared > 0 && (
          <div class="callout">
            <TriangleAlert size={16} />
            {tr('这个工作区还关联 {0} 个未归档会话，请确认没有其他任务在写入。', x.shared)}
          </div>
        )}
        {hero && x.summary && (
          <>
            <p>{x.summary}</p>
            {x.outgoing && <pre class="outgoing">{x.outgoing}</pre>}
            <p class="mono">
              {x.targetOid.slice(0, 10)}
              {x.action === 'updateBranch' && ' → ' + x.remoteOid.slice(0, 10)}
            </p>
            <div class="path">{x.path || x.root}</div>
            {['merge', 'rebase'].includes(x.action) && <MergeOption checked={smart} change={setSmart} />}
          </>
        )}
        {hero && !x.summary && (
          <>
            <div class="switch-summary">
              <span>{x.from}</span>
              <ArrowRight size={16} />
              <strong>{x.name}</strong>
            </div>
            <p>
              {x.action === 'create'
                ? tr('从 {0} 新建本地分支', x.source)
                : x.track
                  ? tr('新建本地分支并跟踪 ') + x.source
                  : tr('检出已有本地分支')}{' '}
              · <span class="mono">{x.targetOid.slice(0, 8)}</span>
            </p>
            <div class="path">{x.root}</div>
            {x.dirty > 0 && (
              <div class="callout">
                <TriangleAlert size={16} />{tr('有 {0} 项未提交改动。兼容的改动会一起带到新分支，Git 检测到覆盖冲突时会中止。请确保没有其他任务正在修改此目录。', x.dirty)}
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
              {tr('取消')}
            </button>
          )}
          <button class="primary" type="submit" disabled={busy}>
            {busy
              ? tr('正在处理…')
              : x.summary
                ? tr('确认{0}', tr(names[x.action]))
                : {
                    rename: tr('下一步'),
                    worktree: tr('下一步'),
                    track: tr('下一步'),
                    confirm: tr('确认检出'),
                    create: tr('下一步'),
                    project: tr('打开'),
                    error: tr('知道了'),
                    settings: tr('保存'),
                  }[x.kind]}
          </button>
        </div>
      </form>
    </div>
  )
}
function Panel({ connection }) {
  const { marker: probe, rpc } = connection
  const [issue, setIssue] = useState(null)
  const [hub, setHub] = useState(null),
    [landing, jump] = useState(null)
  function collaboration(data) {
    jump(data)
    chooseTab('team')
  }
  const [studio, launch] = useState(null)
  const [flow, panel] = useState(''),
    [events, record] = useState([])
  const event = (label, ok, at) =>
    record((xs) =>
      [{ label, ok, ms: Date.now() - at, time: Date.now() }, ...xs].slice(0, 60),
    )
  const [treeStart, startTree] = useState(null)
  const [unbound, setUnbound] = useState(false)
  const [watchWindow, setWatchWindow] = useState(false)
  const [chatRoot, setChatRoot] = useState('')
  const [logScope, scope] = useState('')
  const [quick, setQuick] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [diverged, setDiverged] = useState(false)
  const [autoResolve, armMerge] = useState(false)
  function openConflict(auto = false) {
    armMerge(auto)
    panel('conflict')
  }
  const fetching = useRef(false)
  const [repo, update] = useState(null),
    [prefs, preferences] = useState(emptyPrefs),
    [selected, select] = useState(''),
    [tab, setTab] = useState('branches')
  const [screen, setScreen] = useState(null),
    [progress, working] = useState('连接 BranchKite for Codex…'),
    [notice, notify] = useState(''),
    [menu, popup] = useState(null),
    [dialog, modal] = useState(null)
  const busy = activityLabel(progress)
  const [fetched, time] = useState(0),
    [wide, resize] = useState(innerWidth >= 760),
    [revision, bump] = useState(0)
  const [history, setLog] = useState({ ref: '', limit: 60 })
  const gate = useRef(false),
    last = useRef(0),
    live = useRef({})
  const head = repo?.refs.find((r) => r.ref === repo.current)
  const row = repo?.refs.find((r) => r.ref === selected) || head || repo?.refs[0]
  live.current = { repo, dialog, menu, busy, tab, screen, quick }
  const call = (op, data = {}) => rpc(op, { root: live.current.repo?.root, ...data })
  useLocalRefresh({ repo, call, live, gate, fetching, update, notify })
  function settings(p) {
    preferences(p)
    try {
      localStorage.setItem('gtb:' + repo.root, JSON.stringify(p))
    } catch {
      notify(tr('当前环境只保存本次会话的偏好'))
    }
  }
  function project(error = '') {
    modal({ kind: 'project', root: live.current.repo?.root, cancel: !!live.current.repo || unbound, error })
  }
  function close() {
    if (!gate.current && (repo || unbound)) modal(null)
  }
  function setRepo(r, reset = false) {
    update(r)
    if (reset) {
      select(r.current)
      time(0)
      setScreen(null)
      setTab('branches')
      setHub(null)
      jump(null)
      preferences(load(r.root))
      setLog({ ref: '', limit: 60 })
      last.current = 0
    }
  }
  async function task(label, fn, onerror) {
    if (gate.current) return
    gate.current = true
    notify('')
    working(label)
    popup(null)
    try {
      const start = Date.now()
      try {
        await fn()
        event(label, true, start)
      } catch (e) {
        event(label, false, start)
        throw e
      }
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
    const marker = !path && !document.hidden ? probe : undefined
    return task(
      marker ? '正在识别当前项目…' : '读取本地仓库…',
      async () => {
        const r = await rpc('open', { path, marker })
        setWatchWindow(!!r.watchWindow)
        if (r.select) return setUnbound(true)
        setUnbound(false)
        modal(null)
        if (!path) setChatRoot(r.root)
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
      setLog({ ref: '', limit: 60 })
    }
    return r
  }
  function previewPull(split = false) {
    setDiverged(split)
    panel('pull')
  }
  function quickPull() {
    if (gate.current || fetching.current) return
    if (repo.conflicts?.length) return openConflict()
    if (!head?.upstream || repo.changes.length || repo.operation) return previewPull()
    panel('')
    task('直接拉取', () => pullUpstream(repo.stamp, head.upstream))
  }
  async function pullUpstream(stamp, upstream) {
    let plan
    try {
      plan = await call('flow.prepare', { action: 'pull', direct: true, stamp, ...upstream })
      if (plan.ticket) await call('flow.execute', { ticket: plan.ticket })
      else if (!['current', 'diverged'].includes(plan.outcome)) throw Error(tr('确认已失效，请重新预览。'))
    } finally {
      await reload()
    }
    if (plan.outcome === 'diverged') return previewPull(true)
    if (plan.outcome === 'current') return notify(tr('已包含上游全部提交'))
    setScreen(null)
    notify(tr('已快进 {0} 个提交', plan.behind))
  }
  const refresh = () =>
    task('刷新分支…', async () => {
      await reload()
      setScreen(null)
      notify(tr('已刷新本地状态'))
    })
  async function fetchAll(auto = false) {
    if (fetching.current || !repo?.remotes.length || repo.operation || gate.current) return
    const root = repo.root
    fetching.current = true
    setSyncing(true)
    last.current = Date.now()
    try {
      const started = Date.now()
      const result = await call('fetch', { auto })
      event(auto ? '自动抓取' : '抓取远程', true, started)
      if (live.current.repo?.root !== root) return
      time(result.at)
      last.current = Date.now()
      if (auto && result.at < started) return
      const r = await call('state')
      if (live.current.repo?.root !== root || gate.current) return
      if (JSON.stringify(live.current.repo) !== JSON.stringify(r)) {
        popup(null)
        setRepo(r)
      }
      notify(tr('已更新远程分支'))
    } catch (e) {
      if (live.current.repo?.root === root) notify((auto ? tr('自动抓取失败 · ') : tr('抓取失败 · ')) + e.message)
    } finally {
      fetching.current = false
      setSyncing(false)
    }
  }
  useEffect(() => {
    if (
      !repo ||
      busy ||
      !prefs.interval ||
      !repo.remotes.length ||
      repo.operation ||
      last.current ||
      document.hidden ||
      screen ||
      dialog
    )
      return
    fetchAll(true)
  }, [repo, busy, prefs.interval])
  function openQuick() {
    setQuick(true)
    if (prefs.interval && Date.now() - last.current >= 60000) fetchAll(true)
  }
  useEffect(() => {
    function size() {
      resize(innerWidth >= 760)
    }
    addEventListener('resize', size)
    open()
    return () => removeEventListener('resize', size)
  }, [])
  useEffect(() => {
    if (!unbound && !watchWindow) return
    let running = false
    async function check() {
      if (running || document.hidden || gate.current || live.current.dialog?.kind === 'project') return
      running = true
      try {
        if (watchWindow && repo) await call('project.check')
        else if (probe) await open()
      } catch {
        // A changed binding remounts the panel and invalidates outstanding calls.
      } finally {
        running = false
      }
    }
    document.addEventListener('visibilitychange', check)
    if (watchWindow) window.addEventListener('focus', check)
    const timer = watchWindow && setInterval(check, 15000)
    return () => {
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
      if (timer) clearInterval(timer)
    }
  }, [unbound, watchWindow, repo?.root])
  useEffect(() => {
    function key(e) {
      if (e.key === 'Escape') {
        if (quick) setQuick(false)
        else if (menu) popup(null)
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
  }, [dialog, menu, screen, repo, quick])
  useEffect(() => {
    if (!prefs.interval || !repo?.remotes.length) return
    const timer = setInterval(() => {
      const v = live.current
      if (
        !document.hidden &&
        !v.dialog &&
        !v.screen &&
        !v.menu &&
        !document.querySelector('[role=dialog]') &&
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
  function context(e, r) {
    e.preventDefault()
    e.stopPropagation()
    if (busy) return
    select(r.ref)
    const rect = e.currentTarget.getBoundingClientRect()
    popup({
      row: r,
      x: e.clientX || rect.left,
      y: e.clientY || rect.bottom,
    })
  }
  const chooseTab = (t) => {
    if (t === 'branches' && prefs.interval && Date.now() - last.current >= 60000) fetchAll(true)
    if (t === 'changes' && !gate.current) task('读取工作区…', () => reload())
    setIssue(null)
    setTab(t)
    setScreen(null)
    popup(null)
  }
  async function previewBranch({ ref, oid, upstream }, action, stamp, name) {
    let p
    try {
      p = await call('prepare', { ref, oid, stamp, action, name, upstream })
    } finally {
      if (action === 'updateBranch') await reload()
    }
    if (p.outcome === 'current') return notify(tr('已包含上游全部提交'))
    modal({ ...p, kind: 'confirm', cancel: true })
  }
  function plan(r, action, name) {
    task(
      '检查分支…',
      () => previewBranch(r, action, repo.stamp, name),
      (reason) => {
        if (dialog?.row) modal({ ...dialog, error: reason })
        else modal({ kind: 'error', error: reason })
      },
    )
  }
  function act(action, r) {
    if (!r || busy) return
    popup(null)
    if (action === 'pull' && r.ref === repo.current) return quickPull()
    if (action === 'push' && r.ref === repo.current) return panel('push')
    if (action === 'working')
      return task('比较工作区…', async () =>
        setScreen({
          ...(await call('working', { ref: r.ref })),
          title: r.name + tr(' → 工作区'),
          type: 'working',
        }),
      )
    if (action === 'locate') {
      startTree({ path: r.occupied })
      chooseTab('trees')
      return
    }
    if (action === 'worktree') {
      startTree({ ref: r.ref })
      chooseTab('trees')
      return
    }
    if (['rename', 'track'].includes(action))
      return modal({ kind: action, row: r, cancel: true, options: repo.refs.filter((v) => v.remote) })
    if (Object.hasOwn(names, action)) return plan(r, action)
    if (action === 'switch') {
      if (r.ref !== repo.current) plan(r, 'switch')
    }
    if (action === 'create') modal({ kind: 'create', row: r, cancel: true })
    if (action === 'star') settings({ ...prefs, stars: toggle(prefs.stars, r.ref) })
    if (action === 'history') {
      scope(r.ref)
      chooseTab('log')
    }
    if (action === 'compare')
      task('比较分支…', async () => {
        const result = await call('compare', { ref: r.ref })
        setScreen({ ...result, title: repo.label + ' → ' + r.name, type: 'compare' })
      })
  }
  function submit(value, smart) {
    if (busy) return
    if (dialog.kind === 'project') return open(value.trim().replace(/^"|"$/g, ''))
    if (dialog.kind === 'settings') {
      last.current = Date.now()
      settings({ ...prefs, interval: Number(value), smartMerge: smart })
      modal(null)
    }
    if (dialog.row) plan(dialog.row, dialog.kind, value)
    if (dialog.kind === 'confirm')
      task('执行中…', async () => {
        let out, error
        try {
          out = await call('apply', { ticket: dialog.ticket })
        } catch (e) {
          error = e
        } finally {
          modal(null)
        }
        const after = await reload(dialog.action !== 'updateBranch')
        if (error?.mergeConflict && after.conflicts?.length && ['merge', 'rebase'].includes(dialog.action))
          return openConflict(smart)
        if (error) throw error
        if (dialog.action === 'switchUpdate' || dialog.action === 'switchRebase') {
          if (after.current !== 'refs/heads/' + dialog.name || after.oid !== dialog.targetOid ||
              after.changes.length || after.operation) throw Error(tr('检出后工作区已变化，后续操作已停止。'))
          if (dialog.action === 'switchUpdate') return pullUpstream(after.stamp, dialog.next)
          return previewBranch(dialog.next, 'rebase', after.stamp)
        }
        notify(dialog.summary ? tr('{0}已完成 · {1}', tr(names[dialog.action]), out.name) : tr('已切换至 ') + out.name)
      })
    if (dialog.kind === 'error') {
      if (!repo) location.reload()
      else modal(null)
    }
  }
  function showFile(file, staged = false, blame = false, parent = screen) {
    task('读取文件…', async () => {
      const data = { working: parent?.working, pair: parent?.pair, path: file.path, blame, staged }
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
  useBackground({ repo, call, prefs, hub, setHub, notify, gate, fetching, chooseTab })
  const updater = usePluginUpdates({ repo, call, prefs, live, gate, fetching })
  const logPane = (
    <HistoryList
      key={repo?.root}
      {...{ repo, call, history, setLog }}
      select={(c) =>
        task('查看提交…', async () =>
          setScreen({
            ...(await call('files', { oid: c.oid })),
            type: 'commit',
            title: c.oid.slice(0, 7) + ' · ' + c.subject,
          }),
        )
      }
    />
  )
  return (
    <main
      onContextMenu={(e) => {
        if (!e.target.closest('input,.patch')) e.preventDefault()
      }}
    >
      <ColumnSettings.Provider value={{ prefs, settings }}>
      {repo ? (
        <>
          <header>
            <div class="toolbar">
              <button
                class={watchWindow ? 'project gtb-probe-' + probe : 'project'}
                title={repo.root + tr('\n选择其他仓库')}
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
                aria-busy={syncing}
                aria-live="polite"
                title={tr("抓取全部远程分支（Fetch）")}
                disabled={!!busy || syncing || !repo.remotes.length}
                onClick={() => fetchAll()}
              >
                {syncing ? <LoaderCircle class="spin" size={16} /> : <CloudDownload size={16} />}
                {syncing ? tr('抓取中') : tr('抓取')}
              </button>
              <span class="toolRule" aria-hidden="true" />
              <div class="pullTools">
                <button type="button" class="icon" aria-label={tr('直接拉取')}
                  title={head?.upstream
                    ? tr('直接拉取（仅快进） · {0}/{1} → {2}', head.upstream.remote, head.upstream.branch, repo.label)
                    : tr('选择拉取来源')}
                  disabled={!!busy || syncing} aria-busy={progress === '直接拉取'} onClick={quickPull}>
                  {progress === '直接拉取' ? <LoaderCircle class="spin" size={16} /> : <ArrowDown size={16} />}
                </button>
                <button type="button" class="icon pullOptions" title={tr('预览拉取')}
                  aria-label={tr('预览拉取')} aria-haspopup="dialog" disabled={!!busy || syncing}
                  onClick={() => previewPull()}>
                  <ChevronDown size={13} />
                </button>
              </div>
              <Icon
                title={tr("推送")}
                icon={ArrowUp}
                disabled={!!busy || syncing}
                onClick={() => panel('push')}
              />
              <span class="toolRule" aria-hidden="true" />
              <Icon title={tr("储藏管理")} icon={Archive} onClick={() => panel('stash')} />
              <Icon title={tr("操作记录")} icon={Terminal} onClick={() => panel('activity')} />
              <Icon title={tr("刷新本地状态")} icon={RefreshCw} disabled={!!busy} onClick={refresh} />
              {updater.badge && (
                <button class="updateBadge" disabled={!!busy}
                  title={updater.info.problem === 'install' ? tr('检查升级状态')
                    : updater.info.queued ? tr('{0} 已就绪。正在等待所有插件服务退出后安装。', updater.info.latest)
                      : tr('发现新版本 {0}', updater.info.latest)}
                  onClick={() => modal({ kind: 'settings', interval: prefs.interval, root: repo.root, cancel: true })}>
                  <CloudDownload size={14} />
                  <span>{updater.info.problem === 'install' ? tr('检查升级状态') : updater.info.latest}</span>
                </button>
              )}
              <Icon
                title={tr("设置")}
                icon={Settings2}
                disabled={!!busy}
                onClick={() =>
                  modal({ kind: 'settings', interval: prefs.interval, root: repo.root, cancel: true })
                }
              />
            </div>
            {chatRoot && repo.root !== chatRoot && (
              <div class="wtAway">
                <span class="clip" title={repo.root}>
                  {tr('面板目录与当前会话不同')}
                </span>
                <button class="link" disabled={!!busy} onClick={() => open(chatRoot)}>
                  {tr('返回会话目录')}
                </button>
              </div>
            )}
            <div class="checkout">
              <button
                class="picker"
                aria-label={tr("快速切换分支")}
                title={tr("快速切换分支")}
                disabled={!!busy}
                onClick={openQuick}
              >
                <GitBranch size={16} />
                <strong title={repo.label} class="clip">
                  {repo.current ? repo.label : tr('游离 · ') + repo.label}
                </strong>
                <ChevronDown size={14} />
              </button>
              {head?.up && !head.gone && repo.refs.some((r) => r.ref === head.up) ? (
                <div class="sync">
                  <button
                    title={tr("待推送提交")}
                    class="up"
                    onClick={() => {
                      scope('out')
                      chooseTab('log')
                    }}
                  >
                    <ArrowUp size={13} />
                    {head.ahead}
                  </button>
                  <button
                    title={tr("待拉取提交")}
                    class="down"
                    onClick={() => {
                      scope('in')
                      chooseTab('log')
                    }}
                  >
                    <ArrowDown size={13} />
                    {head.behind}
                  </button>
                </div>
              ) : (
                <Sync row={head} detail />
              )}
              <span class="spacer" />
              <button class="status" title={tr("查看工作区")} onClick={() => chooseTab('changes')}>
                {repo.operation ? (
                  <span class="warn">{tr('{0}中', tr(repo.operation))}</span>
                ) : repo.changes.length ? (
                  <span class="warn">{quantity(repo.changes.length, ' 项改动')}</span>
                ) : (
                  <>
                    <Check size={14} />
                    {tr('干净')}
                  </>
                )}
              </button>
            </div>
            {!!(
              repo.conflicts?.length || ['合并', '变基', '拣选提交', '还原提交'].includes(repo.operation)
            ) && (
              <button class="conflictEntry" onClick={() => openConflict()}>
                <TriangleAlert size={14} />
                {tr(repo.operation) || tr('冲突')} · {tr('{0} 个冲突文件 · 处理', repo.conflicts?.length || 0)}
              </button>
            )}
            <nav>
              {[
                ['branches', tr('分支'), repo.refs.length],
                ['log', tr('日志')],
                ['changes', tr('提交'), repo.changes.length],
                ['trees', tr('工作树')],
                ['tasks', tr('任务')],
                ['team', tr('协作')],
              ].map(([id, text, n]) => (
                <button
                  class={tab === id && !screen ? 'chosen' : ''}
                  onClick={() => {
                    if (id === 'log') scope('')
                    if (id === 'team') jump(null)
                    chooseTab(id)
                  }}
                >
                  {text}
                  {n != null && <small>{n}</small>}
                </button>
              ))}
              <span class="spacer" />
              <Icon
                icon={Cloud}
                title={tr("全部分支与服务器查询")}
                disabled={!!busy || syncing}
                onClick={() => panel('discover')}
              />
              <Icon
                icon={RecoveryIcon}
                title={tr("撤销与恢复")}
                disabled={!!busy}
                onClick={() => panel('recovery')}
              />
              {head && (
                <Icon
                  icon={Plus}
                  title={tr("从当前分支新建")}
                  disabled={!!busy || !!repo.operation}
                  onClick={() => act('create', head)}
                />
              )}
            </nav>
          </header>
          <div class="body">
            {screen?.type === 'patch' ? (
              <Patch
                call={call}
                model={screen}
                back={() => setScreen(screen.parent)}
                blame={() => showFile(screen.file, screen.staged, !screen.blame, screen.parent)}
              />
            ) : screen ? (
              <Files
                model={screen || { type: 'changes', files: repo.changes, title: tr('工作区改动') }}
                back={() => setScreen(null)}
                show={showFile}
              />
            ) : tab === 'tasks' ? (
              <Tasks
                issue={issue}
                key={repo.root + '|' + repo.current}
                {...{ repo, call, reload, open, notify, prefs, settings, hub, updater }}
                collaborate={collaboration}
              />
            ) : tab === 'team' ? (
              <Team
                watch={prefs.watch !== false}
                issueTask={(x) => {
                  chooseTab('tasks')
                  setIssue(x)
                }}
                key={repo.root}
                {...{ repo, call, reload, hub, launch }}
                store={setHub}
                initial={landing}
              />
            ) : tab === 'trees' ? (
              <Trees
                key={repo.root}
                {...{ repo, call, task, reload, open, notify }}
                busy={!!busy || syncing}
                initial={treeStart}
                clearInitial={() => startTree(null)}
              />
            ) : tab === 'changes' ? (
              <CommitPane
                launch={launch}
                key={repo.root + '|' + repo.current}
                repo={repo}
                call={call}
                task={task}
                busy={!!busy || syncing}
                reload={reload}
                notify={notify}
                push={async (oid) => {
                  const s = await call('state'),
                    r = s.refs.find((x) => x.ref === s.current)
                  if (!r || r.oid !== oid || s.current !== repo.current)
                    throw Error(tr('提交已保存，但分支已变化，请重新检查后推送。'))
                  panel('push')
                }}
              />
            ) : tab === 'log' ? (
              <LogPanel
                launch={launch}
                key={repo.root + '|' + logScope}
                {...{ repo, call, prefs, context, act, busy, notify }}
                initial={logScope}
                setPrefs={settings}
                command={(action, row) => plan(row, action)}
              />
            ) : (
              <>
                <div class="main-col flexcol">
                  <BranchTree
                    hub={hub}
                    collaborate={collaboration}
                    key={repo.root + revision}
                    {...{ repo, selected: row, prefs, context }}
                    onSelect={(r) => {
                      select(r.ref)
                      if (wide) setLog((s) => ({ ...s, ref: r.ref, limit: 60 }))
                    }}
                    onAction={act}
                    setPrefs={settings}
                    blocked={!!busy}
                  />
                </div>
                {wide && <Divider name="branchLeft" label={tr("分支栏")} />}
                {wide && logPane}
              </>
            )}
          </div>
          <footer title={repo.root}>
            <Delta repo={repo} call={call} open={() => panel('stats')} />
            {busy || syncing ? (
              <>
                <LoaderCircle class="spin" size={13} />
                {busy || tr('抓取中…')}
              </>
            ) : notice ? (
              <span role="status" class="clip">
                {notice}
              </span>
            ) : (
              <>
                <span class="clip">
                  {tr('{0} 本地 · {1} 远程', repo.refs.filter((x) => !x.remote).length, repo.refs.filter((x) => x.remote).length)}
                </span>
                <span class="spacer" />
                {prefs.interval > 0 ? (
                  <>
                    <Clock size={12} />
                    {prefs.interval}{tr(' 分钟')}
                  </>
                ) : null}
                <button
                  class="fetchTime"
                  title={tr("立即抓取")}
                  disabled={!!busy || syncing || !repo.remotes.length}
                  onClick={() => fetchAll()}
                >
                  {fetched
                    ? tr('抓取于 ') +
                      new Date(fetched).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
                    : tr('本地记录')}
                </button>
              </>
            )}
          </footer>
        </>
      ) : dialog?.kind !== 'project' ? (
        <div class="welcome">
          <img class={probe ? 'gtb-probe-' + probe : undefined} alt="BranchKite for Codex" src={__MARK__} />
          {unbound ? (
            <>
              <h2>{tr('未获取到当前项目目录')}</h2>
              <LanguagePicker />
              <p>{tr('请展开左侧项目栏，确保选中的项目和首页项目名同时可见，再点「重新识别」。也可手动指定目录。')}</p>
              <div class="buttons">
                <button disabled={!!busy} onClick={() => project()}>{tr('手动指定目录')}</button>
                <button class="primary" disabled={!!busy} onClick={() => open()}>
                  {busy || tr('重新识别')}
                </button>
              </div>
            </>
          ) : (
            <>
              <h2>BranchKite for Codex</h2>
              <p>{busy || tr('选择项目')}</p>
            </>
          )}
        </div>
      ) : null}
      {flow && repo && (
        <Flow
          collaborate={collaboration}
          launch={launch}
          mode={flow}
          act={(a, r) => {
            panel('')
            act(a, r)
          }}
          setMode={panel}
          quickPull={quickPull}
          diverged={diverged}
          preferSmart={prefs.smartMerge !== false}
          {...{ autoResolve, openConflict }}
          {...{ repo, call, task, reload, notify, events }}
          busy={!!busy || syncing}
        />
      )}
      {quick && (
        <Quick
          repo={repo}
          stars={prefs.stars}
          act={act}
          close={() => setQuick(false)}
          openMenu={context}
          history={(r) => act('history', r)}
          loading={syncing}
          discover={() => panel('discover')}
          fetchNow={() => fetchAll()}
        />
      )}
      {menu && <BranchMenu repo={repo} menu={menu} syncing={syncing} stars={prefs.stars} act={act} close={() => popup(null)} />}
      {studio && repo && (
        <Studio initial={studio} close={() => launch(null)} {...{ repo, call, reload, notify }} />
      )}
      {dialog && (
        <Modal call={call} updater={updater} key={dialog.kind} state={dialog} close={close} submit={submit}
          preferSmart={prefs.smartMerge !== false} busy={!!busy} />
      )}
      </ColumnSettings.Provider>
    </main>
  )
}
function Host() {
  useLanguage()
  const [connection, setConnection] = useState()
  const [error, setError] = useState('')
  useEffect(() => {
    connect((next) => {
      setError('')
      setConnection(next)
    }, setError).catch((e) => setError(e.message))
  }, [])
  // Drop all per-project state together, including any open confirmation and timers.
  if (connection && !error) return <Panel key={connection.id} connection={connection} />
  return (
    <div class="welcome">
      <img alt="BranchKite for Codex" src={__MARK__} />
      <p>{error || tr('连接 BranchKite for Codex…')}</p>
      {error && <LanguagePicker />}
      {error && <button class="primary" onClick={() => location.reload()}>{tr('重试')}</button>}
    </div>
  )
}
render(<Host />, document.getElementById('app'))

import { useState, useEffect, useRef } from 'preact/hooks'
import {
  GitBranch,
  GitCommitHorizontal,
  FolderGit2,
  Lock,
  LockOpen,
  Trash2,
  Copy,
  Plus,
  Search,
  MessageSquare,
  ArrowLeft,
  ArrowUpRight,
  RefreshCw,
  X,
  Check,
  TriangleAlert,
  ExternalLink,
  FolderTree,
} from 'lucide-preact'
import { Icon, when } from './views.jsx'
import { openChatLink } from './bridge.js'

const labels = { create: '新建工作树', lock: '锁定工作树', unlock: '解除锁定', remove: '移除工作树' }
const label = (t) => t.branch || '游离 · ' + t.oid.slice(0, 8)
function Form({ repo, dialog: d, busy, close, submit }) {
  const [mode, setMode] = useState('branch'),
    [ref, base] = useState(d.ref || 'HEAD')
  const [name, branch] = useState(''),
    [folder, path] = useState(''),
    [ok, accept] = useState(false)
  const options = repo.refs.filter((x) => mode !== 'existing' || (!x.remote && !x.occupied))
  const current = options.find((x) => x.ref === ref)
  const el = useRef()
  useEffect(() => {
    el.current?.focus()
  }, [])
  const create = d.action === 'create' && !d.ticket
  const remove = d.action === 'remove'
  return (
    <div class="mask">
      <form
        ref={el}
        role="dialog"
        aria-modal="true"
        aria-label={labels[d.action]}
        tabIndex="-1"
        class="modal wtForm"
        onSubmit={(e) => {
          e.preventDefault()
          if (busy) return
          submit(
            d.ticket
              ? { ticket: d.ticket, confirmPath: ok ? d.path : '' }
              : { action: 'create', mode, name, folder, ref, oid: current?.oid || repo.oid },
          )
        }}
      >
        <div class="dialog-title">
          <FolderTree size={17} />
          {labels[d.action]}
          <i />
          <Icon title="关闭" icon={X} disabled={busy} onClick={close} />
        </div>
        {create ? (
          <>
            <label>
              创建方式
              <select
                value={mode}
                onChange={(e) => {
                  setMode(e.target.value)
                  base(
                    e.target.value === 'existing'
                      ? repo.refs.find((r) => !r.remote && !r.occupied)?.ref || ''
                      : 'HEAD',
                  )
                }}
              >
                <option value="branch">创建新分支</option>
                <option value="existing">检出已有本地分支</option>
                <option value="detached">游离 HEAD</option>
              </select>
            </label>
            <label>
              {mode === 'existing' ? '未占用的本地分支' : '起点'}
              <select required value={ref} onChange={(e) => base(e.target.value)}>
                {mode !== 'existing' && <option value="HEAD">HEAD · {repo.label}</option>}
                {options.map((r) => (
                  <option value={r.ref}>
                    {r.remote ? '远程' : '本地'} · {r.name}
                  </option>
                ))}
              </select>
            </label>
            {mode === 'branch' && (
              <label>
                新分支名称
                <input
                  required
                  placeholder="feature/new-task"
                  value={name}
                  onInput={(e) => branch(e.target.value)}
                />
              </label>
            )}
            <label>
              同级文件夹名称
              <input placeholder="留空自动生成" value={folder} onInput={(e) => path(e.target.value)} />
            </label>
            <p class="muted">只检出已提交的内容，当前目录的修改会留在原处。</p>
          </>
        ) : (
          <>
            <p>{d.summary}</p>
            <p class="path">{d.path}</p>
            <div class="mono">
              {d.name || 'HEAD'} · {d.oid.slice(0, 9)}
            </div>
            {remove && (
              <label class="warn">
                <input type="checkbox" checked={ok} onChange={() => accept(!ok)} />{' '}
                我已确认目录和备份，移除该工作树
              </label>
            )}
          </>
        )}
        <div class="buttons right">
          <button type="button" onClick={close} disabled={busy}>
            取消
          </button>
          <button
            class="primary"
            disabled={busy || (remove && !ok) || (create && mode === 'existing' && !current)}
          >
            {create ? '预览' : remove ? '确认移除' : '确认执行'}
          </button>
        </div>
      </form>
    </div>
  )
}

export function Trees({ repo, call, task, reload, open, busy, notify, initial, clearInitial }) {
  const [model, set] = useState(null),
    [refresh, bump] = useState(0),
    [query, search] = useState(''),
    [selected, select] = useState(initial?.path || ''),
    [detail, inspect] = useState(!!initial?.path)
  const [dialog, show] = useState(initial?.ref ? { action: 'create', ref: initial.ref } : null),
    [link, display] = useState(''),
    [archive, archived] = useState(false)
  const [filter, limit] = useState('all')
  useEffect(() => {
    clearInitial()
  }, [])
  useEffect(() => {
    let alive = true
    call('trees.list').then(
      (r) => {
        if (alive) set(r)
      },
      (e) => {
        if (alive) set({ error: e.message })
      },
    )
    return () => {
      alive = false
    }
  }, [repo, refresh])
  useEffect(() => {
    function key(e) {
      if (e.key === 'Escape' && !busy) {
        if (dialog) show(null)
        else if (link) display('')
        else inspect(false)
      }
    }
    function visible() {
      if (!document.hidden && !dialog && !busy) bump((n) => n + 1)
    }
    document.addEventListener('keydown', key)
    document.addEventListener('visibilitychange', visible)
    return () => {
      document.removeEventListener('keydown', key)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [busy, dialog, link])
  const items = model?.items || [],
    term = query.trim().toLowerCase()
  const matches = items.filter(
    (t) =>
      (filter === 'all' ||
        (filter === 'dirty' && t.dirty) ||
        (filter === 'chats' && t.activeCount) ||
        (filter === 'shared' && t.activeCount > 1)) &&
      [t.path, t.branch, t.oid, ...t.chats.map((c) => c.title)].some((s) => s.toLowerCase().includes(term)),
  )
  const active =
    matches.find((t) => t.path.replaceAll('\\', '/') === selected.replaceAll('\\', '/')) ||
    matches.find((t) => t.current) ||
    matches[0]
  const choose = (t) => {
    select(t.path)
    inspect(true)
    display('')
    archived(!!term && t.chats.some((c) => c.archived && c.title.toLowerCase().includes(term)))
  }
  const setQuery = (v) => {
    search(v)
    inspect(false)
    display('')
  }
  function request(data) {
    const execute = !!data.ticket
    show(null)
    task(execute ? '执行工作树操作…' : '检查工作树…', async () => {
      const result = await call(execute ? 'trees.apply' : 'trees.prepare', data)
      if (!execute) return show(result)
      await reload()
      const created = result.action === 'create'
      select(result.action === 'remove' ? repo.root : result.path)
      if (created) {
        setQuery('')
        limit('all')
        inspect(true)
      }
      notify(labels[result.action] + '已完成')
    })
  }
  async function copy(value) {
    try {
      await navigator.clipboard.writeText(value)
      notify('已复制')
    } catch {
      display(value)
    }
  }
  function chat(id, copyOnly = false) {
    task('定位工作树会话…', async () => {
      const d = { path: active.path, id }
      const { url } = await call('trees.link', d)
      if (copyOnly) return copy(url)
      try {
        await openChatLink(url)
      } catch {
        display(url)
      }
    })
  }
  if (!model) return <div class="empty">读取工作树和会话…</div>
  if (model.error)
    return (
      <div class="empty">
        {model.error}
        <button class="link" onClick={() => bump(refresh + 1)}>
          重试
        </button>
      </div>
    )
  const chats = active?.chats.filter((c) => !c.archived || archive) || []
  return (
    <div class={'wt ' + (detail && active ? 'viewTree' : '')}>
      <section class="wtList flexcol">
        <div class="wtbar">
          <FolderTree size={16} />
          <b>工作树</b>
          <span class="count">{items.length}</span>
          <i />
          <Icon
            title="刷新工作树"
            icon={RefreshCw}
            disabled={busy}
            onClick={() => {
              set(null)
              bump(refresh + 1)
            }}
          />
          <button disabled={busy || !repo.oid} class="wtNew" onClick={() => show({ action: 'create' })}>
            <Plus size={14} />
            新建
          </button>
        </div>
        <div class="wtSearch">
          <label class="search">
            <Search size={14} />
            <input placeholder="分支、路径或会话" value={query} onInput={(e) => setQuery(e.target.value)} />
            {query && <Icon title="清空搜索" icon={X} onClick={() => setQuery('')} />}
          </label>
          <select
            aria-label="工作树筛选"
            value={filter}
            onChange={(e) => {
              limit(e.target.value)
              inspect(false)
            }}
          >
            <option value="all">全部</option>
            <option value="dirty">有改动</option>
            <option value="chats">有会话</option>
            <option value="shared">多会话</option>
          </select>
        </div>
        <div class="scroll">
          {matches.map((t) => (
            <button
              key={t.path}
              title={t.path}
              data-tree={t.branch || t.oid}
              class={'wtItem ' + (active === t ? 'on' : '')}
              onClick={() => choose(t)}
            >
              <div class="wtline">
                {t.branch ? <GitBranch size={15} /> : <GitCommitHorizontal size={15} />}
                <strong class="clip">{label(t)}</strong>
                <i />
                {t.main && <small>主树</small>}
                {t.current && <small class="wtTag">面板</small>}
                {t.here && <small class="good">本会话</small>}
                {t.locked && <Lock size={13} />}
              </div>
              <span class="clip muted">{t.path}</span>
              <div class="wtline muted">
                <MessageSquare size={13} />
                <span class={t.activeCount > 1 ? 'warn' : ''}>{t.activeCount} 会话</span>
                <i />
                {!!t.ahead && <span class="good">↑{t.ahead}</span>}
                {!!t.behind && <span class="down">↓{t.behind}</span>}
                <span class={t.dirty || t.error ? 'warn' : ''}>
                  {t.error ? '不可用' : t.dirty ? t.dirty + ' 项改动' : '干净'}
                </span>
                <ArrowUpRight size={13} />
              </div>
            </button>
          ))}
          {!matches.length && <p class="empty">没有匹配的工作树</p>}
        </div>
        {!model.available && <div class="wtHint">会话索引不可用，仅显示可确认的当前会话。</div>}
      </section>
      {active && (
        <section class="wtDetails flexcol">
          <div class="wtbar">
            <Icon title="工作树列表" icon={ArrowLeft} onClick={() => inspect(false)} />
            <strong class="clip">{label(active)}</strong>
            <i />
            <span class="mono">{active.oid.slice(0, 8)}</span>
          </div>
          <div class="scroll">
            <div class="wtInfo">
              <div class="wtline">
                <FolderGit2 size={16} />
                <span class="path">{active.path}</span>
                <i />
                <Icon title="复制工作树路径" icon={Copy} onClick={() => copy(active.path)} />
              </div>
              <div class="wtSubject">{active.subject}</div>
              {active.up && (
                <div class="muted">
                  跟踪 {active.up} · 领先 {active.ahead || 0} · 落后 {active.behind || 0}
                </div>
              )}
              {active.error && <p class="warn">{active.error}</p>}
              {active.locked && <p class="muted">已锁定 · {active.reason || '未备注原因'}</p>}
              {!active.error && (
                <div class="buttons">
                  <button class="primary" disabled={busy} onClick={() => chat()}>
                    <Plus size={14} />
                    新建会话
                  </button>
                  <Icon
                    icon={Copy}
                    title="复制新会话链接"
                    disabled={busy}
                    onClick={() => chat(undefined, true)}
                  />
                  <button
                    title="仅切换 BranchKite 面板，不移动聊天"
                    disabled={busy || active.current}
                    onClick={() => open(active.path)}
                  >
                    {active.current ? '当前面板' : '在面板打开'}
                  </button>
                </div>
              )}
              {!active.current && !active.error && <div class="muted">在面板打开不会移动当前聊天。</div>}
            </div>
            {link && (
              <div class="wtHint">
                <div class="wtline">
                  可手动复制以下内容
                  <i />
                  <Icon icon={X} title="关闭复制框" onClick={() => display('')} />
                </div>
                <input readOnly value={link} onFocus={(e) => e.target.select()} />
              </div>
            )}
            {active.activeCount > 1 && (
              <div class="wtHint">
                <TriangleAlert size={14} /> 此目录关联 {active.activeCount}{' '}
                个未归档会话。切换分支前请检查其他任务。
              </div>
            )}
            <div class="wtbar">
              <MessageSquare size={15} />
              <b>关联会话</b>
              <span class="count">{chats.length}</span>
              <i />
              <label class="muted">
                <input type="checkbox" checked={archive} onChange={() => archived(!archive)} />
                含归档
              </label>
            </div>
            {chats.map((c) => (
              <div class="wtChat" key={c.id}>
                <div class="wtline">
                  <b class="clip" title={c.title}>
                    {c.title}
                  </b>
                  <i />
                  {c.current && <small class="good">当前会话</small>}
                  {c.archived && <small>已归档</small>}
                  {c.id && (
                    <Icon icon={Copy} title="复制会话链接" disabled={busy} onClick={() => chat(c.id, true)} />
                  )}
                  {!c.current && c.id && (
                    <Icon icon={ExternalLink} title="打开会话" disabled={busy} onClick={() => chat(c.id)} />
                  )}
                </div>
                <div class="wtline muted">
                  <span class="mono">{c.id?.slice(0, 8)}</span>
                  <span class="clip">{c.subdir}</span>
                  <i />
                  {c.updated > 0 && <span>{when(c.updated)}</span>}
                </div>
              </div>
            ))}
            {!chats.length && (
              <div class="wtInfo muted">{model.available ? '未找到关联会话' : '暂时无法读取会话索引'}</div>
            )}
            {!!active.dirty && (
              <>
                <div class="wtbar">
                  <b>本地改动</b>
                  <small>{active.dirty}</small>
                </div>
                {active.files.map((f) => (
                  <div key={f.path} class="wtFile clip" title={f.path}>
                    <code>{f.xy}</code> {f.path}
                  </div>
                ))}
                {active.dirty > 20 && <div class="wtInfo muted">仅列前 20 项</div>}
              </>
            )}
          </div>
          {!active.main && !active.error && (
            <div class="wtFoot">
              <div class="buttons">
                <button
                  disabled={busy}
                  onClick={() =>
                    request({ action: active.locked ? 'unlock' : 'lock', path: active.path, oid: active.oid })
                  }
                >
                  {active.locked ? <LockOpen size={14} /> : <Lock size={14} />}
                  {active.locked ? '解锁' : '锁定'}
                </button>
                <i />
                <button
                  class="wtDanger"
                  disabled={busy || !!active.blocked}
                  onClick={() => request({ action: 'remove', path: active.path, oid: active.oid })}
                >
                  <Trash2 size={14} />
                  移除工作树
                </button>
              </div>
              {active.blocked && <div class="muted">{active.blocked}</div>}
            </div>
          )}
        </section>
      )}
      {dialog && <Form {...{ dialog, repo, busy }} close={() => show(null)} submit={request} />}
    </div>
  )
}

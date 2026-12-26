import { tr, locale } from './i18n.js'
import { useState, useEffect } from 'preact/hooks'
import { RefreshCw, GitBranch, Cloud, History } from 'lucide-preact'
import { Icon, when } from './views.jsx'

function useRead(call, op, data, deps) {
  const [out, set] = useState()
  useEffect(() => {
    let live = true
    set(null)
    call('flow.' + op, data).then(
      (result) => {
        if (live) set(result)
      },
      (e) => {
        if (live) set({ error: e.message })
      },
    )
    return () => (live = false)
  }, deps)
  return out
}
export function BranchBrowser({ repo, call, busy, prepare, act }) {
  const [remote, select] = useState(repo.remotes[0] || ''),
    [q, search] = useState(''),
    [rev, bump] = useState(0),
    [only, filter] = useState(false),
    [sort, order] = useState('name')
  const data = useRead(call, remote ? 'discover' : 'local', { remote }, [remote, rev])
  const known = new Map(repo.refs.map((r) => [r.ref, r]))
  const locals = new Set(repo.refs.filter((x) => !x.remote).map((x) => x.name))
  const items = (remote ? data?.list || [] : repo.refs.filter((x) => !x.remote))
    .map((row) => {
      const ref = remote ? 'refs/remotes/' + remote + '/' + row.name : row.ref
      const saved = known.get(ref)
      return { ...row, ref, saved, latest: saved?.oid === row.oid }
    })
    .filter(
      (x) =>
        (!remote || !only || !x.latest) &&
        [x.name, x.saved?.author, x.oid].join(' ').toLowerCase().includes(q.trim().toLowerCase()),
    )
    .sort((a, b) =>
      sort === 'at'
        ? (b.saved?.at || 0) - (a.saved?.at || 0)
        : sort === 'author'
          ? (a.saved?.author || '').localeCompare(b.saved?.author || '')
          : a.name.localeCompare(b.name),
    )
  const [limit, more] = useState(100)
  return (
    <>
      <div class="flowline">
        <select aria-label={tr("远程仓库")} value={remote} onChange={(e) => select(e.target.value)}>
          <option value="">{tr('本地分支')}</option>
          {repo.remotes.map((r) => (
            <option value={r}>{r}</option>
          ))}
        </select>
        <select aria-label={tr("排列分支")} value={sort} onChange={(e) => order(e.target.value)}>
          <option value="name">{tr('分支名称')}</option>
          <option value="at">{tr('最近提交')}</option>
          <option value="author">{tr('提交作者')}</option>
        </select>
        {remote && <Icon title={tr("重新查询服务器")} icon={RefreshCw} onClick={() => bump(rev + 1)} />}
      </div>
      <div class="flowline">
        <input placeholder={tr("分支、作者或提交编号")} value={q} onInput={(e) => search(e.target.value)} />
      </div>
      <div class="flowline muted">
        {remote ? (
          <label>
            <input type="checkbox" checked={only} onChange={() => filter(!only)} />{tr(' 仅未抓取或有更新')}
          </label>
        ) : (
          tr('本地分支')
        )}
        <i />
        {items.length}{tr(' 项')}
      </div>
      {remote && !data && <p class="pads">{tr('正在查询服务器…')}</p>}
      {data?.error && <div class="failure">{data.error}</div>}
      {items.slice(0, limit).map(({ ref, oid, name, saved, latest }) => {
        const IconType = remote ? Cloud : GitBranch
        const params = { oid, name, remote }
        return (
          <div class="navrow" key={ref}>
            <IconType size={15} />
            <div class="navdesc">
              <b>{name}</b>
              <small>
                {oid.slice(0, 8)} ·{' '}
                {latest
                  ? [
                      saved.author,
                      when(saved.at),
                      saved.occupied ? (ref === repo.current ? tr('当前') : tr('工作树占用')) : '',
                      saved.up ? '↑' + saved.ahead + ' ↓' + saved.behind : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : saved
                    ? tr('服务器已变化')
                    : tr('未抓取')}
              </small>
            </div>
            {remote && !latest && (
              <button class="link" disabled={busy} onClick={() => prepare('download', params)}>
                {tr('抓取')}
              </button>
            )}
            {remote && !locals.has(name) && (
              <button class="link" disabled={busy} onClick={() => prepare('downloadSwitch', params)}>
                {latest ? tr('检出') : tr('抓取并检出')}
              </button>
            )}
            {remote && locals.has(name) && <small class="muted">{tr('已有本地')}</small>}
            {!remote && ref !== repo.current && !saved.occupied && (
              <button class="link" disabled={busy} onClick={() => act('switch', saved)}>
                {tr('检出')}
              </button>
            )}
          </div>
        )
      })}
      {items.length > limit && (
        <button class="link pads" onClick={() => more(limit + 100)}>
          {tr('显示更多')}
        </button>
      )}
    </>
  )
}
export function Recovery({ repo, call, busy, prepare }) {
  const data = useRead(call, 'recovery', {}, [repo])
  const [q, search] = useState(''),
    [item, select] = useState(),
    [name, write] = useState('')
  return (
    <>
      <div class="flowline">
        <input placeholder={tr("搜索恢复点或 HEAD 日志")} value={q} onInput={(e) => search(e.target.value)} />
      </div>
      <div class="flowline">
        <span class="muted">{tr('撤销后保留暂存内容')}</span>
        <i />
        <button disabled={busy} class="link" onClick={() => prepare('undo')}>
          {tr('撤销上次提交…')}
        </button>
      </div>
      {!data ? (
        <p class="pads">{tr('读取中…')}</p>
      ) : data.error ? (
        <p class="failure">{data.error}</p>
      ) : (
        data.list
          .filter((x) => [x.title, x.oid, x.ref, x.name].join(' ').toLowerCase().includes(q.toLowerCase()))
          .map((x) => (
            <div>
              <div class="navrow">
                <History size={14} />
                <div class="navdesc">
                  <b>{x.name ? tr('恢复点 · ') + x.name : x.title}</b>
                  <small>
                    {x.oid.slice(0, 9)} · {x.name ? new Date(x.at).toLocaleString(locale()) + ' · ' + x.title : x.ref}
                  </small>
                </div>
                <button
                  class="link"
                  disabled={busy}
                  onClick={() => {
                    select(item === x ? null : x)
                    write(x.name || 'restore/' + x.oid.slice(0, 8))
                  }}
                >
                  {tr('恢复为分支')}
                </button>
              </div>
              {item === x && (
                <div class="flowline">
                  <input value={name} placeholder={tr("新分支名称")} onInput={(e) => write(e.target.value)} />
                  <button
                    class="link"
                    disabled={busy || !name.trim()}
                    onClick={() => prepare('recover', { oid: x.oid, name: name.trim() })}
                  >
                    {tr('预览恢复')}
                  </button>
                </div>
              )}
            </div>
          ))
      )}
    </>
  )
}
export function Delta({ repo, call, open }) {
  const data = useRead(
    call,
    'summary',
    {
      hint: {
        oid: repo.oid,
        untracked: repo.changes.filter((x) => x.xy === '??').length,
        conflict: !!repo.conflicts?.length,
        dirty: repo.changes.length,
      },
    },
    [repo],
  )
  if (!data || data.error || data.unavailable) return null
  return (
    <button class="delta" aria-label={tr("查看已跟踪文件行数统计")} title={tr("查看已跟踪文件行数统计")} onClick={open}>
      <span class="good">+{data.plus}</span>
      <span class="minus">−{data.minus}</span>
    </button>
  )
}
export function Stats({ repo, call }) {
  const data = useRead(
    call,
    'summary',
    {
      hint: {
        oid: repo.oid,
        untracked: repo.changes.filter((x) => x.xy === '??').length,
        conflict: !!repo.conflicts?.length,
        dirty: repo.changes.length,
      },
    },
    [repo],
  )
  return !data ? (
    <p class="pads">{tr('计算中…')}</p>
  ) : data.error ? (
    <p class="failure">{data.error}</p>
  ) : (
    <>
      <div class="flowline">
        {tr('工作区与 HEAD · ')}{data.binary}{tr(' 个二进制文件 · 未计入 ')}{data.untracked}{tr(' 个未跟踪文件')}
      </div>
      {data.files?.map((x) => (
        <div class="navrow">
          <div class="navdesc">{x.path}</div>
          <span class="good">+{x.a}</span>
          <span class="minus">−{x.b}</span>
        </div>
      ))}
    </>
  )
}

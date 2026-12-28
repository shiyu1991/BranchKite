import { tr } from './i18n.js'
import { useState, useEffect, useLayoutEffect, useRef } from 'preact/hooks'
import {
  GitBranch,
  GitMerge,
  GitCompareArrows,
  GitFork,
  History,
  Star,
  ArrowUp,
  ArrowDown,
  Plus,
  Trash2,
  Pencil,
  FolderTree,
  Check,
  ChevronRight,
  Search,
  X,
  CloudDownload,
  Link,
} from 'lucide-preact'

export const names = {
  cherryPick: '拣选提交',
  revert: '还原提交',
  rename: '重命名分支',
  worktree: '新建工作树',
  track: '设置跟踪分支',
  delete: '删除本地分支',
  push: '推送',
  merge: '合并',
  rebase: '变基',
  update: '快进更新',
  updateBranch: '更新',
  switchUpdate: '检出并更新',
  switchRebase: '检出并变基',
}
export function actions(repo, r, stars, syncing = false) {
  const active = r.ref === repo.current,
    taken = !active && r.occupied,
    other = !active
  const pending = !!repo.operation ? tr('请先结束当前 Git 操作') : ''
  const occupied = taken ? tr('其他工作树正在使用该分支') : ''
  const clean = pending || (!repo.current ? tr('请先检出本地分支') : repo.changes.length ? tr('请先清理工作区') : '')
  const tracked = !r.up || r.gone || !r.up.startsWith('refs/remotes/') ? tr('需要有效的远程上游') : ''
  const upstream = r.upstream && r.upstream.remote + '/' + r.upstream.branch
  const unavailable = pending || occupied || (syncing ? tr('抓取中…') : '')
  const list = []
  const add = (icon, title, id, why = '', group = false) => list.push({ icon, title, id, why, group })
  if (taken) add(FolderTree, tr('定位占用的工作树'), 'locate')
  if (other) add(GitBranch, tr('检出'), 'switch', pending || occupied)
  add(Plus, tr('从 ‘{0}’ 新建分支…', r.name), 'create', pending)
  if (other && !r.remote) {
    add(GitFork, tr('检出并变基到 ‘{0}’', repo.label), 'switchRebase',
      occupied || clean || (['main', 'master'].includes(r.name) ? tr('主分支禁止变基') : ''))
    add(ArrowDown, tr('检出并更新'), 'switchUpdate',
      unavailable || clean || (!upstream ? tr('需要有效的远程上游') : ''))
  }
  if (other) add(GitCompareArrows, tr('与 {0} 比较', repo.label), 'compare', repo.oid ? '' : tr('没有当前提交'), true)
  add(GitCompareArrows, tr('显示与工作树的差异'), 'working', '', active)
  if (other) {
    add(
      GitFork,
      tr('将 ‘{0}’ 变基到 ‘{1}’', repo.label, r.name),
      'rebase',
      clean || (['main', 'master'].includes(repo.label) ? tr('主分支禁止变基') : ''),
      true,
    )
    add(GitMerge, tr('将 ‘{0}’ 合并到 ‘{1}’ 中', r.name, repo.label), 'merge', clean)
  }
  add(FolderTree, tr('从 ‘{0}’ 新建工作树…', r.name), 'worktree', pending, true)
  if (!r.remote) {
    // Local ahead/behind counts can be stale until this action contacts the upstream.
    add(ArrowDown, tr('更新'), active ? 'pull' : 'updateBranch',
      unavailable || (other && !upstream ? tr('需要有效的远程上游') : ''), true)
    add(
      ArrowUp,
      tr('推送…'),
      'push',
      active
        ? pending
        : pending || occupied || tracked || (r.behind ? tr('远程有更新') : !r.ahead ? tr('没有待推送的提交') : ''),
    )
    add(
      Link,
      upstream ? tr('跟踪的分支 ‘{0}’', upstream) : tr('设置跟踪分支…'),
      'track',
      pending || occupied || (!repo.refs.some((x) => x.remote) ? tr('没有远程分支') : ''),
    )
    add(Pencil, tr('重命名…'), 'rename', pending || occupied, true)
    if (other)
      add(
        Trash2,
        tr('删除本地分支…'),
        'delete',
        pending || occupied || (['main', 'master'].includes(r.name) ? tr('主分支受保护') : ''),
      )
  }
  add(History, tr('查看提交历史'), 'history')
  add(Star, stars.includes(r.ref) ? tr('取消收藏') : tr('收藏分支'), 'star')
  return list
}

export function BranchMenu({ repo, menu, stars, act, close, syncing }) {
  const el = useRef()
  const r = menu.row
  const items = actions(repo, r, stars, syncing)
  useLayoutEffect(() => {
    const node = el.current
    const place = () => {
      node.style.left = Math.max(5, Math.min(menu.x, innerWidth - node.offsetWidth - 5)) + 'px'
      node.style.top = Math.max(5, Math.min(menu.y, innerHeight - node.offsetHeight - 5)) + 'px'
    }
    place()
    node.querySelector('.menuaction:enabled')?.focus()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [menu])
  return (
    <div
      ref={el}
      class="menu branchmenu"
      role="menu"
      onKeyDown={(e) => {
        const items = [...el.current.querySelectorAll('button:enabled')]
        if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
          e.preventDefault()
          items[
            (items.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1) + items.length) %
              items.length
          ]?.focus()
        }
        if (e.key === 'Escape') close()
      }}
    >
      <div class="menuhead">
        <b class="clip" title={r.name}>
          {r.name}
        </b>
        <small>{r.remote ? tr('远程') : r.ref === repo.current ? tr('当前') : tr('本地')}</small>
        {items.filter(({ id }) => id === 'history' || id === 'star').map(({ icon: I, title, id }) => (
          <button key={id} role="menuitem" aria-label={title} title={title} onClick={() => act(id, r)}>
            <I size={14} fill={id === 'star' && stars.includes(r.ref) ? 'currentColor' : 'none'} />
          </button>
        ))}
      </div>
      {items.filter(({ id }) => id !== 'history' && id !== 'star').map(({ icon: I, title, id, why, group }) => (
        <div title={why || title} key={id} class={group ? 'menuGroup' : ''}>
          <button
            role="menuitem"
            disabled={!!why}
            class={'menuaction' + (id === 'delete' ? ' danger' : '')}
            aria-haspopup={id === 'track' ? 'dialog' : undefined}
            onClick={() => act(id, r)}
          >
            <I size={15} />
            <span class="clip">{title}</span>
            {id === 'track' && <ChevronRight size={14} />}
          </button>
        </div>
      ))}
    </div>
  )
}
export function Quick({ repo, stars, act, openMenu, close, discover, fetchNow, history, loading }) {
  const [q, set] = useState('')
  const [fold, setFold] = useState([])
  const input = useRef()
  useEffect(() => input.current?.focus(), [])
  const term = q.trim().toLowerCase()
  const local = repo.refs.filter((r) => !r.remote),
    remote = repo.refs.filter((r) => r.remote)
  const current = local.find((r) => r.ref === repo.current)
  const groups = [
    [tr('最近'), repo.recent.map((n) => local.find((r) => r.name === n)).filter(Boolean)],
    [tr('收藏'), repo.refs.filter((r) => stars.includes(r.ref))],
    [tr('本地'), local],
    [tr('远程'), remote],
  ]
  const matches = (s) => s.toLowerCase().includes(term)
  const commands = current
    ? actions(repo, current, stars, loading).filter(
        (a) => !a.why && matches(a.title) && (term || ['create', 'worktree'].includes(a.id)),
      )
    : []
  const hit = repo.refs.find((r) => matches(r.name))
  function run(r) {
    close()
    if (r.ref === repo.current) history(r)
    else act('switch', r)
  }
  return (
    <div
      class="mask"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section role="dialog" aria-label={tr("快速切换分支")} class="quick col">
        <div class="tools">
          <label class="search">
            <Search size={15} />
            <input
              ref={input}
              placeholder={tr("搜索分支和操作")}
              value={q}
              onInput={(e) => set(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && term) {
                  if (hit) run(hit)
                  else if (commands.length) {
                    close()
                    act(commands[0].id, current)
                  }
                }
              }}
            />
          </label>
          <button disabled={loading || !repo.remotes.length} class="icon" title={tr("抓取远程")} onClick={fetchNow}>
            <CloudDownload size={16} />
          </button>
          <button title={tr("关闭")} class="icon" onClick={close}>
            <X size={15} />
          </button>
        </div>
        <div class="scroll">
          {!!repo.remotes.length && (
            <button
              class="cmd"
              disabled={loading}
              onClick={() => {
                close()
                discover()
              }}
            >
              <CloudDownload size={15} />
              {tr('查看服务器全部分支…')}
            </button>
          )}
          {commands.map(({ icon: I, title, id }) => (
            <button
              class="cmd"
              onClick={() => {
                close()
                act(id, current)
              }}
            >
              <I size={15} />
              {title}
            </button>
          ))}
          {term && !commands.length && !hit && <p class="empty">{tr('没有匹配的分支或操作')}</p>}
          {groups.map(([label, all], i) => {
            if (term && i < 2) return null
            const rows = all.filter((r) => matches(r.name))
            if (!rows.length) return null
            const hidden = !term && fold.includes(label)
            return (
              <div key={label}>
                <button
                  class="caption"
                  aria-expanded={!hidden}
                  onClick={() => setFold(hidden ? fold.filter((n) => n !== label) : [...fold, label])}
                >
                  <ChevronRight size={14} style={{ transform: hidden ? '' : 'rotate(90deg)' }} />
                  {label} <small>{rows.length}</small>
                </button>
                {!hidden &&
                  rows.map((r) => (
                    <div
                      class="line qrow"
                      key={r.ref}
                      onContextMenu={(e) => {
                        close()
                        openMenu(e, r)
                      }}
                    >
                      <button class="qname" title={r.name} onClick={() => run(r)}>
                        {r.ref === repo.current ? (
                          <Check size={15} class="good" />
                        ) : stars.includes(r.ref) ? (
                          <Star size={14} class="warn" />
                        ) : (
                          <GitBranch size={14} />
                        )}
                        <span class="clip">{r.name}</span>
                        <span class="spacer" />
                        {!!r.ahead && <small class="good">↑{r.ahead}</small>}
                        {!!r.behind && <small class="down">↓{r.behind}</small>}
                        {r.up && (
                          <small class="clip muted">{r.up.replace(/^refs\/(heads|remotes)\//, '')}</small>
                        )}
                      </button>
                      <button
                        class="icon"
                        title={tr('操作 ') + r.name}
                        onClick={(e) => {
                          close()
                          openMenu(e, r)
                        }}
                      >
                        <ChevronRight size={15} />
                      </button>
                    </div>
                  ))}
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}

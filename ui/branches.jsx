import { useState, useEffect, useRef } from 'preact/hooks'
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
}
export function actions(repo, r, stars) {
  const active = r.ref === repo.current,
    taken = !active && r.occupied,
    other = !active
  const pending = !!repo.operation ? '请先结束当前 Git 操作' : ''
  const occupied = taken ? '其他工作树正在使用该分支' : ''
  const clean = pending || (!repo.current ? '请先检出本地分支' : repo.changes.length ? '请先清理工作区' : '')
  const tracked = !r.up || r.gone || !r.up.startsWith('refs/remotes/') ? '需要有效的远程上游' : ''
  const list = []
  const add = (icon, title, id, why = '') => list.push({ icon, title, id, why })
  if (taken) add(FolderTree, '定位占用的工作树', 'locate')
  if (other) add(GitBranch, '检出', 'switch', pending || occupied)
  add(Plus, '从此处新建分支', 'create', pending)
  add(FolderTree, '从此处新建工作树', 'worktree', pending)
  if (other) add(GitCompareArrows, '与 ' + repo.label + ' 比较', 'compare', repo.oid ? '' : '没有当前提交')
  add(GitCompareArrows, '显示与工作树的差异', 'working')
  add(History, '查看提交历史', 'history')
  if (other) {
    add(GitMerge, '合并到 ' + repo.label, 'merge', clean)
    add(
      GitFork,
      '将 ' + repo.label + ' 变基到此处',
      'rebase',
      clean || (['main', 'master'].includes(repo.label) ? '主分支禁止变基' : ''),
    )
  }
  if (!r.remote) {
    add(
      ArrowDown,
      '快进更新',
      'update',
      pending ||
        occupied ||
        tracked ||
        (active && clean) ||
        (!r.behind ? '没有待更新的提交' : r.ahead ? '分支已分叉' : ''),
    )
    add(
      ArrowUp,
      '推送…',
      'push',
      active
        ? pending
        : pending || occupied || tracked || (r.behind ? '远程有更新' : !r.ahead ? '没有待推送的提交' : ''),
    )
    add(
      Link,
      '设置跟踪分支…',
      'track',
      pending || occupied || (!repo.refs.some((x) => x.remote) ? '没有远程分支' : ''),
    )
    add(Pencil, '重命名…', 'rename', pending || occupied)
    if (other)
      add(
        Trash2,
        '删除本地分支…',
        'delete',
        pending || occupied || (['main', 'master'].includes(r.name) ? '主分支受保护' : ''),
      )
  }
  add(Star, stars.includes(r.ref) ? '取消收藏' : '收藏分支', 'star')
  return list
}

export function BranchMenu({ repo, menu, stars, act, close }) {
  const el = useRef()
  useEffect(() => {
    el.current?.querySelector('button:enabled')?.focus()
  }, [])
  const r = menu.row
  return (
    <div
      ref={el}
      class="menu branchmenu"
      role="menu"
      style={{ left: menu.x, top: menu.y }}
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
        <small>{r.remote ? '远程' : r.ref === repo.current ? '当前' : '本地'}</small>
      </div>
      {actions(repo, r, stars).map(({ icon: I, title, id, why }) => (
        <div title={why || title} key={id}>
          <button
            role="menuitem"
            disabled={!!why}
            class={id === 'delete' ? 'danger' : ''}
            onClick={() => act(id, r)}
          >
            <I size={15} />
            <span class="clip">{title}</span>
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
    ['最近', repo.recent.map((n) => local.find((r) => r.name === n)).filter(Boolean)],
    ['收藏', repo.refs.filter((r) => stars.includes(r.ref))],
    ['本地', local],
    ['远程', remote],
  ]
  const matches = (s) => s.toLowerCase().includes(term)
  const commands = current
    ? actions(repo, current, stars).filter(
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
      <section role="dialog" aria-label="快速切换分支" class="quick col">
        <div class="tools">
          <label class="search">
            <Search size={15} />
            <input
              ref={input}
              placeholder="搜索分支和操作"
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
          <button disabled={loading || !repo.remotes.length} class="icon" title="抓取远程" onClick={fetchNow}>
            <CloudDownload size={16} />
          </button>
          <button title="关闭" class="icon" onClick={close}>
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
              查看服务器全部分支…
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
          {term && !commands.length && !hit && <p class="empty">没有匹配的分支或操作</p>}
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
                        title={'操作 ' + r.name}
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

import { Association } from './team.jsx'
import { RichDiff } from './diff.jsx'
import { useMemo, useState, useEffect, useRef } from 'preact/hooks'
import {
  GitBranch,
  ChevronRight,
  ChevronDown,
  Folder,
  FolderOpen,
  Star,
  Search,
  MoreHorizontal,
  History,
  Check,
  Monitor,
  Cloud,
  GitCompareArrows,
  GitCommitHorizontal,
  Plus,
  X,
  FolderTree,
  ArrowUp,
  ArrowDown,
  Layers,
  ArrowLeft,
} from 'lucide-preact'

export function Icon({ icon: Glyph, title, active = false, ...props }) {
  return (
    <button
      type="button"
      aria-label={title}
      title={title}
      class={'icon' + (active ? ' active' : '')}
      {...props}
    >
      <Glyph size={16} />
    </button>
  )
}
export const when = (ts) => {
  const d = new Date(ts * 1000),
    diff = Date.now() / 1000 - ts
  if (diff < 60) return '刚刚'
  if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前'
  if (diff < 86400) return Math.floor(diff / 3600) + ' 小时前'
  if (diff < 604800) return Math.floor(diff / 86400) + ' 天前'
  return d.toLocaleDateString('zh-CN')
}
export function Sync({ row, detail = false }) {
  if (!row?.up) return detail ? <span class="muted">{row?.remote ? '远程分支' : '未设置上游'}</span> : null
  if (row.gone) return <span class="warn">上游已移除</span>
  return (
    <span
      class="sync"
      title={'相对 ' + row.up.replace('refs/remotes/', '') + ' 领先 ' + row.ahead + '，落后 ' + row.behind}
    >
      {(!!row.ahead || detail) && (
        <b class="up">
          <ArrowUp size={13} />
          {row.ahead}
        </b>
      )}
      {(!!row.behind || detail) && (
        <b class="down">
          <ArrowDown size={13} />
          {row.behind}
        </b>
      )}
    </span>
  )
}
function collect(rows, group, fold, flat, match) {
  const nodes = []
  function walk(items, prefix, depth) {
    const folders = new Map(),
      leaves = []
    for (const row of items) {
      const name = row.name.slice(prefix.length),
        slash = flat ? -1 : name.indexOf('/')
      if (slash < 0) {
        leaves.push({ row, label: name, depth })
        continue
      }
      const key = name.slice(0, slash)
      if (!folders.has(key)) folders.set(key, [])
      folders.get(key).push(row)
    }
    nodes.push(...leaves)
    for (const [key, sub] of folders) {
      const id = group + '/' + prefix + key
      const closed = fold.includes(id) && !match
      nodes.push({ id, depth, label: key, count: sub.length, closed })
      if (!closed) walk(sub, prefix + key + '/', depth + 1)
    }
  }
  walk(rows, '', 0)
  return nodes
}
export const toggle = (xs, id) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id])
export function BranchTree({
  hub,
  collaborate,
  repo,
  selected,
  onSelect,
  onAction,
  context,
  prefs,
  setPrefs,
  blocked,
  browsing = false,
}) {
  const [search, query] = useState(''),
    [mode, setMode] = useState('all'),
    [fold, collapse] = useState([])
  const { stars, flat } = prefs
  const box = useRef(),
    field = useRef()
  const match = search.trim().toLowerCase()
  const tree = useMemo(() => {
    const shown = repo.refs.filter(
      (r) =>
        (mode === 'all' ||
          (mode === 'stars' ? stars.includes(r.ref) : !r.remote && repo.recent.includes(r.name))) &&
        match.split(/\s+/).every((word) => r.name.toLowerCase().includes(word)),
    )
    const nodes = []
    for (const remote of [false, true]) {
      const group = remote ? 'remote' : 'local'
      const rows = shown.filter((r) => r.remote === remote)
      if (mode === 'recent') rows.sort((a, b) => repo.recent.indexOf(a.name) - repo.recent.indexOf(b.name))
      else
        rows.sort(
          (a, b) =>
            Number(b.ref === repo.current) - Number(a.ref === repo.current) ||
            Number(stars.includes(b.ref)) - Number(stars.includes(a.ref)) ||
            a.name.localeCompare(b.name, 'zh-CN', { numeric: true }),
        )
      if (!rows.length) continue
      const closed = fold.includes(group) && !match
      nodes.push({
        id: group,
        label: remote ? '远程分支' : '本地分支',
        depth: 0,
        root: true,
        count: rows.length,
        closed,
        remote,
      })
      if (!closed) nodes.push(...collect(rows, group, fold, flat || !!match || mode !== 'all', !!match))
    }
    return nodes
  }, [repo, search, mode, fold, flat, stars])
  const [start, scroll] = useState(0)
  useEffect(() => {
    if (browsing || (!match && mode === 'all')) return
    const rows = tree.filter((n) => n.row)
    if (rows.length && !rows.some((n) => n.row.ref === selected?.ref)) onSelect(rows[0].row)
  }, [tree])
  const first = Math.min(start, Math.max(0, tree.length - 75))
  useEffect(() => {
    scroll(0)
    box.current.scrollTop = 0
  }, [search, mode, flat, repo.root])
  useEffect(() => {
    function key(e) {
      if (
        ((e.ctrlKey && e.key === 'f') || e.key === '/') &&
        !e.target.closest('input,textarea') &&
        !document.querySelector('[role=dialog]')
      ) {
        e.preventDefault()
        field.current.focus()
        field.current.select()
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])
  function focus(i) {
    if (i < 0 || i >= tree.length) return
    const el = box.current
    if (i * 32 < el.scrollTop) el.scrollTop = i * 32
    if (i * 32 + 32 > el.scrollTop + el.clientHeight) el.scrollTop = (i + 1) * 32 - el.clientHeight
    scroll(Math.max(0, Math.floor(el.scrollTop / 32) - 12))
    requestAnimationFrame(() => el.querySelector('[data-idx="' + i + '"]')?.focus())
    if (!browsing && tree[i].row) onSelect(tree[i].row)
  }
  function key(e, n, i) {
    if (e.target !== e.currentTarget) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      focus(i + (e.key === 'ArrowDown' ? 1 : -1))
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (n.row) {
        onSelect(n.row)
        if (e.key === 'Enter' && !blocked && !browsing) onAction('switch', n.row)
      } else collapse(toggle(fold, n.id))
    }
  }
  return (
    <section class="branch-pane flexcol">
      <div class="tools">
        <label class="search">
          <Search size={15} />
          <input
            ref={field}
            value={search}
            onInput={(e) => query(e.target.value)}
            placeholder="搜索分支"
            onKeyDown={(e) => {
              if (e.key === 'Escape') query('')
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                focus(tree.findIndex((n) => n.row))
              }
              if (e.key === 'Enter' && match && !blocked) {
                const first = tree.find((n) => n.row)
                if (first) browsing ? onSelect(first.row) : onAction('switch', first.row)
              }
            }}
          />
          {search ? <Icon icon={X} title="清除" onClick={() => query('')} /> : <kbd>/</kbd>}
        </label>
        <Icon
          icon={Star}
          active={mode === 'stars'}
          title="只看收藏"
          onClick={() => setMode(mode === 'stars' ? 'all' : 'stars')}
        />
        <Icon
          icon={History}
          active={mode === 'recent'}
          title="最近切换"
          onClick={() => setMode(mode === 'recent' ? 'all' : 'recent')}
        />
        <Icon
          icon={FolderTree}
          active={!flat}
          title={flat ? '按目录分组' : '平铺分支'}
          onClick={() => setPrefs({ ...prefs, flat: !flat })}
        />
      </div>
      <div
        ref={box}
        class="tree scroll"
        role="tree"
        aria-label="分支列表"
        onScroll={(e) => scroll(Math.max(0, Math.floor(e.currentTarget.scrollTop / 32) - 12))}
      >
        <div style={{ height: tree.length * 32, position: 'relative' }}>
          {tree.slice(first, first + 75).map((n, idx) => {
            const i = idx + first,
              r = n.row,
              active = r?.ref === selected?.ref,
              current = r?.ref === repo.current
            const fav = r && stars.includes(r.ref),
              taken = r && !current && !!r.occupied
            const style = { top: i * 32, paddingLeft: (n.root ? 10 : 17) + Math.min(n.depth, 7) * 15 }
            const Mark = n.root ? (n.remote ? Cloud : Monitor) : n.closed ? Folder : FolderOpen
            const Caret = n.closed ? ChevronRight : ChevronDown
            return !r ? (
              <div
                role="treeitem"
                aria-expanded={!n.closed}
                tabIndex="0"
                key={n.id}
                class={'tree-row group' + (n.root ? ' root' : '')}
                style={style}
                onClick={() => collapse(toggle(fold, n.id))}
                onKeyDown={(e) => key(e, n, i)}
                data-idx={i}
              >
                <Caret size={14} />
                <Mark size={15} />
                <span class="clip">{n.label}</span>
                <small class="count">{n.count}</small>
              </div>
            ) : (
              <div
                role="treeitem"
                tabIndex="0"
                aria-selected={active}
                data-idx={i}
                data-branch={r.ref}
                key={r.ref}
                title={r.name + '\n' + r.subject + (taken ? '\n' + r.occupied : '')}
                class={'tree-row leaf' + (active ? ' selected' : '') + (current ? ' current' : '')}
                style={style}
                onClick={() => onSelect(r)}
                onKeyDown={(e) => key(e, n, i)}
                onDblClick={() => !browsing && !blocked && onAction('switch', r)}
                onContextMenu={(e) => context(e, r)}
              >
                <button
                  aria-label={(fav ? '取消收藏 ' : '收藏 ') + r.name}
                  class={'star' + (fav ? ' on' : '')}
                  onClick={(e) => {
                    e.stopPropagation()
                    setPrefs({ ...prefs, stars: toggle(stars, r.ref) })
                  }}
                  onDblClick={(e) => e.stopPropagation()}
                >
                  <Star size={14} fill={fav ? 'currentColor' : 'none'} />
                </button>
                {current ? <Check class="good" size={16} /> : <GitBranch size={14} />}
                <span class="clip">{n.label}</span>
                {current && <span class="here">当前</span>}
                {taken && <span class="taken">其他工作树</span>}
                <span class="spacer" />
                {hub && <Association r={r} hub={hub} go={collaborate} />}
                <Sync row={r} />
                <button
                  class="more"
                  aria-label={r.name + ' 更多操作'}
                  onClick={(e) => context(e, r)}
                  onDblClick={(e) => e.stopPropagation()}
                >
                  <MoreHorizontal size={16} />
                </button>
              </div>
            )
          })}
        </div>
        {!tree.length && (
          <div class="empty">
            {match
              ? '没有匹配的分支'
              : mode === 'recent'
                ? '暂时没有最近切换记录'
                : mode === 'stars'
                  ? '点击分支前的星标即可收藏'
                  : '暂无分支，请先创建提交或抓取远程分支'}
          </div>
        )}
      </div>
    </section>
  )
}
export function Details({ row, repo, onAction, busy }) {
  if (!row) return null
  const current = repo.current === row.ref,
    other = !current && row.occupied
  return (
    <div class="detail">
      <div class="line">
        <GitBranch size={15} />
        <strong class="clip" title={row.name}>
          {row.name}
        </strong>
        <span class="spacer" />
        <span class="mono faint">{row.oid.slice(0, 8)}</span>
      </div>
      <div class="clip subject" title={row.subject}>
        {row.subject}
      </div>
      <div class="line faint">
        <span class="clip">
          {row.author} · {when(row.at)}
        </span>
        <span class="spacer" />
        {row.up && (
          <span class="clip" title={row.up}>
            ↔ {row.up.replace(/^refs\/(remotes|heads)\//, '')}
          </span>
        )}
      </div>
      {other && <div class="warn path">已在 {row.occupied} 检出</div>}
      <div class="buttons">
        <button
          class="primary"
          disabled={busy || !!other || current || !!repo.operation}
          onClick={() => onAction('switch', row)}
        >
          {current ? '当前分支' : row.remote ? '检出到本地' : '检出'}
        </button>
        <button disabled={busy || !repo.oid || current} onClick={() => onAction('compare', row)}>
          <GitCompareArrows size={15} />
          比较
        </button>
        <button disabled={busy || !!repo.operation} onClick={() => onAction('create', row)}>
          <Plus size={15} />
          新建
        </button>
        <Icon icon={History} title="此分支的历史" onClick={() => onAction('history', row)} />
      </div>
    </div>
  )
}

const colors = ['var(--blue)', 'var(--green)', 'var(--purple)', 'var(--amber)', 'var(--teal)', 'var(--pink)']
export function layout(list) {
  const lanes = [],
    palette = new Map()
  let color = 0
  return list.map((c) => {
    const tip = !palette.has(c.oid)
    if (tip) {
      lanes.push(c.oid)
      palette.set(c.oid, color++ % colors.length)
    }
    const col = lanes.indexOf(c.oid),
      before = lanes.slice(),
      paint = palette.get(c.oid)
    lanes.splice(col, 1)
    let insert = col
    for (const [i, p] of c.parents.entries())
      if (!palette.has(p)) {
        lanes.splice(insert++, 0, p)
        palette.set(p, i === 0 ? paint : color++ % colors.length)
      }
    const positions = new Map(lanes.map((id, i) => [id, i]))
    const edges = before
      .slice(0, 10)
      .flatMap((id, i) =>
        (i === col ? c.parents : [id]).map((dest, n) => [
          i,
          positions.get(dest),
          n ? palette.get(dest) : palette.get(id),
        ]),
      )
    palette.delete(c.oid)
    return { col, paint, edges, tip, root: !c.parents.length, count: Math.max(before.length, lanes.length) }
  })
}
export function Graph({ node, width }) {
  const x = (col) => 9 + col * 12
  return (
    <svg
      width={width}
      viewBox={'0 0 ' + width + ' 54'}
      preserveAspectRatio="none"
      height="54"
      aria-hidden="true"
      class="graph"
    >
      {node.root && !node.tip && (
        <path d={'M' + x(node.col) + ' 0V27'} stroke={colors[node.paint]} strokeWidth="1.7" />
      )}
      {node.edges.map(([a, b, paint]) => (
        <path
          d={
            'M' +
            x(a) +
            (node.tip && a === node.col ? ' 27 C' : ' 0V27 C') +
            x(a) +
            ' 44 ' +
            x(b) +
            ' 37 ' +
            x(b) +
            ' 54'
          }
          fill="none"
          stroke={colors[paint]}
          strokeWidth="1.7"
        />
      ))}
      <circle
        cx={x(node.col)}
        cy="27"
        r="4"
        stroke="var(--surface)"
        strokeWidth="1.5"
        fill={colors[node.paint]}
      />
    </svg>
  )
}
export function HistoryList({ model, select, more, reset }) {
  const graph = useMemo(() => layout(model.list), [model.list])
  const width = Math.min(102, Math.max(1, ...graph.map((g) => g.count)) * 12 + 9)
  return (
    <section class="flexcol log">
      <div class="subhead">
        <GitCommitHorizontal size={16} />
        <strong class="clip">{model.title}</strong>
        <span class="spacer" />
        {model.ref && (
          <button class="link" onClick={reset}>
            所有分支
          </button>
        )}
      </div>
      <div class="scroll">
        {model.list.map((c, i) => (
          <button key={c.oid} class="commit" title={c.subject + '\n' + c.labels} onClick={() => select(c)}>
            <Graph node={graph[i]} width={width} />
            <span class="commit-text">
              <span class="line">
                <span class="clip">{c.subject}</span>
                {c.labels && <small class="ref clip">{c.labels.replace('HEAD -> ', '')}</small>}
              </span>
              <span class="line faint">
                <span class="mono">{c.oid.slice(0, 7)}</span>
                <span class="clip">{c.author}</span>
                <span class="spacer" />
                {when(c.at)}
              </span>
            </span>
          </button>
        ))}
        {!model.list.length && <div class="empty">还没有提交</div>}
        {model.more && model.limit < 1500 && (
          <button class="load link" onClick={more}>
            加载更多提交
          </button>
        )}
      </div>
    </section>
  )
}
export function Files({ model, show, back }) {
  const work = model.type === 'changes'
  return (
    <section class="flexcol">
      <div class="subhead">
        {!work ? <Icon icon={ArrowLeft} title="返回" onClick={back} /> : <Layers size={16} />}
        <strong class="clip" title={model.title}>
          {model.title}
        </strong>
        <span class="count">{model.files.length}</span>
      </div>
      {model.pair && model.left !== undefined && (
        <div class="compare">
          当前分支独有 {model.left} 个提交 · 目标独有 {model.right} 个提交
        </div>
      )}
      <div class="scroll">
        {model.files.map((f) => {
          const newFile = f.xy === '??',
            staged = work && !newFile && f.xy[0] !== ' ',
            both = staged && f.xy[1] !== ' '
          return (
            <div class="file" key={f.path}>
              <button disabled={newFile} title={f.path} onClick={() => show(f, staged && !both)}>
                <span class={'mono flag ' + (f.xy.includes('D') ? 'del' : '')}>{f.xy}</span>
                <span class="clip">{f.path}</span>
              </button>
              {newFile ? (
                <small>未跟踪</small>
              ) : both ? (
                <button class="link" onClick={() => show(f, true)}>
                  已暂存
                </button>
              ) : (
                work && <small>{staged ? '已暂存' : '未暂存'}</small>
              )}
            </div>
          )
        })}
        {!model.files.length && (
          <div class="empty">
            <Check size={24} />
            {work ? '工作区干净' : '文件内容一致'}
          </div>
        )}
      </div>
    </section>
  )
}
export function Patch({ model, back, blame, call }) {
  return (
    <section class="flexcol">
      <div class="subhead">
        <Icon icon={ArrowLeft} title="返回" onClick={back} />
        <strong title={model.path} class="clip">
          {model.path}
        </strong>
        <span class="spacer" />
        {model.canBlame && (
          <button class="link" onClick={blame}>
            {model.blame ? '查看差异' : '逐行归属'}
          </button>
        )}
      </div>
      {!model.blame ? (
        <RichDiff model={model} call={call} />
      ) : (
        <div class="patch scroll">
          {model.text ? (
            model.text.split('\n').map((line, i) => (
              <div
                key={i}
                class={
                  model.blame
                    ? ''
                    : line.startsWith('+')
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
            <div class="empty">暂无文本差异</div>
          )}
          {model.shortened && <div class="warn">内容过长，仅显示前一部分。</div>}
        </div>
      )}
    </section>
  )
}

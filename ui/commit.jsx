import { useState, useEffect, useRef } from 'preact/hooks'
import {
  FileText,
  ChevronDown,
  ChevronRight,
  Archive,
  Undo2,
  Plus,
  Minus,
  ArchiveRestore,
  Check,
  GitBranch,
  AlignLeft,
  Columns2,
  Sparkles,
  X,
  RefreshCw,
} from 'lucide-preact'
import { Icon } from './views.jsx'
import { useLists, ListDialog } from './lists.jsx'

const titles = {
  ai: '生成草稿',
  commit: '提交',
  stage: '暂存',
  unstage: '取消暂存',
  stash: '储藏',
  restore: '撤销改动',
  applyStash: '恢复最近储藏',
}
const stagedFile = (f) => ![' ', '?'].includes(f.xy[0])
const isNew = (f) => f.xy === '??'
function Box({ mixed, ...p }) {
  return (
    <input
      type="checkbox"
      ref={(el) => {
        if (el) el.indeterminate = !!mixed
      }}
      {...p}
    />
  )
}
function patchRows(text) {
  let hunk = -1,
    old = 0,
    next = 0
  return text.split('\n').map((line, i) => {
    const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line)
    if (m) {
      hunk = i
      old = +m[1]
      next = +m[2]
      return { line, i, hunk, kind: 'hunk' }
    }
    if (hunk < 0 || line.startsWith('\\') || !line) return { line, i, kind: 'meta' }
    return {
      line,
      i,
      hunk,
      kind: line[0] === '+' ? 'add' : line[0] === '-' ? 'del' : 'context',
      left: line[0] === '+' ? '' : old++,
      right: line[0] === '-' ? '' : next++,
    }
  })
}
function Diff({ preview, item, choose }) {
  const [split, setSplit] = useState(false)
  if (!preview) return <div class="empty">选择文件查看差异</div>
  if (preview.error) return <p class="failure">{preview.error}</p>
  const rows = patchRows(preview.text),
    edits = rows.filter((r) => ['del', 'add'].includes(r.kind)),
    ids = edits.map((r) => r.i)
  const selected = new Set(item ? item.lines || ids : [])
  const fields = new Map()
  for (const r of edits) {
    if (!fields.has(r.hunk)) fields.set(r.hunk, [])
    fields.get(r.hunk).push(r.i)
  }
  function box(numbers, title) {
    if (!preview.partial || !numbers?.length) return null
    const all = numbers.every((n) => selected.has(n))
    return (
      <Box
        aria-label={title}
        checked={all}
        mixed={!all && numbers.some((n) => selected.has(n))}
        onChange={() => {
          for (const n of numbers) all ? selected.delete(n) : selected.add(n)
          choose(
            !selected.size
              ? null
              : selected.size === ids.length
                ? {}
                : { hash: preview.hash, lines: [...selected] },
          )
        }}
      />
    )
  }
  function cell(r) {
    return r ? (
      <div key={r.i} class={'cline ' + r.kind}>
        {r.kind === 'hunk'
          ? box(fields.get(r.i), '选择代码块 ' + r.i)
          : fields.has(r.hunk) && ['del', 'add'].includes(r.kind)
            ? box([r.i], '选择差异行 ' + r.i)
            : null}
        {r.kind !== 'hunk' && (
          <span class="lineno">{split ? r.left || r.right : r.left + ' ' + r.right}</span>
        )}
        <code>{r.line}</code>
      </div>
    ) : (
      <div />
    )
  }
  const visible = rows.filter((r) => r.kind !== 'meta' || !edits.length || r.line.startsWith('\\'))
  const result = []
  for (let i = 0; i < visible.length; i++) {
    const row = visible[i]
    if (!split || row.kind === 'hunk' || row.kind === 'meta') {
      result.push(cell(row))
      continue
    }
    if (row.kind === 'context') {
      result.push(
        <div class="twocol">
          {cell({ ...row, right: '' })}
          {cell({ ...row, left: '' })}
        </div>,
      )
      continue
    }
    const l = [],
      r = []
    while (i < visible.length && visible[i].kind === 'del') l.push(visible[i++])
    while (i < visible.length && visible[i].kind === 'add') r.push(visible[i++])
    i--
    for (let k = 0; k < Math.max(l.length, r.length); k++)
      result.push(
        <div class="twocol">
          {cell(l[k])}
          {cell(r[k])}
        </div>,
      )
  }
  return (
    <>
      <div class="diffhead">
        <FileText size={14} />
        <strong class="clip" title={preview.path}>
          {preview.path}
        </strong>
        <i />
        <span class="good">+{edits.filter((r) => r.kind === 'add').length}</span>
        <span class="minus">−{edits.filter((r) => r.kind === 'del').length}</span>
        <Icon
          icon={split ? AlignLeft : Columns2}
          title={split ? '统一视图' : '并排视图'}
          onClick={() => setSplit(!split)}
        />
      </div>
      <div class="scroll codebody">
        {preview.text ? result : <div class="empty">没有文本差异</div>}
        {preview.shortened && <p>差异过长，当前仅预览部分内容。</p>}
      </div>
    </>
  )
}
export function CommitPane({ launch, repo, call, task, busy, reload, notify, push }) {
  const [style, setStyle] = useState('auto'),
    [history, setHistory] = useState([])
  const [chosen, set] = useState(new Map()),
    [focus, pick] = useState(''),
    [preview, display] = useState(null),
    [stage, staged] = useState(false)
  const [amend, amending] = useState(false),
    [plan, confirm] = useState(null),
    [ack, accept] = useState(false),
    [fold, collapse] = useState([])
  const key = 'gtb:commit:' + repo.root + ':' + repo.current
  const [msg, write] = useState(() => {
    try {
      return sessionStorage.getItem(key) || ''
    } catch {
      return ''
    }
  })
  const prev = useRef(''),
    dialog = useRef()
  const files = repo.changes.filter((f) => !stage || stagedFile(f))
  const lists = useLists(repo, call, notify)
  const assigned = new Set(lists.groups.flatMap((g) => g.paths))
  const normal = files.filter((f) => !assigned.has(f.path))
  const file = files.find((f) => f.path === focus) || files[0]
  const items = files.map((f) => chosen.get(f.path)).filter(Boolean)
  const blocked = !!busy || !!repo.operation || !repo.current
  const head = repo.refs.find((r) => r.ref === repo.current)
  const canPush = repo.remotes.length > 0 && !head?.behind && !amend
  const partial = items.some((i) => i.lines)
  function draft(value) {
    write(value)
    try {
      sessionStorage.setItem(key, value)
    } catch {}
  }
  useEffect(() => {
    let alive = true
    display(null)
    if (file)
      call('commit.file', { path: file.path, staged: stage }).then(
        (p) => {
          if (alive) display({ ...p, path: file.path })
        },
        (e) => {
          if (alive) display({ error: e.message })
        },
      )
    return () => {
      alive = false
    }
  }, [file?.path, repo, stage])
  useEffect(() => {
    if (plan) dialog.current?.focus()
  }, [plan])
  function toggle(path, selection) {
    const m = new Map(chosen)
    if (selection) m.set(path, { path, ...selection })
    else m.delete(path)
    set(m)
  }
  function group(label, list, g) {
    if (!list.length && !g && (!lists.groups.length || label === '未跟踪')) return null
    const all = list.every((f) => chosen.has(f.path) && !chosen.get(f.path).lines),
      hidden = fold.includes(label)
    return (
      <div class="cgroup">
        <div
          class="groupbar"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            const p = e.dataTransfer.getData('application/x-gtb')
            if (files.some((f) => f.path === p)) lists.move([p], g?.name)
          }}
        >
          <Icon
            icon={hidden ? ChevronRight : ChevronDown}
            title={label + '展开或收起'}
            onClick={() => collapse(hidden ? fold.filter((s) => s !== label) : [...fold, label])}
          />
          <Box
            aria-label={'全选' + label}
            checked={!!list.length && all}
            disabled={!list.length}
            mixed={!all && list.some((f) => chosen.has(f.path))}
            onChange={() => {
              const m = new Map(chosen)
              for (const f of list) all ? m.delete(f.path) : m.set(f.path, { path: f.path })
              set(m)
            }}
          />
          <b class="clip" title={label}>
            {label}
          </b>
          {g?.thread && (
            <small class="muted" title={g.thread}>
              {g.thread === lists.thread ? '当前会话' : '已关联'}
            </small>
          )}
          {g && (
            <>
              <i />
              <button
                class="link"
                disabled={!list.length}
                onClick={() => set(new Map(list.map((f) => [f.path, { path: f.path }])))}
              >
                仅选此组
              </button>
              <button class="link" onClick={() => lists.edit({ group: g })}>
                编辑
              </button>
            </>
          )}
          <span class="count">{list.length}</span>
        </div>
        {!hidden &&
          list.map((f) => (
            <div
              key={f.path}
              draggable
              onDragStart={(e) => e.dataTransfer.setData('application/x-gtb', f.path)}
              onContextMenu={(e) => {
                e.preventDefault()
                if (lists.ready) lists.edit({ paths: [f.path] })
              }}
              class={'crow ' + (file === f ? 'active' : '')}
            >
              <Box
                aria-label={'选择 ' + f.path}
                mixed={!!chosen.get(f.path)?.lines}
                checked={chosen.has(f.path) && !chosen.get(f.path).lines}
                onChange={() => {
                  pick(f.path)
                  toggle(f.path, chosen.has(f.path) ? null : {})
                }}
              />
              <button title={f.path} onClick={() => pick(f.path)}>
                <span
                  class={
                    'statusXY ' +
                    (f.xy.includes('D') ? 'minus' : isNew(f) || f.xy.includes('A') ? 'good' : '')
                  }
                >
                  {f.xy.trim()}
                </span>
                <span class="clip">{f.path.split('/').at(-1)}</span>
                <small class="clip muted">{f.path.split('/').slice(0, -1).join('/')}</small>
                <i />
                {chosen.get(f.path)?.lines ? (
                  <small>部分</small>
                ) : (
                  stagedFile(f) && <small>{f.xy[1] === ' ' ? '已暂存' : '部分暂存'}</small>
                )}
              </button>
            </div>
          ))}
      </div>
    )
  }
  function prepare(action, send = false) {
    task('核对选中内容…', async () => {
      const p = await call('commit.prepare', {
        action,
        items: action === 'applyStash' ? [] : items,
        amend: action === 'commit' && amend,
        staged: stage,
        message: msg,
        stamp: repo.stamp,
      })
      accept(false)
      confirm({ ...p, send })
    })
  }
  function execute() {
    if (plan.action === 'ai') {
      confirm(null)
      return task('正在请求 Codex…', async () => {
        const res = await call('commit.draftGenerate', { ticket: plan.ticket, style })
        if (msg) setHistory([msg, ...history].slice(0, 10))
        draft(res.message)
        notify('已填入草稿，请核对后提交')
      })
    }
    task('正在执行…', async () => {
      let done
      try {
        done = await call('commit.apply', { ticket: plan.ticket, ack })
      } finally {
        confirm(null)
        await reload()
      }
      if (done.oid) {
        draft('')
        amending(false)
      }
      set(new Map())
      staged(false)
      notify(done.notice)
      if (plan.send)
        try {
          await push(done.oid)
        } catch (e) {
          throw Error(done.notice + '，未推送。' + e.message)
        }
    })
  }
  const actions = [
    ['stage', Plus, '暂存所选', !items.length || stage],
    [
      'unstage',
      Minus,
      '取消暂存',
      !items.length || partial || items.some((i) => !stagedFile(files.find((f) => f.path === i.path))),
    ],
    ['restore', Undo2, '撤销所选（保留储藏）', !items.length || partial || stage],
    ['stash', Archive, '储藏所选', !items.length || partial || stage],
    ['applyStash', ArchiveRestore, '恢复最近储藏', !!repo.changes.length],
  ]
  const diff = (
    <Diff preview={preview} item={chosen.get(file?.path)} choose={(data) => toggle(file.path, data)} />
  )
  const disabled = blocked || (!items.length && !amend) || !msg.trim()
  return (
    <div class="commitpane">
      <section class="cside">
        <div class="ctools">
          <Icon
            title="刷新更改"
            icon={RefreshCw}
            disabled={busy}
            onClick={() => task('正在刷新…', () => reload())}
          />
          <Icon
            icon={Sparkles}
            title="AI 审查所选差异"
            disabled={!items.length || blocked || amend}
            onClick={() => launch({ type: 'review', items, staged: stage, stamp: repo.stamp })}
          />
          {actions.map(([id, icon, label, off]) => (
            <Icon key={id} title={label} icon={icon} disabled={blocked || off} onClick={() => prepare(id)} />
          ))}
          <i />
          <label>
            <input
              type="checkbox"
              checked={stage}
              onChange={() => {
                staged(!stage)
                set(new Map())
              }}
            />
            仅暂存
          </label>
        </div>
        <div class="scroll cfiles">
          <div class="listTools">
            <button class="link" disabled={!lists.ready} onClick={() => lists.edit({})}>
              ＋ 新建变更列表
            </button>
            <i />
            <button
              class="link"
              disabled={!lists.ready || !items.length}
              onClick={() => lists.edit({ paths: items.map((i) => i.path) })}
            >
              移动所选…
            </button>
          </div>
          {lists.groups.map((g) =>
            group(
              g.name,
              files.filter((f) => g.paths.includes(f.path)),
              g,
            ),
          )}
          {group(
            '更改',
            normal.filter((f) => !isNew(f)),
          )}
          {group('未跟踪', normal.filter(isNew))}
          {!files.length && (
            <div class="empty">
              <Check size={18} />
              {stage ? '没有已暂存的文件' : '工作区干净'}
            </div>
          )}
        </div>
        <div class="composer">
          <div class="line">
            <label>
              <input
                type="checkbox"
                disabled={!repo.oid || busy}
                checked={amend}
                onChange={() => {
                  if (amend) {
                    amending(false)
                    draft(prev.current)
                  } else
                    task('读取上次提交…', async () => {
                      const r = await call('commit.last')
                      prev.current = msg
                      draft(r.message)
                      amending(true)
                    })
                }}
              />
              修正上次提交
            </label>
            <i />
            <span class="muted">{items.length} 项已选</span>
          </div>
          <textarea
            aria-label="提交说明"
            placeholder="提交说明"
            title="储藏所选文件时也可用作储藏说明"
            value={msg}
            disabled={!!busy}
            onInput={(e) => draft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !disabled) prepare('commit')
            }}
          />
          <div class="line">
            <button
              class="link"
              disabled={!items.length || busy}
              onClick={() =>
                draft(
                  '更新 ' +
                    items
                      .slice(0, 3)
                      .map((i) => i.path.split('/').at(-1))
                      .join('、') +
                    (items.length > 3 ? ' 等 ' + items.length + ' 个文件' : ''),
                )
              }
            >
              生成草稿
            </button>
            {history.length > 0 && (
              <button
                class="link"
                onClick={() => {
                  draft(history[0])
                  setHistory(history.slice(1))
                }}
              >
                恢复上稿
              </button>
            )}
            <button
              class="link"
              disabled={!items.length || blocked || amend}
              title={amend ? '修正提交请手动填写' : '根据选中差异生成并填入提交说明'}
              onClick={() =>
                task('提取选中差异…', async () =>
                  confirm(await call('commit.draftPreview', { items, staged: stage, stamp: repo.stamp })),
                )
              }
            >
              <Sparkles size={13} />
              {msg ? 'AI 重新起草' : 'AI 起草'}
            </button>
          </div>
          <div class="buttons">
            <button class="primary" disabled={disabled} onClick={() => prepare('commit')}>
              {amend ? '修正提交' : '提交'}
            </button>
            <button
              title={canPush ? '提交后单独确认推送' : '需要远程且不落后，修正提交后不能直接推送'}
              disabled={disabled || !canPush}
              onClick={() => prepare('commit', true)}
            >
              提交并推送…
            </button>
          </div>
        </div>
      </section>
      <section class="cdiff flexcol">{diff}</section>
      {lists.form && <ListDialog key={lists.form.group?.name} model={lists} />}
      {plan && (
        <div
          class="mask"
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !busy) confirm(null)
          }}
        >
          <div class="modal commitcheck" ref={dialog} role="dialog" aria-label="核对操作" tabIndex="-1">
            <div class="dialog-title">
              {plan.summary}
              <i />
              <Icon icon={X} title="关闭" disabled={busy} onClick={() => confirm(null)} />
            </div>
            <div class="line">
              <GitBranch size={14} />
              <b>{plan.branch}</b>
              {plan.old?.slice(0, 8)}
            </div>
            <div class="path">{plan.root}</div>
            {['commit', 'stash'].includes(plan.action) && <p class="commitmsg">{plan.message}</p>}
            {plan.action === 'ai' && (
              <>
                <p>
                  通过本机 Codex CLI
                  将下方所选差异（含上下文）发送给模型，使用账号额度。只回填草稿，不会提交。
                </p>
                <select aria-label="草稿格式" value={style} onChange={(e) => setStyle(e.target.value)}>
                  <option value="auto">中文 · 参考最近提交</option>
                  <option value="zh">中文</option>
                  <option value="en">English</option>
                  <option value="conventional">Conventional Commits</option>
                </select>
                {style === 'auto' && plan.examples?.length > 0 && (
                  <details>
                    <summary>随差异发送的参考标题</summary>
                    <pre class="outgoing">{plan.examples.join('\n')}</pre>
                  </details>
                )}
              </>
            )}
            {plan.paths && <pre class="pathlist">{plan.paths.join('\n')}</pre>}
            {plan.stat && <p class="muted">{plan.stat.trim().split('\n').at(-1)}</p>}
            {['ai', 'commit', 'stage', 'unstage', 'restore', 'stash'].includes(plan.action) && plan.text && (
              <details>
                <summary>检查本次差异</summary>
                <pre class="outgoing">
                  {plan.text}
                  {plan.shortened ? '…（已截断）' : ''}
                </pre>
              </details>
            )}
            {plan.risks?.length > 0 && (
              <label class="warn">
                <input type="checkbox" checked={ack} onChange={() => accept(!ack)} />
                已检查敏感项 {plan.risks.join('、')}
              </label>
            )}
            {plan.send && (
              <p>
                下一步将单独确认推送到 {head?.up?.replace('refs/remotes/', '') || '所选远程分支'}
                ，包括此前领先的 {head?.ahead || 0} 个提交。
              </p>
            )}
            <div class="buttons right">
              <button disabled={busy} onClick={() => confirm(null)}>
                取消
              </button>
              <button class="primary" disabled={busy || (!!plan.risks?.length && !ack)} onClick={execute}>
                确认{titles[plan.action]}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

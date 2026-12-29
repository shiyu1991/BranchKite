import { quantity, tr, locale } from './i18n.js'
import { useConfirmation } from './dialog.js'
import { useState, useEffect, useRef } from 'preact/hooks'
import {
  RefreshCw,
  ArrowLeft,
  GitBranch,
  X,
  Plus,
  Folder,
  Shield,
  Camera,
  AlertTriangle,
  ArrowUpRight,
} from 'lucide-preact'
import { Icon, Patch, when } from './views.jsx'
import { UpdatePreferences } from './updates.jsx'
import { openChatLink, version } from './bridge.js'
import { Association } from './team.jsx'

const pages = ['总览', '比较', '快照', '清理', '项目', '规则', '版本']
const date = (t) => new Date(t).toLocaleString(locale())
function Files({ data, choose, restore }) {
  return (
    <>
      {data.files.length ? (
        <>
          <details>
            <summary>{tr('变更统计 · ')}{quantity(data.files.length, ' 个文件')}</summary>
            <pre class="taskText">{data.stat}</pre>
          </details>
          {data.files.map((path) => (
            <div class="tbar fileTask">
              <button class="link tGrow" onClick={() => choose(data.pair, path)}>
                {path}
              </button>
              {restore && (
                <button class="link" onClick={() => restore(path)}>
                  {tr('恢复此文件')}
                </button>
              )}
            </div>
          ))}
        </>
      ) : (
        <p class="muted">{tr('文件内容一致')}</p>
      )}
    </>
  )
}
function Compare({ data, repo, perform, api, prepare, choose, initial }) {
  const valid = data.items.filter((x) => !x.error && x.oid)
  const [left, a] = useState(repo.root),
    [right, b] = useState(initial || valid.find((x) => !x.current)?.path || '')
  const [result, set] = useState(),
    [analysis, explain] = useState(''),
    [ids, select] = useState([])
  const clear = () => {
    set(null)
    select([])
    explain('')
  }
  const field = (name, value, write) => (
    <label>
      {name}
      <select
        value={value}
        onChange={(e) => {
          write(e.target.value)
          clear()
        }}
      >
        {valid.map((x) => (
          <option value={x.path}>
            {x.branch || x.oid.slice(0, 9)}
            {x.current ? tr(' · 当前') : ''}
          </option>
        ))}
      </select>
    </label>
  )
  const args = { left, right, oid: result?.right.oid, target: result?.left.oid }
  const ready =
    result &&
    left === repo.root &&
    !result.excluded.length &&
    !result.left.selected.length &&
    !result.right.selected.length &&
    !result.conflicts.length &&
    result.commits.length > 0
  if (valid.length < 2) return <p class="empty">{tr('请先创建另一个任务工作树。')}</p>
  return (
    <>
      <div class="tPair">
        {field(tr('目标工作树'), left, a)}
        {field(tr('来源工作树'), right, b)}
      </div>
      <div class="tbar buttons">
        <p class="muted tGrow">{tr('预演包含未提交修改，不切换分支。')}</p>
        <button
          disabled={left === right}
          class="primary"
          onClick={() =>
            perform(async () => {
              clear()
              set(await api('compare', { left, right }))
            })
          }
        >
          {tr('比较并预演')}
        </button>
      </div>
      {result && (
        <>
          <div class="taskStats">
            {[
              [result.conflicts.length, tr('冲突'), 'minus'],
              [result.same.length, tr('区域重叠'), 'warn'],
              [result.overlap.length, tr('共同文件'), ''],
              [result.files.length, tr('差异文件'), ''],
            ].map(([n, label, color]) => (
              <div>
                <strong class={color}>{n}</strong>
                {label}
              </div>
            ))}
          </div>
          {!!result.excluded.length && <p class="warn">{tr('预演不完整，已排除 ')}{result.excluded.join(tr('、'))}</p>}
          {[...new Set([...result.conflicts, ...result.overlap])].map((path) => (
            <div class="tbar fileTask">
              <b class="tGrow">{path}</b>
              <small class={result.conflicts.includes(path) ? 'minus' : 'warn'}>
                {result.conflicts.includes(path)
                  ? tr('合并冲突')
                  : result.same.includes(path)
                    ? tr('同一区域')
                    : tr('同一文件')}
              </small>
              <button class="link" onClick={() => choose([result.base, result.pair[0]], path)}>
                {tr('目标改动')}
              </button>
              <button class="link" onClick={() => choose([result.base, result.pair[1]], path)}>
                {tr('来源改动')}
              </button>
            </div>
          ))}
          {!!result.overlap.length && (
            <button class="link" onClick={() => prepare('ai', args, (r) => explain(r.analysis))}>
              {tr('AI 分析重叠')}
            </button>
          )}
          {analysis && <p class="tText">{analysis}</p>}
          <h4>{tr('工作树差异 · 目标 → 来源')}</h4>
          <Files data={result} choose={choose} />
          {result.merged && (
            <>
              <h4>{tr('预演结果 · 合入后的变化')}</h4>
              <Files data={result.merged} choose={choose} />
            </>
          )}
          <h4>{tr('来源独有提交')}</h4>
          {result.commits.map((c) => (
            <label class="tbar">
              <input
                type="checkbox"
                checked={ids.includes(c.oid)}
                onChange={() =>
                  select(ids.includes(c.oid) ? ids.filter((v) => v !== c.oid) : [...ids, c.oid])
                }
              />
              <code>{c.oid.slice(0, 7)}</code>
              {c.title}
            </label>
          ))}
          {!ready && (
            <p class="muted">{tr('实际合并需要目标为当前工作树、双方干净、存在可合入提交且预演无冲突。')}</p>
          )}
          <div class="tbar buttons">
            <button disabled={!ready || !ids.length} onClick={() => prepare('pick', { ...args, ids })}>
              {tr('拣选 ')}{ids.length}{tr(' 条')}
            </button>
            <button disabled={!ready} onClick={() => prepare('squash', args)}>
              {tr('压缩到暂存区')}
            </button>
            <i />
            <button disabled={!ready} class="primary" onClick={() => prepare('merge', args)}>
              {tr('合入当前分支…')}
            </button>
          </div>
        </>
      )}
    </>
  )
}
function Timeline({ data, api, perform, prepare, choose }) {
  const [title, name] = useState(''),
    [target, set] = useState(''),
    [detail, inspect] = useState(null)
  const list = data.timeline
  return (
    <>
      <div class="buttons tbar">
        <input placeholder={tr("快照名称")} value={title} onInput={(e) => name(e.target.value)} />
        <button class="primary" onClick={() => prepare('snapshot', { title }, () => name(''))}>
          {tr('保存快照')}
        </button>
      </div>
      <p class="muted">
        {tr('当前目录与分支 · 共 ')}{list.length}{tr(' 份 · 变更文件约')}{' '}
        {(list.reduce((n, x) => n + x.size, 0) / 1048576).toFixed(2)}{tr(' MB。保留工作区内容，不改变暂存区。')}
      </p>
      <div class="tbar">
        {tr('比较至')}
        <select
          value={target}
          onChange={(e) => {
            set(e.target.value)
            inspect(null)
          }}
        >
          <option value="">{tr('当前工作区')}</option>
          {list.map((x) => (
            <option value={x.ref}>
              {x.title} · {date(x.at)}
            </option>
          ))}
        </select>
        <i />
        <button class="link" onClick={() => prepare('trim', {})}>
          {tr('按规则清理')}
        </button>
      </div>
      {!list.length && <p class="empty">{tr('尚无快照，可在规则中开启定时保存。')}</p>}
      {list.map((x) => (
        <div class="taskRow" key={x.ref}>
          <div class="tbar">
            <Camera size={15} />
            <b class="tGrow">{x.title}</b>
            <small class="muted">{date(x.at)}</small>
          </div>
          <div class="tbar">
            <code>{x.oid.slice(0, 9)}</code>
            <i />
            <button
              class="link"
              disabled={target === x.ref}
              onClick={() =>
                perform(async () =>
                  inspect({ ref: x.ref, data: await api('snapDiff', { ref: x.ref, other: target }) }),
                )
              }
            >
              {tr('比较')}
            </button>
            <button class="link" onClick={() => prepare('restore', x)}>
              {tr('恢复工作区')}
            </button>
            <button class="link" onClick={() => prepare('rescue', x)}>
              {tr('恢复为分支')}
            </button>
            <button class="link" onClick={() => prepare('forget', x)}>
              {tr('删除')}
            </button>
          </div>
          {detail?.ref === x.ref && (
            <Files
              data={detail.data}
              choose={choose}
              restore={!target ? (file) => prepare('restore', { ...x, file }) : null}
            />
          )}
        </div>
      ))}
    </>
  )
}
function Policy({ data, prepare, prefs, settings }) {
  const [p, set] = useState(data.policy)
  const field = (name, v) => set({ ...p, [name]: v })
  return (
    <>
      <h4>{tr('仓库规则')}</h4>
      <label>
        {tr('受保护分支，逗号分隔，可用尾部 *')}
        <input
          placeholder="main, master, release/*"
          value={p.protected}
          onInput={(e) => field('protected', e.target.value)}
        />
      </label>
      <p class="muted">{tr('限制面板内直接提交、推送、删除、改写与合并。仅在本机生效。')}</p>
      {[
        ['conventional', tr('要求 Conventional Commits 标题')],
        ['issue', tr('要求 #编号 或项目工单号')],
      ].map(([k, l]) => (
        <label class="tbar">
          <input type="checkbox" checked={p[k]} onChange={() => field(k, !p[k])} />
          {l}
        </label>
      ))}
      <h4>{tr('自动快照与清理规则')}</h4>
      <div class="tbar">
        <select
          aria-label={tr("快照间隔")}
          value={p.snapshotMinutes}
          onChange={(e) => field('snapshotMinutes', +e.target.value)}
        >
          {[0, 5, 15, 30, 60].map((x) => (
            <option value={x}>{x ? x + tr(' 分钟') : tr('关闭自动快照')}</option>
          ))}
        </select>
      </div>
      <div class="taskStats">
        {[
          ['limit', tr('份数')],
          ['days', tr('保留天数')],
          ['mb', tr('容量 MB')],
        ].map(([k, l]) => (
          <label>
            {l}
            <input type="number" min="1" max="5000" value={p[k]} onInput={(e) => field(k, +e.target.value)} />
          </label>
        ))}
      </div>
      <p class="muted">{tr('定时保存只在面板可见且空闲时运行。超限暂停，清理需确认。')}</p>
      <div class="buttons right">
        <button class="primary" onClick={() => prepare('policy', { policy: p })}>
          {tr('保存仓库规则')}
        </button>
      </div>
      <h4>{tr('面板偏好')}</h4>
      {[
        ['hotkeys', tr('Alt + 1–6 切换页签')],
        ['watch', tr('自动刷新协作状态')],
      ].map(([k, l]) => (
        <label class="tbar">
          <input
            type="checkbox"
            checked={prefs[k] !== false}
            onChange={() => settings({ ...prefs, [k]: prefs[k] === false })}
          />
          {l}
        </label>
      ))}
    </>
  )
}
function Projects({ repo, call, open, perform }) {
  const [items, set] = useState([]),
    [path, write] = useState('')
  function run(op, p) {
    perform(async () => {
      set((await call('projects.' + op, { path: p })).items)
      write('')
    })
  }
  useEffect(() => {
    run('list')
  }, [])
  return (
    <>
      <div class="buttons tbar">
        <input placeholder={tr("可信 Git 项目绝对路径")} value={path} onInput={(e) => write(e.target.value)} />
        <button onClick={() => run('pin', path || repo.root)}>{path ? tr('添加项目') : tr('固定当前项目')}</button>
      </div>
      {items.map((x) => (
        <div class="taskRow">
          <b>{x.path}</b>
          <div class="tbar">
            {x.error || [x.branch, x.delta, quantity(x.dirty, ' 项改动')].join(' ')}
            <i />
            <button class="link" disabled={!!x.error || repo.root === x.path} onClick={() => open(x.path)}>
              {tr('打开')}
            </button>
            <button class="link" onClick={() => run('unpin', x.path)}>
              {tr('取消固定')}
            </button>
          </div>
        </div>
      ))}
    </>
  )
}
function Updates({ call, perform, updater, notify }) {
  const [info, set] = useState({ local: [], releases: [] }),
    [plan, ask] = useState()
  function check(op) {
    perform(async () => set({ releases: [], ...(await call('updates.' + op)) }))
  }
  useEffect(() => {
    check('local')
  }, [updater.info?.downloaded, updater.info?.latest])
  return (
    <>
      <div class="tbar">
        <strong>BranchKite for Codex v{version}</strong>
        <i />
        <button class="link" onClick={() => check('check')}>
          {tr('浏览 Git 标签')}
        </button>
      </div>
      <UpdatePreferences model={updater} />
      {info.releases.map((x) => (
        <div class="tbar">
          <code>
            {x.version} · {x.oid.slice(0, 10)}
          </code>
          <i />
          <button
            class="link"
            disabled={info.local.includes(x.version)}
            onClick={() =>
              perform(async () => {
                await call('updates.download', x)
                set({ ...info, ...(await call('updates.local')) })
              })
            }
          >
            {tr('下载')}
          </button>
        </div>
      ))}
      <h4>{tr('本地版本 · 安装与回退')}</h4>
      {info.local.map((v) => (
        <div class="tbar taskRow">
          {v}
          <i />
          <button
            class="link"
            disabled={v === info.current}
            onClick={() => perform(async () => ask(await call('updates.preview', { version: v })))}
          >
            {v === info.current ? tr('当前市场') : tr('切换到此版本')}
          </button>
        </div>
      ))}
      {plan && (
        <div class="taskRow">
          <p class="tText">{plan.summary}</p>
          <div class="buttons">
            <button onClick={() => ask(null)}>{tr('取消')}</button>
            <button
              class="primary"
              onClick={() =>
                perform(async () => {
                  await call('updates.install', { ticket: plan.ticket })
                  ask(null)
                  set({ releases: [], ...(await call('updates.local')) })
                  updater.run('status')
                  notify(tr('安装完成，请重新打开 Codex'))
                })
              }
            >
              {tr('确认安装')}
            </button>
          </div>
        </div>
      )}
      <h4>{tr('更新日志')}</h4>
      <p>{tr('1.4.7 · 文件名颜色区分 Git 状态。点击项目名旁的新版提示可下载更新，安装前单独确认。')}</p>
      <p>{tr('1.4.6 · 修复退出后安装和升级状态显示，限制单分支更新的抓取范围。')}</p>
      <p>{tr('1.4.4 · 分支菜单新增“更新”。可直接拉取当前分支，也可在不切换工作区的情况下快进其他本地分支。')}</p>
      <p>{tr('1.4.3 · 安装包和离线演示统一使用 BranchKiteForCodex，更新检查已同步。')}</p>
      <p>{tr('1.4.1 · 仓库改名为 BranchKiteForCodex，更新检查与下载已切换到新地址。')}</p>
      <p>{tr('1.4.0 · 新增直接拉取、Codex 智能合并与手动处理。')}</p>
      <p>{tr('1.3.0 · 新增正式版提醒、单次升级和可选的退出后自动安装。')}</p>
      <p>{tr('1.2.2 · 升级时校验面板版本和文件内容，自动恢复与本地安装源匹配的界面。')}</p>
      <p>{tr('1.2.1 · 下载链接跟随最新正式版，发布前自动测试并校验安装包和离线演示。')}</p>
      <p>{tr('1.2.0 · 中英文界面，默认跟随 Codex，可在设置中切换。')}</p>
      <p>{tr('1.1.4 · 修复改名文件误选、取消暂存、项目切换、状态刷新、拉取恢复点和本地版本识别。')}</p>
      <p>{tr('1.1.3 · Windows 空白项目页可通过同一窗口的项目名和侧栏选中项自动识别仓库。')}</p>
      <p>{tr('1.1.2 · 仅按当前会话或面板提供的项目目录打开，不再显示其他项目。')}</p>
      <p>{tr('1.1.0 · 修复并发写入、快照保护、刷新与确认交互。进入长期维护。')}</p>
      <p>{tr('1.0.0 · 并行任务、风险检测、工作树比较、快照恢复、多仓库和版本管理。')}</p>
      <p>{tr('0.9.0 · GitHub 与 GitLab 协作及流水线。')}</p>
    </>
  )
}
export function Tasks({ issue, repo, call, reload, open, notify, prefs, settings, hub, collaborate, updater }) {
  const [data, set] = useState(),
    [page, tab] = useState('总览'),
    [busy, lock] = useState(false),
    [error, fail] = useState(''),
    [plan, preview] = useState(null),
    [diff, view] = useState(),
    [source, compare] = useState(''),
    [q, search] = useState(''),
    [edit, form] = useState(
      issue
        ? {
            title: ('#' + issue.id + ' ' + issue.title).slice(0, 100),
            name: 'issue/' + issue.id,
            ref: 'HEAD',
          }
        : null,
    ),
    [confirm, verify] = useState('')
  const after = useRef(),
    guard = useRef(false)
  const confirmDialog = useConfirmation(plan, preview)
  const api = (op, d = {}) => call('tasks.' + op, d)
  async function perform(fn) {
    if (guard.current) return
    guard.current = true
    lock(true)
    fail('')
    try {
      await fn()
    } catch (e) {
      fail(e.message)
    } finally {
      lock(false)
      guard.current = false
    }
  }
  async function load() {
    set(await api('board'))
  }
  useEffect(() => {
    perform(load)
  }, [repo.root, repo.current])
  function prepare(action, d, cb) {
    perform(async () => {
      const p = await api('preview', { ...d, action, stamp: repo.stamp })
      verify('')
      after.current = cb
      preview({ ...p, action })
    })
  }
  function choose(pair, path) {
    perform(async () => view({ ...(await call('file', { pair, path })), pair, path }))
  }
  function execute() {
    const p = plan
    preview(null)
    perform(async () => {
      let result
      try {
        result = await api('execute', { ticket: p.ticket, confirmPath: confirm })
      } finally {
        if (p.action !== 'ai') {
          await reload()
          await load()
        }
      }
      after.current?.(result)
      if (p.action !== 'ai') {
        notify(tr('已完成 · ') + p.summary.split('\n')[0])
        form(null)
        if (['create', 'merge', 'squash', 'pick'].includes(p.action)) tab('总览')
      }
    })
  }
  function link(path, id) {
    perform(async () => openChatLink((await call('trees.link', { path, id })).url))
  }
  function navigate(name) {
    tab(name)
    fail('')
    form(null)
    search('')
    if (name !== '比较') compare('')
  }
  useEffect(() => {
    if (!['总览', '清理'].includes(page) || plan || edit) return
    const timer = setInterval(() => {
      if (
        !guard.current &&
        !document.hidden &&
        !document.querySelector('[role=dialog]') &&
        !document.activeElement?.matches('input,select,textarea')
      )
        perform(load)
    }, 30000)
    return () => clearInterval(timer)
  }, [page, plan, edit, repo.root])
  const rows = (data?.items || []).filter((t) =>
    [t.path, t.task?.title, t.branch, ...t.chats.map((c) => c.title)]
      .join(' ')
      .toLowerCase()
      .includes(q.toLowerCase()),
  )
  if (diff) return <Patch call={call} model={diff} back={() => view(null)} />
  return (
    <section class="team flexcol tasks">
      <div class="taskNav">
        {pages.map((x) => (
          <button disabled={busy} class={page === x ? 'tActive' : ''} onClick={() => navigate(x)}>
            {tr(x)}
          </button>
        ))}
        <i />
        <Icon icon={RefreshCw} title={tr("刷新任务")} disabled={busy} onClick={() => perform(load)} />
      </div>
      <div class="scroll tBody">
        <div class="tContent">
          {error && <div class="failure tBanner">{error}</div>}
          {busy && <div class="tBanner muted">{tr('正在核对…')}</div>}
          {data && (
            <fieldset key={page} disabled={busy}>
              {page === '比较' ? (
                <Compare {...{ data, repo, perform, api, prepare, choose }} initial={source} />
              ) : page === '快照' ? (
                <Timeline {...{ data, api, perform, prepare, choose }} />
              ) : page === '规则' ? (
                <Policy {...{ data, prepare, prefs, settings }} />
              ) : page === '项目' ? (
                <Projects {...{ repo, call, open, perform }} />
              ) : page === '版本' ? (
                <Updates {...{ call, perform, updater, notify }} />
              ) : (
                <>
                  <div class="taskStats">
                    {[
                      [data.items.length, tr('工作树')],
                      [rows.filter((x) => x.dirty).length, tr('有改动')],
                      [rows.filter((x) => x.overlap.length).length, tr('文件重叠')],
                      [rows.filter((x) => !x.reason).length, tr('可清理')],
                    ].map(([n, k]) => (
                      <div>
                        <strong>{n}</strong>
                        {k}
                      </div>
                    ))}
                  </div>
                  <div class="tbar">
                    <input
                      placeholder={tr("搜索任务、分支或会话")}
                      value={q}
                      onInput={(e) => search(e.target.value)}
                    />
                    {page === '总览' && (
                      <button class="link" onClick={() => form({ title: '', name: '', ref: 'HEAD' })}>
                        <Plus size={15} />
                        {tr('新建任务')}
                      </button>
                    )}
                  </div>
                  {edit && (
                    <div class="taskRow">
                      <input
                        placeholder={tr("任务名称")}
                        value={edit.title}
                        onInput={(e) => form({ ...edit, title: e.target.value })}
                      />
                      {!edit.path && (
                        <div class="tPair">
                          <input
                            placeholder={tr("新分支名")}
                            value={edit.name}
                            onInput={(e) => form({ ...edit, name: e.target.value })}
                          />
                          <select
                            aria-label={tr("任务基线")}
                            value={edit.ref}
                            onChange={(e) => form({ ...edit, ref: e.target.value })}
                          >
                            <option value="HEAD">HEAD · {repo.label}</option>
                            {repo.refs.map((x) => (
                              <option value={x.ref}>{x.name}</option>
                            ))}
                          </select>
                        </div>
                      )}
                      <div class="buttons right">
                        <button onClick={() => form(null)}>{tr('取消')}</button>
                        <button
                          class="primary"
                          onClick={() =>
                            prepare(edit.path ? 'rename' : 'create', {
                              ...edit,
                              oid:
                                edit.ref === 'HEAD'
                                  ? repo.oid
                                  : repo.refs.find((r) => r.ref === edit.ref)?.oid,
                            })
                          }
                        >
                          {tr('预览任务')}
                        </button>
                      </div>
                    </div>
                  )}
                  {rows.map((t) => (
                    <div class="taskRow">
                      <div class="tbar">
                        <GitBranch size={15} />
                        <strong class="tGrow">{t.task?.title || t.branch || tr('游离工作树')}</strong>
                        {t.current && <span class="good">{tr('当前')}</span>}
                        {t.merged && !t.current && <span class="muted">{tr('已合入')}</span>}
                        <Association r={{ name: t.branch }} hub={hub} go={collaborate} />
                      </div>
                      <div class="muted">
                        {t.branch}　{t.oid?.slice(0, 9)}　{quantity(t.dirty || 0, ' 项改动')}{' · '}
                        {t.up ? '↑' + t.ahead + ' ↓' + t.behind : tr('未设置上游')}
                      </div>
                      <p class="taskPath">{t.path}</p>
                      {page === '清理' ? (
                        <div class="tbar">
                          <span class="tGrow">{t.reason || tr('已合并且干净，保留分支')}</span>
                          <button
                            class="link"
                            disabled={!!t.reason}
                            onClick={() => prepare('clean', { path: t.path })}
                          >
                            {tr('预览移除')}
                          </button>
                        </div>
                      ) : (
                        <>
                          {t.error && <p class="warn">{t.error}</p>}
                          {!!t.overlap.length && (
                            <p class="warn">{tr('共同修改 · ')}{t.overlap.slice(0, 4).join(tr('、'))}{tr(' （待预演）')}</p>
                          )}
                          {t.chats
                            .filter((c) => !c.archived)
                            .map((c) => (
                              <button class="link tbar" title={c.title} onClick={() => link(t.path, c.id)}>
                                <ArrowUpRight size={14} />
                                {c.title} · {c.updated ? when(c.updated) : tr('当前会话')}
                              </button>
                            ))}
                          {!t.error && (
                            <div class="buttons tbar">
                              <button
                                onClick={() => form({ path: t.path, title: t.task?.title || t.branch })}
                              >
                                {tr('命名')}
                              </button>
                              <button onClick={() => link(t.path)}>{tr('新建会话')}</button>
                              {!t.current && (
                                <>
                                  <button
                                    onClick={() => {
                                      compare(t.path)
                                      navigate('比较')
                                    }}
                                  >
                                    {tr('与当前比较')}
                                  </button>
                                  <button onClick={() => open(t.path)}>{tr('打开目录')}</button>
                                </>
                              )}
                              {t.current && (
                                <button onClick={() => navigate('快照')}>{tr('快照 ')}{data.timeline.length}</button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  ))}
                </>
              )}
            </fieldset>
          )}
        </div>
      </div>
      {plan && (
        <div class="mask">
          <section
            class="flowWindow"
            role="dialog"
            ref={confirmDialog}
            aria-modal="true"
            aria-label={tr("核对任务")}
          >
            <div class="flowline top">
              <strong>{tr('核对任务')}</strong>
              <i />
              <Icon title={tr("关闭")} icon={X} onClick={() => preview(null)} />
            </div>
            <div class="studioBody scroll">
              <p class="taskText">{plan.summary}</p>
              <p class="muted">{plan.path || repo.root}</p>
              {!!plan.excluded?.length && <p class="warn">{tr('未保存 · ')}{plan.excluded.join(tr('、'))}</p>}
              {plan.text && <pre class="reviewText">{plan.text}</pre>}
              {plan.action === 'clean' && (
                <input
                  placeholder={tr("输入完整目录确认移除")}
                  value={confirm}
                  onInput={(e) => verify(e.target.value)}
                />
              )}
              <div class="buttons right">
                <button onClick={() => preview(null)}>{tr('取消')}</button>
                <button
                  class="primary"
                  disabled={plan.action === 'clean' && confirm !== plan.path}
                  onClick={execute}
                >
                  {tr('确认执行')}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </section>
  )
}

import { quantity, tr, locale } from './i18n.js'
import { useState, useEffect, useRef } from 'preact/hooks'
import { X, ArrowLeft, ArrowUp, ArrowDown, RefreshCw, ArrowLeftRight, Sparkles } from 'lucide-preact'
import { Icon, Patch } from './views.jsx'
import { askRepair, version } from './bridge.js'

function useQuery(fn, deps) {
  const [out, set] = useState()
  useEffect(() => {
    let active = true
    set(null)
    fn().then(
      (x) => {
        if (active) set(x)
      },
      (e) => {
        if (active) set({ error: e.message })
      },
    )
    return () => (active = false)
  }, deps)
  return out
}
export function Diagnostics({ call }) {
  const [ai, setAI] = useState({}),
    [asked, ask] = useState(false)
  const [tick, refresh] = useState(0)
  const d = useQuery(() => call('diagnose'), [tick, locale()])
  return (
    <div class="checks">
      <div class="line">
        <strong>BranchKite for Codex v{version}</strong>
        <i />
        <Icon icon={RefreshCw} title={tr("重新自检")} onClick={() => refresh(tick + 1)} />
      </div>
      {!d ? (
        tr('正在自检…')
      ) : d.error ? (
        <p class="warn">{d.error}</p>
      ) : (
        <>
          {[
            [tr('MCP 服务'), tr('已连接 · ') + d.version],
            [tr('插件清单'), d.manifest],
            [tr('最新本地缓存'), d.cached || tr('开发目录')],
            [tr('运行环境'), d.git + ' · Node ' + d.node],
            [tr('Git 作者'), d.identity ? tr('已配置') : tr('请配置用户名和邮箱')],
            [tr('远程仓库数量'), d.remotes],
            ['Codex CLI', d.cli || tr('未检测到')],
            [tr('CLI 登录'), d.login ? tr('已登录') : tr('未确认，请检查登录状态')],
          ].map(([k, v]) => (
            <div class="checkrow">
              <span>{k}</span>
              <b>{v}</b>
            </div>
          ))}
          <div class="checkrow">
            <button
              type="button"
              class="link"
              disabled={ai.status === '测试中…'}
              title={tr("通过本机 Codex CLI 发送固定测试词，不使用当前聊天记录")}
              onClick={async () => {
                if (!asked) {
                  ask(true)
                  return
                }
                ask(false)
                setAI({ status: '测试中…' })
                try {
                  setAI({ status: (await call('testAI', { confirm: true })).ok ? '连通正常' : '回复不符合预期' })
                } catch (e) {
                  setAI({ error: e.message })
                }
              }}
            >
              {asked ? tr('确认发送固定测试词（消耗额度）') : tr('测试 Codex CLI 连接')}
            </button>
            <small>{ai.error || tr(ai.status)}</small>
          </div>
          {[d.manifest, d.version, d.cached].some((v) => v && v !== version) && (
            <p class="warn">{tr('版本不一致，建议重新打开面板或重启 Codex。')}</p>
          )}
        </>
      )}
    </div>
  )
}
function Comparison({ repo, call, initial, review }) {
  const [from, left] = useState(initial.from || 'HEAD'),
    [to, right] = useState(initial.to || 'WORK'),
    [mergeBase, base] = useState(false)
  const [query, compare] = useState(initial.from ? { from, to } : null),
    [file, open] = useState(null),
    [search, filter] = useState('')
  const list = useQuery(() => call('studio.tags'), [])
  const result = useQuery(() => (query ? call('studio.compare', query) : Promise.resolve(null)), [query])
  const content = useQuery(
    () =>
      file
        ? call('file', { path: file.path, pair: result.pair, working: result.working })
        : Promise.resolve(null),
    [file],
  )
  if (file)
    return content?.text != null ? (
      <Patch
        call={call}
        model={{ ...content, path: file.path, pair: result.pair, working: result.working }}
        back={() => open(null)}
      />
    ) : (
      <div class="flowline">
        <Icon title={tr("返回")} icon={ArrowLeft} onClick={() => open(null)} />
        {content?.error || tr('加载差异…')}
      </div>
    )
  const refs = ['HEAD', ...repo.refs.map((x) => x.ref), ...(list?.tags || [])]
  const field = (val, set, title, work) => (
    <label>
      {title}
      <input
        list={work ? 'rightRefs' : 'leftRefs'}
        placeholder={tr("分支、标签或提交哈希")}
        value={val}
        onInput={(e) => {
          set(e.target.value)
          compare(null)
        }}
        onFocus={(e) => e.target.select()}
      />
      <datalist id={work ? 'rightRefs' : 'leftRefs'}>
        {work && <option value="WORK">{tr('工作区')}</option>}
        {refs.map((ref) => (
          <option value={ref}>{ref.replace(/^refs\/(heads|remotes|tags)\//, '')}</option>
        ))}
      </datalist>
    </label>
  )
  function resolve(v) {
    const matches = refs.filter((x) => x.replace(/^refs\/(heads|remotes|tags)\//, '') === v)
    return matches.length === 1 && !refs.includes(v) && v !== 'WORK' ? matches[0] : v
  }
  const files = result?.files?.filter((x) => x.path.toLowerCase().includes(search.toLowerCase()))
  return (
    <div class="studioBody scroll">
      <div class="rangeFields">
        {field(from, left, tr('基准版本'), false)}
        <Icon
          icon={ArrowLeftRight}
          title={tr("交换版本")}
          disabled={to === 'WORK'}
          onClick={() => {
            left(to)
            right(from)
            compare(null)
          }}
        />
        {field(to, right, tr('目标版本 · WORK 表示工作区'), true)}
      </div>
      {list?.error && <p class="warn">{list.error}</p>}
      <div class="flowline buttons">
        <label>
          <input
            type="checkbox"
            disabled={to === 'WORK'}
            checked={to !== 'WORK' && mergeBase}
            onChange={() => {
              base(!mergeBase)
              compare(null)
            }}
          />{' '}
          {tr('从合并基点比较')}
        </label>
        <i />
        <button
          class="primary"
          disabled={!from || !to}
          onClick={() => {
            filter('')
            compare({
              from: resolve(from.trim()),
              to: resolve(to.trim()),
              mergeBase: mergeBase && to.trim() !== 'WORK',
            })
          }}
        >
          {tr('比较版本')}
        </button>
      </div>
      {query &&
        (!result ? (
          <p>{tr('读取版本…')}</p>
        ) : result.error ? (
          <p class="failure">{result.error}</p>
        ) : (
          <>
            {result.meta?.map((x, i) => (
              <div class="commitRef">
                <span class="mono">
                  {i ? tr('目标') : tr('基准')} · {x.oid.slice(0, 8)}
                </span>
                <b>{x.subject}</b>
                <small>
                  {x.author} · {new Date(x.at * 1000).toLocaleString(locale())}
                </small>
              </div>
            ))}
            <div class="scopeBox">
              <strong>
                {result.from.slice(0, 9)} → {result.to.slice(0, 9)}
              </strong>
              <span>{quantity(result.files.length, ' 个文件')}</span>
              <i />
              <button
                class="link"
                disabled={!result.files.length}
                onClick={() => review({ from: result.from, to: result.to })}
              >
                <Sparkles size={14} />
                {tr('AI 审查')}
              </button>
            </div>
            <p class="muted">
              {result.working
                ? tr('工作区包含暂存和未暂存的已跟踪内容，未跟踪文件请从提交页审查。')
                : tr('原始两端独有提交 · 基准 ') + result.counts[0] + tr(' / 目标 ') + result.counts[1]}
            </p>
            {files.length > 8 || search ? (
              <input placeholder={tr("筛选文件路径")} value={search} onInput={(e) => filter(e.target.value)} />
            ) : null}
            {files.map((x) => (
              <button class="pathRow" onClick={() => open(x)}>
                <b class={x.xy === 'D' ? 'minus' : 'good'}>{x.xy}</b>
                {x.path}
              </button>
            ))}
            {!result.files.length && <p class="empty">{tr('没有文件差异')}</p>}
          </>
        ))}
    </div>
  )
}
function Review({ call, initial, repo, lock, busy }) {
  const [sent, inform] = useState(false)
  const [retry, refresh] = useState(0),
    [error, fail] = useState(''),
    [results, set] = useState(),
    [target, focus] = useState(),
    [ask, select] = useState()
  const p = useQuery(() => call('studio.preview', initial), [retry])
  async function run(fn) {
    lock(true)
    fail('')
    try {
      await fn()
    } catch (e) {
      fail(e.message)
    } finally {
      lock(false)
    }
  }
  if (target) return <Patch model={target} back={() => focus(null)} />
  return (
    <div class="studioBody scroll">
      {!p ? (
        <p>{tr('提取审查范围…')}</p>
      ) : p.error ? (
        <p class="failure">{p.error}</p>
      ) : (
        <>
          <div class="scopeBox">
            <b>{quantity(p.paths.length, ' 个文件')}</b>
            <span>{p.text.length}{tr(' 字符')}</span>
            <i />
            {busy ? tr('请稍候…') : results ? tr('审查完成') : tr('待确认')}
          </div>
          {sent && <p class="good">{tr('已发送到当前会话。')}</p>}
          {error && <p class="failure">{error}</p>}
          {!results ? (
            <>
              <p>{tr('确认后通过本机 Codex CLI 将以下差异和上下文发送给模型，使用账号额度。请先检查敏感内容。')}</p>
              <pre class="reviewText">{p.text}</pre>
              <div class="buttons right">
                <button
                  disabled={busy}
                  onClick={() => {
                    fail('')
                    refresh(retry + 1)
                  }}
                >
                  {tr('重新预览')}
                </button>
                <button
                  class="primary"
                  disabled={busy || !!error}
                  onClick={() =>
                    run(async () => set((await call('studio.review', { ticket: p.ticket })).rows))
                  }
                >
                  {tr('确认 AI 审查')}
                </button>
              </div>
            </>
          ) : (
            <>
              {!results.length && <p>{tr('模型未报告具体缺陷，仍需人工检查。')}</p>}
              {results.map((x) => (
                <div class="finding">
                  <strong class={x.severity === '高' ? 'minus' : 'warn'}>
                    {tr(x.severity)} · {x.path} L{x.line}
                  </strong>
                  <p>{x.issue}</p>
                  <p class="muted">{x.fix}</p>
                  <div class="buttons">
                    <button
                      onClick={() => {
                        const parts = p.text.split(/^diff --git /m).slice(1)
                        const chunk = parts.find((part) =>
                          part.startsWith('a/' + x.path + ' b/' + x.path + '\n'),
                        )
                        focus({
                          text: chunk ? 'diff --git ' + chunk : p.text,
                          path: x.path,
                          line: chunk ? x.line : 0,
                        })
                      }}
                    >
                      {tr('定位差异')}
                    </button>
                    <button onClick={() => select(x)}>{tr('请求修复…')}</button>
                  </div>
                  {ask === x && (
                    <div class="buttons">
                      <p>{tr('将此问题和路径发到当前会话，请 Codex 核实后修复。')}</p>
                      <button disabled={busy} onClick={() => select(null)}>
                        {tr('取消')}
                      </button>
                      <button
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            await askRepair(repo.root, x)
                            inform(true)
                            select(null)
                          })
                        }
                      >
                        {tr('确认发送')}
                      </button>
                    </div>
                  )}
                </div>
              ))}
              <button
                class="link"
                onClick={() => {
                  set(null)
                  fail('')
                  refresh(retry + 1)
                }}
              >
                {tr('重新审查')}
              </button>
            </>
          )}
        </>
      )}
    </div>
  )
}
const labels = { pick: '保留', fixup: '并入前一条', reword: '修改说明', drop: '移除' }
function Organize({ repo, call, initial, busy, lock, reload, close, notify }) {
  const batch = !!initial.batch
  const [steps, set] = useState([]),
    [message, write] = useState(''),
    [plan, preview] = useState(),
    [error, fail] = useState(''),
    [ok, ack] = useState(false)
  const source = useQuery(
    () => (batch ? Promise.resolve({ list: initial.batch }) : call('organize.list')),
    [],
  )
  useEffect(() => {
    if (source?.list) set(source.list.map((x) => ({ ...x, mode: 'pick' })))
  }, [source])
  function move(i, j) {
    const next = steps.slice()
    next.splice(j, 0, ...next.splice(i, 1))
    set(next)
  }
  async function submit() {
    lock(true)
    fail('')
    try {
      if (!plan) {
        ack(false)
        preview(
          await call('organize.preview', {
            stamp: repo.stamp,
            steps: steps.map(({ oid, mode }) => ({ oid, mode })),
            message,
            action: batch ? 'batch' : 'rewrite',
          }),
        )
      } else {
        try {
          await call('organize.execute', { ticket: plan.ticket })
        } finally {
          await reload()
        }
        notify(tr('操作完成，原提交已保存至恢复点'))
        close()
      }
    } catch (e) {
      fail(e.message)
      preview(null)
    } finally {
      lock(false)
    }
  }
  return (
    <div class="studioBody scroll">
      <p>
        {batch
          ? tr('按下列顺序拣选到 ') + repo.label
          : tr('从旧到新显示最多 30 个连续本地提交。拖动或点击箭头调整顺序，操作前会创建恢复点。')}
      </p>
      {error && <p class="failure">{error}</p>}
      {!source ? (
        tr('加载中…')
      ) : source.error ? (
        <p class="failure">{source.error}</p>
      ) : !steps.length ? (
        <p class="empty">{tr('没有可整理的本地提交')}</p>
      ) : (
        <>
          {!plan && !batch && steps.length > 1 && (
            <button
              class="link"
              onClick={() => {
                set(steps.map((x, i) => ({ ...x, mode: i ? 'fixup' : 'reword' })))
                write(steps[0].subject)
              }}
            >
              {tr('合并全部并修改说明')}
            </button>
          )}
          {(plan?.steps || steps).map((x, i) => (
            <div
              key={x.oid}
              class="stepRow"
              draggable={!plan}
              onDragStart={(e) => e.dataTransfer.setData('application/x-step', x.oid)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                const n = steps.findIndex((y) => y.oid === e.dataTransfer.getData('application/x-step'))
                if (n >= 0 && !plan) move(n, i)
              }}
            >
              <span class="mono">{x.oid.slice(0, 7)}</span>
              <span class="stepTitle">{x.subject}</span>
              {!plan ? (
                <>
                  {!batch && (
                    <select
                      aria-label={tr('操作 ') + x.oid.slice(0, 7)}
                      value={x.mode}
                      onChange={(e) => set(steps.map((r) => (r === x ? { ...r, mode: e.target.value } : r)))}
                    >
                      {Object.entries(labels).map(([k, v]) => (
                        <option value={k}>{tr(v)}</option>
                      ))}
                    </select>
                  )}
                  <Icon title={tr("上移")} icon={ArrowUp} disabled={!i} onClick={() => move(i, i - 1)} />
                  <Icon
                    title={tr("下移")}
                    icon={ArrowDown}
                    disabled={i === steps.length - 1}
                    onClick={() => move(i, i + 1)}
                  />
                </>
              ) : (
                <b>{tr(labels[x.mode]) || tr('拣选')}</b>
              )}
            </div>
          ))}
          {!batch && steps.some((x) => x.mode === 'reword') && (
            <textarea
              placeholder={tr("新的完整提交说明")}
              value={message}
              readOnly={!!plan}
              onInput={(e) => write(e.target.value)}
            />
          )}
          {plan && (
            <label class="riskCheck">
              <input type="checkbox" checked={ok} onChange={() => ack(!ok)} />
              {tr('已核对 ')}{plan.branch}{tr('、提交顺序和工作树。')}{!batch && tr('确认这些提交未发布，允许改写历史。')}
            </label>
          )}
          <div class="buttons right">
            {plan && (
              <button disabled={busy} onClick={() => preview(null)}>
                {tr('返回编辑')}
              </button>
            )}
            <button disabled={busy || (!!plan && !ok)} class="primary" onClick={submit}>
              {plan ? tr('确认执行') : tr('预览操作')}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
export function Studio({ initial, close, ...props }) {
  const [review, set] = useState(null),
    [busy, lock] = useState(false)
  const mode = review ? 'review' : initial.type
  function back() {
    if (!busy) {
      if (review) set(null)
      else close()
    }
  }
  useEffect(() => {
    function key(e) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        back()
      }
    }
    document.addEventListener('keydown', key, true)
    return () => document.removeEventListener('keydown', key, true)
  }, [review, busy])
  const title = {
    compare: tr('版本比较'),
    review: tr('AI 代码审查'),
    organize: initial.batch ? tr('批量拣选') : tr('整理提交'),
  }[mode]
  return (
    <div class="mask studioMask">
      <section class="flowWindow studio" role="dialog" aria-label={title}>
        <div class="flowline top">
          {review && <Icon icon={ArrowLeft} title={tr("返回比较")} onClick={back} />}
          <strong>{title}</strong>
          <span class="muted clip" title={props.repo.root}>
            {props.repo.label}
          </span>
          <i />
          <Icon icon={X} title={tr("关闭")} disabled={busy} onClick={close} />
        </div>
        {initial.type === 'compare' && (
          <div class="studioCompare flexcol" hidden={!!review}>
            <Comparison {...props} initial={initial} review={set} />
          </div>
        )}
        {mode === 'review' && <Review {...props} initial={review || initial} busy={busy} lock={lock} />}
        {mode === 'organize' && (
          <Organize {...props} initial={initial} busy={busy} lock={lock} close={close} />
        )}
      </section>
    </div>
  )
}

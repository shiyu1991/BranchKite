import { tr } from './i18n.js'
import { useMemo, useState, useEffect, useRef } from 'preact/hooks'
import { DiffColumns } from './columns.jsx'

// Bound token alignment cost for generated and minified lines.
function highlight(a, b) {
  if (!a || !b || a.length + b.length > 2400) return [a, b]
  const tokens = (s) => s.match(/[\p{Script=Han}]|[a-zA-Z0-9_$]+|\s+|./gu) || []
  const x = tokens(a),
    y = tokens(b)
  if (x.length * y.length > 12000) return [a, b]
  const dp = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1))
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  let i = 0,
    j = 0
  const left = [],
    right = []
  while (i < x.length || j < y.length) {
    if (x[i] === y[j]) {
      left.push(x[i++])
      right.push(y[j++])
    } else if (j === y.length || (i < x.length && dp[i + 1][j] >= dp[i][j + 1]))
      left.push(<mark>{x[i++]}</mark>)
    else right.push(<mark>{y[j++]}</mark>)
  }
  return [left, right]
}
function parse(text) {
  const lines = text.split('\n'),
    rows = []
  let a = 0,
    b = 0,
    hunks = 0
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i],
      h = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line)
    if (h) {
      a = +h[1]
      b = +h[2]
      rows.push({ header: line, hunk: ++hunks })
      continue
    }
    if (!hunks || line.startsWith('\\')) {
      if (line) rows.push({ header: line })
      continue
    }
    if (line[0] === ' ') {
      rows.push({ a: a++, b: b++, left: line.slice(1), right: line.slice(1) })
      continue
    }
    if (!/^[+-]/.test(line)) continue
    const minus = [],
      plus = []
    while (lines[i]?.startsWith('-')) minus.push(lines[i++].slice(1))
    while (lines[i]?.startsWith('+')) plus.push(lines[i++].slice(1))
    i--
    for (let n = 0; n < Math.max(minus.length, plus.length); n++) {
      const [left, right] = rows.length < 1800 ? highlight(minus[n], plus[n]) : [minus[n], plus[n]]
      rows.push({
        a: n < minus.length ? a++ : null,
        b: n < plus.length ? b++ : null,
        left,
        right,
        change: true,
      })
    }
  }
  return { rows, hunks }
}
function Cell({ number, other, value, sign = '', side }) {
  return (
    <div
      data-line={sign === '-' ? undefined : other || number}
      class={'diffcell ' + (sign === '+' ? 'add' : sign === '-' ? 'del' : '')}
    >
      <small>{number || ''}</small>
      {!side && <small>{other || ''}</small>}
      <span>
        {sign || ' '}
        {value}
      </span>
    </div>
  )
}
export function RichDiff({ model, call }) {
  const [side, split] = useState(false),
    [space, ignore] = useState(''),
    [context, expand] = useState(3),
    [active, jump] = useState(0),
    [result, show] = useState(model)
  const box = useRef()
  useEffect(() => {
    let alive = true
    jump(0)
    if (!call || (!space && context === 3)) {
      show(model)
      return
    }
    show(null)
    const { path, pair, working, staged } = model
    call('file', { path, pair, working, staged, space, context }).then(
      (x) => {
        if (alive) show(x)
      },
      (e) => {
        if (alive) show({ error: e.message })
      },
    )
    return () => (alive = false)
  }, [model.path, model.text, space, context])
  const { rows, hunks } = useMemo(() => parse(result?.text || ''), [result])
  useEffect(() => {
    const el = box.current
    if (!el || !result) return
    const target = model.line && el.querySelector('[data-line="' + model.line + '"]')
    if (target) {
      target.classList.add('targetLine')
      target.scrollIntoView({ block: 'center' })
    } else el.scrollTop = 0
  }, [result, model.line, side])
  function move(delta) {
    const next = active ? ((active - 1 + delta + hunks) % hunks) + 1 : delta > 0 ? 1 : hunks
    jump(next)
    box.current?.querySelector('[data-hunk="' + next + '"]')?.scrollIntoView({ block: 'start' })
  }
  return (
    <>
      <div class="dtools">
        <button class="link" onClick={() => split(!side)}>
          {side ? tr('统一视图') : tr('并排视图')}
        </button>
        {call && (
          <>
            <select aria-label={tr("空白处理")} value={space} onChange={(e) => ignore(e.target.value)}>
              <option value="">{tr('全部差异')}</option>
              <option value="eol">{tr('忽略 CRLF')}</option>
              <option value="all">{tr('忽略空白')}</option>
            </select>
            <select aria-label={tr("差异上下文")} value={context} onChange={(e) => expand(+e.target.value)}>
              {[0, 3, 10, 100000].map((x) => (
                <option value={x}>{x === 100000 ? tr('全部上下文') : x + tr(' 行上下文')}</option>
              ))}
            </select>
          </>
        )}
        <i />
        <button disabled={!hunks} aria-label={tr("上一处差异")} onClick={() => move(-1)}>
          ↑
        </button>
        <small>
          {active}/{hunks}
        </small>
        <button disabled={!hunks} aria-label={tr("下一处差异")} onClick={() => move(1)}>
          ↓
        </button>
      </div>
      <DiffColumns split={side && !!rows.length}>
      <div class="patch scroll proPatch" ref={box}>
        {!result
          ? tr('读取中…')
          : result.error ||
            (!rows.length
              ? tr('暂无文本差异')
              : rows.map((r) =>
                  r.header ? (
                    <div class={r.hunk ? 'hunk' : 'meta'} data-hunk={r.hunk}>
                      {r.header}
                    </div>
                  ) : side ? (
                    <div class="diffpair">
                      <Cell side number={r.a} value={r.left} sign={r.change && r.a ? '-' : ''} />
                      <Cell side number={r.b} value={r.right} sign={r.change && r.b ? '+' : ''} />
                    </div>
                  ) : r.change ? (
                    <>
                      {!!r.a && <Cell number={r.a} value={r.left} sign="-" />}
                      {!!r.b && <Cell other={r.b} value={r.right} sign="+" />}
                    </>
                  ) : (
                    <Cell number={r.a} other={r.b} value={r.left} />
                  ),
                ))}
        {result?.shortened && <div class="warn">{tr('内容过长，仅显示部分差异。')}</div>}
      </div>
      </DiffColumns>
    </>
  )
}

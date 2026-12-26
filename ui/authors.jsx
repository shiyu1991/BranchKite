import { tr } from './i18n.js'
import { useEffect, useId, useRef, useState } from 'preact/hooks'
import { Check, UserRound, X } from 'lucide-preact'

export const noAuthor = { author: '', mine: false, authors: null }
export const hasAuthor = (v) => !!(v.mine || v.author?.trim() || v.authors?.length)
const same = (a, b) => a.name === b.name && a.email === b.email

export function AuthorFilter({ repo, call, value, change, scope = '', log = false }) {
  const id = useId(), input = useRef()
  const [open, show] = useState(false)
  const [options, setOptions] = useState(null)
  const [index, highlight] = useState(-1)
  const [failed, fail] = useState(false)
  const [additional, searchMore] = useState('')
  const { mine, author = '' } = value
  const picked = value.authors || []
  useEffect(() => {
    if (!open) return
    let active = true
    const range = log && ['in', 'out'].includes(scope) ? scope : ''
    setOptions(null)
    fail(false)
    highlight(-1)
    call('authors', { ref: range ? '' : scope, range, log }).then(
      (rows) => { if (active) setOptions(rows) },
      () => { if (active) fail(true) },
    )
    return () => { active = false }
  }, [open, repo, scope, log])
  const text = picked.length ? additional : author
  const query = text.trim().toLowerCase()
  const matches = options?.filter((a) => (a.name + ' <' + a.email + '>').toLowerCase().includes(query))
  const visible = matches?.slice(0, 80) || []
  function apply(update = {}) {
    searchMore('')
    change({ ...noAuthor, ...update })
    show(false)
    highlight(-1)
  }
  function toggle(a) {
    const next = picked.some((b) => same(a, b)) ? picked.filter((b) => !same(a, b)) : [...picked, a]
    if (next.length <= 20) apply({ authors: next.length ? next : null })
  }
  function key(e) {
    if (e.isComposing) return
    if (e.key === 'Escape') {
      e.stopPropagation()
      searchMore('')
      if (open) show(false)
      else apply()
    } else if (e.key === 'Enter') {
      if (open && visible[index]) toggle(visible[index])
      else show(false)
    } else if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault()
      show(true)
      if (!visible.length) return
      const next = e.key === 'ArrowUp' ? (index <= 0 ? visible.length - 1 : index - 1) : (index + 1) % visible.length
      highlight(next)
      document.getElementById(id + '-' + next)?.scrollIntoView({ block: 'nearest' })
    }
  }
  return (
    <div class="authorFilter" role="group" aria-label={tr("按提交人筛选")}>
      <button aria-pressed={!hasAuthor(value)} onClick={() => apply()}>{tr('全部')}</button>
      <button aria-pressed={mine} title={tr("按当前仓库的 Git 邮箱筛选")} onClick={() => apply({ mine: true })}>{tr('我')}</button>
      <div class="authorField">
        <div class="search" onClick={() => input.current?.focus()}>
          <UserRound size={14} />
          {!!picked.length && (
            <span class="clip picked" title={picked.map((a) => a.name).join(tr('、'))}>
              {picked[0].name || tr('未署名')}{picked.length > 1 ? ' +' + (picked.length - 1) : ''}
            </span>
          )}
          <input
            ref={input}
            role="combobox"
            aria-label={tr("提交人")}
            aria-autocomplete="list"
            aria-controls={id}
            aria-expanded={open}
            aria-activedescendant={open && visible[index] ? id + '-' + index : undefined}
            placeholder={picked.length ? tr('添加') : tr('作者或邮箱')}
            autoComplete="off"
            maxLength={512}
            value={text}
            onFocus={() => show(true)}
            onClick={() => show(true)}
            onBlur={() => { show(false); searchMore('') }}
            onKeyDown={key}
            onInput={(e) => {
              if (picked.length) searchMore(e.target.value)
              else change({ ...noAuthor, author: e.target.value })
              highlight(-1)
              show(true)
            }}
          />
          {hasAuthor(value) && (
            <button class="icon" aria-label={tr("清除提交人筛选")} onClick={(e) => { e.stopPropagation(); apply() }}>
              <X size={14} />
            </button>
          )}
        </div>
        {open && (
          <div class="authorList" role="listbox" id={id} aria-label={tr("提交人列表")} aria-multiselectable="true">
            {visible.map((a, i) => {
              const checked = picked.some((b) => same(a, b))
              return (
                <button
                  key={a.name + '\0' + a.email}
                  id={id + '-' + i}
                  class={i === index ? 'highlight' : ''}
                  role="option"
                  aria-selected={checked}
                  disabled={!checked && picked.length >= 20}
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => toggle(a)}
                >
                  {checked && <Check size={13} />}
                  <span class="clip">{a.name || tr('未署名')}</span>
                  <small class="clip">{a.email}</small>
                  <small>{a.count}{tr(' 次')}</small>
                </button>
              )
            })}
            {!visible.length && <small>{failed ? tr('列表加载失败，可直接输入') : !options ? tr('读取提交人…') : tr('没有匹配的作者')}</small>}
            {matches?.length > visible.length && <small>{tr('输入姓名或邮箱缩小范围')}</small>}
          </div>
        )}
      </div>
    </div>
  )
}

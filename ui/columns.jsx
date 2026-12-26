import { tr } from './i18n.js'
import { createContext } from 'preact'
import { useContext, useLayoutEffect, useRef } from 'preact/hooks'

export const ColumnSettings = createContext(null)

// CSS constrains each pane to the available space. Record the actual width
// only when the user finishes dragging, never when the host resizes.
export function Divider({ name, label, right = false, ratio = false }) {
  const { prefs, settings } = useContext(ColumnSettings)
  const bar = useRef(), drag = useRef()
  const saved = prefs[name]
  function width() {
    const el = bar.current
    if (ratio) return el.getBoundingClientRect().left + el.offsetWidth / 2 - el.parentElement.getBoundingClientRect().left
    return (right ? el.nextElementSibling : el.previousElementSibling).getBoundingClientRect().width
  }
  const apply = (size) => {
    const style = bar.current.parentElement.style
    if (Number.isFinite(size)) style.setProperty('--' + name, size + (ratio ? '%' : 'px'))
    else style.removeProperty('--' + name)
  }
  useLayoutEffect(() => {
    const parent = bar.current.parentElement
    apply(saved)
    return () => parent.style.removeProperty('--' + name)
  }, [name, saved])
  function adjust(size) {
    const value = ratio && size !== undefined
      ? Math.min(74, Math.max(26, size * 100 / bar.current.parentElement.clientWidth))
      : size
    apply(value)
    return value
  }
  function save(size) {
    const value = adjust(size)
    settings({ ...prefs, [name]: ratio || size === undefined ? value : Math.round(width()) })
  }
  const direction = right ? -1 : 1
  return (
    <div
      ref={bar}
      role="separator"
      aria-label={tr('调整{0}宽度', label)}
      aria-orientation="vertical"
      title={tr("左右拖动调整宽度，双击恢复默认")}
      tabIndex={0}
      class="paneDivider"
      onDblClick={() => save()}
      onKeyDown={(e) => {
        if (e.key === 'Home') save()
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
          save(width() + direction * (e.key === 'ArrowLeft' ? -15 : 15))
        else return
        e.preventDefault()
      }}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return
        drag.current = { x: e.clientX, width: width(), id: e.pointerId }
        bar.current.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const start = drag.current
        if (start?.id === e.pointerId) adjust(start.width + direction * (e.clientX - start.x))
      }}
      onPointerUp={(e) => {
        const start = drag.current
        if (start?.id !== e.pointerId) return
        drag.current = null
        if (start.x !== e.clientX) save(start.width + direction * (e.clientX - start.x))
        else apply(saved)
      }}
      onLostPointerCapture={() => {
        if (drag.current) apply(saved)
        drag.current = null
      }}
    />
  )
}

export function DiffColumns({ split, children }) {
  return (
    <div class="diffColumns flexcol">
      {children}
      {split && <Divider name="diffSplit" label={tr("差异对照")} ratio />}
    </div>
  )
}

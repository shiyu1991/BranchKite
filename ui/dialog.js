import { useEffect, useRef } from 'preact/hooks'

// Keep keyboard focus in the active confirmation and restore it to its opener.
export function useConfirmation(plan, cancel) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el || !plan) return
    const opener = document.activeElement
    const controls = () =>
      [
        ...el.querySelectorAll('button:enabled,input:enabled,textarea:enabled,select:enabled,[tabindex="0"]'),
      ].filter((x) => x.getClientRects().length)
    const key = (e) => {
      if (e.isComposing) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        cancel(null)
        return
      }
      if (e.key !== 'Tab') return
      const items = controls()
      if (!items.length) return
      if (
        !el.contains(document.activeElement) ||
        document.activeElement === (e.shiftKey ? items[0] : items.at(-1))
      ) {
        e.preventDefault()
        ;(e.shiftKey ? items.at(-1) : items[0]).focus()
      }
    }
    const items = controls()
    ;(el.querySelector('input:enabled') || items[0])?.focus({ preventScroll: true })
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('keydown', key, true)
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [plan])
  return ref
}

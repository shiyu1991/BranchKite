import { language, message } from '../plugins/gittoolbox/messages.mjs'
import { useLayoutEffect, useState } from 'preact/hooks'

const key = 'branchkite:language'
const valid = (choice) => ['en-US', 'zh-CN'].includes(choice) ? choice : 'auto'
const listeners = new Set()
let host
let choice = 'auto'
try {
  choice = valid(localStorage.getItem(key))
} catch {}

export const preference = () => choice
export const locale = () => choice === 'auto'
  ? language(host) || language(navigator.language) || 'en-US'
  : choice
export const tr = (source, ...args) => message(locale(), source, ...args)
export const activityLabel = (key) => Array.isArray(key) ? key.map((part) => tr(part)).join('') : tr(key)
export function quantity(n, unit) {
  if (n === 1) {
    if (unit === ' 会话') return tr('1 会话')
    if (unit === ' 个文件') return tr('1 个文件')
    if (unit === ' 项改动') return tr('1 项改动')
  }
  return n + tr(unit)
}

function publish() {
  document.documentElement.lang = locale()
  for (const notify of listeners) notify()
}
export function followLocale(context) {
  if (!context || !Object.hasOwn(context, 'locale')) return
  const before = locale()
  host = context.locale
  if (before !== locale()) publish()
}
export function chooseLanguage(next) {
  choice = valid(next)
  publish()
  try {
    localStorage.setItem(key, choice)
    return true
  } catch {
    return false
  }
}
export function useLanguage() {
  const [, refresh] = useState(0)
  useLayoutEffect(() => {
    const redraw = () => refresh((n) => n + 1)
    listeners.add(redraw)
    return () => listeners.delete(redraw)
  }, [])
}
window.addEventListener('languagechange', publish)
window.addEventListener('storage', (event) => {
  if (event.key !== key && event.key !== null) return
  choice = valid(event.newValue)
  publish()
})
publish()

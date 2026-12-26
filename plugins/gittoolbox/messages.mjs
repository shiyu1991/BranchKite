import english from './en.mjs'

// Only source strings go through this lookup. Interpolated Git and user data
// are inserted afterwards, even if they happen to match a translation key.
export function language(tag) {
  if (typeof tag !== 'string') return
  const prefix = tag.trim().split(/[-_]/)[0].toLowerCase()
  if (prefix === 'zh') return 'zh-CN'
  if (prefix === 'en') return 'en-US'
}

export function message(locale, source, ...args) {
  if (typeof source !== 'string') return source
  let result = source
  if (locale === 'en-US') {
    const key = source.trim()
    if (Object.hasOwn(english, key)) result = source.replace(key, () => english[key])
  }
  return args.length ? result.replace(/\{(\d+)\}/g, (match, i) => args[i] ?? match) : result
}

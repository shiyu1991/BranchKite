import { applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps'

// Host notifications contain only changed fields. Layout-only events must not
// reset the palette, and a new scheme must never inherit the previous colours.
export function followHostTheme() {
  const system = matchMedia('(prefers-color-scheme: dark)')
  const root = document.documentElement
  let hostTheme
  let applied = []

  function sync({ theme, styles } = {}) {
    if (theme === 'light' || theme === 'dark') hostTheme = theme
    const next = hostTheme ?? (system.matches ? 'dark' : 'light')
    const switched = next !== root.dataset.theme
    if (switched) applyDocumentTheme(next)
    if (!switched && styles?.variables === undefined) return

    for (const name of applied) root.style.removeProperty(name)
    const variables = Object.fromEntries(
      Object.entries(styles?.variables ?? {}).filter(([name, value]) => {
        if (typeof value !== 'string' || !value.trim()) return false
        if (name.startsWith('--color-')) return CSS.supports('color', value)
        return ['--font-sans', '--font-mono', '--shadow-md', '--shadow-lg'].includes(name)
      }),
    )
    applyHostStyleVariables(variables)
    applied = Object.keys(variables)
  }
  system.addEventListener('change', () => {
    if (!hostTheme) sync()
  })
  sync()
  return sync
}

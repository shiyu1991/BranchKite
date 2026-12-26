import { tr } from './i18n.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
// Git invokes this helper with a temporary todo or message path. Never interpret commit text as commands.
const [mode, path] = process.argv.slice(2)
const { steps, message } = JSON.parse(Buffer.from(process.env.GTB_SEQUENCE, 'base64').toString())
if (mode === 'todo') {
  const rows = readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .filter((s) => s && !s.startsWith('#'))
  const ids = rows.map((row) => /^pick ([a-f0-9]+)(?: |$)/.exec(row)?.[1])
  if (ids.length !== steps.length || ids.some((id) => !id || !steps.some((x) => x.oid.startsWith(id))))
    throw Error(tr('提交序列已改变'))
  writeFileSync(path, steps.map((x) => x.mode + ' ' + x.oid).join('\n') + '\n')
} else if (mode === 'message' && message) {
  writeFileSync(path, message + '\n')
} else throw Error(tr('不支持的编辑请求'))

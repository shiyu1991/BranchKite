import { AsyncLocalStorage } from 'node:async_hooks'
import { language, message } from './messages.mjs'

// Multiple panels may share one MCP server. Never set a process-wide language.
const requests = new AsyncLocalStorage()
export const withLocale = (locale, run) => requests.run(language(locale) || 'zh-CN', run)
export const locale = () => requests.getStore() || language(process.env.GTB_SEQUENCE_LOCALE) || 'zh-CN'
export const tr = (source, ...args) => message(locale(), source, ...args)

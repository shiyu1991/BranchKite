// Shared by the editor and the CLI adapter. Offsets refer to the original
// file so that applying a block never rewrites unrelated lines.
const marker = /^(<{7,}|={7,}|\|{7,}|>{7,})(?:[ \t][^\r\n]*)?\r?(?:\n|$)/gm
export const hasMarkers = text => /^(?:<{7,}|={7,}|>{7,}|\|{7,})(?:\s|$)/m.test(text)

export function conflictBlocks(text) {
  const blocks = []
  let block, start
  for (const m of text.matchAll(marker)) {
    const mark = m[1][0]
    const next = m.index + m[0].length
    if (mark === '<' && !block) {
      block = { start: m.index, size: m[1].length, eol: m[0].endsWith('\r\n') ? '\r\n' : '\n' }
    } else if (!block || block.size !== m[1].length) return []
    else if (mark === '|' && block.left === undefined) {
      block.left = text.slice(start, m.index)
    } else if (mark === '=' && !block.divided) {
      if (block.left === undefined) block.left = text.slice(start, m.index)
      else block.base = text.slice(start, m.index)
      block.divided = true
    } else if (mark === '>' && block.divided) {
      blocks.push({ ...block, right: text.slice(start, m.index), end: next })
      block = null
    } else return []
    start = next
  }
  return block ? [] : blocks
}

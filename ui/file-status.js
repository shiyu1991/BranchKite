export const fileLabels = {
  untracked: '未跟踪',
  modified: '已修改',
  added: '已添加',
  copied: '已复制',
  renamed: '已重命名',
  deleted: '已删除',
  recreated: '重建',
  conflict: '冲突',
}

// Working files have index/worktree columns. Diffs use a single letter,
// sometimes followed by a similarity score (e.g. R100).
export function fileStatus({ xy, recreated }, stagedOnly = false) {
  if (xy === '??') return 'untracked'
  if (/U|AA|DD/.test(xy)) return 'conflict'
  if (!stagedOnly && recreated) return 'recreated'
  const code = stagedOnly ? xy[0] : xy.trim()
  if (code.includes('D')) return 'deleted'
  if (code.startsWith('A')) return 'added'
  if (code.startsWith('C')) return 'copied'
  if (code.startsWith('R')) return 'renamed'
  return 'modified'
}

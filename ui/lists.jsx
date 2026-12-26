import { quantity, tr } from './i18n.js'
import { useState, useEffect } from 'preact/hooks'
import { X } from 'lucide-preact'
import { Icon } from './views.jsx'

export function useLists(repo, call, notify) {
  const [data, set] = useState(null),
    [form, edit] = useState(null),
    [saving, lock] = useState(false)
  const branch = repo.current
  useEffect(() => {
    let alive = true
    call('lists', { branch }).then(
      (r) => {
        if (alive) set(r)
      },
      (e) => {
        if (alive) notify(e.message)
      },
    )
    return () => (alive = false)
  }, [repo.root, branch])
  const groups = data?.groups || [],
    thread = data?.thread
  async function save(value) {
    if (saving || !data) return
    lock(true)
    try {
      set(await call('lists', { branch, rev: data.rev, groups: value }))
      edit(null)
    } catch (e) {
      notify(e.message)
      edit(null)
      try {
        set(await call('lists', { branch }))
      } catch {}
    } finally {
      lock(false)
    }
  }
  function move(paths, name) {
    if (name && !groups.some((x) => x.name === name)) return
    save(
      groups.map((g) => ({
        ...g,
        paths:
          g.name === name ? [...new Set([...g.paths, ...paths])] : g.paths.filter((p) => !paths.includes(p)),
      })),
    )
  }
  return { groups, form, edit, move, save, thread, ready: !!data && !saving }
}
export function ListDialog({ model }) {
  const { groups, form, edit, save, move, thread } = model
  const { group, paths } = form
  const [name, write] = useState(group?.name || ''),
    [linked, link] = useState(group?.thread || ''),
    [deleting, remove] = useState(false)
  const value = name.trim()
  const invalid =
    !value || ['更改', '未跟踪', 'Changes', 'Untracked'].includes(value) || groups.some((g) => g !== group && g.name === value)
  return (
    <div
      class="mask"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          edit(null)
        }
      }}
    >
      <form
        class="modal listEdit"
        role="dialog"
        aria-label={tr("变更列表")}
        onSubmit={(e) => {
          e.preventDefault()
          if (deleting) return save(groups.filter((g) => g !== group))
          if (invalid) return
          const item = { name: value, paths: group?.paths || paths || [], thread: linked }
          save(
            group
              ? groups.map((g) => (g === group ? item : g))
              : [
                  ...groups.map((g) => ({ ...g, paths: g.paths.filter((p) => !item.paths.includes(p)) })),
                  item,
                ],
          )
        }}
      >
        <div class="dialog-title">
          {paths ? tr('移动 ') + quantity(paths.length, ' 个文件') : group ? tr('编辑变更列表') : tr('新建变更列表')}
          <i />
          <Icon
            title={tr("关闭")}
            icon={X}
            onClick={(e) => {
              e.preventDefault()
              edit(null)
            }}
          />
        </div>
        {paths && (
          <div class="destinations scroll">
            {['', ...groups.map((g) => g.name)].map((n) => (
              <button type="button" onClick={() => move(paths, n)}>
                {n || tr('默认列表')}
              </button>
            ))}
          </div>
        )}
        {deleting ? (
          <p>{tr('删除「')}{group.name}{tr('」并将文件移回默认列表，磁盘内容保持不变。')}</p>
        ) : (
          <>
            <input
              autoFocus
              placeholder={paths ? tr('或新建变更列表') : tr('变更列表名称')}
              maxLength={56}
              value={name}
              onInput={(e) => write(e.target.value)}
            />
            {thread && (
              <label>
                <input
                  type="checkbox"
                  checked={linked === thread}
                  onChange={(e) => link(e.target.checked ? thread : '')}
                />{' '}
                {tr('关联当前 Codex 会话')}
              </label>
            )}
            {linked && thread !== linked && (
              <button type="button" class="link" onClick={() => link('')}>
                {tr('解除其他会话关联')}
              </button>
            )}
          </>
        )}
        <div class="buttons">
          {group && !deleting && (
            <button type="button" onClick={() => remove(true)}>
              {tr('删除列表')}
            </button>
          )}
          <i />
          <button type="button" onClick={() => edit(null)}>
            {tr('取消')}
          </button>
          <button type="submit" class="primary" disabled={!deleting && invalid}>
            {deleting ? tr('确认删除') : group ? tr('保存') : paths ? tr('新建并移动') : tr('新建')}
          </button>
        </div>
      </form>
    </div>
  )
}

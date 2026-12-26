import { tr } from './i18n.js'
import { useEffect, useRef } from 'preact/hooks'
import { version } from './bridge.js'
export function useBackground({ repo, call, prefs, hub, setHub, notify, live, gate, fetching, chooseTab }) {
  const checked = useRef(new Set())
  useEffect(() => {
    if (!repo) return
    function key(e) {
      if (
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.repeat &&
        !e.isComposing &&
        !e.target?.closest?.('input,textarea,select,[contenteditable=true]') &&
        /^[1-6]$/.test(e.key) &&
        prefs.hotkeys !== false &&
        !document.querySelector('[role=dialog]') &&
        !gate.current
      ) {
        e.preventDefault()
        chooseTab(['branches', 'log', 'changes', 'trees', 'tasks', 'team'][+e.key - 1])
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [repo, prefs.hotkeys])
  useEffect(() => {
    if (!repo || checked.current.has(repo.root) || !prefs.updates) return
    checked.current.add(repo.root)
    call('updates.check')
      .then(async (result) => {
        const item = result.releases[0]
        if (!item || item.version.localeCompare('v' + version, 'en', { numeric: true }) <= 0) return
        if (live.current.repo?.root !== repo.root) return
        if (prefs.download && !result.local.includes(item.version)) await call('updates.download', item)
        if (live.current.repo?.root === repo.root) notify(tr('发现 ') + item.version + tr(' · 请到任务 → 版本查看'))
      })
      .catch(() => notify(tr('版本检查失败，请到任务 → 版本重试')))
  }, [repo?.root, prefs.updates])
  useEffect(() => {
    if (!repo) return
    let closed = false,
      running = false
    const tick = async () => {
      if (
        document.hidden ||
        running ||
        gate.current ||
        fetching.current ||
        document.querySelector('[role=dialog]') ||
        document.activeElement?.matches('input,textarea,select')
      )
        return
      running = true
      try {
        const r = await call('tasks.tick')
        if (!closed && r.oid) notify(tr('已保存定时快照'))
      } catch (e) {
        if (!closed) notify(tr('定时快照未保存 · ') + e.message)
      } finally {
        running = false
      }
    }
    const timer = setInterval(tick, 60000)
    return () => {
      closed = true
      clearInterval(timer)
    }
  }, [repo?.root, repo?.current])
  useEffect(() => {
    if (!repo || !hub?.info || prefs.watch === false) return
    let closed = false,
      timer,
      retries = 0
    const head = repo.refs.find((r) => r.ref === repo.current)
    const prefix = 'refs/remotes/' + hub.info.name + '/'
    const branch = head?.up?.startsWith(prefix) ? head.up.slice(prefix.length) : repo.label
    const poll = async () => {
      if (closed) return
      if (
        document.hidden ||
        gate.current ||
        fetching.current ||
        document.querySelector('[role=dialog],.team fieldset:disabled') ||
        document.activeElement?.matches('input,textarea,select')
      ) {
        timer = setTimeout(poll, 10000)
        return
      }
      try {
        const { board, focus } = await call('team.watch', {
          key: hub.info.key,
          state: hub.board.state,
          page: hub.board.page,
          branch,
        })
        if (!closed && hub.branch === branch) {
          const changed = board.runs.find((x) =>
            hub.board.runs.some((y) => x.id === y.id && x.status !== y.status),
          )
          const assigned = board.prs.find(
            (x) =>
              x.reviewers?.includes(hub.info.account) &&
              !hub.board.prs.some((y) => x.id === y.id && y.reviewers?.includes(hub.info.account)),
          )
          if (changed) notify(tr('流水线 #') + changed.id + ' · ' + changed.status)
          else if (assigned) notify(tr('新的审查请求 · ') + assigned.title)
        }
        if (!closed)
          setHub((old) =>
            old !== hub
              ? old
              : { ...old, warning: '', branch, focus, board: { ...old.board, ...board, at: Date.now() } },
          )
      } catch (e) {
        if (!closed) {
          notify(tr('协作刷新失败 · ') + e.message)
          timer = setTimeout(poll, Math.min(300000, 30000 * 2 ** retries++))
        }
      }
    }
    const running = hub.board.runs.some((x) =>
      ['running', 'pending', 'in_progress', 'queued'].includes(x.status),
    )
    timer = setTimeout(poll, hub.branch !== branch ? 1500 : running ? 30000 : 120000)
    return () => {
      closed = true
      clearTimeout(timer)
    }
  }, [hub, repo?.root, repo?.current, repo?.refs.find((x) => x.ref === repo.current)?.up, prefs.watch])
}

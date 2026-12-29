import { useEffect, useRef, useState } from 'preact/hooks'
import { ArrowDownToLine, ArrowRight, LoaderCircle, RefreshCw } from 'lucide-preact'
import { tr, locale } from './i18n.js'
import { version } from './bridge.js'

export function usePluginUpdates({ repo, call, prefs, live, gate, fetching }) {
  const [info, set] = useState(null)
  const [busy, working] = useState('')
  const [error, fail] = useState('')
  const request = useRef(0)
  const root = repo?.root
  const legacy = prefs.updates === false ? 'manual' : prefs.updates && prefs.download ? 'download' : undefined
  const lastInteraction = useRef(Date.now())
  const active = useRef(false)

  async function run(op, data = {}, background = false) {
    if (!root || (active.current && op !== 'mode')) return
    const id = ++request.current
    const current = () => id === request.current && root === live.current.repo?.root
    active.current = true
    if (!background) fail('')
    working(op === 'status' ? '' : op)
    try {
      const result = await call('updates.' + op, { legacy, ...data })
      if (current()) {
        set(result)
        if (op !== 'status') fail('')
      }
    } catch (e) {
      if (current() && !background) {
        fail(e.message)
        if (op === 'refresh' || op === 'stage' || op === 'downloadLatest') {
          const status = await call('updates.status', { legacy }).catch(() => null)
          if (current() && status) set(status)
        }
      }
    } finally {
      if (current()) {
        active.current = false
        working('')
      }
    }
  }

  useEffect(() => {
    set(null)
    fail('')
    working('')
    if (!root) return
    run('status')
    const mark = () => { lastInteraction.current = Date.now() }
    const events = ['keydown', 'pointerdown', 'input', 'wheel']
    for (const name of events) window.addEventListener(name, mark, { capture: true, passive: true })
    return () => {
      request.current++
      active.current = false
      for (const name of events) window.removeEventListener(name, mark, true)
    }
  }, [root])

  useEffect(() => {
    if (!root) return
    const tick = () => {
      const panel = live.current
      if (document.hidden || active.current || gate.current || fetching.current || panel.dialog ||
        panel.busy || panel.menu || panel.quick || panel.repo?.operation ||
        document.querySelector('[role=dialog],fieldset[disabled]') ||
        document.activeElement?.matches('input,textarea,select,[contenteditable=true]') ||
        Date.now() - lastInteraction.current < 10000) return
      // The server throttles network checks globally, including across projects.
      run('poll', {}, true)
    }
    const first = setTimeout(tick, 12000)
    const timer = setInterval(tick, 60000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [root, legacy])

  const badge = info && (info.snooze || 0) <= Date.now() &&
    (info.problem === 'install' || info.queued || (info.mode !== 'manual' && info.update))
  return { info, busy, error, run, badge }
}

export function UpdateBadge({ model, disabled, onClick }) {
  if (!model.badge) return null
  const { problem, queued, downloaded, latest } = model.info
  const failed = problem === 'install'
  const title = failed ? tr('检查升级状态')
    : queued ? tr('{0} 已就绪。正在等待所有插件服务退出后安装。', latest)
      : downloaded ? tr('已下载 {0}', latest) : tr('发现新版本 {0}', latest)
  const label = failed ? tr('升级异常')
    : queued ? tr('待安装 {0}', latest)
      : downloaded ? tr('已下载 {0}', latest) : tr('新版 {0}', latest)
  return (
    <button type="button" class={'updateBadge' + (failed ? ' warning' : '')}
      title={title} aria-label={title} aria-haspopup="dialog" disabled={disabled} onClick={onClick}>
      {label}
    </button>
  )
}

export function UpdateDownload({ model, close }) {
  const { info, busy, error, run } = model
  useEffect(() => { run('status') }, [])
  useEffect(() => {
    if (info?.snooze > Date.now()) close()
  }, [info?.snooze])
  if (!info) return <p role="status">{error || tr('处理中…')}</p>
  const { latest, downloaded, queued, problem, mode, update } = info
  const request = (op) => run(op, { version: latest, confirm: true })
  const message = problem === 'install' ? tr('上次升级未完成，已暂停自动安装。请到「任务 → 版本」检查。')
    : queued ? tr('{0} 已就绪。正在等待所有插件服务退出后安装。', latest)
      : !update ? tr('已是最新版本')
        : downloaded ? tr('已下载并校验。确认后将在最后一个插件服务退出时安装，不会重启 Codex。')
          : tr('从官方仓库下载并校验本次更新。下载后由你确认是否安装。')
  return (
    <div class="updateDownload">
      <strong>BranchKite for Codex</strong>
      <div class="updateVersions">
        <span>{tr('当前版本')}<b>v{version}</b></span>
        {update && <><ArrowRight size={16} /><span>{tr('新版本')}<b class="good">{latest}</b></span></>}
      </div>
      {error ? <p class="warn" role="alert">{error}</p> :
        <p role="status" class={problem === 'install' ? 'warn' : ''}>{message}</p>}
      <div class="buttons right">
        {queued ? (
          <button type="button" disabled={!!busy} onClick={() => run('mode', { mode: mode === 'auto' ? 'notify' : mode })}>
            {mode === 'auto' ? tr('取消安装并改为仅提醒') : tr('取消待安装更新')}
          </button>
        ) : update ? (
          <>
            <button type="button" class="link" disabled={!!busy} onClick={() => run('later')}>{tr('明天提醒')}</button>
            <button type="button" class="primary" disabled={!!busy}
              onClick={() => request(downloaded ? 'stage' : 'downloadLatest')}>
              {busy ? <LoaderCircle class="spin" size={14} /> : !downloaded && <ArrowDownToLine size={14} />}
              {busy === 'downloadLatest' ? tr('正在下载并校验…') : busy ? tr('处理中…')
                : downloaded ? tr('确认退出后安装') : tr('下载更新')}
            </button>
          </>
        ) : null}
        {(queued || !update) && <button type="button" class="primary" onClick={close}>{tr('知道了')}</button>}
      </div>
    </div>
  )
}

export function UpdatePreferences({ model }) {
  const { info, busy, error, run } = model
  const [confirm, ask] = useState('')
  // Another window can change or cancel the shared policy.
  useEffect(() => { run('status') }, [])
  const mode = info?.mode || 'notify'
  const change = (next) => {
    ask('')
    run('mode', { mode: next, confirm: next === 'auto' })
  }
  const status = info?.problem === 'install'
    ? tr('上次升级未完成，已暂停自动安装。请到「任务 → 版本」检查。')
    : info?.queued ? tr('{0} 已就绪。正在等待所有插件服务退出后安装。', info.latest)
      : info?.problem === 'download' ? tr('下载或校验失败，请重新检查更新。')
        : info?.problem === 'check' ? tr('上次检查失败，请稍后重试。')
          : info?.update ? tr(info.downloaded ? '已下载 {0}' : '发现新版本 {0}', info.latest)
            : info?.checked ? tr('已是最新版本') : ''
  return (
    <section class="updatePrefs">
      <div class="updateLine">
        <b>{tr('插件更新')}</b>
        <button class="link" type="button" disabled={!!busy} onClick={() => run('refresh')}>
          {busy ? <LoaderCircle class="spin" size={13} /> : <RefreshCw size={13} />}
          {busy === 'stage' ? tr('正在准备更新…') : busy ? tr('处理中…') : tr('检查更新')}
        </button>
      </div>
      <select aria-label={tr('插件更新')} value={confirm === 'auto' ? 'auto' : mode}
        disabled={!info || busy === 'mode'}
        onChange={(e) => e.currentTarget.value === 'auto' ? ask('auto') : change(e.currentTarget.value)}>
        <option value="manual">{tr('仅手动检查')}</option>
        <option value="notify">{tr('有新版本时提醒')}</option>
        <option value="download">{tr('自动下载，手动安装')}</option>
        <option value="auto">{tr('自动下载并在退出后安装')}</option>
      </select>
      <small class="muted">
        {mode === 'manual' ? tr('仅在手动检查时访问 GitHub。')
          : tr('适用于所有项目。面板空闲时每天检查一次 GitHub 正式版。')}
        {' '}{tr('更改立即生效。')}
      </small>
      {error ? <p class="warn" role="alert">{error}</p> : status &&
        <p role="status" class={info?.problem ? 'warn' : info?.update ? 'linkColor' : 'muted'}>{status}</p>}
      {info?.checked > 0 && <small class="muted">{tr('上次检查 {0}', new Date(info.checked).toLocaleString(locale()))}</small>}
      {confirm ? (
        <>
          <p>{tr('将从 BranchKite for Codex 官方仓库下载并校验更新，在最后一个插件服务退出后安装。不会强制重启 Codex。')}</p>
          <div class="buttons right">
            <button type="button" onClick={() => ask('')}>{tr('取消')}</button>
            <button type="button" class="primary" disabled={!!busy} onClick={() => {
              if (confirm === 'auto') change('auto')
              else {
                run('stage', { confirm: true, version: confirm })
                ask('')
              }
            }}>{confirm === 'auto' ? tr('开启自动升级') : tr('确认升级到 {0}', confirm)}</button>
          </div>
        </>
      ) : info?.queued ? (
        <button type="button" class="link" disabled={!!busy} onClick={() => change(mode === 'auto' ? 'notify' : mode)}>
          {mode === 'auto' ? tr('取消安装并改为仅提醒') : tr('取消待安装更新')}
        </button>
      ) : info?.update ? (
        <div class="buttons">
          <button type="button" disabled={!!busy} onClick={() => ask(info.latest)}>
            <ArrowDownToLine size={13} />{tr('退出后升级至 {0}', info.latest)}
          </button>
          {model.badge && <button type="button" class="link" disabled={!!busy} onClick={() => run('later')}>
            {tr('明天提醒')}
          </button>}
        </div>
      ) : null}
    </section>
  )
}

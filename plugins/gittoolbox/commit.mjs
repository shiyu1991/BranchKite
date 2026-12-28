import { tr } from './i18n.mjs'
import { secret, sensitive } from './safety.mjs'
import { enforce } from './policy.mjs'
import { generateDraft } from './draft.mjs'
const drafts = new WeakMap()
import { randomUUID, createHash } from 'node:crypto'
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const pending = new WeakMap()
const digest = (s) => createHash('sha256').update(s).digest('hex')
const diff = [
  'diff',
  '--no-color',
  '--no-ext-diff',
  '--no-textconv',
  '--no-renames',
  '--src-prefix=a/',
  '--dst-prefix=b/',
  '--no-relative',
]
const ensure = (ok, msg) => {
  if (!ok) throw Error(msg)
}
const maxText = 180000
// A copy has no deletion at its source. A rename owns the deletion, never
// the contents of a new file that happens to occupy the old name.
const filePaths = (f) => (f.from && f.xy.includes('R') ? [f.from, f.path] : [f.path])
function entry(state, path) {
  const f = state.changes.find((c) => c.path === path)
  ensure(f && !path.endsWith('/'), tr('文件状态已变化或包含嵌套仓库，请刷新。'))
  return f
}
async function temp(repo, fn) {
  const dir = await mkdtemp(join(tmpdir(), 'gittoolbox-'))
  const index = join(dir, 'index'),
    patch = join(dir, 'selection.patch')
  const run = (args, opts = {}) => repo.run(args, { ...opts, index, write: true })
  try {
    return await fn(run, patch)
  } finally {
    for (const file of [patch, index, index + '.lock']) await unlink(file).catch(() => {})
    await rmdir(dir).catch(() => {})
  }
}
const init = (run, s) => run(['read-tree', ...(s.oid ? [s.oid] : ['--empty'])])
async function preview(repo, state, f, staged) {
  const paths = filePaths(f)
  if (f.recreated && !staged) {
    const text = await temp(repo, async (run) => {
      await init(run, state)
      await run(['add', '--', f.path])
      return run([...diff, '--cached', '--', f.path])
    })
    return {
      text: text.slice(0, maxText),
      partial: false,
      hash: digest(text),
      shortened: text.length > maxText,
    }
  }
  const raw =
    f.xy === '??'
      ? await repo.run([...diff, '--no-index', '--', '/dev/null', f.path])
      : staged || !state.oid
        ? await repo.run([...diff, '--cached', '--', ...paths])
        : await repo.run([...diff, state.oid, '--', ...paths])
  const text = raw.slice(0, maxText)
  const partial =
    f.xy === ' M' &&
    !staged &&
    raw.length <= maxText &&
    !raw.includes('\uFFFD') &&
    !/^old mode|^new mode/m.test(raw) &&
    /^@@ /m.test(raw)
  return { text, partial, hash: digest(raw), shortened: raw.length > maxText }
}
// Only use indices from the UI. Reconstruct the patch from Git's own output.
export function selectLines(raw, ids) {
  const wanted = new Set(ids)
  const lines = raw.split('\n')
  ensure(
    wanted.size > 0 &&
      ids.every(
        (i) =>
          Number.isInteger(i) &&
          i >= 0 &&
          /^[+-]/.test(lines[i]) &&
          i > lines.findIndex((l) => l.startsWith('@@ ')),
      ),
    tr('选区失效。'),
  )
  const start = lines.findIndex((l) => l.startsWith('@@ '))
  const result = lines.slice(0, start).filter((l) => !l.startsWith('index '))
  let block = [],
    used = false,
    skip = false
  for (let i = start; i < lines.length; i++) {
    const line = lines[i]
    if (line.startsWith('@@ ')) {
      if (used) result.push(...block)
      block = [line]
      used = false
      skip = false
      continue
    }
    if (line.startsWith('\\') && skip) continue
    skip = false
    if (/^[+-]/.test(line)) {
      if (wanted.has(i)) used = true
      else if (line.startsWith('+')) {
        skip = true
        continue
      } else {
        block.push(' ' + line.slice(1))
        continue
      }
    }
    if (i !== lines.length - 1 || line) block.push(line)
  }
  if (used) result.push(...block)
  return result.join('\n') + '\n'
}
async function build(repo, s, d, run, patch) {
  const { items, action } = d
  ensure(['commit', 'stage', 'unstage', 'stash', 'restore', 'applyStash'].includes(action), tr('未知操作。'))
  ensure(
    s.current && !s.operation && !s.changes.some((x) => /U|AA|DD/.test(x.xy)),
    tr('请先检出本地分支并完成正在进行的 Git 操作。'),
  )
  ensure(s.stamp === d.stamp, tr('分支或文件列表已变化，请刷新。'))
  ensure(!d.amend || action === 'commit', tr('修正参数无效。'))
  const indexTree = (await repo.run(['write-tree'])).trim()
  const message = String(d.message || '').trim()
  const base = { action, root: s.root, branch: s.label, stamp: s.stamp, indexTree }
  if (action === 'applyStash') {
    ensure(!s.changes.length, tr('应用储藏前请先清理工作区。'))
    const stash = (await repo.run(['rev-parse', '--verify', 'refs/stash'])).trim()
    return { ...base, stash, summary: tr('恢复最近的储藏并保留备份 · ') + stash.slice(0, 8) }
  }
  ensure(Array.isArray(items) && (items.length || (d.amend && action === 'commit')), tr('请勾选要处理的文件。'))
  const selected = items.map((item) => entry(s, item.path))
  const chosen = new Set(selected.map((f) => f.path))
  ensure(
    !s.changes.some((f) => f.from && f.xy.includes('R') && chosen.has(f.from) && !chosen.has(f.path)),
    tr('原路径已被重新创建，请先处理对应的重命名，或同时选择两个文件。'),
  )
  const paths = [...new Set(selected.flatMap(filePaths))]
  ensure(!paths.some((p) => p.includes('\0')) && paths.join(' ').length < 24000, tr('文件列表过长，请分批操作。'))
  ensure(new Set(items.map((i) => i.path)).size === items.length, tr('请勿重复选择文件。'))
  if (action === 'stage')
    ensure(
      !selected.some((f) => ![' ', '?'].includes(f.xy[0]) && f.xy[1] !== ' '),
      tr('该文件有未暂存与已暂存的不同版本，请先提交或取消暂存。'),
    )
  if (action === 'commit') {
    if (!d.previewOnly) await enforce(repo, s.label, message)
    ensure(message && message.length < 12000 && !message.includes('\0'), tr('请填写有效的提交说明。'))
    ensure(!d.amend || s.oid, tr('没有可修正的提交。'))
  }
  const deletedAdd = selected.some((f) => f.xy === 'AD')
  ensure(!deletedAdd || action === 'unstage', tr('请先取消暂存新增后又删除的文件。'))
  const staged = !!d.staged && action === 'commit'
  const partial = items.filter((i) => i.lines)
  ensure(!partial.length || (!staged && ['commit', 'stage'].includes(action)), tr('此操作仅支持完整文件。'))
  await init(run, s)
  const full = selected.filter((_, i) => !items[i].lines)
  if (full.length) {
    if (staged || action === 'unstage') {
      ensure(
        selected.every((f) => ![' ', '?'].includes(f.xy[0])),
        tr('请只勾选已暂存的文件。'),
      )
      await run(['restore', '--staged', '--source=' + indexTree, '--', ...paths])
    } else {
      const picked = new Set(full.map((f) => f.path))
      const remove = full.filter((f) => f.from && f.xy.includes('R') && !picked.has(f.from))
      if (remove.length)
        await run(['update-index', '--force-remove', '--', ...remove.map((f) => f.from)])
      await run(['add', '-A', '--', ...picked])
    }
  }
  for (const item of partial) {
    const p = await preview(repo, s, entry(s, item.path), false)
    ensure(p.partial && p.hash === item.hash, tr('代码已变化，请重新选择代码块。'))
    await writeFile(patch, selectLines(p.text, item.lines))
    await run(['apply', '--cached', '--recount', '--whitespace=nowarn', patch])
  }
  const tree = (await run(['write-tree'])).trim()
  const raw = await run([...diff, '--cached', '--stat'])
  const patchText = await run([...diff, '--cached', '--patch'])
  const risks = paths.filter((p) => sensitive.test(p))
  if (patchText.split('\n').some((line) => line.startsWith('+') && secret(line)))
    risks.push(tr('新增内容疑似包含访问密钥'))
  if (action === 'commit') {
    ensure(d.amend || raw.trim(), tr('所选内容没有有效改动。'))
    if (!staged)
      ensure(
        !selected.some((f) => f.xy[0] !== ' ' && f.xy[0] !== '?' && f.xy[1] !== ' '),
        tr('包含部分暂存文件，请选“仅暂存内容”或先整理暂存区。'),
      )
  }
  if (['stash', 'restore'].includes(action)) {
    ensure(s.oid, tr('首次提交后才能储藏。'))
    ensure(
      !s.changes.some((f) => ![' ', '?'].includes(f.xy[0]) && !paths.includes(f.path)),
      tr('存在未选中的暂存文件，请先提交或取消暂存后再储藏。'),
    )
    ensure(
      !selected.some((f) => f.from || f.xy === 'AD' || f.recreated),
      tr('请先处理重命名或新增后删除的文件。'),
    )
  }
  const summary = {
    commit: d.amend ? tr('修正上次提交，原提交编号会改变') : tr('创建本地提交'),
    stage: tr('暂存所选改动'),
    unstage: deletedAdd
      ? tr('取消暂存。部分新增文件已在工作区删除，取消后将移除暂存版本，不会恢复工作区文件。')
      : tr('取消暂存，保留工作区文件'),
    stash: tr('储藏所选文件并从工作区移出'),
    restore: tr('撤销所选文件的改动，先保存到 Git 储藏'),
  }[action]
  return {
    ...base,
    summary,
    tree,
    paths,
    stat: raw.slice(0, 4500),
    text: patchText.slice(0, maxText),
    shortened: patchText.length > maxText,
    risks,
    message,
    staged,
    amend: !!d.amend,
    old: s.oid,
  }
}
async function execute(repo, plan, run) {
  const { action, paths, tree } = plan
  const git = (args) => repo.run(args, { write: true, timeout: 55000 })
  if (action === 'applyStash') await git(['stash', 'apply', '--index', plan.stash])
  else if (action === 'stash' || action === 'restore') {
    const existing = (await repo.run(['rev-parse', '--verify', '-q', 'refs/stash'], { allow: [1] })).trim()
    await git([
      'stash',
      'push',
      '--include-untracked',
      '-m',
      action === 'stash' && plan.message
        ? plan.message.slice(0, 240)
        : 'BranchKite for Codex ' + plan.branch + ' ' + action,
      '--',
      ...paths,
    ])
    const now = (await repo.run(['rev-parse', '--verify', 'refs/stash'])).trim()
    ensure(now !== existing, tr('储藏未生成，请检查工作区。'))
    return { notice: tr('已保存到储藏 ') + now.slice(0, 8) }
  } else if (action === 'unstage') {
    if (plan.old) await git(['restore', '--staged', '--source=' + plan.old, '--', ...paths])
    else await git(['rm', '--cached', '-q', '--', ...paths])
  } else if (action === 'stage') {
    await git(['reset', '--quiet', tree, '--', ...paths])
  } else {
    await run(['commit', ...(plan.amend ? ['--amend'] : []), '-m', plan.message], { timeout: 55000 })
    const oid = (await repo.run(['rev-parse', 'HEAD'])).trim()
    try {
      ensure((await repo.run(['rev-parse', 'HEAD^{tree}'])).trim() === tree, tr('钩子修改了提交内容'))
      ensure((await repo.run(['write-tree'])).trim() === plan.indexTree, tr('暂存区被其他操作修改'))
      if (!plan.staged && paths.length) await git(['reset', '--quiet', oid, '--', ...paths])
    } catch (e) {
      throw Error(tr('已提交 ') + oid.slice(0, 8) + tr('，请检查暂存区，勿重复提交。') + e.message)
    }
    return { oid, notice: tr('已提交 ') + oid.slice(0, 8) }
  }
  return {
    notice: action === 'applyStash' ? tr('已恢复储藏，备份仍保留') : action === 'stage' ? tr('已暂存') : tr('已取消暂存'),
  }
}
export async function commitTool(repo, op, data) {
  if (op === 'draftPreview' || op === 'draftGenerate') {
    const saved = drafts.get(repo)
    const send = op === 'draftGenerate'
    if (send) {
      ensure(saved && saved.ticket === data.ticket && Date.now() < saved.until, tr('草稿预览已失效。'))
      drafts.delete(repo)
    }
    const input = send
      ? saved.input
      : {
          items: data.items,
          stamp: data.stamp,
          staged: data.staged,
          action: 'commit',
          message: 'draft',
          previewOnly: true,
        }
    const p = await temp(repo, async (run, patch) => build(repo, await repo.state(), input, run, patch))
    ensure(!p.shortened && p.text.length <= 48000, tr('选中内容过大，请减少文件或代码块。'))
    ensure(!p.risks.length && !secret(p.text), tr('差异包含疑似敏感内容，已停止 AI 起草。'))
    p.examples = p.old
      ? (await repo.run(['log', '-5', '--format=%s', p.old]))
          .trim()
          .split('\n')
          .filter((v) => !secret(v))
          .map((v) => v.slice(0, 120))
      : []
    if (send) {
      ensure(JSON.stringify(saved.p) === JSON.stringify(p), tr('内容已变化，请重新预览。'))
      return generateDraft(p, data.style)
    }
    const ticket = randomUUID()
    drafts.set(repo, { ticket, p, input, until: Date.now() + 90000 })
    return { ...p, action: 'ai', summary: tr('审阅 AI 起草内容'), ticket }
  }
  if (op === 'last') return { message: (await repo.run(['log', '-1', '--format=%B'])).trim() }
  if (op === 'file') {
    const s = await repo.state()
    return preview(repo, s, entry(s, data.path), !!data.staged)
  }
  if (op === 'prepare') {
    data = { ...data, previewOnly: false }
    const p = await temp(repo, async (run, patch) => build(repo, await repo.state(), data, run, patch))
    const key = randomUUID()
    pending.set(repo, { key, data, p, until: Date.now() + 90000 })
    return { ...p, ticket: key }
  }
  ensure(op === 'apply', tr('未知操作。'))
  return repo.exclusive(async () => {
    const saved = pending.get(repo)
    ensure(saved && saved.key === data.ticket && saved.until > Date.now(), tr('确认已失效，请重新预览。'))
    pending.delete(repo)
    return temp(repo, async (run, patch) => {
      const check = await build(repo, await repo.state(), saved.data, run, patch)
      ensure(JSON.stringify(check) === JSON.stringify(saved.p), tr('内容或暂存区已更新，请重新预览。'))
      ensure(!check.risks?.length || data.ack === true, tr('请先核实敏感内容。'))
      return execute(repo, check, run)
    })
  })
}

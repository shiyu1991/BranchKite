import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, readFileSync, writeFileSync, existsSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { nextPlugin } from './update-fixture.mjs'
import { setTimeout as wait } from 'node:timers/promises'
import { finishUpdate, latestRelease, manage, manualSwitch } from '../plugins/gittoolbox/update-manager.mjs'
import { available, installVersion, tools } from '../plugins/gittoolbox/updates.mjs'
import { fixture } from './fixture.mjs'
import { launch } from './transport.mjs'

const oid = 'a'.repeat(40)
const version = 'v9.1.0'
const candidate = { version, oid }
function temporary(t) {
  mkdirSync('test-results', { recursive: true })
  const home = mkdtempSync(resolve('test-results', 'update-'))
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }))
  return home
}

test('only published stable BranchKite for Codex releases with complete assets qualify', async () => {
  const release = {
    tag_name: version, target_commitish: oid, published_at: new Date().toISOString(),
    draft: false, prerelease: false,
    html_url: 'https://github.com/shiyu1991/BranchKiteForCodex/releases/tag/' + version,
    assets: ['BranchKiteForCodex-windows.zip', 'BranchKiteForCodex-demo.html', 'SHA256SUMS.txt'].map(name =>
      ({ name, state: 'uploaded', digest: 'sha256:' + 'b'.repeat(64) })),
  }
  const check = (extra) => latestRelease(async (url, options) => {
    assert.equal(url, 'https://api.github.com/repos/shiyu1991/BranchKiteForCodex/releases/latest')
    assert.equal(options.redirect, 'error')
    return Response.json({ ...release, ...extra })
  })
  assert.deepEqual(await check({}), candidate)
  await assert.rejects(check({ assets: release.assets.map(a => ({ ...a, name: a.name.replace('ForCodex', '') })) }))
  for (const change of [{ draft: true }, { prerelease: true }, { assets: release.assets.slice(1) },
    { target_commitish: 'main' }, { html_url: 'https://example.org' }, { tag_name: 'v9.1.0-beta' }])
    await assert.rejects(check(change))
})

test('default notify, global cooldown, manual mode, snooze and failure backoff', async (t) => {
  const home = temporary(t)
  let calls = 0
  const latest = async () => { calls++; return candidate }
  const run = (op, data = {}, service = { latest }) => manage(home, 'v1.3.0', op, data, service)
  assert.equal((await run('status')).mode, 'notify')
  await run('poll', { legacy: 'manual' })
  assert.equal(calls, 0)
  assert.equal((await run('poll')).update, true)
  assert.ok((await run('later')).snooze > Date.now())
  await run('poll')
  assert.equal(calls, 1)
  await assert.rejects(run('mode', { mode: 'auto' }))
  await assert.rejects(run('stage', { version }))
  await run('mode', { mode: 'manual' })
  await run('poll', { legacy: 'download' })
  assert.equal(calls, 1)
  assert.equal((await run('refresh')).mode, 'manual')
  assert.equal(calls, 2)
  await run('mode', { mode: 'notify' })
  const error = await run('poll', {}, { latest: async () => { throw Error('offline') } })
  assert.equal(error.problem, 'check')
  assert.ok(error.next > Date.now())
  await run('poll')
  assert.equal(calls, 2)
  assert.equal((await run('refresh')).problem, undefined)
  assert.equal(calls, 3)
})

test('changing mode cancels in-flight work and competing checks do not duplicate downloads', async (t) => {
  const home = temporary(t)
  const run = (op, data = {}, service) => manage(home, 'v1.3.0', op, data, service)
  await run('mode', { mode: 'auto', confirm: true })
  const started = Promise.withResolvers(), resume = Promise.withResolvers()
  const inflight = run('poll', {}, { latest: () => { started.resolve(); return resume.promise } })
  await started.promise
  await assert.rejects(run('poll', {}, { latest: () => assert.fail() }))
  await run('mode', { mode: 'manual' })
  resume.resolve(candidate)
  const result = await inflight
  assert.equal(result.mode, 'manual')
  assert.equal(result.update, false)
  assert.equal(await finishUpdate(home), false)
})

test('a download requires a matching release and cannot cancel another window’s installation', async t => {
  const home = temporary(t)
  const current = 'v1.4.3'
  const request = { version, confirm: true }
  const run = (op, data = {}, latest = async () => candidate) =>
    manage(home, current, op, data, { latest, cli: () => assert.fail('unexpected download') })
  await run('poll')
  await assert.rejects(run('downloadLatest', { version }), /确认已过期/)
  await assert.rejects(run('downloadLatest', { ...request, version: 'v8.0.0' }), /确认已过期/)
  const changed = async () => ({ ...candidate, oid: 'b'.repeat(40) })
  await assert.rejects(run('downloadLatest', request, changed), /标签发生变化/)
  assert.equal((await run('status')).downloaded, false)
  const file = join(home, 'gittoolbox-releases', 'updates.json')
  const pending = { ...candidate, current, once: true }
  const queued = JSON.stringify({ mode: 'notify', latest: candidate, staged: pending, pending })
  writeFileSync(file, queued)
  await assert.rejects(run('downloadLatest', request, changed), /确认已过期/)
  assert.equal(readFileSync(file, 'utf8'), queued)
  await run('mode', { mode: 'notify' })
  const started = Promise.withResolvers(), resume = Promise.withResolvers()
  const inflight = run('downloadLatest', request, () => { started.resolve(); return resume.promise })
  await started.promise
  await run('mode', { mode: 'manual' })
  resume.resolve(candidate)
  assert.equal((await inflight).mode, 'manual')
  assert.equal((await run('status')).queued, false)
})

test('a manual upgrade cannot leave an old one-time request showing as queued on a new version', async (t) => {
  const home = temporary(t)
  const prior = { ...candidate, current: 'v1.4.3', once: true }
  const folder = join(home, 'gittoolbox-releases')
  mkdirSync(folder)
  writeFileSync(join(folder, 'updates.json'), JSON.stringify({
    mode: 'notify', latest: candidate, staged: prior, pending: prior, checked: Date.now(), next: Date.now() + 60000,
  }))
  assert.equal((await manage(home, 'v1.4.3', 'status')).queued, true)
  const live = await manage(home, 'v1.4.5', 'status')
  assert.equal(live.queued, false)
  assert.equal(live.downloaded, true)
  assert.equal(live.update, true)
})

test('manual rollback cancels a scheduled automatic upgrade and changes the policy to notify', async (t) => {
  const home = temporary(t)
  const run = (op, data = {}) => manage(home, 'v1.3.0', op, data)
  await run('mode', { mode: 'auto', confirm: true })
  const path = join(home, 'gittoolbox-releases', 'updates.json')
  const state = { ...JSON.parse(readFileSync(path)), pending: { ...candidate, current: 'v1.3.0' }, latest: candidate }
  writeFileSync(path, JSON.stringify(state))
  assert.ok((await run('status')).queued)
  await manualSwitch(home, 'v1.3.0', 'v1.2.2')
  assert.equal((await run('status')).mode, 'notify')
  assert.equal((await run('status')).queued, false)
})

test('installation rolls back if only the panel matches but the selected source or service does not', async t => {
  const home = temporary(t)
  const folder = join(home, 'gittoolbox-releases')
  const root = process.cwd()
  const { dir, destination, tag, next } = nextPlugin(root, { releases: folder })
  const cache = join(home, 'plugins/cache/branchkite-local/branchkite-codex', next)
  cpSync(dir, cache, { recursive: true })
  let registered = root
  const current = 'v' + JSON.parse(readFileSync('package.json')).version
  const selected = {
    pluginId: 'branchkite-codex@branchkite-local', enabled: true, installed: true,
    version: next, source: { source: 'local', path: join(root, 'plugins/gittoolbox') },
  }
  const cli = async (cmd, op, path) => {
    if (cmd === 'marketplace' && op === 'add') registered = path
    if (cmd === 'list') return JSON.stringify({ installed: [selected] })
  }
  const install = () => installVersion({ root, current, previous: [], folder },
    { version: tag, path: destination }, home, cli)
  await assert.rejects(install(), /回退/)
  assert.equal(registered, root)
  selected.source.path = dir
  writeFileSync(join(cache, 'server.mjs'), 'previous service')
  await assert.rejects(install(), /回退/)
  assert.equal(registered, root)
  writeFileSync(join(cache, 'server.mjs'), readFileSync(join(dir, 'server.mjs')))
  await install()
  assert.equal(registered, destination)
})

test('an unavailable Windows launcher pauses a queued update instead of reporting ready', {
  skip: process.platform !== 'win32' || !process.env.CODEX_EXE,
}, async (t) => {
  const home = temporary(t)
  const { cli } = tools(home)
  await cli('marketplace', 'add', process.cwd())
  await cli('add', 'branchkite-codex@branchkite-local')
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
  const current = 'v' + pkg.version
  const folder = join(home, 'gittoolbox-releases')
  mkdirSync(folder, { recursive: true })
  const staged = { ...candidate, current, root: process.cwd() }
  writeFileSync(join(folder, 'updates.json'), JSON.stringify({
    mode: 'auto', checked: Date.now(), latest: candidate, staged, pending: staged,
  }))
  const path = join(home, 'plugins', 'cache', 'branchkite-local', 'branchkite-codex', pkg.version, 'server.mjs')
  // Only the test server sees a Windows directory without the launcher.
  const systemRoot = Object.keys(process.env).find(name => name.toLowerCase() === 'systemroot')
  const server = await launch({ dir: home, cwd: home }, { GTB_TEST_SERVER: path, [systemRoot]: home })
  let info
  try {
    for (let i = 0; i < 25; i++) {
      info = await manage(home, current, 'status')
      if (!info.queued) break
      await wait(100)
    }
  } finally { await server.close() }
  assert.equal(info.queued, false)
  assert.equal(info.problem, 'install')
  assert.equal(JSON.parse(readFileSync(join(folder, 'updates.json'))).installStep, 'launch')
  assert.equal(info.mode, 'notify')
  assert.equal(info.downloaded, true)
  assert.equal((await available(home, cli)).current, current)
})

test('two cached Codex servers defer a verified update to the final exit', {
  skip: !process.env.CODEX_EXE, timeout: 90000,
}, async (t) => {
  const f = fixture()
  let a, b
  t.after(async () => {
    await a?.close()
    await b?.close()
    f.clean()
  })
  const home = f.dir
  const { cli, git } = tools(home)
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
  const { dir, next, tag } = nextPlugin(process.cwd(), { checkout: f.cwd })
  f.run('add', '--', '.agents', 'plugins')
  f.run('commit', '-m', 'next isolated plugin')
  f.run('tag', '-a', tag, '-m', 'test')
  f.run('push', 'origin', tag)
  const remote = f.run('remote', 'get-url', 'origin')
  const release = { version: tag, oid: f.run('rev-parse', 'HEAD') }
  const service = { cli, latest: async () => release, git: (...args) => {
    if (args[0] === 'clone') {
      assert.equal(args.at(-2), 'https://github.com/shiyu1991/BranchKiteForCodex.git')
      args[args.length - 2] = remote
    }
    return git(...args)
  } }
  const run = (op, data = {}) => manage(home, 'v' + pkg.version, op, data, service)
  await cli('marketplace', 'add', process.cwd())
  await cli('add', 'branchkite-codex@branchkite-local')
  const cache = join(home, 'plugins', 'cache', 'branchkite-local', 'branchkite-codex')
  const previous = process.env.GTB_TEST_SERVER
  process.env.GTB_TEST_SERVER = join(cache, pkg.version, 'server.mjs')
  try {
    assert.equal((await run('poll')).downloaded, false)
    const download = () => run('downloadLatest', { version: tag, confirm: true })
    const only = await download()
    assert.ok(only.downloaded && !only.queued && only.mode === 'notify')
    assert.equal(await finishUpdate(home, service), false)
    await run('mode', { mode: 'auto', confirm: true })
    const again = await download()
    assert.ok(again.downloaded && !again.queued && again.mode === 'auto')
    await run('mode', { mode: 'download' })
    const fetched = await run('poll')
    assert.equal(fetched.problem, undefined)
    assert.ok(fetched.downloaded && !fetched.queued)
    assert.equal((await run('stage', { version: tag, confirm: true })).queued, true)
    await run('mode', { mode: 'manual' })
    assert.equal(await finishUpdate(home, service), false)
    await run('mode', { mode: 'auto', confirm: true })
    assert.ok((await run('poll')).queued)
    await assert.rejects(manage(home, 'v' + pkg.version, 'stage', { version: tag, confirm: true },
      { ...service, latest: async () => ({ version: tag, oid }) }))
    assert.equal((await run('status')).queued, false)
    assert.equal((await run('refresh')).queued, true)
    const staged = join(home, 'gittoolbox-releases', tag, 'plugins', 'gittoolbox', 'server.mjs')
    const original = readFileSync(staged)
    writeFileSync(staged, 'changed')
    assert.equal(await finishUpdate(home, service), false)
    assert.equal((await run('status')).mode, 'notify')
    assert.equal((await run('status')).problem, 'install')
    writeFileSync(staged, original)
    // A saved request must be picked up even if the previous host was stopped.
    await run('mode', { mode: 'notify' })
    assert.ok((await run('stage', { version: tag, confirm: true })).queued)
    a = await launch(f)
    b = await launch(f)
    await a.close()
    await wait(500)
    assert.equal(await finishUpdate(home, service), false)
    assert.equal((await available(home, cli)).current, 'v' + pkg.version)
    assert.ok(existsSync(process.env.GTB_TEST_SERVER))
    await b.close()
    for (let i = 0; i < 100 && (await run('status')).queued; ++i) await wait(200)
    const final = await run('status')
    assert.ok(!final.problem && !final.queued, JSON.stringify(final))
    assert.equal((await available(home, cli)).current, tag)
    assert.deepEqual(readFileSync(join(cache, next, 'panel.html')), readFileSync(join(dir, 'panel.html')))
    assert.equal((await run('status')).mode, 'notify')
  } finally {
    if (previous === undefined) delete process.env.GTB_TEST_SERVER
    else process.env.GTB_TEST_SERVER = previous
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pkg from '../package.json' with { type: 'json' }
import { checkTag, publish, releaseNotes, verifyDownloads } from '../scripts/release.mjs'

const tag = 'v' + pkg.version
const sha = (value) => createHash('sha256').update(value).digest('hex')

test('both READMEs and the cover use the renamed project and keep stable downloads', () => {
  const latest = 'https://github.com/shiyu1991/BranchKiteForCodex/releases/latest'
  for (const name of ['README.md', 'README.en.md']) {
    const text = readFileSync(name, 'utf8')
    assert.ok(text.includes('](docs/media/branchkite-for-codex.svg)'))
    for (const path of ['', '/download/BranchKiteForCodex-windows.zip', '/download/BranchKiteForCodex-demo.html', '/download/SHA256SUMS.txt'])
      assert.ok(text.includes('](' + latest + path + ')'), name + ' ' + path)
  }
  const cover = readFileSync('docs/media/branchkite-for-codex.svg', 'utf8')
  const labels = [...cover.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)]
  assert.ok(labels.some(([, label]) => label.replace(/<[^>]*>/g, '') === 'BranchKite for Codex'))
})

test('public guides and the release workflow use only the new asset names', () => {
  for (const path of ['README.md', 'README.en.md', 'CONTRIBUTING.md', 'docs/installation.md',
    'docs/guide.zh-CN.md', 'docs/git-coverage.md', 'docs/release-notes.md', '.github/workflows/release.yml']) {
    const text = readFileSync(path, 'utf8')
    assert.doesNotMatch(text, /BranchKite\b(?! for Codex\b)/, path)
    if (path.startsWith('README') || path === 'docs/installation.md' || path === 'docs/release-notes.md') {
      assert.ok(text.includes('BranchKiteForCodex.html'), path)
      assert.ok(text.includes('BranchKiteForCodex-demo.html'), path)
    }
  }
  const workflow = readFileSync('.github/workflows/release.yml', 'utf8')
  for (const asset of ['BranchKiteForCodex-windows.zip', 'BranchKiteForCodex-demo.html', 'SHA256SUMS.txt'])
    assert.ok(workflow.includes('dist/' + asset), asset)
})

test('only a matching stable tag and public release notes pass', () => {
  checkTag(tag, pkg.version)
  for (const invalid of ['v01.0.0', tag + '-beta', pkg.version, tag + '0']) {
    assert.throws(() => checkTag(invalid, pkg.version))
  }
  const notes = readFileSync('docs/release-notes.md', 'utf8')
  assert.throws(() => releaseNotes(notes, 'owner/repo', tag + '.0'))
  const body = releaseNotes(notes, 'owner/repo', tag)
  for (const path of ['README.md', 'README.en.md', 'docs/installation.md']) {
    assert.ok(body.includes('https://github.com/owner/repo/blob/' + tag + '/' + path))
  }
  assert.throws(() => releaseNotes(notes + 'sample@' + 'QQ.com', 'owner/repo', tag))
})

function fixture() {
  const files = { 'BranchKiteForCodex-windows.zip': Buffer.from('windows'), 'BranchKiteForCodex-demo.html': Buffer.from('demo') }
  files['SHA256SUMS.txt'] = Buffer.from(Object.entries(files).map(([k, v]) => sha(v) + '  ' + k + '\n').join(''))
  const input = { files, tag, notes: 'Test notes', tagObject: 'tag-object', commit: 'tested-commit' }
  const state = { ref: input.tagObject, latest: null, writes: [], draft: null }
  async function api(path, method = 'GET', body) {
    if (method !== 'GET') state.writes.push(method + ' ' + path)
    if (path === '/git/ref/tags/' + tag) return { object: { sha: state.ref } }
    if (path === '/releases/latest') return state.latest
    if (path === '/releases?per_page=100') return state.draft ? [state.draft] : []
    if (path === '/releases' && method === 'POST') {
      assert.equal(body.draft, true)
      assert.equal(body.target_commitish, input.commit)
      state.draft = { ...body, author: { login: 'github-actions[bot]' }, id: 123, assets: [] }
      return state.draft
    }
    if (path.startsWith('/releases/123/assets?name=') && method === 'POST') {
      assert.equal(state.draft.draft, true)
      const asset = { name: path.split('=')[1], state: 'uploaded', digest: 'sha256:' + sha(body) }
      state.draft.assets.push(asset)
      return asset
    }
    if (path === '/releases/123' && method === 'GET') return state.draft
    if (path === '/releases/123' && method === 'PATCH') return Object.assign(state.draft, body)
    throw Error('Unexpected request ' + path)
  }
  return { input, api, state }
}

test('publishes only the three verified files, never replaces an existing release or rolls back latest', async () => {
  for (const latest of [null, { tag_name: 'v999.0.0' }]) {
    const { input, api, state } = fixture()
    state.latest = latest
    const result = await publish(input, api)
    assert.equal(result.name, 'BranchKite for Codex ' + tag + ' · Windows')
    assert.equal(result.draft, false)
    assert.equal(result.make_latest, String(!latest))
    assert.deepEqual(result.assets.map((a) => a.name), Object.keys(input.files))
    assert.equal(state.writes.at(-1), 'PATCH /releases/123')
    await assert.rejects(publish(input, api), /already exists/)
    assert.equal(state.writes.length, 5)
  }
})

test('public tagged and latest links serve exactly the tested bytes', async () => {
  const { files } = fixture().input
  const urls = []
  const read = async (url, options) => {
    assert.equal(options.headers, undefined)
    urls.push(url)
    return new Response(files[url.split('/').at(-1)])
  }
  await verifyDownloads('owner/repo', tag, files, true, read)
  assert.deepEqual(urls, ['download/' + tag, 'latest/download'].flatMap(path =>
    Object.keys(files).map(file => 'https://github.com/owner/repo/releases/' + path + '/' + file)))
  urls.length = 0
  await verifyDownloads('owner/repo', tag, files, false, read)
  assert.equal(urls.length, 3)
  await assert.rejects(verifyDownloads('owner/repo', tag, files, true,
    (url, options) => url.includes('/latest/') ? new Response('stale') : read(url, options)), /differ/)
  await assert.rejects(verifyDownloads('owner/repo', tag, files, true,
    () => new Response(null, { status: 404 })), /404/)
})

test('bad checksums and a changed tag prevent publication', async () => {
  const { input, api, state } = fixture()
  state.ref = 'different'
  await assert.rejects(publish(input, api), /Tag changed/)
  input.files['BranchKiteForCodex-demo.html'] = Buffer.from('changed')
  await assert.rejects(publish(input, api), /checksums/)
  assert.deepEqual(state.writes, [])
})

test('an interrupted upload can resume, but mismatched remote files keep the release in draft', async () => {
  const { input, api, state } = fixture()
  await assert.rejects(publish(input, async (path, method, body) => {
    if (path.endsWith('BranchKiteForCodex-demo.html')) throw Error('Interrupted')
    return api(path, method, body)
  }), /Interrupted/)
  assert.equal(state.draft.draft, true)
  const first = state.draft.assets[0]
  const digest = first.digest
  first.digest = 'wrong'
  await assert.rejects(publish(input, api), /Draft asset differs/)
  assert.equal(state.draft.draft, true)
  first.digest = digest
  await publish(input, api)
  assert.equal(state.writes.length, 5)
  assert.equal(state.draft.draft, false)
})

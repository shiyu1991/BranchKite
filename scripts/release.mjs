import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import pkg from '../package.json' with { type: 'json' }
import { assets as names, demo } from '../plugins/gittoolbox/release-assets.mjs'

const types = ['application/zip', 'text/html', 'text/plain']
const digest = (data) => createHash('sha256').update(data).digest('hex')
const read = (file) => readFileSync(file, 'utf8')
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', windowsHide: true }).trim()
const stable = /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/

export function checkTag(tag, version) {
  assert.ok(stable.test(tag) && tag === 'v' + version, 'Push vX.Y.Z matching package.json')
}

export function checkPrivacy(data) {
  if (/@qq[.]com\b/i.test(data)) throw Error('Remove personal email addresses before releasing')
}

export function releaseNotes(source, repo, tag) {
  const base = 'https://github.com/' + repo + '/blob/' + tag
  const [title, ...body] = source.split(/\r?\n/)
  assert.equal(title, '# BranchKite for Codex ' + tag + ' · Windows', 'Update docs/release-notes.md for this tag')
  const notes = body.join('\n').trim()
    .replaceAll('](../README', '](' + base + '/README')
    .replaceAll('](installation.md)', '](' + base + '/docs/installation.md)')
  checkPrivacy(notes)
  return notes
}

function prepare() {
  const { GITHUB_REPOSITORY, GITHUB_EVENT_NAME, GITHUB_REF_NAME, GITHUB_OUTPUT } = process.env
  const pushed = GITHUB_EVENT_NAME === 'push'
  const tag = pushed ? GITHUB_REF_NAME : 'v' + pkg.version
  checkTag(tag, pkg.version)
  const commit = git('rev-parse', 'HEAD')
  checkPrivacy(git('log', '-1', '--format=%an%n%ae%n%cn%n%ce%n%B'))
  if (pushed) {
    const ref = 'refs/tags/' + tag
    assert.equal(git('rev-parse', '--verify', ref + '^{commit}'), commit, 'Tag moved before checkout')
    checkPrivacy(git('for-each-ref', '--format=%(taggeremail)%0a%(contents)', ref))
    appendFileSync(GITHUB_OUTPUT, 'tag_object=' + git('rev-parse', '--verify', ref) + '\n')
  }
  appendFileSync(GITHUB_OUTPUT, 'commit=' + commit + '\n')
  const body = releaseNotes(read('docs/release-notes.md'), GITHUB_REPOSITORY, tag)
  mkdirSync('dist', { recursive: true })
  writeFileSync('dist/RELEASE.md', body + '\n')
}

export function verifyFiles(files) {
  const sums = names.slice(0, 2).map((name) => digest(files[name]) + '  ' + name + '\n').join('')
  assert.equal(files['SHA256SUMS.txt'].toString(), sums, 'Release checksums do not match')
  checkPrivacy(files[demo].toString())
}

// Run in a separate step without GH_TOKEN. Check CDN responses against the tested bytes.
export async function verifyDownloads(repo, tag, files, isLatest, request = fetch) {
  const base = 'https://github.com/' + repo + '/releases/'
  const paths = ['download/' + tag + '/']
  if (isLatest) paths.push('latest/download/')
  for (const path of paths) {
    for (const name of names) {
      const url = base + path + name
      const response = await request(url, { signal: AbortSignal.timeout(25000) })
      assert.ok(response.ok, 'Download failed: ' + url + ' HTTP ' + response.status)
      const data = Buffer.from(await response.arrayBuffer())
      assert.ok(data.equals(files[name]), 'Published bytes differ from the tested build: ' + url)
    }
  }
}

// The write token is available only in the publish job. Never run code from the build artifact.
async function github(path, method = 'GET', body, type = 'application/json') {
  const host = Buffer.isBuffer(body) ? 'uploads.github.com' : 'api.github.com'
  const response = await fetch('https://' + host + '/repos/' + process.env.GITHUB_REPOSITORY + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(90000),
    headers: {
      Authorization: 'Bearer ' + process.env.GH_TOKEN,
      Accept: 'application/vnd.github+json',
      'Content-Type': type,
    },
    body: Buffer.isBuffer(body) ? body : JSON.stringify(body),
  })
  if (response.status === 404 && path === '/releases/latest') return null
  if (response.status === 403 && method === 'POST' && path === '/releases')
    throw Error('GitHub denied draft creation (403). Check that the release commit is on the default branch and Actions can write releases.')
  if (!response.ok) throw Error(method + ' ' + path + ' failed with HTTP ' + response.status)
  return response.json()
}

export async function publish({ tag, tagObject, commit, notes, files }, api = github) {
  checkTag(tag, pkg.version)
  checkPrivacy(notes)
  verifyFiles(files)
  const checkRef = async () => {
    const ref = await api('/git/ref/tags/' + tag)
    assert.equal(ref.object.sha, tagObject, 'Tag changed after testing')
  }
  await checkRef()
  const title = 'BranchKite for Codex ' + tag + ' · Windows'
  // A retry may resume our own incomplete draft, never replace an existing release.
  const releases = await api('/releases?per_page=100')
  let draft = releases.find((r) => r.tag_name === tag)
  if (draft) {
    assert.ok(draft.draft && draft.author.login === 'github-actions[bot]' &&
      draft.target_commitish === commit && draft.name === title, 'This release already exists')
  } else {
    draft = await api('/releases', 'POST', {
      tag_name: tag, target_commitish: commit, name: title, body: notes, draft: true, prerelease: false,
    })
  }
  const path = '/releases/' + draft.id
  for (const [index, name] of names.entries()) {
    if (!draft.assets.some((a) => a.name === name)) {
      await api(path + '/assets?name=' + name, 'POST', files[name], types[index])
    }
  }
  const uploaded = await api(path)
  assert.ok(uploaded.draft && uploaded.tag_name === tag && uploaded.assets.length === names.length,
    'Review the draft release and its files')
  for (const name of names) {
    const asset = uploaded.assets.find((a) => a.name === name)
    assert.ok(asset?.state === 'uploaded' && asset.digest === 'sha256:' + digest(files[name]),
      'Draft asset differs from the tested build: ' + name)
  }
  await checkRef()
  const latest = await api('/releases/latest')
  const newer = !latest || tag.localeCompare(latest.tag_name, 'en', { numeric: true }) > 0
  return api(path, 'PATCH', { draft: false, prerelease: false, body: notes, make_latest: String(newer) })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === 'prepare') prepare()
  else if (process.argv[2] === 'publish') {
    const { GITHUB_EVENT_NAME, GITHUB_REF_TYPE, GITHUB_REF_NAME, RELEASE_COMMIT, TAG_OBJECT, GH_TOKEN } = process.env
    assert.ok(GITHUB_EVENT_NAME === 'push' && GITHUB_REF_TYPE === 'tag' && GH_TOKEN, 'Only a tag push can publish')
    assert.equal(git('rev-parse', 'HEAD'), RELEASE_COMMIT)
    const result = await publish({
      tag: GITHUB_REF_NAME, tagObject: TAG_OBJECT, commit: RELEASE_COMMIT, notes: read('dist/RELEASE.md'),
      files: Object.fromEntries(names.map((name) => [name, readFileSync('dist/' + name)])),
    })
    console.log('Published', result.html_url)
  } else if (process.argv[2] === 'verify-downloads') {
    const { GITHUB_REPOSITORY: repo, GITHUB_REF_NAME: tag } = process.env
    checkTag(tag, pkg.version)
    const files = Object.fromEntries(names.map(name => [name, readFileSync('dist/' + name)]))
    verifyFiles(files)
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch('https://api.github.com/repos/' + repo + '/releases/latest',
          { redirect: 'error', signal: AbortSignal.timeout(15000) })
        assert.ok(res.ok, 'Cannot verify the latest release')
        const latest = (await res.json()).tag_name
        assert.ok(stable.test(latest) && latest.localeCompare(tag, 'en', { numeric: true }) >= 0,
          'Latest release is not yet visible')
        await verifyDownloads(repo, tag, files, latest === tag)
        console.log('Verified public downloads for', tag, 'Latest:', latest)
        break
      } catch (error) {
        if (attempt >= 4) throw error
        console.warn('Retrying public download checks after publication:', error.message)
        await new Promise(resolve => setTimeout(resolve, 5000 * (attempt + 1)))
      }
    }
  } else throw Error('Expected prepare, publish or verify-downloads')
}

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fixture } from './fixture.mjs'
import { launch } from './transport.mjs'
import { generateDraft } from '../plugins/gittoolbox/draft.mjs'
import { runReview } from '../plugins/gittoolbox/studio.mjs'
import english from '../plugins/gittoolbox/en.mjs'
import { tr, withLocale } from '../plugins/gittoolbox/i18n.mjs'
import { language, message } from '../plugins/gittoolbox/messages.mjs'

test('Chinese source keys have English translations and matching placeholders', () => {
  for (const folder of ['ui', 'plugins/gittoolbox']) {
    for (const file of readdirSync(folder).filter((name) => /\.(mjs|jsx?)$/.test(name))) {
      if (file === 'en.mjs') continue
      const src = readFileSync(folder + '/' + file, 'utf8')
      // Include action/status tables, activity keys and other indirect lookups.
      for (const token of src.matchAll(/(['"])((?:\\.|(?!\1)[^\\\n])*)\1/g)) {
        if (!/\p{Script=Han}/u.test(token[2])) continue
        const key = token[2].replaceAll('\\n', '\n').trim()
        assert.ok(Object.hasOwn(english, key), file + ' missing catalog entry for ' + key)
      }
      for (const match of src.matchAll(/\btr\(\s*(['"])((?:\\.|(?!\1).)*?)\1/g)) {
        const key = match[2].replaceAll('\\n', '\n').trim()
        assert.ok(Object.hasOwn(english, key), file + ' missing translation for ' + key)
      }
    }
  }
  const slots = (s) => [...s.matchAll(/\{\d+\}/g)].map(String).sort()
  for (const [key, value] of Object.entries(english)) {
    assert.ok(value.trim() && !/\p{Script=Han}/u.test(value), key)
    assert.deepEqual(slots(key), slots(value), key)
  }
  assert.equal(message('en-US', '确认{0}', '分支{1}$&'), 'Confirm 分支{1}$&')
  assert.equal(language('zh-Hans-CN'), 'zh-CN')
  assert.equal(language('EN_gb'), 'en-US')
  assert.equal(language('xyz'), undefined)
})

test('English and Chinese requests do not share locale or translate repository data', async (t) => {
  const f = fixture()
  const m = await launch(f)
  t.after(async () => { await m.close(); f.clean() })
  const panel = (uiLocale, op, data = {}) => m.call('branchkite_panel', {
    session: m.session, op, data: { root: f.cwd, ...data, uiLocale },
  })
  const opened = await panel('en', 'open')
  assert.equal(opened._meta.branchkite.root, f.cwd)
  const [en, zh, history] = await Promise.all([
    panel('en-US', 'log', { ref: 'refs/heads/missing' }),
    panel('zh-CN', 'log', { ref: 'refs/heads/missing' }),
    panel('en', 'history', { all: true }),
  ])
  assert.match(en.content[0].text, /Branch missing/)
  assert.match(zh.content[0].text, /分支不存在/)
  assert.equal(history._meta.branchkite.list[0].author, '林晓')
  assert.equal(history._meta.branchkite.list[0].subject, '为分支列表增加收藏筛选')
})

test('AI prompts use the panel language, respect explicit choices and keep severity codes stable', async () => {
  const data = { examples: ['最近'], text: 'diff 示例', paths: ['分支.js'] }
  const invoke = async (prompt) => prompt
  await Promise.all(['en', 'zh'].map((lang) => withLocale(lang, async () => {
    await new Promise((resolve) => setImmediate(resolve))
    const en = lang === 'en'
    assert.equal(tr('分支'), en ? 'Branches' : '分支')
    const draft = (style) => generateDraft(data, style, invoke).then((x) => x.message)
    assert.match(await draft('auto'), en ? /English/ : /中文/)
    assert.match(await draft('conventional'), en ? /English/ : /中文/)
    assert.match(await draft('zh'), en ? /Chinese/ : /中文/)
    assert.match(await draft('en'), /English|英文/)
    const result = await runReview(data, async (prompt) => {
      assert.match(prompt, en ? /in English/ : /用中文/)
      return JSON.stringify([{ path: data.paths[0], line: 1, severity: en ? 'High' : '高', issue: 'x', fix: 'y' }])
    })
    assert.equal(result.rows[0].severity, '高')
  })))
})

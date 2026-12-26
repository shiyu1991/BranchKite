import { chromium } from 'playwright-core'
import { fixture } from './fixture.mjs'
import { launch } from './transport.mjs'
import assert from 'node:assert/strict'
import { mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
const f = fixture(),
  m = await launch(f)
const out = process.env.GTB_SCREEN_DIR || 'test-results'
mkdirSync(out, { recursive: true })
let browser, page
try {
  f.change('theme.css', 'body { color: #416; }\n')
  f.change('draft.ts', '// draft')
  const chrome = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
  ].find((v) => v && existsSync(v))
  browser = await chromium.launch({ headless: true, executablePath: chrome })
  page = await browser.newPage({
    viewport: { width: 415, height: 796 },
    deviceScaleFactor: 1,
    colorScheme: 'dark',
  })
  page.setDefaultTimeout(9500)
  const errors = []
  page.on('pageerror', (e) => {
    console.log('Browser error', e.message)
    errors.push(e.message)
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log('Browser:', msg.text().slice(0, 200))
  })
  let blankSession
  await page.exposeFunction('sendRPC', (p) =>
    m.call(p.name, p.arguments, p.arguments.session === blankSession ? {} : m.meta),
  )
  await page.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<style>*{margin:0}iframe {display:block;width:100vw;height:100vh;border:0}</style><iframe></iframe>',
    }),
  )
  await page.goto('http://127.0.0.1/gittoolbox-test')
  await page.evaluate(
    ({ html, open }) => {
      const frame = document.querySelector('iframe')
      window.reopen = (next) => {
        open = next
        frame.srcdoc = html
      }
      const send = (obj) => frame.contentWindow.postMessage({ jsonrpc: '2.0', ...obj }, '*')
      window.changeContext = (params) => send({ method: 'ui/notifications/host-context-changed', params })
      window.dark = () => window.changeContext({ theme: 'dark' })
      addEventListener('message', async (e) => {
        const { method, id, params } = e.data || {}
        if (method === 'ui/initialize')
          send({
            id,
            result: {
              protocolVersion: '2026-01-26',
              hostInfo: { name: 'CodexTest', version: '1' },
              hostCapabilities: { serverTools: {}, openLinks: {} },
              hostContext: {
                theme: 'light',
                displayMode: 'inline',
                styles: {
                  variables: {
                    '--color-background-primary': '#fffdfa',
                    '--color-text-primary': '#1e242d',
                    '--color-background-info': '#e0f3ea',
                    '--color-text-info': '#176345',
                    '--color-background-inverse': '#222931',
                    '--color-text-inverse': '#ffffff',
                  },
                },
              },
            },
          })
        else if (method === 'ui/notifications/initialized') {
          send({ method: 'ui/notifications/tool-input', params: { arguments: {} } })
          send({ method: 'ui/notifications/tool-result', params: open })
        } else if (method === 'ui/open-link') {
          window.opened = params.url
          send({ id, result: {} })
        } else if (method === 'tools/call') send({ id, result: await window.sendRPC(params) })
        else if (id != null) send({ id, result: {} })
      })
      frame.srcdoc = html
    },
    { html: m.html, open: m.open },
  )
  const ui = page.frameLocator('iframe')
  const click = (label) => ui.getByRole('button', { name: label, exact: true }).first().click()
  const find = (name) => ui.locator('[data-branch="' + name + '"]')
  const shot = (name) => page.screenshot({ path: join(out, name + '.png') })
  const search = ui.getByPlaceholder('搜索分支')
  await search.waitFor()
  await find('refs/heads/main').click()
  const context = (data) => page.evaluate((c) => window.changeContext(c), data)
  const style = async (selector, expected, prop = 'backgroundColor') => {
    const el = ui.locator(selector).first()
    await el.waitFor({ state: 'attached' })
    for (let i = 0; i < 40; i++) {
      if ((await el.evaluate((e, p) => getComputedStyle(e)[p], prop)) === expected) return
      await page.waitForTimeout(30)
    }
    assert.equal(await el.evaluate((e, p) => getComputedStyle(e)[p], prop), expected, selector + ' ' + prop)
  }
  await style('body', 'rgb(255, 253, 250)')
  await style('body', 'rgb(30, 36, 45)', 'color')
  await style('.leaf.selected', 'rgb(224, 243, 234)')
  await style('.buttons .primary', 'rgb(34, 41, 49)')
  await ui.locator('html[data-theme=light]').waitFor({ state: 'attached' })
  await shot('branches')
  await click('协作')
  await ui.locator('.teamHead button').nth(3).click()
  await ui.getByPlaceholder('标签名，如 v1.0.0').fill('v9-test')
  await click('从 HEAD 创建')
  await ui.getByRole('dialog', { name: '确认协作操作' }).waitFor()
  await page.keyboard.press('Escape')
  await ui.getByRole('dialog', { name: '确认协作操作' }).waitFor({ state: 'detached' })
  assert.equal(f.run('tag'), '')
  await click('从 HEAD 创建')
  await click('确认执行')
  await ui.getByText('v9-test', { exact: true }).waitFor()
  assert.equal(f.run('rev-parse', 'v9-test'), f.run('rev-parse', 'HEAD'))
  await click('删本地')
  await click('确认执行')
  await ui.getByText('暂无本地标签').waitFor()
  await ui.locator('.teamHead button').nth(2).click()
  await ui.getByText('origin', { exact: true }).last().waitFor()
  await ui.locator('nav button').first().click()
  await click('全部分支与服务器查询')
  await ui.locator('.navrow', { hasText: 'feature/remote-only' }).waitFor()
  await shot('server-branches')
  await ui.locator('.flowWindow button[title=关闭]').click()
  await click('撤销与恢复')
  await ui.locator('.navrow').first().waitFor()
  await shot('recovery')
  await ui.locator('.flowWindow button[title=关闭]').click()
  await click('查看已跟踪文件行数统计')
  await ui.locator('.navrow', { hasText: 'theme.css' }).waitFor()
  await ui.locator('.flowWindow button[title=关闭]').click()
  await click('日志')
  const logs = ui.locator('.lrow')
  await logs.first().waitFor()
  await shot('log-narrow')
  await logs.first().click()
  await ui.locator('.lfile').first().waitFor()
  await shot('log-detail')
  await click('返回列表')
  await click('分支树')
  await find('refs/heads/main').click()
  await ui.locator('.scopeTitle', { hasText: 'main' }).waitFor()
  assert.equal(f.run('branch', '--show-current'), 'feature/search')
  await click('取消分支筛选')
  await page.setViewportSize({ width: 1220, height: 700 })
  await ui.locator('.lfile').first().waitFor()
  await shot('log-wide')
  await logs.first().click()
  await logs.nth(1).click({ modifiers: ['Control'] })
  await click('比较两端')
  await ui.locator('.pathRow').first().waitFor()
  await shot('compare8')
  await ui.locator('.pathRow').first().click()
  await click('并排视图')
  await ui.locator('.diffpair').first().waitFor()
  await click('下一处差异')
  await shot('diff8')
  await ui.getByLabel('空白处理').selectOption('eol')
  await ui.locator('.diffpair').first().waitFor()
  await ui.locator('.studio button[title=返回]').click()
  await click('AI 审查')
  await ui.locator('.reviewText').waitFor()
  await shot('review8')
  await ui.locator('.studio button[title=关闭]').click()
  await click('清除多选')
  await logs.first().click()
  await ui.locator('.lfile button').first().click()
  await ui.locator('.logpatch .patch').waitFor()
  await click('返回')
  await ui.getByPlaceholder('提交说明或哈希').fill('收藏')
  await logs.first().waitFor()
  await logs.nth(1).waitFor({ state: 'detached' })
  await logs.first().waitFor()
  assert.equal(await logs.count(), 1)
  await click('重置')
  await logs.nth(2).waitFor()
  await logs.nth(2).click()
  await ui.locator('.parentselect select').waitFor()
  await ui.locator('.parentselect select').selectOption('1')
  await ui.locator('.lfile').first().waitFor()
  await page.evaluate(() => window.dark())
  await ui.locator('html[data-theme=dark]').waitFor({ state: 'attached' })
  await shot('log-dark')
  await page.evaluate(() => window.changeContext({ theme: 'light' }))
  await ui.locator('nav button').first().click()
  await page.setViewportSize({ width: 415, height: 796 })
  await find('refs/heads/main').click()
  await ui.locator('nav button', { hasText: '提交' }).last().click()
  await ui.locator('input[aria-label="选择 theme.css"]').check()
  await click('AI 审查所选差异')
  await ui.locator('.reviewText').waitFor()
  assert.match(await ui.locator('.reviewText').innerText(), /#416/)
  await ui.locator('.studio button[title=关闭]').click()
  await click('移动所选…')
  await ui.getByPlaceholder('或新建变更列表').fill('主题适配')
  await click('新建并移动')
  await click('仅选此组')
  await click('AI 起草')
  await ui.getByLabel('草稿格式').selectOption('conventional')
  await ui.getByText('检查本次差异').click()
  assert.match(await ui.locator('.outgoing').innerText(), /#416/)
  await shot('draft-preview')
  await click('取消')
  await click('日志')
  await ui.locator('nav button', { hasText: '提交' }).last().click()
  await ui.getByText('主题适配', { exact: true }).waitFor()
  await click('仅选此组')
  await ui.locator('textarea').fill('调整主题颜色')
  await ui.locator('.cline.add').first().waitFor()
  await shot('commit-small')
  await page.setViewportSize({ width: 960, height: 640 })
  await click('并排视图')
  await shot('commit-wide')
  await click('提交并推送…')
  await ui.getByRole('dialog', { name: '核对操作' }).waitFor()
  await click('取消')
  await page.setViewportSize({ width: 415, height: 796 })
  await ui.locator('nav button').first().click()
  await find('refs/heads/main').click()
  await click('快速切换分支')
  const quick = ui.getByPlaceholder('搜索分支和操作')
  await quick.fill('remote-only')
  await ui.locator('.quick .qname').first().waitFor()
  await quick.fill('')
  await shot('quick')
  await ui.locator('.quick button[title=关闭]').click()
  await find('refs/heads/feature/search').click({ button: 'right' })
  assert.equal(await ui.getByRole('menuitem', { name: '检出', exact: true }).count(), 0)
  await ui.getByRole('menuitem', { name: '推送…' }).waitFor()
  await page.keyboard.press('Escape')
  await find('refs/heads/main').click({ button: 'right' })
  await ui.getByRole('menuitem', { name: '重命名…' }).waitFor()
  await shot('menu')
  await page.keyboard.press('Escape')
  await find('refs/heads/main').click()
  await search.fill('origin/feature/remote-only')
  const remote = find('refs/remotes/origin/feature/remote-only')
  await remote.click({ button: 'right' })
  await page.emulateMedia({ colorScheme: 'light' })
  await context({
    theme: 'dark',
    styles: {
      variables: {
        '--color-background-primary': '#181a20',
        '--color-background-secondary': '#252930',
        '--color-text-primary': '#e5e6eb',
        '--color-text-info': '#a9bdff',
        '--color-background-info': '#283757',
        '--color-border-secondary': '#42464b',
        '--color-text-success': '#77d5ad',
      },
    },
  })
  await style('body', 'rgb(24, 26, 32)')
  await style('.menu', 'rgb(37, 41, 48)')
  await style('.leaf.selected', 'rgb(40, 55, 87)')
  await style('.menu', 'rgb(66, 70, 75)', 'borderTopColor')
  assert.equal(await search.inputValue(), 'origin/feature/remote-only')
  await context({ locale: 'zh-CN' })
  await ui.getByRole('menuitem', { name: '检出', exact: true }).click()
  await ui.getByText('确认检出').waitFor()
  await style('.modal', 'rgb(37, 41, 48)')
  await context({ styles: { variables: { '--color-background-secondary': '#252c36' } } })
  await style('.modal', 'rgb(37, 44, 54)')
  await style('body', 'rgb(31, 34, 40)')
  await context({ theme: 'light' })
  await style('.modal', 'rgb(255, 255, 255)')
  assert.equal(await search.inputValue(), 'origin/feature/remote-only')
  await shot('confirm')
  await click('取消')
  await click('清除')
  await find('refs/heads/main').click()
  await click('比较')
  await ui.getByText('界面.ts', { exact: true }).click()
  await ui.locator('.patch').waitFor()
  await context({
    theme: 'dark',
    styles: { variables: { '--color-text-danger': '#ff9e9e', '--color-background-danger': '#422220' } },
  })
  await style('.patch .del', 'rgb(66, 34, 32)')
  await style('.patch .del', 'rgb(255, 158, 158)', 'color')
  await context({ theme: 'light' })
  await style('.patch .del', 'rgb(255, 240, 239)')
  await click('逐行归属')
  await ui.getByText('查看差异', { exact: true }).waitFor()
  await click('返回')
  await click('返回')
  await click('收藏 main')
  await click('只看收藏')
  assert.equal(await ui.locator('[data-branch]').count(), 1)
  await click('只看收藏')
  await click('最近切换')
  await find('refs/heads/main').waitFor()
  assert.equal(await ui.locator('[data-branch^="refs/remotes/"]').count(), 0)
  await click('最近切换')
  await search.fill('feature/remote-only')
  await search.press('ArrowDown')
  await remote.focus()
  await remote.press('Enter')
  await ui.getByText('确认检出').waitFor()
  await click('取消')
  await click('清除')
  await find('refs/heads/main').click()
  await page.setViewportSize({ width: 878, height: 772 })
  await page.evaluate(() => window.dark())
  await ui.locator('.commit').first().waitFor()
  await ui.locator('html[data-theme=dark]').waitFor()
  await shot('wide')
  await page.setViewportSize({ width: 320, height: 600 })
  await search.fill('feature/remote-only')
  await remote.dblclick()
  await click('确认检出')
  await ui.locator('.checkout strong', { hasText: 'feature/remote-only' }).waitFor()
  assert.equal(f.run('branch', '--show-current'), 'feature/remote-only')
  await click('从当前分支新建')
  await ui.getByPlaceholder('feature/branch-name').fill('feature/panel-test')
  await click('下一步')
  await click('确认检出')
  await ui.locator('.checkout strong', { hasText: 'feature/panel-test' }).waitFor()
  assert.equal(await search.inputValue(), '')
  await shot('narrow')
  await click('抓取')
  await ui.getByText('已更新远程分支').waitFor()
  await click('设置')
  await ui.getByText('BranchKite v1.1.4').waitFor()
  await ui.getByText('MCP 服务').waitFor()
  await shot('diagnose8')
  await ui.locator('select').selectOption('15')
  await click('保存')
  await ui.getByText('15 分钟', { exact: false }).first().waitFor()
  assert.equal(f.run('branch', '--show-current'), 'feature/panel-test')
  await ui.locator('nav button', { hasText: '提交' }).last().click()
  await ui.locator('input[aria-label="选择 theme.css"]').check()
  await ui.getByPlaceholder('提交说明').fill('提交测试')
  await ui.locator('.composer .primary').click()
  await click('确认提交')
  await ui.getByText(/已提交 [a-f0-9]/).waitFor()
  assert.equal(f.run('log', '-1', '--format=%s'), '提交测试')
  assert.match(f.run('status', '--short'), /draft.ts/)
  await click('工作树')
  await ui.locator('.wtItem').first().click()
  await ui.getByText('当前面板', { exact: true }).waitFor()
  await click('工作树列表')
  await click('新建')
  await ui.getByPlaceholder('feature/new-task').fill('feature/new-tree')
  await click('预览')
  await click('确认执行')
  await ui.getByText('在面板打开', { exact: true }).waitFor()
  await shot('tree-narrow')
  await page.setViewportSize({ width: 990, height: 720 })
  await ui.locator('.wtItem').first().click()
  await shot('tree-wide')
  await click('新建会话')
  await page.waitForFunction(() => window.opened?.startsWith('codex://threads/new?path='))
  await ui.locator('[data-tree="feature/new-tree"]').click()
  await click('在面板打开')
  await ui.locator('.checkout strong', { hasText: 'feature/new-tree' }).waitFor()
  assert.equal(f.run('branch', '--show-current'), 'feature/panel-test')
  await click('返回会话目录')
  await ui.locator('.checkout strong', { hasText: 'feature/panel-test' }).waitFor()
  await page.setViewportSize({ width: 990, height: 720 })
  await click('推送')
  await ui.getByPlaceholder('输入分支名称').fill('ui/test-new')
  await click('预览推送')
  await ui.getByText('确认推送').waitFor()
  await shot('push-preview')
  await click('确认推送')
  await ui.getByText('推送已完成').waitFor()
  assert.equal(f.run('rev-parse', '@{u}'), f.run('rev-parse', 'HEAD'))
  f.run('stash', 'push', '-u', '-m', '保留未完成的搜索模块')
  await ui.getByText('干净', { exact: true }).first().waitFor({ timeout: 13000 })
  await click('储藏管理')
  await ui.locator('.stashContent .patch .add').first().waitFor()
  await shot('stashes')
  await click('关闭')
  const current = f.run('branch', '--show-current')
  f.run('switch', '-c', 'other-edit')
  f.change('theme.css', 'body { color: #309; }\n')
  f.run('commit', '-am', '远程调整颜色')
  f.run('switch', current)
  f.change('theme.css', 'body { color: #720; }\n')
  f.run('commit', '-am', '本地调整颜色')
  assert.throws(() => f.run('merge', 'other-edit'))
  await ui.locator('.conflictEntry').click({ timeout: 14000 })
  const edit = ui.getByLabel('合并结果', { exact: true })
  await edit.waitFor()
  await shot('conflicts')
  await click('采用 2')
  await click('保存并暂存')
  await click('确认保存并暂存')
  await ui.getByText('冲突均已解决', { exact: false }).waitFor()
  await click('继续')
  await click('确认继续')
  await ui.getByText('继续已完成').waitFor()
  assert.equal(f.run('show', 'HEAD:theme.css'), 'body { color: #720; }')
  for (const path of ['a.txt', 'b.txt']) {
    f.change(path, path)
    f.run('add', path)
    f.run('commit', '-m', '新增 ' + path)
  }
  await click('刷新本地状态')
  await ui.getByText('已刷新本地状态').waitFor()
  await click('日志')
  await click('整理')
  await click('合并全部并修改说明')
  await ui.getByPlaceholder('新的完整提交说明').fill('整理样例文件')
  await shot('organize8')
  await click('预览操作')
  await ui.locator('.riskCheck input').check()
  await click('确认执行')
  await ui.getByText(/原提交已保存/).waitFor()
  assert.equal(f.run('log', '-1', '--format=%s'), '整理样例文件')
  f.seedHistory(420)
  await click('刷新本地状态')
  await find('refs/heads/long-history').click()
  await ui.locator('.lrow', { hasText: 'virtual-row-419' }).waitFor()
  await ui.locator('.logrows').evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await ui.locator('.lrow', { hasText: 'virtual-row-340' }).waitFor()
  await click('加载更多提交')
  await ui.locator('.lrow', { hasText: 'virtual-row-339' }).waitFor()
  assert.ok((await logs.count()) < 70)
  await ui.locator('.logrows').evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await ui.locator('.lrow', { hasText: 'virtual-row-260' }).waitFor()
  for (const width of [1220, 990]) {
    await page.setViewportSize({ width, height: 720 })
    await ui.locator('.logrows').evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await ui.locator('.lrow', { hasText: 'virtual-row-260' }).waitFor()
    assert.ok((await logs.count()) < 70)
  }
  console.log('PASS · virtual log across pages in 420-commit branch')
  await page.keyboard.press('Alt+5')
  await click('新建任务')
  await ui.getByPlaceholder('任务名称').fill('对照检查配色')
  await ui.getByPlaceholder('新分支名').fill('task/palette')
  await click('预览任务')
  await ui.getByRole('dialog', { name: '核对任务' }).waitFor()
  await page.keyboard.press('Escape')
  await ui.getByRole('dialog', { name: '核对任务' }).waitFor({ state: 'detached' })
  assert.equal(await ui.getByPlaceholder('新分支名').inputValue(), 'task/palette')
  await click('预览任务')
  await click('确认执行')
  await ui.getByText('对照检查配色', { exact: true }).waitFor({ timeout: 20000 })
  f.change('../atlas-web-task-palette/theme.css', 'body { color: #eee; }\n')
  f.change('theme.css', 'body { color: #fff; }\n')
  await click('刷新任务')
  await ui
    .getByText(/共同修改/)
    .first()
    .waitFor()
  await shot('tasks10')
  await ui.locator('.taskRow', { hasText: '对照检查配色' }).getByText('与当前比较').click()
  await click('比较并预演')
  await ui.getByText('合并冲突', { exact: true }).waitFor()
  await shot('compare10')
  await ui.locator('.taskNav').getByText('快照').click()
  await ui.getByPlaceholder('快照名称').fill('联调前')
  await click('保存快照')
  await click('确认执行')
  await ui.getByText('联调前', { exact: true }).waitFor({ timeout: 20000 })
  await shot('timeline10')
  await click('规则')
  await ui.getByText('保存仓库规则').waitFor()
  await shot('rules10')
  await click('项目')
  await click('固定当前项目')
  await ui.getByText('取消固定').waitFor()
  const state = new DatabaseSync(join(f.dir, 'state_5.sqlite'))
  state.exec('CREATE TABLE IF NOT EXISTS project_roots(project_id TEXT, path TEXT)')
  state.prepare('INSERT INTO project_roots(project_id,path) VALUES (?,?)').run('project', f.cwd)
  state.close()
  const settings = new DatabaseSync(join(f.dir, '.codex-global-state.sqlite'))
  settings.exec('CREATE TABLE settings(scope TEXT,key TEXT,value TEXT)')
  settings.prepare('INSERT INTO settings VALUES (?,?,?)').run(
    'global', 'electron-owner-value:selected-project:test', JSON.stringify({ type: 'local', projectId: 'project' }),
  )
  settings.close()
  const blank = await m.call('open_gittoolbox', {}, {})
  blankSession = blank._meta.gittoolbox.session
  await page.evaluate((next) => window.reopen(next), blank)
  if (process.platform === 'win32') {
    const { marker } = blank._meta.gittoolbox
    assert.notEqual(marker, blankSession)
    await ui.locator('img.gtb-probe-' + marker).waitFor()
    assert.equal(await ui.locator('body').evaluate((el, key) => el.outerHTML.includes(key), blankSession), false)
  }
  await ui.getByText('未获取到当前项目目录').waitFor()
  assert.ok(!(await ui.locator('body').innerText()).includes('atlas-web'))
  assert.equal(await ui.getByRole('dialog').count(), 0)
  await page.setViewportSize({ width: 320, height: 600 })
  await shot('project-unbound')
  await click('手动指定目录')
  assert.equal(await ui.getByRole('dialog').locator('input').inputValue(), '')
  await click('取消')
  await context({ cwd: f.cwd })
  await search.waitFor()
  assert.equal(await ui.locator('.project strong').innerText(), 'atlas-web')
  await click('从当前分支新建')
  await ui.getByPlaceholder('feature/branch-name').waitFor()
  await context({ theme: 'dark' })
  await ui.locator('html[data-theme=dark]').waitFor()
  assert.equal(await ui.getByRole('dialog').count(), 1)
  const other = join(f.dir, 'atlas-web-task-palette')
  await context({ cwd: other })
  await ui.locator('.project strong', { hasText: 'atlas-web-task-palette' }).waitFor()
  assert.equal(await ui.getByRole('dialog').count(), 0)
  await context({ projectId: null })
  await ui.getByText('未获取到当前项目目录').waitFor()
  assert.equal(await ui.locator('.project').count(), 0)
  await context({ cwd: other })
  await context({ cwd: f.cwd })
  await ui.getByText('atlas-web', { exact: true }).first().waitFor()
  assert.equal(await ui.locator('.project strong').innerText(), 'atlas-web')
  console.log('PASS · late, changed, cleared and rapidly switched project contexts on the same panel')
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Codex theme priority, live variables, branch selection, menu, dialog, diff, Git actions, 3 widths',
  )
} catch (err) {
  if (page) {
    await page.screenshot({ path: join(out, 'error.png') })
    console.log('Last UI:', (await page.frameLocator('iframe').locator('body').innerText()).slice(-550))
  }
  throw err
} finally {
  await browser?.close()
  await m.close()
  f.clean()
}

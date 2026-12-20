import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const chrome = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium',
].find((v) => v && existsSync(v))
const browser = await chromium.launch({ headless: true, executablePath: chrome })
try {
  const tab = await browser.newPage({ viewport: { width: 1032, height: 784 }, colorScheme: 'dark' })
  tab.setDefaultTimeout(4200)
  tab.on('pageerror', (e) => console.error(e.message))
  tab.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 220))
  })
  await tab.goto(pathToFileURL(resolve(process.argv[2] || 'test-results/GitToolBox.html')).href)
  const ui = tab.frameLocator('iframe')
  await ui.locator('html[data-theme=dark]').waitFor({ state: 'attached' })
  await tab.emulateMedia({ colorScheme: 'light' })
  await ui.locator('html[data-theme=light]').waitFor({ state: 'attached' })
  await ui.getByRole('button', { name: '储藏管理' }).click()
  await ui.locator('.stashRow').first().waitFor()
  await ui.getByRole('button', { name: '关闭', exact: true }).click()
  await ui.getByRole('button', { name: '收藏 main', exact: true }).click()
  await ui.locator('[data-branch="refs/heads/main"]').click()
  await ui.locator('.commit').first().waitFor()
  await ui.getByRole('button', { name: '日志', exact: true }).click()
  await ui.locator('.lfile').first().waitFor()
  await tab.screenshot({ path: 'test-results/demo-log.png' })
  await ui.locator('.lfile button').first().click()
  await ui.locator('.logpatch .patch').waitFor()
  await ui.getByRole('button', { name: '返回', exact: true }).click()
  await ui.getByPlaceholder('提交说明或哈希').fill('收藏')
  await ui.locator('.lrow').first().waitFor()
  await tab.screenshot({ path: 'test-results/demo-view.png' })
  await ui.locator('nav button', { hasText: '提交' }).last().click()
  await ui.locator('input[aria-label="选择 theme.css"]').check()
  await ui.getByRole('button', { name: 'AI 审查所选差异' }).click()
  await ui.getByText('确认 AI 审查').click()
  await ui.getByText('定位差异').click()
  await ui.locator('.studio .patch').waitFor()
  await ui.locator('.studio button[title=关闭]').click()
  await ui.getByPlaceholder('提交说明').fill('调整侧栏配色')
  await ui.getByText('AI 重新起草').click()
  await ui.getByText('确认生成草稿').click()
  await ui.getByText('恢复上稿').click()
  assert.equal(await ui.getByPlaceholder('提交说明').inputValue(), '调整侧栏配色')
  await ui.locator('.cline.add').first().waitFor()
  await ui.getByRole('button', { name: '提交', exact: true }).click()
  await ui.getByText('确认提交').click()
  await ui.getByText(/已完成离线预览/).waitFor()
  await ui.locator('nav button').first().click()
  await ui.getByRole('button', { name: '工作树', exact: true }).click()
  await ui.locator('.wtChat').first().waitFor()
  await tab.screenshot({ path: 'test-results/demo-trees.png' })
  await ui.getByText('含归档').click()
  await ui.getByText('搜索栏草图').waitFor()
  await ui.getByPlaceholder('分支、路径或会话').fill('发布说明')
  await ui.getByText('核对发布说明').waitFor()
  await ui.locator('nav button').first().click()
  await tab.getByText('窄面板').click()
  await tab.getByText('深色').click()
  await ui.locator('html[data-theme=dark]').waitFor({ state: 'attached' })
  await ui.locator('[data-branch="refs/heads/main"]').dblclick()
  await ui.getByText('确认检出').click()
  await ui.locator('.checkout strong', { hasText: 'main' }).waitFor()
  console.log('PASS · standalone offline HTML, favorites, log, width, theme, simulated checkout')
} finally {
  await browser.close()
}

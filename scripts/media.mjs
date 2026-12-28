import { demoPage } from '../plugins/gittoolbox/release-assets.mjs'
// Capture the real panel backed only by the offline demo's sample data.
import { chromium } from 'playwright-core'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

const out = resolve('docs/media')
const frames = resolve('test-results/preview')
for (const dir of [out, frames]) mkdirSync(dir, { recursive: true })
const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium',
].find((file) => file && existsSync(file))
const browser = await chromium.launch({ executablePath, headless: true })
async function capture(locale) {
  const en = locale === 'en-US'
  const suffix = en ? '-en' : ''
  const page = await browser.newPage({
    locale,
    viewport: { width: 1124, height: 734 }, colorScheme: 'light', offline: true,
  })
  page.setDefaultTimeout(7000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(pathToFileURL(resolve('test-results/' + demoPage)).href)
  const ui = page.frameLocator('iframe')
  const button = (name) => ui.getByRole('button', { name, exact: true }).first()
  const still = (name) => page.screenshot({ path: join(out, name + suffix + '.png'), animations: 'disabled' })
  const timing = []
  async function hold(seconds, target) {
    const box = target && await target.boundingBox()
    if (box) {
      await page.evaluate(({ x, y, width, height }) => {
        const ring = document.createElement('div')
        ring.id = 'pointer'
        ring.style.cssText = 'position:fixed;pointer-events:none;border:3px solid #0771eb;border-radius:50%;width:27px;height:27px;background:#338cff35;box-shadow:0 0 0 4px #338cff30;'
        ring.style.left = (x + Math.min(width / 2, 32) - 13) + 'px'
        ring.style.top = (y + height / 2 - 13) + 'px'
        document.body.append(ring)
      }, box)
    }
    const file = 'frame-' + timing.length + '.png'
    await page.screenshot({ path: join(frames, file), animations: 'disabled' })
    timing.push('file ' + file + '\nduration ' + seconds)
    if (box) await page.locator('#pointer').evaluate((el) => el.remove())
    return file
  }
  async function click(target) {
    await hold(0.4, target)
    await target.click()
  }
  await ui.locator('[data-branch="refs/heads/main"]').waitFor()
  await ui.locator('.commit').first().waitFor()
  await hold(1.6)
  await click(button(en ? 'Log' : '日志'))
  await ui.locator('.lfile').first().waitFor()
  await hold(1.6)
  await click(ui.locator('.lfile button').first())
  await ui.locator('.logpatch .patch').waitFor()
  await hold(2)
  await click(button(en ? 'Back' : '返回'))
  await click(ui.locator('nav button', { hasText: en ? 'Commit' : '提交' }).last())
  const check = ui.getByLabel(en ? 'Select theme.css' : '选择 theme.css', { exact: true })
  await check.waitFor()
  await hold(0.8)
  await click(check)
  await ui.getByPlaceholder(en ? 'Commit message' : '提交说明').fill(en ? 'Adjust sidebar colors' : '调整侧栏配色')
  await ui.locator('.cline.add').first().waitFor()
  await hold(1.6)
  await click(button(en ? 'Commit' : '提交'))
  await button(en ? 'Confirm Commit' : '确认提交').waitFor()
  const last = await hold(2.8)
  writeFileSync(join(frames, 'tour.txt'), timing.join('\n') + '\nfile ' + last + '\n')
  await page.keyboard.press('Escape')
  await button(en ? 'Worktrees' : '工作树').click()
  await ui.locator('.wtChat').first().waitFor()
  await still('worktrees')
  await button(en ? 'Log' : '日志').click()
  await page.emulateMedia({ colorScheme: 'dark' })
  await ui.locator('html[data-theme="dark"]').waitFor({ state: 'attached' })
  await ui.locator('.lfile').first().waitFor()
  await still('history')
  assert.deepEqual(errors, [])
  await page.close()
  execFileSync('ffmpeg', [
    '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '1', '-i', 'tour.txt',
    '-filter_complex', 'split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=none',
    '-fps_mode', 'vfr', '-loop', '0', join(out, 'tour' + suffix + '.gif'),
  ], { cwd: frames, windowsHide: true })
}
try {
  await capture('zh-CN')
  await capture('en-US')
} finally {
  await browser.close()
}
console.log('Saved screenshots and tour in', out)

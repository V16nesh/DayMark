// Runs the built desktop app with throwaway data, twice: node tests/e2e/app.mjs <outDir>
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'

const out = process.argv[2] ?? 'test-output'
mkdirSync(out, { recursive: true })
const data = mkdtempSync(join(tmpdir(), 'daymark-app-'))
const saved = () => JSON.parse(readFileSync(join(data, 'calendar.json'), 'utf8'))
const check = (ok, what) => {
  console.log(ok ? 'ok  ' : 'FAIL', what)
  if (!ok) process.exitCode = 1
}
async function launch() {
  const app = await _electron.launch({ args: ['.'], env: { ...process.env, DAYMARK_DATA: data } })
  app.process().stderr.on('data', (d) => /error/i.test(d) && console.log('stderr:', String(d).trim().slice(0, 240)))
  app.process().on('exit', (code, signal) => console.log(`     app ended: code ${code}, signal ${signal}`))
  const page = await app.firstWindow()
  page.on('crash', () => check(false, 'the window crashed'))
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('console:', m.text().slice(0, 300)))
  page.on('pageerror', (e) => console.log('pageerror:', e.message))
  await page.waitForTimeout(2800)
  return { app, page }
}
try {
  let { app, page } = await launch()
  console.log('     inner size', await page.evaluate(() => `${innerWidth}x${innerHeight} @${devicePixelRatio}`))
  await page.screenshot({ path: `${out}/app-first.png` })
  await page.getByRole('textbox', { name: /to.?do|something/i }).first().fill('Test the app')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  check(saved().todos.items[0]?.text === 'Test the app', 'a to-do is saved')
  await page.keyboard.press('Escape')
  await page.locator('#nav [data-page=calendar]').click()
  await page.locator('.cal-new').click()
  await page.keyboard.type('Real event')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(700)
  check(saved().events.items[0]?.title === 'Real event', 'an event is saved')
  await page.screenshot({ path: `${out}/app-calendar.png` })
  await page.locator('#nav [data-page=today]').click()
  await page.locator('#tools [data-name=settings]').click()
  await page.waitForTimeout(700)
  check(await page.locator('#settings').isVisible(), 'the settings open')
  await page.screenshot({ path: `${out}/app-settings.png` })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  check(!(await page.locator('#settings').isVisible()), 'and close')
  await app.close()
  ;({ app, page } = await launch())
  check((await page.locator('#todo').textContent()).includes('Test the app'), 'everything is still there after a restart')
  check((await page.locator('#events').textContent()).includes('Real event'), 'the event too')
  check((await page.evaluate(() => typeof window.require)) === 'undefined', 'the window has no access to Node')
  if (process.platform !== 'win32') {
    const box = page.getByRole('textbox', { name: /to.?do|something/i }).first()
    chmodSync(data, 0o500)
    await box.fill('Written during trouble')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(400)
    check(/aren't saved/.test(await page.locator('#hint').textContent()), 'a save that fails is reported')
    check(!JSON.stringify(saved()).includes('during trouble') && JSON.stringify(saved()).includes('Test the app'), 'and the old file is untouched')
    chmodSync(data, 0o700)
    await page.waitForTimeout(11000)
    check(JSON.stringify(saved()).includes('during trouble'), 'and it is saved by itself once that works again')
  }
  await app.close()
} finally {
  // Windows lets go of the files a moment after the app has ended.
  rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}

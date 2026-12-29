// Runs the built desktop app with throwaway data, twice: node tests/e2e/app.mjs <outDir> [the installed program]
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'

const out = process.argv[2] ?? 'test-output'
const installed = process.argv[3]
const windows = process.platform === 'win32'
const mac = process.platform === 'darwin'
mkdirSync(out, { recursive: true })
const data = mkdtempSync(join(tmpdir(), 'daymark-app-'))
const saved = () => JSON.parse(readFileSync(join(data, 'calendar.json'), 'utf8'))
const check = (ok, what) => {
  console.log(ok ? 'ok  ' : 'FAIL', what)
  if (!ok) process.exitCode = 1
}
/** Slow computers get time; what is broken still fails. */
async function soon(test) {
  for (const end = Date.now() + 8000; ; await new Promise((r) => setTimeout(r, 100))) {
    if (await Promise.resolve().then(test).catch(() => false)) return true
    if (Date.now() > end) return false
  }
}
/** The real screen, because the window buttons of Windows and macOS are not part of the page. */
function screen(name) {
  if (windows) execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $s = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $b = New-Object Drawing.Bitmap $s.Width, $s.Height; [Drawing.Graphics]::FromImage($b).CopyFromScreen(0, 0, 0, 0, $b.Size); $b.Save('${resolve(out, name)}.png')`])
  if (mac) execFileSync('screencapture', ['-x', `${resolve(out, name)}.png`])
}
const autostart = (page) => page.locator('.settings-switch', { hasText: 'Start with the computer' })
async function launch() {
  const app = await _electron.launch({ ...(installed ? { executablePath: installed } : { args: ['.'] }), env: { ...process.env, DAYMARK_DATA: data } })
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
  check(await soon(() => saved().todos.items[0]?.text === 'Test the app'), 'a to-do is saved')
  await page.keyboard.press('Escape')
  await page.locator('#nav [data-page=calendar]').click()
  await page.locator('.cal-new').click()
  await page.keyboard.type('Real event')
  await page.keyboard.press('Enter')
  check(await soon(() => saved().events.items[0]?.title === 'Real event'), 'an event is saved')
  await page.screenshot({ path: `${out}/app-calendar.png` })
  await page.locator('#nav [data-page=today]').click()
  await page.locator('#tools [data-name=settings]').click()
  await page.waitForTimeout(700)
  check(await page.locator('#settings').isVisible(), 'the settings open')
  await page.screenshot({ path: `${out}/app-settings.png` })
  screen('screen-settings')
  // Only the installed program may start with the computer, and on Linux it would leave a file behind.
  if (installed && (windows || mac)) await autostart(page).click()
  await page.keyboard.press('Escape')
  check(await soon(async () => !(await page.locator('#settings').isVisible())), 'and close')
  await app.close()
  ;({ app, page } = await launch())
  check((await page.locator('#todo').textContent()).includes('Test the app'), 'everything is still there after a restart')
  check((await page.locator('#events').textContent()).includes('Real event'), 'the event too')
  check((await page.evaluate(() => typeof window.require)) === 'undefined', 'the window has no access to Node')
  if (installed && (windows || mac)) check((await autostart(page).getAttribute('aria-checked')) === 'true', 'and it still starts with the computer')
  if (mac) {
    const shown = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.isVisible()).join())
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
    check(await soon(async () => (await shown()) === 'false'), 'closing the window only hides it')
    await app.evaluate(({ app }) => void app.emit('activate'))
    check(await soon(async () => (await shown()) === 'true'), 'and a click in the Dock brings it back')
    const roles = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.flatMap((i) => i.submenu.items.map((j) => j.role)))
    check(['copy', 'paste', 'quit'].every((r) => roles.includes(r)), 'copy, paste and quit are in the menu')
    // Only told, not checked: macOS first asks the user, and nobody answers here.
    console.log('     a notification:', await app.evaluate(({ Notification }) => new Promise((done) => {
      const note = new Notification({ title: 'Daymark', body: 'Test' })
      note.on('show', () => done('shown'))
      note.on('failed', (_e, error) => done(`failed: ${error}`))
      setTimeout(() => done('no answer'), 5000)
      note.show()
    })))
  }
  if (!windows) {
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
    // The sky has long faded in by now, also on a slow computer.
    await page.screenshot({ path: `${out}/app-last.png` })
  }
  await app.close()
} finally {
  // Windows lets go of the files a moment after the app has ended.
  rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}

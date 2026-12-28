// Pictures of the whole dashboard with sample data: node tests/e2e/board.mjs <outDir> [wide settings sun snow noon half low calendar habits fitness health small empty film]
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { sample } from './sample.mjs'

const out = process.argv[2] ?? 'test-output'
mkdirSync(out, { recursive: true })
const server = await createServer({ configFile: false, root: `${process.cwd()}/src`, logLevel: 'error', cacheDir: '../node_modules/.vite-look', optimizeDeps: { include: ['ical.js'] }, server: { port: 0, hmr: false, watch: null } })
await server.listen()
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] })
const day = '2026-12-24'
async function open(width, height, { hour = '14:26', ...opts } = {}) {
  const page = await browser.newPage({ viewport: { width, height } })
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/404/.test(m.text()) && console.log(`${width}x${height} console:`, m.text().slice(0, 400)))
  page.on('pageerror', (e) => console.log(`${width}x${height} pageerror:`, e.stack?.slice(0, 600)))
  // Only the date is fixed; timers and animation frames stay real.
  await page.clock.setFixedTime(new Date(`${day}T${hour}:00`))
  await page.addInitScript(sample, { day, empty: false, ...opts })
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => !!window.host, null, { timeout: 20000 })
  await page.waitForTimeout(1500)
  // The day sweeps by once when it opens; wait until it rests at now.
  await page.waitForFunction(() => {
    const text = document.querySelector('.scene-clock').textContent
    const before = window.lastClock
    if (!before || before.text !== text) window.lastClock = { text, at: performance.now() }
    return before?.text === text && performance.now() - before.at > 700
  }, null, { timeout: 15000 })
  return page
}
async function pageShots(name) {
  await Promise.all([[1440, 900], [955, 1074], [430, 900]].map(async ([width, height]) => {
    const p = await open(width, height, { own: true, sky: 'clear', body: true })
    await p.evaluate((page) => window.host.go(page), name)
    await p.waitForTimeout(900)
    await p.screenshot({ path: `${out}/${name}-${width}.png` })
  }))
}
const shots = {
  async wide() { const p = await open(1440, 900); await p.screenshot({ path: `${out}/wide.png` }) },
  async settings() {
    const p = await open(1440, 900, { sky: 'clear', hour: '17:40' })
    await p.evaluate(() => window.run('settings'))
    await p.waitForTimeout(900)
    await p.screenshot({ path: `${out}/settings.png` })
  },
  async calendar() {
    const p = await open(1440, 900, { own: true, sky: 'clear' })
    await p.evaluate(() => window.host.go('calendar'))
    await p.waitForTimeout(900)
    await p.screenshot({ path: `${out}/calendar.png` })
    const c = await p.locator('.cal-column').nth(5).boundingBox()
    const s = await p.locator('.cal-scroll').boundingBox()
    await p.mouse.move(c.x + 60, s.y + 120)
    await p.mouse.down()
    await p.mouse.move(c.x + 70, s.y + 230, { steps: 6 })
    await p.screenshot({ path: `${out}/calendar-drag.png` })
    await p.keyboard.press('Escape')
    await p.mouse.up()
    await p.locator('.cal-view').nth(1).click()
    await p.waitForTimeout(500)
    await p.screenshot({ path: `${out}/calendar-month.png` })
    await p.setViewportSize({ width: 955, height: 560 })
    await p.locator('.cal-view').nth(0).click()
    await p.waitForTimeout(500)
    await p.screenshot({ path: `${out}/calendar-small.png` })
    await p.setViewportSize({ width: 430, height: 800 })
    await p.waitForTimeout(500)
    await p.screenshot({ path: `${out}/calendar-narrow.png` })
  },
  async fitness() { await pageShots('fitness') },
  async health() { await pageShots('health') },
  async habits() { await pageShots('habits') },
  async money() { await pageShots('money') },
  async low() { const p = await open(1360, 800); await p.screenshot({ path: `${out}/low.png` }) },
  async small() { const p = await open(955, 560); await p.screenshot({ path: `${out}/small.png` }) },
  async sun() {
    const p = await open(1440, 900, { sky: 'clear', all: true })
    const sun = await p.locator('.scene-sun').boundingBox()
    const [x, y] = [sun.x + sun.width / 2, sun.y + sun.height / 2]
    await p.mouse.move(x, y)
    await p.mouse.down()
    for (const [name, by] of [['dawn', -430], ['morning', -330], ['noon', -130], ['dusk', 236], ['evening', 330], ['night', 480]]) {
      await p.mouse.move(x + by, y + 30, { steps: 10 })
      await p.waitForTimeout(250)
      await p.screenshot({ path: `${out}/sun-${name}.png` })
    }
  },
  async snow() { const p = await open(1440, 900, { sky: 'snow', hour: '21:10' }); await p.screenshot({ path: `${out}/snow.png` }) },
  async noon() { const p = await open(1440, 900, { sky: 'clear', hour: '12:20' }); await p.screenshot({ path: `${out}/noon.png` }) },
  async half() { const p = await open(955, 1074); await p.screenshot({ path: `${out}/half.png` }) },
  async empty() { const p = await open(1440, 900, { empty: true }); await p.screenshot({ path: `${out}/empty.png` }) },
  async film() { const p = await open(540, 960); await p.evaluate(() => window.run('film')); await p.waitForTimeout(1500); await p.screenshot({ path: `${out}/film.png` }) },
}
const wanted = process.argv.slice(3)
try {
  // Each picture has its own page, so they are all taken at the same time.
  await Promise.all(Object.entries(shots).filter(([name]) => !wanted.length || wanted.includes(name)).map(([, shoot]) => shoot()))
} finally {
  await browser.close()
  await server.close()
}

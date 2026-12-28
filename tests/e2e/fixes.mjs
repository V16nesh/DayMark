// Things that once went wrong, on the real dashboard with sample data: node tests/e2e/fixes.mjs <outDir>
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { sample } from './sample.mjs'

const out = process.argv[2] ?? 'test-output'
mkdirSync(out, { recursive: true })
const server = await createServer({ configFile: false, root: `${process.cwd()}/src`, logLevel: 'error', cacheDir: '../node_modules/.vite-look', optimizeDeps: { include: ['ical.js'] }, server: { port: 0, hmr: false, watch: null } })
await server.listen()
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] })
const check = (ok, what) => {
  console.log(ok ? 'ok  ' : 'FAIL', what)
  if (!ok) process.exitCode = 1
}
async function open(day, { data = {}, ...options } = {}) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, locale: 'en-GB', ...options })
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => check(false, e.message))
  await page.clock.setFixedTime(new Date(`${day}T14:26:00`))
  await page.addInitScript(sample, { day, empty: false, ...data })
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
try {
  await Promise.all([
    (async () => {
      const p = await open('2026-12-31')
      const title = () => p.locator('.month-title').textContent()
      const before = await title()
      await p.clock.setFixedTime(new Date('2027-01-01T07:00:00'))
      await p.evaluate(() => window.wakeUp())
      check(/December/.test(before) && /January.*2027/.test(await title()), 'after a night asleep the month moves on')
      // The old month slides away first; how long that takes depends on the computer.
      await p.waitForFunction(() => document.querySelectorAll('#month .month-grid').length === 1, null, { timeout: 8000 })
      check((await p.locator('#month .month-day.today').getAttribute('data-day')) === '2027-01-01' && (await p.evaluate(() => window.host.today())) === '2027-01-01', 'and so does today')
      await p.evaluate(() => window.saving(true))
      check(/aren't saved/.test(await p.locator('#hint').textContent()), 'a failed save is said out loud')
    })(),
    ...[['no-preference', 15, 40], ['reduce', 0, 0]].map(async ([reducedMotion, least, most]) => {
      const p = await open('2026-12-24', { reducedMotion })
      const n = await p.evaluate(async () => {
        const gl = document.querySelector('.scene-canvas').getContext('webgl2')
        let n = 0
        await new Promise((r) => setTimeout(r, 2500))
        gl.drawArrays = (...a) => (n++, WebGL2RenderingContext.prototype.drawArrays.apply(gl, a))
        await new Promise((r) => setTimeout(r, 2000))
        return n / 2
      })
      check(n >= least && n <= most, `at rest (${reducedMotion}): ${n} sky pictures a second`)
    }),
    (async () => {
      const p = await open('2026-12-24')
      const clock = () => p.locator('.scene-clock').textContent()
      const now = await clock()
      const s = await p.locator('.scene-sun').boundingBox()
      await p.mouse.move(s.x + s.width / 2, s.y + s.height / 2)
      await p.mouse.down()
      await p.mouse.move(s.x + s.width / 2 + 320, s.y + 10, { steps: 8 })
      await p.waitForTimeout(100)
      const later = await clock()
      check(/^14:2/.test(now) && /^(19|20):/.test(later), `the sun can be dragged through the day (${now} to ${later})`)
      check((await p.locator('.scene-sign.now b').textContent()) === 'Dinner at home', 'and the sign of that hour lights up')
      await p.mouse.up()
      await p.waitForTimeout(3800)
      check((await clock()) === now, 'and it returns to now')
      const disc = await p.locator('.scene-disc').boundingBox()
      await p.mouse.move(disc.x + 32, disc.y + 32)
      await p.mouse.down()
      await p.mouse.move(disc.x + 32 + 120, disc.y + 32, { steps: 5 })
      await p.waitForTimeout(100)
      check(/^16:/.test(await clock()), 'and can be dragged there too')
      await p.mouse.up()
      await p.waitForTimeout(3800)
      await p.locator('.scene-light').nth(2).click()
      await p.waitForTimeout(300)
      check(await p.evaluate(() => window.saves.at(-1).habits.done['2026-12-24'].includes('c')), 'a click on a light ticks its habit')
      check((await p.locator('.scene-light').nth(2).getAttribute('aria-pressed')) === 'true', 'and it shines')
    })(),
    (async () => {
      const p = await open('2026-12-24')
      const panel = p.locator('#settings')
      const button = p.locator('#tools [data-name=settings]')
      const focused = () => p.evaluate(() => document.activeElement?.getAttribute('aria-label'))
      await button.click()
      await p.waitForTimeout(600)
      check((await panel.isVisible()) && (await focused()) === 'Close settings', 'the settings open and take the keyboard')
      for (let i = 0; i < 25; i++) await p.keyboard.press('Tab')
      check(await p.evaluate(() => !document.activeElement?.closest('#board')), 'and nothing behind them can be reached')
      await p.keyboard.press('Escape')
      await panel.waitFor({ state: 'hidden', timeout: 8000 }).catch(() => {})
      check(!(await panel.isVisible()) && (await focused()) === 'Settings', 'Escape closes them again')
      await button.click()
      await p.waitForTimeout(600)
      await p.mouse.click(200, 400)
      await panel.waitFor({ state: 'hidden', timeout: 8000 }).catch(() => {})
      check(!(await panel.isVisible()), 'and so does a click beside them')
      await button.click()
      await p.evaluate(() => { window.run('settings'); window.run('settings') })
      await p.waitForTimeout(900)
      check((await panel.isVisible()) && (await panel.evaluate((e) => getComputedStyle(e).opacity)) === '1', 'quick clicks leave them open and clear')
    })(),
    (async () => {
      const p = await open('2026-12-24', { data: { own: true } })
      const events = () => p.evaluate(() => window.host.events().items)
      await p.evaluate(() => { window.asked = []; window.host.compose = (event, on) => window.asked.push([event, on]) })
      const asked = () => p.evaluate(() => window.asked.at(-1) ?? null)
      await p.locator('.scene-card', { hasText: 'Edit the video' }).click()
      check(JSON.stringify(await asked()) === JSON.stringify([{ id: 'e2' }, '2026-12-24']), 'a sign on the timeline opens its event')
      const t = await p.locator('.scene-time').boundingBox()
      await p.mouse.dblclick(t.x + t.width * (4.5 / 19), t.y + t.height - 45)
      check(/^09:[03]0$/.test((await asked())[0].start), 'a double click on the timeline asks for one there')
      await p.evaluate(() => (window.asked = []))
      await p.locator('#nav [data-page=calendar]').click()
      await p.waitForTimeout(700)
      check(!(await p.locator('#events').isVisible()) && (await p.locator('.cal-column').count()) === 7, 'the calendar page shows a week')
      // Monday 21 to Sunday 27 December; y of an hour on Thursday, the fourth column.
      const at = async (column, hour) => { const b = await p.locator('.cal-column').nth(column).boundingBox(); return [b.x + b.width / 2, b.y + (hour / 24) * b.height] }
      const drag = async (from, to) => { await p.mouse.move(...from); await p.mouse.down(); await p.mouse.move(from[0], (from[1] + to[1]) / 2, { steps: 4 }); await p.mouse.move(...to, { steps: 4 }); await p.mouse.up() }
      // The page slides in first, and a moving page would shift every hour.
      await p.waitForFunction(() => document.querySelector('#page-calendar').getAnimations().length === 0, null, { timeout: 8000 })
      await p.locator('.cal-scroll').evaluate((e) => (e.scrollTop = 11 * 54))
      await drag(await at(6, 12), await at(6, 13.75))
      check(JSON.stringify(await asked()) === JSON.stringify([{ day: '2026-12-27', start: '12:00', end: '13:45' }, null]), `dragging over empty hours asks for an event at that time (${JSON.stringify(await asked())})`)
      await p.mouse.click(...(await at(2, 16.1)))
      check(JSON.stringify((await asked())[0]) === JSON.stringify({ day: '2026-12-23', start: '16:00', end: '17:00' }), 'a click asks for one hour')
      await drag(await at(3, 15.7), await at(5, 16.2))
      const moved = (await events()).find((e) => e.id === 'e2')
      check(moved.day === '2026-12-26' && moved.start === '15:30' && moved.end === '17:30', `an event moves to another day and time (${moved.day} ${moved.start}-${moved.end})`)
      const edge = await p.locator('.cal-block', { hasText: 'Edit the video' }).boundingBox()
      await drag([edge.x + 40, edge.y + edge.height - 3], [edge.x + 40, edge.y + edge.height - 3 + 54])
      check((await events()).find((e) => e.id === 'e2').end === '18:30', 'pulling its lower edge makes it longer')
      check(await p.evaluate(() => window.asked.length) === 2, 'and a drag opens nothing')
      await p.locator('.cal-block', { hasText: 'Edit the video' }).click()
      check(JSON.stringify(await asked()) === JSON.stringify([{ id: 'e2' }, '2026-12-26']), 'a click on it does')
      await p.locator('.cal-scroll').evaluate((e) => (e.scrollTop = 5 * 54))
      await drag(await at(3, 7.4), await at(3, 9.4))
      const all = await events()
      check(all.find((e) => e.id === 'e1').except.includes('2026-12-24') && all.some((e) => e.title === 'Gym' && e.repeat === 'none' && e.start === '09:00'), 'moving one day of a repeating event leaves the others')
      await p.locator('.cal-scroll').evaluate((e) => (e.scrollTop = 18 * 54))
      await p.locator('.cal-block', { hasText: 'Dinner at home' }).click()
      check(/Google Calendar/.test(await p.locator('#hint').textContent()), 'an event from Google says where it can be changed')
      await p.keyboard.press('Escape')
      check(await p.locator('#events').isVisible(), 'Escape goes back to today')
    })(),
    (async () => {
      const p = await open('2026-12-24', { data: { own: true } })
      const shown = (text) => p.locator('.cal-block', { hasText: text })
      const closed = () => p.locator('#composer').waitFor({ state: 'hidden', timeout: 8000 })
      await p.keyboard.press('n')
      await p.keyboard.type('Dinner 2')
      check((await p.locator('.composer-title').inputValue()) === 'Dinner 2' && (await p.evaluate(() => window.host.page())) === 'today', 'n opens a new event, and typing in it only types')
      await p.keyboard.press('Escape')
      await closed()
      await p.locator('#nav [data-page=habits]').click()
      await p.keyboard.press('2')
      check((await p.evaluate(() => window.host.page())) === 'calendar', 'number keys work while a button has the keyboard')
      await p.locator('.cal-new').click()
      await p.keyboard.type('Buy flowers')
      await p.locator('#composer').getByRole('button', { name: /^Tomorrow/ }).click()
      await p.waitForTimeout(500)
      await p.screenshot({ path: `${out}/composer.png` })
      await p.locator('#composer').getByRole('button', { name: 'Save' }).click()
      await closed()
      const made = await p.evaluate(() => window.host.events().items.at(-1))
      check(made.title === 'Buy flowers' && made.day === '2026-12-25' && (await shown('Buy flowers').count()) === 1, `a new event takes a title and two clicks (${made.day} ${made.start}-${made.end})`)
      await p.locator('.cal-scroll').evaluate((e) => (e.scrollTop = 11 * 54))
      const b = await p.locator('.cal-column').nth(6).boundingBox()
      const y = (hour) => b.y + (hour / 24) * b.height
      await p.mouse.move(b.x + 40, y(12))
      await p.mouse.down()
      await p.mouse.move(b.x + 45, y(13), { steps: 4 })
      await p.mouse.move(b.x + 45, y(14.5), { steps: 4 })
      await p.mouse.up()
      await p.keyboard.type('Long walk')
      await p.keyboard.press('Enter')
      await closed()
      const walk = await p.evaluate(() => window.host.events().items.at(-1))
      check(walk.title === 'Long walk' && walk.start === '12:00' && walk.end === '14:30' && walk.day === '2026-12-27', 'and a dragged one only its title and Enter')
      await shown('Long walk').click()
      await p.locator('#composer').getByRole('button', { name: 'Delete' }).click()
      await p.locator('.composer-ask').getByRole('button', { name: 'Delete' }).click()
      await closed()
      check(!(await p.evaluate(() => window.host.events().items.some((e) => e.title === 'Long walk'))), 'and it can be deleted')
    })(),
    (async () => {
      const p = await open('2026-12-24', { data: { own: true } })
      await p.clock.setFixedTime(new Date('2026-12-24T14:27:00'))
      await p.evaluate(() => window.host.saveEvent({ title: 'Tea', day: '2026-12-24', start: '14:40', end: '15:00', remind: 10, place: 'Kitchen' }))
      await p.waitForTimeout(10500)
      const early = await p.evaluate(() => (window.notes ?? []).length)
      await p.clock.setFixedTime(new Date('2026-12-24T14:30:05'))
      await p.waitForTimeout(20500)
      const notes = await p.evaluate(() => window.notes ?? [])
      check(early === 0 && notes.length === 1 && notes[0][0] === 'Tea' && /Kitchen/.test(notes[0][1]), `a reminder comes once, on time (${JSON.stringify(notes)})`)
    })(),
    ...[[1200, 800], [1440, 900], [1920, 1010], [955, 1074], [540, 960]].map(async ([width, height]) => {
      const p = await open('2026-12-24', { viewport: { width, height } })
      if (width === 540) await p.evaluate(() => window.run('film'))
      const covered = []
      let seen = 0
      for (let hour = 6; hour < 24; hour++) {
        await p.clock.setFixedTime(new Date(`2026-12-24T${String(hour).padStart(2, '0')}:10:00`))
        // Another day and back, so everything is laid out for the new hour.
        await p.evaluate(() => { const t = window.host.today(); window.host.select('2026-12-22'); window.host.select(t) })
        await p.waitForTimeout(120)
        const found = await p.evaluate(() => {
          const disc = document.querySelector('.scene-disc')
          if (disc.hidden) return null
          const d = disc.getBoundingClientRect()
          const [x, y, r] = [d.x + d.width / 2, d.y + d.height / 2, 25]
          const boxes = [...document.querySelectorAll('.scene-card')].map((e) => [e.textContent, e.getBoundingClientRect()])
          for (const e of document.querySelectorAll('.scene-head, .clock-box')) {
            const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
            while (walk.nextNode()) {
              if (walk.currentNode.parentElement.closest('.clock-spoken')) continue
              const range = document.createRange()
              range.selectNodeContents(walk.currentNode)
              for (const b of range.getClientRects()) if (b.width > 2) boxes.push([walk.currentNode.textContent, b])
            }
          }
          return boxes.filter(([, b]) => x + r > b.left && x - r < b.right && y + r > b.top && y - r < b.bottom).map(([text]) => text)
        })
        if (found) seen++
        if (found?.length) covered.push(`${hour}:10 ${found}`)
      }
      check(seen >= 15 && covered.length === 0, `sun and moon stand free over the temple at ${width}x${height}, ${seen} of 18 hours ${covered.join(' | ')}`)
    }),
    (async () => {
      const p = await open('2026-12-24')
      const n = await p.evaluate(async () => {
        const at = document.querySelector('.habits-tick')
        window.host.sparks(at, 60)
        const during = document.querySelectorAll('.sparks i').length
        for (let i = 0; i < 60 && document.querySelector('.sparks'); i++) await new Promise((r) => setTimeout(r, 100))
        return [during, document.querySelectorAll('.sparks').length]
      })
      check(n[0] > 0 && n[1] === 0, 'sparks fly and clean up after themselves')
      const area = async (id) => { const b = await p.locator(id).boundingBox(); return b.width * b.height }
      const [events, ...rest] = await Promise.all(['#events', '#month', '#todo', '#habits', '#focus'].map(area))
      for (const [width, height] of [[1200, 800], [1360, 860], [1440, 900], [1920, 1010]]) {
        await p.setViewportSize({ width, height })
        await p.waitForTimeout(150)
        check(await p.evaluate(() => { const b = document.querySelector('#board'); return b.scrollHeight <= b.clientHeight }), `everything fits at ${width}x${height}`)
      }
      check(events > 1.4 * Math.max(...rest), 'the events card is by far the largest')
    })(),
  ])
} finally {
  await browser.close()
  await server.close()
}

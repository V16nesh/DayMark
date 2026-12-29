import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from 'playwright-core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { hasChrome, openBrowser } from '../browser/browser'

/*
 * Drives the focus and clock widgets in a real Chrome with a clock we control.
 * To look at them: WIDGET_SHOTS=/some/folder npx vitest run tests/widgets
 */
const NOW = new Date(2027, 8, 22, 22, 58, 20) // 10:58 PM on a Wednesday in September: about as wide as it gets
const MIN = 60_000
type Name = 'focus' | 'clock'
type Options = { sun?: string; place?: boolean; weather?: boolean; sky?: string; night?: boolean; fahrenheit?: boolean; log?: boolean; problem?: string; name?: string }

const SIZES: Record<Name, [number, number][]> = {
  focus: [[196, 230], [226, 234], [266, 190], [270, 200], [290, 280], [250, 480], [300, 300], [360, 300], [400, 220], [520, 300], [730, 320], [380, 560], [520, 560]],
  // The three places it has on the dashboard, and a little more and less.
  clock: [[430, 112], [330, 100], [240, 84], [390, 112], [380, 100], [300, 84]],
}

describe.skipIf(!hasChrome)('focus and clock widgets', () => {
  let page: Page
  let close = async () => {}
  const problems: string[] = []

  beforeAll(async () => {
    ({ page, close } = await openBrowser())
    page.on('pageerror', (e) => problems.push(e.message))
    await page.clock.install({ time: NOW })
  }, 30_000)
  afterAll(() => close())
  beforeEach(async () => {
    problems.length = 0
    await page.goto(page.url())
    await page.clock.setSystemTime(NOW)
  })

  async function mount(name: Name, [w, h]: [number, number], options: Options = {}): Promise<void> {
    await page.setViewportSize({ width: w + 40, height: h + 40 })
    await page.evaluate(async ({ name, w, h, options }) => {
      const load = (url: string) => new Function('url', 'return import(url)')(url)
      await load('/src/app.css')
      await (await load('/src/fonts/fonts.ts')).loadFonts()
      const { todayKey, addDays } = await load('/src/core/calendar.ts')
      const win = window as any
      const today = todayKey()
      const log = Object.fromEntries(options.log === false ? [] : [75, 0, 50, 125, 25, 100, 50].map((n, i) => [addDays(today, i - 6), n]))
      const data = {
        focus: { workMinutes: 25, breakMinutes: 5, log },
        settings: { place: options.place === false ? null : { name: options.name ?? 'Cologne', latitude: 1, longitude: 1 }, fahrenheit: !!options.fahrenheit, muted: false, birthday: null, autostart: false },
        weather: options.weather === false ? null : {
          temperature: 17.4, high: 19.6, low: -0.3, sky: options.sky ?? 'cloudy', night: !!options.night, updatedAt: new Date().toISOString(),
          hours: [17.4, 17, 16.1, 15, 14, 13.2, 12.6, 12, 11.5, 11.2, 10.8, 10.5].map((temperature, i) =>
            ({ temperature, time: `${String((23 + i) % 24).padStart(2, '0')}:00`, rain: [0, 5, 10, 25, 55, 80, 65, 40, 20, 10, 0, 0][i] })),
        },
      }
      win.data = data
      win.said = []
      const host = {
        today: () => todayKey(), focus: () => data.focus, weather: () => data.weather, settings: () => data.settings,
        page: () => win.page ?? 'today',
        setFocus: (next: any) => { data.focus = next; win.widget?.refresh('focus') },
        weatherProblem: () => options.problem ?? null,
        showSettings: (open: boolean) => win.said.push(`settings ${open}`),
        cue: (cue: string) => win.said.push(cue), sparks: () => win.said.push('sparks'),
      }
      document.documentElement.lang = 'en'
      document.body.style.cssText = 'margin:20px'
      const sky = document.createElement('style')
      sky.textContent = `body::before, body::after { display: none } body { background: ${options.sun ?? '#7fa3cc'} !important }`
      const root = document.createElement('section')
      root.style.cssText = `width:${w}px;height:${h}px;container-type:size;position:relative`
      // The glass of a card comes from the dashboard; the clock lies on the sky itself.
      if (name === 'focus') root.className = 'widget'
      document.body.replaceChildren(sky, root)
      win.widget = (await load(`/src/widgets/${name}.ts`)).create(root, host)
    }, { name, w, h, options })
    await page.clock.runFor(1500)
    await settle()
  }

  /** Everything jumps to its last frame. */
  const settle = () => page.evaluate(() => document.getAnimations().forEach((a) => a.finish()))

  async function shot(name: string): Promise<void> {
    const folder = process.env.WIDGET_SHOTS
    if (!folder) return
    mkdirSync(folder, { recursive: true })
    await settle()
    await page.screenshot({ path: join(folder, `${name}.png`) })
  }

  /** Everything visible that sticks out of the widget, is cut off, or lies on top of other text. */
  const misplaced = () => page.evaluate(() => {
    const root = document.querySelector('section')!
    const box = root.getBoundingClientRect()
    const found: string[] = []
    const words: { text: string; r: DOMRect }[] = []
    for (const el of root.querySelectorAll<HTMLElement>('*')) {
      if (el.closest('svg') || /spoken/.test(el.className) || el.closest('[class*="spoken"]') || !el.checkVisibility() || getComputedStyle(el).clipPath !== 'none') continue
      const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent!.trim())
      if (!own.length && el.tagName !== 'BUTTON') continue
      const range = document.createRange()
      if (own.length) { range.setStartBefore(own[0]); range.setEndAfter(own[own.length - 1]) } else range.selectNode(el)
      const cut = getComputedStyle(el).textOverflow === 'ellipsis'
      const edge = cut ? el.getBoundingClientRect() : range.getBoundingClientRect()
      const css = getComputedStyle(el)
      const pad = cut ? parseFloat(css.paddingLeft) : 0
      // A line of text is reported with the full height of its font, which is more than what is drawn.
      const spare = Math.max(0, pad ? parseFloat(css.paddingTop) : edge.height < 2 * parseFloat(css.fontSize) ? (edge.height - parseFloat(css.fontSize)) / 2 : 0)
      const r = new DOMRect(edge.x + pad, edge.y + spare, edge.width - 2 * pad, edge.height - 2 * spare)
      if (!r.width) continue
      const label = `${el.className || el.tagName}: ${el.textContent}`
      if (r.left < box.left + 4 || r.right > box.right - 4 || r.top < box.top || r.bottom > box.bottom - 2) found.push(`outside ${label}`)
      for (const other of words) {
        const x = Math.min(r.right, other.r.right) - Math.max(r.left, other.r.left)
        const y = Math.min(r.bottom, other.r.bottom) - Math.max(r.top, other.r.top)
        if (x > 1.5 && y > 4) found.push(`overlap ${label} / ${other.text}`)
      }
      words.push({ text: label, r })
    }
    return found
  })

  for (const name of ['focus', 'clock'] as const) {
    it.each(SIZES[name])(`${name} fits in %i x %i`, async (w, h) => {
      await mount(name, [w, h])
      await shot(`${name}-${w}x${h}`)
      expect(await misplaced()).toEqual([])
      expect(problems).toEqual([])
    })
  }

  const text = (selector: string) => page.locator(selector).innerText()
  const time = async () => (await text('.focus-time')).replace(/\s/g, '')
  const said = () => page.evaluate(() => (window as any).said.splice(0) as string[])
  /** Skips ahead without playing every frame in between. */
  const jump = async (ms: number) => { await page.clock.fastForward(ms); await page.clock.runFor(50) }
  const logged = () => page.evaluate(() => Object.values((window as any).data.focus.log as Record<string, number>).at(-1))

  it('counts down, pauses, resumes and resets', async () => {
    await mount('focus', [380, 560])
    expect(await time()).toBe('25:00')
    await page.click('.focus-main')
    await page.clock.runFor(10 * MIN + 50)
    expect(await time()).toBe('15:00')
    await shot('focus-running')
    await page.click('.focus-main')
    await page.clock.runFor(30 * MIN)
    expect(await time()).toBe('15:00')
    expect(await text('.focus-main')).toBe('Resume')
    await shot('focus-paused')
    await page.click('.focus-reset')
    expect(await time()).toBe('25:00')
    expect(await logged()).toBe(60)
    expect(await said()).toEqual(['start', 'tap', 'untick'])
    // Forty minutes are played frame by frame, which takes a while on a slow computer.
  }, 20_000)

  it('rings once after the computer slept through the end, and credits the session', async () => {
    await mount('focus', [380, 560])
    await page.click('.focus-main')
    await page.clock.runFor(MIN)
    await page.clock.fastForward(8 * 60 * MIN)
    expect(await text('.focus-main')).toBe('Start break')
    expect(await time()).toBe('5:00')
    expect(await said()).toEqual(['start', 'done', 'sparks'])
    expect(await page.evaluate(() => Object.values((window as any).data.focus.log as Record<string, number>).reduce((a, b) => a + b))).toBe(425 + 25)
  })

  it('throws no sparks over another page', async () => {
    await mount('focus', [380, 560])
    await page.click('.focus-main')
    await page.evaluate(() => { (window as any).page = 'money' })
    await page.clock.fastForward(26 * MIN)
    expect(await text('.focus-main')).toBe('Start break')
    expect(await said()).toEqual(['start', 'done'])
  })

  it.each([[270, 200], [290, 280]] as [number, number][])('shows every state in the dashboard card, %i x %i', async (w, h) => {
    await mount('focus', [w, h])
    await page.getByRole('button', { name: 'Longer focus' }).click()
    expect(await time()).toBe('30:00')
    await page.click('.focus-main')
    for (const [name, minutes] of [['start', 1], ['half', 14], ['late', 12]] as const) {
      await jump(minutes * MIN)
      await shot(`card-${w}-${name}`)
      expect(await misplaced()).toEqual([])
    }
    await page.click('.focus-main')
    await shot(`card-${w}-paused`)
    expect(await misplaced()).toEqual([])
    await page.click('.focus-main')
    await jump(4 * MIN)
    await shot(`card-${w}-break`)
    expect(await text('.focus-main')).toBe('Start break')
    expect(await misplaced()).toEqual([])
    // On one line, and the total stays clear of the ring.
    const lines = await page.locator('.focus-main').evaluate((el) => { const range = document.createRange(); range.selectNodeContents(el); return range.getClientRects().length })
    expect(lines).toBe(1)
    const total = await page.evaluate(() => [document.querySelector('.focus-today')!, document.querySelector('.focus-ring')!].map((el) => el.getBoundingClientRect()).map((r) => [r.left, r.top, r.right, r.bottom]))
    expect(total[0]![2]! <= total[1]![0]! || total[0]![3]! <= total[1]![1]!).toBe(true)
  })

  it('closes the ring with the session, and animates nothing while it runs or rests', async () => {
    await mount('focus', [290, 280])
    const closed = () => page.locator('.focus-arc').evaluate((el) => parseFloat((el as SVGElement).style.strokeDasharray))
    const moving = () => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)
    expect(await closed()).toBe(0)
    expect(await moving()).toBe(0)
    await page.click('.focus-main')
    await jump(5 * MIN)
    await settle()
    expect(await closed()).toBeCloseTo(20, 0)
    expect(await moving()).toBe(0)
    await page.clock.runFor(1000)
    expect(await moving()).toBe(0)
    await page.click('.focus-main')
    expect(await moving()).toBe(0)
    await page.clock.runFor(1000)
    await page.click('.focus-main')
    await jump(20 * MIN)
    expect(await text('.focus-main')).toBe('Start break')
    expect(await closed()).toBe(100)
  })

  /** Contrast of each text with what is really behind it: painted once more without the letters, but with their shadow. */
  async function contrasts(): Promise<Record<string, number>> {
    const spots = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('section *')].flatMap((el) => {
      if (el.closest('svg') || /spoken/.test(el.className) || el.closest('[class*="spoken"]') || !el.checkVisibility() || getComputedStyle(el).clipPath !== 'none') return []
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) return []
      const range = document.createRange()
      range.selectNodeContents(el)
      const r = range.getBoundingClientRect()
      if (r.width < 3) return []
      return [{ name: el.className || el.parentElement!.className, color: getComputedStyle(el).color, x: r.x, y: r.y, w: r.width, h: r.height }]
    }))
    const style = await page.addStyleTag({ content: 'section * { color: transparent !important; text-decoration-color: transparent !important }' })
    await settle()
    const picture = (await page.screenshot()).toString('base64')
    await style.evaluate((el) => (el as Element).remove())
    return page.evaluate(async ({ spots, picture }) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${picture}`)).blob())
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')!
      ctx.drawImage(image, 0, 0)
      const light = (c: number[]) => { const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! }
      const out: Record<string, number> = {}
      for (const s of spots) {
        const inset = s.h * 0.2
        const { data } = ctx.getImageData(Math.round(s.x), Math.round(s.y + inset), Math.max(1, Math.round(s.w)), Math.max(1, Math.round(s.h - 2 * inset)))
        const mean = [0, 0, 0]
        for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) mean[c]! += data[i + c]! / (data.length / 4)
        const [r = 0, g = 0, b = 0, a = 1] = s.color.match(/[\d.]+/g)!.map(Number)
        const scale = s.color.startsWith('color(') ? 255 : 1
        const ink = [r * scale, g * scale, b * scale].map((v, i) => v * a + mean[i]! * (1 - a))
        const [hi, lo] = [light(ink), light(mean)].sort((p, q) => q - p)
        const ratio = Math.round(((hi! + 0.05) / (lo! + 0.05)) * 100) / 100
        out[s.name] = Math.min(out[s.name] ?? 99, ratio)
      }
      return out
    }, { spots, picture })
  }

  it.each([['day', '#7fa3cc'], ['dusk', '#8d7fb8'], ['night', '#141c33']])('can be read against the sky, %s', async (name, sun) => {
    for (const [w, h] of [[430, 112], [330, 100], [240, 84]] as [number, number][]) {
      for (const options of [{}, { place: false, weather: false }]) {
        await mount('clock', [w, h], { ...options, sun })
        await shot(`scene-${w}-${name}${'place' in options ? '-no-place' : ''}`)
        expect(await misplaced()).toEqual([])
        // The figures end where the line below them ends.
        const ends = await page.evaluate(() => ['.clock-digits', '.clock-weather:not([hidden]), .clock-choose:not([hidden])'].map((q) => document.querySelector(q)!.getBoundingClientRect().right))
        expect(Math.abs(ends[0]! - ends[1]!)).toBeLessThan(1)
        const found = await contrasts()
        if (process.env.WIDGET_SHOTS) console.log(name, w, JSON.stringify(found))
        for (const [part, ratio] of Object.entries(found)) expect.soft(ratio, `${part} on ${sun}`).toBeGreaterThanOrEqual(/digit|colon|half/.test(part) ? 3 : 4.5)
      }
    }
    await mount('focus', [290, 280], { sun })
    await shot(`glass-focus-${name}`)
    if (process.env.WIDGET_SHOTS) console.log(name, 'focus', JSON.stringify(await contrasts()))
  }, 20_000)

  it('changes the lengths by keyboard, keeps focus and stops at the limits', async () => {
    await mount('focus', [380, 560])
    const more = page.getByRole('button', { name: 'Longer focus' })
    await more.focus()
    for (let i = 0; i < 30; i++) await page.keyboard.press('Enter')
    expect(await time()).toBe('120:00')
    expect(await more.evaluate((el) => el === document.activeElement)).toBe(true)
    expect(await misplaced()).toEqual([])
  })

  it('does not change a countdown that is under way', async () => {
    await mount('focus', [380, 560])
    await page.click('.focus-main')
    await page.clock.runFor(MIN + 50)
    await page.evaluate(() => { const win = window as any; win.data.focus.workMinutes = 40; win.widget.refresh('focus') })
    expect(await time()).toBe('24:00')
  })

  it('leaves nothing running while it stands still', async () => {
    await mount('focus', [380, 560])
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  })

  it('turns the minute over on time', async () => {
    await mount('clock', [330, 100])
    const before = await text('.clock-time .clock-spoken')
    await page.clock.runFor(MIN)
    expect(before).toMatch(/58/)
    expect(await text('.clock-time .clock-spoken')).toMatch(/59/)
  })

  it('follows the computer into another time zone', async () => {
    const cdp = await page.context().newCDPSession(page)
    try {
      await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'America/New_York' })
      await mount('clock', [430, 112])
      const before = await text('.clock-digits')
      await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Kolkata' })
      await page.clock.runFor(MIN + 100)
      const [now, wanted] = [await text('.clock-digits'), await page.evaluate(() => { const d = new Date(); return [d.getHours() % 12, d.getMinutes()] })]
      expect(now).not.toBe(before)
      expect([Number(now.split(':')[0]) % 12, Number(now.split(':')[1])]).toEqual(wanted)
    } finally {
      await cdp.send('Emulation.setTimezoneOverride', { timezoneId: '' })
      await cdp.detach()
    }
  })

  it('offers to choose a town, and says so when the weather fails', async () => {
    await mount('clock', [240, 84], { place: false, weather: false })
    await shot('clock-no-place')
    expect(await misplaced()).toEqual([])
    await page.click('.clock-choose')
    expect(await said()).toEqual(['settings true'])
    await mount('clock', [240, 84], { weather: false, problem: 'No connection. Trying again soon.' })
    expect(await text('.clock-note')).toBe('No connection. Trying again soon.')
    await shot('clock-problem')
    expect(await misplaced()).toEqual([])
  })

  it('converts to Fahrenheit, never shows minus zero, and treats names as text', async () => {
    await mount('clock', [430, 112], { name: '<img src=x onerror=alert(1)> Llanfairpwllgwyngyllgogerychwyrndrobwll' })
    expect(await text('.clock-temperature')).toBe('17°')
    expect(await page.locator('.clock-range [aria-hidden]').innerText()).toBe('↑20° ↓0°')
    expect(await page.locator('.clock-place img').count()).toBe(0)
    expect(await misplaced()).toEqual([])
    await mount('clock', [430, 112], { fahrenheit: true })
    expect(await text('.clock-temperature')).toBe('63°')
  })

  it('says how old the weather is once it is old', async () => {
    await mount('clock', [430, 112])
    await page.clock.runFor(4 * 60 * MIN)
    expect(await text('.clock-place')).toMatch(/^Cologne, as of /)
  })

  it('draws every sky', async () => {
    for (const sky of ['clear', 'cloudy', 'overcast', 'fog', 'rain', 'snow', 'storm']) {
      for (const night of [false, true]) {
        await mount('clock', [430, 112], { sky, night })
        await shot(`sky-${sky}${night ? '-night' : ''}`)
      }
    }
    expect(problems).toEqual([])
  }, 30_000)
})

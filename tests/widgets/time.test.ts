import type { Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { hasChrome, openBrowser } from '../browser/browser'

/** The time picker, used with a real mouse and keyboard. TIME_SHOTS=/some/folder also takes pictures. */
describe.skipIf(!hasChrome)('time picker', () => {
  let page: Page
  let close: () => Promise<void>
  beforeAll(async () => {
    ({ page, close } = await openBrowser())
    await page.setViewportSize({ width: 560, height: 240 })
  }, 30_000)
  afterAll(() => close?.())

  const range = (start: string, end: string, width = 500, on = page) => on.evaluate(`(async () => {
    await import('/src/app.css'); await (await import('/src/fonts/fonts.ts')).loadFonts()
    const { timeRange } = await import('/src/widgets/kit/time.ts')
    window.said = []
    window.picker = timeRange({ start: '${start}', end: '${end}', onChange: (a, b) => said.push(a + '-' + b) })
    document.body.replaceChildren(picker.el)
    document.body.style.cssText = 'background:#3f5f8d;padding:20px;width:${width}px;box-sizing:content-box'
  })()`)
  const one = (value: string) => page.evaluate(`(async () => {
    const { timeOne } = await import('/src/widgets/kit/time.ts')
    window.said = []
    window.picker = timeOne({ value: '${value}', label: 'Dose', onChange: (v) => said.push(v) })
    document.body.replaceChildren(picker.el)
  })()`)
  const last = () => page.evaluate('said.at(-1) ?? null')
  const drag = async (label: string, minutes: number, span = 1800) => {
    const knob = (await page.getByRole('slider', { name: label, exact: true }).boundingBox())!
    const lane = (await page.locator('.time-lane').boundingBox())!
    const [x, y] = [knob.x + knob.width / 2, knob.y + knob.height / 2]
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + (minutes / span) * lane.width, y, { steps: 6 })
    await page.mouse.up()
  }

  it('drags the start, the end and the whole block in quarter hours', async () => {
    await range('14:00', '15:00')
    await drag('End', 90)
    expect(await last()).toBe('14:00-16:30')
    await drag('Start', -60)
    expect(await last()).toBe('13:00-16:30')
    await drag('Whole time', 120)
    expect(await last()).toBe('15:00-18:30')
    // The start cannot be pushed past the end.
    await drag('Start', 600)
    expect(await last()).toBe('18:15-18:30')
  })

  it('goes past midnight, but not all the way round', async () => {
    await range('22:00', '23:00')
    await drag('End', 180)
    expect(await last()).toBe('22:00-02:00')
    expect(await page.getByRole('slider', { name: 'End' }).getAttribute('aria-valuetext')).toBe('2:00, next day')
    await page.getByRole('slider', { name: 'End' }).press('End')
    expect(await last()).toBe('22:00-21:45')
  })

  it('brings the block to a press beside it, and sets lengths with one tap', async () => {
    await range('09:00', '10:00')
    const lane = (await page.locator('.time-lane').boundingBox())!
    await page.mouse.click(lane.x + lane.width * (18 / 30), lane.y + 20)
    expect(await last()).toBe('18:00-19:00')
    await page.getByRole('button', { name: '1.5 h' }).click()
    expect(await last()).toBe('18:00-19:30')
    expect(await page.getByRole('button', { name: '1.5 h' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('steps to the next quarter with buttons and keys', async () => {
    await range('07:52', '10:20')
    await page.getByRole('button', { name: 'Start later' }).click()
    expect(await last()).toBe('08:00-10:28')
    await page.getByRole('button', { name: 'End earlier' }).click()
    expect(await last()).toBe('08:00-10:15')
    const block = page.getByRole('slider', { name: 'Whole time' })
    await block.press('PageUp')
    await block.press('ArrowLeft')
    expect(await last()).toBe('08:45-11:00')
    expect(await block.getAttribute('aria-valuetext')).toBe('8:45–11:00')
  })

  it('stays within the day, and says nothing when set from outside', async () => {
    await range('23:30', '00:30')
    await page.getByRole('slider', { name: 'Whole time' }).press('End')
    expect(await last()).toBe('23:45-00:45')
    await page.evaluate(`{ said.length = 0; picker.set('10:00', '11:00') }`)
    expect(await last()).toBeNull()
    expect(await page.getByRole('slider', { name: 'Start' }).getAttribute('aria-valuetext')).toBe('10:00')
  })

  it('picks a single time', async () => {
    await one('08:00')
    await drag('Dose', 135, 1440)
    expect(await last()).toBe('10:15')
    await page.getByRole('button', { name: 'Dose later' }).click()
    await page.getByRole('slider', { name: 'Dose' }).press('PageDown')
    expect(await last()).toBe('10:00')
    await page.getByRole('slider', { name: 'Dose' }).press('End')
    expect(await last()).toBe('23:45')
  })

  it('fits a narrow place with American times', async () => {
    const american = await openBrowser('en-US')
    try {
      await american.page.setViewportSize({ width: 340, height: 240 })
      await range('10:30', '12:45', 300, american.page)
      const spill = await american.page.evaluate(`[...document.querySelectorAll('.time *')].filter((el) => el.getBoundingClientRect().right > 320.5).map((el) => el.className)`)
      expect(spill).toEqual([])
      if (process.env.TIME_SHOTS) {
        await american.page.screenshot({ path: `${process.env.TIME_SHOTS}/time-us.png` })
        await range('09:00', '10:00')
        await page.screenshot({ path: `${process.env.TIME_SHOTS}/time-range.png` })
        await range('21:00', '01:30')
        await page.screenshot({ path: `${process.env.TIME_SHOTS}/time-late.png` })
        await one('08:00')
        await page.screenshot({ path: `${process.env.TIME_SHOTS}/time-one.png` })
      }
    } finally { await american.close() }
  }, 20_000)
})

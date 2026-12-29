import type { Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { OwnEvent } from '../../src/shared/types'
import { hasChrome, openBrowser } from '../browser/browser'

describe.skipIf(!hasChrome)('the calendar page', () => {
  let page: Page
  let close: () => Promise<void>
  beforeAll(async () => {
    ({ page, close } = await openBrowser())
    await page.clock.setFixedTime(new Date(2027, 0, 14, 10, 40))
    await page.setViewportSize({ width: 1360, height: 900 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
  }, 60_000)
  afterAll(() => close?.())

  async function mount(event: Partial<OwnEvent>) {
    await page.evaluate(`Promise.all([import('/tests/widgets/mount.ts'), import('/tests/widgets/mockHost.ts'), import('/src/pages/calendar.ts')])
      .then(([m, k, c]) => m.mountAs(c.create, 'page-calendar', 'page', { ...k.emptyState(), page: 'calendar' }))
      .then((m) => { window.m = m; m.host.saveEvent(${JSON.stringify({ title: 'Call', day: '2027-01-13', ...event })}); m.host.notify('page') })`)
    await page.locator('.cal-block').first().waitFor()
    // The page paints once more when it knows its size, so wait until the event has stayed the same element for a while.
    await page.evaluate(`new Promise((done) => {
      let [last, same] = [null, 0]
      const look = () => {
        const now = document.querySelector('.cal-block')
        same = now && now === last ? same + 1 : 0
        last = now
        same >= 10 ? done() : requestAnimationFrame(look)
      }
      look()
    })`)
  }
  const first = async () => ((await page.evaluate('window.m.host.events().items')) as OwnEvent[])[0]
  /** On a slow computer the page may still paint once more. That ends a drag on purpose, so only then it is done again. */
  async function dragADay(down = 0) {
    for (let tries = 0; tries < 5; tries++) {
      const { x, y, width } = await page.evaluate(() => {
        const block = (window as any).grabbed = document.querySelector('.cal-block')!
        block.scrollIntoView({ block: 'center' })
        const { x, y } = block.getBoundingClientRect()
        return { x, y, width: document.querySelector('.cal-column')!.getBoundingClientRect().width }
      })
      await page.mouse.move(x + 12, y + 6)
      await page.mouse.down()
      await page.mouse.move(x + 12 + width, y + 6 + down, { steps: 6 })
      const interrupted = !(await page.evaluate('window.grabbed.isConnected'))
      await page.mouse.up()
      if (!interrupted) return
      await page.evaluate('window.m.host.calls.composed.length = 0')
    }
    throw new Error('The page never stopped painting')
  }

  it.each([['09:15', '09:30'], ['09:10', '09:20'], ['20:00', '01:00'], ['12:00', '13:00'], ['12:00', null]])('keeps the length of %s–%s on another day', async (start, end) => {
    await mount({ start, end })
    await dragADay()
    expect(await first()).toMatchObject({ day: '2027-01-14', start, end })
  })
  it('moves the end along with the start', async () => {
    await mount({ start: '20:00', end: '01:00' })
    await dragADay(54)
    expect(await first()).toMatchObject({ day: '2027-01-14', start: '21:00', end: '02:00' })
  })
  it('takes the first click after a drag', async () => {
    await mount({ start: '12:00', end: '13:00' })
    await dragADay()
    expect(await page.evaluate('window.m.host.calls.composed.length')).toBe(0)
    await page.getByRole('radio', { name: 'Month' }).click()
    await page.locator('.cal-cell').nth(10).click({ position: { x: 60, y: 60 } })
    expect(await page.evaluate('window.m.host.calls.composed.length')).toBe(1)
  })
  it('leaves the keyboard and the place on the page alone when something changes', async () => {
    await mount({ start: '12:00', end: '13:00' })
    await page.locator('.cal-scroll').evaluate((e) => { e.scrollTop = 333 })
    await page.locator('.cal-block').first().evaluate((e) => (e as HTMLElement).focus({ preventScroll: true }))
    const at = () => page.evaluate('[document.activeElement.textContent, document.querySelector(".cal-scroll").scrollTop]')
    const before = await at()
    await page.evaluate("window.m.host.notify('feeds')")
    expect(await at()).toEqual(before)
    // Moved to another day it is still the same event.
    await page.evaluate('window.m.host.saveEvent({ id: window.m.host.events().items[0].id, day: "2027-01-15" })')
    expect(await at()).toEqual(before)
    // Gone: the day it was on.
    await page.evaluate('window.m.host.removeEvent(window.m.host.events().items[0].id)')
    expect(await page.evaluate('document.activeElement.ariaLabel')).toMatch(/15 January/)
  })
})

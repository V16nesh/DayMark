import type { Page } from 'playwright-core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { hasChrome, openBrowser } from '../browser/browser'

/** The event window, used with mouse and keyboard. COMPOSER_SHOTS=/some/folder also takes pictures. */
describe.skipIf(!hasChrome)('event window', () => {
  let page: Page
  let close: () => Promise<void>
  const problems: string[] = []
  beforeAll(async () => {
    ({ page, close } = await openBrowser())
    page.on('pageerror', (e) => problems.push(e.message))
    // Thursday 14 January 2027, 10:40.
    await page.clock.setFixedTime(new Date(2027, 0, 14, 10, 40))
    await page.emulateMedia({ reducedMotion: 'reduce' })
  }, 30_000)
  afterAll(() => close?.())
  beforeEach(async () => {
    await page.setViewportSize({ width: 700, height: 800 })
    await page.evaluate(`Promise.all([import('/tests/widgets/mount.ts'), import('/src/widgets/composer.ts')])
      .then(([m, w]) => m.mountAs(w.create, 'composer', '', 'empty')).then((x) => { window.mounted = x })`)
  })
  const run = <T>(code: string) => page.evaluate(`{ const { host, widget } = window.mounted; ${code} }`) as Promise<T>
  const open = (args = '{}') => run(`widget.open(${args})`)
  const saved = <T = Record<string, unknown>[]>() => page.evaluate('window.mounted.host.state.own.items') as Promise<T>
  const tap = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const picture = async (name: string) => { if (process.env.COMPOSER_SHOTS) await page.screenshot({ path: `${process.env.COMPOSER_SHOTS}/${name}.png` }) }

  it('makes a simple event with a title, two taps and Save', async () => {
    await open()
    await page.keyboard.type('Lunch with Sam')
    await tap('Tomorrow')
    await tap('1.5 h')
    await picture('new')
    await tap('Save')
    expect(await saved()).toEqual([expect.objectContaining({
      id: expect.stringMatching(/^e./), title: 'Lunch with Sam', day: '2027-01-15', lastDay: '2027-01-15', start: '11:00', end: '12:30', repeat: 'none', color: 'blue', remind: null,
    })])
    expect(await page.evaluate('window.mounted.host.calls.panels')).toEqual([true, false])
    expect(await page.evaluate('window.mounted.host.calls.drafts')).toEqual([])
  })

  it('saves with Enter, and asks for a title first', async () => {
    await open(`{ day: '2027-01-20', start: '15:15', end: '16:00' }`)
    await page.keyboard.press('Enter')
    expect(await page.locator('.composer > .kit-note').innerText()).toBe('Give it a title first.')
    expect(await saved()).toEqual([])
    await page.keyboard.type('Dentist')
    await page.keyboard.press('Enter')
    expect(await saved()).toEqual([expect.objectContaining({ title: 'Dentist', day: '2027-01-20', start: '15:15', end: '16:00' })])
  })

  it('picks any other day from the small month, by mouse and by keyboard', async () => {
    await open()
    await tap('Another day')
    await page.getByRole('button', { name: 'Next month' }).click()
    await picture('month')
    await page.getByRole('button', { name: 'Tuesday, 9 February, 2027' }).click()
    expect(await page.locator('.kit-set').innerText()).toBe('Tue 9 February')
    await tap('Tue 9 February')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('PageDown')
    await page.keyboard.press('Enter')
    await page.getByLabel('Title').fill('Trip')
    await tap('Save')
    expect(await saved()).toEqual([expect.objectContaining({ day: '2027-03-01' })])
  })

  it('makes an all-day event over several days', async () => {
    await open(`{ day: '2027-01-15', start: null }`)
    await page.keyboard.type('Skiing')
    for (let i = 0; i < 3; i++) await tap('One day more')
    // Moving it keeps its length.
    await tap('Sat 16')
    await tap('Save')
    expect(await saved()).toEqual([expect.objectContaining({ day: '2027-01-16', lastDay: '2027-01-19', start: null, end: null })])
  })

  it('sets repeat, end, colour, reminder, place and notes', async () => {
    await open()
    await page.keyboard.type('Choir')
    await tap('Repeat')
    await tap('Every week')
    await tap('Until a day')
    await page.getByRole('button', { name: 'Thursday, 11 February, 2027' }).click()
    await page.getByRole('radio', { name: 'Rose' }).click()
    await tap('Reminder')
    expect(await page.getByText('Reminders only come while Daymark is open.').isVisible()).toBe(true)
    await tap('30 min before')
    await page.locator('.composer-more').getByRole('button', { name: 'Place' }).click()
    await page.keyboard.type('Old town hall')
    await page.locator('.composer-more').getByRole('button', { name: 'Notes' }).click()
    await page.keyboard.type('Blue folder')
    await page.keyboard.press('Enter')
    await page.keyboard.type('and a pencil')
    await picture('full')
    // Google's page could not take a repeating event as it is.
    expect(await page.locator('.composer-google').isHidden()).toBe(true)
    await page.keyboard.press('Control+Enter')
    expect(await saved()).toEqual([expect.objectContaining({
      repeat: 'weekly', until: '2027-02-11', color: 'rose', remind: 30, place: 'Old town hall', notes: 'Blue folder\nand a pencil',
    })])
  })

  it('drops a reminder that does not exist for the other kind of event', async () => {
    await open()
    await page.keyboard.type('Holiday')
    await tap('Reminder')
    await tap('10 min before')
    await tap('All day')
    await tap('Save')
    expect(await saved()).toEqual([expect.objectContaining({ start: null, remind: null })])
  })

  it('opens Google Calendar only when asked to', async () => {
    await open()
    await page.keyboard.type('Picnic')
    await page.getByRole('checkbox', { name: /Google Calendar/ }).click()
    await tap('Save')
    expect(await page.evaluate('window.mounted.host.calls.drafts')).toEqual([{ title: 'Picnic', day: '2027-01-14', start: '11:00', end: '12:00' }])
  })

  it('changes an event and leaves the rest of it alone', async () => {
    await run(`host.saveEvent({ title: 'Yoga', day: '2027-01-12', start: '18:00', end: '19:00', color: 'green', remind: 45, notes: 'Mat', except: ['2027-01-19'], repeat: 'weekly' })`)
    const before = await saved()
    await open(`{ id: host.events().items[0].id }, '2027-01-26'`)
    expect(await page.getByText('Changes here apply to every repeat.').isVisible()).toBe(true)
    await page.getByLabel('Title').fill('Yoga class')
    await picture('change')
    await tap('Save')
    expect(await saved()).toEqual([expect.objectContaining({
      id: before[0].id, title: 'Yoga class', day: '2027-01-12', start: '18:00', end: '19:00', color: 'green', remind: 45, notes: 'Mat', except: ['2027-01-19'], repeat: 'weekly',
    })])
  })

  it('deletes one day of a repeating event, or all of it', async () => {
    await run(`host.saveEvent({ title: 'Yoga', day: '2027-01-12', start: '18:00', end: '19:00', repeat: 'weekly' })`)
    await open(`{ id: host.events().items[0].id }, '2027-01-26'`)
    await tap('Delete')
    await picture('delete')
    await tap('Only this day')
    expect(await saved()).toEqual([expect.objectContaining({ except: ['2027-01-26'] })])
    await open(`{ id: host.events().items[0].id }, '2027-02-02'`)
    await tap('Delete')
    await tap('Keep it')
    expect(await saved()).toHaveLength(1)
    await tap('Delete')
    await tap('All of them')
    expect(await saved()).toEqual([])
  })

  it('starts clean every time', async () => {
    await run(`host.saveEvent({ title: 'Yoga', day: '2027-01-12', start: '18:00', end: '19:00', color: 'green', place: 'Hall' })`)
    await open(`{ id: host.events().items[0].id }`)
    await open()
    expect(await page.getByLabel('Title').inputValue()).toBe('')
    expect(await page.getByRole('radio', { name: 'Blue' }).getAttribute('aria-checked')).toBe('true')
    expect(await page.getByRole('button', { name: 'Delete' }).isHidden()).toBe(true)
    expect(await page.evaluate('document.activeElement.ariaLabel')).toBe('Title')
  })

  it('fits a small window, with everything open and Save always in reach', async () => {
    await page.setViewportSize({ width: 420, height: 560 })
    await open(`{ day: '2027-01-25', repeat: 'weekly' }`)
    await tap('Every week')
    await tap('Until a day')
    const spill = await page.evaluate(`[...document.querySelectorAll('.composer *')].filter((el) => {
      const r = el.getBoundingClientRect(); return el.checkVisibility() && (r.right > 406.5 || r.left < 13.5) }).map((el) => el.className)`)
    expect(spill).toEqual([])
    const box = (await page.locator('.composer-foot').boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(546)
    await picture('small')
  })

  it('moves the end of a series along with its first day', async () => {
    await run(`host.saveEvent({ title: 'Course', day: '2027-01-08', start: '18:00', end: '19:00', repeat: 'weekly', until: '2027-01-15' })`)
    await open(`{ id: host.events().items[0].id }`)
    await tap('Sun 17')
    await tap('Save')
    expect(await saved()).toEqual([expect.objectContaining({ day: '2027-01-17', repeat: 'weekly', until: '2027-01-24' })])
  })

  it('never offers a time that is over', async () => {
    const guess = (hour: number, minute: number) => page.evaluate(`import('/src/widgets/composer.ts').then((c) => c.firstGuess('2027-01-14', '2027-01-14', new Date(2027, 0, 14, ${hour}, ${minute})))`)
    expect([await guess(10, 40), await guess(22, 59), await guess(23, 0), await guess(23, 30), await guess(23, 50)]).toEqual(['11:00', '23:00', '23:15', '23:45', '23:50'])
  })

  it('raised no errors along the way', () => expect(problems).toEqual([]))
})

import type { Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { hasChrome, openBrowser } from '../browser/browser'

/** The Habits page, used with mouse and keyboard. HABITS_SHOTS=/some/folder also takes pictures. */
describe.skipIf(!hasChrome)('habits page', () => {
  let page: Page
  let close: () => Promise<void>
  const problems: string[] = []
  beforeAll(async () => {
    ({ page, close } = await openBrowser())
    page.on('pageerror', (e) => problems.push(e.message))
    // Thursday 14 January 2027.
    await page.clock.setFixedTime(new Date(2027, 0, 14, 10, 40))
    await page.emulateMedia({ reducedMotion: 'reduce' })
  }, 30_000)
  afterAll(() => close?.())

  const mount = async (state: 'empty' | 'full', width = 1360, height = 860, shown = 'habits') => {
    await page.setViewportSize({ width, height })
    await page.evaluate(`Promise.all([import('/tests/widgets/mount.ts'), import('/tests/widgets/mockHost.ts'), import('/src/pages/habits.ts')])
      .then(([m, k, w]) => m.mountAs(w.create, 'page-habits', 'page', { ...k.${state}State(), page: '${shown}' })).then((x) => { window.mounted = x })`)
  }
  const host = <T>(code: string) => page.evaluate(`window.mounted.host.${code}`) as Promise<T>
  const cell = (name: string, day: string) => page.getByRole('checkbox', { name: `${name}, ${day}`, exact: true })
  const names = () => page.locator('.habitpage-words b').allInnerTexts()
  const picture = async (name: string) => { if (process.env.HABITS_SHOTS) await page.screenshot({ path: `${process.env.HABITS_SHOTS}/${name}.png` }) }

  it('starts from an idea with one tap', async () => {
    await mount('empty')
    await picture('empty')
    await page.getByRole('button', { name: 'Work out' }).click()
    expect(await names()).toEqual(['Work out'])
    expect(await page.locator('.habitpage-words small').innerText()).toBe('Mon, Wed, Fri')
    expect(await page.getByRole('button', { name: 'Work out', exact: true }).count()).toBe(0)
    // Thursday is a day off, so there is nothing open today.
    expect(await page.locator('.habitpage-count').innerText()).toBe('A day off')
    expect(await host('habits().habits[0]')).toEqual({ id: expect.stringMatching(/^h./), name: 'Work out', icon: 'dumbbell', days: [1, 3, 5], since: '2027-01-14', until: null })
  })

  it('ticks today and past days, but no future ones', async () => {
    await mount('full')
    const today = cell('Walk the dog', 'Thursday, 14 January')
    await today.click()
    expect(await today.getAttribute('aria-checked')).toBe('true')
    expect(await page.evaluate('document.activeElement.ariaLabel')).toBe('Walk the dog, Thursday, 14 January')
    expect(await cell('Walk the dog', 'Friday, 15 January').isDisabled()).toBe(true)
    await page.getByRole('button', { name: 'Previous week' }).click()
    expect(await page.locator('.habitpage-week .kit-title').innerText()).toBe('4 January – 10 January')
    const past = cell('Walk the dog', 'Tuesday, 5 January')
    const before = await past.getAttribute('aria-checked')
    await past.click()
    expect(await past.getAttribute('aria-checked')).not.toBe(before)
    await page.getByRole('button', { name: 'This week' }).click()
    expect(await page.getByRole('button', { name: 'Next week' }).isDisabled()).toBe(true)
  })

  it('walks through the days with the arrow keys', async () => {
    await mount('full')
    await cell('Read ten pages', 'Thursday, 14 January').focus()
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowLeft']) await page.keyboard.press(key)
    // Friday cannot be ticked, so the first press stayed where it was.
    const at = await page.evaluate('document.activeElement.ariaLabel')
    expect(at).toBe('Walk the dog, Tuesday, 12 January')
    expect(await page.locator('.habitpage-tick[tabindex="0"]').count()).toBe(6)
  })

  it('makes a habit with a drawing and its own days', async () => {
    await mount('full')
    await page.getByRole('button', { name: 'New habit' }).click()
    await page.keyboard.press('Enter')
    expect(await page.locator('.habitedit .kit-note').innerText()).toBe('Give it a name first.')
    await page.keyboard.type('Water the garden')
    await page.getByRole('button', { name: 'Calm' }).click()
    for (const day of ['Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']) await page.getByRole('button', { name: day, exact: true }).click()
    await picture('editor')
    await page.getByRole('button', { name: 'Save' }).click()
    expect((await names()).at(-1)).toBe('Water the garden')
    expect(await host('habits().habits.at(-1)')).toMatchObject({ icon: 'leaf', days: [0, 1] })
    // The new one is on show in the big card.
    expect(await page.locator('.habitpage-title .kit-headline').innerText()).toBe('Water the garden')
  })

  it('shows one habit, changes it, and removes it only after asking', async () => {
    await mount('full')
    await page.locator('.habitpage-name', { hasText: 'Read ten pages' }).click()
    expect(await page.locator('.habitpage-numbers dd').first().innerText()).toBe('5 days')
    await picture('one')
    await page.getByRole('button', { name: 'Edit' }).click()
    await page.getByLabel('Name').fill('Read twenty pages')
    await page.getByRole('button', { name: 'Save' }).click()
    expect((await names())[0]).toBe('Read twenty pages')
    const ticks = await host<number>(`habits().done['2027-01-13'].length`)
    await page.getByRole('button', { name: 'Edit' }).click()
    await page.getByRole('button', { name: 'Remove', exact: true }).click()
    expect(await names()).toHaveLength(6)
    await page.getByRole('button', { name: 'Remove it' }).click()
    expect(await names()).toHaveLength(5)
    expect(await host(`habits().done['2027-01-13'].length`)).toBe(ticks)
    expect(await page.locator('.habitpage-title .kit-headline').innerText()).toBe('All habits')
  })

  it('shows names as plain text', async () => {
    await mount('empty')
    await page.evaluate(`import('/src/core/habits.ts').then((c) => { const { host } = window.mounted
      host.setHabits(c.addHabit(host.habits(), '<img src=x onerror=alert(1)>', '2027-01-14')) })`)
    expect(await names()).toEqual(['<img src=x onerror=alert(1)>'])
    expect(await page.locator('.habitpage img').count()).toBe(0)
  })

  it('does nothing while another page is on show, and catches up afterwards', async () => {
    await mount('full', 1360, 860, 'today')
    expect(await page.locator('.habitpage-list li').count()).toBe(0)
    await page.evaluate(`for (const c of ['habits', 'day']) window.mounted.host.notify(c)`)
    expect(await page.locator('.habitpage-list li').count()).toBe(0)
    await host(`go('habits')`)
    expect(await page.locator('.habitpage-list li').count()).toBe(6)
  })

  it.each([[420, 860], [760, 900], [1000, 760], [1360, 860], [1920, 1080]])('fits a window %i wide, with as many habits as there can be', async (width, height) => {
    await mount('full', width, height)
    for (const name of ['Sit still for five minutes', 'Work out', 'Write three lines', 'In bed by eleven']) await page.getByRole('button', { name }).click()
    await page.evaluate(`document.activeElement.blur(); document.querySelector('.page').scrollTop = 0`)
    await picture(`page-${width}`)
    const spill = await page.evaluate(`[...document.querySelectorAll('.habitpage *')].filter((el) => {
      const r = el.getBoundingClientRect(); const box = document.querySelector('.habitpage').getBoundingClientRect()
      return el.checkVisibility() && !el.closest('.habitpage-months, svg') && (r.right > box.right + 0.5 || r.left < box.left - 0.5) }).map((el) => el.className || el.tagName)`)
    expect(spill).toEqual([])
    // Nothing runs under its neighbour.
    const cut = await page.evaluate(`[...document.querySelectorAll('.habitpage-row .habitpage-name')].filter((n) => {
      const a = n.getBoundingClientRect(), b = n.nextElementSibling.getBoundingClientRect(); return a.right > b.left + 1 && a.bottom > b.top + 1 && a.top < b.bottom - 1 && ${width} > 760 }).length`)
    expect(cut).toBe(0)
    expect(await page.evaluate('document.getAnimations().length')).toBe(0)
  })

  it('raised no errors along the way', () => expect(problems).toEqual([]))
})

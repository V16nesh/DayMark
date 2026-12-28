import type { Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { hasChrome, openBrowser } from '../browser/browser'

/* Uses the real widgets like a person would: mouse and keyboard, in a real browser, with a made-up app behind them. */
describe.skipIf(!hasChrome)('widgets', () => {
  let page: Page
  let close: () => Promise<void>
  const problems: string[] = []
  beforeAll(async () => {
    ({ page, close } = await openBrowser())
    page.on('pageerror', (e) => problems.push(e.message))
    await page.setViewportSize({ width: 420, height: 560 })
    // Fixed at 10:40 on the made-up day.
    await page.clock.setFixedTime(new Date(2027, 0, 14, 10, 40))
    await page.emulateMedia({ reducedMotion: 'reduce' })
  }, 30_000)
  afterAll(() => close?.())

  const mount = async (name: string, state: 'empty' | 'full', width = 420, height = 560) => {
    await page.evaluate(`Promise.all([import('/tests/widgets/mount.ts'), import('/src/widgets/${name}.ts')])
      .then(([m, w]) => m.mount(w.create, ${width}, ${height}, '${state}')).then((x) => { window.mounted = x })`)
  }
  const host = <T>(expression: string) => page.evaluate(`window.mounted.host.${expression}`) as Promise<T>
  const texts = (selector: string) => page.locator(selector).allInnerTexts()

  describe('events', () => {
    it('leads with what is on now, and lists a long event once', async () => {
      await mount('events', 'full')
      expect(await texts('.events-lead > p')).toEqual(['Now', 'Planning for the garden project', 'Until 11:30'])
      expect(await page.locator('.events-item', { hasText: 'Skiing' }).innerText()).toContain('until 22 January')
      // The one that leads and the one that is over are not repeated.
      expect((await texts('.events-name')).slice(0, 2)).toEqual(['Dentist', 'Yoga\nOld gym'])
    })

    it('shows another day first, and leads back to today', async () => {
      await mount('events', 'full')
      await host(`select('2027-01-23')`)
      expect((await texts('.events-lead > p')).slice(0, 2)).toEqual(['23 January', 'Saturday'])
      expect((await texts('.events-day h3'))[0]).toContain('Saturday')
      await page.getByRole('button', { name: 'Back to today' }).click()
      expect(await host('selected()')).toBe('2027-01-14')
    })

    it('writes times and dates the way the system does', async () => {
      const american = await openBrowser('en-US')
      try {
        await american.page.clock.setFixedTime(new Date(2027, 0, 14, 10, 40))
        await american.page.emulateMedia({ reducedMotion: 'reduce' })
        await american.page.evaluate(`Promise.all([import('/tests/widgets/mount.ts'), import('/src/widgets/events.ts')])
          .then(([m, w]) => m.mount(w.create, 420, 560, 'full')).then(() => {})`)
        const all = (await american.page.locator('.events-agenda').innerText()).replace(/\s/g, ' ')
        expect(all).toContain('Until 11:30 AM')
        expect(all).toContain('1:15 – 2:00 PM')
        expect(all).toContain('January 15')
      } finally { await american.close() }
    }, 20_000)

    it('shows markup in titles as plain text', async () => {
      await mount('events', 'full')
      await page.evaluate(`{ const { host } = window.mounted
        host.state.events['2027-01-14'] = [{ id: 'x', title: '<img src=x onerror=alert(1)>', start: null, end: null }]
        host.notify('events') }`)
      expect(await page.locator('.events-name').first().innerText()).toBe('<img src=x onerror=alert(1)>')
      expect(await page.locator('#root img, section img').count()).toBe(0)
    })

    it('keeps focus and scroll through a refresh', async () => {
      await mount('events', 'full', 420, 320)
      await page.evaluate(`document.querySelector('.kit-scroll').scrollTop = 40`)
      await page.getByRole('button', { name: 'New event' }).focus()
      await page.evaluate(`{ const { host } = window.mounted
        host.state.events['2027-01-15'] = []; for (const c of ['events', 'feeds', 'day']) host.notify(c) }`)
      expect(await page.evaluate(`document.activeElement.ariaLabel`)).toBe('New event')
      expect(await page.evaluate(`document.querySelector('.kit-scroll').scrollTop`)).toBe(40)
    })

    it('opens the event window for a new event on the selected day', async () => {
      await mount('events', 'full')
      await host(`select('2027-01-23')`)
      await page.getByRole('button', { name: 'New event' }).click()
      expect(await host('calls.composed')).toEqual([[{ day: '2027-01-23' }, undefined]])
      await page.getByRole('button', { name: 'Events', exact: true }).click()
      expect(await host('page()')).toBe('calendar')
    })

    it('is useful without a connected calendar', async () => {
      await mount('events', 'empty', 270, 180)
      await page.getByRole('button', { name: 'Connect Google Calendar' }).click()
      expect(await host('calls.settingsOpen')).toEqual([true])
      await page.getByRole('button', { name: 'New event' }).click()
      expect(await host('calls.composed')).toEqual([[{ day: '2027-01-14' }, undefined]])
      await host(`saveEvent({ title: 'Lunch', day: '2027-01-14', start: '12:30', end: '13:30' })`)
      expect((await texts('.events-lead-title'))).toEqual(['Lunch'])
      expect(await page.getByRole('button', { name: 'Sync now' }).isHidden()).toBe(true)
    })

    it('opens own events on a click, on the day that was clicked, and leaves the others alone', async () => {
      await mount('events', 'full')
      await host(`saveEvent({ title: 'Swim', day: '2027-01-13', start: '18:00', end: '19:00', repeat: 'daily', color: 'rose', place: 'Hall' })`)
      const rows = page.locator('.events-own', { hasText: 'Swim' })
      expect(await rows.nth(1).innerText()).toContain('Hall')
      await rows.nth(1).click()
      expect(await host('calls.composed')).toEqual([[{ id: await host('events().items.at(-1).id') }, '2027-01-15']])
      expect(await page.locator('div.events-item', { hasText: 'Dentist' }).count()).toBe(1)
    })
  })

  describe('habits', () => {
    it('adds, ticks, renames and removes with two clicks', async () => {
      await mount('habits', 'empty')
      await page.getByRole('button', { name: 'Add a habit' }).click()
      await page.keyboard.type('Read')
      await page.keyboard.press('Enter')
      const tick = page.getByRole('checkbox', { name: 'Read' })
      await tick.click()
      expect(await tick.getAttribute('aria-checked')).toBe('true')
      expect(await host('calls.cues')).toEqual(['tap', 'done'])
      expect(await page.locator('.habits-count').innerText()).toBe('All done')

      await page.getByRole('button', { name: 'Rename Read' }).click()
      await page.keyboard.type('Read more')
      await page.keyboard.press('Escape')
      expect(await texts('.habits-name')).toEqual(['Read'])
      await page.getByRole('button', { name: 'Rename Read' }).click()
      await page.keyboard.type('Read more')
      await page.keyboard.press('Enter')
      expect(await texts('.habits-name')).toEqual(['Read more'])

      await page.locator('.habits-tile:not(.habits-new)').hover()
      await page.getByRole('button', { name: 'Remove Read more' }).click()
      expect(await page.locator('.habits-tile:not(.habits-new)').count()).toBe(1)
      await page.getByRole('button', { name: 'Remove Read more' }).click()
      expect(await page.locator('.habits-tile:not(.habits-new)').count()).toBe(0)
      expect(await host('habits().done')).toEqual({ '2027-01-14': [await host('habits().habits[0].id')] })
    })

    it('ticks the selected day, but never a future one', async () => {
      await mount('habits', 'full')
      await host(`select('2027-01-10')`)
      await page.getByRole('checkbox', { name: 'Drink water' }).click()
      expect(await page.locator('.habits-count').innerText()).toContain('10 January')
      await host(`select('2027-01-20')`)
      await page.getByRole('checkbox', { name: 'Stretch' }).click()
      expect(await host(`habits().done['2027-01-20']`)).toBeUndefined()
      expect(await host(`habits().done['2027-01-14']`)).toContain(await host('habits().habits[5].id'))
    })

    it('offers one more until there are twelve, and scrolls sideways in the strip', async () => {
      await mount('habits', 'full', 1000, 135)
      expect(await page.locator('.habits-new').count()).toBe(1)
      for (let i = 0; i < 6; i++) {
        await page.getByRole('button', { name: 'Add a habit' }).click()
        await page.keyboard.type(`Extra ${i}`)
        await page.keyboard.press('Enter')
      }
      expect(await page.locator('.habits-tile').count()).toBe(12)
      expect(await page.locator('.habits-new').count()).toBe(0)
      await page.evaluate(`document.querySelector('.habits-tiles').scrollLeft = 0`)
      await page.mouse.move(400, 70)
      await page.mouse.wheel(0, 300)
      await page.waitForFunction(`document.querySelector('.habits-tiles').scrollLeft > 100`)
      await page.getByRole('button', { name: 'Habits', exact: true }).click()
      expect(await host('page()')).toBe('habits')
    })

    it('ticks from anywhere on the tile, but not from the name', async () => {
      await mount('habits', 'full', 1000, 135)
      const tile = page.locator('.habits-tile', { hasText: 'Walk the dog' })
      const tick = page.getByRole('checkbox', { name: 'Walk the dog' })
      const box = (await tile.boundingBox())!
      await page.setViewportSize({ width: 1000, height: 560 })
      await page.mouse.click(box.x + box.width - 14, box.y + box.height - 14)
      expect(await tick.getAttribute('aria-checked')).toBe('true')
      expect(await host('calls.sparks')).toBe(1)
      await tile.getByRole('button', { name: 'Rename Walk the dog' }).click()
      expect(await tick.getAttribute('aria-checked')).toBe('true')
      await page.setViewportSize({ width: 420, height: 560 })
    })

    it('keeps a half-typed name, and folds an empty field away', async () => {
      await mount('habits', 'empty')
      const plus = page.getByRole('button', { name: 'Add a habit' })
      await plus.click()
      await page.keyboard.type('Str')
      await page.evaluate(`for (const c of ['habits', 'day', 'selected']) window.mounted.host.notify(c)`)
      await page.keyboard.type('etch')
      expect(await page.getByLabel('New habit').inputValue()).toBe('Stretch')
      await page.keyboard.press('Escape')
      expect(await plus.isVisible()).toBe(true)
      expect(await host('habits().habits')).toEqual([])
      expect(await page.evaluate(`document.activeElement.textContent`)).toBe('Add a habit')
    })

    it('a habit removed while looking at an earlier day stays visible there', async () => {
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      try {
        await mount('habits', 'full')
        await host(`select('2027-01-13')`)
        const row = page.locator('.habits-tile').first()
        const name = await row.locator('.habits-name').innerText()
        const remove = page.getByRole('button', { name: `Remove ${name}` })
        await remove.click()
        await remove.click()
        await page.waitForFunction(`window.mounted.host.habits().habits.some((x) => x.until !== null)`)
        await page.waitForFunction(() => getComputedStyle(document.querySelector('.habits-tile')!).opacity === '1', null, { timeout: 2000 })
        expect(await row.locator('.habits-name').innerText()).toBe(name)
      } finally { await page.emulateMedia({ reducedMotion: 'reduce' }) }
    })
  })

  describe('to-do', () => {
    const order = () => host<string>(`todos().items.map((t) => t.text.split(' ')[0]).join(' ')`)

    it('adds with Enter, strikes through, and clears finished ones', async () => {
      await mount('todo', 'empty')
      for (const text of ['Milk', 'Bread']) {
        await page.getByLabel('New to-do').fill(text)
        await page.keyboard.press('Enter')
      }
      await page.getByRole('checkbox', { name: 'Milk' }).click()
      expect(await page.locator('.todo-strokes i').count()).toBe(1)
      await page.getByRole('checkbox', { name: 'Bread' }).click()
      expect(await host('calls.cues')).toEqual(['tap', 'tap', 'tick', 'done'])
      await page.getByRole('button', { name: 'Clear finished' }).click()
      expect(await order()).toBe('')
    })

    it('edits in place, and draws one stroke per line of text', async () => {
      await mount('todo', 'full', 300, 500)
      const strokes = page.locator('.todo-row').nth(2).locator('.todo-strokes i')
      await strokes.nth(1).waitFor({ state: 'attached' })
      await page.getByRole('button', { name: 'Change Buy stamps' }).click()
      await page.keyboard.type('Buy envelopes')
      await page.keyboard.press('Enter')
      expect(await host('todos().items[3].text')).toBe('Buy envelopes')
    })

    it('reorders with the arrow keys and keeps the focus', async () => {
      await mount('todo', 'full')
      await page.getByRole('button', { name: 'Move Water the plants', exact: true }).focus()
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('ArrowDown')
      expect(await order()).toBe('Return Write Water Buy Fix Call Sort Book')
      expect(await page.evaluate(`document.activeElement.ariaLabel`)).toBe('Move Water the plants')
    })

    it('reorders by dragging, up and down, past taller rows', async () => {
      await mount('todo', 'full')
      const grab = async (name: string, over: string, below: boolean) => {
        await page.getByRole('checkbox', { name }).hover()
        const a = (await page.getByRole('button', { name: `Move ${name}`, exact: true }).boundingBox())!
        const b = (await page.getByRole('checkbox', { name: over }).boundingBox())!
        await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
        await page.mouse.down()
        await page.mouse.move(a.x + 5, b.y + (below ? b.height : 0), { steps: 8 })
        await page.mouse.up()
      }
      await grab('Water the plants', 'Buy stamps', true)
      expect(await order()).toBe('Return Write Buy Water Fix Call Sort Book')
      await grab('Call the bike shop', 'Return the drill to Kim', false)
      expect(await order()).toBe('Call Return Write Buy Water Fix Sort Book')
      expect(await page.locator('.todo-held, .todo-shift').count()).toBe(0)
    })

    it('opening and leaving a name keeps what another computer wrote meanwhile', async () => {
      await mount('todo', 'full')
      const [first] = await host<{ id: string; text: string }[]>('todos().items.filter((t) => !t.done)')
      await page.getByText(first.text, { exact: true }).click()
      await host(`setTodos({ items: window.mounted.host.todos().items.map((t) => t.id === '${first.id}' ? { ...t, text: 'From elsewhere' } : t) })`)
      await page.keyboard.press('Enter')
      expect((await host<{ id: string; text: string }[]>('todos().items')).find((t) => t.id === first.id)!.text).toBe('From elsewhere')
    })
  })

  describe('settings', () => {
    it('saves a birthday, and refuses one that does not exist', async () => {
      await mount('settings', 'empty')
      await page.getByLabel('Birthday, day').selectOption('31')
      await page.getByLabel('Birthday, month').selectOption('02')
      expect(await host('settings().birthday')).toBeNull()
      expect(await page.locator('.settings-birthday .kit-note').innerText()).toBe('February has no day 31.')
      await page.getByLabel('Birthday, day').selectOption('29')
      expect(await host('settings().birthday')).toBe('02-29')
    })

    it('switches sound, start-up and units without touching the rest', async () => {
      await mount('settings', 'full')
      await page.getByRole('switch', { name: 'Sound' }).click()
      await page.getByRole('switch', { name: 'Start with the computer' }).click()
      await page.getByRole('radio', { name: 'Fahrenheit' }).click()
      expect(await host('settings()')).toMatchObject({ muted: true, autostart: false, fahrenheit: true, birthday: '06-14' })
    })

    it('finds a town, and says so when there is none', async () => {
      await mount('settings', 'empty')
      await page.getByLabel('Town', { exact: true }).fill('xyz')
      await page.keyboard.press('Enter')
      await page.getByText('No town found with that name.').waitFor()
      await page.getByLabel('Town', { exact: true }).fill('Example')
      await page.keyboard.press('Enter')
      await page.getByRole('button', { name: 'Exampleton-on-Sea, Southshire' }).click()
      expect(await host('settings().place')).toEqual({ name: 'Exampleton-on-Sea, Southshire', latitude: 51, longitude: 1 })
    })

    it('connects a calendar, hiding and clearing the address', async () => {
      await mount('settings', 'empty')
      const field = page.getByLabel('Secret address in iCal format')
      expect(await field.getAttribute('type')).toBe('password')
      await field.fill('nonsense')
      await page.keyboard.press('Enter')
      expect(await field.inputValue()).toBe('')
      await page.getByText('That doesn’t look like a calendar address.').waitFor()
      await field.fill('https://example.test/made-up.ics')
      await page.keyboard.press('Enter')
      await page.getByText('Connected.').waitFor()
      expect(await host('feeds().length')).toBe(1)
      expect(await page.locator('body').innerHTML()).not.toContain('example.test')
    })

    it('removes a calendar only after asking', async () => {
      await mount('settings', 'full')
      const remove = page.getByRole('button', { name: 'Remove Home' })
      await remove.click()
      expect(await host('feeds().length')).toBe(2)
      await remove.click()
      expect(await host('feeds().map((f) => f.name)')).toEqual(['Choir and concerts'])
    })

    it('keeps the keyboard in the list after removing a calendar', async () => {
      await mount('settings', 'full')
      for (const [name, next] of [['Home', 'Remove Choir and concerts'], ['Choir and concerts', 'Paste it here']]) {
        await page.getByRole('button', { name: `Remove ${name}` }).focus()
        await page.keyboard.press('Enter')
        await page.keyboard.press('Enter')
        await page.waitForFunction((n) => ![...document.querySelectorAll('button')].some((b) => b.ariaLabel?.startsWith(`Remove ${n}`)), name)
        expect(await page.evaluate('document.activeElement.ariaLabel || document.activeElement.placeholder')).toBe(next)
      }
    })
  })

  it('raised no errors along the way', () => expect(problems).toEqual([]))
})

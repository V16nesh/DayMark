import type { Page } from 'playwright-core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { hasChrome, openBrowser } from '../browser/browser'

/* The Fitness and the Health page in a real Chrome, used with real clicks and keys. */
describe.skipIf(!hasChrome)('the logs', () => {
  let page: Page
  let close = async () => {}
  const problems: string[] = []
  beforeAll(async () => {
    ({ page, close } = await openBrowser())
    page.on('pageerror', (e) => problems.push(e.message))
    page.setDefaultTimeout(4000)
    await page.setViewportSize({ width: 1200, height: 900 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
  }, 30_000)
  afterAll(() => close())
  beforeEach(() => { problems.length = 0 })

  const open = async (name: 'fitness' | 'health' | 'money') => {
    await page.evaluate(async (name) => {
      const load = (url: string) => new Function('url', 'return import(url)')(url)
      const [{ mount }, { create }, { emptyState }] = await Promise.all([load('/tests/widgets/mount.ts'), load(`/src/pages/${name}.ts`), load('/tests/widgets/mockHost.ts')])
      const x = await mount(create, 1200, 900, { ...emptyState(), page: name })
      x.root.className = 'page'
      x.root.id = 'shown'
      x.widget.refresh('page')
      ;(window as any).x = x
    }, name)
  }
  const state = <T>(read: string): Promise<T> => page.evaluate(`window.x.host.${read}`) as Promise<T>
  const click = (name: string | RegExp, role: 'button' | 'checkbox' = 'button') => page.getByRole(role, { name, exact: typeof name === 'string' }).click()

  describe('fitness', () => {
    beforeEach(() => open('fitness'))

    it('logs a workout in three taps', async () => {
      expect(await page.locator('.fit-history').isVisible()).toBe(false)
      await click('Run')
      await click('45 minutes')
      await click('Add run, 45 min')
      expect(await state('state.fitness.workouts')).toEqual([{ id: expect.stringMatching(/^w./), day: '2027-01-14', kind: 'run', minutes: 45, effort: 2, note: '' }])
      expect(await page.getByRole('img', { name: '45 of 150 minutes this week' }).count()).toBe(1)
      expect(await page.locator('.log-row').count()).toBe(1)
      expect(problems).toEqual([])
    })

    it('remembers how long each kind usually takes', async () => {
      await click('Run'); await click('45 minutes'); await click('Hard'); await click(/^Add run/)
      await click('Yoga'); await click('20 minutes'); await click('Easy'); await click(/^Add yoga/)
      await click('Run')
      expect(await page.locator('.log-action').innerText()).toBe('Add run, 45 min')
      expect(await page.getByRole('button', { name: 'Hard' }).getAttribute('aria-pressed')).toBe('true')
    })

    it('logs an earlier day, but not a coming one', async () => {
      // Switched off today, but a click must do nothing either.
      await page.getByRole('button', { name: 'One day later' }).click({ force: true })
      await click('One day earlier'); await click('One day earlier')
      await click(/^Add walk/)
      expect(await state('state.fitness.workouts[0].day')).toBe('2027-01-12')
    })

    it('changes and removes a workout, and asks before it removes', async () => {
      await click('Run'); await page.getByLabel('Note').fill('by the river'); await click(/^Add run/)
      await click(/^Change run/)
      expect(await page.getByLabel('Note').inputValue()).toBe('by the river')
      await click('60 minutes'); await click('Save')
      expect(await state('state.fitness.workouts')).toMatchObject([{ minutes: 60, note: 'by the river' }])
      expect(await page.getByLabel('Note').inputValue()).toBe('')
      await click('Remove workout')
      expect(await state('state.fitness.workouts.length')).toBe(1)
      await page.getByRole('button', { name: /Remove\?/ }).click()
      await expect.poll(() => state('state.fitness.workouts.length')).toBe(0)
      expect(await page.locator('.fit-first').isVisible()).toBe(true)
      expect(problems).toEqual([])
    })

    it('celebrates the week’s goal once', async () => {
      for (let i = 0; i < 9; i++) await click('Lower the weekly goal by 10 minutes')
      expect(await state('state.fitness.weeklyMinutes')).toBe(60)
      for (let i = 0; i < 3; i++) await click(/^Add walk/)
      expect(await state('calls.sparks')).toBe(1)
    })

    it('does nothing while it is hidden, and catches up when shown', async () => {
      const text = () => page.locator('.fit-ring b').innerText()
      await page.evaluate(() => {
        const { host } = (window as any).x
        host.state.page = 'today'
        host.setFitness({ weeklyMinutes: 100, workouts: [{ id: 'w1', day: '2027-01-14', kind: 'run', minutes: 33, effort: 1, note: '' }] })
      })
      expect(await text()).toBe('0')
      await page.evaluate(() => (window as any).x.host.go('fitness'))
      expect(await text()).toBe('33')
    })
  })

  describe('health', () => {
    beforeEach(() => open('health'))
    const today = () => state<Record<string, unknown> | undefined>('state.health.days["2027-01-14"]')

    it('counts glasses and takes one back', async () => {
      await click('Glass 1'); await click('Glass 2'); await click('Glass 3')
      expect(await today()).toEqual({ water: 3 })
      await click('Glass 3')
      expect(await today()).toEqual({ water: 2 })
      expect(await page.locator('.health-water .log-big').innerText()).toBe('2 of 8 glasses')
      await click('Glass 8')
      expect(await state('calls.sparks')).toBe(1)
      expect(await page.locator('.health-glass').count()).toBe(9)
    })

    it('notes sleep and mood, and a second tap takes them back', async () => {
      await click('7 hours'); await click('15 minutes more'); await click('Good')
      expect(await today()).toEqual({ sleep: 7.25, mood: 4 })
      await click('Good')
      expect(await today()).toEqual({ sleep: 7.25 })
    })

    it('notes an earlier day', async () => {
      await click('One day earlier')
      await click('Glass 1')
      expect(await state('state.health.days')).toEqual({ '2027-01-13': { water: 1 } })
    })

    it('notes a weight in either unit, and says so when it is no number', async () => {
      await page.getByLabel('Weight', { exact: true }).last().fill('70,5')
      await click('Note it')
      expect(await today()).toEqual({ weight: 70.5 })
      await click('lb')
      expect(await page.locator('.health-weigh input').inputValue()).toBe('155.4')
      await page.locator('.health-weigh input').fill('abc')
      await click('Note it')
      expect(await page.locator('.health-weight .kit-note').innerText()).toContain('Please enter a number')
      await click('Take it back')
      expect(await today()).toBeUndefined()
    })

    it('keeps what was typed when only the unit changes', async () => {
      const field = page.locator('.health-weigh input')
      await field.fill('70.5'); await click('Note it')
      await field.fill('154'); await click('lb')
      expect(await field.inputValue()).toBe('154')
      await click('Note it')
      expect((await today())!.weight).toBeCloseTo(69.853, 2)
      await click('kg')
      expect(await field.inputValue()).toBe('69.9')
    })

    it('reads a heavy weight back from its own field', async () => {
      const field = page.locator('.health-weigh input')
      await click('lb')
      await field.fill('1200'); await click('Note it')
      await click('A little more')
      expect(await field.inputValue()).toBe('1200.1')
      await click('Note it')
      expect(await page.locator('.health-weight .kit-note').innerText()).toBe('')
    })

    it('adds a medicine without typing a time, ticks it, changes it and removes it', async () => {
      await click('Add a medicine')
      expect(await page.locator('.health-form').innerText()).toContain('Reminders only come while Daymark is running.')
      await click('Add it')
      expect(await page.locator('.health-form .kit-note').innerText()).toBe('Please give it a name.')
      await page.getByLabel('Name', { exact: true }).fill('Iron')
      await page.getByRole('slider', { name: 'Time 1' }).press('ArrowRight')
      await click('Add another time')
      await click('Add it')
      expect(await state('state.health.medicines')).toEqual([{ id: expect.stringMatching(/^m./), name: 'Iron', dose: '', times: ['08:15', '16:00'], since: '2027-01-14', until: null, remind: true }])
      await page.getByRole('checkbox').first().click()
      expect(await state('state.health.taken')).toEqual({ '2027-01-14': [`${await state('state.health.medicines[0].id')}@08:15`] })
      await click('Change Iron')
      await page.getByLabel('Dose', { exact: true }).fill('1 tablet')
      await page.getByLabel('Remind me').uncheck()
      await click('Remove time 2')
      await click('Save')
      expect(await state('state.health.medicines[0]')).toMatchObject({ dose: '1 tablet', times: ['08:15'], remind: false })
      await click('Remove medicine')
      await page.getByRole('button', { name: /Remove\?/ }).click()
      expect(await state('state.health.medicines[0].until')).toBe('2027-01-14')
      expect(problems).toEqual([])
    })

    it('opens an appointment in the event window', async () => {
      await click('Add an appointment')
      expect(await state('calls.composed[0][0]')).toEqual({ title: 'Doctor', color: 'rose', remind: 60 })
    })

    it('says that the notes stay here, unencrypted', async () => {
      expect(await page.locator('.health-fine').innerText()).toContain('Everything here is saved on this computer, without encryption.')
    })
  })

  describe('money', () => {
    beforeEach(() => open('money'))
    const amount = () => page.getByLabel('Amount', { exact: true })
    const spend = async (typed: string) => { await amount().fill(typed); await page.locator('.money-last .log-action').click() }

    it('notes spending with an amount and one tap', async () => {
      expect(await page.locator('.log-list-card').isVisible()).toBe(false)
      await click('Eating out')
      await amount().fill('12,50')
      expect(await page.locator('.money-last .log-action').innerText()).toBe('Add €12.50')
      await amount().press('Enter')
      expect(await state('state.money.entries')).toMatchObject([{ day: '2027-01-14', cents: 1250, category: 'eatout', note: '' }])
      expect(await amount().inputValue()).toBe('')
      expect(await page.locator('.money-spent').innerText()).toBe('€12.50 spent')
      expect(await page.locator('.money-entry [aria-pressed=true]').allInnerTexts()).toEqual(['Spent', 'Eating out'])
      expect(problems).toEqual([])
    })

    it('says when the amount makes no sense, and saves nothing', async () => {
      await spend('lots')
      expect(await page.locator('.money-entry .kit-note').innerText()).toContain('Please enter an amount')
      expect(await state('state.money.entries')).toEqual([])
    })

    it('keeps the current balance up to date', async () => {
      const balance = () => page.locator('.money-balance').innerText()
      await spend('40')
      await click('Enter your balance')
      await page.getByLabel('What you have right now').fill('1.500,00')
      await click('Save')
      expect(await balance()).toBe('€1,500')
      await spend('12,50')
      expect(await balance()).toBe('€1,487.50')
      await click('Received'); await spend('100')
      expect(await balance()).toBe('€1,587.50')
      await page.getByRole('button', { name: 'Remove entry' }).first().click()
      await page.getByRole('button', { name: /Remove\?/ }).click()
      expect(await balance()).toBe('€1,487.50')
      await click('Correct it')
      await page.getByLabel('What you have right now').fill('-20')
      await click('Save')
      expect(await balance()).toBe('-€20')
      expect(problems).toEqual([])
    })

    it('says where the entries are, also once a copy is in Google Drive', async () => {
      const say = async (drive: object) => {
        await page.evaluate((drive) => { const { host } = (window as any).x; host.state.drive = { ...host.state.drive, ...drive }; host.notify('drive') }, drive)
        return page.locator('.money > .log-fine').innerText()
      }
      expect(await say({})).toMatch(/Everything here is saved on this computer, without encryption\.$/)
      expect(await say({ status: 'ok', syncedAt: '2027-01-14T10:00:00Z' })).toContain('A copy is in your Google Drive, without a password.')
      expect(await say({ encrypted: true })).toContain('An encrypted copy is in your Google Drive.')
      // Deleted there, or signed out, which may have left the copy where it is.
      expect(await say({ status: 'gone' })).not.toContain('Google Drive')
      expect(await say({ status: 'off', syncedAt: null })).toMatch(/Everything here is saved on this computer, without encryption\.$/)
    })

    it('keeps income apart from spending', async () => {
      await click('Received'); await spend('2000')
      await spend('30')
      expect(await state('state.money.entries')).toMatchObject([{ category: 'income' }, { category: 'food' }])
      expect(await page.locator('.money-facts').innerText()).toMatch(/Received\s+€2,000\s+Received minus spent\s+€1,970/)
    })

    it('shows what is left of a budget for each day', async () => {
      await spend('100')
      await click('Set a budget')
      await page.getByLabel('Budget for a month').fill('1000')
      await click('Save')
      expect(await page.locator('.money-left').innerText()).toBe('€900 left, €50 a day until 31 January')
      await spend('950')
      expect(await page.locator('.money-left').innerText()).toBe('€50 more than your budget')
    })

    it('changes and removes an entry, and opens the month it is in', async () => {
      await click('One day earlier')
      for (let i = 0; i < 13; i++) await click('One day earlier')
      await spend('20')
      expect(await state('state.money.entries[0].day')).toBe('2026-12-31')
      expect(await page.locator('.money-month .log-value').innerText()).toBe('December 2026')
      await click(/^Change Groceries/)
      expect(await amount().inputValue()).toBe('20')
      await amount().fill('25'); await click('Save')
      expect(await state('state.money.entries')).toMatchObject([{ day: '2026-12-31', cents: 2500 }])
      await click('Remove entry')
      await page.getByRole('button', { name: /Remove\?/ }).click()
      expect(await state('state.money.entries')).toEqual([])
    })

    it('counts a regular payment by itself, and stops it', async () => {
      await click('Add a regular payment')
      await page.getByLabel('Name', { exact: true }).fill('Rent')
      await page.getByLabel('Amount each month').fill('800')
      await click('Add it')
      expect(await page.locator('.money-spent').innerText()).toBe('€800 spent')
      expect(await page.locator('.log-list-card .log-row').innerText()).toContain('every month')
      await click('Stop this payment')
      await page.getByRole('button', { name: /Stop\?/ }).click()
      expect(await state('state.money.regulars[0].until')).toBe('2027-01-15')
      expect(await page.locator('.money-spent').innerText()).toBe('€800 spent')
      expect(problems).toEqual([])
    })

    it('fills up a savings goal and celebrates it once', async () => {
      await click('Add a savings goal')
      await page.getByLabel('Name', { exact: true }).fill('Bike')
      await page.getByLabel('Amount to save').fill('300')
      await click('Add it')
      for (const part of ['200', '100', '50']) { await page.getByLabel('Amount to put aside').fill(part); await click('Put aside') }
      expect(await state('state.money.goals[0].saved')).toBe(35000)
      expect(await state('calls.sparks')).toBe(1)
      await page.getByLabel('Amount to put aside').fill('400'); await click('Take out')
      expect(await state('state.money.goals[0].saved')).toBe(0)
    })

    it('changes the currency without converting', async () => {
      await spend('5')
      await page.getByLabel('Currency').selectOption('INR')
      expect(await state('state.money.entries[0].cents')).toBe(500)
      expect(await page.locator('.money-spent').innerText()).toBe('₹5 spent')
    })
  })

  it('fills fields with digits it can read again, whatever digits the system writes', async () => {
    const usual = page
    page = await usual.context().browser()!.newPage({ locale: 'mr-IN' })
    try {
      page.setDefaultTimeout(4000)
      await page.goto(usual.url())
      await open('money')
      await page.getByLabel('Amount', { exact: true }).fill('1234.50')
      await page.locator('.money-last .log-action').click()
      // The page itself writes them the way the system does.
      expect(await page.locator('.money-spent').innerText()).toMatch(/[०-९]/)
      await click(/^Change Groceries/)
      expect(await page.getByLabel('Amount', { exact: true }).inputValue()).toBe('1234.50')
      await click('Save')
      expect(await state('state.money.entries')).toMatchObject([{ cents: 123450 }])
      await open('health')
      await page.locator('.health-weigh input').fill('70.5')
      await click('Note it')
      await click('A little more')
      expect(await page.locator('.health-weigh input').inputValue()).toBe('70.6')
    } finally {
      await page.close()
      page = usual
    }
  })
})

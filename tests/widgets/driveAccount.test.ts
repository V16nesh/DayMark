import type { Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { hasChrome, openBrowser } from '../browser/browser'

/** The "Google account" part of the settings, in every state. DRIVE_SHOTS=/some/folder also takes pictures. */
describe.skipIf(!hasChrome)('google account', () => {
  let page: Page
  let close: () => Promise<void>
  const problems: string[] = []
  beforeAll(async () => {
    ({ page, close } = await openBrowser())
    page.on('pageerror', (e) => problems.push(e.message))
    await page.setViewportSize({ width: 360, height: 640 })
    await page.clock.setFixedTime(new Date(2027, 0, 14, 10, 40))
    await page.emulateMedia({ reducedMotion: 'reduce' })
  }, 30_000)
  afterAll(() => close?.())

  const ROBIN = { email: 'robin@example.test', syncedAt: '2027-01-14T10:28:00' }
  const mount = async (drive: object = {}, canEncrypt = true, width = 360, height = 640) => {
    await page.evaluate(`Promise.all([import('/tests/widgets/mount.ts'), import('/tests/widgets/mockHost.ts'), import('/src/widgets/settings.ts')])
      .then(([m, k, w]) => { const s = k.emptyState(); return m.mount(w.create, ${width}, ${height}, { ...s, canEncrypt: ${canEncrypt}, drive: { ...s.drive, ...${JSON.stringify(drive)} } }) })
      .then((x) => { window.mounted = x })`)
    // The section starts afresh when it comes into view.
    await page.waitForTimeout(80)
  }
  const host = <T>(expression: string) => page.evaluate(`window.mounted.host.${expression}`) as Promise<T>
  const calls = () => host<unknown[]>('calls.drive')
  const box = () => page.locator('.drive')
  const text = async () => (await box().innerText()).replace(/\s+/g, ' ')
  const button = (name: string) => box().getByRole('button', { name, exact: true })
  const field = (name: string) => box().getByLabel(name, { exact: true })
  const until = (what: string) => page.waitForFunction((t) => document.querySelector<HTMLElement>('.drive')!.innerText.includes(t), what, { timeout: 3000 })
  const focused = () => page.evaluate(`document.activeElement.ariaLabel || document.activeElement.textContent`)
  const picture = async (name: string) => { if (process.env.DRIVE_SHOTS) await page.screenshot({ path: `${process.env.DRIVE_SHOTS}/${name}.png` }) }

  it('signs in without a password, and says what that means', async () => {
    await mount()
    expect(await text()).toContain('Keeps your data in your own Google Drive, so it’s there on your next computer.')
    expect(await text()).toContain('Without a password, Google could technically read the copy, including the Health and Money pages.')
    expect(await field('Password').isVisible()).toBe(false)
    await picture('off')
    await button('Sign in with Google').click()
    await until('Finish in your browser.')
    expect(await focused()).toBe('Cancel')
    await picture('signing-in')
    await host('finishSignIn()')
    await until('Synced just now')
    expect(await calls()).toEqual([['signIn', null]])
    expect(await text()).toContain('robin@example.test')
  })

  it('can be cancelled while the browser is open', async () => {
    await mount()
    await button('Sign in with Google').click()
    await until('Finish in your browser.')
    await button('Cancel').click()
    await until('Sign in with Google')
    expect(await calls()).toEqual([['signIn', null], ['cancel']])
    expect(await box().locator('.kit-note').innerText()).toBe('')
  })

  it('takes a new password twice, checks it, and forgets it at once', async () => {
    await mount()
    await button('Add a password').click()
    expect(await focused()).toBe('Password')
    expect(await text()).toContain('A forgotten password can’t be reset, but what’s on this computer isn’t lost.')
    await page.keyboard.press('Enter')
    await until('Enter a password first.')
    await field('Password').fill('short')
    await page.keyboard.press('Enter')
    await until('Use at least 8 characters.')
    await field('Password').fill('long enough')
    await field('Password again').fill('long enoufh')
    await page.keyboard.press('Enter')
    await until('The two passwords are not the same.')
    await picture('off-password')
    // A change from outside leaves half-typed text and the message alone.
    await page.evaluate(`for (const c of ['drive', 'settings', 'feeds']) window.mounted.host.notify(c)`)
    expect(await field('Password again').inputValue()).toBe('long enoufh')
    expect(await text()).toContain('not the same')
    expect(await calls()).toEqual([])
    await field('Password again').fill('long enough')
    await page.keyboard.press('Enter')
    await until('Finish in your browser.')
    expect(await field('Password').inputValue()).toBe('')
    expect(await field('Password again').inputValue()).toBe('')
    await host('finishSignIn()')
    await until('Protected with your password. Google can’t read the copy.')
    expect(await calls()).toEqual([['signIn', 'long enough']])
    expect(await button('Protect with a password').count()).toBe(0)
  })

  it('changing the mind about the password really signs in without one', async () => {
    await mount()
    await button('Add a password').click()
    await field('Password').fill('long enough')
    await button('Without a password').click()
    await button('Sign in with Google').click()
    expect(await calls()).toEqual([['signIn', null]])
    await host('finishSignIn()')
  })

  it('shows who, when and how, and syncs on a click', async () => {
    await mount({ ...ROBIN, status: 'ok' })
    expect(await text()).toContain('robin@example.test Synced 12 min ago')
    await picture('ok-open')
    await button('Sync now').click()
    await until('Syncing…')
    expect(await button('Sync now').isDisabled()).toBe(true)
    await until('Synced just now')
    expect(await calls()).toEqual([['sync']])
  })

  it('protects an open copy, also while it syncs in between', async () => {
    await mount({ ...ROBIN, status: 'ok' })
    await button('Protect with a password').click()
    await field('Password').fill('long enough')
    for (const status of ['syncing', 'waiting', 'ok']) await host(`setDrive({ status: '${status}' })`)
    expect(await field('Password').inputValue()).toBe('long enough')
    await field('Password again').fill('long enough')
    await picture('protect')
    await button('Protect').click()
    await until('Protected with your password.')
    expect(await calls()).toEqual([['protect', 'long enough']])
    await picture('ok-protected')
  })

  it('waits with a reason, and tries again by itself', async () => {
    await mount({ ...ROBIN, status: 'waiting', problem: 'You seem to be offline.', encrypted: true })
    expect(await text()).toContain('Synced 12 min ago. Tries again by itself.')
    expect(await text()).toContain('You seem to be offline.')
    await picture('waiting')
    await host(`setDrive({ status: 'ok', problem: null })`)
    expect(await text()).not.toContain('offline')
  })

  it('unlocks, and says once that a password was wrong', async () => {
    await mount({ ...ROBIN, syncedAt: null, status: 'password', problem: 'The copy in Google Drive is protected with a password.' })
    expect(await field('Password again').isVisible()).toBe(false)
    await picture('password')
    await field('Password').fill('wrong')
    await page.keyboard.press('Enter')
    await until('doesn\'t open the copy')
    expect((await text()).match(/doesn't open/g)).toHaveLength(1)
    expect(await field('Password').inputValue()).toBe('')
    await field('Password').fill('right one')
    await button('Unlock').click()
    await until('Synced just now')
    expect(await calls()).toEqual([['unlock', 'wrong'], ['unlock', 'right one']])
  })

  it('uploads again only when asked, after the copy was deleted', async () => {
    await mount({ ...ROBIN, status: 'gone', problem: 'The copy in Google Drive was deleted.' })
    expect(await text()).toContain('Everything is still on this computer.')
    await picture('gone')
    // There is nothing left to delete.
    await button('Sign out').click()
    expect(await box().getByRole('checkbox').isVisible()).toBe(false)
    await button('Stay signed in').click()
    expect(await calls()).toEqual([])
    await button('Upload again').click()
    await until('Synced just now')
    expect(await calls()).toEqual([['sync']])
  })

  it('signs in again, and asks for the password if there was one, so no readable copy is made', async () => {
    await mount({ ...ROBIN, status: 'signed-out', problem: 'Google no longer accepts this sign-in.', encrypted: true })
    await picture('signed-out')
    await button('Sign in again').click()
    await until('Enter a password first.')
    expect(await calls()).toEqual([])
    await field('Password').fill('long enough')
    await button('Sign in again').click()
    expect(await calls()).toEqual([['signIn', 'long enough']])
    await host('finishSignIn()')
    await mount({ ...ROBIN, status: 'signed-out', problem: 'Google no longer accepts this sign-in.' })
    await button('Sign in again').click()
    expect(await calls()).toEqual([['signIn', null]])
    await host('finishSignIn()')
  })

  it('signs out, and deletes the copy only when that is ticked', async () => {
    await mount({ ...ROBIN, status: 'ok' })
    await button('Sign out').click()
    expect(await focused()).toBe('Stay signed in')
    expect(await text()).toContain('What’s on this computer stays here.')
    await box().getByRole('checkbox').check()
    await picture('signing-out')
    // Thinking again takes the tick away.
    await button('Stay signed in').click()
    await button('Sign out').click()
    expect(await box().getByRole('checkbox').isChecked()).toBe(false)
    await button('Sign out').click()
    await until('Sign in with Google')
    expect(await calls()).toEqual([['signOut', false]])
    await mount({ ...ROBIN, status: 'ok' })
    await button('Sign out').click()
    await box().getByRole('checkbox').check()
    await button('Sign out').click()
    await until('Sign in with Google')
    expect(await calls()).toEqual([['signOut', true]])
  })

  it('has no dead button in a build without Google', async () => {
    await mount({ available: false })
    expect(await text()).toBe('Google account This version has no Google sign-in. Everything you enter stays on this computer.')
    expect(await box().locator('button:visible, input:visible').count()).toBe(0)
    await picture('unavailable')
  })

  it('says when the sign-in is saved without encryption, and what is not synced', async () => {
    await mount({}, false)
    expect(await text()).toContain('the sign-in is saved here without encryption')
    await button('What is synced?').click()
    expect(await text()).toContain('connected Google calendars, sound and “Start with the computer”')
    await picture('open-storage')
  })

  it('shows the address as plain text', async () => {
    await mount({ ...ROBIN, email: '<img src=x onerror=alert(1)>', status: 'ok' })
    expect(await text()).toContain('<img src=x')
    expect(await box().locator('img').count()).toBe(0)
  })

  it('fits the smallest settings in every state', async () => {
    for (const status of ['off', 'signing-in', 'syncing', 'ok', 'waiting', 'password', 'gone', 'signed-out']) for (const encrypted of [true, false]) {
      await mount({ ...ROBIN, email: 'a.very.long.address.for.testing@mail.example.test', status, encrypted, problem: status === 'ok' ? null : 'A sentence that says what happened.' }, false, 332, 455)
      for (const name of ['Add a password', 'Protect with a password', 'Sign out']) if (await button(name).isVisible()) await button(name).click()
      const spill = await page.evaluate(`[...document.querySelectorAll('.drive *')].filter((el) => {
        const r = el.getBoundingClientRect(); const b = document.querySelector('.drive').getBoundingClientRect()
        return el.checkVisibility() && (r.right > b.right + 0.5 || r.left < b.left - 0.5) }).map((el) => el.className || el.tagName)`)
      expect([status, spill]).toEqual([status, []])
    }
  })

  it('never forgets that a password was wanted, when signing in is cancelled or fails', async () => {
    await mount()
    for (const fail of [false, true]) {
      if (!fail) await button('Add a password').click()
      await field('Password').fill('long enough')
      await field('Password again').fill('long enough')
      await button('Sign in with Google').click()
      await until('Finish in your browser.')
      if (fail) await host('failSignIn()')
      else await button('Cancel').click()
      await until('Sign in with Google')
      expect(await field('Password').isVisible()).toBe(true)
      expect(await field('Password').inputValue()).toBe('')
      const before = await calls()
      await button('Sign in with Google').click()
      await until('Enter a password first.')
      expect(await calls()).toEqual(before)
    }
    expect((await calls()).filter((c) => (c as unknown[])[0] === 'signIn')).toEqual([['signIn', 'long enough'], ['signIn', 'long enough']])
    expect(await host('calls.cues')).not.toContain('done')
  })

  it('raised no errors along the way', () => expect(problems).toEqual([]))
})

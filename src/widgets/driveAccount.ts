import type { Host } from '../shared/host'
import { h, icon, noteLine } from './kit/dom'
import { surface } from './kit/motion'
import { syncedText } from './upcoming'

const MIN_PASSWORD = 8
const LOST = 'A forgotten password can’t be reset, but what’s on this computer isn’t lost.'

/** What the form is for right now. none: signed in, and nothing to fill in. */
type Mode = 'off' | 'again' | 'unlock' | 'gone' | 'protect' | 'busy' | 'none'

/** The section about the copy of the data in the user's own Google Drive. Not to be confused with Google Calendar. */
export function driveAccount(host: Host) {
  let mode: Mode | null = null
  /** The user asked for the password fields: optional when signing in, or to protect an open copy. */
  let wanted = false
  let working = false
  /** The app's own problem that is on show, to tell it from one about what was typed. */
  let shown: string | null = null

  // ---- who and how ----------------------------------------------------------------
  const email = h('span', { class: 'settings-item-name' })
  const state = h('span', { class: 'settings-item-state', attrs: { role: 'status' } })
  const sync = h('button', { type: 'button', class: 'kit-quiet', ariaLabel: 'Sync now', title: 'Sync now', onclick: () => { host.driveSync(); host.cue('tap') } }, icon('sync'))
  const who = h('div', { class: 'settings-item' }, h('span', { class: 'settings-item-text' }, email, state), sync)
  const problem = noteLine()
  const about = h('p', { class: 'drive-about' })

  // ---- the one form ----------------------------------------------------------------
  const password = h('input', { type: 'password', ariaLabel: 'Password', placeholder: 'Password', maxLength: 200, spellcheck: false })
  const again = h('input', { type: 'password', ariaLabel: 'Password again', placeholder: 'The same again', maxLength: 200, spellcheck: false, autocomplete: 'new-password' })
  const hint = h('p', { class: 'kit-fine' })
  const fields = h('div', { class: 'drive-fields' }, password, again, hint)
  const submit = h('button', { type: 'submit', class: 'kit-primary' })
  const choose = h('button', { type: 'button', class: 'kit-plain kit-link', onclick: () => {
    wanted = !wanted
    clear()
    refresh()
    ;(wanted ? password : mode === 'none' ? choose : submit).focus()
  } })
  const form = h('form', { class: 'drive-form', noValidate: true }, fields, h('div', { class: 'drive-buttons' }, submit, choose))
  const open = h('p', { class: 'kit-fine' })

  // ---- signing out ------------------------------------------------------------------
  const leave = h('button', { type: 'button', class: 'kit-plain kit-link', onclick: () => ask(true) }, 'Sign out')
  const erase = h('input', { type: 'checkbox', class: 'drive-check' })
  const eraseLine = h('label', { class: 'drive-erase' }, erase, h('span', {}, 'Also delete the copy in Google Drive', h('small', {}, 'Your other computers keep what they have, but stop syncing.')))
  const out = h('button', { type: 'button', class: 'kit-chip', onclick: () => void run(() => host.driveSignOut(erase.checked && !eraseLine.hidden), () => ask(false)) }, 'Sign out')
  const stay = h('button', { type: 'button', class: 'kit-chip', onclick: () => { ask(false); leave.focus() } }, 'Stay signed in')
  const asking = h('div', { class: 'drive-asking', hidden: true }, h('p', {}, 'Sign out? What’s on this computer stays here.'), eraseLine, h('div', { class: 'kit-chips' }, out, stay))
  function ask(on: boolean): void {
    asking.hidden = !on
    erase.checked = false
    refresh()
    if (!on) return
    surface([asking])
    stay.focus()
  }

  // ---- what it covers ------------------------------------------------------------------
  const more = h('div', { class: 'drive-more', hidden: true },
    h('p', { class: 'kit-fine' }, 'Synced: all your data in Daymark, with a few exceptions.'),
    h('p', { class: 'kit-fine' }, 'Set these up on each computer: connected Google calendars, sound and “Start with the computer”.'),
    h('p', { class: 'kit-fine' }, 'This doesn’t show your Google events. That is “Google Calendar”, further down.'))
  const tell = h('button', { type: 'button', class: 'kit-plain kit-link', ariaExpanded: 'false', onclick: () => {
    more.hidden = !more.hidden
    tell.ariaExpanded = String(!more.hidden)
    if (!more.hidden) surface(more.children, 0, 30)
  } }, 'What is synced?')
  const storage = h('p', { class: 'kit-fine' }, 'This computer has no key storage, so the sign-in is saved here without encryption. Anyone who can read your files could use it.')
  const links = h('div', { class: 'drive-links' }, tell, leave)

  const title = h('h3', { tabIndex: -1 }, 'Google account')
  const el = h('section', { class: 'settings-group drive', ariaLabel: 'Google account' }, title, who, about, problem.el, form, open, asking, links, more, storage)

  // ---- doing things -----------------------------------------------------------------------
  function clear(): void {
    password.value = again.value = ''
    problem.say('')
  }
  async function run(act: () => Promise<string | null>, done?: () => void): Promise<void> {
    if (working) return
    working = true
    refresh()
    let text: string | null
    try { text = await act() } catch { text = 'That didn’t work. Please try again.' }
    working = false
    if (!text) done?.()
    refresh()
    // The app usually says the same in its state, which refresh() has shown already.
    if (text && problem.el.textContent !== text) problem.say(text, true)
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    if (mode === 'busy') return host.driveCancel()
    if (working) return
    if (mode === 'gone') return host.driveSync()
    const text = fields.hidden ? null : password.value
    if (text !== null) {
      const fresh = !again.hidden
      const wrong = !text ? 'Enter a password first.'
        : fresh && text.length < MIN_PASSWORD ? `Use at least ${MIN_PASSWORD} characters.`
          : fresh && text !== again.value ? 'The two passwords are not the same.' : ''
      if (wrong) {
        problem.say(wrong, true)
        return (fresh && text.length >= MIN_PASSWORD ? again : password).focus()
      }
    }
    const now = mode
    // Never kept here, whatever happens.
    clear()
    const signsIn = now === 'off' || now === 'again'
    void run(
      () => (now === 'unlock' ? host.driveUnlock(text!) : now === 'protect' ? host.driveProtect(text!) : host.driveSignIn(text)),
      () => {
        // Cancelled in the browser. The wish for a password stays, or the next click would upload a readable copy.
        if (signsIn && ['off', 'signed-out'].includes(host.drive().status)) return
        wanted = false
        host.cue('done')
      },
    )
  })

  function modeNow(): Mode {
    const { status, encrypted } = host.drive()
    if (status === 'signing-in') return 'busy'
    if (status === 'off') return 'off'
    if (status === 'signed-out') return 'again'
    if (status === 'password') return 'unlock'
    if (status === 'gone') return 'gone'
    return wanted && !encrypted ? 'protect' : 'none'
  }

  function refresh(): void {
    const drive = host.drive()
    const { status, encrypted } = drive
    const inside = el.contains(document.activeElement)
    const before = mode
    if (before === 'busy' && status !== 'signing-in' && status !== 'off') wanted = false
    mode = modeNow()
    const signedIn = !['off', 'signing-in'].includes(status)
    const synced = ['ok', 'syncing', 'waiting'].includes(status)
    if (before !== mode) {
      clear()
      if (mode !== 'off' && mode !== 'busy' && mode !== 'protect') wanted = false
      if (!signedIn) asking.hidden = true
    }

    who.hidden = !signedIn
    email.textContent = drive.email ?? 'Signed in'
    email.title = drive.email ?? ''
    state.textContent = status === 'syncing' ? 'Syncing…'
      : status === 'waiting' ? `${syncedText(drive.syncedAt, new Date())}. Tries again by itself.`
        : synced ? syncedText(drive.syncedAt, new Date()) : 'Not syncing'
    sync.hidden = !synced
    sync.disabled = status === 'syncing'
    sync.classList.toggle('drive-syncing', status === 'syncing')

    about.textContent = !drive.available ? 'This version has no Google sign-in. Everything you enter stays on this computer.'
      : mode === 'off' ? 'Keeps your data in your own Google Drive, so it’s there on your next computer.'
        : mode === 'busy' ? 'Finish in your browser.'
          : mode === 'unlock' ? 'Enter the password to sync this computer.'
            : mode === 'gone' ? 'Everything is still on this computer.'
              : mode === 'again' ? 'Everything is still on this computer. Sign in again to go on syncing.' : ''
    about.hidden = !about.textContent
    // What happened comes first, then what it means. In a form, what was wrong stays next to the fields.
    if (signedIn) problem.el.after(about)
    else about.after(problem.el)
    // A message of our own, about what was typed, stays until something new happens.
    if (drive.problem) { if (problem.el.textContent !== drive.problem) problem.say(drive.problem, true) }
    else if (shown !== null && problem.el.textContent === shown) problem.say('')
    shown = drive.problem

    const fresh = mode === 'off' || mode === 'protect'
    fields.hidden = !(mode === 'unlock' || mode === 'protect' || (mode === 'off' && wanted) || (mode === 'again' && encrypted))
    again.hidden = !fresh
    password.autocomplete = fresh ? 'new-password' : 'current-password'
    hint.textContent = fresh ? `At least ${MIN_PASSWORD} characters. You need it on every computer. ${LOST}`
      : mode === 'unlock' ? `${LOST} You can sign out, delete the copy in Google Drive and start a new one.` : LOST
    submit.textContent = { off: 'Sign in with Google', again: 'Sign in again', unlock: 'Unlock', gone: 'Upload again', protect: 'Protect', busy: 'Cancel', none: '' }[mode]
    submit.hidden = mode === 'none'
    submit.disabled = working && mode !== 'busy'
    submit.classList.toggle('drive-cancel', mode === 'busy')
    choose.hidden = !(mode === 'off' || mode === 'protect' || (mode === 'none' && !encrypted))
    choose.textContent = mode === 'off' ? (wanted ? 'Without a password' : 'Add a password') : mode === 'protect' ? 'Not now' : 'Protect with a password'
    form.hidden = !drive.available || !asking.hidden || (submit.hidden && choose.hidden)

    open.textContent = synced && encrypted ? 'Protected with your password. Google can’t read the copy.'
      : (synced && !encrypted) || (mode === 'off' && !wanted) ? 'Without a password, Google could technically read the copy, including the Health and Money pages.' : ''
    open.hidden = !open.textContent || !drive.available || !asking.hidden || mode === 'protect'
    leave.hidden = !signedIn || !asking.hidden
    eraseLine.hidden = status === 'gone' || status === 'signed-out'
    out.disabled = working
    tell.hidden = !drive.available
    if (!drive.available) more.hidden = true
    storage.hidden = host.canEncrypt() || !drive.available || mode === 'busy'

    if (inside && !(document.activeElement && el.contains(document.activeElement) && document.activeElement.checkVisibility()))
      (!fields.checkVisibility() ? submit.checkVisibility() ? submit : title : password).focus({ preventScroll: true })
  }

  return {
    el, refresh,
    /** Each time the settings open: nothing half-typed waits there from last time. */
    appear() {
      wanted = false
      asking.hidden = true
      clear()
      shown = null
      refresh()
    },
  }
}

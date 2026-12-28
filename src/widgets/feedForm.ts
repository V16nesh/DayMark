import './feedForm.css'
import type { Host } from '../shared/host'
import { h, noteLine } from './kit/dom'

let count = 0

/** Takes the secret address of a calendar. It is cleared at once and never shown, kept or logged here. */
export function feedForm(host: Host, done: () => void): HTMLFormElement {
  const id = `feed-address-${++count}`
  const input = h('input', {
    id, type: 'password', autocomplete: 'off', spellcheck: false, placeholder: 'Paste it here', class: 'feed-input',
  })
  const submit = h('button', { type: 'submit', class: 'kit-primary' }, 'Connect')
  const note = noteLine()
  const form = h('form', { class: 'feed-form', noValidate: true },
    h('label', { htmlFor: id, class: 'kit-fine feed-label' }, 'Secret address in iCal format'),
    h('div', { class: 'kit-line' }, input, submit), note.el,
    h('p', { class: 'kit-fine feed-where' }, 'In Google Calendar: Settings, your calendar, Integrate calendar. Treat the address like a password: anyone who has it can read your calendar.'),
    host.canEncrypt() ? '' : h('p', { class: 'kit-fine' }, 'This computer has no key storage, so the address is saved without encryption. Anyone who can read your files could use it.'))
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const address = input.value.trim()
    input.value = ''
    if (submit.disabled) return
    if (!address) { note.say('Paste the address first.', true); return input.focus() }
    submit.disabled = true
    note.say('Connecting…')
    let problem: string | null
    try { problem = await host.addFeed(address) } catch { problem = 'That didn’t work. Please try again.' }
    submit.disabled = false
    note.say(problem ?? 'Connected.', problem !== null)
    if (problem) input.focus()
    else {
      host.cue('done')
      done()
    }
  })
  return form
}

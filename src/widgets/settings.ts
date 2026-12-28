import './kit/kit.css'
import './settings.css'
import { isBirthday } from '../core/calendar'
import { formatMonth } from '../core/format'
import type { CreateWidget, FeedInfo, Host } from '../shared/host'
import type { Place, Settings } from '../shared/types'
import { driveAccount } from './driveAccount'
import { feedForm } from './feedForm'
import { arrange, confirmButton, h, icon, noteLine, onAppear } from './kit/dom'
import { surface } from './kit/motion'
import { syncedText } from './upcoming'

const two = (n: number) => String(n).padStart(2, '0')
const MONTHS = Array.from({ length: 12 }, (_, i) => formatMonth(i + 1))

interface Part { el: HTMLElement; refresh(): void }

export const create: CreateWidget = (root, host) => {
  const change = (part: Partial<Settings>) => host.setSettings({ ...host.settings(), ...part })
  const account = driveAccount(host)
  const parts: Part[] = [
    account,
    birthday(host, change),
    toggle(host, 'Sound', () => !host.settings().muted, (on) => change({ muted: !on })),
    toggle(host, 'Start with the computer', () => host.settings().autostart, (on) => change({ autostart: on })),
    weather(host, change),
    calendars(host),
  ]
  const back = h('button', {
    type: 'button', class: 'kit-quiet', ariaLabel: 'Close settings', title: 'Close settings', onclick: () => host.showSettings(false),
  }, icon('remove'))
  const head = h('div', { class: 'kit-head' }, h('h2', { class: 'kit-title' }, 'Settings'), back)
  const body = h('div', { class: 'settings-body kit-scroll' }, ...parts.map((p) => p.el))
  root.append(h('div', { class: 'kit settings-kit' }, head, body))

  const refresh = () => { for (const p of parts) p.refresh() }
  refresh()
  onAppear(root, () => {
    account.appear()
    refresh()
    surface([head, ...parts.map((p) => p.el)], 0, 55)
  })
  return {
    refresh(changed) {
      if (changed === 'drive') account.refresh()
      if (changed === 'settings' || changed === 'feeds' || changed === 'day') refresh()
    },
  }
}

function toggle(host: Host, label: string, read: () => boolean, write: (on: boolean) => void): Part {
  const button = h('button', { type: 'button', class: 'settings-switch', attrs: { role: 'switch' } },
    h('span', { class: 'settings-label' }, label),
    h('span', { class: 'settings-track' }, h('span', { class: 'settings-on' }), h('span', { class: 'settings-knob' })))
  const refresh = () => { button.ariaChecked = String(read()) }
  button.addEventListener('click', () => {
    write(!read())
    host.cue('tap')
    refresh()
  })
  return { el: h('div', { class: 'settings-row' }, button), refresh }
}

function birthday(host: Host, save: (part: Partial<Settings>) => void): Part {
  const option = (value: string, text: string) => h('option', { value }, text)
  const day = h('select', { ariaLabel: 'Birthday, day' }, option('', 'Day'),
    ...Array.from({ length: 31 }, (_, i) => option(two(i + 1), String(i + 1))))
  const month = h('select', { ariaLabel: 'Birthday, month' }, option('', 'Month'),
    ...MONTHS.map((name, i) => option(two(i + 1), name)))
  const note = noteLine()
  let shown: string | null | undefined

  const change = () => {
    const complete = day.value !== '' && month.value !== ''
    const value = `${month.value}-${day.value}`
    if (complete && !isBirthday(value)) {
      return note.say(`${MONTHS[Number(month.value) - 1]} has no day ${Number(day.value)}.`, true)
    }
    note.say('')
    shown = complete ? value : null
    if (shown !== host.settings().birthday) save({ birthday: shown })
  }
  day.addEventListener('change', change)
  month.addEventListener('change', change)
  return {
    el: h('div', { class: 'settings-row settings-birthday' },
      h('div', { class: 'kit-line' }, h('span', { class: 'settings-label' }, 'Birthday'), day, month), note.el),
    /** Only follows changes from outside, so a half-chosen date stays as it is. */
    refresh() {
      const saved = host.settings().birthday
      if (saved === shown) return
      shown = saved
      ;[month.value, day.value] = saved ? saved.split('-') : ['', '']
    },
  }
}

function weather(host: Host, save: (part: Partial<Settings>) => void): Part {
  const unit = (text: string, name: string, fahrenheit: boolean) => h('button', {
    type: 'button', class: 'settings-unit', ariaLabel: name, attrs: { role: 'radio' }, onclick: () => pick(fahrenheit),
  }, text)
  const celsius = unit('°C', 'Celsius', false)
  const fahrenheit = unit('°F', 'Fahrenheit', true)
  const units = h('div', { class: 'settings-units', attrs: { role: 'radiogroup', 'aria-label': 'Temperature' } }, celsius, fahrenheit)
  function pick(on: boolean): void {
    save({ fahrenheit: on })
    host.cue('tap')
    refresh()
    ;(on ? fahrenheit : celsius).focus()
  }
  units.addEventListener('keydown', (e) => {
    if (!e.key.startsWith('Arrow')) return
    e.preventDefault()
    pick(!host.settings().fahrenheit)
  })

  const name = h('span', { class: 'settings-item-name' })
  const chosen = h('div', { class: 'settings-item' }, name, confirmButton('Remove town', 'Remove?', () => {
    save({ place: null })
    refresh()
    field.focus()
  }))
  const field = h('input', { type: 'text', ariaLabel: 'Town', placeholder: 'Your town', maxLength: 80, autocomplete: 'off' })
  const find = h('button', { type: 'submit', class: 'kit-primary' }, 'Find')
  const note = noteLine()
  const results = h('ul', { class: 'settings-places' })
  const search = h('form', { noValidate: true }, h('div', { class: 'kit-line' }, field, find), note.el, results,
    h('p', { class: 'kit-fine' }, 'The town name is sent to Open-Meteo to look it up.'))

  search.addEventListener('submit', async (e) => {
    e.preventDefault()
    const text = field.value.trim()
    if (find.disabled) return
    if (!text) { note.say('Type a town first.', true); return field.focus() }
    find.disabled = true
    results.replaceChildren()
    note.say('Looking…')
    let places: Place[] | null
    try { places = await host.findPlace(text) } catch { places = null }
    find.disabled = false
    if (!places) return note.say('Couldn’t look that up. Are you online?', true)
    if (places.length === 0) return note.say('No town found with that name.', true)
    note.say('')
    results.replaceChildren(...places.map((place) => h('li', {}, h('button', {
      type: 'button', class: 'settings-place',
      onclick: () => {
        save({ place })
        host.cue('tap')
        field.value = ''
        results.replaceChildren()
        refresh()
        chosen.querySelector('button')?.focus()
        surface([chosen])
      },
    }, place.name))))
    surface(results.children, 0, 40)
  })

  function refresh(): void {
    const { place, fahrenheit: f } = host.settings()
    celsius.ariaChecked = String(!f)
    fahrenheit.ariaChecked = String(f)
    celsius.tabIndex = f ? -1 : 0
    fahrenheit.tabIndex = f ? 0 : -1
    name.textContent = place?.name ?? ''
    chosen.hidden = !place
    search.hidden = !!place
  }
  return {
    el: h('section', { class: 'settings-group' },
      h('div', { class: 'kit-line' }, h('h3', { class: 'settings-label' }, 'Weather'), units), chosen, search),
    refresh,
  }
}

function calendars(host: Host): Part {
  const rows = new Map<string, { el: HTMLElement; update(f: FeedInfo): void }>()
  const list = h('ul')
  const form = feedForm(host, () => refresh())

  function makeRow(first: FeedInfo) {
    const name = h('span', { class: 'settings-item-name' })
    const state = h('span', { class: 'settings-item-state' })
    const drop = confirmButton(`Remove ${first.name}`, 'Remove?', async () => {
      const li = rows.get(first.id)!.el
      const near = [li.nextElementSibling, li.previousElementSibling].map((x) => x?.querySelector('button')).find(Boolean)
      drop.disabled = true
      let gone = true
      try { await host.removeFeed(first.id) } catch { gone = drop.disabled = false }
      refresh()
      // Whoever went on to something else meanwhile stays there.
      if (document.activeElement && document.activeElement !== document.body && document.activeElement !== drop) return
      ;(gone ? near ?? form.querySelector('input') : drop)?.focus()
    })
    return {
      el: h('li', { class: 'settings-item' }, h('span', { class: 'settings-item-text' }, name, state), drop),
      update(f: FeedInfo) {
        name.textContent = f.name
        state.textContent = f.problem ?? syncedText(f.syncedAt, new Date())
        state.classList.toggle('kit-problem', f.problem !== null)
      },
    }
  }
  function refresh(): void {
    const feeds = host.feeds()
    for (const id of [...rows.keys()]) if (!feeds.some((f) => f.id === id)) rows.delete(id)
    for (const f of feeds) {
      if (!rows.has(f.id)) rows.set(f.id, makeRow(f))
      rows.get(f.id)!.update(f)
    }
    arrange(list, feeds.map((f) => rows.get(f.id)!.el))
    list.hidden = feeds.length === 0
  }
  return {
    el: h('section', { class: 'settings-group' }, h('h3', {}, 'Google Calendar'), h('p', { class: 'kit-fine settings-what' }, 'Shows your Google events in Daymark. It works without the Google account above.'), list, form,
      h('p', { class: 'kit-fine' }, h('button', { type: 'button', class: 'kit-link', onclick: () => host.openHelp() }, 'Where do I find this?'))),
    refresh,
  }
}

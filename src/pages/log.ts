import '../widgets/kit/kit.css'
import './log.css'
import { addDays } from '../core/calendar'
import { formatDate, formatWeekday } from '../core/format'
import type { DriveState } from '../shared/bridge'
import type { DayKey } from '../shared/types'
import { arrange, h } from '../widgets/kit/dom'

/* Pieces that the Fitness and the Health page share. */

/** A line drawing. Only for the drawings in our own code, never for outside text. */
export function art(markup: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.classList.add('kit-icon')
  svg.innerHTML = markup
  return svg
}

export const card = (name: string, title: string, aside: Element | null, ...children: Element[]): HTMLElement =>
  h('section', { class: `glass log-card ${name}`, ariaLabel: title }, h('div', { class: 'log-head' }, h('h2', {}, title), aside), ...children)

export const button = (label: string, className: string, act: () => void): HTMLButtonElement => {
  const b = h('button', { type: 'button', class: className }, label)
  b.addEventListener('click', act)
  return b
}

/** A row of buttons of which one is chosen, or none. */
export function choices<T>(label: string, options: readonly { value: T; label: string; drawing?: string; name?: string }[], choose: (value: T) => void) {
  const buttons = options.map((o) => {
    const b = h('button', { type: 'button', class: 'log-chip' }, o.drawing ? art(o.drawing) : null, h('span', {}, o.label))
    if (o.name) b.ariaLabel = o.name
    b.addEventListener('click', () => choose(o.value))
    return b
  })
  return {
    el: h('div', { class: 'log-chips', attrs: { role: 'group', 'aria-label': label } }, ...buttons),
    mark(value: T | undefined) { options.forEach((o, i) => { buttons[i]!.ariaPressed = String(o.value === value) }) },
  }
}

const LESS = '<path d="M6 12h12"/>', MORE = '<path d="M12 6v12M6 12h12"/>', BACK = '<path d="m14 7-5 5 5 5"/>', ON = '<path d="m10 7 5 5-5 5"/>'

/** A value between two round buttons. Used for numbers and for the day. */
export function stepper(less: string, more: string, step: (direction: -1 | 1) => void, arrows = false) {
  const value = h('span', { class: 'log-value', attrs: { role: 'status' } })
  const make = (label: string, direction: -1 | 1, drawing: string) => {
    const b = h('button', { type: 'button', class: 'log-round', ariaLabel: label, title: label }, art(drawing))
    b.addEventListener('click', () => step(direction))
    return b
  }
  const [down, up] = [make(less, -1, arrows ? BACK : LESS), make(more, 1, arrows ? ON : MORE)]
  return {
    el: h('div', { class: 'log-stepper' }, down, value, up),
    show(text: string, canLess = true, canMore = true) {
      if (value.textContent !== text) value.textContent = text
      // Not `disabled`, which would throw the keyboard focus away.
      down.ariaDisabled = String(!canLess)
      up.ariaDisabled = String(!canMore)
    },
  }
}

export interface Bar { value: number; text: string; label: string; now?: boolean; later?: boolean }

/** Columns on one line. `say` gets the one under the pointer, or null. */
export function bars(count: number, say: (index: number | null) => void = () => {}) {
  const columns = Array.from({ length: count }, (_, i) => {
    const [text, bar, label] = [h('span', { class: 'log-bar-text' }), h('i'), h('span', { class: 'log-bar-label' })]
    const el = h('div', { class: 'log-column' }, h('div', { class: 'log-shaft' }, text, bar), label)
    el.addEventListener('pointerenter', () => say(i))
    return { el, text, bar, label }
  })
  const el = h('div', { class: 'log-bars', attrs: { role: 'img' } }, ...columns.map((c) => c.el))
  el.addEventListener('pointerleave', () => say(null))
  return {
    el,
    show(data: Bar[], most: number, description: string) {
      el.ariaLabel = description
      data.forEach((d, i) => {
        const { el: column, text, bar, label } = columns[i]!
        bar.style.height = d.value > 0 ? `max(6px, ${(d.value / most) * 100}%)` : ''
        text.textContent = d.text
        label.textContent = d.label
        column.classList.toggle('none', d.value <= 0)
        column.classList.toggle('now', d.now === true)
        column.classList.toggle('later', d.later === true)
      })
    },
  }
}

/** What something adds up to, one bar for each part, the longest first. */
export function sums(parts: { drawing: string; name: string; value: number; text: string; small?: string }[], empty: string) {
  const most = Math.max(1, ...parts.map((p) => p.value))
  if (parts.length === 0) return [h('li', { class: 'log-aside' }, empty)]
  return parts.map((p) => {
    const bar = h('i')
    bar.style.width = `${(p.value / most) * 100}%`
    return h('li', {}, art(p.drawing), h('span', { class: 'log-sum-name' }, p.name), h('span', { class: 'log-track' }, bar),
      h('span', { class: 'log-sum' }, p.text, p.small ? h('small', {}, p.small) : null))
  })
}

export interface Row<T> { el: HTMLElement; update(item: T): void }
/** Shows a list, and keeps the rows that stay, so the keyboard focus does too. */
export function fill<T>(list: HTMLElement, rows: Map<string, Row<T>>, items: T[], key: (item: T) => string, make: (item: T) => Row<T>): void {
  const keys = items.map(key)
  for (const old of [...rows.keys()]) if (!keys.includes(old)) rows.delete(old)
  arrange(list, items.map((item, i) => {
    let row = rows.get(keys[i]!)
    if (!row) rows.set(keys[i]!, row = make(item))
    row.update(item)
    return row.el
  }))
}

export const PEN = '<path d="M5 19l1-4L16 5l3 3L9 18z"/>'

/** Where the entries are kept, in one or two sentences that stay true once a copy goes to Google Drive. */
export function keptWhere(drive: DriveState): string {
  const here = 'Everything here is saved on this computer, without encryption.'
  // After signing out there may still be a copy, so nothing is said about it. When it was deleted, there is none.
  if (drive.status === 'off' || drive.status === 'gone' || !drive.syncedAt) return here
  return `${here} ${drive.encrypted ? 'An encrypted copy is in your Google Drive.' : 'A copy is in your Google Drive, without a password.'}`
}

/** "Today", "Yesterday" or "Monday, 4 January". */
export function dayName(day: DayKey, today: DayKey): string {
  if (day === today) return 'Today'
  if (day === addDays(today, -1)) return 'Yesterday'
  return `${formatWeekday(day)}, ${formatDate(day)}`
}

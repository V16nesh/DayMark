import './monthPick.css'
import { addDays, weekdayOf } from '../../core/calendar'
import { formatDate, formatMonth, formatWeekday, formatWeekdayShort } from '../../core/format'
import type { DayKey } from '../../shared/types'
import { h, icon } from './dom'

const firstOf = (day: DayKey): DayKey => `${day.slice(0, 8)}01`
const monthAfter = (first: DayKey, by: number): DayKey => firstOf(addDays(first, by > 0 ? 31 : -1))

export interface MonthPick { el: HTMLElement; show(day: DayKey, today: DayKey): void; focus(): void }

/** A small month for picking one day. Arrow keys walk through the days, Page keys through the months. */
export function monthPick(onPick: (day: DayKey) => void): MonthPick {
  let first = '2000-01-01'
  let chosen: DayKey = first
  let cursor: DayKey = first
  let today: DayKey = first
  const title = h('span', { class: 'pick-title', attrs: { 'aria-live': 'polite' } })
  const turn = (by: number, label: string) => {
    const b = h('button', { type: 'button', class: `pick-turn${by < 0 ? ' pick-before' : ''}`, ariaLabel: label }, icon('next'))
    b.addEventListener('click', () => {
      first = monthAfter(first, by)
      cursor = firstOf(chosen) === first ? chosen : first
      paint()
    })
    return b
  }
  // 5 January 2026 was a Monday.
  const names = Array.from({ length: 7 }, (_, i) => h('span', {}, formatWeekdayShort(addDays('2026-01-05', i))))
  const grid = h('div', { class: 'pick-grid' })
  const el = h('div', { class: 'pick' },
    h('div', { class: 'pick-head' }, title, turn(-1, 'Previous month'), turn(1, 'Next month')),
    h('div', { class: 'pick-names', ariaHidden: 'true' }, ...names), grid)

  function paint(focus = false): void {
    title.textContent = `${formatMonth(Number(first.slice(5, 7)))} ${first.slice(0, 4)}`
    const lead = (weekdayOf(first) + 6) % 7
    const last = Number(addDays(monthAfter(first, 1), -1).slice(8))
    grid.replaceChildren(...Array.from({ length: last }, (_, i) => {
      const day = addDays(first, i)
      const b = h('button', {
        type: 'button', class: 'pick-day', tabIndex: day === cursor ? 0 : -1,
        ariaLabel: `${formatWeekday(day)}, ${formatDate(day)}, ${day.slice(0, 4)}`, ariaPressed: String(day === chosen),
        onclick: () => onPick(day),
      }, String(i + 1))
      if (i === 0) b.style.gridColumnStart = String(lead + 1)
      if (day === today) b.setAttribute('aria-current', 'date')
      return b
    }))
    if (focus) grid.querySelector<HTMLElement>('[tabindex="0"]')?.focus()
  }
  grid.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]
    if (by) cursor = addDays(cursor, by)
    else if (e.key === 'PageUp') cursor = monthAfter(first, -1)
    else if (e.key === 'PageDown') cursor = monthAfter(first, 1)
    else return
    e.preventDefault()
    e.stopPropagation()
    first = firstOf(cursor)
    paint(true)
  })
  return {
    el,
    show(day, now) {
      chosen = cursor = day
      today = now
      first = firstOf(day)
      paint()
    },
    focus: () => grid.querySelector<HTMLElement>('[tabindex="0"]')?.focus(),
  }
}

import './month.css'
import { addDays, compareDays } from '../core/calendar'
import { formatDate, formatMonth, formatWeekday } from '../core/format'
import type { CreateWidget } from '../shared/host'
import type { DayKey } from '../shared/types'

const firstOf = (day: DayKey) => `${day.slice(0, 8)}01`
const chevron = (left: boolean) => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${left ? 'M10.5 3 5.5 8l5 5' : 'm5.5 3 5 5-5 5'}"/></svg>`

/** The month as a grid. Clicking a day points the whole dashboard at it. */
export const create: CreateWidget = (root, host) => {
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  let first = firstOf(host.selected())
  /** The one day in the tab order. */
  let cursor = host.selected()
  let today = host.today()

  root.innerHTML = `
    <div class="month-head">
      <h2 class="month-title" aria-live="polite"></h2>
      <button type="button" class="month-home">Today</button>
      <button type="button" class="month-nav" aria-label="Previous month">${chevron(true)}</button>
      <button type="button" class="month-nav" aria-label="Next month">${chevron(false)}</button>
    </div>
    <div class="month-week" aria-hidden="true"></div>
    <div class="month-frame"></div>`
  const names = new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' })
  // 5 January 2026 was a Monday.
  for (let i = 0; i < 7; i++) root.querySelector('.month-week')!.append(Object.assign(document.createElement('span'), { textContent: names.format(new Date(Date.UTC(2026, 0, 5 + i))) }))
  const title = root.querySelector<HTMLElement>('.month-title')!
  const home = root.querySelector<HTMLButtonElement>('.month-home')!
  const [prev, next] = root.querySelectorAll<HTMLButtonElement>('.month-nav')
  const frame = root.querySelector<HTMLElement>('.month-frame')!
  let grid: HTMLElement = document.createElement('div')

  const step = (by: number): DayKey => {
    const month = Number(first.slice(5, 7)) - 1 + by
    const year = Number(first.slice(0, 4)) + Math.floor(month / 12)
    return `${year}-${String((((month % 12) + 12) % 12) + 1).padStart(2, '0')}-01`
  }

  function build(): HTMLElement {
    const g = document.createElement('div')
    g.className = 'month-grid'
    const lead = (host.info(first).weekday + 6) % 7
    const selected = host.selected()
    for (let i = 0; i < 42; i++) {
      const day = addDays(first, i - lead)
      const info = host.info(day)
      const events = host.agenda(day).length
      const b = document.createElement('button')
      b.type = 'button'
      b.dataset.day = day
      b.className = 'month-day'
      b.classList.toggle('out', info.month !== Number(first.slice(5, 7)))
      b.classList.toggle('sunday', info.weekday === 0)
      b.classList.toggle('past', compareDays(day, today) < 0)
      b.classList.toggle('today', day === today)
      b.classList.toggle('selected', day === selected)
      b.tabIndex = day === cursor ? 0 : -1
      if (day === today) b.setAttribute('aria-current', 'date')
      b.setAttribute('aria-pressed', String(day === selected))
      b.setAttribute('aria-label', `${formatWeekday(day)}, ${formatDate(day)}, ${info.year}${events ? `, ${events} ${events === 1 ? 'event' : 'events'}` : ''}`)
      b.innerHTML = `<i></i><b>${info.day}</b><span class="month-marks">${'<u></u>'.repeat(Math.min(3, events))}</span>`
      g.append(b)
    }
    return g
  }

  function paint(direction = 0): void {
    title.innerHTML = '<b></b><span></span>'
    title.firstElementChild!.textContent = formatMonth(Number(first.slice(5, 7)))
    title.lastElementChild!.textContent = first.slice(0, 4)
    home.classList.toggle('shown', firstOf(host.today()) !== first || host.selected() !== host.today())
    home.tabIndex = home.classList.contains('shown') ? 0 : -1
    const focused = grid.contains(document.activeElement)
    const old = grid
    grid = build()
    frame.append(grid)
    if (focused) grid.querySelector<HTMLElement>(`[data-day="${cursor}"]`)?.focus({ preventScroll: true })
    if (!direction || still.matches) return old.remove()
    // The old month sinks into the fog as the next one rolls in.
    const timing = { duration: 380, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)', fill: 'both' as const }
    old.style.pointerEvents = 'none'
    old.animate({ opacity: [1, 0], transform: ['none', `translateY(${-direction * 34}%) scale(0.96)`] }, timing).finished.then(() => old.remove(), () => old.remove())
    grid.animate({ opacity: [0, 1], transform: [`translateY(${direction * 34}%) scale(0.96)`, 'none'] }, timing)
  }

  function show(month: DayKey): void {
    const direction = Math.sign(compareDays(month, first))
    first = month
    if (firstOf(cursor) !== first) cursor = firstOf(host.selected()) === first ? host.selected() : first
    paint(direction)
  }
  function choose(day: DayKey): void {
    cursor = day
    host.cue('tap')
    host.select(day)
  }

  prev.addEventListener('click', () => show(step(-1)))
  next.addEventListener('click', () => show(step(1)))
  home.addEventListener('click', () => {
    choose(host.today())
    if (firstOf(host.today()) !== first) show(firstOf(host.today()))
  })
  let wheel = 0
  frame.addEventListener('wheel', (e) => {
    e.preventDefault()
    if (e.timeStamp - wheel < 260 || Math.abs(e.deltaY) < 8) return
    wheel = e.timeStamp
    show(step(Math.sign(e.deltaY)))
  }, { passive: false })
  frame.addEventListener('click', (e) => {
    const day = (e.target as HTMLElement).closest<HTMLElement>('.month-day')?.dataset.day
    if (day) choose(day)
  })
  frame.addEventListener('keydown', (e) => {
    const move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]
    if (move) cursor = addDays(cursor, move)
    else if (e.key === 'PageUp' || e.key === 'PageDown') cursor = step(e.key === 'PageUp' ? -1 : 1)
    else return
    e.preventDefault()
    e.stopPropagation()
    if (firstOf(cursor) !== first) show(firstOf(cursor))
    else paint()
    grid.querySelector<HTMLElement>(`[data-day="${cursor}"]`)?.focus({ preventScroll: true })
  })

  paint()
  return {
    refresh(change) {
      const newDay = host.today() !== today
      const followed = first === firstOf(today)
      today = host.today()
      // At midnight the grid moves along, unless someone is looking at another month.
      if (change === 'selected' || (newDay && followed && host.selected() === today)) {
        cursor = host.selected()
        if (firstOf(cursor) !== first) return show(firstOf(cursor))
      }
      if (change === 'selected' || change === 'day' || change === 'events') paint()
    },
  }
}

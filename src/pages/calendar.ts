import './calendar.css'
import { addDays, compareDays } from '../core/calendar'
import { formatDate, formatEventTime, formatMonth, formatRange, formatTime, formatWeekday } from '../core/format'
import { placeInLanes } from '../core/lanes'
import type { CreateWidget } from '../shared/host'
import type { AgendaItem, DayKey } from '../shared/types'
import { standIn } from '../standIn'
import { h, icon } from '../widgets/kit/dom'

const HOUR = 54
const STEP = 15
const DAY = 24 * 60

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
const clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const snap = (m: number) => Math.round(m / STEP) * STEP
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))
const shortDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' })
const short = (day: DayKey) => shortDay.format(new Date(`${day}T00:00:00Z`))

/** Weeks and months. In a week, time is something to drag on: over empty hours, on an event, or on its lower edge. */
export const create: CreateWidget = (root, host) => {
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  let view: 'week' | 'month' = 'week'
  let anchor = host.selected()
  let shownDays = 7

  const title = h('h1', { attrs: { 'aria-live': 'polite' } })
  const nav = (label: string, d: string, by: number) => {
    const b = h('button', { type: 'button', class: 'cal-nav', ariaLabel: label, title: label, onclick: () => step(by) })
    b.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`
    return b
  }
  const today = h('button', { type: 'button', class: 'cal-today', onclick: () => { anchor = host.today(); paint(); toNow() } }, 'Today')
  const choice = (name: 'week' | 'month', label: string) => h('button', { type: 'button', class: 'cal-view', attrs: { role: 'radio' }, onclick: () => { view = name; host.cue('tap'); paint(); toNow() } }, label)
  const week = choice('week', 'Week')
  const month = choice('month', 'Month')
  const add = h('button', { type: 'button', class: 'cal-new', onclick: () => host.compose({ day: compareDays(anchor, host.today()) < 0 ? host.today() : anchor }) }, icon('add'), h('span', {}, 'New event'))
  const views = h('div', { class: 'cal-views', attrs: { role: 'radiogroup', 'aria-label': 'View' } }, week, month)
  views.addEventListener('keydown', (e) => {
    if (!e.key.startsWith('Arrow')) return
    e.preventDefault()
    ;(view === 'week' ? month : week).click()
    ;(view === 'week' ? week : month).focus()
  })
  const body = h('div', { class: 'cal-body glass' })
  root.append(h('header', { class: 'page-head' }, title,
    h('div', { class: 'cal-steps' }, nav('Back', 'M10.5 3 5.5 8l5 5', -1), today, nav('Forward', 'm5.5 3 5 5-5 5', 1)), views, add), body)

  const monday = (day: DayKey) => addDays(day, -((host.info(day).weekday + 6) % 7))
  const firstShown = () => (shownDays === 7 ? monday(anchor) : anchor)

  function step(by: number): void {
    if (view === 'week') anchor = addDays(anchor, by * shownDays)
    else {
      const { year, month: m } = host.info(anchor)
      const at = year * 12 + m - 1 + by
      anchor = `${String(Math.floor(at / 12)).padStart(4, '0')}-${String((at % 12) + 1).padStart(2, '0')}-01`
    }
    paint()
    if (!still.matches) body.firstElementChild?.animate({ opacity: [0, 1], transform: [`translateX(${by * 26}px)`, 'none'] }, { duration: 360, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)' })
  }

  /** Own events open for changes; the others can only be changed where they come from. */
  function open(item: AgendaItem): void {
    if (item.own) host.compose({ id: item.own }, item.first)
    else host.say(`“${item.title}” comes from Google Calendar. You can change it there.`)
  }
  const label = (item: AgendaItem, day: DayKey) => `${item.title}, ${formatWeekday(day)}, ${formatDate(day)}, ${formatEventTime(item)}${item.place ? `, ${item.place}` : ''}`
  /** See standIn.ts. */
  const mark = <T extends HTMLElement>(el: T, day: DayKey, item?: AgendaItem): T => {
    el.dataset.focus = `${item?.id ?? ''}|${day}`
    if (item?.own) el.dataset.own = item.own
    return el
  }
  const colour = (item: AgendaItem) => `--c:var(--event-${item.color ?? 'none'}, #ffffffb3)`

  // ---- week ------------------------------------------------------------------

  let scroller: HTMLElement | null = null
  let columns: HTMLElement[] = []
  let days: DayKey[] = []
  let nowLine: HTMLElement | null = null

  function pill(item: AgendaItem, day: DayKey): HTMLElement {
    return mark(h('button', { type: 'button', class: 'cal-pill', ariaLabel: label(item, day), title: item.title, attrs: { style: colour(item) }, onclick: (e) => { e.stopPropagation(); open(item) } },
      item.start ? h('small', {}, formatTime(item.start)) : null, h('span', {}, item.title)), day, item)
  }

  function buildWeek(): HTMLElement {
    days = Array.from({ length: shownDays }, (_, i) => addDays(firstShown(), i))
    const heads = days.map((day) => mark(h('button', {
      type: 'button', class: `cal-day${day === host.today() ? ' cal-now-day' : ''}`, title: 'New event on this day',
      ariaLabel: `New event on ${formatWeekday(day)}, ${formatDate(day)}`, onclick: () => host.compose({ day }),
    }, h('span', {}, short(day)), h('b', {}, String(host.info(day).day))), day))
    const allDay = days.map((day) => h('div', { class: 'cal-all', onclick: () => host.compose({ day, start: null }) }, ...host.agenda(day).filter((e) => e.start === null).map((e) => pill(e, day))))
    columns = days.map((day) => {
      const items = host.agenda(day).filter((e) => e.start !== null)
      const spans = items.map((e) => {
        const from = minutes(e.start!)
        const end = e.end === null ? from + 30 : minutes(e.end)
        return { from, to: Math.max(from + 25, end <= from ? (e.end === null || e.end < e.start! ? DAY : from + 30) : end) }
      })
      const lanes = placeInLanes(spans)
      return h('div', { class: `cal-column${day === host.today() ? ' cal-now-day' : ''}` }, ...items.map((item, i) => {
        const { from, to } = spans[i]
        const movable = !!item.own && item.first === day
        const block = mark(h('button', {
          type: 'button', class: `cal-block${movable ? ' cal-movable' : ''}${to - from < 45 ? ' cal-short' : ''}`, ariaLabel: label(item, day), title: item.title,
          attrs: { style: `${colour(item)};top:${(from / 60) * HOUR}px;height:${((to - from) / 60) * HOUR - 2}px;left:${(lanes[i].lane / lanes[i].lanes) * 100}%;width:calc(${100 / lanes[i].lanes}% - 4px)` },
        }, h('b', {}, item.title), h('small', {}, formatEventTime(item)), item.place ? h('small', { class: 'cal-place' }, item.place) : null, movable ? h('i', { class: 'cal-edge' }) : null), day, item)
        blocks.set(block, { item, day, from, to, movable })
        return block
      }))
    })
    const hours = h('div', { class: 'cal-hours', ariaHidden: 'true' }, ...Array.from({ length: 23 }, (_, i) => h('span', { attrs: { style: `top:${(i + 1) * HOUR}px` } }, formatTime(clock((i + 1) * 60)).replace(/:00/, ''))))
    nowLine = h('div', { class: 'cal-line', ariaHidden: 'true' })
    scroller = h('div', { class: 'cal-scroll' }, h('div', { class: 'cal-grid', attrs: { style: `height:${24 * HOUR}px` } }, hours, ...columns))
    const grid = h('div', { class: 'cal-week', attrs: { style: `--days:${shownDays};--hour:${HOUR}px` } }, h('div', { class: 'cal-heads' }, h('span'), ...heads), h('div', { class: 'cal-alls' }, h('small', {}, 'All day'), ...allDay), scroller)
    grid.addEventListener('pointerdown', press)
    placeNow()
    return grid
  }

  function placeNow(): void {
    if (!nowLine) return
    const at = columns[days.indexOf(host.today())]
    if (!at) return nowLine.remove()
    const d = new Date()
    nowLine.style.top = `${((d.getHours() * 60 + d.getMinutes()) / 60) * HOUR}px`
    if (nowLine.parentElement !== at) at.append(nowLine)
  }
  function toNow(): void {
    if (!scroller) return
    const first = Math.min(...days.flatMap((day) => host.agenda(day)).filter((e) => e.start !== null && e.start !== '00:00').map((e) => minutes(e.start!)), 8 * 60)
    const from = days.includes(host.today()) ? Math.min(new Date().getHours() * 60 - 120, 17 * 60) : first - 30
    scroller.scrollTop = Math.max(0, (Math.max(0, from) / 60) * HOUR)
  }

  // ---- dragging on time ------------------------------------------------------

  const blocks = new WeakMap<Element, { item: AgendaItem; day: DayKey; from: number; to: number; movable: boolean }>()
  let drop: (() => void) | null = null
  /** The browser sends a click after a drag; it must not open anything. */
  let dragged = false

  function press(e: PointerEvent): void {
    if (e.button !== 0 || drop) return
    dragged = false
    const target = e.target as HTMLElement
    const block = target.closest('.cal-block')
    const about = block ? blocks.get(block) : undefined
    if (block && !about?.movable) return
    const column = target.closest<HTMLElement>('.cal-column')
    // A finger scrolls; it makes events with a tap instead.
    if (!column || e.pointerType === 'touch') return
    const minuteAt = (y: number) => ((y - column.getBoundingClientRect().top) / HOUR) * 60
    const dayAt = (x: number) => clamp(columns.findIndex((c) => x < c.getBoundingClientRect().right), 0, columns.length - 1)
    const lastDay = (x: number) => (x >= columns.at(-1)!.getBoundingClientRect().right ? columns.length - 1 : dayAt(x))
    const start = { x: e.clientX, y: e.clientY, minute: minuteAt(e.clientY) }
    const home = columns.indexOf(column)
    /** The real times. Short events and those past midnight are drawn differently. */
    const [starts, ends] = about ? [about.item.start!, about.item.end] : ['', null]
    const lasts = ends === null ? 0 : (minutes(ends) - minutes(starts) + DAY) % DAY
    const mode = about ? (target.classList.contains('cal-edge') ? 'size' : 'move') : 'new'
    const ghost = h('div', { class: 'cal-ghost', attrs: about ? { style: colour(about.item) } : {} }, h('b', {}, about?.item.title ?? 'New event'), h('small'))
    let from = about?.from ?? 0
    let to = about?.to ?? 0
    let at = home

    const move = (m: PointerEvent) => {
      if (!dragged) {
        if (Math.hypot(m.clientX - start.x, m.clientY - start.y) < 5) return
        dragged = true
        block?.classList.add('cal-away')
        document.body.classList.add(mode === 'move' ? 'cal-moving' : 'cal-sizing')
      }
      const minute = minuteAt(m.clientY)
      if (mode === 'move') {
        const length = about!.to - about!.from
        const by = snap(minute - start.minute)
        // Only to another day: an odd time such as 9:10 stays.
        from = by === 0 ? about!.from : clamp(snap(about!.from + by), 0, DAY - STEP)
        to = from + length
        at = lastDay(m.clientX)
      } else if (mode === 'size') to = clamp(snap(minute), from + STEP, DAY)
      else {
        const a = Math.floor(start.minute / STEP) * STEP
        const b = snap(minute)
        ;[from, to] = b <= a ? [Math.max(0, b), a + STEP] : [a, Math.min(DAY, Math.max(b, a + STEP))]
      }
      ghost.style.top = `${(from / 60) * HOUR}px`
      ghost.style.height = `${((Math.min(to, DAY) - from) / 60) * HOUR - 2}px`
      ghost.lastElementChild!.textContent = mode !== 'move' ? formatRange(clock(from), clock(to)) : ends === null ? formatTime(clock(from)) : formatRange(clock(from), clock(from + lasts))
      if (ghost.parentElement !== columns[at]) columns[at].append(ghost)
      // Near the edge the day rolls on.
      const box = scroller!.getBoundingClientRect()
      if (m.clientY > box.bottom - 24) scroller!.scrollTop += 10
      else if (m.clientY < box.top + 24) scroller!.scrollTop -= 10
    }
    const finish = (keep: boolean) => {
      // The click, if one comes at all, follows the release at once.
      const forget = () => setTimeout(() => { if (!drop) dragged = false })
      if (keep) forget()
      else addEventListener('pointerup', forget, { once: true })
      drop = null
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', cancel)
      document.body.classList.remove('cal-moving', 'cal-sizing')
      block?.classList.remove('cal-away')
      ghost.remove()
      if (!keep || !dragged) return
      const day = days[at]
      if (!about) return host.compose({ day, start: clock(from), end: clock(to) })
      if (day === about.day && from === about.from && to === about.to) return
      host.cue('tap')
      change(about.item, about.day, day, clock(from), mode === 'size' ? clock(to) : ends === null ? null : clock(from + lasts))
    }
    const up = () => finish(true)
    const cancel = () => finish(false)
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    addEventListener('pointercancel', cancel)
    drop = cancel
  }

  function change(item: AgendaItem, was: DayKey, day: DayKey, start: string, end: string | null): void {
    const event = host.events().items.find((e) => e.id === item.own)
    if (!event) return
    if (event.repeat === 'none') return host.saveEvent({ id: event.id, day, start, end })
    // One day of a repeating event goes its own way; the others stay.
    const { id, ...rest } = event
    host.removeEvent(id, was)
    host.saveEvent({ ...rest, day, start, end, repeat: 'none', until: null, except: [] })
    host.say('Only this day was changed. Open the event to change them all.')
  }

  body.addEventListener('click', (e) => {
    if (dragged) { dragged = false; e.stopPropagation(); return }
    const target = e.target as HTMLElement
    const block = target.closest('.cal-block')
    if (block) return open(blocks.get(block)!.item)
    const column = target.closest<HTMLElement>('.cal-column')
    if (!column) return
    // One click is an hour, from the half hour it landed in.
    const from = clamp(Math.floor(((e.clientY - column.getBoundingClientRect().top) / HOUR) * 2) * 30, 0, DAY - 60)
    host.compose({ day: days[columns.indexOf(column)], start: clock(from), end: clock(from + 60) })
  }, { capture: true })
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !drop) return
    e.stopPropagation()
    e.preventDefault()
    drop()
  }, { capture: true })

  // ---- month -----------------------------------------------------------------

  function buildMonth(): HTMLElement {
    const { month: m, year } = host.info(anchor)
    const first = `${anchor.slice(0, 8)}01`
    const start = monday(first)
    const next = m === 12 ? `${String(year + 1).padStart(4, '0')}-01-01` : `${String(year).padStart(4, '0')}-${String(m + 1).padStart(2, '0')}-01`
    const weeks = Math.ceil(compareDays(next, start) / 7)
    const room = Math.max(1, Math.floor(((body.clientHeight - 34) / weeks - 34) / 25))
    const cells = Array.from({ length: weeks * 7 }, (_, i) => {
      const day = addDays(start, i)
      const items = host.agenda(day)
      const shown = items.length > room ? items.slice(0, Math.max(0, room - 1)) : items
      const info = host.info(day)
      return h('div', { class: `cal-cell${info.month === m ? '' : ' cal-out'}${day === host.today() ? ' cal-now-day' : ''}`, onclick: () => host.compose({ day }) },
        mark(h('button', { type: 'button', class: 'cal-number', ariaLabel: `${formatWeekday(day)}, ${formatDate(day)}. Show the week`, title: 'Show the week', onclick: (e) => { e.stopPropagation(); showWeek(day) } }, String(info.day)), day),
        ...shown.map((e) => pill(e, day)),
        items.length > shown.length ? h('button', { type: 'button', class: 'cal-more', onclick: (e) => { e.stopPropagation(); showWeek(day) } }, `${items.length - shown.length} more`) : null)
    })
    return h('div', { class: 'cal-month', attrs: { style: `--weeks:${weeks}` } },
      h('div', { class: 'cal-names', ariaHidden: 'true' }, ...Array.from({ length: 7 }, (_, i) => h('span', {}, short(addDays(start, i))))), h('div', { class: 'cal-cells' }, ...cells))
  }
  function showWeek(day: DayKey): void {
    anchor = day
    view = 'week'
    paint()
    toNow()
  }

  // ---- both ------------------------------------------------------------------

  function paint(): void {
    drop?.()
    const width = body.clientWidth
    shownDays = width > 760 ? 7 : width > 480 ? 3 : 1
    const top = scroller?.scrollTop ?? 0
    const active = document.activeElement
    const held = active instanceof HTMLElement && body.contains(active) ? active : null
    const [a, b] = view === 'week' ? [firstShown(), addDays(firstShown(), shownDays - 1)] : [anchor, anchor]
    const [from, to] = [host.info(a), host.info(b)]
    title.textContent = from.month === to.month ? `${formatMonth(from.month)} ${from.year}` : `${formatMonth(from.month)} – ${formatMonth(to.month)} ${to.year}`
    week.textContent = shownDays === 7 ? 'Week' : shownDays === 3 ? '3 days' : 'Day'
    week.ariaChecked = String(view === 'week')
    month.ariaChecked = String(view === 'month')
    week.tabIndex = view === 'week' ? 0 : -1
    month.tabIndex = view === 'month' ? 0 : -1
    scroller = nowLine = null
    body.replaceChildren(view === 'week' ? buildWeek() : buildMonth())
    if (view === 'week') scroller!.scrollTop = top
    if (held) standIn(held, body)?.focus({ preventScroll: true })
  }

  let wide = 0
  new ResizeObserver(() => requestAnimationFrame(() => {
    if (root.hidden || body.clientWidth + body.clientHeight * 1e4 === wide) return
    const fresh = wide === 0
    wide = body.clientWidth + body.clientHeight * 1e4
    paint()
    if (fresh) toNow()
  })).observe(body)
  setInterval(() => { if (!root.hidden) placeNow() }, 30_000)

  return {
    refresh(what) {
      if (root.hidden) return
      if (what === 'page') {
        anchor = host.selected()
        paint()
        toNow()
      } else if (what === 'events' || what === 'day' || what === 'feeds' || what === 'settings') paint()
    },
  }
}

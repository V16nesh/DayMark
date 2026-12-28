import './kit/kit.css'
import './composer.css'
import { addDays, compareDays } from '../core/calendar'
import { COLORS, MAX_NOTES, MAX_TITLE } from '../core/events'
import { formatDate, formatRange, formatWeekdayShort } from '../core/format'
import type { Composer, Host } from '../shared/host'
import type { DayKey, EventColor, OwnEvent, Repeat } from '../shared/types'
import { h, icon, noteLine } from './kit/dom'
import { monthPick } from './kit/monthPick'
import { surface } from './kit/motion'
import { minutesOf, stepped, timeOf, timeRange } from './kit/time'
import { dayName } from './upcoming'

const REPEATS: [Repeat, string][] = [
  ['none', 'Never'], ['daily', 'Every day'], ['weekdays', 'Monday to Friday'], ['weekly', 'Every week'], ['monthly', 'Every month'], ['yearly', 'Every year'],
]
type Reminder = [minutes: number | null, label: string]
const REMINDERS: Reminder[] = [[null, 'None'], [0, 'At the start'], [10, '10 min before'], [30, '30 min before'], [60, '1 h before'], [1440, '1 day before']]
/** All-day events count from 9 in the morning. */
const DAY_REMINDERS: Reminder[] = [[null, 'None'], [0, 'That morning'], [1440, 'The day before'], [10_080, 'A week before']]
const DAY_CHIPS = 5

/** The next full hour, or 9 in the morning on any other day. Late in the evening the next quarter, as long as there is one. */
export function firstGuess(day: DayKey, today: DayKey, now: Date): string {
  if (day !== today) return '09:00'
  const minute = now.getHours() * 60 + now.getMinutes()
  return timeOf(minute < 23 * 60 ? (now.getHours() + 1) * 60 : Math.max(minute, Math.min(stepped(minute, 1), 23 * 60 + 45)))
}

type Draft = Pick<OwnEvent, 'day' | 'lastDay' | 'repeat' | 'until' | 'color' | 'remind'> & { start: string; end: string; allDay: boolean }

/** One window for making and changing an event. Nothing is saved before Save. */
export const create = (root: HTMLElement, host: Host): Composer => {
  let draft: Draft
  let changing: OwnEvent | null = null
  /** The day of the occurrence that was clicked. */
  let clicked: DayKey | undefined

  const chip = (label: string, onclick: () => void, className = '') => h('button', { type: 'button', class: `kit-chip ${className}`, onclick }, label)
  const press = (b: HTMLElement, on: boolean) => { b.ariaPressed = String(on) }

  // ---- title -------------------------------------------------------------------
  const title = h('input', { type: 'text', class: 'composer-title', ariaLabel: 'Title', placeholder: 'What’s happening?', maxLength: MAX_TITLE, autocomplete: 'off' })
  const close = h('button', { type: 'button', class: 'kit-quiet', ariaLabel: 'Close', title: 'Close', onclick: () => host.closePanel() }, icon('remove'))
  const seriesNote = h('p', { class: 'kit-fine' }, 'Changes here apply to every repeat.')

  // ---- day ---------------------------------------------------------------------
  const days = h('div', { class: 'kit-chips', attrs: { role: 'group', 'aria-label': 'Day' } })
  const otherDay = chip('', () => toggleMonth(month.el.hidden === true))
  otherDay.ariaExpanded = 'false'
  const month = monthPick((day) => {
    setDay(day)
    toggleMonth(false)
    otherDay.focus()
  })
  function toggleMonth(open: boolean): void {
    month.el.hidden = !open
    otherDay.ariaExpanded = String(open)
    if (!open) return
    month.show(draft.day, host.today())
    surface([month.el])
    month.el.scrollIntoView({ block: 'nearest' })
    month.focus()
  }
  function setDay(day: DayKey): void {
    const length = compareDays(draft.lastDay, draft.day)
    // The end of a series moves along, so it stays as long as it was.
    if (draft.until) draft.until = addDays(draft.until, compareDays(day, draft.day))
    draft.day = day
    draft.lastDay = addDays(day, length)
    show()
  }

  // ---- time --------------------------------------------------------------------
  const timed = chip('Time', () => { draft.allDay = false; changedKind() })
  const allDay = chip('All day', () => { draft.allDay = true; changedKind() })
  const range = timeRange({ start: '09:00', end: '10:00', onChange: (a, b) => { draft.start = a; draft.end = b } })
  const lengthText = h('output')
  const length = (by: number) => {
    const next = Math.max(0, Math.min(364, compareDays(draft.lastDay, draft.day) + by))
    draft.lastDay = addDays(draft.day, next)
    show()
  }
  const lengthRow = h('div', { class: 'composer-length', attrs: { role: 'group', 'aria-label': 'Number of days' } },
    h('button', { type: 'button', ariaLabel: 'One day less', onclick: () => length(-1) }, '−'), lengthText,
    h('button', { type: 'button', ariaLabel: 'One day more', onclick: () => length(1) }, '+'))
  function changedKind(): void {
    // The offered reminders differ, so one that does not exist here goes back to none.
    if (!reminders().some(([m]) => m === draft.remind)) draft.remind = null
    show()
  }

  // ---- the quiet part ------------------------------------------------------------
  const colors = COLORS.map((color) => {
    const b = h('button', { type: 'button', class: 'composer-color', ariaLabel: color[0].toUpperCase() + color.slice(1), title: color[0].toUpperCase() + color.slice(1), attrs: { role: 'radio' } })
    b.style.setProperty('--dot', `var(--event-${color})`)
    b.addEventListener('click', () => setColor(color))
    return { color, b }
  })
  const colorRow = h('div', { class: 'composer-colors', attrs: { role: 'radiogroup', 'aria-label': 'Colour' } }, ...colors.map((c) => c.b))
  function setColor(color: EventColor): void { draft.color = color; show() }
  colorRow.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]
    if (!by) return
    e.preventDefault()
    setColor(COLORS[(COLORS.indexOf(draft.color) + by + COLORS.length) % COLORS.length])
    colors.find((c) => c.color === draft.color)!.b.focus()
  })

  const parts: { button: HTMLElement; panel: HTMLElement }[] = []
  /** A quiet chip that opens a part of the form under the row. */
  function part(label: string, panel: HTMLElement): HTMLButtonElement {
    const button = chip(label, () => {
      const open = panel.hidden === true
      for (const p of parts) unfold(p, p.panel === panel && open)
      if (!open) return
      surface([panel])
      panel.querySelector<HTMLElement>('input, textarea, [aria-pressed="true"], button')?.focus()
      panel.scrollIntoView({ block: 'nearest' })
    })
    parts.push({ button, panel })
    return button
  }
  function unfold({ button, panel }: { button: HTMLElement; panel: HTMLElement }, open: boolean): void {
    panel.hidden = !open
    button.ariaExpanded = String(open)
  }

  const repeats = REPEATS.map(([value, label]) => ({ value, b: chip(label, () => { draft.repeat = value; if (value === 'none') draft.until = null; show() }) }))
  const untilButton = chip('', () => {
    untilMonth.el.hidden = !untilMonth.el.hidden
    if (untilMonth.el.hidden) return
    untilMonth.show(draft.until ?? addDays(draft.day, 28), host.today())
    untilMonth.el.scrollIntoView({ block: 'nearest' })
    untilMonth.focus()
  })
  const untilNever = chip('For ever', () => { draft.until = null; untilMonth.el.hidden = true; show() })
  const untilMonth = monthPick((day) => {
    if (compareDays(day, draft.day) < 0) return note.say('That is before the event starts.', true)
    note.say('')
    draft.until = day
    untilMonth.el.hidden = true
    show()
    untilButton.focus()
  })
  const untilRow = h('div', { class: 'kit-chips', attrs: { role: 'group', 'aria-label': 'Repeats until' } }, untilNever, untilButton)
  const repeatPanel = h('div', { class: 'composer-part' }, h('div', { class: 'kit-chips' }, ...repeats.map((r) => r.b)), untilRow, untilMonth.el)
  const repeat = part('Repeat', repeatPanel)

  const reminders = () => (draft.allDay ? DAY_REMINDERS : REMINDERS)
  const remindRow = h('div', { class: 'kit-chips' })
  const remind = part('Reminder', h('div', { class: 'composer-part' }, remindRow, h('p', { class: 'kit-fine' }, 'Reminders only come while Daymark is open.')))

  const place = h('input', { type: 'text', ariaLabel: 'Place', placeholder: 'Where is it?', maxLength: MAX_TITLE, autocomplete: 'off' })
  const notes = h('textarea', { ariaLabel: 'Notes', placeholder: 'Anything to remember', maxLength: MAX_NOTES, rows: 3 })
  const placeButton = part('Place', h('div', { class: 'composer-part' }, place))
  const notesButton = part('Notes', h('div', { class: 'composer-part' }, notes))
  place.addEventListener('input', () => show())
  notes.addEventListener('input', () => show())

  const google = h('button', { type: 'button', class: 'composer-google', attrs: { role: 'checkbox' } }, h('span', { class: 'composer-box' }, icon('tick')), h('span', {}, 'Also add to Google Calendar', h('small', {}, 'Opens in your browser, filled in. Save it there too.')))
  google.addEventListener('click', () => { google.ariaChecked = String(google.ariaChecked !== 'true') })

  // ---- saving and removing ---------------------------------------------------------
  const note = noteLine()
  const save = h('button', { type: 'submit', class: 'kit-primary' }, 'Save')
  const remove = h('button', { type: 'button', class: 'kit-plain composer-delete', onclick: () => ask(true) }, 'Delete')
  const question = h('p', {}, '')
  const onlyThis = chip('Only this day', () => gone(clicked))
  const everyOne = chip('', () => gone())
  const keep = chip('Keep it', () => { ask(false); remove.focus() })
  const asking = h('div', { class: 'composer-ask', attrs: { role: 'group', 'aria-label': 'Delete' } }, question, h('div', { class: 'kit-chips' }, onlyThis, everyOne, keep))
  const foot = h('div', { class: 'composer-foot' }, remove, save)
  function ask(on: boolean): void {
    const series = changing?.repeat !== 'none' && clicked !== undefined
    question.textContent = series ? 'This event repeats. Delete which?' : 'Delete this event?'
    onlyThis.hidden = !series
    everyOne.textContent = series ? 'All of them' : 'Delete'
    asking.hidden = !on
    foot.hidden = on
    if (!on) return
    surface([asking])
    keep.focus()
  }
  function gone(only?: DayKey): void {
    host.removeEvent(changing!.id, only)
    changing = null
    host.cue('untick')
    host.closePanel()
    host.say(only ? `Deleted on ${formatDate(only)}. The others stay.` : 'Deleted.')
  }

  const body = h('div', { class: 'composer-body kit-scroll' },
    seriesNote, days, month.el,
    h('div', { class: 'kit-chips', attrs: { role: 'group', 'aria-label': 'Time' } }, timed, allDay, lengthRow), range.el,
    h('div', { class: 'kit-chips composer-more' }, colorRow, repeat, remind, placeButton, notesButton),
    ...parts.map((p) => p.panel), google)
  const form = h('form', { class: 'kit composer', noValidate: true }, h('div', { class: 'composer-head' }, title, close), body, note.el, asking, foot)
  root.append(form)

  form.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit() }
  })
  title.addEventListener('input', () => { if (note.el.textContent) note.say('') })
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    const name = title.value.trim()
    if (!name) {
      note.say('Give it a title first.', true)
      return title.focus()
    }
    const { allDay: whole, start, end, ...rest } = draft
    const times = { start: whole ? null : start, end: whole ? null : end }
    host.saveEvent({
      ...(changing ? { id: changing.id } : {}), ...rest, ...times, title: name,
      lastDay: whole ? draft.lastDay : draft.day, place: place.value, notes: notes.value,
    })
    if (!google.hidden && google.ariaChecked === 'true') host.newEvent({ title: name, day: draft.day, ...times })
    host.cue('done')
    host.closePanel()
    host.say(`Saved: ${dayText(draft.day)}, ${whole ? 'all day' : formatRange(start, end)}.`)
  })

  // ---- showing ---------------------------------------------------------------------
  const dayText = (day: DayKey) => {
    const away = compareDays(day, host.today())
    return away === 0 || away === 1 ? dayName(day, host.today()) : `${formatWeekdayShort(day)} ${formatDate(day)}`
  }

  function show(): void {
    const today = host.today()
    const near = Array.from({ length: DAY_CHIPS }, (_, i) => addDays(today, i))
    const isNear = near.includes(draft.day)
    // The same buttons stay, so the keyboard focus does too.
    if (days.dataset.today !== today) {
      days.dataset.today = today
      days.replaceChildren(...near.map((day, i) => {
        const b = chip(i < 2 ? dayName(day, today) : `${formatWeekdayShort(day)} ${Number(day.slice(8))}`, () => { toggleMonth(false); setDay(day) })
        b.dataset.day = day
        return b
      }), otherDay)
    }
    for (const b of days.querySelectorAll<HTMLElement>('[data-day]')) press(b, b.dataset.day === draft.day)
    otherDay.textContent = isNear ? 'Another day' : dayText(draft.day)
    otherDay.classList.toggle('kit-set', !isNear)

    press(timed, !draft.allDay)
    press(allDay, draft.allDay)
    range.el.hidden = draft.allDay
    lengthRow.hidden = !draft.allDay
    const count = compareDays(draft.lastDay, draft.day) + 1
    lengthText.textContent = count === 1 ? '1 day' : `${count} days, to ${formatDate(draft.lastDay)}`

    for (const { color, b } of colors) {
      b.ariaChecked = String(color === draft.color)
      b.tabIndex = color === draft.color ? 0 : -1
    }
    for (const r of repeats) press(r.b, r.value === draft.repeat)
    const again = draft.repeat !== 'none'
    untilRow.hidden = !again
    if (!again) untilMonth.el.hidden = true
    press(untilNever, draft.until === null)
    press(untilButton, draft.until !== null)
    untilButton.textContent = draft.until ? `Until ${formatDate(draft.until)}` : 'Until a day'
    say(repeat, again ? REPEATS.find(([v]) => v === draft.repeat)![1] : 'Repeat', again)

    const offered = reminders()
    const known = offered.some(([m]) => m === draft.remind)
    const kind = String(draft.allDay)
    if (remindRow.dataset.kind !== kind) {
      remindRow.dataset.kind = kind
      remindRow.replaceChildren(...offered.map(([minutes, label]) => {
        const b = chip(label, () => { draft.remind = minutes; show() })
        b.dataset.minutes = String(minutes)
        return b
      }))
    }
    for (const b of remindRow.querySelectorAll<HTMLElement>('button')) press(b, b.dataset.minutes === String(draft.remind))
    say(remind, draft.remind === null ? 'Reminder' : known ? offered.find(([m]) => m === draft.remind)![1] : `${draft.remind} min before`, draft.remind !== null)
    say(placeButton, 'Place', place.value.trim() !== '')
    say(notesButton, 'Notes', notes.value.trim() !== '')
    // Google's page takes one simple event, so nothing is offered that would arrive wrong.
    google.hidden = changing !== null || again || (draft.allDay && count > 1)
  }
  function say(button: HTMLElement, text: string, set: boolean): void {
    if (button.textContent !== text) button.textContent = text
    button.classList.toggle('kit-set', set)
  }

  return {
    open(event, on) {
      changing = event.id === undefined ? null : host.events().items.find((e) => e.id === event.id) ?? null
      clicked = on
      const from: Partial<OwnEvent> = changing ?? event
      const today = host.today()
      const day = from.day ?? host.selected()
      const start = from.start ?? firstGuess(day, today, new Date())
      draft = {
        day, start, end: from.end ?? timeOf(minutesOf(start) + 60), allDay: from.start === null,
        lastDay: from.lastDay && compareDays(from.lastDay, day) > 0 ? from.lastDay : day,
        repeat: from.repeat ?? 'none', until: from.until ?? null, color: from.color ?? 'blue', remind: from.remind ?? null,
      }
      title.value = from.title ?? ''
      place.value = from.place ?? ''
      notes.value = from.notes ?? ''
      google.ariaChecked = 'false'
      note.say('')
      range.set(draft.start, draft.end)
      toggleMonth(false)
      untilMonth.el.hidden = true
      for (const p of parts) unfold(p, false)
      remove.hidden = changing === null
      seriesNote.hidden = changing === null || changing.repeat === 'none'
      ask(false)
      show()
      host.openPanel(root, title)
      body.scrollTop = 0
      if (changing) title.setSelectionRange(title.value.length, title.value.length)
    },
    refresh(change) {
      if (!draft) return
      if (change === 'day') show()
      // Removed somewhere else while it is open here.
      if (change === 'events' && changing && !root.hidden && !host.events().items.some((e) => e.id === changing!.id)) {
        changing = null
        host.closePanel()
      }
    },
  }
}

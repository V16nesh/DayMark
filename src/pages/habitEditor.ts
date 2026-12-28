import { addDays } from '../core/calendar'
import { formatWeekday, formatWeekdayShort } from '../core/format'
import { addHabit, editHabit, HABIT_ICONS, MAX_NAME_LENGTH, removeHabit } from '../core/habits'
import type { Host } from '../shared/host'
import type { Habit, HabitIcon } from '../shared/types'
import { h, icon, noteLine } from '../widgets/kit/dom'
import { surface } from '../widgets/kit/motion'
import { habitArt, habitArtName } from '../widgets/habitArt'

/** Monday first. 5 January 2026 was a Monday. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0].map((weekday, i) => {
  const day = addDays('2026-01-05', i)
  return { weekday, short: formatWeekdayShort(day), name: formatWeekday(day) }
})

export function daysText(days: number[] | undefined): string {
  if (!days) return 'Every day'
  const key = days.join('')
  if (key === '12345') return 'Monday to Friday'
  if (key === '06') return 'Weekends'
  return WEEK.filter((d) => days.includes(d.weekday)).map((d) => d.short).join(', ')
}

/** The window for a new habit, or for changing one. `done` gets the id of what was saved, or null after removing. */
export function habitEditor(host: Host, done: (id: string | null) => void) {
  let current: Habit | null = null
  let chosen: HabitIcon | undefined
  let days = new Set<number>()

  const name = h('input', { type: 'text', class: 'habitedit-name', ariaLabel: 'Name', placeholder: 'What would you like to do?', maxLength: MAX_NAME_LENGTH, autocomplete: 'off' })
  const close = h('button', { type: 'button', class: 'kit-quiet', ariaLabel: 'Close', title: 'Close', onclick: () => host.closePanel() }, icon('remove'))
  const icons = HABIT_ICONS.map((value) => {
    const b = h('button', { type: 'button', class: 'habitedit-icon', ariaLabel: habitArtName(value), title: habitArtName(value) }, habitArt(value))
    // A second tap takes the drawing away again.
    b.addEventListener('click', () => { chosen = chosen === value ? undefined : value; show() })
    return { value, b }
  })
  const dayButtons = WEEK.map(({ weekday, short, name: full }) => {
    const b = h('button', { type: 'button', class: 'kit-chip habitedit-day', ariaLabel: full }, short)
    b.addEventListener('click', () => {
      if (!days.delete(weekday)) days.add(weekday)
      show()
    })
    return { weekday, b }
  })
  const note = noteLine()
  const remove = h('button', { type: 'button', class: 'kit-plain habitedit-remove', onclick: () => ask(true) }, 'Remove')
  const foot = h('div', { class: 'habitedit-foot' }, remove, h('button', { type: 'submit', class: 'kit-primary' }, 'Save'))
  const keep = h('button', { type: 'button', class: 'kit-chip', onclick: () => { ask(false); remove.focus() } }, 'Keep it')
  const asking = h('div', { class: 'habitedit-ask' }, h('p', {}, 'Remove this habit? What you ticked so far is kept.'),
    h('div', { class: 'kit-chips' }, h('button', {
      type: 'button', class: 'kit-chip', onclick: () => {
        host.setHabits(removeHabit(host.habits(), current!.id, host.today()))
        host.cue('untick')
        host.closePanel()
        done(null)
      },
    }, 'Remove it'), keep))
  function ask(on: boolean): void {
    asking.hidden = !on
    foot.hidden = on
    if (!on) return
    surface([asking])
    keep.focus()
  }

  const form = h('form', { class: 'kit habitedit', noValidate: true },
    h('div', { class: 'habitedit-head' }, name, close),
    h('div', { class: 'habitedit-body kit-scroll' },
      h('div', { class: 'habitedit-icons', attrs: { role: 'group', 'aria-label': 'Drawing' } }, ...icons.map((i) => i.b)),
      h('p', { class: 'kit-fine' }, 'Counts on these days. A day off never breaks a streak.'),
      h('div', { class: 'kit-chips', attrs: { role: 'group', 'aria-label': 'Days' } }, ...dayButtons.map((d) => d.b))),
    note.el, asking, foot)
  const el = h('section', { class: 'habitedit-window', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Habit' } }, form)
  el.hidden = true

  function show(): void {
    for (const { value, b } of icons) b.ariaPressed = String(value === chosen)
    for (const { weekday, b } of dayButtons) b.ariaPressed = String(days.has(weekday))
  }
  name.addEventListener('input', () => { if (note.el.textContent) note.say('') })
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    if (!name.value.trim()) {
      note.say('Give it a name first.', true)
      return name.focus()
    }
    if (days.size === 0) return note.say('Pick at least one day.', true)
    const look = { icon: chosen, days: [...days] }
    const before = host.habits()
    const next = current ? editHabit(before, current.id, name.value, look, host.today()) : addHabit(before, name.value, host.today(), look)
    host.setHabits(next)
    host.cue('tap')
    host.closePanel()
    done(current?.id ?? next.habits.at(-1)?.id ?? null)
  })

  return {
    el,
    open(habit: Habit | null) {
      current = habit
      chosen = habit?.icon
      days = new Set(habit?.days ?? [0, 1, 2, 3, 4, 5, 6])
      name.value = habit?.name ?? ''
      remove.hidden = habit === null
      note.say('')
      ask(false)
      show()
      host.openPanel(el, name)
    },
  }
}

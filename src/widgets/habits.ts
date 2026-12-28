import './kit/kit.css'
import './habits.css'
import { addDays, compareDays } from '../core/calendar'
import { formatDate } from '../core/format'
import {
  activeHabits, addHabit, marksFor, MAX_HABITS, MAX_NAME_LENGTH, removeHabit, renameHabit, toggleHabit,
} from '../core/habits'
import type { CreateWidget } from '../shared/host'
import type { HabitMark } from '../shared/types'
import { arrange, confirmButton, editable, h, icon } from './kit/dom'
import { leave, press, surface } from './kit/motion'

const DAYS = 35

interface Row { el: HTMLElement; update(mark: HabitMark): void }

/** Ticks for the selected day, or for today when that day has not come yet. */
export const create: CreateWidget = (root, host) => {
  const day = () => (compareDays(host.selected(), host.today()) > 0 ? host.today() : host.selected())

  const count = h('span', { class: 'kit-aside habits-count', attrs: { role: 'status' } })
  const headline = h('p', { class: 'habits-headline kit-headline' }, 'Small things, every day')
  const emptyText = h('p')
  const empty = h('div', { class: 'habits-empty' }, headline, emptyText)
  const list = h('ul', { class: 'habits-tiles' })
  const name = h('input', { type: 'text', ariaLabel: 'New habit', placeholder: 'New habit', maxLength: MAX_NAME_LENGTH, autocomplete: 'off' })
  const form = h('form', { class: 'habits-form' }, name, h('button', { type: 'submit', class: 'kit-primary' }, 'Add'))
  const plus = h('button', { type: 'button', class: 'habits-plus' }, icon('add'), 'Add a habit')
  const add = h('li', { class: 'habits-tile habits-new' }, plus, form)
  root.append(h('div', { class: 'kit habits-kit' },
    h('div', { class: 'kit-head' }, h('h2', { class: 'kit-title' }, h('button', { type: 'button', class: 'kit-open', title: 'Open the habit tracker', onclick: () => host.go('habits') }, 'Habits')), count), empty, list))
  form.hidden = true

  const typing = (on: boolean) => {
    form.hidden = !on
    plus.hidden = on
  }
  plus.addEventListener('click', () => {
    typing(true)
    surface([form])
    name.focus()
  })
  // Half-typed text keeps the field open; an empty one folds back into the plus.
  form.addEventListener('focusout', (e) => {
    if (!name.value.trim() && !form.contains(e.relatedTarget as Node | null)) typing(false)
  })
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    e.stopPropagation()
    name.value = ''
    typing(false)
    plus.focus()
  })

  // Many habits run off the side of the strip, and a mouse wheel should reach them.
  list.addEventListener('wheel', (e) => {
    if (list.scrollWidth <= list.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
    e.preventDefault()
    list.scrollLeft += e.deltaY
  }, { passive: false })

  const rows = new Map<string, Row>()

  form.addEventListener('submit', (e) => {
    e.preventDefault()
    const before = new Set(rows.keys())
    const next = addHabit(host.habits(), name.value, host.today())
    if (next === host.habits()) return
    // A new habit starts today, so look at today to see it.
    if (day() !== host.today()) host.select(host.today())
    host.setHabits(next)
    name.value = ''
    host.cue('tap')
    refresh()
    for (const [id, row] of rows) {
      if (before.has(id)) continue
      row.el.scrollIntoView({ block: 'nearest' })
      surface([row.el])
    }
    typing(false)
    // The plus goes away when there is no room for more, and would take the keyboard focus with it.
    if (add.isConnected) plus.focus()
    else list.querySelector<HTMLElement>('li:last-child .habits-tick')?.focus()
  })

  function makeRow(id: string): Row {
    const disc = h('span', { class: 'habits-disc' }, icon('tick'))
    const tick = h('button', { type: 'button', class: 'habits-tick', attrs: { role: 'checkbox' } }, disc)
    const label = h('button', { type: 'button', class: 'habits-name' })
    const field = h('input', { type: 'text', class: 'habits-rename', ariaLabel: 'New name', maxLength: MAX_NAME_LENGTH })
    const streak = h('span', { class: 'habits-streak' })
    const marks = Array.from({ length: DAYS }, () => h('i'))
    const weeks = h('div', { class: 'habits-weeks', attrs: { role: 'img' } }, ...marks)
    const slot = h('span', { class: 'habits-slot' })
    const row = h('li', { class: 'habits-tile' }, h('span', { class: 'habits-veil' }),
      h('div', { class: 'habits-body' }, tick, h('div', { class: 'habits-label' }, label, field), streak, weeks), slot)
    let current: HabitMark

    editable(label, field, () => current.name, (text) => {
      host.setHabits(renameHabit(host.habits(), id, text))
      refresh()
    })
    tick.addEventListener('click', () => {
      host.setHabits(toggleHabit(host.habits(), id, day()))
      refresh()
      if (!current.done) return host.cue('untick')
      const all = marksFor(host.habits(), day()).every((m) => m.done)
      host.cue(all ? 'done' : 'tick')
      host.sparks(disc, all ? 60 : 18)
      press(disc)
    })
    const remove = () => {
      const next = [row.nextElementSibling, row.previousElementSibling]
        .map((el) => el?.querySelector<HTMLElement>('.habits-tick')).find(Boolean)
      row.inert = true
      leave(row, () => {
        host.setHabits(removeHabit(host.habits(), id, host.today()))
        refresh()
        // On an earlier day the habit is still part of that day's history.
        row.inert = false
        ;(next ?? (form.hidden ? plus : name)).focus()
      })
    }

    return {
      el: row,
      update(mark) {
        if (current?.name !== mark.name) {
          label.textContent = label.title = mark.name
          label.ariaLabel = `Rename ${mark.name}`
          tick.ariaLabel = mark.name
          slot.replaceChildren(confirmButton(`Remove ${mark.name}`, 'Remove?', remove))
        }
        current = mark
        tick.ariaChecked = String(mark.done)
        row.classList.toggle('habits-done', mark.done)
        streak.textContent = mark.streak === 1 ? '1 day' : `${mark.streak} days`
        streak.hidden = mark.streak === 0
        const { habits, done } = host.habits()
        const habit = habits.find((x) => x.id === id)
        slot.hidden = habit?.until !== null
        let total = 0
        marks.forEach((m, i) => {
          const d = addDays(host.today(), i - DAYS + 1)
          const isDone = done[d]?.includes(id) ?? false
          if (isDone) total++
          m.className = isDone ? 'habits-marked' : habit && compareDays(d, habit.since) < 0 ? 'habits-before' : ''
          m.classList.toggle('habits-here', d === day())
        })
        weeks.ariaLabel = `Done on ${total} of the last ${DAYS} days`
      },
    }
  }

  function refresh(): void {
    const marks = marksFor(host.habits(), day())
    for (const id of [...rows.keys()]) if (!marks.some((m) => m.id === id)) rows.delete(id)
    for (const mark of marks) {
      if (!rows.has(mark.id)) rows.set(mark.id, makeRow(mark.id))
      rows.get(mark.id)!.update(mark)
    }
    const active = activeHabits(host.habits()).length
    arrange(list, [...marks.map((m) => rows.get(m.id)!.el), ...(active < MAX_HABITS ? [add] : [])])

    const none = marks.length === 0
    empty.hidden = !none
    headline.hidden = active > 0
    emptyText.textContent = active > 0 ? 'Nothing to tick on this day.' : 'Tick them here or on the timeline.'
    const done = marks.filter((m) => m.done).length
    const all = !none && done === marks.length
    const when = day() === host.today() ? '' : `, ${formatDate(day())}`
    const text = none ? '' : `${all ? 'All done' : `${done} of ${marks.length}`}${when}`
    if (count.textContent !== text) count.textContent = text
  }

  refresh()
  surface([empty, ...list.children], 80, 50)
  return {
    refresh(change) {
      if (change === 'day' || change === 'habits' || change === 'selected') refresh()
    },
  }
}

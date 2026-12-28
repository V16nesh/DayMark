import '../widgets/kit/kit.css'
import './habits.css'
import { addDays, compareDays, weekdayOf } from '../core/calendar'
import { formatDate, formatMonth, formatWeekday, formatWeekdayShort } from '../core/format'
import {
  activeHabits, addHabit, bestStreak, countDone, countsOn, isDone, isShown, marksFor, MAX_HABITS, streakOn, toggleHabit,
} from '../core/habits'
import type { CreateWidget } from '../shared/host'
import type { DayKey, Habit, HabitIcon } from '../shared/types'
import { habitArt } from '../widgets/habitArt'
import { h, icon } from '../widgets/kit/dom'
import { press, surface } from '../widgets/kit/motion'
import { daysText, habitEditor } from './habitEditor'

const WEEKS_SHOWN = 26
const IDEAS: { name: string; icon: HabitIcon; days?: number[] }[] = [
  { name: 'Drink enough water', icon: 'water' }, { name: 'Read ten pages', icon: 'book' }, { name: 'Go for a walk', icon: 'walk' },
  { name: 'Stretch', icon: 'stretch' }, { name: 'Work out', icon: 'dumbbell', days: [1, 3, 5] }, { name: 'Sit still for five minutes', icon: 'leaf' },
  { name: 'In bed by eleven', icon: 'moon' }, { name: 'No phone in bed', icon: 'phone' }, { name: 'Eat some fruit', icon: 'apple' },
  { name: 'Write three lines', icon: 'pen' }, { name: 'Practise music', icon: 'music' }, { name: 'Tidy for ten minutes', icon: 'home' },
  { name: 'Spend nothing', icon: 'coin', days: [1, 2, 3, 4, 5] }, { name: 'Call someone I like', icon: 'heart', days: [0] },
]
const monday = (day: DayKey): DayKey => addDays(day, -((weekdayOf(day) + 6) % 7))
const daysWord = (n: number) => (n === 1 ? 'day' : 'days')

/** The whole habit tracker: a week to tick, the months behind it, and ideas for more. */
export const create: CreateWidget = (root, host) => {
  /** Monday of the week on show. */
  let week = monday(host.today())
  let today = host.today()
  /** The habit in the big card, or null for all together. */
  let chosen: string | null = null

  const editor = habitEditor(host, (id) => {
    chosen = id
    paint()
    if (id) surface([...list.querySelectorAll(`[data-row="${id}"]`)])
  })
  // Beside the page, not in it: the page goes quiet while a window is open.
  document.body.append(editor.el)

  const count = h('span', { class: 'kit-aside habitpage-count', attrs: { role: 'status' } })
  const add = h('button', { type: 'button', class: 'kit-primary', onclick: () => editor.open(null) }, 'New habit')

  // ---- the week ------------------------------------------------------------------
  const range = h('h2', { class: 'kit-title', attrs: { 'aria-live': 'polite' } })
  const home = h('button', { type: 'button', class: 'kit-plain', onclick: () => turn(0) }, 'This week')
  const back = h('button', { type: 'button', class: 'kit-quiet habitpage-back', ariaLabel: 'Previous week', onclick: () => turn(-7) }, icon('next'))
  const on = h('button', { type: 'button', class: 'kit-quiet', ariaLabel: 'Next week', onclick: () => turn(7) }, icon('next'))
  const names = h('div', { class: 'habitpage-row habitpage-names', ariaHidden: 'true' })
  const list = h('ul', { class: 'habitpage-list' })
  const weekCard = h('section', { class: 'glass habitpage-card habitpage-week', ariaLabel: 'Week' }, h('div', { class: 'kit-head' }, range, home, back, on), names, list)
  const empty = h('section', { class: 'glass habitpage-card habitpage-empty' },
    h('p', { class: 'kit-headline' }, 'Small things, every day'), h('p', {}, 'Tap an idea to start with it, or make your own.'))

  function turn(by: number): void {
    week = by === 0 ? monday(today) : addDays(week, by)
    paint()
    surface([names, ...list.children], 0, 20)
  }

  // ---- the months ------------------------------------------------------------------
  const art = h('span', { class: 'habitpage-art' })
  const title = h('h2', { class: 'kit-headline' })
  const rhythm = h('p', { class: 'kit-fine' })
  const all = h('button', { type: 'button', class: 'kit-plain', onclick: () => choose(null) }, 'All habits')
  const edit = h('button', { type: 'button', class: 'kit-chip', onclick: () => {
    const habit = host.habits().habits.find((x) => x.id === chosen)
    if (habit) editor.open(habit)
  } }, 'Edit')
  const numbers = h('dl', { class: 'habitpage-numbers' })
  const months = h('div', { class: 'habitpage-months', ariaHidden: 'true' })
  const map = h('div', { class: 'habitpage-map', attrs: { role: 'img' } })
  const detail = h('section', { class: 'glass habitpage-card habitpage-detail', ariaLabel: 'Months' },
    h('div', { class: 'habitpage-about' }, art, h('div', { class: 'habitpage-title' }, title, rhythm), all, edit), numbers,
    h('div', { class: 'habitpage-heat' }, months, map))

  function choose(id: string | null): void {
    chosen = id
    paint()
    surface([title, rhythm, numbers, map], 0, 30)
  }

  // ---- ideas -----------------------------------------------------------------------
  const ideas = h('div', { class: 'kit-chips' })
  const ideaCard = h('section', { class: 'glass habitpage-card habitpage-ideas', ariaLabel: 'Ideas' }, h('h2', { class: 'kit-title' }, 'Ideas'), ideas)

  root.append(h('div', { class: 'kit habitpage' },
    h('header', { class: 'page-head' }, h('h1', {}, 'Habits'), count, add),
    h('div', { class: 'habitpage-grid' }, empty, weekCard, detail, ideaCard)))

  // ---- painting ----------------------------------------------------------------------
  function tick(habit: Habit, day: DayKey): void {
    host.setHabits(toggleHabit(host.habits(), habit.id, day))
    paint()
    const cell = list.querySelector<HTMLElement>(`[data-key="${habit.id}:${day}"]`)
    if (!isDone(host.habits(), habit.id, day)) return host.cue('untick')
    const complete = marksFor(host.habits(), day).every((m) => m.done)
    host.cue(complete ? 'done' : 'tick')
    if (!cell) return
    host.sparks(cell, complete ? 40 : 12)
    press(cell)
  }

  function row(habit: Habit, days: DayKey[]): HTMLElement {
    const data = host.habits()
    const open = days.filter((d) => isShown(habit, d) && compareDays(d, today) <= 0)
    const stop = open.includes(today) ? today : open.at(-1)
    const streak = streakOn(data, habit.id, today)
    const name = h('button', { type: 'button', class: 'habitpage-name', ariaPressed: String(chosen === habit.id), attrs: { 'data-key': habit.id }, onclick: () => choose(chosen === habit.id ? null : habit.id) },
      h('span', { class: 'habitpage-art' }, habitArt(habit.icon)),
      h('span', { class: 'habitpage-words' }, h('b', { title: habit.name }, habit.name), h('small', {}, daysText(habit.days))))
    const cells = days.map((day) => {
      const done = isDone(data, habit.id, day)
      const b = h('button', {
        type: 'button', class: `habitpage-tick${countsOn(habit, day) ? '' : ' habitpage-off'}`, disabled: !open.includes(day), tabIndex: day === stop ? 0 : -1,
        ariaLabel: `${habit.name}, ${formatWeekday(day)}, ${formatDate(day)}${countsOn(habit, day) ? '' : ', day off'}`, ariaChecked: String(done), attrs: { role: 'checkbox', 'data-key': `${habit.id}:${day}` },
        onclick: () => tick(habit, day),
      }, icon('tick'))
      return b
    })
    return h('li', { class: 'habitpage-row', attrs: { 'data-row': habit.id } }, name, ...cells,
      h('span', { class: 'habitpage-streak' }, streak ? `${streak} ${daysWord(streak)}` : ''))
  }
  list.addEventListener('keydown', (e) => {
    const move = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key]
    const from = (e.target as HTMLElement).closest<HTMLElement>('.habitpage-tick')
    if (!move || !from) return
    e.preventDefault()
    const rows = [...list.children].map((r) => [...r.querySelectorAll<HTMLButtonElement>('.habitpage-tick')])
    let y = rows.findIndex((r) => r.includes(from as HTMLButtonElement))
    let x = rows[y].indexOf(from as HTMLButtonElement)
    // Steps over the days that cannot be ticked.
    do { y += move[0]; x += move[1] } while (rows[y]?.[x]?.disabled)
    rows[y]?.[x]?.focus()
  })

  function paintWeek(): void {
    const days = Array.from({ length: 7 }, (_, i) => addDays(week, i))
    const [a, b] = [days[0], days[6]]
    const current = week === monday(today)
    range.textContent = current ? 'This week' : `${formatDate(a)} – ${formatDate(b)}`
    home.hidden = current
    on.disabled = current
    names.replaceChildren(h('span'), ...days.map((d) => h('span', { class: d === today ? 'habitpage-today' : '' }, formatWeekdayShort(d), h('b', {}, String(Number(d.slice(8)))))), h('span', {}, ''))
    const shown = host.habits().habits.filter((x) => days.some((d) => isShown(x, d)) && (x.until === null || compareDays(week, monday(today)) < 0))
    back.disabled = !host.habits().habits.some((x) => compareDays(x.since, week) < 0)
    const key = list.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : undefined
    list.replaceChildren(...shown.map((x) => row(x, days)))
    if (key) list.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus({ preventScroll: true })
  }

  function paintMonths(): void {
    const data = host.habits()
    const active = activeHabits(data)
    const habit = active.find((x) => x.id === chosen) ?? null
    if (!habit) chosen = null
    all.hidden = edit.hidden = habit === null
    art.hidden = habit === null
    art.replaceChildren(habitArt(habit?.icon))
    title.textContent = habit?.name ?? 'All habits'
    rhythm.textContent = habit ? `${daysText(habit.days)}, since ${formatDate(habit.since)}` : 'Everything together'

    const part = (habit ? [habit] : active).map((x) => countDone(data, x.id, today)).reduce((s, c) => ({ done: s.done + c.done, of: s.of + c.of }), { done: 0, of: 0 })
    const share = part.of ? `${Math.round((part.done / part.of) * 100)}%` : '–'
    const most = (read: (x: Habit) => number) => Math.max(0, ...active.map(read))
    const now = habit ? streakOn(data, habit.id, today) : most((x) => streakOn(data, x.id, today))
    const best = habit ? bestStreak(data, habit.id, today) : most((x) => bestStreak(data, x.id, today))
    const number = (value: string, unit: string, label: string) => h('div', {}, h('dt', {}, label), h('dd', {}, value, unit ? h('small', {}, ` ${unit}`) : null))
    numbers.replaceChildren(
      number(String(now), daysWord(now), habit ? 'Streak' : 'Longest streak now'),
      number(String(best), daysWord(best), 'Best ever'),
      number(share, '', 'Last 30 days'))

    const first = addDays(monday(today), -7 * (WEEKS_SHOWN - 1))
    const marks: HTMLElement[] = []
    let full = 0
    months.replaceChildren()
    for (let i = 0; i < WEEKS_SHOWN * 7; i++) {
      const day = addDays(first, i)
      // A name where a month begins, unless it would hang over the edge.
      if (i % 7 === 0 && Number(day.slice(8)) <= 7 && i / 7 < WEEKS_SHOWN - 1) {
        const label = h('span', {}, formatMonth(Number(day.slice(5, 7))).slice(0, 3))
        label.style.gridColumnStart = String(i / 7 + 1)
        months.append(label)
      }
      const cell = h('i')
      if (compareDays(day, today) > 0) cell.className = 'habitpage-ahead'
      else {
        const due = (habit ? [habit] : data.habits).filter((x) => isShown(x, day) && (countsOn(x, day) || isDone(data, x.id, day)))
        const done = due.filter((x) => isDone(data, x.id, day)).length
        if (due.length && done === due.length) full++
        cell.style.opacity = due.length === 0 ? '0.07' : done === 0 ? '0.17' : String(0.35 + 0.65 * (done / due.length))
        cell.title = due.length === 0 ? formatDate(day) : habit ? `${formatDate(day)}: ${done ? 'done' : 'not done'}` : `${formatDate(day)}: ${done} of ${due.length}`
        if (day === today) cell.className = 'habitpage-now'
      }
      marks.push(cell)
    }
    map.replaceChildren(...marks)
    map.ariaLabel = `The last ${WEEKS_SHOWN} weeks: ${habit ? 'done' : 'everything done'} on ${full} ${daysWord(full)}`
  }

  function paint(): void {
    const active = activeHabits(host.habits())
    const none = active.length === 0
    const marks = marksFor(host.habits(), today)
    count.textContent = none ? '' : marks.length === 0 ? 'A day off' : marks.every((m) => m.done) ? 'All done today' : `${marks.filter((m) => m.done).length} of ${marks.length} today`
    empty.hidden = !none
    weekCard.hidden = detail.hidden = none
    if (!none) {
      paintWeek()
      paintMonths()
    }
    const room = active.length < MAX_HABITS
    add.hidden = !room
    const taken = new Set(active.map((x) => x.name.toLowerCase()))
    const left = IDEAS.filter((i) => !taken.has(i.name.toLowerCase()))
    ideaCard.hidden = !room || left.length === 0
    const names = left.map((i) => i.name).join()
    if (ideas.dataset.names === names) return
    ideas.dataset.names = names
    ideas.replaceChildren(...left.map((idea) => h('button', { type: 'button', class: 'kit-chip habitpage-idea', onclick: () => {
      host.setHabits(addHabit(host.habits(), idea.name, today, idea))
      host.cue('tap')
      week = monday(today)
      paint()
      const id = activeHabits(host.habits()).at(-1)!.id
      surface([...list.querySelectorAll(`[data-row="${id}"]`)])
      ;(ideas.querySelector<HTMLElement>('button') ?? add).focus({ preventScroll: true })
    } }, habitArt(idea.icon), idea.name)))
  }

  const shown = () => host.page() === 'habits'
  if (shown()) paint()
  return {
    refresh(change) {
      // Out of sight it does nothing; coming into view paints everything.
      if (!shown() || !['page', 'habits', 'day'].includes(change)) return
      if (host.today() !== today || change === 'page') {
        const followed = week === monday(today)
        today = host.today()
        if (followed || change === 'page') week = monday(today)
      }
      if (change === 'page') chosen = null
      paint()
    },
  }
}

import { addDays } from '../core/calendar'
import {
  activeDays, addWorkout, changeWorkout, GOAL_RANGE, KINDS, kindTotals, MAX_MINUTES, MAX_NOTE_LENGTH, newestFirst,
  removeWorkout, setWeeklyMinutes, weekDays, weekTotals,
} from '../core/fitness'
import { formatDate, formatWeekday } from '../core/format'
import type { CreateWidget } from '../shared/host'
import type { DayKey, Workout, WorkoutKind } from '../shared/types'
import { confirmButton, h } from '../widgets/kit/dom'
import { leave, press, surface } from '../widgets/kit/motion'
import { art, bars, button, card, choices, dayName, fill, PEN, stepper, sums, type Row } from './log'
import './fitness.css'

const LOOKS: Record<WorkoutKind, [label: string, drawing: string]> = {
  walk: ['Walk', '<circle cx="13" cy="4.500" r="1.800"/><path d="M12.500 9 10.500 14l3 2.500 1 4.500M10.500 14 8 20.500M12.500 9l2.500 3 2.500.500M12.500 9 9 10.500 8 13.500"/>'],
  run: ['Run', '<circle cx="15.500" cy="4.500" r="1.800"/><path d="m13.500 8.500-3 5 4 2.500-1.500 5M10.500 13.500 8.500 17h-4M13.500 8.500l-4-.500L7 10.500M13.500 8.500 16 12h3"/>'],
  ride: ['Ride', '<circle cx="6" cy="16" r="3.700"/><circle cx="18" cy="16" r="3.700"/><path d="m6 16 3.500-7h6L18 16M9.500 9l4 7H6M13.500 16l2-7-1-2.500H17M8 6.500h3"/>'],
  strength: ['Strength', '<path d="M8 12h8M5.500 7.500v9M8 6v12M16 6v12M18.500 7.500v9M3 10.500v3M21 10.500v3"/>'],
  yoga: ['Yoga', '<circle cx="12" cy="5" r="1.800"/><path d="M12 9v5M12 9.500 6 13M12 9.500l6 3.500M12 14c-3 0-6 1.500-7.500 5h15C18 15.500 15 14 12 14z"/>'],
  swim: ['Swim', '<circle cx="17.500" cy="8.500" r="1.800"/><path d="M3 16.500c2 0 2-1.500 4.500-1.500S10 16.500 12 16.500s2-1.500 4.500-1.500 2.500 1.500 4.500 1.500M3 20.500c2 0 2-1.500 4.500-1.500s2.500 1.500 4.500 1.500 2-1.500 4.500-1.500 2.500 1.500 4.500 1.500M5 12.500 10.500 9 8 5.500M10.500 9l4 3.500"/>'],
  sport: ['Sport', '<circle cx="12" cy="12" r="8.500"/><path d="M12 3.500v17M3.500 12h17M6 6c3 3 3 9 0 12M18 6c-3 3-3 9 0 12"/>'],
  other: ['Other', '<path d="M12 4.500v15M5.500 8.200l13 7.600M18.500 8.200l-13 7.600"/>'],
}
const EFFORTS = ['Easy', 'Medium', 'Hard'] as const
const LENGTHS = [10, 15, 20, 30, 45, 60, 90]
const WEEKS = 12
const FIRST_ROWS = 8

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export const create: CreateWidget = (root, host) => {
  // ---- logging one ---------------------------------------------------------------
  const fresh = () => {
    const last = newestFirst(host.fitness())[0]
    return { id: null as string | null, kind: last?.kind ?? 'walk', minutes: last?.minutes ?? 30, effort: last?.effort ?? 2, day: null as DayKey | null }
  }
  /** `day` is null for today, so it stays today past midnight. */
  let form = fresh()
  const formDay = () => form.day ?? host.today()

  const kinds = choices('What did you do?', KINDS.map((k) => ({ value: k, label: LOOKS[k][0], drawing: LOOKS[k][1] })), (kind) => {
    // The same kind usually takes about as long as last time.
    const last = form.id ? undefined : newestFirst(host.fitness()).find((w) => w.kind === kind)
    form = { ...form, kind, minutes: last?.minutes ?? form.minutes, effort: last?.effort ?? form.effort }
    showForm()
  })
  kinds.el.classList.add('log-tiles')
  const lengths = choices('Minutes', LENGTHS.map((n) => ({ value: n, label: String(n), name: `${n} minutes` })), (minutes) => { form.minutes = minutes; showForm() })
  const fine = stepper('5 minutes less', '5 minutes more', (d) => {
    const next = d > 0 ? Math.floor(form.minutes / 5) * 5 + 5 : Math.ceil(form.minutes / 5) * 5 - 5
    form.minutes = Math.min(MAX_MINUTES, Math.max(5, next))
    showForm()
  })
  const efforts = choices('Effort', EFFORTS.map((label, i) => ({ value: (i + 1) as Workout['effort'], label })), (effort) => { form.effort = effort; showForm() })
  const when = stepper('One day earlier', 'One day later', (d) => {
    if (d > 0 && formDay() >= host.today()) return
    const day = addDays(formDay(), d)
    form.day = day === host.today() ? null : day
    showForm()
  }, true)
  const note = h('input', { type: 'text', placeholder: 'Note, if you like', ariaLabel: 'Note', maxLength: MAX_NOTE_LENGTH, autocomplete: 'off' })
  const submit = h('button', { type: 'submit', class: 'log-action' })
  const cancel = button('Cancel', 'log-second', () => { stopChanging(); submit.focus() })
  const field = (label: string, ...children: Element[]) => h('div', { class: 'fit-field' }, h('span', { class: 'log-label' }, label), h('div', { class: 'log-line' }, ...children))
  const entry = h('form', { class: 'fit-form' }, kinds.el, field('Minutes', lengths.el, fine.el),
    h('div', { class: 'fit-pair' }, field('Effort', efforts.el), field('Day', when.el)),
    h('div', { class: 'fit-last' }, note, cancel, submit))
  const logCard = card('fit-log', 'What did you do?', null, entry)
  const logTitle = logCard.querySelector('h2')!

  function showForm(): void {
    kinds.mark(form.kind)
    lengths.mark(form.minutes)
    fine.show(`${form.minutes} min`, form.minutes > 5, form.minutes < MAX_MINUTES)
    efforts.mark(form.effort)
    when.show(dayName(formDay(), host.today()), true, formDay() < host.today())
    logTitle.textContent = form.id ? 'Change this workout' : 'What did you do?'
    submit.textContent = form.id ? 'Save' : `Add ${LOOKS[form.kind][0].toLowerCase()}, ${form.minutes} min`
    cancel.hidden = form.id === null
  }
  function stopChanging(): void {
    form = fresh()
    note.value = ''
    showForm()
  }

  entry.addEventListener('submit', (e) => {
    e.preventDefault()
    const { id, kind, minutes, effort } = form
    const workout = { kind, minutes, effort, day: formDay(), note: note.value }
    const before = host.fitness()
    const total = (data = host.fitness()) => weekDays(data, host.today()).reduce((sum, d) => sum + d.minutes, 0)
    const [had, goal] = [total(), before.weeklyMinutes]
    const next = id ? changeWorkout(before, id, workout) : addWorkout(before, workout)
    host.setFitness(next)
    const reached = had < goal && total() >= goal
    host.cue(reached ? 'done' : 'tick')
    if (reached) host.sparks(ring, 18)
    else press(submit)
    if (!id) surface([rows.get(next.workouts.at(-1)!.id)?.el].filter((el) => el !== undefined))
    stopChanging()
  })

  // ---- this week -----------------------------------------------------------------
  const ring = h('div', { class: 'fit-ring', attrs: { role: 'img' } })
  ring.innerHTML = '<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="53"/><circle class="fit-arc" cx="60" cy="60" r="53" pathLength="100" stroke-dasharray="100 100" stroke-dashoffset="100"/></svg>'
  const arc = ring.querySelector<SVGCircleElement>('.fit-arc')!
  const [done, of] = [h('b'), h('span')]
  ring.append(h('div', { ariaHidden: 'true' }, done, of))
  const days = bars(7)
  const streak = h('p', { class: 'log-aside' })
  const goal = stepper('Lower the weekly goal by 10 minutes', 'Raise the weekly goal by 10 minutes', (d) => {
    host.setFitness(setWeeklyMinutes(host.fitness(), host.fitness().weeklyMinutes + d * 10))
    host.cue('tap')
  })
  const weekCard = card('fit-week', 'This week', streak, h('div', { class: 'fit-now' }, ring, days.el),
    h('div', { class: 'log-line fit-goal' }, h('span', { class: 'log-label' }, 'Your goal for a week'), goal.el))

  function showWeek(): void {
    const [data, today] = [host.fitness(), host.today()]
    const week = weekDays(data, today)
    const minutes = week.reduce((sum, d) => sum + d.minutes, 0)
    done.textContent = String(minutes)
    of.textContent = minutes >= data.weeklyMinutes ? 'min, goal reached' : `of ${data.weeklyMinutes} min`
    ring.ariaLabel = `${minutes} of ${data.weeklyMinutes} minutes this week`
    arc.style.strokeDashoffset = String(100 - Math.min(1, minutes / data.weeklyMinutes) * 100)
    // With a round end, even nothing would leave a dot.
    arc.style.opacity = minutes ? '1' : '0'
    days.show(week.map((d) => ({ value: d.minutes, text: d.minutes ? String(d.minutes) : '', label: formatWeekday(d.day).slice(0, 2), now: d.day === today, later: d.day > today })),
      Math.max(45, ...week.map((d) => d.minutes)),
      `Minutes each day. ${week.filter((d) => d.day <= today).map((d) => `${formatWeekday(d.day)} ${d.minutes || 'none'}`).join(', ')}.`)
    const inARow = activeDays(data, today)
    streak.textContent = inARow > 1 ? `${inARow} days in a row` : ''
    goal.show(`${data.weeklyMinutes} min`, data.weeklyMinutes > GOAL_RANGE[0], data.weeklyMinutes < GOAL_RANGE[1])
  }

  // ---- by kind, and the last weeks -------------------------------------------------
  const kindList = h('ul', { class: 'log-sums' })
  const kindCard = card('fit-kind-card', 'This week by kind', null, kindList)
  const weekText = h('span', { class: 'log-aside' })
  let totals: ReturnType<typeof weekTotals> = []
  const sayWeek = (i: number | null) => {
    const week = totals[i ?? WEEKS - 1]
    if (week) weekText.textContent = `${i === null || i === WEEKS - 1 ? 'This week' : `Week of ${formatDate(week.monday)}`}, ${week.minutes} min`
  }
  const weeks = bars(WEEKS, sayWeek)
  const goalLine = h('i', { class: 'log-goal-line' }, h('span', {}, 'Goal'))
  const weeksCard = card('fit-weeks', 'The last 12 weeks', weekText, h('div', { class: 'log-plot' }, weeks.el, goalLine))

  function showTotals(): void {
    const [data, today] = [host.fitness(), host.today()]
    const byKind = kindTotals(data, today)
    kindList.replaceChildren(...sums(byKind.map(({ kind, minutes, count: n }) =>
      ({ drawing: LOOKS[kind][1], name: LOOKS[kind][0], value: minutes, text: `${minutes} min`, small: n > 1 ? ` in ${n}` : '' })), 'Nothing yet this week.'))
    totals = weekTotals(data, today, WEEKS)
    const most = Math.max(data.weeklyMinutes * 1.15, ...totals.map((w) => w.minutes))
    weeks.show(totals.map((w, i) => ({ value: w.minutes, text: '', label: i === WEEKS - 1 ? 'Now' : (WEEKS - 1 - i) % 4 === 0 ? formatDate(w.monday).replace(/\p{L}{4,}/u, (m) => m.slice(0, 3)) : '', now: i === WEEKS - 1 })), most,
      `Minutes each week, the goal is ${data.weeklyMinutes}. ${totals.map((w) => `${formatDate(w.monday)}: ${w.minutes}`).join(', ')}.`)
    goalLine.style.setProperty('--at', String(data.weeklyMinutes / most))
    sayWeek(null)
  }

  // ---- the list ------------------------------------------------------------------
  const rows = new Map<string, Row<Workout>>()
  const list = h('ul', { class: 'log-list' })
  const total = h('span', { class: 'log-aside' })
  let shown = FIRST_ROWS
  const older = button('Show older', 'log-second', () => { shown += 30; showList() })
  const listCard = card('log-list-card', 'Your workouts', total, list, older)

  function makeRow(id: string): Row<Workout> {
    const [drawing, title, about] = [h('span', { class: 'log-row-art' }), h('span', { class: 'log-row-title' }), h('span', { class: 'log-aside' })]
    const change = h('button', { type: 'button', class: 'kit-quiet', title: 'Change' }, art(PEN))
    let current: Workout
    change.addEventListener('click', () => {
      form = { id, kind: current.kind, minutes: current.minutes, effort: current.effort, day: current.day === host.today() ? null : current.day }
      note.value = current.note
      showForm()
      logCard.scrollIntoView({ block: 'nearest' })
      kinds.el.querySelector<HTMLElement>('[aria-pressed=true]')!.focus()
      host.cue('tap')
    })
    const remove = confirmButton('Remove workout', 'Remove?', () => {
      host.cue('untick')
      const near = (el.nextElementSibling ?? el.previousElementSibling)?.querySelector<HTMLElement>('button')
      leave(el, () => {
        host.setFitness(removeWorkout(host.fitness(), id))
        if (form.id === id) stopChanging()
        ;(near ?? submit).focus()
      })
    })
    const el = h('li', { class: 'log-row' }, drawing, h('div', { class: 'log-row-words' }, title, about), change, remove)
    return {
      el,
      update(w) {
        current = w
        const name = LOOKS[w.kind][0]
        drawing.replaceChildren(art(LOOKS[w.kind][1]))
        title.textContent = `${name}, ${w.minutes} min`
        about.textContent = [dayName(w.day, host.today()), EFFORTS[w.effort - 1]!.toLowerCase(), w.note].filter(Boolean).join(' · ')
        change.ariaLabel = `Change ${name.toLowerCase()}, ${w.minutes} minutes, ${dayName(w.day, host.today())}`
      },
    }
  }
  function showList(): void {
    const all = newestFirst(host.fitness())
    const visible = all.slice(0, shown)
    fill(list, rows, visible, (w) => w.id, (w) => makeRow(w.id))
    total.textContent = count(all.length, 'workout')
    older.hidden = all.length <= shown
  }

  // ---- all together ----------------------------------------------------------------
  const first = h('p', { class: 'fit-first' }, 'Pick what you did, how long it took, and add it. Your weeks build up from here.')
  const history = h('div', { class: 'fit-history' }, listCard, h('div', { class: 'fit-side' }, kindCard, weeksCard))
  root.append(h('header', { class: 'page-head' }, h('h1', {}, 'Fitness')), h('div', { class: 'log fit' }, logCard, weekCard, first, history))

  function draw(): void {
    const some = host.fitness().workouts.length > 0
    first.hidden = some
    history.hidden = !some
    showForm()
    showWeek()
    if (!some) return
    showTotals()
    showList()
  }

  let started = false
  return {
    refresh(change) {
      // A hidden page does nothing. It catches up when it is shown.
      if (host.page() !== 'fitness') return
      if (change === 'page') {
        shown = FIRST_ROWS
        if (!started || !form.id) form = { ...fresh() }
        started = true
      }
      if (change === 'page' || change === 'fitness' || change === 'day') draw()
    },
  }
}

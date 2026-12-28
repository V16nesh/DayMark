import { addDays, compareDays } from '../core/calendar'
import { formatDate, formatTime, formatWeekday } from '../core/format'
import {
  activeMedicines, addMedicine, changeMedicine, dosesOn, fromShown, MAX_GOAL, MAX_TIMES, MAX_WATER, MAX_MEDICINE_NAME, noteDay,
  removeMedicine, setWaterGoal, shownWeight, toggleDose, WEIGHT_RANGE, weightsSince, type DayDose,
} from '../core/health'
import type { CreateWidget } from '../shared/host'
import type { DayKey, HealthDay, Medicine } from '../shared/types'
import { confirmButton, h, icon, noteLine } from '../widgets/kit/dom'
import { press, surface } from '../widgets/kit/motion'
import { timeOne } from '../widgets/kit/time'
import { art, bars, button, card, choices, dayName, fill, keptWhere, PEN, stepper, type Row } from './log'
import './health.css'

/* A personal log: it shows what was noted and never judges it. */

const face = (mouth: string) => `<circle cx="12" cy="12" r="8.800"/><path d="M9 9.500v.600M15 9.500v.600"/><path d="${mouth}"/>`
const MOODS: { value: NonNullable<HealthDay['mood']>; label: string; drawing: string }[] = [
  { value: 1, label: 'Bad', drawing: face('M8 16.500c1.200-2.600 6.800-2.600 8 0') },
  { value: 2, label: 'Low', drawing: face('M8.300 15.900c1.700-1.300 5.700-1.300 7.400 0') },
  { value: 3, label: 'Okay', drawing: face('M8.500 15h7') },
  { value: 4, label: 'Good', drawing: face('M8.300 14c1.700 1.800 5.700 1.800 7.400 0') },
  { value: 5, label: 'Great', drawing: face('M7.800 13.300c.800 4.600 7.600 4.600 8.400 0z') },
]
const GLASS = '<path class="glass-water" d="M7.300 9.500h9.400l-.900 9.300a1 1 0 0 1-1 .900H9.200a1 1 0 0 1-1-.900z"/><path d="M6.500 4h11L16 19.400a1.500 1.500 0 0 1-1.500 1.350h-5A1.500 1.500 0 0 1 8 19.400z"/><path class="glass-more" d="M12 9.500v6M9 12.500h6"/>'
const SPANS = [{ value: 90, label: '3 months' }, { value: 365, label: '1 year' }]

const decimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })
const oneDecimal = new Intl.NumberFormat(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
/** For the field: digits and a decimal sign that can be read again. */
const typed = new Intl.NumberFormat(undefined, { numberingSystem: 'latn', useGrouping: false, minimumFractionDigits: 1, maximumFractionDigits: 1 })
const hoursText = (hours: number) => {
  const minutes = Math.round(hours * 60)
  return [minutes >= 60 || minutes === 0 ? `${Math.floor(minutes / 60)} h` : '', minutes % 60 ? `${minutes % 60} min` : ''].filter(Boolean).join(' ')
}
const twoLetters = (day: DayKey) => formatWeekday(day).slice(0, 2)

export const create: CreateWidget = (root, host) => {
  /** null for today, so it stays today past midnight. */
  let chosen: DayKey | null = null
  const day = () => chosen ?? host.today()
  const noted = () => host.health().days[day()] ?? {}
  const note = (change: HealthDay) => host.setHealth(noteDay(host.health(), day(), change))
  const lastWeek = () => Array.from({ length: 7 }, (_, i) => addDays(day(), i - 6))

  // ---- which day ------------------------------------------------------------------
  const when = stepper('One day earlier', 'One day later', (d) => {
    if (d > 0 && day() >= host.today()) return
    const next = addDays(day(), d)
    chosen = next === host.today() ? null : next
    draw()
  }, true)
  when.el.classList.add('health-day')
  const appointment = button('Add an appointment', 'log-second', () => host.compose({ title: 'Doctor', color: 'rose', remind: 60 }))

  // ---- water ----------------------------------------------------------------------
  const waterBig = h('p', { class: 'log-big', attrs: { role: 'status' } })
  const glasses = h('div', { class: 'health-glasses', attrs: { role: 'group', 'aria-label': 'Glasses of water' } })
  const waterGoal = stepper('Lower the goal by one glass', 'Raise the goal by one glass', (d) => {
    host.setHealth(setWaterGoal(host.health(), host.health().waterGoal + d))
    host.cue('tap')
  })
  const waterCard = card('health-water', 'Water', null, waterBig, glasses,
    h('div', { class: 'log-line health-foot' }, h('span', { class: 'log-label' }, 'Your goal for a day'), waterGoal.el))

  function tapGlass(index: number): void {
    const [had, goal] = [noted().water ?? 0, host.health().waterGoal]
    // The last full glass can be taken back. Any other one says how many there were.
    const now = index + 1 === had ? index : index + 1
    note({ water: now })
    const reached = had < goal && now >= goal
    host.cue(reached ? 'done' : now > had ? 'tick' : 'untick')
    if (reached) host.sparks(waterBig, 14)
    if (now > had) press(glasses.children[index]!)
  }
  function showWater(): void {
    const [water, goal] = [noted().water ?? 0, host.health().waterGoal]
    waterBig.replaceChildren(String(water), h('small', {}, ` of ${goal} ${goal === 1 ? 'glass' : 'glasses'}`))
    const wanted = Math.min(MAX_WATER, Math.max(goal, water + 1))
    while (glasses.children.length > wanted) glasses.lastElementChild!.remove()
    while (glasses.children.length < wanted) {
      const i = glasses.children.length
      const b = h('button', { type: 'button', class: 'health-glass', ariaLabel: `Glass ${i + 1}` }, art(GLASS))
      b.addEventListener('click', () => tapGlass(i))
      glasses.append(b)
    }
    ;[...glasses.children].forEach((b, i) => {
      b.ariaPressed = String(i < water)
      b.classList.toggle('next', i === water)
    })
    waterGoal.show(String(goal), goal > 1, goal < MAX_GOAL)
  }

  // ---- sleep ----------------------------------------------------------------------
  const sleepBig = h('p', { class: 'log-big', attrs: { role: 'status' } })
  const sleepChips = choices('Hours of sleep', [5, 6, 7, 8, 9].map((n) => ({ value: n, label: String(n), name: `${n} hours` })), (hours) => {
    const same = noted().sleep === hours
    note({ sleep: same ? undefined : hours })
    host.cue(same ? 'untick' : 'tick')
  })
  const usualSleep = () => {
    const { days } = host.health()
    const last = Object.keys(days).filter((d) => days[d]!.sleep !== undefined).sort().at(-1)
    return last ? days[last]!.sleep! : 8
  }
  const sleepFine = stepper('15 minutes less', '15 minutes more', (d) => {
    note({ sleep: Math.min(24, Math.max(0, Math.round(((noted().sleep ?? usualSleep()) + d / 4) * 4) / 4)) })
    host.cue('tap')
  })
  const nights = bars(7)
  const sleepCard = card('health-sleep', 'Sleep', null, sleepBig, h('div', { class: 'log-line' }, sleepChips.el, sleepFine.el), nights.el)

  function showSleep(): void {
    const { sleep } = noted()
    const { days } = host.health()
    sleepBig.textContent = sleep === undefined ? '' : hoursText(sleep)
    if (sleep === undefined) sleepBig.append(h('small', {}, chosen ? 'How long was the night before?' : 'How long was last night?'))
    sleepChips.mark(sleep)
    sleepFine.show('15 min', sleep !== 0, sleep !== 24)
    const week = lastWeek().map((d) => ({ d, hours: days[d]?.sleep }))
    nights.show(week.map(({ d, hours }) => ({ value: hours ?? 0, text: hours === undefined ? '' : decimal.format(hours), label: twoLetters(d), now: d === day() })),
      Math.max(10, ...week.map((n) => n.hours ?? 0)),
      `Sleep in the last seven days. ${week.map(({ d, hours }) => `${formatWeekday(d)} ${hours === undefined ? 'not noted' : hoursText(hours)}`).join(', ')}.`)
  }

  // ---- mood -----------------------------------------------------------------------
  const moods = choices('Mood', MOODS, (mood) => {
    const same = noted().mood === mood
    note({ mood: same ? undefined : mood })
    host.cue(same ? 'untick' : 'tick')
  })
  moods.el.classList.add('health-moods')
  const moodDays = h('div', { class: 'health-mood-days', attrs: { role: 'img' } })
  const moodCard = card('health-mood', 'Mood', null, moods.el, moodDays)

  function showMood(): void {
    moods.mark(noted().mood)
    const { days } = host.health()
    const week = lastWeek().map((d) => ({ d, mood: MOODS.find((m) => m.value === days[d]?.mood) }))
    moodDays.replaceChildren(...week.map(({ d, mood }) => h('div', { class: d === day() ? 'now' : '' }, mood ? art(mood.drawing) : h('i'), h('span', {}, twoLetters(d)))))
    moodDays.ariaLabel = `Mood in the last seven days. ${week.map(({ d, mood }) => `${formatWeekday(d)} ${mood?.label.toLowerCase() ?? 'not noted'}`).join(', ')}.`
  }

  // ---- weight ---------------------------------------------------------------------
  const unit = () => (host.health().pounds ? 'lb' : 'kg')
  const weightText = (kilograms: number) => `${oneDecimal.format(shownWeight(kilograms, host.health().pounds))} ${unit()}`
  const weightField = h('input', { type: 'text', inputMode: 'decimal', ariaLabel: 'Weight', autocomplete: 'off', maxLength: 6 })
  const weightNote = noteLine()
  const readWeight = () => {
    const value = Number(weightField.value.trim().replace(',', '.'))
    return weightField.value.trim() && Number.isFinite(value) ? value : null
  }
  const nudge = (d: -1 | 1) => {
    const last = weightsSince(host.health(), '0000-01-01').at(-1)
    const from = readWeight() ?? (last ? shownWeight(last.weight, host.health().pounds) : host.health().pounds ? 150 : 70)
    weightField.value = typed.format(from + d / 10)
  }
  const round = (label: string, d: -1 | 1, drawing: string) => {
    const b = h('button', { type: 'button', class: 'log-round', ariaLabel: label, title: label }, art(drawing))
    b.addEventListener('click', () => nudge(d))
    return b
  }
  const units = choices('Unit', [{ value: false, label: 'kg' }, { value: true, label: 'lb' }], (pounds) => {
    if (pounds !== host.health().pounds) host.setHealth({ ...host.health(), pounds })
    host.cue('tap')
  })
  const weightSave = h('button', { type: 'submit', class: 'log-action' }, 'Note it')
  const weightClear = button('Take it back', 'kit-plain', () => { note({ weight: undefined }); host.cue('untick'); weightField.focus() })
  const weightForm = h('form', { class: 'log-line health-weigh' },
    h('div', { class: 'log-stepper' }, round('A little less', -1, '<path d="M6 12h12"/>'), weightField, round('A little more', 1, '<path d="M12 6v12M6 12h12"/>')),
    units.el, weightSave, weightClear)
  weightForm.addEventListener('submit', (e) => {
    e.preventDefault()
    const value = readWeight()
    const kilograms = value === null ? null : fromShown(value, host.health().pounds)
    if (kilograms === null || kilograms < WEIGHT_RANGE[0] || kilograms > WEIGHT_RANGE[1]) return weightNote.say('Please enter a number, such as 70.5.', true)
    weightNote.say('')
    fieldFilled = weightField.value
    note({ weight: kilograms })
    host.cue('tick')
    press(weightSave)
  })
  const weightSays = h('span', { class: 'log-aside' })
  const plot = h('div', { class: 'health-plot', attrs: { role: 'img' } })
  plot.innerHTML = '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path/></svg><i class="health-dot"></i><span class="health-high"></span><span class="health-low"></span>'
  const line = plot.querySelector('path')!
  const [dot, high, low] = ['.health-dot', '.health-high', '.health-low'].map((s) => plot.querySelector<HTMLElement>(s)!) as [HTMLElement, HTMLElement, HTMLElement]
  const [from, spans] = [h('span'), choices('How far back', SPANS, (days) => { span = days; showWeight() })]
  const plotFoot = h('div', { class: 'log-line health-plot-foot' }, from, h('span', {}, 'Today'))
  const weightEmpty = h('p', { class: 'log-aside' }, 'Your line begins with the first entry.')
  const weightCard = card('health-weight', 'Weight', weightSays, weightForm, weightNote.el, plot, plotFoot, spans.el, weightEmpty)
  let span = 90
  let points: { day: DayKey; weight: number; x: number; y: number }[] = []
  /** What the field was last filled for, and with what. */
  let [fieldEntry, fieldUnit, fieldFilled] = ['', false, '']

  const point = (p: (typeof points)[number] | undefined) => {
    if (!p) return
    dot.style.left = `${p.x}%`
    dot.style.top = `${p.y}%`
    weightSays.textContent = `${dayName(p.day, host.today())}, ${weightText(p.weight)}`
  }
  plot.addEventListener('pointermove', (e) => {
    const box = plot.getBoundingClientRect()
    const x = ((e.clientX - box.left) / box.width) * 100
    point(points.reduce<(typeof points)[number] | undefined>((best, p) => (!best || Math.abs(p.x - x) < Math.abs(best.x - x) ? p : best), undefined))
  })
  plot.addEventListener('pointerleave', () => point(points.at(-1)))

  function showWeight(): void {
    const data = host.health()
    const { weight } = noted()
    // Only when there is something new to show, so half-typed numbers stay, also when just the unit was corrected.
    const entry = `${day()} ${weight}`
    if (entry !== fieldEntry || data.pounds !== fieldUnit) {
      if (entry !== fieldEntry || weightField.value === fieldFilled) weightField.value = fieldFilled = weight === undefined ? '' : typed.format(shownWeight(weight, data.pounds))
      ;[fieldEntry, fieldUnit] = [entry, data.pounds]
      weightNote.say('')
    }
    weightField.placeholder = unit()
    units.mark(data.pounds)
    weightClear.hidden = weight === undefined

    const start = addDays(host.today(), -span)
    const some = weightsSince(data, start).filter((w) => w.day <= host.today())
    const any = some.length > 0
    const everAny = any || weightsSince(data, '0000-01-01').length > 0
    for (const el of [plot, plotFoot]) el.hidden = !any
    spans.el.hidden = !everAny
    weightEmpty.hidden = any
    weightEmpty.textContent = everAny ? 'Nothing noted in this time.' : 'Your line begins with the first entry.'
    spans.mark(span)
    weightSays.textContent = ''
    points = []
    if (!any) return
    const values = some.map((w) => w.weight)
    const [least, most] = [Math.min(...values), Math.max(...values)]
    // At least four kilograms high, so ordinary ups and downs stay a quiet line.
    const spare = Math.max(0.4, (4 - (most - least)) / 2)
    const [bottom, top] = [least - spare, most + spare]
    points = some.map((w) => ({ ...w, x: (compareDays(w.day, start) / span) * 100, y: (1 - (w.weight - bottom) / (top - bottom)) * 100 }))
    line.setAttribute('d', points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(''))
    high.textContent = weightText(top)
    low.textContent = weightText(bottom)
    from.textContent = formatDate(start)
    const [first, last] = [points[0]!, points.at(-1)!]
    plot.ariaLabel = `Weight since ${formatDate(start)}, ${points.length} ${points.length === 1 ? 'entry' : 'entries'}. ${formatDate(first.day)}: ${weightText(first.weight)}. ${formatDate(last.day)}: ${weightText(last.weight)}. Between ${weightText(least)} and ${weightText(most)}.`
    point(last)
  }

  // ---- medicines --------------------------------------------------------------------
  const newOne = button('Add a medicine', 'log-second', () => openForm(null))
  const doses = h('ul', { class: 'health-doses' })
  const medicines = h('ul', { class: 'health-list' })
  const listLabel = h('h3', { class: 'log-label' }, 'All medicines')
  const formPlace = h('div')
  const medicineEmpty = h('p', { class: 'log-aside' }, 'Add a medicine with its times, and tick off each dose here.')
  const medicineCard = card('health-medicines', 'Medicines', newOne, formPlace, medicineEmpty, doses, listLabel, medicines)
  const doseRows = new Map<string, Row<DayDose>>()
  const medicineRows = new Map<string, Row<Medicine>>()
  let changing: string | null = null

  function openForm(old: Medicine | null): void {
    changing = old?.id ?? null
    const name = h('input', { type: 'text', ariaLabel: 'Name', placeholder: 'Name', maxLength: MAX_MEDICINE_NAME, autocomplete: 'off', value: old?.name ?? '' })
    const dose = h('input', { type: 'text', ariaLabel: 'Dose', placeholder: 'Dose, such as 1 tablet', maxLength: MAX_MEDICINE_NAME, autocomplete: 'off', value: old?.dose ?? '' })
    const times: { value: string; el: HTMLElement }[] = []
    const timeList = h('div', { class: 'health-times' })
    const anotherTime = button('Add another time', 'log-second', () => {
      // Eight hours on is a common next one.
      const last = Number((times.at(-1)?.value ?? '00:00').slice(0, 2))
      addTime(`${String((last + 8) % 24).padStart(2, '0')}:00`).querySelector<HTMLElement>('[tabindex="0"]')?.focus()
    })
    const arrangeTimes = () => {
      timeList.replaceChildren(...times.map((t) => t.el))
      times.forEach((t) => { t.el.querySelector<HTMLElement>('.health-time-remove')!.hidden = times.length === 1 })
      anotherTime.hidden = times.length >= MAX_TIMES
    }
    function addTime(value: string): HTMLElement {
      const label = `Time ${times.length + 1}`
      const time = { value, el: h('div', { class: 'health-time' }) }
      const remove = h('button', { type: 'button', class: 'kit-quiet health-time-remove', ariaLabel: `Remove ${label.toLowerCase()}`, title: 'Remove this time' }, icon('remove'))
      remove.addEventListener('click', () => {
        times.splice(times.indexOf(time), 1)
        arrangeTimes()
        anotherTime.focus()
      })
      time.el.append(timeOne({ value, label, onChange: (v) => { time.value = v } }).el, remove)
      times.push(time)
      arrangeTimes()
      return time.el
    }
    for (const time of old?.times.length ? old.times : ['08:00']) addTime(time)

    const remind = h('input', { type: 'checkbox', checked: old?.remind ?? true })
    const say = noteLine()
    const form = h('form', { class: 'log-form health-form' },
      h('div', { class: 'log-fields' }, name, dose), timeList, h('div', {}, anotherTime),
      h('label', { class: 'health-remind' }, remind, h('span', {}, 'Remind me')),
      h('p', { class: 'log-aside' }, 'Reminders only come while Daymark is running. Don’t rely on them for medicines you must not miss.'),
      say.el,
      h('div', { class: 'log-line' }, h('button', { type: 'submit', class: 'log-action' }, old ? 'Save' : 'Add it'), button('Cancel', 'log-second', () => closeForm())))
    form.addEventListener('submit', (e) => {
      e.preventDefault()
      if (!name.value.trim()) {
        say.say('Please give it a name.', true)
        return name.focus()
      }
      const medicine = { name: name.value, dose: dose.value, times: times.map((t) => t.value), remind: remind.checked }
      const before = host.health()
      const next = old ? changeMedicine(before, old.id, medicine, host.today()) : addMedicine(before, medicine, host.today())
      if (next === before) return say.say('The list is full. Remove one you no longer take first.', true)
      host.setHealth(next)
      host.cue('tick')
      closeForm()
    })
    formPlace.replaceChildren(form)
    newOne.hidden = true
    showMedicines()
    surface([form])
    name.focus()
  }
  function closeForm(): void {
    changing = null
    formPlace.replaceChildren()
    newOne.hidden = false
    showMedicines()
    newOne.focus()
  }

  function doseRow(id: string, time: string) {
    const [clock, name, dose] = [h('span', { class: 'health-clock' }, formatTime(time)), h('span', { class: 'health-dose-name' }), h('span', { class: 'log-aside' })]
    const el = h('button', { type: 'button', class: 'health-dose', attrs: { role: 'checkbox' } }, h('span', { class: 'health-tick' }, icon('tick')), clock, h('span', { class: 'health-dose-words' }, name, dose))
    el.addEventListener('click', () => {
      const taken = el.ariaChecked !== 'true'
      host.setHealth(toggleDose(host.health(), day(), id, time))
      host.cue(taken ? 'tick' : 'untick')
      if (taken) press(el.firstElementChild!)
    })
    return {
      el: h('li', {}, el),
      update(d: DayDose) {
        el.ariaChecked = String(d.taken)
        name.textContent = d.name
        dose.textContent = d.dose
      },
    }
  }
  function medicineRow(id: string) {
    const [name, about] = [h('span', { class: 'health-dose-name' }), h('span', { class: 'log-aside' })]
    const change = h('button', { type: 'button', class: 'kit-quiet', title: 'Change' }, art(PEN))
    change.addEventListener('click', () => {
      host.cue('tap')
      openForm(host.health().medicines.find((m) => m.id === id)!)
      medicineCard.scrollIntoView({ block: 'nearest' })
    })
    const remove = confirmButton('Remove medicine', 'Remove?', () => {
      host.cue('untick')
      host.setHealth(removeMedicine(host.health(), id, host.today()))
      if (changing === id) closeForm()
      host.say('Removed from today on. Earlier days keep it.')
      newOne.focus()
    })
    return {
      el: h('li', { class: 'health-medicine' }, h('div', { class: 'health-dose-words' }, name, about), change, remove),
      update(m: Medicine) {
        name.textContent = m.name
        about.textContent = [m.dose, m.times.map(formatTime).join(', '), m.remind ? 'reminder on' : 'no reminder'].filter(Boolean).join(' · ')
        change.ariaLabel = `Change ${m.name}`
        remove.title = `Remove ${m.name}`
      },
    }
  }
  function showMedicines(): void {
    const data = host.health()
    const active = activeMedicines(data)
    const today = dosesOn(data, day())
    fill(doses, doseRows, today, (d) => `${d.id}@${d.time}`, (d) => doseRow(d.id, d.time))
    fill(medicines, medicineRows, active, (m) => m.id, (m) => medicineRow(m.id))
    doses.ariaLabel = `Doses, ${dayName(day(), host.today())}`
    doses.hidden = today.length === 0
    const form = formPlace.childElementCount > 0
    medicines.hidden = listLabel.hidden = active.length === 0 || form
    medicineEmpty.hidden = form || today.length + active.length > 0
  }

  const kept = h('p', { class: 'log-fine health-fine' })

  // ---- all together --------------------------------------------------------------------
  const begin = h('p', { class: 'health-begin' }, 'Tap a glass to begin. Note only what you like.')
  root.append(
    h('header', { class: 'page-head health-head' }, h('h1', {}, 'Health'), when.el, appointment),
    h('div', { class: 'log health' }, begin, waterCard, sleepCard, moodCard, medicineCard, weightCard,
      kept))

  function draw(): void {
    kept.textContent = `This is your own log, not medical advice. ${keptWhere(host.drive())}`
    const { days, medicines: all } = host.health()
    begin.hidden = Object.keys(days).length + all.length > 0
    when.show(dayName(day(), host.today()), true, day() < host.today())
    showWater()
    showSleep()
    showMood()
    showWeight()
    showMedicines()
  }

  return {
    refresh(change) {
      // A hidden page does nothing. It catches up when it is shown.
      if (host.page() !== 'health') return
      if (change === 'page') chosen = null
      if (change === 'page' || change === 'health' || change === 'day' || change === 'drive') draw()
    },
  }
}

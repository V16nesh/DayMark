import './focus.css'
import { addDays, compareDays } from '../core/calendar'
import { h } from './kit/dom'
import { animate } from './kit/motion'
import type { CreateWidget } from '../shared/host'
import type { DayKey } from '../shared/types'
import { focused, pause, readout, ready, remaining, start, untouched, type Phase, type Timer } from './focusTimer'

const LIMITS = { work: { min: 5, max: 120, step: 5 }, break: { min: 1, max: 60, step: 1 } } as const
const FIELD = { work: 'workMinutes', break: 'breakMinutes' } as const

/** A circle whose length counts as 100, starting at the top. Fixed markup without any outside text. */
const CIRCLE = (name: string) => `<circle class="${name}" cx="50" cy="50" r="47" pathLength="100" transform="rotate(-90 50 50)"/>`

const minutesText = (n: number) => {
  const hours = Math.floor(n / 60)
  if (!hours) return `${n} min`
  return n % 60 ? `${hours} h ${n % 60} min` : `${hours} h`
}
const weekday = (day: DayKey, style: 'narrow' | 'long') =>
  new Intl.DateTimeFormat(undefined, { weekday: style }).format(new Date(`${day}T12:00:00`))

export const create: CreateWidget = (root, host) => {
  let timer: Timer = ready('work', host.focus().workMinutes)
  let wake: ReturnType<typeof setTimeout> | undefined

  // ---- pieces
  const time = h('p', { class: 'focus-time', attrs: { role: 'timer' } })
  const state = h('p', { class: 'focus-state' })
  const ring = h('div', { class: 'focus-ring' })
  ring.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true">${CIRCLE('focus-track')}${CIRCLE('focus-arc')}</svg>`
  const arc = ring.querySelector<SVGElement>('.focus-arc')!
  ring.append(h('div', { class: 'focus-face' }, time, state))

  const main = h('button', { type: 'button', class: 'focus-main', onclick: toggle })
  const reset = h('button', { type: 'button', class: 'focus-reset', onclick: startOver })
  const total = h('p', { class: 'focus-today' })
  /** One step shorter or longer for the phase that is about to start. */
  const quick = (sign: string, by: 1 | -1) => h('button', { type: 'button', class: 'focus-quick', onclick: () => adjust(timer.phase, by) }, sign)
  const shorter = quick('−', -1)
  const longer = quick('+', 1)

  const days = Array.from({ length: 7 }, () => {
    const bar = h('span', { class: 'focus-bar' })
    const letter = h('span', { class: 'focus-letter', ariaHidden: 'true' })
    const spoken = h('span', { class: 'focus-spoken' })
    return { bar, letter, spoken, el: h('li', {}, h('span', { class: 'focus-slot' }, bar), letter, spoken) }
  })
  const week = h('ol', { class: 'focus-week', ariaLabel: 'Focused minutes in the last 7 days' }, ...days.map((d) => d.el))

  root.append(h('div', { class: 'focus-box' },
    h('h2', { class: 'focus-title' }, 'Focus'),
    total,
    ring,
    h('div', { class: 'focus-side' },
      h('div', { class: 'focus-buttons' }, shorter, main, longer, reset),
      week)))

  // ---- actions
  const minutesFor = (phase: Phase) => host.focus()[FIELD[phase]]

  function adjust(phase: Phase, by: 1 | -1): void {
    const { min, max, step } = LIMITS[phase]
    const minutes = Math.max(min, Math.min(max, minutesFor(phase) + by * step))
    if (minutes === minutesFor(phase)) return
    host.setFocus({ ...host.focus(), [FIELD[phase]]: minutes })
    host.cue('tap')
    render()
  }

  function toggle(): void {
    const now = Date.now()
    if (timer.endsAt !== null) {
      if (remaining(timer, now) <= 0) return tick()
      timer = pause(timer, now)
      host.cue('tap')
    } else {
      timer = start(timer, now)
      host.cue('start')
      animate(ring, [{ transform: 'none' }, { transform: 'scale(0.985)', offset: 0.3 }, { transform: 'none' }], { duration: 420 })
    }
    tick()
  }

  function credit(minutes: number): void {
    if (minutes <= 0) return
    const data = host.focus()
    const day = host.today()
    host.setFocus({ ...data, log: { ...data.log, [day]: (data.log[day] ?? 0) + minutes } })
  }

  /** Stops here. Minutes already focused still count; a break is simply skipped. */
  function startOver(): void {
    if (untouched(timer) && timer.phase === 'work') return
    // The button is about to disappear, so hand the keyboard on first.
    if (document.activeElement === reset) main.focus()
    const earned = focused(timer, Date.now())
    timer = ready('work', minutesFor('work'))
    credit(earned)
    host.cue('untick')
    tick()
  }

  function finish(): void {
    const earned = focused(timer, Date.now())
    const next: Phase = timer.phase === 'work' ? 'break' : 'work'
    // Move on first: saving refreshes this widget, which must not find the old timer at zero again.
    timer = ready(next, minutesFor(next))
    credit(earned)
    host.cue('done')
    // On another page the ring is out of sight.
    if (host.page() === 'today') host.sparks(ring, 40)
    animate(ring, [{ transform: 'none' }, { transform: 'scale(1.03)', offset: 0.2 }, { transform: 'none' }], { duration: 900 })
  }

  // ---- drawing
  function tick(): void {
    clearTimeout(wake)
    const now = Date.now()
    if (timer.endsAt !== null && remaining(timer, now) <= 0) finish()
    render()
    // Next look when the shown second changes. Nothing is scheduled while it stands still.
    if (timer.endsAt !== null) wake = setTimeout(tick, (remaining(timer, now) % 1000 || 1000) + 4)
  }

  function render(): void {
    const data = host.focus()
    if (untouched(timer)) timer = ready(timer.phase, minutesFor(timer.phase))
    const left = remaining(timer, Date.now())
    const running = timer.endsAt !== null
    const fresh = untouched(timer)

    // Focus closes the ring, a break opens it again. It moves on once a second, without an animation.
    const share = timer.phase === 'work' ? 1 - left / timer.length : left / timer.length
    arc.style.strokeDasharray = `${(100 * share).toFixed(2)} 200`
    root.dataset.focus = running ? 'running' : fresh ? 'ready' : 'paused'

    const text = readout(left)
    if (time.dataset.shown !== text) {
      time.dataset.shown = text
      time.replaceChildren(h('span', { ariaHidden: 'true' }, text))
      const minutes = Math.ceil(left / 60_000)
      time.ariaLabel = `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} left`
    }
    const resting = timer.phase === 'break'
    setText(state, running ? (resting ? 'Break' : 'Focusing') : fresh ? (resting ? 'Break is ready' : 'Ready') : 'Paused')
    setText(main, running ? 'Pause' : fresh ? (resting ? 'Start break' : 'Start') : 'Resume')
    setText(reset, resting ? 'Skip' : 'Reset')
    reset.hidden = fresh && !resting
    // They are about to disappear, so hand the keyboard on first.
    if (!fresh && (document.activeElement === shorter || document.activeElement === longer)) main.focus()
    shorter.hidden = longer.hidden = !fresh
    shorter.ariaLabel = `Shorter ${resting ? 'break' : 'focus'}`
    longer.ariaLabel = `Longer ${resting ? 'break' : 'focus'}`
    const { min, max } = LIMITS[timer.phase]
    shorter.ariaDisabled = String(minutesFor(timer.phase) <= min)
    longer.ariaDisabled = String(minutesFor(timer.phase) >= max)

    const today = host.today()
    setText(total, `${minutesText(data.log[today] ?? 0)} today`)
    const top = Math.max(60, ...days.map((_, i) => data.log[addDays(today, i - 6)] ?? 0))
    days.forEach((d, i) => {
      const day = addDays(today, i - 6)
      const minutes = data.log[day] ?? 0
      d.bar.style.transform = `scaleY(${minutes ? Math.max(0.05, minutes / top) : 0})`
      d.el.classList.toggle('focus-now', compareDays(day, today) === 0)
      setText(d.letter, weekday(day, 'narrow'))
      setText(d.spoken, `${weekday(day, 'long')}: ${minutesText(minutes)}`)
    })
  }

  tick()
  // After sleep, or in a window that was hidden for long, catch up at once.
  document.addEventListener('visibilitychange', tick)

  return { refresh: (change) => { if (change === 'focus' || change === 'day') render() } }
}

function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text
}

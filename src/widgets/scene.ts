import './scene.css'
import { compareDays } from '../core/calendar'
import { formatDate, formatEventTime, formatTime, formatWeekday } from '../core/format'
import { marksFor, toggleHabit } from '../core/habits'
import type { CreateWidget } from '../shared/host'
import type { AgendaItem, Sky } from '../shared/types'
import { airAt, habitLine, bodyAt, firstHour, greeting, hangLanterns, moonPhase, sunTimes, toHour, type Hour } from '../sky/day'
import { MAX_LIGHTS, SHORE, Valley, type ValleyState } from '../sky/valley'
import { h } from './kit/dom'

const WEATHER: Record<Sky, Pick<ValleyState, 'clouds' | 'mist' | 'rain' | 'snow'>> = {
  clear: { clouds: 0.1, mist: 0.35, rain: 0, snow: 0 },
  cloudy: { clouds: 0.5, mist: 0.5, rain: 0, snow: 0 },
  overcast: { clouds: 0.9, mist: 0.65, rain: 0, snow: 0 },
  fog: { clouds: 0.6, mist: 1.3, rain: 0, snow: 0 },
  rain: { clouds: 0.9, mist: 0.7, rain: 0.55, snow: 0 },
  snow: { clouds: 0.8, mist: 0.7, rain: 0, snow: 0.7 },
  storm: { clouds: 1, mist: 0.8, rain: 1, snow: 0 },
}
/** Quiet weather while no town is chosen. */
const NO_WEATHER = { clouds: 0.3, mist: 0.55, rain: 0, snow: 0 }
/** After letting go of the sun, the day stays there for a moment before it returns to now. */
const LINGER = 2200
const SIGN = 56

const clockText = (hour: Hour) => {
  const minutes = Math.min(1439, Math.max(0, Math.floor(hour * 60 + 1e-6)))
  return formatTime(`${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`)
}
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)

/** The day as a landscape: time runs from left to right, events hang over it, finished habits float on the lake. */
export const create: CreateWidget = (root, host) => {
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const canvas = h('canvas', { class: 'scene-canvas' })
  const hello = h('h1', { class: 'scene-hello' })
  const line = h('p', { class: 'scene-line' })
  const allDay = h('div', { class: 'scene-days' })
  const ticks = h('div')
  const signs = h('div')
  const lights = h('div')
  const sun = h('button', { type: 'button', class: 'scene-sun', attrs: { role: 'slider', 'aria-label': 'Time of day. Drag to look ahead.', 'aria-valuemin': '0', 'aria-valuemax': '24' } })
  const clock = h('span', { class: 'scene-clock' })
  const nowLine = h('div', { class: 'scene-now' }, sun, clock)
  /** The sun or moon in the sky can be taken by hand as well. */
  const disc = h('div', { class: 'scene-disc' })
  const time = h('div', { class: 'scene-time' }, ticks, signs, lights, nowLine, disc)
  root.append(canvas, time, h('div', { class: 'scene-head' }, hello, line, allDay))

  const valley = Valley.create(canvas, () => wake())
  root.classList.toggle('scene-flat', !valley)

  const nowHour = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600 }
  let width = 1
  let height = 1
  let inset = 0
  /** Length of the timeline. */
  let reach = 1
  let from: Hour = 5
  /** Where the light stands; equal to now unless someone drags the sun. */
  let shownHour = nowHour()
  let glide: { from: Hour; to: Hour | null; start: number; ms: number } | null = null
  let dragging = false
  let linger = 0
  let items: AgendaItem[] = []
  let lit: number[] = []
  let want: number[] = []
  let all = 0
  let gust = 0
  let shown = still.matches ? 1 : 0
  let weather = { ...NO_WEATHER }
  let sunAt = sunTimes(host.today(), null, 0)
  let phase = 0
  /** Pixels from the left end of the timeline. */
  let spots: number[] = []

  const span = () => 24 - from
  const spanWidth = () => reach
  const xOf = (hour: Hour) => ((Math.max(from, hour) - from) / span()) * spanWidth()

  // ---- what hangs and stands in the valley -----------------------------------

  const habitDay = () => (compareDays(host.selected(), host.today()) > 0 ? host.today() : host.selected())
  const isToday = () => host.selected() === host.today()

  function stateOf(item: AgendaItem): string {
    const away = compareDays(host.selected(), host.today())
    if (away !== 0) return away < 0 ? 'past' : 'ahead'
    const at = dragging || glide || linger ? shownHour : nowHour()
    const start = toHour(item.start!)
    const end = item.end === null ? start + 0.5 : toHour(item.end)
    if (at < start) return 'ahead'
    return end < start || at < end ? 'now' : 'past'
  }

  function layout(): void {
    const box = root.getBoundingClientRect()
    if (!box.width) return
    width = box.width
    height = box.height
    inset = time.offsetLeft
    reach = time.clientWidth
    // Sharp enough for the carving on the towers, but never more pixels than a weak graphics chip can fill.
    const scale = Math.min(1.25, Math.max(1, devicePixelRatio), Math.sqrt(2_500_000 / (innerWidth * innerHeight)))
    valley?.resize(Math.round(innerWidth * scale), Math.round(innerHeight * scale))
    hang()
    raise()
    wake()
  }

  let tickHours: { el: HTMLElement; hour: Hour }[] = []
  function hang(): void {
    from = firstHour(items, nowHour())
    const step = spanWidth() / span() < 34 ? 4 : spanWidth() / span() < 22 ? 6 : 3
    tickHours = []
    for (let hour = Math.ceil(from / step) * step; hour < 24; hour += step) if (xOf(hour) > 12) tickHours.push({ el: h('span', { class: 'scene-tick', attrs: { style: `left:${xOf(hour)}px` } }, clockText(hour).replace(/:00/, '')), hour })
    ticks.replaceChildren(...tickHours.map((t) => t.el))

    const measure = document.createElement('canvas').getContext('2d')!
    measure.font = `600 15.5px ${getComputedStyle(root).fontFamily}`
    const most = width < 900 ? 170 : 250
    const size = (item: AgendaItem) => Math.min(most, Math.ceil(Math.max(measure.measureText(item.title).width, measure.measureText(formatEventTime(item)).width * 0.85)) + 34)
    const low = 64
    // Two rows between the shore and the words at the top.
    const room = height - low - 122 - SIGN
    const lanterns = hangLanterns(items, from, spanWidth(), size)
    signs.replaceChildren(...lanterns.map((l) => {
      const at = low + Math.max(4, room * Math.max(0, l.row))
      const state = stateOf(l.item)
      const sign = h('div', { class: `scene-sign ${state}${l.left < l.x ? ' shifted' : ''}`, attrs: { style: `left:${l.x}px` } },
        h('i', { class: 'scene-span', attrs: { style: `width:${Math.max(3, l.to - l.x)}px` } }))
      if (l.row >= 0) sign.append(
        h('i', { class: 'scene-string', attrs: { style: `height:${at - low + 4}px` } }),
        h('div', { class: 'scene-card', title: l.item.title, onclick: () => (l.item.own ? host.compose({ id: l.item.own }, l.item.first) : host.go('calendar')), attrs: { style: `--c:var(--event-${l.item.color ?? 'none'}, transparent);left:${l.left - l.x}px;bottom:${at - low}px;width:${size(l.item)}px` } }, h('b', {}, l.item.title), h('small', {}, formatEventTime(l.item))))
      sign.dataset.id = l.item.id
      return sign
    }))
  }

  /** Signs change as time (or the hand on the sun) passes them. */
  function relight(): void {
    signs.querySelectorAll<HTMLElement>('.scene-sign').forEach((el, i) => {
      const item = items.filter((e) => e.start !== null)[i]
      if (!item) return
      const state = stateOf(item)
      if (!el.classList.contains(state)) {
        el.classList.remove('past', 'now', 'ahead')
        el.classList.add(state)
      }
    })
  }

  function raise(): void {
    const marks = marksFor(host.habits(), habitDay()).slice(0, MAX_LIGHTS)
    const next = marks.map((m) => (m.done ? 1 : 0))
    // Wherever a habit is ticked, its light appears on the lake a moment later.
    if (next.length === want.length && next.some((v, i) => v > want[i])) setTimeout(() => host.cue('ignite'), 160)
    want = next
    if (lit.length !== want.length || still.matches) lit = [...want]
    spots = marks.map((_, i) => ((i + 0.5 + Math.sin(i * 5.3) * 0.16) / marks.length) * spanWidth())
    const focused = [...lights.children].indexOf(document.activeElement as Element)
    lights.replaceChildren(...marks.map((m, i) => {
      const b = h('button', { type: 'button', class: 'scene-light', attrs: { 'aria-pressed': String(m.done), style: `left:${spots[i]}px;bottom:${(SHORE - 0.035) * height - 20}px` } },
        h('span', {}, m.name, h('small', {}, m.done ? 'Done' : 'Not done yet')))
      b.setAttribute('aria-label', m.name)
      b.addEventListener('click', () => {
        host.setHabits(toggleHabit(host.habits(), m.id, habitDay()))
        host.cue(m.done ? 'untick' : 'tick')
      })
      return b
    }))
    if (focused >= 0) (lights.children[focused] as HTMLElement | undefined)?.focus({ preventScroll: true })
    say()
  }

  // ---- words -----------------------------------------------------------------

  function say(): void {
    const away = dragging || !!linger || !!glide
    hello.textContent = away && glide?.ms !== SWEEP ? clockText(shownHour) : isToday() ? greeting(nowHour(), host.info(host.today()).special) : formatWeekday(host.selected())
    const current = away ? items.findLast((e) => e.start !== null && stateOf(e) === 'now') : undefined
    line.replaceChildren(current ? h('b', {}, current.title) : h('b', {}, isToday() ? `${formatWeekday(host.selected())}, ${formatDate(host.selected())}` : formatDate(host.selected())), current ? formatEventTime(current) : `${habitLine(marksFor(host.habits(), habitDay()))}`)
    allDay.replaceChildren(...items.filter((e) => e.start === null).slice(0, 3).map((e) => h('span', {}, e.title)))
  }

  function update(): void {
    items = host.agenda(host.selected())
    const { place } = host.settings()
    sunAt = sunTimes(host.selected(), place, -new Date(`${host.selected()}T12:00`).getTimezoneOffset() / 60)
    phase = moonPhase(host.selected())
    layout()
  }

  // ---- drawing ---------------------------------------------------------------

  let raf = 0
  let timer = 0
  let last = 0
  let focusedWindow = document.hasFocus()
  let touched = 0
  const started = performance.now()

  function pose(): void {
    const body = bodyAt(shownHour, sunAt)
    const x = xOf(shownHour)
    const box = root.getBoundingClientRect()
    // A small arc in the open sky over the great tower, between the greeting and the clock, above every sign.
    const middle = innerWidth / 2 - box.x
    const bodyX = middle + body.along * innerWidth * (innerWidth < 760 ? 0.1 : 0.15)
    const fromTop = 94 - 50 * body.height
    // Sun and moon change places at 0.26, where the picture has faded both out.
    const y = 0.26 + (1 - fromTop / height - 0.26) * body.up
    nowLine.style.translate = `${x}px 0`
    disc.style.translate = `${bodyX - inset}px ${(1 - y) * height}px`
    disc.hidden = body.up < 0.5
    clock.textContent = clockText(shownHour)
    for (const t of tickHours) t.el.classList.toggle('near', Math.abs(xOf(t.hour) - x) < 52)
    sun.setAttribute('aria-valuenow', shownHour.toFixed(2))
    sun.setAttribute('aria-valuetext', clockText(shownHour))
    const air = airAt(shownHour, sunAt)
    valley?.draw((performance.now() - started) / 1000, {
      air, all, gust, shown, ...weather,
      body: { x: bodyX / height, y, moon: body.moon, phase },
      lights: spots.map((at, i) => ({ x: (inset + at) / height, lit: lit[i] ?? 0 })),
      frame: { x: box.x / innerHeight, y: 1 - box.bottom / innerHeight, height: height / innerHeight },
    })
  }

  const near = (value: number, to: number, rate: number) => (Math.abs(to - value) < 0.004 ? to : value + (to - value) * rate)
  function step(now: number): void {
    // A frame may have begun before it was asked for. Going back in time would show the picture inverted.
    const dt = Math.min(0.1, Math.max(0, now - last) / 1000)
    last = now
    if (glide) {
      const t = Math.min(1, Math.max(0, (now - glide.start) / glide.ms))
      const to = glide.to ?? nowHour()
      shownHour = glide.from + (to - glide.from) * ease(t)
      if (t === 1) glide = null
      relight()
      say()
    } else if (!dragging && !linger) shownHour = nowHour()
    shown = near(shown, 1, dt * 2.6)
    lit = lit.map((v, i) => near(v, want[i], dt * (want[i] ? 2.4 : 4)))
    all = near(all, want.length > 0 && want.every(Boolean) ? 1 : 0, dt * 1.2)
    gust *= Math.exp(-dt * 1.3)
    const goal = host.weather() ? WEATHER[host.weather()!.sky] : NO_WEATHER
    for (const k of ['clouds', 'mist', 'rain', 'snow'] as const) weather[k] = near(weather[k], goal[k], dt * 0.8)
  }

  function frame(now: number): void {
    raf = 0
    step(now)
    pose()
    if (still.matches || document.hidden) return
    // Full speed only while something is happening; a calm lake needs far fewer pictures.
    const lively = dragging || !!glide || now - touched < 1200 || gust > 0.03 || lit.some((v, i) => v !== want[i])
    if (lively) raf = requestAnimationFrame(frame)
    else timer = window.setTimeout(() => (raf = requestAnimationFrame(frame)), focusedWindow ? 26 : 70)
  }
  function wake(): void {
    if (raf) return
    clearTimeout(timer)
    if (still.matches) {
      // One still picture for every change.
      weather = { ...(host.weather() ? WEATHER[host.weather()!.sky] : NO_WEATHER) }
      all = want.length > 0 && want.every(Boolean) ? 1 : 0
      lit = [...want]
    }
    last = performance.now()
    raf = requestAnimationFrame(frame)
  }

  // ---- hands -----------------------------------------------------------------

  const hourAt = (clientX: number) => from + ((clientX - root.getBoundingClientRect().x - inset) / spanWidth()) * span()
  function goBack(after: number): void {
    clearTimeout(linger)
    linger = window.setTimeout(() => {
      linger = 0
      if (still.matches) shownHour = nowHour()
      else glide = { from: shownHour, to: null, start: performance.now(), ms: 1100 }
      relight()
      say()
      wake()
    }, after)
  }
  function lookAt(hour: Hour): void {
    clearTimeout(linger)
    glide = null
    shownHour = Math.min(23.99, Math.max(from, hour))
    relight()
    say()
    wake()
  }
  let grip = 0
  const release = () => {
    if (!dragging) return
    dragging = false
    root.classList.remove('scrubbing')
    goBack(LINGER)
  }
  for (const handle of [sun, disc] as HTMLElement[]) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return
      handle.setPointerCapture(e.pointerId)
      dragging = true
      grip = hourAt(e.clientX) - shownHour
      root.classList.add('scrubbing')
      host.cue('tap')
      lookAt(shownHour)
    })
    handle.addEventListener('pointermove', (e) => { if (dragging) lookAt(hourAt(e.clientX) - grip) })
    handle.addEventListener('pointerup', release)
    handle.addEventListener('pointercancel', release)
  }
  sun.addEventListener('keydown', (e) => {
    const move = { ArrowLeft: -0.25, ArrowRight: 0.25, ArrowDown: -0.25, ArrowUp: 0.25, PageUp: 1, PageDown: -1 }[e.key]
    if (e.key === 'Escape' && linger) goBack(0)
    else if (move) {
      lookAt(shownHour + move)
      goBack(LINGER * 2)
    } else return
    e.preventDefault()
    e.stopPropagation()
  })
  time.addEventListener('pointerdown', (e) => {
    if (e.target !== time || !valley || still.matches) return
    // A stone in the lake
    const box = root.getBoundingClientRect()
    valley.ring((e.clientX - box.x) / height, (box.bottom - e.clientY) / height, (performance.now() - started) / 1000)
    touched = performance.now() + 2200
    wake()
  })

  time.addEventListener('dblclick', (e) => {
    if (e.target !== time) return
    const from = Math.min(23, Math.max(0, Math.round(hourAt(e.clientX) * 2) / 2))
    const text = (hour: number) => `${String(Math.floor(hour) % 24).padStart(2, '0')}:${hour % 1 ? '30' : '00'}`
    host.compose({ day: host.selected(), start: text(from), end: text(from + 1) })
  })

  new ResizeObserver(() => requestAnimationFrame(layout)).observe(root)
  addEventListener('resize', layout)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake() })
  addEventListener('focus', () => { focusedWindow = true; wake() })
  addEventListener('blur', () => (focusedWindow = false))
  still.addEventListener('change', wake)
  setInterval(() => {
    if (firstHour(items, nowHour()) !== from) hang()
    relight()
    if (!dragging) say()
    if (still.matches) { shownHour = nowHour(); wake() }
  }, 20_000)

  // The day so far passes by once, then the sky rests at now.
  const SWEEP = 2600
  if (!still.matches) {
    shownHour = 5
    glide = { from: Math.min(5, nowHour()), to: null, start: performance.now() + 350, ms: SWEEP }
  }
  update()

  return {
    refresh(change) {
      if (change === 'habits') return raise(), wake()
      if (change === 'weather') return wake()
      if (change === 'day') gust = still.matches ? 0 : 1
      if (change === 'day' || change === 'events' || change === 'feeds' || change === 'selected' || change === 'settings') update()
    },
  }
}

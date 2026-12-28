import './clock.css'
import { h } from './kit/dom'
import { animate } from './kit/motion'
import type { CreateWidget } from '../shared/host'
import { skyArt, skyWord } from './skyArt'

/** No locale given: the system decides about 12 or 24 hours. Made anew each time, because one that is kept stays in the time zone it was made in. */
const timeFormat = () => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const STALE = 3 * 3_600_000

export const create: CreateWidget = (root, host) => {
  let wake: ReturnType<typeof setTimeout> | undefined

  const digits = h('span', { class: 'clock-digits', ariaHidden: 'true' })
  const half = h('span', { class: 'clock-half', ariaHidden: 'true' })
  const spoken = h('span', { class: 'clock-spoken' })
  const time = h('p', { class: 'clock-time' }, digits, half, spoken)

  const art = h('div', { class: 'clock-art' })
  const now = h('p', { class: 'clock-temperature' })
  const word = h('p', { class: 'clock-word' })
  const range = h('p', { class: 'clock-range' })
  const place = h('span', { class: 'clock-place' })
  const credit = h('a', { class: 'clock-credit', href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener', title: 'Weather data by Open-Meteo.com (CC BY 4.0)' }, 'Open-Meteo')
  const weather = h('div', { class: 'clock-weather' }, art, now, word, range, place, credit)

  const choose = h('button', { type: 'button', class: 'clock-choose', onclick: () => host.showSettings(true) }, 'Choose a town to see the weather')
  const note = h('p', { class: 'clock-note', attrs: { role: 'status' } })

  const box = h('div', { class: 'clock-box' }, time, weather, choose, note)
  root.append(box)

  function showTime(): void {
    clearTimeout(wake)
    const at = new Date()
    const parts = timeFormat().formatToParts(at)
    const text = parts.filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim()
    const before = digits.textContent ?? ''
    if (before !== text) {
      const sameShape = before.length === text.length
      const spans = [...text].map((c) => h('span', { class: /\d/.test(c) ? 'clock-digit' : 'clock-colon' }, c))
      digits.replaceChildren(...spans)
      // Only the figures that changed roll in.
      if (sameShape) spans.forEach((s, i) => {
        if (before[i] !== text[i]) animate(s, [{ transform: 'translateY(0.32em)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 520 })
      })
      half.textContent = parts.find((p) => p.type === 'dayPeriod')?.value ?? ''
      spoken.textContent = timeFormat().format(at)
    }
    showAge()
    // Once a minute, just after it turns.
    wake = setTimeout(showTime, 60_000 - (at.getTime() % 60_000) + 20)
  }

  // ---- weather
  const fahrenheit = () => host.settings().fahrenheit
  const degrees = (celsius: number) => {
    const n = Math.round(fahrenheit() ? celsius * 1.8 + 32 : celsius)
    // Never "-0".
    return `${n === 0 ? 0 : n}°`.replace('-', '−')
  }

  function showAge(): void {
    const w = host.weather()
    const chosen = host.settings().place
    if (!w || !chosen) return
    const updated = new Date(w.updatedAt)
    const old = Date.now() - updated.getTime() > STALE
    setText(place, old ? `${chosen.name}, as of ${timeFormat().format(updated)}` : chosen.name)
  }

  function showWeather(): void {
    const w = host.weather()
    const chosen = host.settings().place
    const problem = host.weatherProblem()
    const shown = !!w && !!chosen
    // The button may be holding the keyboard focus, so only touch it when it really changes.
    if (choose.hidden !== !!chosen) choose.hidden = !!chosen
    weather.hidden = !shown
    setText(note, !chosen || shown ? '' : (problem ?? 'Looking at the sky…'))
    note.hidden = !note.textContent
    if (!w || !chosen) return

    const kind = `${w.sky}-${w.night}`
    if (art.dataset.kind !== kind) {
      art.dataset.kind = kind
      art.innerHTML = skyArt(w.sky, w.night)
      animate(art, [{ opacity: 0 }, { opacity: 1 }], { duration: 900 })
    }
    setText(now, degrees(w.temperature))
    setText(word, skyWord(w.sky, w.night))
    range.replaceChildren(
      h('span', { class: 'clock-spoken' }, `High ${degrees(w.high)}, low ${degrees(w.low)}`),
      h('span', { ariaHidden: 'true' }, `↑${degrees(w.high)} ↓${degrees(w.low)}`))
    showAge()
  }

  showWeather()
  showTime()
  // Timers stand still while the computer sleeps.
  document.addEventListener('visibilitychange', showTime)
  addEventListener('focus', showTime)

  return {
    refresh(change) {
      if (change === 'weather' || change === 'settings') showWeather()
      if (change === 'day') showTime()
    },
  }
}

function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text
}

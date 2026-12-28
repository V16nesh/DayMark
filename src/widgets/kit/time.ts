import './time.css'
import { formatHour, formatRange, formatTime } from '../../core/format'
import { h } from './dom'

/*
 * Picking times without typing: a track to drag on, and small steps for the exact minute.
 * Works on its own, outside of .kit, so any page can use it.
 */

const STEP = 15
const DAY = 1440
/** The track runs on to 6 in the morning, so an evening can go past midnight. */
const RANGE_SPAN = 30 * 60
const LENGTHS: [minutes: number, label: string][] = [[30, '30 min'], [60, '1 h'], [90, '1.5 h'], [120, '2 h']]

export const minutesOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
export const timeOf = (minutes: number): string => {
  const m = ((minutes % DAY) + DAY) % DAY
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}
/** Minutes between two times; an end that is not later is on the next day. */
export const lengthOf = (start: string, end: string): number => {
  const length = minutesOf(end) - minutesOf(start)
  return length > 0 ? length : length + DAY
}
/** The next mark in a direction: 7:52 goes to 8:00 or 7:45, not to 8:07. */
export const stepped = (minutes: number, by: number, step = STEP): number =>
  (by > 0 ? Math.floor(minutes / step) + 1 : Math.ceil(minutes / step) - 1) * step
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))
const snap = (n: number) => Math.round(n / STEP) * STEP

export function lengthText(minutes: number): string {
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60]
  return [hours ? `${hours} h` : '', rest ? `${rest} min` : ''].filter(Boolean).join(' ')
}

export interface TimeRange { el: HTMLElement; set(start: string, end: string): void }
export interface TimeOne { el: HTMLElement; set(value: string): void }

/** One of the knobs on the track. Arrows move by a quarter of an hour, Page keys by an hour. */
function knob(name: string, className: string, move: (by: number, step: number) => void, edge: (last: boolean) => void): HTMLElement {
  const el = h('div', { class: `time-knob ${className}`, tabIndex: 0, attrs: { role: 'slider', 'aria-label': name } })
  el.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -1, PageUp: 1 }[e.key]
    if (by) move(by, e.key.startsWith('Page') || e.shiftKey ? 60 : STEP)
    else if (e.key === 'Home' || e.key === 'End') edge(e.key === 'End')
    else return
    e.preventDefault()
    e.stopPropagation()
  })
  return el
}
function describe(el: HTMLElement, value: number, low: number, high: number, text: string): void {
  el.ariaValueNow = String(value)
  el.ariaValueMin = String(low)
  el.ariaValueMax = String(high)
  el.ariaValueText = text
}

/** "−  14:00  +" */
function stepper(name: string, step: (by: number) => void) {
  const value = h('output', { class: 'time-value' })
  const button = (by: number, label: string, sign: string) => {
    const b = h('button', { type: 'button', class: 'time-step', ariaLabel: `${name} ${label}` }, sign)
    b.addEventListener('click', () => step(by))
    return b
  }
  return {
    el: h('div', { class: 'time-stepper', attrs: { role: 'group', 'aria-label': name } }, button(-1, 'earlier', '−'), value, button(1, 'later', '+')),
    show(text: string) { if (value.textContent !== text) value.textContent = text },
  }
}

function track(span: number, ...children: HTMLElement[]) {
  const marks: HTMLElement[] = []
  for (let hour = 1; hour * 60 < span; hour++) {
    const main = hour % 6 === 0
    const mark = h('span', { class: main ? 'time-mark time-main' : 'time-mark' }, main ? h('span', {}, formatHour(hour % 24)) : null)
    mark.style.left = `${(hour * 60 / span) * 100}%`
    marks.push(mark)
  }
  const lane = h('div', { class: 'time-lane' }, h('div', { class: 'time-marks', ariaHidden: 'true' }, ...marks), ...children)
  return {
    el: h('div', { class: 'time-track' }, lane),
    at(e: PointerEvent): number {
      const box = lane.getBoundingClientRect()
      return ((e.clientX - box.left) / box.width) * span
    },
  }
}

/** Follows the pointer from press to release. begin() says what to do with each position, or null to ignore the press. */
function draggable(el: HTMLElement, at: (e: PointerEvent) => number, begin: (e: PointerEvent, minute: number) => ((minute: number) => void) | null): void {
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    const move = begin(e, at(e))
    if (!move) return
    e.preventDefault()
    el.setPointerCapture(e.pointerId)
    el.classList.add('time-held')
    const onMove = (ev: PointerEvent) => move(at(ev))
    const end = () => {
      el.classList.remove('time-held')
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', end)
      el.removeEventListener('pointercancel', end)
    }
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', end)
  })
}

/** A start and an end, 'HH:MM'. An end that is earlier than the start is on the next day. */
export function timeRange({ start, end, onChange }: { start: string; end: string; onChange(start: string, end: string): void }): TimeRange {
  let from = minutesOf(start)
  let length = lengthOf(start, end)
  const put = (nextFrom: number, nextLength: number) => {
    const a = clamp(nextFrom, 0, DAY - STEP)
    const b = clamp(nextLength, STEP, DAY - STEP)
    if (a === from && b === length) return
    from = a
    length = b
    show()
    onChange(timeOf(from), timeOf(from + length))
  }
  /** Moves one end and leaves the other where it is. */
  const setStart = (minute: number) => {
    const a = clamp(minute, Math.max(0, from + length - DAY + STEP), Math.min(from + length, DAY) - STEP)
    put(a, from + length - a)
  }
  const setEnd = (minute: number) => put(from, minute - from)

  const startKnob = knob('Start', 'time-start', (by, step) => setStart(stepped(from, by, step)), (last) => setStart(last ? DAY : 0))
  const endKnob = knob('End', 'time-end', (by, step) => setEnd(stepped(from + length, by, step)), (last) => setEnd(last ? from + DAY : 0))
  const block = knob('Whole time', 'time-block', (by, step) => put(stepped(from, by, step), length), (last) => put(last ? DAY : 0, length))
  const lane = track(RANGE_SPAN, block, startKnob, endKnob)
  draggable(lane.el, lane.at, (e, minute) => {
    const target = e.target as Element
    if (target === startKnob || target === endKnob) {
      ;(target as HTMLElement).focus({ preventScroll: true })
      const off = minute - (target === startKnob ? from : from + length)
      return target === startKnob ? (m) => setStart(snap(m - off)) : (m) => setEnd(snap(m - off))
    }
    block.focus({ preventScroll: true })
    // A press beside the block brings it there; a press on it only takes hold.
    if (target !== block) put(snap(minute), length)
    const off = minute - from
    return (m) => put(snap(m - off), length)
  })

  const starts = stepper('Start', (by) => put(stepped(from, by), length))
  const ends = stepper('End', (by) => setEnd(stepped(from + length, by)))
  const lengths = LENGTHS.map(([minutes, label]) => {
    const b = h('button', { type: 'button', class: 'time-chip' }, label)
    b.addEventListener('click', () => put(from, minutes))
    return { minutes, b }
  })
  const total = h('span', { class: 'time-total' })

  function show(): void {
    const to = from + length
    const [a, b] = [timeOf(from), timeOf(to)]
    const right = Math.min(to, RANGE_SPAN)
    block.style.left = startKnob.style.left = `${(from / RANGE_SPAN) * 100}%`
    block.style.width = `${((right - from) / RANGE_SPAN) * 100}%`
    endKnob.style.left = `${(right / RANGE_SPAN) * 100}%`
    const nextDay = to >= DAY ? ', next day' : ''
    describe(startKnob, from, 0, DAY - STEP, formatTime(a))
    describe(endKnob, to, from + STEP, from + DAY - STEP, formatTime(b) + nextDay)
    describe(block, from, 0, DAY - STEP, formatRange(a, b) + nextDay)
    starts.show(formatTime(a))
    ends.show(formatTime(b))
    total.textContent = `${lengthText(length)}${to > DAY ? ', past midnight' : ''}`
    for (const l of lengths) l.b.ariaPressed = String(l.minutes === length)
  }
  show()
  return {
    el: h('div', { class: 'time' },
      h('div', { class: 'time-row' }, starts.el, h('div', { class: 'time-until' }, h('span', { class: 'time-to' }, 'to'), ends.el), total),
      lane.el,
      h('div', { class: 'time-chips', attrs: { role: 'group', 'aria-label': 'Length' } }, ...lengths.map((l) => l.b))),
    set(nextStart, nextEnd) {
      from = minutesOf(nextStart)
      length = lengthOf(nextStart, nextEnd)
      show()
    },
  }
}

/** A single time, 'HH:MM'. */
export function timeOne({ value, onChange, label = 'Time' }: { value: string; onChange(value: string): void; label?: string }): TimeOne {
  let at = minutesOf(value)
  const put = (minute: number) => {
    const next = clamp(minute, 0, DAY - STEP)
    if (next === at) return
    at = next
    show()
    onChange(timeOf(at))
  }
  const handle = knob(label, 'time-single', (by, step) => put(stepped(at, by, step)), (last) => put(last ? DAY : 0))
  const lane = track(DAY, handle)
  draggable(lane.el, lane.at, (e, minute) => {
    handle.focus({ preventScroll: true })
    const off = e.target === handle ? minute - at : 0
    if (!off) put(snap(minute))
    return (m) => put(snap(m - off))
  })
  const steps = stepper(label, (by) => put(stepped(at, by)))
  function show(): void {
    handle.style.left = `${(at / DAY) * 100}%`
    describe(handle, at, 0, DAY - STEP, formatTime(timeOf(at)))
    steps.show(formatTime(timeOf(at)))
  }
  show()
  return {
    el: h('div', { class: 'time' }, h('div', { class: 'time-row' }, steps.el), lane.el),
    set(next) {
      at = minutesOf(next)
      show()
    },
  }
}

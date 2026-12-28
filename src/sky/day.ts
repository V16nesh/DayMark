import type { AgendaItem, DayKey, HabitMark, Place, SpecialDay } from '../shared/types'

/* Pure maths behind the valley: where the sun stands, what colour the air has, where things hang. */

/** Hours since midnight. */
export type Hour = number
export const toHour = (time: string): Hour => Number(time.slice(0, 2)) + Number(time.slice(3, 5)) / 60

export interface SunTimes {
  rise: Hour
  set: Hour
}

const RAD = Math.PI / 180
const HIGH_AND_LOW = { rise: 6.5, set: 19 }

/** Sunrise and sunset in local hours, good to a few minutes. @param offset local time minus UTC, in hours */
export function sunTimes(day: DayKey, place: Pick<Place, 'latitude' | 'longitude'> | null, offset: number): SunTimes {
  if (!place) return HIGH_AND_LOW
  const [y, m, d] = day.split('-').map(Number)
  const n = (Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 86_400_000
  const b = ((n - 81) * 360) / 365 * RAD
  const equation = (9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b)) / 60
  const tilt = 23.44 * RAD * Math.sin(b)
  const lat = place.latitude * RAD
  const cos = (Math.sin(-0.833 * RAD) - Math.sin(lat) * Math.sin(tilt)) / (Math.cos(lat) * Math.cos(tilt))
  const noon = 12 - place.longitude / 15 - equation + offset
  // Polar day and night still get a short night and a short day, so the timeline keeps its shape.
  const half = Math.min(11, Math.max(1, Math.acos(Math.min(1, Math.max(-1, cos))) / RAD / 15))
  const middle = Math.min(23 - half, Math.max(half + 1, noon))
  return { rise: middle - half, set: middle + half }
}

/** 0 new moon, 0.5 full moon. */
export function moonPhase(day: DayKey): number {
  const [y, m, d] = day.split('-').map(Number)
  const days = (Date.UTC(y, m - 1, d, 21) - Date.UTC(2000, 0, 6, 18, 14)) / 86_400_000
  const phase = (days / 29.530588853) % 1
  return phase < 0 ? phase + 1 : phase
}

export type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb

export interface Air {
  top: Rgb
  middle: Rgb
  horizon: Rgb
  /** Light of the sun or the moon. */
  light: Rgb
  /** 0 night, 1 full day */
  daylight: number
}

const air = (top: string, middle: string, horizon: string, light: string, daylight: number): Air => ({ top: rgb(top), middle: rgb(middle), horizon: rgb(horizon), light: rgb(light), daylight })
const NIGHT = air('#0a1130', '#1c2a5c', '#5563a0', '#dfe8ff', 0)
/** Clear, soft colours: indigo night, blue day, and apricot and rose at both ends. */
const LIGHTS = [
  NIGHT,
  air('#182052', '#454c90', '#a98bb8', '#ffe1d4', 0.15),
  air('#3d5a9e', '#8f8fc4', '#ffc2a2', '#ffe0c2', 0.5),
  air('#3a72b4', '#74a8d8', '#d3e4f0', '#fff3e0', 0.9),
  air('#336bb0', '#6aa3d8', '#c4ddf0', '#ffffff', 1),
  air('#3f649f', '#8f94bd', '#ffd0a4', '#fff0d8', 0.85),
  air('#2c367c', '#91588f', '#ff9c7c', '#ffd9b8', 0.45),
  air('#151d4e', '#443c80', '#a96a9a', '#ffd8cc', 0.12),
  NIGHT,
]

const smooth = (t: number) => t * t * (3 - 2 * t)
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as Rgb

export function airAt(hour: Hour, { rise, set }: SunTimes): Air {
  const noon = (rise + set) / 2
  const edge = Math.min(1.7, (noon - rise) * 0.6)
  const at = [Math.max(0, rise - 1.7), rise - 0.9, rise + 0.1, rise + edge, noon, set - edge, set - 0.1, set + 0.9, Math.min(24, set + 1.9)]
  let i = 0
  while (i < at.length - 2 && hour > at[i + 1]) i++
  const t = smooth(Math.min(1, Math.max(0, (hour - at[i]) / Math.max(0.01, at[i + 1] - at[i]))))
  const a = LIGHTS[i]
  const b = LIGHTS[i + 1]
  return { top: mix(a.top, b.top, t), middle: mix(a.middle, b.middle, t), horizon: mix(a.horizon, b.horizon, t), light: mix(a.light, b.light, t), daylight: a.daylight + (b.daylight - a.daylight) * t }
}

/** Hours the sun or the moon needs from the horizon up to its path, and back down. */
const RISING = 0.75

export interface Body {
  moon: boolean
  /** Along its path over the temple, from -1 on the left to 1 on the right. */
  along: number
  /** 0 at both ends of the path, 1 in the middle. */
  height: number
  /** 0 behind the horizon, where sun and moon change places; 1 on the path. */
  up: number
}

/** One of the two is always in the sky. */
export function bodyAt(hour: Hour, { rise, set }: SunTimes): Body {
  const moon = hour < rise || hour > set
  const length = moon ? 24 - set + rise : set - rise
  const since = moon ? (hour > set ? hour - set : hour + 24 - set) : hour - rise
  const angle = (Math.PI * since) / length
  const t = Math.min(1, Math.max(0, Math.min(since, length - since) / RISING))
  return { moon, along: -Math.cos(angle), height: Math.sin(angle), up: t * t * (3 - 2 * t) }
}

/** The timeline leaves out the small hours unless something happens then. */
export function firstHour(items: AgendaItem[], now: Hour): Hour {
  return Math.max(0, Math.min(5, Math.floor(now), ...items.filter((e) => e.start).map((e) => Math.floor(toHour(e.start!)))))
}

export interface Lantern {
  item: AgendaItem
  /** Pixels from the left end of the timeline. */
  x: number
  /** Where its light line ends. */
  to: number
  /** 0 is the lower one, 1 the upper; -1 when there is no room for a sign. */
  row: number
  /** Left edge of the sign: at x, or further left when it would stick out at the end of the day. */
  left: number
}

/** Hangs signs in two rows so that none covers another. */
export function hangLanterns(items: AgendaItem[], from: Hour, width: number, signWidth: (item: AgendaItem) => number): Lantern[] {
  const rows: [number, number][][] = [[], []]
  const at = (hour: Hour) => ((hour - from) / (24 - from)) * width
  return items
    .filter((item) => item.start !== null)
    .map((item) => {
      const start = toHour(item.start!)
      const end = item.end === null ? start : toHour(item.end)
      const x = at(start)
      const w = signWidth(item)
      const left = Math.max(0, Math.min(x, width - w))
      const row = w > width ? -1 : [1, 0].find((r) => rows[r].every(([a, b]) => left > b + 6 || left + w < a - 6)) ?? -1
      if (row >= 0) rows[row].push([left, left + w])
      return { item, x, to: end < start ? width : at(end), row, left }
    })
}

const SPECIAL = { newyear: 'Happy New Year', leapday: 'Happy leap day', birthday: 'Happy birthday' }

export function greeting(hour: Hour, special: SpecialDay = null): string {
  if (special) return SPECIAL[special]
  if (hour < 5) return 'Still up?'
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return hour < 22 ? 'Good evening' : 'Good night'
}

/** How the day's habits are going, in one short line. */
export function habitLine(marks: HabitMark[]): string {
  const lit = marks.filter((m) => m.done).length
  if (marks.length === 0) return ''
  if (lit === marks.length) return 'All habits done'
  return `${lit} of ${marks.length} habits done`
}


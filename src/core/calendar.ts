import type { DayInfo, DayKey, SpecialDay } from '../shared/types'

/*
 * All arithmetic happens on UTC day numbers, so daylight saving can never
 * add or drop a day. Local time is consulted once, in todayKey().
 */

const DAY_MS = 86_400_000
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December',
]

const pad = (n: number, width: number) => String(n).padStart(width, '0')
const format = (y: number, m: number, d: number): DayKey => `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`

export const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0

/** Days since 1970-01-01. setUTCFullYear, because Date.UTC reads years 0-99 as 19xx. */
function toDayNumber(year: number, month: number, day: number): number {
  return new Date(0).setUTCFullYear(year, month - 1, day) / DAY_MS
}

/** Year, month and day of a key, or null if it is not a real date. */
export function parseKey(key: unknown): [year: number, month: number, day: number] | null {
  const match = typeof key === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(key) : null
  if (!match) return null
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(toDayNumber(year, month, day) * DAY_MS)
  const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  return real ? [year, month, day] : null
}

function requireKey(key: DayKey): [number, number, number] {
  const parts = parseKey(key)
  if (!parts) throw new RangeError(`Not a calendar date: ${String(key)}`)
  return parts
}

/** Whole days since 1970-01-01, negative before it. */
export const dayNumber = (key: DayKey): number => toDayNumber(...requireKey(key))

/** The user's local calendar date. */
export function todayKey(now: Date = new Date()): DayKey {
  return format(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

export function addDays(key: DayKey, n: number): DayKey {
  const date = new Date((dayNumber(key) + n) * DAY_MS)
  return format(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
}

/** Whole days from b to a: negative if a is earlier, 0 if equal. */
export const compareDays = (a: DayKey, b: DayKey): number => dayNumber(a) - dayNumber(b)

/** 0 = Sunday. 1 January 1970 was a Thursday. */
export const weekdayOf = (key: DayKey): number => (((dayNumber(key) + 4) % 7) + 7) % 7

/** 'MM-DD', where 02-29 is allowed. */
export const isBirthday = (value: unknown): value is string =>
  typeof value === 'string' && parseKey(`2000-${value}`) !== null

function specialDay(year: number, month: number, day: number, birthday: string | null): SpecialDay {
  const today = `${pad(month, 2)}-${pad(day, 2)}`
  const observed = birthday === '02-29' && !isLeapYear(year) ? '02-28' : birthday
  // A birthday is personal, so it wins over the other two.
  if (observed === today) return 'birthday'
  if (today === '01-01') return 'newyear'
  if (today === '02-29') return 'leapday'
  return null
}

/** ISO 8601: a week belongs to the year that holds its Thursday. */
function isoWeekOf(number: number, weekday: number): number {
  const thursday = number + 4 - (weekday || 7)
  const year = new Date(thursday * DAY_MS).getUTCFullYear()
  return Math.floor((thursday - toDayNumber(year, 1, 1)) / 7) + 1
}

export function dayInfo(key: DayKey, birthday: string | null): DayInfo {
  const [year, month, day] = requireKey(key)
  const number = toDayNumber(year, month, day)
  const weekday = new Date(number * DAY_MS).getUTCDay()
  const dayOfYear = number - toDayNumber(year, 1, 1) + 1
  const daysInYear = isLeapYear(year) ? 366 : 365
  return {
    key,
    year,
    month,
    day,
    weekday,
    weekdayName: WEEKDAYS[weekday],
    monthName: MONTHS[month - 1],
    dayOfYear,
    daysInYear,
    daysLeft: daysInYear - dayOfYear,
    isoWeek: isoWeekOf(number, weekday),
    special: specialDay(year, month, day, birthday),
  }
}

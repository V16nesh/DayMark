import type { AgendaItem, DayKey } from '../shared/types'
import { addDays, dayNumber } from './calendar'

/*
 * How times and dates are written for the reader. No locale is given, so the
 * system decides about 12 or 24 hours and the order of day and month.
 * Stored values stay 'HH:MM' and 'YYYY-MM-DD'. Everything is formatted in UTC,
 * because these are plain clock and calendar values without a time zone.
 */
const inUtc = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' })
const clock = inUtc({ hour: 'numeric', minute: '2-digit' })
const date = inUtc({ day: 'numeric', month: 'long' })
const weekday = inUtc({ weekday: 'long' })
const month = inUtc({ month: 'long' })

const timeAsDate = (time: string) => new Date(Date.UTC(2000, 0, 1, Number(time.slice(0, 2)), Number(time.slice(3, 5))))
const dayAsDate = (day: DayKey) => new Date(dayNumber(day) * 86_400_000)

/** 'HH:MM' as the reader writes it: "19:00" or "7:00 PM". */
export const formatTime = (time: string): string => clock.format(timeAsDate(time))

/** "19:00–21:00", or "7:00 – 9:00 PM" with AM or PM said once where one is enough. */
export function formatRange(start: string, end: string): string {
  if (!twelveHour) return `${formatTime(start)}–${formatTime(end)}`
  // Past midnight the end belongs to the next day, which would add dates to the text.
  if (end <= start) return `${formatTime(start)} – ${formatTime(end)}`
  return clock.formatRange(timeAsDate(start), timeAsDate(end))
}

/** The time column of an event. */
export function formatEventTime(item: AgendaItem, withEnd = true): string {
  if (item.start === null) return 'All day'
  return withEnd && item.end ? formatRange(item.start, item.end) : formatTime(item.start)
}

export const twelveHour = clock.resolvedOptions().hour12 === true

const hourOnly = inUtc({ hour: 'numeric' })
/** A mark on a scale of hours, 0 to 23: "15:00" or "3 PM". */
export const formatHour = (hour: number): string =>
  twelveHour ? hourOnly.format(new Date(Date.UTC(2000, 0, 1, hour))) : formatTime(`${String(hour).padStart(2, '0')}:00`)

/** "14 January" or "January 14". */
export const formatDate = (day: DayKey): string => date.format(dayAsDate(day))
export const formatWeekday = (day: DayKey): string => weekday.format(dayAsDate(day))
const weekdayShort = inUtc({ weekday: 'short' })
/** "Mon" */
export const formatWeekdayShort = (day: DayKey): string => weekdayShort.format(dayAsDate(day))
/** For a reminder: "14:30", "Tomorrow, 14:30", "Friday, 25 December, 14:30". Without a start it is the day alone. */
export function formatWhen(day: DayKey, start: string | null, today: DayKey): string {
  const name = day === today ? 'Today' : day === addDays(today, 1) ? 'Tomorrow' : `${formatWeekday(day)}, ${formatDate(day)}`
  if (start === null) return name
  return day === today ? formatTime(start) : `${name}, ${formatTime(start)}`
}
/** 1 to 12. */
export const formatMonth = (number: number): string => month.format(new Date(Date.UTC(2000, number - 1, 1)))

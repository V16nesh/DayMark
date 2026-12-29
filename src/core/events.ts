import type { AgendaItem, DayKey, EventColor, EventData, OwnEvent, Repeat } from '../shared/types'
import { addDays, compareDays, dayNumber, parseKey } from './calendar'
import { newId } from './ids'

export const MAX_TITLE = 200
export const MAX_NOTES = 2000
export const COLORS: readonly EventColor[] = ['blue', 'gold', 'rose', 'green', 'violet']
export const REPEATS: readonly Repeat[] = ['none', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly']

export const emptyEvents = (): EventData => ({ items: [] })

const clip = (text: unknown, most: number) => (typeof text === 'string' ? Array.from(text.trim()).slice(0, most).join('').trimEnd() : '')
const clock = (value: unknown): string | null => (typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : null)
const weekday = (day: DayKey) => (((dayNumber(day) + 4) % 7) + 7) % 7

/** Makes any event-like thing whole, or null when it has no title or day. */
function tidy(raw: Record<string, unknown>, id: string): OwnEvent | null {
  const title = clip(raw.title, MAX_TITLE).replace(/\s+/g, ' ')
  if (!title || !parseKey(raw.day)) return null
  const day = raw.day as DayKey
  const start = clock(raw.start)
  const lastDay = parseKey(raw.lastDay) && compareDays(raw.lastDay as DayKey, day) > 0 ? (raw.lastDay as DayKey) : day
  const remind = raw.remind
  return {
    id, title, day, start,
    end: start === null ? null : clock(raw.end),
    lastDay: start === null ? lastDay : day,
    repeat: REPEATS.includes(raw.repeat as Repeat) ? (raw.repeat as Repeat) : 'none',
    until: parseKey(raw.until) ? (raw.until as DayKey) : null,
    except: Array.isArray(raw.except) ? [...new Set(raw.except.filter((d): d is DayKey => !!parseKey(d)))] : [],
    color: COLORS.includes(raw.color as EventColor) ? (raw.color as EventColor) : 'blue',
    place: clip(raw.place, MAX_TITLE),
    notes: clip(raw.notes, MAX_NOTES),
    remind: typeof remind === 'number' && Number.isInteger(remind) && remind >= 0 && remind <= 40_320 ? remind : null,
  }
}

/** Adds an event, or replaces the one with this id. Unchanged when title or day are missing. */
export function saveEvent(data: EventData, event: Partial<OwnEvent>): EventData {
  const old = data.items.find((e) => e.id === event.id)
  const next = tidy({ ...old, ...event }, old?.id ?? newId('e'))
  if (!next) return data
  if (old && old.day !== next.day && old.repeat === next.repeat) next.except = next.except.map((day) => shifted(day, old.day, next))
  return { items: old ? data.items.map((e) => (e === old ? next : e)) : [...data.items, next] }
}

/** A deleted day of a series that was moved: the day it has now in the same week or month, so it stays deleted. */
function shifted(day: DayKey, was: DayKey, { day: now, repeat }: OwnEvent): DayKey {
  const inWeek = (d: DayKey) => (weekday(d) + 6) % 7
  if (repeat === 'weekly' && weekday(day) === weekday(was)) return addDays(day, inWeek(now) - inWeek(was))
  if (repeat !== 'monthly' || !sameDate(was, day)) return day
  const first: DayKey = `${day.slice(0, 8)}01`
  for (let d = first; d.slice(0, 7) === first.slice(0, 7); d = addDays(d, 1)) if (sameDate(now, d)) return d
  return day
}

/** Removes the event, or only one day of a repeating one. */
export function removeEvent(data: EventData, id: string, only?: DayKey): EventData {
  const event = data.items.find((e) => e.id === id)
  if (!event) return data
  if (only === undefined || event.repeat === 'none') return { items: data.items.filter((e) => e !== event) }
  return { items: data.items.map((e) => (e === event ? { ...e, except: [...new Set([...e.except, only])] } : e)) }
}

/** True when an occurrence of the event begins on this day. */
export function beginsOn(e: OwnEvent, day: DayKey): boolean {
  if (compareDays(day, e.day) < 0 || (e.until !== null && compareDays(day, e.until) > 0) || e.except.includes(day)) return false
  if (day === e.day) return true
  switch (e.repeat) {
    case 'daily': return true
    case 'weekdays': return weekday(day) !== 0 && weekday(day) !== 6
    case 'weekly': return weekday(day) === weekday(e.day)
    // The 31st, or 29 February, falls on the last day of a shorter month.
    case 'monthly': return sameDate(e.day, day)
    case 'yearly': return day.slice(5, 7) === e.day.slice(5, 7) && sameDate(e.day, day)
    default: return false
  }
}
function sameDate(from: DayKey, day: DayKey): boolean {
  return day.slice(8) === from.slice(8) || (day.slice(8) < from.slice(8) && addDays(day, 1).slice(8) === '01')
}

/** The user's own events on one day, in the same form as those from a connected calendar. */
export function ownAgenda(data: EventData, day: DayKey): AgendaItem[] {
  const found: AgendaItem[] = []
  for (const e of data.items) {
    const about = { title: e.title, own: e.id, color: e.color, place: e.place }
    if (e.start === null) {
      const length = dayNumber(e.lastDay) - dayNumber(e.day)
      for (let back = 0; back <= length; back++) {
        const first = addDays(day, -back)
        if (beginsOn(e, first)) { found.push({ ...about, id: `${e.id}:${first}`, first, start: null, end: null }); break }
      }
      continue
    }
    if (beginsOn(e, day)) found.push({ ...about, id: `${e.id}:${day}`, first: day, start: e.start, end: e.end })
    // Past midnight: the rest shows on the next day.
    const before = addDays(day, -1)
    if (e.end !== null && e.end < e.start && e.end !== '00:00' && beginsOn(e, before)) found.push({ ...about, id: `${e.id}:${before}`, first: before, start: '00:00', end: e.end })
  }
  return found
}

/**
 * One day's events from the connected calendars and the user's own together.
 * What was also added to Google Calendar comes back from there. The own one stays, because it can be changed.
 * Only an exact copy is left out: after a change on one side both show, as they really differ.
 */
export function joinAgenda(connected: AgendaItem[], own: AgendaItem[]): AgendaItem[] {
  // Without an end, Google was given an hour.
  const end = (e: AgendaItem) => e.end ?? (e.start && `${String((Number(e.start.slice(0, 2)) + 1) % 24).padStart(2, '0')}${e.start.slice(2)}`)
  const key = (e: AgendaItem) => JSON.stringify([e.title, e.start, end(e)])
  const mine = new Set(own.map(key))
  return connected
    .filter((e) => !mine.has(key(e)))
    .concat(own)
    .sort((a, b) => (a.start ?? '').localeCompare(b.start ?? '') || a.title.localeCompare(b.title))
}

export interface Reminder {
  /** Same for the same occurrence at the same time, so it is given once, and again after the event was moved. */
  key: string
  title: string
  start: string | null
  day: DayKey
  place: string
  /** Milliseconds since 1970, by the local clock. All-day events count from 9 in the morning. */
  at: number
}

/** Reminders that fall after `from`, up to and including `to`. */
export function remindersBetween(data: EventData, from: number, to: number): Reminder[] {
  const due: Reminder[] = []
  for (const e of data.items) {
    if (e.remind === null) continue
    const ahead = e.remind * 60_000
    const key = (ms: number): DayKey => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
    const last = key(to + ahead)
    for (let day = key(from + ahead); compareDays(day, last) <= 0; day = addDays(day, 1)) {
      if (!beginsOn(e, day)) continue
      const [y, m, d] = day.split('-').map(Number)
      const [hour, minute] = (e.start ?? '09:00').split(':').map(Number)
      const at = new Date(y, m - 1, d, hour, minute).getTime() - ahead
      if (at > from && at <= to) due.push({ key: `${e.id}:${day}:${at}`, title: e.title, start: e.start, day, place: e.place, at })
    }
  }
  return due.sort((a, b) => a.at - b.at)
}

/** Keeps every event that makes sense, and drops the rest. */
export function parseEvents(raw: unknown): EventData {
  const list = typeof raw === 'object' && raw !== null ? (raw as { items?: unknown }).items : null
  const items = new Map<string, OwnEvent>()
  for (const item of Array.isArray(list) ? list : []) {
    if (typeof item !== 'object' || item === null) continue
    const fields = item as Record<string, unknown>
    const event = typeof fields.id === 'string' && fields.id && !items.has(fields.id) ? tidy(fields, fields.id) : null
    if (event) items.set(event.id, event)
  }
  return { items: [...items.values()] }
}

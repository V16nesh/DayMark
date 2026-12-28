import { addDays, compareDays } from '../core/calendar'
import { formatDate, formatEventTime, formatTime, formatWeekday } from '../core/format'
import type { AgendaItem, DayKey } from '../shared/types'

/** Pure logic behind the events widget: what comes when, and how to say it. */

export interface Entry {
  item: AgendaItem
  day: DayKey
  /** Last day it covers, if that is later than the day it is listed under. */
  until: DayKey | null
  state: 'past' | 'now' | 'ahead'
}
export interface DayGroup { day: DayKey; entries: Entry[] }
export interface Upcoming {
  groups: DayGroup[]
  /** What is on now, else the next thing with a time, else the next all-day event. */
  lead: Entry | null
}

export const DAYS_SHOWN = 30

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
const minuteOfDay = (now: Date) => now.getHours() * 60 + now.getMinutes()

function stateOf(item: AgendaItem, isToday: boolean, now: number): Entry['state'] {
  if (!isToday || item.start === null) return 'ahead'
  const start = minutes(item.start)
  if (now < start) return 'ahead'
  // No end means it either has no length or runs on past today.
  if (item.end === null) return now === start ? 'now' : 'past'
  const end = minutes(item.end)
  return end <= start || now < end ? 'now' : 'past'
}

export function upcoming(agenda: (day: DayKey) => AgendaItem[], today: DayKey, now: Date): Upcoming {
  const seen = new Map<string, Entry>()
  const groups: DayGroup[] = []
  for (let i = 0; i < DAYS_SHOWN; i++) {
    const day = addDays(today, i)
    const entries: Entry[] = []
    for (const item of agenda(day)) {
      const before = seen.get(item.id)
      if (before) {
        // One event over several days is listed once. One that ends in the small hours needs no "until".
        if (before.item.end === null) before.until = day
        continue
      }
      const entry: Entry = { item, day, until: null, state: stateOf(item, i === 0, minuteOfDay(now)) }
      seen.set(item.id, entry)
      entries.push(entry)
    }
    if (entries.length > 0) groups.push({ day, entries })
  }
  for (const entry of seen.values()) {
    // It started today, has a time, and is still running into another day.
    if (entry.until && entry.state === 'past') entry.state = 'now'
  }
  const all = groups.flatMap((g) => g.entries)
  const timed = all.filter((e) => e.item.start !== null)
  const lead = timed.filter((e) => e.state === 'now').at(-1) ?? timed.find((e) => e.state === 'ahead') ??
    all.find((e) => e.state === 'ahead') ?? null
  return { groups, lead }
}

/** One day on its own, for when the dashboard looks at another day. */
export const dayEntries = (agenda: (day: DayKey) => AgendaItem[], day: DayKey): Entry[] =>
  agenda(day).map((item) => ({ item, day, until: null, state: 'ahead' }))

export function dayName(day: DayKey, today: DayKey): string {
  const away = compareDays(day, today)
  if (away === 0) return 'Today'
  if (away === 1) return 'Tomorrow'
  if (away === -1) return 'Yesterday'
  return formatWeekday(day)
}

function distance(mins: number): string {
  if (mins < 1) return 'now'
  if (mins < 60) return `in ${mins} min`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m === 0 ? `in ${h} h` : `in ${h} h ${m} min`
}

/** The sentence under the lead event. */
export function whenText(entry: Entry, today: DayKey, now: Date): string {
  const { item, day, until } = entry
  if (item.start === null) {
    const start = day === today ? 'All day today' : `${dayName(day, today)}, all day`
    return until ? `${dayName(day, today)}, until ${formatDate(until)}` : start
  }
  if (entry.state === 'now') return item.end ? `Until ${formatTime(item.end)}` : until ? `Until ${formatDate(until)}` : 'Right now'
  if (day === today) return `${formatTime(item.start)}, ${distance(minutes(item.start) - minuteOfDay(now))}`
  return `${dayName(day, today)}, ${formatEventTime(item)}`
}

export function syncedText(syncedAt: string | null, now: Date): string {
  const then = syncedAt ? Date.parse(syncedAt) : NaN
  if (Number.isNaN(then)) return 'Not synced yet'
  const mins = Math.max(0, Math.round((now.getTime() - then) / 60_000))
  if (mins < 1) return 'Synced just now'
  if (mins < 60) return `Synced ${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `Synced ${hours} h ago`
  const days = Math.round(hours / 24)
  return days === 1 ? 'Synced yesterday' : `Synced ${days} days ago`
}

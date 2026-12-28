import ICAL from 'ical.js'
import type { AgendaItem, DayKey } from '../shared/types'
import { dayNumber } from './calendar'

/*
 * ical.js reads the file and works out recurrence rules. Exclusions and moved
 * occurrences are matched here by exact time, and each series is walked once
 * and remembered, so asking for the next thirty days costs almost nothing.
 *
 * Never log or rethrow anything from here: feeds are private.
 */

/** Timed events use milliseconds since 1970, all-day events whole days since 1970. End is exclusive. */
interface Occurrence { uid: string; title: string; allDay: boolean; start: number; end: number }

/** Reads wall-clock time in whatever zone the property names. */
type Clock = (time: ICAL.Time) => number

/** Stops rules such as "every second, forever" from filling memory. */
const MAX_OCCURRENCES = 40_000
const DAY_MS = 86_400_000

const zoneFormats = new Map<string, Intl.DateTimeFormat | null>()
function zoneFormat(tzid: string): Intl.DateTimeFormat | null {
  let format = zoneFormats.get(tzid)
  if (format === undefined) {
    try {
      format = new Intl.DateTimeFormat('en-US', {
        timeZone: tzid, hourCycle: 'h23', era: 'short',
        year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
      })
    } catch { format = null }
    zoneFormats.set(tzid, format)
  }
  return format
}

function offsetAt(format: Intl.DateTimeFormat, ms: number): number {
  const part: Record<string, number> = {}
  for (const { type, value } of format.formatToParts(ms)) part[type] = Number(value)
  return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second) - Math.floor(ms / 1000) * 1000
}

const wallAsUtc = (t: ICAL.Time) => Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second)

/** Offsets only ever change on a quarter hour, and working one out is slow, so each is kept. */
function remembered(offsetOf: (wall: number) => number): (wall: number) => number {
  const known = new Map<number, number>()
  return (wall) => {
    const quarter = Math.floor(wall / 900_000)
    let offset = known.get(quarter)
    if (offset === undefined) known.set(quarter, (offset = offsetOf(quarter * 900_000)))
    return offset
  }
}

const describedZones = new WeakMap<ICAL.Timezone, (wall: number) => number>()
function describedOffset(zone: ICAL.Timezone): (wall: number) => number {
  let offset = describedZones.get(zone)
  if (!offset) {
    offset = remembered((wall) => {
      const d = new Date(wall)
      return zone.utcOffset(new ICAL.Time({
        year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(),
        hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: 0, isDate: false,
      }, zone)) * 1000
    })
    describedZones.set(zone, offset)
  }
  return offset
}

/** The clock of the zone a property is written in. It ignores the zone of the time it is given. */
function clockFor(property: ICAL.Property, root: ICAL.Component): Clock {
  const value = property.getFirstValue() as ICAL.Time | ICAL.Period | null
  const zone = (value instanceof ICAL.Period ? value.start : value)?.zone
  const tzid = property.getFirstParameter('tzid')
  let offset: ((wall: number) => number) | null = null
  if (zone === ICAL.Timezone.utcTimezone) offset = () => 0
  else if (zone && zone !== ICAL.Timezone.localTimezone) offset = describedOffset(zone)
  else if (tzid && !root.getTimeZoneByID(tzid)) {
    // Some feeds name a zone without describing it. The system usually knows it.
    const format = zoneFormat(tzid)
    if (format) offset = remembered((wall) => offsetAt(format, wall - offsetAt(format, wall)))
  }
  return (t) => {
    if (t.isDate) return Math.round(wallAsUtc(t) / DAY_MS)
    const wall = wallAsUtc(t)
    if (offset) return wall - offset(wall)
    return new Date(t.year, t.month - 1, t.day, t.hour, t.minute, t.second).getTime()
  }
}

/** Steps through a rule in plain wall-clock time: ical.js is many times slower with a zone attached. */
function walk(rule: ICAL.Recur, begin: ICAL.Time, clock: Clock): () => number | null {
  const until = rule.until
  // UNTIL is usually UTC, so it is compared here, after conversion.
  const isPast = (time: ICAL.Time, start: number): boolean => {
    if (!until) return false
    if (until.isDate) return Math.floor(wallAsUtc(time) / DAY_MS) > Math.round(wallAsUtc(until) / DAY_MS)
    if (time.isDate) return start > Math.floor(wallAsUtc(until) / DAY_MS)
    return start > (until.zone === ICAL.Timezone.utcTimezone ? wallAsUtc(until) : clock(until))
  }
  const endless = rule.clone()
  endless.until = null
  const { year, month, day, hour, minute, second, isDate } = begin
  const plain = new ICAL.Time({ year, month, day, hour, minute, second, isDate }, ICAL.Timezone.localTimezone)
  const steps = endless.iterator(plain)
  return () => {
    const time = steps.next()
    if (!time) return null
    const start = clock(time)
    return isPast(time, start) ? null : start
  }
}

/** Every date in a property that may repeat and may hold lists or periods. */
function datesIn(event: ICAL.Component, name: string, root: ICAL.Component): { start: number; isDate: boolean }[] {
  return event.getAllProperties(name).flatMap((property) => {
    const clock = clockFor(property, root)
    return property.getValues().map((value: ICAL.Time | ICAL.Period) => {
      const time = value instanceof ICAL.Period ? value.start : value
      return { start: clock(time), isDate: time.isDate }
    })
  })
}

class Series {
  private readonly found: Occurrence[] = []
  private readonly rules: { next: number | null; advance(): number | null }[]
  private readonly seen = new Set<number>()

  get allDay(): boolean { return this.first.allDay }

  constructor(
    private readonly first: Occurrence,
    rules: (() => number | null)[],
    extra: number[],
    private readonly skip: (start: number) => boolean,
  ) {
    this.rules = rules.map((advance) => ({ next: advance(), advance }))
    for (const start of [first.start, ...extra]) this.add(start)
  }

  private add(start: number): void {
    if (this.seen.has(start)) return
    this.seen.add(start)
    if (!this.skip(start)) this.found.push({ ...this.first, start, end: start + this.first.end - this.first.start })
  }

  /** Occurrences touching [from, to). */
  between(from: number, to: number): Occurrence[] {
    for (const rule of this.rules) {
      while (rule.next !== null && rule.next < to && this.seen.size < MAX_OCCURRENCES) {
        this.add(rule.next)
        rule.next = rule.advance()
      }
    }
    return this.found.filter((o) => touches(o, from, to))
  }
}

/** An event with no length belongs to the day it starts on. */
const touches = (o: Occurrence, from: number, to: number) =>
  o.start < to && (o.end > from || (o.end === o.start && o.start >= from))

interface Feed { single: Occurrence[]; series: Series[] }

const textOf = (event: ICAL.Component, name: string) => {
  const value = event.getFirstPropertyValue(name)
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
}

function readOccurrence(event: ICAL.Component, root: ICAL.Component): Occurrence | null {
  const from = event.getFirstProperty('dtstart')
  const begin = from?.getFirstValue()
  if (!from || !(begin instanceof ICAL.Time)) return null
  const allDay = begin.isDate
  const start = clockFor(from, root)(begin)
  if (!Number.isFinite(start)) return null

  let end = allDay ? start + 1 : start
  const until = event.getFirstProperty('dtend')
  const finish = until?.getFirstValue()
  const length = event.getFirstPropertyValue('duration')
  if (until && finish instanceof ICAL.Time && finish.isDate === allDay) end = clockFor(until, root)(finish)
  else if (length instanceof ICAL.Duration) end = start + (length.toSeconds() * 1000) / (allDay ? DAY_MS : 1)
  // Whole days last at least one, and nothing ends before it starts.
  end = Math.max(end, allDay ? start + 1 : start)
  return { uid: textOf(event, 'uid'), title: textOf(event, 'summary') || 'Untitled', allDay, start, end }
}

function readSeries(
  event: ICAL.Component, root: ICAL.Component, first: Occurrence, replaced: Set<number> | undefined,
): Series {
  const property = event.getFirstProperty('dtstart')!
  const clock = clockFor(property, root)
  const begin = property.getFirstValue() as ICAL.Time
  const rules = event.getAllProperties('rrule')
    .map((rule) => walk(rule.getFirstValue() as ICAL.Recur, begin, clock))
  const excluded = datesIn(event, 'exdate', root)
  const times = new Set(excluded.filter((d) => d.isDate === first.allDay).map((d) => d.start))
  // A bare date can also exclude a timed occurrence on that local day.
  const days = new Set(first.allDay ? [] : excluded.filter((d) => d.isDate).map((d) => d.start))
  const skip = (start: number) =>
    times.has(start) || (replaced?.has(start) ?? false) || (days.size > 0 && days.has(localDay(start)))
  const extra = datesIn(event, 'rdate', root).filter((d) => d.isDate === first.allDay).map((d) => d.start)
  return new Series(first, rules, extra, skip)
}

function localDay(ms: number): number {
  const d = new Date(ms)
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS)
}

/** One broken event must not take the others with it. */
function attempt(work: () => void): void {
  try { work() } catch { /* Skipped on purpose, and silently: event text is private. */ }
}

function readCalendar(root: ICAL.Component, feed: Feed): void {
  const masters: ICAL.Component[] = []
  const replaced = new Map<string, Set<number>>()
  for (const event of root.getAllSubcomponents('vevent')) {
    attempt(() => {
      const [original] = datesIn(event, 'recurrence-id', root)
      if (!original) { masters.push(event); return }
      const uid = textOf(event, 'uid')
      if (!replaced.has(uid)) replaced.set(uid, new Set())
      replaced.get(uid)!.add(original.start)
      // A moved occurrence is simply an event of its own, wherever it went.
      if (!isCancelled(event)) addSingle(event)
    })
  }
  for (const event of masters) {
    attempt(() => {
      if (isCancelled(event)) return
      if (!event.hasProperty('rrule') && !event.hasProperty('rdate')) { addSingle(event); return }
      const first = readOccurrence(event, root)
      if (first) feed.series.push(readSeries(event, root, first, replaced.get(first.uid)))
    })
  }

  function addSingle(event: ICAL.Component): void {
    const occurrence = readOccurrence(event, root)
    if (occurrence) feed.single.push(occurrence)
  }
}

const isCancelled = (event: ICAL.Component) => textOf(event, 'status').toUpperCase() === 'CANCELLED'

function parseCalendars(text: string): ICAL.Component[] {
  const parsed = ICAL.parse(text) as unknown[]
  const calendars = Array.isArray(parsed[0]) ? parsed : [parsed]
  return calendars.map((c) => new ICAL.Component(c as unknown[]))
}

const EVENT_BLOCK = /^BEGIN:VEVENT\r?\n[\s\S]*?^END:VEVENT[ \t]*(?:\r?\n|$)/gim

/** If the file as a whole is not valid, keeps the events that are. */
function salvage(text: string): ICAL.Component[] {
  const good = text.replace(EVENT_BLOCK, (block) => {
    try { ICAL.parse(block); return block } catch { return '' }
  })
  return parseCalendars(good)
}

function readFeed(text: string): Feed {
  const feed: Feed = { single: [], series: [] }
  let calendars: ICAL.Component[] = []
  try { calendars = parseCalendars(text) } catch { attempt(() => { calendars = salvage(text) }) }
  for (const calendar of calendars) attempt(() => readCalendar(calendar, feed))
  return feed
}

/** The last few feeds, so a new day or a second calendar does not mean reading everything again. */
const recent = new Map<string, Feed>()
const MAX_RECENT = 8

function feedFor(text: string): Feed {
  const feed = recent.get(text) ?? readFeed(text)
  recent.delete(text)
  recent.set(text, feed)
  if (recent.size > MAX_RECENT) recent.delete(recent.keys().next().value!)
  return feed
}

function clockText(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** Events touching a local day: all-day ones first, then by time. Unreadable input gives []. */
export function agendaFor(icsText: string, day: DayKey): AgendaItem[] {
  if (typeof icsText !== 'string' || !icsText.trim()) return []
  const number = dayNumber(day)
  const [y, m, d] = day.split('-').map(Number)
  const from = new Date(y, m - 1, d).getTime()
  const to = new Date(y, m - 1, d + 1).getTime()

  const feed = feedFor(icsText)
  const found = feed.single.filter((o) => (o.allDay ? touches(o, number, number + 1) : touches(o, from, to)))
  for (const series of feed.series) {
    attempt(() => found.push(...(series.allDay ? series.between(number, number + 1) : series.between(from, to))))
  }

  // An event that covers the whole day reads better as "all day".
  const wholeDay = (o: Occurrence) => o.allDay || (o.start <= from && o.end >= to)
  return found
    .sort((a, b) =>
      Number(wholeDay(b)) - Number(wholeDay(a)) ||
      (wholeDay(a) ? 0 : Math.max(a.start, from) - Math.max(b.start, from) || a.end - b.end) ||
      a.title.localeCompare(b.title))
    .map((o) => {
      // Google always sends a UID; without one the title has to do.
      const id = `${o.uid || o.title}:${o.start}`
      if (wholeDay(o)) return { id, title: o.title, start: null, end: null }
      // Carried over from an earlier day: starts at midnight here. Longer than a day: the end is on another page.
      const endsHere = o.end <= to || o.end - o.start < DAY_MS
      return {
        id, title: o.title,
        start: o.start < from ? '00:00' : clockText(o.start),
        end: o.end > o.start && endsHere ? clockText(o.end) : null,
      }
    })
}

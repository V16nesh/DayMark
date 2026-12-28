import type { DayKey, Habit, HabitData, HabitIcon, HabitMark } from '../shared/types'
import { addDays, compareDays, parseKey, weekdayOf } from './calendar'
import { newId } from './ids'

/** For adding by hand. Two computers that join may bring more, and then all of them are kept and shown. */
export const MAX_HABITS = 12
export const MAX_NAME_LENGTH = 60

export const HABIT_ICONS: readonly HabitIcon[] = ['book', 'water', 'walk', 'stretch', 'dumbbell', 'bike', 'moon', 'sun', 'leaf', 'heart', 'apple', 'pen', 'music', 'phone', 'home', 'coin']

export const emptyHabits = (): HabitData => ({ habits: [], done: {} })

const tidy = (name: string) =>
  Array.from(name.replace(/\s+/g, ' ').trim()).slice(0, MAX_NAME_LENGTH).join('').trimEnd()

export const activeHabits = (data: HabitData): Habit[] => data.habits.filter((h) => h.until === null)

export const isShown = (h: Habit, day: DayKey) =>
  compareDays(h.since, day) <= 0 && (h.until === null || compareDays(day, h.until) < 0)

export const isDone = (data: HabitData, id: string, day: DayKey) => data.done[day]?.includes(id) ?? false

/** False on a day off. A tick on a day off still counts, but a missing one does no harm. */
export function countsOn(h: Habit, day: DayKey): boolean {
  const { days } = h.before?.find((b) => compareDays(day, b.until) < 0) ?? h
  return days === undefined || days.includes(weekdayOf(day))
}

/** Weekdays in order, or undefined when that is every day or none. */
function tidyDays(days: unknown): number[] | undefined {
  if (!Array.isArray(days)) return undefined
  const kept = [...new Set(days)].filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6).sort()
  return kept.length > 0 && kept.length < 7 ? kept : undefined
}

export interface HabitLook { icon?: HabitIcon; days?: number[] }
/** Only the fields that are set, so a plain habit stays as short as before in the saved file. */
function tidyLook({ icon, days }: { icon?: unknown; days?: unknown }): HabitLook {
  const kept = tidyDays(days)
  return { ...(HABIT_ICONS.includes(icon as HabitIcon) ? { icon: icon as HabitIcon } : {}), ...(kept ? { days: kept } : {}) }
}

type Before = NonNullable<Habit['before']>
function tidyBefore(raw: unknown): { before?: Before } {
  const kept = new Map<DayKey, Before[number]>()
  for (const item of Array.isArray(raw) ? raw : []) {
    const { until, days } = asFields(item)
    if (!parseKey(until)) continue
    const tidy = tidyDays(days)
    kept.set(until as DayKey, { until: until as DayKey, ...(tidy ? { days: tidy } : {}) })
  }
  const before = [...kept.values()].sort((a, b) => compareDays(a.until, b.until))
  return before.length ? { before } : {}
}
/** What to remember when the weekdays change today, so the days up to now keep the ones they had. */
function daysBefore(h: Habit, days: number[] | undefined, today: DayKey): { before?: Before } {
  const same = (a?: number[], b?: number[]) => String(a) === String(b)
  let before = h.before ?? []
  const last = before.at(-1)
  if (last?.until === today) {
    // Changed twice in one day: only what counted yesterday matters.
    if (same(last.days, days)) before = before.slice(0, -1)
  } else if (!same(h.days, days) && compareDays(h.since, today) < 0) before = [...before, { until: today, ...(h.days ? { days: h.days } : {}) }]
  return before.length ? { before } : {}
}

/** Unchanged if the name is blank or there are already as many as fit. */
export function addHabit(data: HabitData, name: string, today: DayKey, look: HabitLook = {}): HabitData {
  const clean = tidy(name)
  if (!clean || activeHabits(data).length >= MAX_HABITS) return data
  const habit: Habit = { id: newId('h'), name: clean, ...tidyLook(look), since: today, until: null }
  return { ...data, habits: [...data.habits, habit] }
}

export function renameHabit(data: HabitData, id: string, name: string): HabitData {
  const clean = tidy(name)
  const current = data.habits.find((h) => h.id === id)
  if (!clean || !current || current.name === clean) return data
  return { ...data, habits: data.habits.map((h) => (h.id === id ? { ...h, name: clean } : h)) }
}

/** Changes the name, the drawing and the weekdays together. New weekdays count from today on. */
export function editHabit(data: HabitData, id: string, name: string, look: HabitLook, today: DayKey): HabitData {
  const clean = tidy(name)
  const kept = tidyLook(look)
  if (!clean || !data.habits.some((h) => h.id === id)) return data
  return { ...data, habits: data.habits.map((h) => (h.id === id ? { id, name: clean, ...kept, ...daysBefore(h, kept.days, today), since: h.since, until: h.until } : h)) }
}

/** Hides the habit from today on. Earlier pages keep it. */
export function removeHabit(data: HabitData, id: string, today: DayKey): HabitData {
  if (!activeHabits(data).some((h) => h.id === id)) return data
  return { ...data, habits: data.habits.map((h) => (h.id === id ? { ...h, until: today } : h)) }
}

export function toggleHabit(data: HabitData, id: string, day: DayKey): HabitData {
  if (!data.habits.some((h) => h.id === id && isShown(h, day))) return data
  const ids = data.done[day] ?? []
  const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
  const done = { ...data.done, [day]: next }
  if (next.length === 0) delete done[day]
  return { ...data, done }
}

/**
 * Days in a row up to this one. An unticked day is still open, so counting starts the day before.
 * Days off are stepped over.
 */
export function streakOn(data: HabitData, id: string, day: DayKey): number {
  const habit = data.habits.find((h) => h.id === id)
  if (!habit) return 0
  let count = isDone(data, id, day) ? 1 : 0
  for (let d = addDays(day, -1); compareDays(d, habit.since) >= 0; d = addDays(d, -1)) {
    if (isDone(data, id, d)) count++
    else if (countsOn(habit, d)) break
  }
  return count
}

/** The longest run there ever was, up to today. */
export function bestStreak(data: HabitData, id: string, today: DayKey): number {
  const habit = data.habits.find((h) => h.id === id)
  if (!habit) return 0
  let [best, run] = [0, 0]
  for (let d = habit.since; compareDays(d, today) <= 0; d = addDays(d, 1)) {
    if (isDone(data, id, d)) best = Math.max(best, ++run)
    else if (countsOn(habit, d)) run = 0
  }
  return best
}

/** How many of the days that counted were done, over the last `days`. Today only counts once it is done. */
export function countDone(data: HabitData, id: string, today: DayKey, days = 30): { done: number; of: number } {
  const habit = data.habits.find((h) => h.id === id)
  const count = { done: 0, of: 0 }
  for (let i = 0; habit && i < days; i++) {
    const d = addDays(today, -i)
    if (!isShown(habit, d)) continue
    const done = isDone(data, id, d)
    if (done) count.done++
    if (done || (i > 0 && countsOn(habit, d))) count.of++
  }
  return count
}

export function marksFor(data: HabitData, day: DayKey): HabitMark[] {
  return data.habits
    .filter((h) => isShown(h, day) && (countsOn(h, day) || isDone(data, h.id, day)))
    .map((h) => ({ id: h.id, name: h.name, done: isDone(data, h.id, day), streak: streakOn(data, h.id, day) }))
}

type Fields = Record<string, unknown>
const asFields = (value: unknown): Fields =>
  typeof value === 'object' && value !== null ? (value as Fields) : {}

/** Keeps every habit and tick that makes sense, and drops the rest. */
export function parseHabits(raw: unknown): HabitData {
  const { habits, done } = asFields(raw)
  const kept = new Map<string, Habit>()
  for (const item of Array.isArray(habits) ? habits : []) {
    const { id, name, since, until, icon, days, before } = asFields(item)
    if (typeof id !== 'string' || !id || kept.has(id)) continue
    if (typeof name !== 'string' || !tidy(name) || !parseKey(since)) continue
    const end = parseKey(until) ? (until as DayKey) : null
    kept.set(id, { id, name: tidy(name), ...tidyLook({ icon, days }), ...tidyBefore(before), since: since as DayKey, until: end })
  }
  const ticks: Record<DayKey, string[]> = {}
  for (const [day, ids] of Object.entries(asFields(done))) {
    if (!parseKey(day) || !Array.isArray(ids)) continue
    const known = [...new Set(ids)].filter((id): id is string => kept.has(id))
    if (known.length > 0) ticks[day] = known
  }
  return { habits: [...kept.values()], done: ticks }
}

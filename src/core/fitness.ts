import type { DayKey, FitnessData, Workout, WorkoutKind } from '../shared/types'
import { addDays, compareDays, dayInfo, parseKey } from './calendar'
import { newId } from './ids'

export const KINDS: readonly WorkoutKind[] = ['walk', 'run', 'ride', 'strength', 'yoga', 'swim', 'sport', 'other']
export const MAX_NOTE_LENGTH = 120
export const MAX_MINUTES = 1440
export const GOAL_RANGE = [10, 3000] as const

export type NewWorkout = Omit<Workout, 'id'>

export const emptyFitness = (): FitnessData => ({ weeklyMinutes: 150, workouts: [] })

const tidy = (note: string) =>
  Array.from(note.replace(/\s+/g, ' ').trim()).slice(0, MAX_NOTE_LENGTH).join('').trimEnd()

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(n)))
const clean = (w: NewWorkout): NewWorkout => ({ ...w, minutes: clamp(w.minutes, 1, MAX_MINUTES), note: tidy(w.note) })

export const addWorkout = (data: FitnessData, workout: NewWorkout): FitnessData =>
  ({ ...data, workouts: [...data.workouts, { ...clean(workout), id: newId('w') }] })

/** One that was removed on another computer in the meantime comes back as a new one. */
export function changeWorkout(data: FitnessData, id: string, workout: NewWorkout): FitnessData {
  if (!data.workouts.some((w) => w.id === id)) return addWorkout(data, workout)
  return { ...data, workouts: data.workouts.map((w) => (w.id === id ? { ...clean(workout), id } : w)) }
}

export function removeWorkout(data: FitnessData, id: string): FitnessData {
  const workouts = data.workouts.filter((w) => w.id !== id)
  return workouts.length === data.workouts.length ? data : { ...data, workouts }
}

export function setWeeklyMinutes(data: FitnessData, minutes: number): FitnessData {
  const weeklyMinutes = clamp(minutes, ...GOAL_RANGE)
  return weeklyMinutes === data.weeklyMinutes ? data : { ...data, weeklyMinutes }
}

/** The Monday of this day's week. */
export const weekStart = (day: DayKey): DayKey => addDays(day, -((dayInfo(day, null).weekday + 6) % 7))

const sum = (workouts: Workout[]) => workouts.reduce((total, w) => total + w.minutes, 0)
const inWeek = (data: FitnessData, monday: DayKey) => {
  const next = addDays(monday, 7)
  // Keys are written year first, so they sort as text.
  return data.workouts.filter((w) => w.day >= monday && w.day < next)
}

/** Minutes for each day of the week that holds this day, Monday first. */
export function weekDays(data: FitnessData, day: DayKey): { day: DayKey; minutes: number }[] {
  const monday = weekStart(day)
  const week = inWeek(data, monday)
  return Array.from({ length: 7 }, (_, i) => {
    const key = addDays(monday, i)
    return { day: key, minutes: sum(week.filter((w) => w.day === key)) }
  })
}

/** Minutes of the last weeks, oldest first. The last one is the week that holds this day. */
export function weekTotals(data: FitnessData, day: DayKey, count: number): { monday: DayKey; minutes: number }[] {
  const last = weekStart(day)
  return Array.from({ length: count }, (_, i) => {
    const monday = addDays(last, (i - count + 1) * 7)
    return { monday, minutes: sum(inWeek(data, monday)) }
  })
}

/** This week by kind, most minutes first. Kinds that were not done are left out. */
export function kindTotals(data: FitnessData, day: DayKey): { kind: WorkoutKind; minutes: number; count: number }[] {
  const week = inWeek(data, weekStart(day))
  return KINDS.map((kind) => {
    const done = week.filter((w) => w.kind === kind)
    return { kind, minutes: sum(done), count: done.length }
  }).filter((k) => k.count > 0).sort((a, b) => b.minutes - a.minutes)
}

/** Days in a row with a workout. Today is still open, so without one counting starts yesterday. */
export function activeDays(data: FitnessData, today: DayKey): number {
  const days = new Set(data.workouts.map((w) => w.day))
  let count = 0
  for (let d = days.has(today) ? today : addDays(today, -1); days.has(d); d = addDays(d, -1)) count++
  return count
}

/** The newest day first, and within a day the one added last. */
export const newestFirst = (data: FitnessData): Workout[] =>
  data.workouts.map((w, i) => ({ w, i })).sort((a, b) => compareDays(b.w.day, a.w.day) || b.i - a.i).map(({ w }) => w)

type Fields = Record<string, unknown>
const asFields = (value: unknown): Fields =>
  typeof value === 'object' && value !== null ? (value as Fields) : {}
const within = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && value >= min && value <= max

/** Keeps every workout that makes sense, and drops the rest. */
export function parseFitness(raw: unknown): FitnessData {
  const { weeklyMinutes, workouts } = asFields(raw)
  const kept = new Map<string, Workout>()
  for (const item of Array.isArray(workouts) ? workouts : []) {
    const { id, day, kind, minutes, effort, note } = asFields(item)
    if (typeof id !== 'string' || !id || kept.has(id) || !parseKey(day) || !within(minutes, 1, MAX_MINUTES)) continue
    kept.set(id, {
      id,
      day: day as DayKey,
      kind: KINDS.includes(kind as WorkoutKind) ? (kind as WorkoutKind) : 'other',
      minutes: Math.round(minutes),
      effort: effort === 1 || effort === 3 ? effort : 2,
      note: typeof note === 'string' ? tidy(note) : '',
    })
  }
  return {
    weeklyMinutes: within(weeklyMinutes, ...GOAL_RANGE) ? Math.round(weeklyMinutes) : emptyFitness().weeklyMinutes,
    workouts: [...kept.values()],
  }
}

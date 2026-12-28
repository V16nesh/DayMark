import type { DayKey, HealthData, HealthDay, Medicine } from '../shared/types'
import { addDays, parseKey, todayKey } from './calendar'
import { newId } from './ids'

export const MAX_WATER = 40
export const MAX_GOAL = 20
export const MAX_MEDICINES = 30
export const MAX_TIMES = 8
export const MAX_MEDICINE_NAME = 60
/** Kilograms. Wide enough for anybody, narrow enough to catch a slip of the finger. */
export const WEIGHT_RANGE = [1, 700] as const

export const emptyHealth = (): HealthData => ({ waterGoal: 8, pounds: false, days: {}, medicines: [], taken: {} })

const tidy = (text: string) =>
  Array.from(text.replace(/\s+/g, ' ').trim()).slice(0, MAX_MEDICINE_NAME).join('').trimEnd()
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

// ---- the day -------------------------------------------------------------------

/** What makes sense of a day's notes. Anything else is left out. */
function cleanDay({ water, sleep, mood, weight }: Record<keyof HealthDay, unknown>): HealthDay {
  const day: HealthDay = {}
  const within = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && v >= min && v <= max
  if (within(water, 1, MAX_WATER)) day.water = Math.round(water)
  if (within(sleep, 0, 24)) day.sleep = sleep
  if (within(mood, 1, 5) && Number.isInteger(mood)) day.mood = mood as HealthDay['mood']
  if (within(weight, ...WEIGHT_RANGE)) day.weight = weight
  return day
}

/** Notes these values for a day. `undefined` takes one away again. */
export function noteDay(data: HealthData, day: DayKey, change: HealthDay): HealthData {
  const { water, sleep, mood, weight } = { ...data.days[day], ...change }
  const next = cleanDay({ water, sleep, mood, weight })
  const days = { ...data.days, [day]: next }
  if (Object.keys(next).length === 0) delete days[day]
  return { ...data, days }
}

export const setWaterGoal = (data: HealthData, glasses: number): HealthData =>
  ({ ...data, waterGoal: clamp(Math.round(glasses), 1, MAX_GOAL) })

const KG_PER_POUND = 0.45359237
/** Kilograms as they are shown: with one decimal, in the user's unit. */
export const shownWeight = (kilograms: number, pounds: boolean): number =>
  Math.round((pounds ? kilograms / KG_PER_POUND : kilograms) * 10) / 10
export const fromShown = (value: number, pounds: boolean): number => (pounds ? value * KG_PER_POUND : value)

/** Every noted weight from this day on, oldest first. */
export const weightsSince = (data: HealthData, from: DayKey): { day: DayKey; weight: number }[] =>
  Object.keys(data.days).filter((day) => day >= from && data.days[day]!.weight !== undefined).sort()
    .map((day) => ({ day, weight: data.days[day]!.weight! }))

// ---- medicines -----------------------------------------------------------------

export type NewMedicine = Pick<Medicine, 'name' | 'dose' | 'times' | 'remind'>

const isTime = (value: unknown): value is string => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
const cleanTimes = (times: unknown[]) => [...new Set(times.filter(isTime))].sort().slice(0, MAX_TIMES)
const mark = (id: string, time: string) => `${id}@${time}`

/** On the first day already, on the last one no longer: `until` is the day it was removed. */
const isUsed = (m: Medicine, day: DayKey) => m.since <= day && (m.until === null || day < m.until)

export const activeMedicines = (data: HealthData): Medicine[] => data.medicines.filter((m) => m.until === null)

/** Unchanged without a name or a time, or when the list is full. */
export function addMedicine(data: HealthData, medicine: NewMedicine, today: DayKey): HealthData {
  const [name, times] = [tidy(medicine.name), cleanTimes(medicine.times)]
  if (!name || times.length === 0 || activeMedicines(data).length >= MAX_MEDICINES) return data
  const added: Medicine = { id: newId('m'), name, dose: tidy(medicine.dose), times, since: today, until: null, remind: medicine.remind }
  return { ...data, medicines: [...data.medicines, added] }
}

/**
 * New times count from today on, as a medicine of their own, so earlier days keep their times and ticks.
 * One that was removed on another computer in the meantime comes back.
 */
export function changeMedicine(data: HealthData, id: string, medicine: NewMedicine, today: DayKey): HealthData {
  const old = data.medicines.find((m) => m.id === id)
  const [name, times] = [tidy(medicine.name), cleanTimes(medicine.times)]
  if (!name || times.length === 0) return data
  if (!old || old.until !== null) {
    const added = addMedicine(data, medicine, today)
    return old && added !== data ? moveTicks(added, old, added.medicines.at(-1)!, today) : added
  }
  const next: Medicine = { ...old, name, dose: tidy(medicine.dose), times, remind: medicine.remind }
  const parts = old.since >= today || times.join() === old.times.join() ? [next]
    : [{ ...old, until: today }, { ...next, id: newId('m'), since: today }]
  return moveTicks({ ...data, medicines: data.medicines.flatMap((m) => (m === old ? parts : [m])) }, old, parts.at(-1)!, today)
}

/** Takes today's ticks along, also to a time that was only shifted, so a dose already taken is not asked for again. */
function moveTicks(data: HealthData, old: Medicine, next: Medicine, today: DayKey): HealthData {
  const ticks = data.taken[today]
  if (!ticks) return data
  const shifted = old.times.length === next.times.length
  const moved = new Map(old.times.map((time, i) => [mark(old.id, time), mark(next.id, shifted ? next.times[i]! : time)]))
  return { ...data, taken: { ...data.taken, [today]: ticks.map((key) => moved.get(key) ?? key) } }
}

/** Stops it from today on. Earlier days keep it. */
export function removeMedicine(data: HealthData, id: string, today: DayKey): HealthData {
  if (!activeMedicines(data).some((m) => m.id === id)) return data
  return { ...data, medicines: data.medicines.map((m) => (m.id === id ? { ...m, until: today } : m)) }
}

export interface DayDose { id: string; name: string; dose: string; time: string; taken: boolean }

/** Every dose of a day, in the order of the clock. */
export function dosesOn(data: HealthData, day: DayKey): DayDose[] {
  const ticks = data.taken[day] ?? []
  return data.medicines.filter((m) => isUsed(m, day))
    .flatMap(({ id, name, dose, times }) => times.map((time) => ({ id, name, dose, time, taken: ticks.includes(mark(id, time)) })))
    .sort((a, b) => a.time.localeCompare(b.time))
}

export function toggleDose(data: HealthData, day: DayKey, id: string, time: string): HealthData {
  if (!dosesOn(data, day).some((d) => d.id === id && d.time === time)) return data
  const [key, ticks] = [mark(id, time), data.taken[day] ?? []]
  const next = ticks.includes(key) ? ticks.filter((k) => k !== key) : [...ticks, key]
  const taken = { ...data.taken, [day]: next }
  if (next.length === 0) delete taken[day]
  return { ...data, taken }
}

export interface Dose { key: string; id: string; name: string; dose: string; day: DayKey; time: string }

/** Doses to remind of that fall after `from`, up to and including `to` (milliseconds, local clock), and are not taken yet. */
export function dosesDue(data: HealthData, from: number, to: number): Dose[] {
  if (!data.medicines.some((m) => m.remind)) return []
  const reminding = new Set(data.medicines.filter((m) => m.remind).map((m) => m.id))
  const due: Dose[] = []
  const last = todayKey(new Date(to))
  for (let day = todayKey(new Date(from)); day <= last; day = addDays(day, 1)) {
    const [year, month, date] = parseKey(day)!
    for (const { id, name, dose, time, taken } of dosesOn(data, day)) {
      const at = new Date(year, month - 1, date, Number(time.slice(0, 2)), Number(time.slice(3))).getTime()
      if (!taken && reminding.has(id) && at > from && at <= to) due.push({ key: `dose:${mark(id, time)}:${day}`, id, name, dose, day, time })
    }
  }
  return due
}

// ---- reading what was saved ----------------------------------------------------

type Fields = Record<string, unknown>
const asFields = (value: unknown): Fields =>
  typeof value === 'object' && value !== null ? (value as Fields) : {}

/** Keeps every note, medicine and tick that makes sense, and drops the rest. */
export function parseHealth(raw: unknown): HealthData {
  const { waterGoal, pounds, days, medicines, taken } = asFields(raw)
  const keptDays: HealthData['days'] = {}
  for (const [key, value] of Object.entries(asFields(days))) {
    const { water, sleep, mood, weight } = asFields(value)
    const day = cleanDay({ water, sleep, mood, weight })
    if (parseKey(key) && Object.keys(day).length > 0) keptDays[key] = day
  }
  const kept = new Map<string, Medicine>()
  for (const item of Array.isArray(medicines) ? medicines : []) {
    const { id, name, dose, times, since, until, remind } = asFields(item)
    if (typeof id !== 'string' || !id || kept.has(id) || typeof name !== 'string' || !tidy(name) || !parseKey(since)) continue
    kept.set(id, {
      id, name: tidy(name),
      dose: typeof dose === 'string' ? tidy(dose) : '',
      times: cleanTimes(Array.isArray(times) ? times : []),
      since: since as DayKey,
      until: parseKey(until) ? (until as DayKey) : null,
      remind: remind === true,
    })
  }
  const ticks: HealthData['taken'] = {}
  for (const [day, keys] of Object.entries(asFields(taken))) {
    if (!parseKey(day) || !Array.isArray(keys)) continue
    const known = [...new Set(keys)].filter((key): key is string => {
      const at = typeof key === 'string' ? key.lastIndexOf('@') : -1
      return at > 0 && kept.has(key.slice(0, at)) && isTime(key.slice(at + 1))
    })
    if (known.length > 0) ticks[day] = known
  }
  return {
    waterGoal: typeof waterGoal === 'number' && waterGoal >= 1 && waterGoal <= MAX_GOAL ? Math.round(waterGoal) : emptyHealth().waterGoal,
    pounds: pounds === true,
    days: keptDays, medicines: [...kept.values()], taken: ticks,
  }
}

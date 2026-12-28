import type { SavedData } from '../shared/types'
import { newId } from './ids'
import { MAX_CENTS } from './money'
import { parseSaved } from './saved'

/*
 * Two computers, one set of data. Everything the user can change is a small entry of its own:
 * one event, one tick, one glass of water. Each entry carries the time and the computer of its last
 * change, and the later change wins. So merging gives the same result in any order, any number
 * of times, and a computer that was offline for a month can simply join in again.
 * A removed entry stays behind as null, otherwise another computer would bring it back.
 */

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
export type Stamp = [time: number, device: string, value: Json]
export interface SyncDoc {
  /** Tells copies that belong together from ones that were started separately. */
  space: string
  keys: Map<string, Stamp>
}
export type Flat = Map<string, Json>

const LATEST = 8.64e15
const DAY_MINUTES = 1440
const same = (a: Json | undefined, b: Json | undefined) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

// ---- the app's data as entries and back ----------------------------------------

const LISTS = {
  habit: (d: SavedData) => d.habits.habits,
  todo: (d: SavedData) => d.todos.items,
  event: (d: SavedData) => d.events.items,
  workout: (d: SavedData) => d.fitness.workouts,
  medicine: (d: SavedData) => d.health.medicines,
  spent: (d: SavedData) => d.money.entries,
  regular: (d: SavedData) => d.money.regulars,
  goal: (d: SavedData) => d.money.goals,
} as const
type ListName = keyof typeof LISTS

/** Amounts that grow on several computers at once. Each computer keeps a count of its own, and they add up. */
const isCount = (key: string) => key.startsWith('focus/') || key.startsWith('saved/')
const LIST_NAMES = Object.keys(LISTS) as ListName[]

/** Sound and starting with the computer are left out: they belong to one computer. */
export function flatten(d: SavedData): Flat {
  const flat: Flat = new Map()
  const put = (key: string, value: unknown) => { if (value !== null && value !== undefined) flat.set(key, value as Json) }
  put('set/birthday', d.settings.birthday)
  put('set/place', d.settings.place)
  put('set/fahrenheit', d.settings.fahrenheit)
  put('set/workMinutes', d.focus.workMinutes)
  put('set/breakMinutes', d.focus.breakMinutes)
  put('set/weeklyMinutes', d.fitness.weeklyMinutes)
  put('set/waterGoal', d.health.waterGoal)
  put('set/pounds', d.health.pounds)
  put('set/currency', d.money.currency)
  put('set/budget', d.money.budget)
  put('set/balance', d.money.balance)
  for (const name of LIST_NAMES) for (const item of LISTS[name](d)) if (name !== 'goal') put(`${name}/${item.id}`, item)
  for (const { saved, ...goal } of d.money.goals) {
    put(`goal/${goal.id}`, goal)
    put(`saved/${goal.id}`, saved)
  }
  if (d.todos.items.length) put('order/todo', d.todos.items.map((t) => t.id))
  for (const [day, ids] of Object.entries(d.habits.done)) for (const id of ids) put(`done/${day}/${id}`, true)
  for (const [day, doses] of Object.entries(d.health.taken)) for (const dose of doses) put(`taken/${day}/${dose}`, true)
  for (const [day, notes] of Object.entries(d.health.days)) for (const [what, value] of Object.entries(notes)) put(`day/${day}/${what}`, value)
  for (const [day, minutes] of Object.entries(d.focus.log)) put(`focus/${day}`, minutes)
  return flat
}

/** @param local decides about the order of the lists and what belongs to this computer only. */
export function build(doc: SyncDoc, local: SavedData): SavedData {
  const set: Record<string, Json> = Object.create(null)
  const lists = Object.fromEntries(LIST_NAMES.map((name) => [name, [] as { id: string; time: number; value: Json }[]])) as Record<ListName, { id: string; time: number; value: Json }[]>
  const done: Record<string, string[]> = Object.create(null)
  const taken: Record<string, string[]> = Object.create(null)
  const days: Record<string, Record<string, Json>> = Object.create(null)
  const log: Record<string, number> = Object.create(null)
  const savings: Record<string, number> = Object.create(null)
  let order: Json = null
  for (const [key, [time, , value]] of doc.keys) {
    if (value === null) continue
    const [kind, a, ...more] = key.split('/')
    const rest = more.join('/')
    if (kind === 'set') set[a] = value
    else if (kind === 'done') (done[a] ??= []).push(rest)
    else if (kind === 'taken') (taken[a] ??= []).push(rest)
    else if (kind === 'day') (days[a] ??= Object.create(null) as Record<string, Json>)[rest] = value
    else if (kind === 'focus') log[a] = (log[a] ?? 0) + (typeof value === 'number' ? value : 0)
    else if (kind === 'saved') savings[a] = (savings[a] ?? 0) + (typeof value === 'number' ? value : 0)
    else if (key === 'order/todo') order = value
    else if (Object.hasOwn(lists, kind)) lists[kind as ListName].push({ id: key.slice(kind.length + 1), time, value })
  }
  for (const day in log) log[day] = Math.max(0, Math.min(DAY_MINUTES, log[day]))
  const goals = () => like('goal').map((goal) => (typeof goal === 'object' ? { ...goal, saved: Math.min(MAX_CENTS, Math.max(0, savings[String((goal as { id?: Json }).id)] ?? 0)) } : goal))
  const sorted = (name: ListName, ids: unknown[]) => {
    const at = new Map(ids.map((id, i) => [id, i]))
    return lists[name].sort((x, y) => (at.get(x.id) ?? Infinity) - (at.get(y.id) ?? Infinity) || x.time - y.time || (x.id < y.id ? -1 : 1)).map((x) => x.value)
  }
  const like = (name: ListName) => sorted(name, LISTS[name](local).map((x) => x.id))
  // Infinity - Infinity is NaN, which counts as equal above, so new entries follow in the order they were made.
  return parseSaved({
    settings: { ...set, muted: local.settings.muted, autostart: local.settings.autostart },
    habits: { habits: like('habit'), done },
    todos: { items: Array.isArray(order) ? sorted('todo', order) : like('todo') },
    focus: { workMinutes: set.workMinutes, breakMinutes: set.breakMinutes, log },
    events: { items: like('event') },
    fitness: { weeklyMinutes: set.weeklyMinutes, workouts: like('workout') },
    health: { waterGoal: set.waterGoal, pounds: set.pounds, days, medicines: like('medicine'), taken },
    money: { currency: set.currency, budget: set.budget, balance: set.balance, entries: like('spent'), regulars: like('regular'), goals: goals() },
  })
}

// ---- changes and merging -------------------------------------------------------

/** Stamps what differs between two states of this computer. Returns the same doc when nothing does. */
export function record(doc: SyncDoc, before: Flat, after: Flat, device: string, now: number): SyncDoc {
  let latest = 0
  for (const [time] of doc.keys.values()) latest = Math.max(latest, time)
  // Never earlier than anything seen, so a wrong clock can't make a new change lose.
  const time = Math.min(LATEST, Math.max(Math.round(now), latest + 1))
  const keys = new Map(doc.keys)
  let changed = false
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const [old, next] = [before.get(key), after.get(key)]
    if (same(old, next)) continue
    changed = true
    if (isCount(key)) {
      const own = `${key}/${device}`
      const had = Number(keys.get(own)?.[2] ?? 0)
      keys.set(own, [time, device, had + Number(next ?? 0) - Number(old ?? 0)])
    } else keys.set(key, [time, device, next ?? null])
  }
  return changed ? { ...doc, keys } : doc
}

/** Only things the doc has never heard of. For data whose starting point is unknown, where nothing may count as removed or changed. */
export function recordNew(doc: SyncDoc, after: Flat, device: string, now: number): SyncDoc {
  return record(doc, new Map(), new Map([...after].filter(([key]) => !isCount(key) && !doc.keys.has(key))), device, now)
}

function wins(a: Stamp, b: Stamp): boolean {
  if (a[0] !== b[0]) return a[0] > b[0]
  if (a[1] !== b[1]) return a[1] > b[1]
  return JSON.stringify(a[2]) > JSON.stringify(b[2])
}

/** Returns `mine` itself when the other one brings nothing new. */
export function merge(mine: SyncDoc, other: SyncDoc): SyncDoc {
  let keys: Map<string, Stamp> | null = null
  for (const [key, stamp] of other.keys) {
    const have = mine.keys.get(key)
    if (!have || wins(stamp, have)) (keys ??= new Map(mine.keys)).set(key, stamp)
  }
  return keys ? { ...mine, keys } : mine
}

/** Whether `other` already has everything in `mine`. */
export const covers = (other: SyncDoc, mine: SyncDoc): boolean => merge(other, mine) === other

// ---- starting --------------------------------------------------------------------

/**
 * This computer's data as it joins a copy for the first time. Where both have something for the
 * same place, such as a goal, the existing copy counts, so it is left out here. Comparing stamps
 * would not do: those of a copy that nobody has changed yet are just as old.
 * Settings nobody has touched are left out. So are counts the copy already has, as they may be these very ones.
 */
export function firstDoc(saved: SavedData, space: string, device: string, remote?: SyncDoc): SyncDoc {
  const counted = new Set([...(remote?.keys.keys() ?? [])].filter(isCount).map((key) => key.slice(0, key.lastIndexOf('/'))))
  const untouched = flatten(parseSaved(null))
  const keys = new Map<string, Stamp>()
  let time = 1
  for (const [key, value] of flatten(saved)) {
    if (same(untouched.get(key), value) || counted.has(key) || remote?.keys.has(key)) continue
    keys.set(isCount(key) ? `${key}/${device}` : key, [time++, device, value])
  }
  return { space, keys }
}

/**
 * Early versions counted ids (e1, e2 …), so two computers can have the same id for different things.
 * They get new ones before joining. A habit that the copy has under the same name becomes that one.
 */
export function uniqueIds(saved: SavedData, remote: SyncDoc | null): SavedData {
  const byName = new Map<string, string>()
  for (const [key, [, , value]] of remote?.keys ?? []) {
    const habit = key.startsWith('habit/') ? (value as { name?: Json; until?: Json } | null) : null
    if (habit && typeof habit.name === 'string' && !habit.until) byName.set(habit.name.toLowerCase(), key.slice(6))
  }
  const known = new Set(saved.habits.habits.map((h) => h.id))
  const fresh = <T extends { id: string }>(items: T[], pick: (item: T) => string | undefined = () => undefined) => {
    const ids = new Map(items.map((item) => [item.id, pick(item) ?? (/^[a-z]\d{1,9}$/.test(item.id) ? newId(item.id[0]) : item.id)]))
    return { ids, items: items.map((item) => ({ ...item, id: ids.get(item.id)! })) }
  }
  const habits = fresh(saved.habits.habits, (h) => {
    const twin = h.until === null ? byName.get(h.name.toLowerCase()) : undefined
    if (!twin || known.has(twin)) return undefined
    byName.delete(h.name.toLowerCase())
    return twin
  })
  const medicines = fresh(saved.health.medicines)
  const days = (all: Record<string, string[]>, change: (id: string) => string) => Object.fromEntries(Object.entries(all).map(([day, ids]) => [day, ids.map(change)]))
  return {
    ...saved,
    habits: { habits: habits.items, done: days(saved.habits.done, (id) => habits.ids.get(id) ?? id) },
    todos: { items: fresh(saved.todos.items).items },
    events: { items: fresh(saved.events.items).items },
    fitness: { ...saved.fitness, workouts: fresh(saved.fitness.workouts).items },
    money: { ...saved.money, entries: fresh(saved.money.entries).items, regulars: fresh(saved.money.regulars).items, goals: fresh(saved.money.goals).items },
    health: {
      ...saved.health, medicines: medicines.items,
      taken: days(saved.health.taken, (dose) => {
        const at = dose.lastIndexOf('@')
        return `${medicines.ids.get(dose.slice(0, at)) ?? dose.slice(0, at)}${dose.slice(at)}`
      }),
    },
  }
}

// ---- on disk and in Drive ----------------------------------------------------------

export const writeDoc = (doc: SyncDoc): unknown => ({ space: doc.space, keys: [...doc.keys].map(([key, stamp]) => [key, ...stamp]) })

/** Null when it isn't one. Single damaged entries are dropped. */
export function readDoc(raw: unknown): SyncDoc | null {
  const { space, keys } = (typeof raw === 'object' && raw !== null ? raw : {}) as { space?: unknown; keys?: unknown }
  if (typeof space !== 'string' || !space || space.length > 80 || !Array.isArray(keys)) return null
  const kept = new Map<string, Stamp>()
  for (const entry of keys) {
    if (!Array.isArray(entry)) continue
    const [key, time, device, value] = entry
    if (typeof key !== 'string' || !key || key.length > 300 || !Number.isInteger(time) || time < 0 || time > LATEST || typeof device !== 'string' || device.length > 80 || value === undefined) continue
    const stamp: Stamp = [time, device, value]
    const have = kept.get(key)
    if (!have || wins(stamp, have)) kept.set(key, stamp)
  }
  return { space, keys: kept }
}

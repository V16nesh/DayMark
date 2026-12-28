import type { DayKey, MoneyCategory, MoneyData, MoneyEntry, MoneyGoal, MoneyRegular } from '../shared/types'
import { addDays, dayInfo, parseKey } from './calendar'
import { newId } from './ids'

/*
 * Amounts are whole hundredths ("cents"), so sums are exact. There is one
 * currency for everything, and nothing is ever converted.
 */
export const SPENDING: readonly MoneyCategory[] = ['food', 'eatout', 'home', 'transport', 'shopping', 'health', 'fun', 'other']
const CATEGORIES: readonly MoneyCategory[] = [...SPENDING, 'income']
/** Ten million, in hundredths. */
export const MAX_CENTS = 1_000_000_000
export const MAX_TEXT = 80
export const MAX_REGULARS = 60
export const MAX_GOALS = 12

export const emptyMoney = (): MoneyData => ({ currency: 'EUR', budget: null, balance: null, entries: [], regulars: [], goals: [] })

const tidy = (text: string) => Array.from(text.replace(/\s+/g, ' ').trim()).slice(0, MAX_TEXT).join('').trimEnd()
const isAmount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_CENTS

/**
 * Reads what people type: "12", "12,50", "1.250,00", "1,250.5", "€ 9.99". Null when it is no amount above zero.
 * The last comma or point is the decimal one, unless exactly three digits follow it.
 */
export function readAmount(text: string): number | null {
  const bare = text.replace(/[\s'’\u00a0\u202f]/g, '').replace(/^\p{L}{0,3}\p{Sc}?|\p{Sc}?\p{L}{0,3}$/gu, '')
  if (!/^\d[\d.,]*$|^[.,]\d{1,2}$/.test(bare)) return null
  const at = Math.max(bare.lastIndexOf(','), bare.lastIndexOf('.'))
  const after = at < 0 ? '' : bare.slice(at + 1)
  const grouped = after.length === 3 && at > 0
  if (at >= 0 && !grouped && after.length > 2) return null
  const whole = at < 0 || grouped ? bare : bare.slice(0, at)
  // Groups of three, or of two before the last as in 12,34,567.
  if (whole && !/^\d+$|^\d{1,3}([.,]\d{2,3})*[.,]\d{3}$/.test(whole)) return null
  const cents = Number(whole.replace(/[.,]/g, '') || '0') * 100 + (grouped ? 0 : Number(after.padEnd(2, '0')))
  return isAmount(cents) ? cents : null
}

// ---- entries --------------------------------------------------------------------

export type NewEntry = Omit<MoneyEntry, 'id'>

/** Unchanged when the amount makes no sense. */
export function addEntry(data: MoneyData, entry: NewEntry): MoneyData {
  if (!isAmount(entry.cents)) return data
  return { ...data, entries: [...data.entries, { ...entry, note: tidy(entry.note), id: newId('e') }] }
}
/** One that was removed on another computer in the meantime comes back as a new one. */
export function changeEntry(data: MoneyData, id: string, entry: NewEntry): MoneyData {
  if (!isAmount(entry.cents)) return data
  if (!data.entries.some((e) => e.id === id)) return addEntry(data, entry)
  return { ...data, entries: data.entries.map((e) => (e.id === id ? { ...entry, note: tidy(entry.note), id } : e)) }
}
export function removeEntry(data: MoneyData, id: string): MoneyData {
  const entries = data.entries.filter((e) => e.id !== id)
  return entries.length === data.entries.length ? data : { ...data, entries }
}

export const setBudget = (data: MoneyData, cents: number | null): MoneyData =>
  cents === null || isAmount(cents) ? { ...data, budget: cents } : data

/** Reads a balance, which may also be nothing or below zero. */
export function readBalance(text: string): number | null {
  const bare = text.trim()
  const below = /^[-−–]/.test(bare)
  const rest = bare.replace(/^[-−–]\s*/, '')
  const cents = /^\p{Sc}?\s*0+([.,]0{0,2})?\s*\p{Sc}?$/u.test(rest) ? 0 : readAmount(rest)
  return cents === null ? null : below && cents ? -cents : cents
}

const isCurrency = (code: unknown): code is string => typeof code === 'string' && /^[A-Z]{3}$/.test(code)
export const setCurrency = (data: MoneyData, currency: string): MoneyData =>
  isCurrency(currency) && currency !== data.currency ? { ...data, currency } : data

// ---- months ---------------------------------------------------------------------

/** The first day of the month `by` months away. */
export function monthStart(day: DayKey, by = 0): DayKey {
  const [year, month] = parseKey(day)!
  const months = year * 12 + month - 1 + by
  return `${String(Math.floor(months / 12)).padStart(4, '0')}-${String((months % 12) + 1).padStart(2, '0')}-01`
}

/** One line of the month: something entered, or a regular payment on its day. */
export interface MoneyItem extends NewEntry {
  /** The id for an entry, 'id@2027-01-31' for a regular payment. */
  key: string
  id: string
  regular: boolean
  /** A regular payment whose day has not come yet. */
  ahead: boolean
}

/** The day a regular payment falls on in this month: the 31st becomes the last day of a short one. */
function regularDay(r: MoneyRegular, first: DayKey): DayKey | null {
  const days = dayInfo(addDays(monthStart(first, 1), -1), null).day
  const day = addDays(first, Math.min(r.dayOfMonth, days) - 1)
  return day >= r.since && (r.until === null || day < r.until) ? day : null
}

/** Everything of the month that holds this day, the newest first. */
export function monthItems(data: MoneyData, day: DayKey, today: DayKey): MoneyItem[] {
  const [first, next] = [monthStart(day), monthStart(day, 1)]
  const entered = data.entries.map((e, i) => ({ e, i })).filter(({ e }) => e.day >= first && e.day < next)
    .sort((a, b) => b.i - a.i).map(({ e }): MoneyItem => ({ ...e, key: e.id, regular: false, ahead: false }))
  const regular = data.regulars.flatMap((r): MoneyItem[] => {
    const on = regularDay(r, first)
    return on ? [{ key: `${r.id}@${on}`, id: r.id, day: on, cents: r.cents, category: r.category, note: r.name, regular: true, ahead: on > today }] : []
  })
  // Sorting keeps the order within a day.
  return [...entered, ...regular].sort((a, b) => b.day.localeCompare(a.day))
}

export interface MonthSums {
  /** So far, without what is still to come. */
  spent: number
  income: number
  /** Regular payments of this month that are still to come. */
  ahead: number
  /** Most first. Categories without spending are left out. */
  byCategory: { category: MoneyCategory; cents: number }[]
}

export function monthSums(data: MoneyData, day: DayKey, today: DayKey): MonthSums {
  const items = monthItems(data, day, today)
  const sum = (some: MoneyItem[]) => some.reduce((total, i) => total + i.cents, 0)
  const out = items.filter((i) => i.category !== 'income')
  const done = out.filter((i) => !i.ahead)
  return {
    spent: sum(done),
    income: sum(items.filter((i) => i.category === 'income' && !i.ahead)),
    ahead: sum(out.filter((i) => i.ahead)),
    byCategory: SPENDING.map((category) => ({ category, cents: sum(done.filter((i) => i.category === category)) }))
      .filter((c) => c.cents > 0).sort((a, b) => b.cents - a.cents),
  }
}

/** What was spent in each of the last months, oldest first. The last one holds this day. */
export const monthTotals = (data: MoneyData, day: DayKey, today: DayKey, count: number): { month: DayKey; cents: number }[] =>
  Array.from({ length: count }, (_, i) => {
    const month = monthStart(day, i - count + 1)
    return { month, cents: monthSums(data, month, today).spent }
  })

/** What is left of the budget for each day until the month ends, today included. Regular payments still to come are set aside. */
export function leftPerDay(data: MoneyData, today: DayKey): { left: number; days: number; perDay: number } | null {
  if (data.budget === null) return null
  const { spent, ahead } = monthSums(data, today, today)
  const left = data.budget - spent - ahead
  const days = dayInfo(addDays(monthStart(today, 1), -1), null).day - dayInfo(today, null).day + 1
  return { left, days, perDay: Math.max(0, Math.floor(left / days)) }
}

// ---- the balance ------------------------------------------------------------------

const signed = (i: MoneyItem) => (i.category === 'income' ? i.cents : -i.cents)

/** What moved from one day to another, both included. */
function moved(data: MoneyData, from: DayKey, to: DayKey): number {
  let sum = 0
  for (let month = monthStart(from); month <= to; month = monthStart(month, 1))
    for (const i of monthItems(data, month, to)) if (i.day >= from && i.day <= to) sum += signed(i)
  return sum
}

/** The user has this much right now. What was already entered for today is part of it. */
export const setBalance = (data: MoneyData, cents: number, today: DayKey): MoneyData =>
  Number.isInteger(cents) && Math.abs(cents) <= MAX_CENTS ? { ...data, balance: { day: today, cents: cents - moved(data, today, today) } } : data
export const forgetBalance = (data: MoneyData): MoneyData => ({ ...data, balance: null })

/** The balance today, and at the end of this month once the regular payments still to come have been. */
export function balanceOn(data: MoneyData, today: DayKey): { now: number; later: number } | null {
  if (!data.balance) return null
  const now = data.balance.cents + moved(data, data.balance.day, today)
  const ahead = monthItems(data, today, today).filter((i) => i.ahead)
  return { now, later: now + ahead.reduce((sum, i) => sum + signed(i), 0) }
}

// ---- regular payments -------------------------------------------------------------

export type NewRegular = Pick<MoneyRegular, 'name' | 'cents' | 'category' | 'dayOfMonth'>

const isDayOfMonth = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 31
const isGoodRegular = (r: NewRegular) => tidy(r.name) !== '' && isAmount(r.cents) && isDayOfMonth(r.dayOfMonth)
const partsOf = (r: NewRegular): NewRegular => ({ name: tidy(r.name), cents: r.cents, category: r.category, dayOfMonth: r.dayOfMonth })

export const activeRegulars = (data: MoneyData): MoneyRegular[] =>
  data.regulars.filter((r) => r.until === null).sort((a, b) => a.dayOfMonth - b.dayOfMonth)

/** Counts from this month on, also when its day has already passed. */
export function addRegular(data: MoneyData, regular: NewRegular, today: DayKey, since = monthStart(today)): MoneyData {
  if (!isGoodRegular(regular) || activeRegulars(data).length >= MAX_REGULARS) return data
  return { ...data, regulars: [...data.regulars, { ...partsOf(regular), id: newId('r'), since, until: null }] }
}

/**
 * Changes what is still to come. Months, and a payment of this month, that are already over keep the old amount.
 * One that was stopped on another computer in the meantime goes on.
 */
export function changeRegular(data: MoneyData, id: string, regular: NewRegular, today: DayKey): MoneyData {
  if (!isGoodRegular(regular)) return data
  const old = data.regulars.find((r) => r.id === id)
  const paid = old ? regularDay(old, monthStart(today)) : null
  const from = monthStart(today, paid !== null && paid <= today ? 1 : 0)
  if (!old || old.until !== null) return addRegular(data, regular, today, from)
  if (from <= old.since) return { ...data, regulars: data.regulars.map((r) => (r === old ? { ...r, ...partsOf(regular) } : r)) }
  const next: MoneyRegular = { ...partsOf(regular), id: newId('r'), since: from, until: null }
  return { ...data, regulars: [...data.regulars.map((r) => (r === old ? { ...r, until: from } : r)), next] }
}

/** Stops it. What was already paid stays. */
export function removeRegular(data: MoneyData, id: string, today: DayKey): MoneyData {
  if (!activeRegulars(data).some((r) => r.id === id)) return data
  return { ...data, regulars: data.regulars.map((r) => (r.id === id ? { ...r, until: addDays(today, 1) } : r)) }
}

// ---- savings goals ------------------------------------------------------------------

export function addGoal(data: MoneyData, name: string, target: number): MoneyData {
  if (!tidy(name) || !isAmount(target) || data.goals.length >= MAX_GOALS) return data
  return { ...data, goals: [...data.goals, { id: newId('g'), name: tidy(name), target, saved: 0 }] }
}
/** Puts money aside, or takes it out again with a negative amount. Never below nothing. */
export const putAside = (data: MoneyData, id: string, cents: number): MoneyData =>
  ({ ...data, goals: data.goals.map((g) => (g.id === id ? { ...g, saved: Math.min(MAX_CENTS, Math.max(0, g.saved + cents)) } : g)) })
export const removeGoal = (data: MoneyData, id: string): MoneyData => ({ ...data, goals: data.goals.filter((g) => g.id !== id) })

// ---- reading what was saved -----------------------------------------------------------

type Fields = Record<string, unknown>
const asFields = (value: unknown): Fields =>
  typeof value === 'object' && value !== null ? (value as Fields) : {}

/** Reads a list, dropping what makes no sense and any id that comes twice. */
function parseList<T extends { id: string }>(raw: unknown, read: (item: Fields, id: string) => T | null): T[] {
  const kept = new Map<string, T>()
  for (const item of Array.isArray(raw) ? raw : []) {
    const fields = asFields(item)
    if (typeof fields.id !== 'string' || !fields.id || kept.has(fields.id)) continue
    const good = read(fields, fields.id)
    if (good) kept.set(good.id, good)
  }
  return [...kept.values()]
}
const text = (value: unknown) => (typeof value === 'string' ? tidy(value) : '')
const category = (value: unknown): MoneyCategory => (CATEGORIES.includes(value as MoneyCategory) ? (value as MoneyCategory) : 'other')

/** Keeps every entry, regular payment and goal that makes sense, and drops the rest. */
export function parseMoney(raw: unknown): MoneyData {
  const { currency, budget, balance, entries, regulars, goals } = asFields(raw)
  const { day, cents } = asFields(balance)
  return {
    currency: isCurrency(currency) ? currency : emptyMoney().currency,
    budget: isAmount(budget) ? budget : null,
    balance: parseKey(day) && Number.isInteger(cents) && Math.abs(cents as number) <= 2 * MAX_CENTS ? { day: day as DayKey, cents: cents as number } : null,
    entries: parseList(entries, (e, id): MoneyEntry | null =>
      parseKey(e.day) && isAmount(e.cents) ? { id, day: e.day as DayKey, cents: e.cents, category: category(e.category), note: text(e.note) } : null),
    regulars: parseList(regulars, (r, id): MoneyRegular | null =>
      text(r.name) && isAmount(r.cents) && isDayOfMonth(r.dayOfMonth) && parseKey(r.since)
        ? { id, name: text(r.name), cents: r.cents, category: category(r.category), dayOfMonth: r.dayOfMonth, since: r.since as DayKey, until: parseKey(r.until) ? (r.until as DayKey) : null }
        : null),
    goals: parseList(goals, (g, id): MoneyGoal | null =>
      text(g.name) && isAmount(g.target) ? { id, name: text(g.name), target: g.target, saved: isAmount(g.saved) ? g.saved : 0 } : null),
  }
}

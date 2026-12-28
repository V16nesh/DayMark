import { describe, expect, it } from 'vitest'
import {
  activeRegulars, balanceOn, forgetBalance, readBalance, setBalance, addEntry, addGoal, addRegular, changeEntry, changeRegular, emptyMoney, leftPerDay, monthItems, monthStart,
  monthSums, monthTotals, parseMoney, putAside, readAmount, removeEntry, removeGoal, removeRegular, setBudget, setCurrency,
  type NewEntry, type NewRegular,
} from '../../src/core/money'

const today = '2027-01-14'
const entry = (change: Partial<NewEntry> = {}): NewEntry => ({ day: today, cents: 1250, category: 'food', note: '', ...change })
const log = (...changes: Partial<NewEntry>[]) => changes.reduce((data, c) => addEntry(data, entry(c)), emptyMoney())
const regular = (change: Partial<NewRegular> = {}): NewRegular => ({ name: 'Rent', cents: 80000, category: 'home', dayOfMonth: 1, ...change })
const days = (data: ReturnType<typeof emptyMoney>, month: string) => monthItems(data, month, today).map((i) => `${i.day} ${i.cents}`)

describe('amounts as people type them', () => {
  it.each([
    ['12', 1200], ['12,5', 1250], ['12.50', 1250], ['1.250,00', 125000], ['1,250.5', 125050], ['1.250', 125000], ['1 250,99', 125099],
    ['€ 9.99', 999], ['9,99 €', 999], ['0,05', 5], ['.5', 50], ['1,234,567', 123456700], ['1’250.00', 125000], ['12 EUR', 1200], ['19.99', 1999], ['12,', 1200], ['1,00,000.50', 10000050],
  ])('%s', (typed, cents) => expect(readAmount(typed)).toBe(cents))
  it.each(['', '0', '0,00', '-5', 'abc', '1.2345', '12,5,', '1,2,3', '99999999999', '1e5', '..'])('not "%s"', (typed) => expect(readAmount(typed)).toBeNull())
})

describe('entries', () => {
  it('are added, changed and removed', () => {
    let data = log({ note: '  bread  and milk ' }, { cents: 300 })
    expect(data.entries[0]).toEqual({ id: expect.stringMatching(/^e[a-z0-9]{12}$/), day: today, cents: 1250, category: 'food', note: 'bread and milk' })
    const { id } = data.entries[0]!
    // Removed on another computer while it was being changed here: nothing typed is lost.
    expect(changeEntry(data, 'gone', entry({ cents: 777 })).entries.at(-1)).toMatchObject({ cents: 777 })
    expect(changeEntry(data, 'gone', entry({ cents: 0 }))).toBe(data)
    data = changeEntry(data, id, entry({ cents: 999, category: 'fun' }))
    expect(data.entries[0]).toMatchObject({ id, cents: 999, category: 'fun' })
    expect(removeEntry(data, id).entries).toHaveLength(1)
    expect(removeEntry(data, 'x')).toBe(data)
  })
  it('refuse amounts that cannot be', () => {
    const data = emptyMoney()
    for (const cents of [0, -5, 1.5, NaN, 1e12]) expect(addEntry(data, entry({ cents }))).toBe(data)
    expect(setCurrency(data, 'euro')).toBe(data)
    expect(setBudget(data, -1)).toBe(data)
  })
})

describe('a month', () => {
  it('finds its first day, over the year and backwards', () => {
    expect([monthStart(today), monthStart(today, -1), monthStart(today, 12), monthStart(today, -13)]).toEqual(['2027-01-01', '2026-12-01', '2028-01-01', '2025-12-01'])
  })
  it('adds up spending and income apart, exactly', () => {
    const data = log({ cents: 10 }, { cents: 20 }, { category: 'fun', cents: 500 }, { category: 'income', cents: 200000 }, { day: '2026-12-31', cents: 777 })
    expect(monthSums(data, today, today)).toEqual({ spent: 530, income: 200000, ahead: 0, byCategory: [{ category: 'fun', cents: 500 }, { category: 'food', cents: 30 }] })
    expect(monthTotals(data, today, today, 3)).toEqual([{ month: '2026-11-01', cents: 0 }, { month: '2026-12-01', cents: 777 }, { month: '2027-01-01', cents: 530 }])
  })
  it('lists the newest first', () => {
    expect(monthItems(log({ day: '2027-01-02', cents: 1 }, { cents: 2 }, { cents: 3 }), today, today).map((i) => i.cents)).toEqual([3, 2, 1])
  })
})

describe('regular payments', () => {
  it('come every month from this one on', () => {
    const data = addRegular(emptyMoney(), regular(), today)
    expect(days(data, '2027-01-20')).toEqual(['2027-01-01 80000'])
    expect(days(data, '2027-06-20')).toEqual(['2027-06-01 80000'])
    expect(days(data, '2026-12-20')).toEqual([])
  })
  it('move to the last day of a short month', () => {
    const data = addRegular(emptyMoney(), regular({ dayOfMonth: 31 }), today)
    expect([days(data, '2027-02-01'), days(data, '2028-02-01'), days(data, '2027-04-01')]).toEqual([['2027-02-28 80000'], ['2028-02-29 80000'], ['2027-04-30 80000']])
  })
  it('do not count as spent before their day', () => {
    const data = addRegular(addRegular(emptyMoney(), regular(), today), regular({ name: 'Phone', cents: 1000, dayOfMonth: 20 }), today)
    expect(monthSums(data, today, today)).toMatchObject({ spent: 80000, ahead: 1000 })
    expect(monthSums(data, today, '2027-01-20')).toMatchObject({ spent: 81000, ahead: 0 })
  })
  it('keep the past when the amount changes', () => {
    let data = addRegular(emptyMoney(), regular(), '2026-11-05')
    data = changeRegular(data, data.regulars[0]!.id, regular({ cents: 90000, dayOfMonth: 3 }), today)
    expect(['2026-12-01', '2027-01-01', '2027-02-01'].flatMap((m) => days(data, m))).toEqual(['2026-12-01 80000', '2027-01-01 80000', '2027-02-03 90000'])
    expect(activeRegulars(data)).toHaveLength(1)
  })
  it('change this month too while it is still to come, and never count twice', () => {
    let data = addRegular(emptyMoney(), regular({ dayOfMonth: 20 }), '2026-11-05')
    data = changeRegular(data, data.regulars[0]!.id, regular({ cents: 90000, dayOfMonth: 5 }), today)
    expect(['2026-12-01', '2027-01-01', '2027-02-01'].flatMap((m) => days(data, m))).toEqual(['2026-12-20 80000', '2027-01-05 90000', '2027-02-05 90000'])
  })
  it('come back when they were stopped on another computer while being changed here, and never count twice', () => {
    for (const [dayOfMonth, january] of [[10, [80000]], [20, [90000]]] as const) {
      let data = addRegular(emptyMoney(), regular({ dayOfMonth }), '2026-11-05')
      const { id } = data.regulars[0]!
      data = changeRegular(removeRegular(data, id, today), id, regular({ dayOfMonth, cents: 90000 }), today)
      expect(monthItems(data, today, today).map((i) => i.cents)).toEqual(january)
      expect(monthItems(data, '2027-02-01', today).map((i) => i.cents)).toEqual([90000])
    }
    expect(activeRegulars(changeRegular(emptyMoney(), 'gone', regular(), today))).toHaveLength(1)
  })
  it('stop, and leave what was paid', () => {
    let data = addRegular(emptyMoney(), regular({ dayOfMonth: 14 }), today)
    data = removeRegular(data, data.regulars[0]!.id, today)
    expect([days(data, today), days(data, '2027-02-01')]).toEqual([['2027-01-14 80000'], []])
    expect(activeRegulars(data)).toEqual([])
  })
})

describe('the budget', () => {
  it('sets aside what is still to come, and shares out the rest', () => {
    let data = setBudget(log({ cents: 10000 }), 100000)
    data = addRegular(data, regular({ cents: 18000, dayOfMonth: 25 }), today)
    // 14 to 31 January, both included, are 18 days.
    expect(leftPerDay(data, today)).toEqual({ left: 72000, days: 18, perDay: 4000 })
    expect(leftPerDay(setBudget(data, 5000), today)).toMatchObject({ left: -23000, perDay: 0 })
    expect(leftPerDay(setBudget(data, null), today)).toBeNull()
    expect(leftPerDay(data, '2027-01-31')!.days).toBe(1)
  })
})

describe('the balance', () => {
  it('starts with what the user has, whatever was entered before', () => {
    const data = setBalance(log({ day: '2027-01-10', cents: 5000 }, { cents: 300 }), 100000, today)
    expect(balanceOn(data, today)).toEqual({ now: 100000, later: 100000 })
    expect(balanceOn(log({}), today)).toBeNull()
    expect(balanceOn(forgetBalance(data), today)).toBeNull()
  })
  it('moves with everything entered from then on, and not with a late entry for an earlier day', () => {
    let data = setBalance(log({ cents: 300 }), 100000, today)
    data = addEntry(addEntry(data, entry({ cents: 2500 })), entry({ category: 'income', cents: 10000 }))
    data = addEntry(data, entry({ day: '2027-01-13', cents: 77777 }))
    expect(balanceOn(data, today)!.now).toBe(107500)
    data = addEntry(data, entry({ day: '2027-02-03', cents: 500 }))
    expect(balanceOn(data, '2027-02-03')!.now).toBe(107000)
  })
  it('counts regular payments on their day, over several months', () => {
    let data = addRegular(emptyMoney(), regular({ cents: 60000, dayOfMonth: 1 }), today)
    data = addRegular(data, regular({ name: 'Phone', cents: 1000, dayOfMonth: 20 }), today)
    data = addRegular(data, regular({ name: 'Salary', category: 'income', cents: 200000, dayOfMonth: 28 }), today)
    data = setBalance(data, 50000, today)
    expect(balanceOn(data, today)).toEqual({ now: 50000, later: 249000 })
    expect(balanceOn(data, '2027-01-20')!.now).toBe(49000)
    expect(balanceOn(data, '2027-03-01')!.now).toBe(50000 - 1000 + 200000 - 60000 - 1000 + 200000 - 60000)
  })
  it('can be nothing or below zero', () => {
    expect(balanceOn(setBalance(emptyMoney(), -12345, today), today)!.now).toBe(-12345)
    expect(['0', '€0,00', '-20,50', '− 5 €', '1.250,00', '-0'].map(readBalance)).toEqual([0, 0, -2050, -500, 125000, 0])
    expect(['', '-', 'x', '--5', '5-'].map(readBalance)).toEqual([null, null, null, null, null])
  })
})

describe('savings goals', () => {
  it('fill up and never go below nothing', () => {
    let data = addGoal(emptyMoney(), ' Trip to  Madurai ', 50000)
    const { id } = data.goals[0]!
    data = putAside(data, id, 20000)
    expect(data.goals).toEqual([{ id, name: 'Trip to Madurai', target: 50000, saved: 20000 }])
    data = putAside(data, id, -90000)
    expect(data.goals[0]!.saved).toBe(0)
    expect(removeGoal(data, id).goals).toEqual([])
    expect(addGoal(data, ' ', 100)).toBe(data)
  })
})

describe('reading a saved file', () => {
  it('reads back what it wrote', () => {
    let data = setBalance(setCurrency(setBudget(log({}, { category: 'income' }), 5000), 'INR'), -700, today)
    data = addRegular(data, regular(), today)
    data = addGoal(removeRegular(data, data.regulars[0]!.id, today), 'Bike', 90000)
    data = putAside(data, data.goals[0]!.id, 500)
    expect(parseMoney(JSON.parse(JSON.stringify(data)))).toEqual(data)
  })
  it('keeps what makes sense from a damaged one', () => {
    const good = { id: 'a', day: today, cents: 5, category: 'boats', note: 4 }
    expect(parseMoney({ currency: 'x', budget: 1.5, entries: [null, good, good, { ...good, id: 'b', cents: '5' }, { ...good, id: 'c', day: '2027-02-30' }], regulars: [{ id: 'r', name: 'Rent', cents: 5, dayOfMonth: 40, since: today }], goals: [{ id: 'g', name: 'Bike', target: 10, saved: 'x' }] }))
      .toEqual({ currency: 'EUR', budget: null, balance: null, entries: [{ id: 'a', day: today, cents: 5, category: 'other', note: '' }], regulars: [], goals: [{ id: 'g', name: 'Bike', target: 10, saved: 0 }] })
    for (const raw of [null, 1, [], { entries: {} }]) expect(parseMoney(raw)).toEqual(emptyMoney())
  })
})

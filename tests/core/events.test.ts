import { describe, expect, it } from 'vitest'
import { beginsOn, emptyEvents, ownAgenda, parseEvents, remindersBetween, removeEvent, saveEvent } from '../../src/core/events'
import { formatDate, formatTime, formatWeekday, formatWhen } from '../../src/core/format'
import type { EventData } from '../../src/shared/types'
import { placeInLanes } from '../../src/core/lanes'
import type { OwnEvent } from '../../src/shared/types'

const make = (event: Partial<OwnEvent>) => saveEvent(emptyEvents(), { title: 'x', day: '2027-01-14', ...event })
const days = (event: Partial<OwnEvent>, ...on: string[]) => { const { items: [e] } = make(event); return on.map((day) => beginsOn(e, day)) }

describe('own events', () => {
  it('adds, changes and removes', () => {
    let data = make({ title: '  Dentist   visit ', start: '09:00', end: '10:00' })
    expect(data.items[0]).toMatchObject({ id: expect.stringMatching(/^e./), title: 'Dentist visit', repeat: 'none', color: 'blue', remind: null })
    data = saveEvent(data, { title: 'Second', day: '2027-01-15' })
    const [first, second] = data.items.map((e) => e.id)
    expect(second).not.toBe(first)
    data = saveEvent(data, { id: first, start: '11:00', end: '12:00' })
    expect(data.items[0]).toMatchObject({ title: 'Dentist visit', start: '11:00', end: '12:00' })
    expect(removeEvent(data, first).items.map((e) => e.id)).toEqual([second])
  })
  it('leaves everything alone without a title or a real day', () => {
    const data = make({})
    expect(saveEvent(data, { title: ' ', day: '2027-01-14' })).toBe(data)
    expect(saveEvent(data, { title: 'x', day: '2027-02-30' })).toBe(data)
    expect(saveEvent(data, { id: data.items[0].id, title: '' })).toBe(data)
    expect(removeEvent(data, 'nope')).toBe(data)
  })
  it('repeats', () => {
    // 14 January 2027 is a Thursday.
    expect(days({ repeat: 'none' }, '2027-01-13', '2027-01-14', '2027-01-15')).toEqual([false, true, false])
    expect(days({ repeat: 'daily', until: '2027-01-16' }, '2027-01-16', '2027-01-17')).toEqual([true, false])
    expect(days({ repeat: 'weekdays' }, '2027-01-15', '2027-01-16', '2027-01-17', '2027-01-18')).toEqual([true, false, false, true])
    expect(days({ repeat: 'weekly' }, '2027-01-20', '2027-01-21')).toEqual([false, true])
    expect(days({ day: '2027-01-31', repeat: 'monthly' }, '2027-02-27', '2027-02-28', '2027-03-28', '2027-03-31', '2027-04-30')).toEqual([false, true, false, true, true])
    expect(days({ day: '2028-02-29', repeat: 'yearly' }, '2029-02-28', '2029-03-29', '2032-02-28', '2032-02-29')).toEqual([true, false, false, true])
  })
  it('can leave out one day of many', () => {
    const daily = make({ repeat: 'daily' })
    const data = removeEvent(daily, daily.items[0].id, '2027-01-16')
    expect(['2027-01-15', '2027-01-16', '2027-01-17'].map((d) => ownAgenda(data, d).length)).toEqual([1, 0, 1])
    const once = make({})
    expect(removeEvent(once, once.items[0].id, '2027-01-14').items).toHaveLength(0)
  })
  it('carries on past midnight and over several days', () => {
    const party = make({ start: '22:00', end: '01:00' })
    expect(ownAgenda(party, '2027-01-14')).toMatchObject([{ start: '22:00', end: '01:00', first: '2027-01-14' }])
    expect(ownAgenda(party, '2027-01-15')).toMatchObject([{ start: '00:00', end: '01:00', first: '2027-01-14', own: party.items[0].id }])
    expect(ownAgenda(make({ start: '22:00', end: '00:00' }), '2027-01-15')).toHaveLength(0)
    const trip = make({ lastDay: '2027-01-16' })
    expect(['2027-01-13', '2027-01-14', '2027-01-16', '2027-01-17'].map((d) => ownAgenda(trip, d).length)).toEqual([0, 1, 1, 0])
    // The same event keeps one id, so lists can show it once.
    expect(ownAgenda(trip, '2027-01-16')[0].id).toBe(ownAgenda(trip, '2027-01-14')[0].id)
  })
  it('reminds once, before the start', () => {
    const at = (day: number, hour: number, minute: number) => new Date(2027, 0, day, hour, minute).getTime()
    const data = make({ start: '09:00', end: '10:00', remind: 30, repeat: 'daily' })
    expect(remindersBetween(data, at(14, 8, 29), at(14, 8, 30))).toMatchObject([{ key: `${data.items[0].id}:2027-01-14:${at(14, 8, 30)}`, day: '2027-01-14' }])
    expect(remindersBetween(data, at(14, 8, 30), at(14, 8, 31))).toHaveLength(0)
    // A day ahead, over midnight, and all day.
    expect(remindersBetween(make({ start: '00:10', remind: 30 }), at(13, 23, 39), at(13, 23, 41))).toHaveLength(1)
    expect(remindersBetween(make({ remind: 1440 }), at(13, 8, 59), at(13, 9, 0))).toHaveLength(1)
    expect(remindersBetween(make({ start: '09:00' }), at(14, 0, 0), at(15, 0, 0))).toHaveLength(0)
    // Moved to the afternoon, it reminds again.
    const moved = saveEvent(data, { id: data.items[0].id, start: '15:00', end: '16:00' })
    expect(remindersBetween(moved, at(14, 14, 29), at(14, 14, 30))[0].key).not.toBe(remindersBetween(data, at(14, 8, 29), at(14, 8, 30))[0].key)
  })
  it('keeps a deleted day deleted when the series moves', () => {
    const shows = (data: EventData, days: string[]) => days.map((d) => ownAgenda(data, d).length)
    // Thursdays without the 21st, moved to Friday of the week after, and back to Monday.
    const weekly = make({ repeat: 'weekly', except: ['2027-01-21', '2027-02-04'] })
    const id = weekly.items[0].id
    expect(shows(saveEvent(weekly, { id, day: '2027-01-15' }), ['2027-01-15', '2027-01-22', '2027-01-29', '2027-02-05'])).toEqual([1, 0, 1, 0])
    expect(shows(saveEvent(weekly, { id, day: '2027-01-11' }), ['2027-01-11', '2027-01-18', '2027-01-25', '2027-02-01'])).toEqual([1, 0, 1, 0])
    const monthly = make({ repeat: 'monthly', except: ['2027-02-14'] })
    expect(shows(saveEvent(monthly, { id: monthly.items[0].id, day: '2027-01-31' }), ['2027-01-31', '2027-02-28', '2027-03-31'])).toEqual([1, 0, 1])
    // Only the time changed.
    expect(saveEvent(weekly, { id, start: '08:00' }).items[0].except).toEqual(weekly.items[0].except)
  })
  it('says which day a reminder is about', () => {
    const when = (day: string, start: string | null) => formatWhen(day, start, '2026-12-31')
    expect(when('2026-12-31', '14:30')).toBe(formatTime('14:30'))
    expect(when('2026-12-31', null)).toBe('Today')
    expect(when('2027-01-01', '14:30')).toBe(`Tomorrow, ${formatTime('14:30')}`)
    expect(when('2027-01-01', null)).toBe('Tomorrow')
    expect(when('2027-01-07', null)).toBe(`${formatWeekday('2027-01-07')}, ${formatDate('2027-01-07')}`)
  })
  it('keeps what makes sense in a damaged file', () => {
    const good = make({ start: '09:00', end: '10:00', repeat: 'weekly', except: ['2027-01-21'], place: 'Here', notes: 'Bring it', remind: 10 })
    expect(parseEvents(JSON.parse(JSON.stringify(good)))).toEqual(good)
    expect(parseEvents({ items: [null, 5, { id: 'a' }, { id: 'b', title: 'ok', day: '2027-01-14', start: '25:00', end: '9', repeat: 'often', color: 'mud', remind: -4, except: ['x'] }, { id: 'b', title: 'twice', day: '2027-01-14' }] }).items)
      .toMatchObject([{ id: 'b', title: 'ok', start: null, end: null, repeat: 'none', color: 'blue', remind: null, except: [] }])
    for (const raw of [undefined, null, 'x', [], { items: 'x' }]) expect(parseEvents(raw)).toEqual(emptyEvents())
  })
})

it('places overlapping events side by side', () => {
  const at = (from: number, to: number) => ({ from, to })
  expect(placeInLanes([at(0, 60), at(30, 90), at(60, 120), at(200, 260)])).toEqual([{ lane: 0, lanes: 2 }, { lane: 1, lanes: 2 }, { lane: 0, lanes: 2 }, { lane: 0, lanes: 1 }])
  expect(placeInLanes([])).toEqual([])
})

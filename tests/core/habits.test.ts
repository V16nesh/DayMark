import { describe, expect, it } from 'vitest'
import {
  addHabit, bestStreak, countDone, editHabit, emptyHabits, marksFor, MAX_HABITS, parseHabits, removeHabit, renameHabit, streakOn, toggleHabit,
} from '../../src/core/habits'
import { addDays, weekdayOf } from '../../src/core/calendar'

const today = '2027-01-02'
const one = addHabit(emptyHabits(), 'Read', '2026-12-28')
const id = one.habits[0].id

describe('habits', () => {
  it('adds tidy names and ignores blank ones', () => {
    const data = addHabit(emptyHabits(), '  Walk   the dog ', today)
    expect(data.habits).toEqual([{ id: expect.stringMatching(/^h./), name: 'Walk the dog', since: today, until: null }])
    expect(addHabit(data, '   ', today)).toBe(data)
  })

  it('stops at twelve active habits, and removing one makes room', () => {
    let data = emptyHabits()
    for (let i = 0; i < 15; i++) data = addHabit(data, `Habit ${i}`, today)
    expect(data.habits).toHaveLength(MAX_HABITS)
    data = addHabit(removeHabit(data, data.habits[1].id, today), 'New one', today)
    expect(marksFor(data, today).map((m) => m.name)).toEqual(['Habit 0', ...Array.from({ length: 10 }, (_, i) => `Habit ${i + 2}`), 'New one'])
  })

  it('never reuses an id, so old ticks cannot move to a new habit', () => {
    let data = toggleHabit(one, id, '2026-12-29')
    data = addHabit(removeHabit(data, id, today), 'Read', today)
    expect(marksFor(data, today)).toEqual([{ id: data.habits[1].id, name: 'Read', done: false, streak: 0 }])
    expect(data.habits[1].id).not.toBe(id)
  })

  it('renames, keeping history', () => {
    const data = toggleHabit(one, id, today)
    expect(marksFor(renameHabit(data, id, ' Read more '), today)[0]).toMatchObject({ name: 'Read more', streak: 1 })
    expect(renameHabit(data, id, ' ')).toBe(data)
    expect(renameHabit(data, 'nope', 'x')).toBe(data)
  })

  it('shows a habit from its first day until the day it was removed', () => {
    const data = removeHabit(one, id, today)
    expect(marksFor(data, '2026-12-27')).toEqual([])
    expect(marksFor(data, '2026-12-28')).toHaveLength(1)
    expect(marksFor(data, '2027-01-01')).toHaveLength(1)
    expect(marksFor(data, today)).toEqual([])
    expect(toggleHabit(data, id, today)).toBe(data)
  })

  it('ticks and unticks without changing the original', () => {
    const before = one
    const ticked = toggleHabit(before, id, today)
    expect(before.done).toEqual({})
    expect(ticked.done).toEqual({ [today]: [id] })
    expect(toggleHabit(ticked, id, today).done).toEqual({})
  })

  it('counts a streak over a year end, and leaves it standing while today is open', () => {
    let data = one
    for (let d = '2026-12-29'; d !== today; d = addDays(d, 1)) data = toggleHabit(data, id, d)
    expect(marksFor(data, today)[0]).toMatchObject({ done: false, streak: 4 })
    expect(streakOn(toggleHabit(data, id, today), id, today)).toBe(5)
    expect(streakOn(data, id, '2027-01-03')).toBe(0)
    expect(streakOn(toggleHabit(data, id, '2026-12-31'), id, today)).toBe(1)
  })

  it('steps over days off, but not over a missed day', () => {
    // Monday to Friday. 2 January 2027 is a Saturday, 28 December 2026 a Monday.
    let data = addHabit(emptyHabits(), 'Read', '2026-12-21', { days: [5, 1, 2, 3, 4, 4], icon: 'book' })
    const id = data.habits[0].id
    expect(data.habits[0]).toMatchObject({ icon: 'book', days: [1, 2, 3, 4, 5] })
    for (const d of ['24', '25', '28', '29', '30', '31']) data = toggleHabit(data, id, `2026-12-${d}`)
    data = toggleHabit(data, id, '2027-01-01')
    expect(streakOn(data, id, '2027-01-03')).toBe(7)
    expect(streakOn(data, id, '2027-01-04')).toBe(7)
    expect(streakOn(data, id, '2027-01-05')).toBe(0)
    // Not on the list on a day off, unless it was done anyway.
    expect(marksFor(data, today)).toEqual([])
    data = toggleHabit(data, id, today)
    expect(marksFor(data, today)[0]).toMatchObject({ done: true, streak: 8 })
  })

  it('knows the best run and the share done', () => {
    let data = addHabit(emptyHabits(), 'Read', '2026-12-21')
    const id = data.habits[0].id
    for (const d of ['21', '22', '23', '26', '27', '31']) data = toggleHabit(data, id, `2026-12-${d}`)
    expect(bestStreak(data, id, today)).toBe(3)
    // Twelve full days, and today is still open.
    expect(countDone(data, id, today)).toEqual({ done: 6, of: 12 })
    expect(countDone(toggleHabit(data, id, today), id, today)).toEqual({ done: 7, of: 13 })
    expect(countDone(data, id, today, 3)).toEqual({ done: 1, of: 2 })
  })

  it('changes name, drawing and days, keeping history', () => {
    const data = toggleHabit(one, id, today)
    const next = editHabit(data, id, 'Read more', { icon: 'moon', days: [0, 6] }, one.habits[0].since)
    expect(next.habits).toEqual([{ id, name: 'Read more', icon: 'moon', days: [0, 6], since: '2026-12-28', until: null }])
    expect(next.done).toBe(data.done)
    // Every day is the same as no choice at all.
    expect(editHabit(next, id, 'Read', { days: [0, 1, 2, 3, 4, 5, 6] }, one.habits[0].since).habits[0]).toEqual({ id, name: 'Read', since: '2026-12-28', until: null })
    expect(editHabit(data, id, '  ', {}, today)).toBe(data)
  })

  it('new weekdays count from today on, and leave the past as it was', () => {
    // Monday, Wednesday and Friday, every one done, up to Friday 1 January 2027.
    let data = addHabit(emptyHabits(), 'Run', '2026-11-30', { days: [1, 3, 5] })
    const id = data.habits[0].id
    for (let d = '2026-11-30'; d !== today; d = addDays(d, 1)) if ([1, 3, 5].includes(weekdayOf(d))) data = toggleHabit(data, id, d)
    expect(streakOn(data, id, today)).toBe(15)
    const daily = editHabit(data, id, 'Run', {}, today)
    expect(daily.habits[0]).toEqual({ id, name: 'Run', before: [{ until: today, days: [1, 3, 5] }], since: '2026-11-30', until: null })
    expect([streakOn(daily, id, today), bestStreak(daily, id, today)]).toEqual([15, 15])
    expect(countDone(daily, id, today)).toEqual(countDone(data, id, today))
    // From today on every day counts, so a missed Saturday ends it.
    expect(streakOn(daily, id, '2027-01-03')).toBe(0)
    expect(marksFor(daily, '2026-12-31')).toEqual([])
    // Changing the mind on the same day leaves nothing behind; a second change later adds up.
    expect(editHabit(daily, id, 'Run', { days: [1, 3, 5] }, today).habits[0]).toEqual(data.habits[0])
    expect(editHabit(daily, id, 'Run', { days: [6] }, today).habits[0].before).toEqual([{ until: today, days: [1, 3, 5] }])
    expect(editHabit(daily, id, 'Run', { days: [6] }, '2027-01-09').habits[0].before).toEqual([{ until: today, days: [1, 3, 5] }, { until: '2027-01-09' }])
    // Only another name: nothing to remember. And it survives the way through the file.
    expect(editHabit(data, id, 'Jog', { days: [5, 3, 1] }, today).habits[0].before).toBeUndefined()
    expect(parseHabits(JSON.parse(JSON.stringify(daily)))).toEqual(daily)
    expect(parseHabits({ habits: [{ ...data.habits[0], before: [{ until: 'soon' }, 5, { until: '2027-01-09', days: ['x'] }, { until: today, days: [3, 1] }] }] }).habits[0].before)
      .toEqual([{ until: today, days: [1, 3] }, { until: '2027-01-09' }])
  })

  it('keeps and shows more than twelve, as when two computers join', () => {
    const habits = Array.from({ length: 16 }, (_, i) => ({ id: `h${i}`, name: `Habit ${i}`, since: today, until: null }))
    const data = parseHabits({ habits, done: { [today]: ['h15'] } })
    expect(data).toEqual({ habits, done: { [today]: ['h15'] } })
    expect(marksFor(data, today)).toHaveLength(16)
    expect(addHabit(data, 'One more', today)).toBe(data)
  })

  it('loads files from before there were drawings and days, and drops broken ones', () => {
    const old = { habits: [{ id: 'h1', name: 'Read', since: today, until: null }], done: { [today]: ['h1'] } }
    expect(parseHabits(old)).toEqual(old)
    const odd = { habits: [{ ...old.habits[0], icon: 'skull', days: ['x', 9, 3] }], done: {} }
    expect(parseHabits(odd).habits).toEqual([{ ...old.habits[0], days: [3] }])
  })

  it('repairs saved data', () => {
    const good = { id: 'h1', name: 'Read', since: today, until: null }
    expect(parseHabits(null)).toEqual(emptyHabits())
    expect(parseHabits({ habits: 'x', done: [] })).toEqual(emptyHabits())
    expect(parseHabits({
      habits: [good, good, { id: 'h2', name: '', since: today }, { id: 'h3', name: 'Run', since: 'soon' }, 7],
      done: { [today]: ['h1', 'h1', 'ghost', 4], '2027-02-30': ['h1'], [addDays(today, 1)]: 'h1' },
    })).toEqual({ habits: [good], done: { [today]: ['h1'] } })
  })
})

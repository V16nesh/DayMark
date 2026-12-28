import { describe, expect, it } from 'vitest'
import {
  activeDays, addWorkout, changeWorkout, emptyFitness, kindTotals, newestFirst, parseFitness, removeWorkout,
  setWeeklyMinutes, weekDays, weekStart, weekTotals, type NewWorkout,
} from '../../src/core/fitness'

const today = '2027-01-14' // a Thursday
const workout = (change: Partial<NewWorkout> = {}): NewWorkout => ({ day: today, kind: 'run', minutes: 30, effort: 2, note: '', ...change })
const log = (...changes: Partial<NewWorkout>[]) => changes.reduce((data, c) => addWorkout(data, workout(c)), emptyFitness())

describe('fitness', () => {
  it('adds, changes and removes a workout', () => {
    let data = log({ note: '  by   the river ' }, { kind: 'yoga' })
    expect(data.workouts[0]).toEqual({ id: expect.stringMatching(/^w./), day: today, kind: 'run', minutes: 30, effort: 2, note: 'by the river' })
    const [first, second] = data.workouts.map((w) => w.id)
    data = changeWorkout(data, first, workout({ minutes: 45.4, effort: 3 }))
    expect(data.workouts[0]).toMatchObject({ id: first, minutes: 45, effort: 3, note: '' })
    expect(removeWorkout(data, first).workouts.map((w) => w.id)).toEqual([second])
    expect(removeWorkout(data, 'nope')).toBe(data)
    // Removed on another computer while it was being changed here: nothing typed is lost.
    expect(changeWorkout(data, 'nope', workout({ minutes: 20 })).workouts.map((w) => w.minutes)).toEqual([45, 30, 20])
  })

  it('keeps minutes and the goal in a sensible range', () => {
    expect(log({ minutes: 0 }, { minutes: 9999 }).workouts.map((w) => w.minutes)).toEqual([1, 1440])
    expect(setWeeklyMinutes(emptyFitness(), -5).weeklyMinutes).toBe(10)
    const data = emptyFitness()
    expect(setWeeklyMinutes(data, 150)).toBe(data)
  })

  it('starts the week on Monday, also over new year', () => {
    expect(['2027-01-11', '2027-01-14', '2027-01-17'].map(weekStart)).toEqual(Array(3).fill('2027-01-11'))
    expect(weekStart('2027-01-01')).toBe('2026-12-28')
  })

  it('adds up days, weeks and kinds', () => {
    const data = log({ day: '2027-01-10', minutes: 99 }, { day: '2027-01-11', minutes: 20 }, { day: '2027-01-11', kind: 'yoga', minutes: 15 }, { minutes: 40 }, { day: '2027-01-18' })
    expect(weekDays(data, today).map((d) => d.minutes)).toEqual([35, 0, 0, 40, 0, 0, 0])
    expect(weekTotals(data, today, 3)).toEqual([{ monday: '2026-12-28', minutes: 0 }, { monday: '2027-01-04', minutes: 99 }, { monday: '2027-01-11', minutes: 75 }])
    expect(kindTotals(data, today)).toEqual([{ kind: 'run', minutes: 60, count: 2 }, { kind: 'yoga', minutes: 15, count: 1 }])
  })

  it('counts days in a row, and leaves today open', () => {
    expect(activeDays(log({ day: '2027-01-12' }, { day: '2027-01-13' }), today)).toBe(2)
    expect(activeDays(log({ day: '2027-01-12' }, { day: '2027-01-13' }, {}, {}), today)).toBe(3)
    expect(activeDays(log({ day: '2027-01-12' }), today)).toBe(0)
  })

  it('lists the newest first', () => {
    const data = log({ day: '2027-01-12' }, {}, { day: '2027-01-13' }, {})
    const [a, b, c, d] = data.workouts
    expect(newestFirst(data)).toEqual([d, b, c, a])
  })

  it('reads back what it wrote', () => {
    const data = setWeeklyMinutes(log({ note: 'a' }, { effort: 1 }), 90)
    expect(parseFitness(JSON.parse(JSON.stringify(data)))).toEqual(data)
  })

  it('keeps what makes sense from a damaged file', () => {
    const good = { id: 'x', day: today, kind: 'dance', minutes: 20, effort: 9, note: 7 }
    expect(parseFitness({ weeklyMinutes: 'many', workouts: [null, 3, good, good, { ...good, id: 'y', day: '2027-02-30' }, { ...good, id: 'z', minutes: NaN }] }))
      .toEqual({ weeklyMinutes: 150, workouts: [{ id: 'x', day: today, kind: 'other', minutes: 20, effort: 2, note: '' }] })
    for (const raw of [null, 'x', [], { workouts: {} }]) expect(parseFitness(raw)).toEqual(emptyFitness())
  })
})

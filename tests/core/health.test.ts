import { describe, expect, it } from 'vitest'
import {
  activeMedicines, addMedicine, changeMedicine, dosesDue, dosesOn, emptyHealth, fromShown, noteDay, parseHealth, removeMedicine,
  setWaterGoal, shownWeight, toggleDose, weightsSince, type NewMedicine,
} from '../../src/core/health'

const today = '2027-01-14'
const medicine = (change: Partial<NewMedicine> = {}): NewMedicine => ({ name: 'Iron', dose: '1 tablet', times: ['20:00', '08:00'], remind: true, ...change })
const withOne = (change: Partial<NewMedicine> = {}) => addMedicine(emptyHealth(), medicine(change), '2027-01-10')
const one = withOne()
const id = one.medicines[0].id
const at = (time: string, day = 14) => new Date(2027, 0, day, Number(time.slice(0, 2)), Number(time.slice(3))).getTime()

describe('the day', () => {
  it('notes values one by one and takes them away again', () => {
    let data = noteDay(noteDay(emptyHealth(), today, { water: 2 }), today, { mood: 4 })
    expect(data.days).toEqual({ [today]: { water: 2, mood: 4 } })
    data = noteDay(noteDay(data, today, { water: 0 }), today, { mood: undefined })
    expect(data.days).toEqual({})
  })

  it('refuses values that cannot be', () => {
    expect(noteDay(emptyHealth(), today, { sleep: 25, weight: 0, water: 400 }).days).toEqual({})
    expect(setWaterGoal(emptyHealth(), 0).waterGoal).toBe(1)
  })

  it('shows a weight as it was entered, in both units', () => {
    for (let shown = 90; shown < 400; shown += 0.1) {
      const value = Math.round(shown * 10) / 10
      expect(shownWeight(fromShown(value, true), true)).toBe(value)
    }
    expect(shownWeight(70, true)).toBe(154.3)
    expect(shownWeight(70.04, false)).toBe(70)
  })

  it('lists weights in order', () => {
    let data = noteDay(emptyHealth(), today, { weight: 70 })
    data = noteDay(noteDay(noteDay(data, '2027-01-02', { weight: 71 }), '2026-12-01', { weight: 72 }), '2027-01-03', { mood: 3 })
    expect(weightsSince(data, '2027-01-01')).toEqual([{ day: '2027-01-02', weight: 71 }, { day: today, weight: 70 }])
  })
})

describe('medicines', () => {
  it('needs a name and a time', () => {
    const data = emptyHealth()
    expect(addMedicine(data, medicine({ name: ' ' }), today)).toBe(data)
    expect(addMedicine(data, medicine({ times: ['25:00'] }), today)).toBe(data)
    expect(one.medicines[0]).toEqual({ id: expect.stringMatching(/^m./), name: 'Iron', dose: '1 tablet', times: ['08:00', '20:00'], since: '2027-01-10', until: null, remind: true })
  })

  it('ticks a dose and takes the tick back', () => {
    const data = toggleDose(one, today, id, '08:00')
    expect(dosesOn(data, today).map((d) => d.taken)).toEqual([true, false])
    expect(dosesOn(data, '2027-01-13').map((d) => d.taken)).toEqual([false, false])
    expect(toggleDose(data, today, id, '08:00').taken).toEqual({})
    expect(toggleDose(data, today, id, '09:00')).toBe(data)
  })

  it('stays on earlier days once removed, and its number is not used again', () => {
    let data = removeMedicine(one, id, today)
    expect(dosesOn(data, today)).toEqual([])
    expect(dosesOn(data, '2027-01-13')).toHaveLength(2)
    data = addMedicine(data, medicine({ name: 'Zinc' }), today)
    expect(data.medicines.at(-1)!.id).not.toBe(id)
  })

  it('moves a tick along with its time', () => {
    const data = changeMedicine(toggleDose(one, today, id, '08:00'), id, medicine({ times: ['09:00', '20:00'] }), today)
    expect(dosesOn(data, today)).toMatchObject([{ time: '09:00', taken: true }, { time: '20:00', taken: false }])
  })

  it('keeps the old times and ticks on earlier days, and stays one medicine', () => {
    const before = toggleDose(toggleDose(one, '2027-01-12', id, '08:00'), today, id, '20:00')
    const data = changeMedicine(before, id, medicine({ times: ['09:00', '13:00', '20:00'], dose: '2 tablets' }), today)
    expect(dosesOn(data, '2027-01-12').map((d) => [d.time, d.taken])).toEqual([['08:00', true], ['20:00', false]])
    expect(dosesOn(data, today).map((d) => [d.time, d.taken])).toEqual([['09:00', false], ['13:00', false], ['20:00', true]])
    expect(activeMedicines(data)).toMatchObject([{ times: ['09:00', '13:00', '20:00'], dose: '2 tablets', since: today }])
    // A second change on the same day has no past to keep.
    const again = changeMedicine(data, activeMedicines(data)[0].id, medicine({ times: ['10:00'] }), today)
    expect(again.medicines).toHaveLength(2)
    expect(dosesDue(data, at('07:00'), at('21:00')).map((d) => d.time)).toEqual(['09:00', '13:00'])
    expect(parseHealth(JSON.parse(JSON.stringify(data)))).toEqual(data)
  })

  it('changes name, dose text and reminder in place', () => {
    const data = changeMedicine(one, id, medicine({ name: 'Iron plus', dose: '', remind: false }), today)
    expect(data.medicines).toEqual([{ ...one.medicines[0], name: 'Iron plus', dose: '', remind: false }])
  })

  it('comes back when it was removed on another computer while being changed here', () => {
    const removed = removeMedicine(toggleDose(one, today, id, '08:00'), id, today)
    const data = changeMedicine(removed, id, medicine({ times: ['09:00', '20:00'] }), today)
    expect(activeMedicines(data)).toHaveLength(1)
    expect(dosesOn(data, today).map((d) => [d.time, d.taken])).toEqual([['09:00', true], ['20:00', false]])
    expect(activeMedicines(changeMedicine(emptyHealth(), id, medicine(), today))).toHaveLength(1)
    expect(changeMedicine(one, id, medicine({ name: ' ' }), today)).toBe(one)
  })
})

describe('reminders', () => {
  it('come once, from just after the last look up to now', () => {
    const data = one
    expect(dosesDue(data, at('07:59'), at('08:00'))).toEqual([{ key: `dose:${id}@08:00:${today}`, id, name: 'Iron', dose: '1 tablet', day: today, time: '08:00' }])
    expect(dosesDue(data, at('08:00'), at('08:01'))).toEqual([])
  })

  it('reach over midnight, each with its own key', () => {
    const due = dosesDue(withOne({ times: ['23:59', '00:00'] }), at('23:58'), at('00:01', 15))
    expect(due.map((d) => [d.day, d.time])).toEqual([[today, '23:59'], ['2027-01-15', '00:00']])
    expect(new Set(due.map((d) => d.key)).size).toBe(2)
  })

  it('stay quiet for what is taken, removed, not started or without a reminder', () => {
    const span = [at('07:00'), at('21:00')] as const
    expect(dosesDue(toggleDose(one, today, id, '08:00'), ...span).map((d) => d.time)).toEqual(['20:00'])
    expect(dosesDue(removeMedicine(one, id, today), ...span)).toEqual([])
    expect(dosesDue(withOne({ remind: false }), ...span)).toEqual([])
    expect(dosesDue(one, at('07:00', 9), at('21:00', 9))).toEqual([])
  })
})

describe('reading a saved file', () => {
  it('reads back what it wrote', () => {
    const data = toggleDose(noteDay(setWaterGoal(one, 6), today, { water: 3, sleep: 7.5, mood: 5, weight: 70.2 }), today, id, '20:00')
    expect(parseHealth(JSON.parse(JSON.stringify(data)))).toEqual(data)
  })

  it('keeps what makes sense from a damaged one', () => {
    const read = parseHealth({
      waterGoal: 900, pounds: 'yes',
      days: { [today]: { water: 3, sleep: 'long', mood: 4.5, weight: -2 }, 'some day': { water: 1 }, '2027-01-13': null },
      medicines: [null, { id: 'a', name: 'Iron', since: today, times: ['08:00', '8', 5, '08:00'] }, { id: 'b', name: '', since: today }, { id: 'c', name: 'Zinc', since: 'x' }],
      taken: { [today]: ['a@08:00', 'a@08:00', 'z@08:00', 'a@late', 4], x: ['a@08:00'] },
    })
    expect(read).toEqual({
      waterGoal: 8, pounds: false, days: { [today]: { water: 3 } },
      medicines: [{ id: 'a', name: 'Iron', dose: '', times: ['08:00'], since: today, until: null, remind: false }],
      taken: { [today]: ['a@08:00'] },
    })
    for (const raw of [null, 5, [], { days: [], medicines: {}, taken: 'x' }]) expect(parseHealth(raw)).toEqual(emptyHealth())
  })
})

import { afterEach, describe, expect, it } from 'vitest'
import { addDays, compareDays, dayInfo, isBirthday, parseKey, todayKey } from '../../src/core/calendar'

const originalZone = process.env.TZ
afterEach(() => {
  if (originalZone === undefined) delete process.env.TZ
  else process.env.TZ = originalZone
})

describe('todayKey', () => {
  it('uses the local date, not the UTC one', () => {
    const instant = new Date('2026-12-31T23:30:00Z')
    process.env.TZ = 'Asia/Kolkata'
    expect(todayKey(instant)).toBe('2027-01-01')
    process.env.TZ = 'America/Los_Angeles'
    expect(todayKey(instant)).toBe('2026-12-31')
  })

  it('changes exactly at local midnight around daylight saving changes', () => {
    process.env.TZ = 'Europe/Berlin'
    expect(todayKey(new Date(2026, 2, 29, 0, 0, 0))).toBe('2026-03-29')
    expect(todayKey(new Date(2026, 2, 29, 23, 59, 59))).toBe('2026-03-29')
    expect(todayKey(new Date(2026, 9, 25, 23, 59, 59))).toBe('2026-10-25')
    expect(todayKey(new Date(2026, 9, 26, 0, 0, 0))).toBe('2026-10-26')
  })
})

describe('addDays and compareDays', () => {
  it('crosses month, year and leap day boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01')
    expect(addDays('2000-02-28', 1)).toBe('2000-02-29')
    expect(addDays('2100-02-28', 1)).toBe('2100-03-01')
    expect(addDays('0099-12-31', 1)).toBe('0100-01-01')
  })

  it.each(['Europe/Berlin', 'America/New_York', 'Pacific/Apia', 'Australia/Lord_Howe'])(
    'never skips or repeats a day in %s', (zone) => {
      process.env.TZ = zone
      let key = '2010-12-31'
      for (let i = 1; i <= 800; i++) {
        const next = addDays(key, 1)
        expect(compareDays(next, key)).toBe(1)
        expect(addDays(next, -1)).toBe(key)
        key = next
      }
      expect(key).toBe('2013-03-10')
    })

  it('orders days', () => {
    expect(compareDays('2026-01-01', '2026-01-01')).toBe(0)
    expect(compareDays('2025-12-31', '2026-01-01')).toBeLessThan(0)
    expect(compareDays('2026-10-01', '2026-09-30')).toBeGreaterThan(0)
  })

  it('rejects dates that do not exist', () => {
    for (const bad of ['2027-02-29', '2026-13-01', '2026-00-10', '2026-1-1', '', 'today', null, 5]) {
      expect(parseKey(bad)).toBeNull()
    }
    expect(() => addDays('2027-02-29', 1)).toThrow(RangeError)
  })
})

describe('dayInfo', () => {
  it('describes an ordinary day', () => {
    expect(dayInfo('2026-12-24', null)).toEqual({
      key: '2026-12-24', year: 2026, month: 12, day: 24, weekday: 4, weekdayName: 'Thursday',
      monthName: 'December', dayOfYear: 358, daysInYear: 365, daysLeft: 7, isoWeek: 52, special: null,
    })
  })

  it('counts both ends of normal and leap years', () => {
    expect(dayInfo('2027-01-01', null)).toMatchObject({ dayOfYear: 1, daysLeft: 364 })
    expect(dayInfo('2027-12-31', null)).toMatchObject({ dayOfYear: 365, daysLeft: 0 })
    expect(dayInfo('2028-12-31', null)).toMatchObject({ dayOfYear: 366, daysInYear: 366, daysLeft: 0 })
  })

  it.each([
    ['2021-01-03', 53], ['2021-01-04', 1], ['2018-12-31', 1], ['2020-12-31', 53],
    ['2023-01-01', 52], ['2024-12-30', 1], ['2027-01-01', 53], ['2026-06-15', 25],
  ])('gives ISO week of %s as %i', (key, week) => {
    expect(dayInfo(key, null).isoWeek).toBe(week)
  })

  it('marks special days, with the birthday first', () => {
    expect(dayInfo('2027-01-01', null).special).toBe('newyear')
    expect(dayInfo('2028-02-29', null).special).toBe('leapday')
    expect(dayInfo('2027-06-15', '06-15').special).toBe('birthday')
    expect(dayInfo('2027-01-01', '01-01').special).toBe('birthday')
    expect(dayInfo('2027-06-16', '06-15').special).toBeNull()
  })

  it('moves a 29 February birthday to the 28th in non-leap years only', () => {
    expect(dayInfo('2027-02-28', '02-29').special).toBe('birthday')
    expect(dayInfo('2027-03-01', '02-29').special).toBeNull()
    expect(dayInfo('2028-02-28', '02-29').special).toBeNull()
    expect(dayInfo('2028-02-29', '02-29').special).toBe('birthday')
    expect(dayInfo('2100-02-28', '02-29').special).toBe('birthday')
  })

  it('validates birthdays', () => {
    expect(isBirthday('02-29')).toBe(true)
    for (const bad of ['02-30', '13-01', '2-3', '', null, 1231]) expect(isBirthday(bad)).toBe(false)
  })
})

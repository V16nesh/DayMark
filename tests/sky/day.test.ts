import { describe, expect, it } from 'vitest'
import type { AgendaItem } from '../../src/shared/types'
import { airAt, habitLine, bodyAt, firstHour, greeting, hangLanterns, moonPhase, sunTimes } from '../../src/sky/day'

const at = (time: string) => Number(time.slice(0, 2)) + Number(time.slice(3)) / 60
const near = (hour: number, time: string) => expect(Math.abs(hour - at(time)) * 60).toBeLessThan(6)
const event = (start: string | null, end: string | null = null): AgendaItem => ({ id: `${start}`, title: 'x', start, end })

describe('sun and moon', () => {
  it('knows sunrise and sunset to a few minutes', () => {
    // Published times for Greenwich at the solstices.
    const greenwich = { latitude: 51.48, longitude: 0 }
    const winter = sunTimes('2026-12-21', greenwich, 0)
    near(winter.rise, '08:04')
    near(winter.set, '15:54')
    const summer = sunTimes('2026-06-21', greenwich, 1)
    near(summer.rise, '04:43')
    near(summer.set, '21:21')
  })
  it('keeps a day and a night everywhere', () => {
    for (const latitude of [-89, -70, 0, 70, 89]) for (const day of ['2026-06-21', '2026-12-21']) for (const [longitude, offset] of [[0, 0], [170, 12], [-170, 12]]) {
      const { rise, set } = sunTimes(day, { latitude, longitude }, offset)
      expect(rise).toBeGreaterThan(0)
      expect(set).toBeLessThan(24)
      expect(set - rise).toBeGreaterThanOrEqual(2)
    }
  })
  it('knows the phase of the moon', () => {
    // Full moon 24 December 2026, new moon 9 December 2026.
    expect(Math.abs(moonPhase('2026-12-24') - 0.5)).toBeLessThan(0.04)
    const fresh = moonPhase('2026-12-09')
    expect(Math.min(fresh, 1 - fresh)).toBeLessThan(0.04)
  })
  it('hands over from moon to sun and back without a jump', () => {
    const sun = { rise: 8, set: 16.4 }
    for (const hour of [8, 16.4]) for (const d of [-0.01, 0.01]) expect(bodyAt(hour + d, sun).up).toBeLessThan(0.01)
    const noon = bodyAt(12.2, sun)
    expect(noon).toMatchObject({ moon: false, height: 1, up: 1 })
    expect(noon.along).toBeCloseTo(0)
    expect(bodyAt(9, sun).along).toBeLessThan(-0.5)
    expect(bodyAt(15.5, sun).along).toBeGreaterThan(0.5)
    expect(bodyAt(23, sun).moon).toBe(true)
  })
  it('changes the light smoothly all day', () => {
    for (const sun of [{ rise: 8, set: 16.4 }, { rise: 4.7, set: 21.4 }, { rise: 11, set: 13 }]) {
      let before = airAt(0, sun)
      for (let h = 0.05; h <= 24; h += 0.05) {
        const now = airAt(h, sun)
        for (const key of ['top', 'middle', 'horizon'] as const) now[key].forEach((v, i) => {
          expect(v).toBeGreaterThanOrEqual(0)
          expect(Math.abs(v - before[key][i])).toBeLessThan(0.12)
        })
        before = now
      }
    }
  })
})

describe('timeline', () => {
  it('starts at five unless something is earlier', () => {
    expect(firstHour([], 14)).toBe(5)
    expect(firstHour([event('03:30')], 14)).toBe(3)
    expect(firstHour([event(null)], 1.5)).toBe(1)
  })
  it('hangs signs without overlap and inside the timeline', () => {
    const items = ['08:00', '08:30', '09:00', '09:10', '12:00', '22:30', '23:30'].map((t) => event(t))
    const signs = hangLanterns(items, 5, 1000, () => 150)
    for (const a of signs) {
      if (a.row < 0) continue
      expect(a.left).toBeGreaterThanOrEqual(0)
      expect(a.left + 150).toBeLessThanOrEqual(1000)
      // The string always meets its own sign.
      expect(a.x).toBeGreaterThanOrEqual(a.left)
      expect(a.x).toBeLessThanOrEqual(a.left + 150)
      for (const b of signs) if (a !== b && a.row === b.row) expect(Math.abs(a.left - b.left)).toBeGreaterThan(150)
    }
    expect(signs.filter((s) => s.row < 0)).toHaveLength(2)
  })
  it('runs an event past midnight to the end of the day, and skips all-day ones', () => {
    const [party, ...rest] = hangLanterns([event('22:00', '01:00'), event(null)], 5, 1000, () => 100)
    expect(party.to).toBe(1000)
    expect(rest).toHaveLength(0)
  })
})

it('greets by the hour and counts habits', () => {
  expect([2, 8, 14, 19, 23].map((hour) => greeting(hour))).toEqual(['Still up?', 'Good morning', 'Good afternoon', 'Good evening', 'Good night'])
  expect(greeting(8, 'birthday')).toBe('Happy birthday')
  const marks = (...done: boolean[]) => done.map((d, i) => ({ id: `${i}`, name: 'x', done: d, streak: 0 }))
  expect(habitLine([])).toBe('')
  expect(habitLine(marks(true, false))).toBe('1 of 2 habits done')
  expect(habitLine(marks(true, true))).toBe('All habits done')
})

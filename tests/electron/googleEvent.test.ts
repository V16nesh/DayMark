import { describe, expect, it } from 'vitest'
import { eventQuery } from '../../src/googleEvent'

const dates = (day: string, start: string | null, end: string | null) =>
  new URLSearchParams(eventQuery({ title: 'Tea & cake', day, start, end }, 'Europe/Berlin')).get('dates')

describe('eventQuery', () => {
  it('fills in title, times and time zone', () => {
    const q = new URLSearchParams(eventQuery({ title: ' Tea & cake ', day: '2026-12-24', start: '15:30', end: '16:00' }, 'Europe/Berlin'))
    expect(Object.fromEntries(q)).toEqual({ action: 'TEMPLATE', text: 'Tea & cake', dates: '20261224T153000/20261224T160000', ctz: 'Europe/Berlin' })
  })
  it('handles all-day, open-ended and overnight events across a year end', () => {
    expect(dates('2026-12-31', null, null)).toBe('20261231/20270101')
    expect(dates('2026-12-24', '09:15', null)).toBe('20261224T091500/20261224T101500')
    expect(dates('2026-12-31', '23:30', null)).toBe('20261231T233000/20270101T003000')
    expect(dates('2026-12-31', '22:00', '01:00')).toBe('20261231T220000/20270101T010000')
  })
})

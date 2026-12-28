import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { agendaFor } from '../../src/core/ics'
import { addDays } from '../../src/core/calendar'

const originalZone = process.env.TZ
beforeEach(() => { process.env.TZ = 'Europe/Berlin' })
afterEach(() => {
  if (originalZone === undefined) delete process.env.TZ
  else process.env.TZ = originalZone
})

const NEW_YORK = `BEGIN:VTIMEZONE
TZID:America/New_York
BEGIN:DAYLIGHT
TZOFFSETFROM:-0500
TZOFFSETTO:-0400
TZNAME:EDT
DTSTART:19700308T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:-0400
TZOFFSETTO:-0500
TZNAME:EST
DTSTART:19701101T020000
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
END:STANDARD
END:VTIMEZONE`

const event = (...lines: string[]) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\n')
const feed = (...parts: string[]) =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//made up//EN', ...parts, 'END:VCALENDAR', ''].join('\n').replace(/\n/g, '\r\n')
const brief = (ics: string, day: string) => agendaFor(ics, day).map((e) => [e.title, e.start, e.end])
const daysWith = (ics: string, from: string, count: number) =>
  Array.from({ length: count }, (_, i) => addDays(from, i)).filter((d) => agendaFor(ics, d).length > 0)

describe('single events', () => {
  it('turns UTC and other zones into local time', () => {
    const ics = feed(NEW_YORK,
      event('UID:a', 'SUMMARY:Call', 'DTSTART:20270115T083000Z', 'DTEND:20270115T090000Z'),
      event('UID:b', 'SUMMARY:Demo', 'DTSTART;TZID=America/New_York:20270115T100000', 'DTEND;TZID=America/New_York:20270115T110000'),
      event('UID:c', 'SUMMARY:Lunch', 'DTSTART:20270115T123000', 'DURATION:PT45M'))
    expect(brief(ics, '2027-01-15')).toEqual([['Call', '09:30', '10:00'], ['Lunch', '12:30', '13:15'], ['Demo', '16:00', '17:00']])
    expect(brief(ics, '2027-01-14')).toEqual([])
  })

  it('tells events without a UID apart', () => {
    const at = ['DTSTART:20270115T083000', 'DTEND:20270115T090000']
    const found = agendaFor(feed(event('SUMMARY:One', ...at), event('SUMMARY:Two', ...at)), '2027-01-15')
    expect(found.map((e) => e.title)).toEqual(['One', 'Two'])
    expect(new Set(found.map((e) => e.id)).size).toBe(2)
  })
  it('knows common zones even when the feed does not describe them', () => {
    const ics = feed(event('UID:a', 'SUMMARY:Tea', 'DTSTART;TZID=Asia/Kolkata:20270701T170000', 'DTEND;TZID=Asia/Kolkata:20270701T180000'))
    expect(brief(ics, '2027-07-01')).toEqual([['Tea', '13:30', '14:30']])
  })

  it('puts an event on the local day, not the UTC day', () => {
    const ics = feed(event('UID:a', 'SUMMARY:Late', 'DTSTART:20270115T233000Z', 'DTEND:20270116T000000Z'))
    expect(brief(ics, '2027-01-15')).toEqual([])
    expect(brief(ics, '2027-01-16')).toEqual([['Late', '00:30', '01:00']])
  })

  it('shows all-day events first, on every day they cover and no more', () => {
    const ics = feed(
      event('UID:t', 'SUMMARY:Early', 'DTSTART:20261231T060000Z', 'DTEND:20261231T070000Z'),
      event('UID:h', 'SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20261230', 'DTEND;VALUE=DATE:20270102'),
      event('UID:o', 'SUMMARY:One day', 'DTSTART;VALUE=DATE:20261231'))
    expect(brief(ics, '2026-12-31')).toEqual([['Holiday', null, null], ['One day', null, null], ['Early', '07:00', '08:00']])
    expect(daysWith(ics, '2026-12-28', 8)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01'])
  })

  it('splits timed events that run past midnight', () => {
    const ics = feed(
      event('UID:p', 'SUMMARY:Party', 'DTSTART:20270115T210000Z', 'DTEND:20270116T010000Z'),
      event('UID:x', 'SUMMARY:Trip', 'DTSTART:20270120T170000Z', 'DTEND:20270122T080000Z'),
      event('UID:m', 'SUMMARY:To midnight', 'DTSTART:20270125T210000Z', 'DTEND:20270125T230000Z'))
    expect(brief(ics, '2027-01-15')).toEqual([['Party', '22:00', '02:00']])
    expect(brief(ics, '2027-01-16')).toEqual([['Party', '00:00', '02:00']])
    expect(brief(ics, '2027-01-20')).toEqual([['Trip', '18:00', null]])
    expect(brief(ics, '2027-01-21')).toEqual([['Trip', null, null]])
    expect(brief(ics, '2027-01-22')).toEqual([['Trip', '00:00', '09:00']])
    expect(brief(ics, '2027-01-25')).toEqual([['To midnight', '22:00', '00:00']])
    expect(brief(ics, '2027-01-26')).toEqual([])
  })

  it('reads folded lines, escapes and missing titles', () => {
    const ics = feed(
      event('UID:a', 'SUMMARY:Bread\\, milk\\; and a very lo', ' ng\\nlist \\\\ things', 'DTSTART:20270115T080000Z'),
      event('UID:b', 'DTSTART:20270115T100000Z'))
    expect(brief(ics, '2027-01-15')).toEqual([['Bread, milk; and a very long list \\ things', '09:00', null], ['Untitled', '11:00', null]])
  })

  it('hides cancelled events', () => {
    const ics = feed(event('UID:a', 'SUMMARY:Off', 'STATUS:CANCELLED', 'DTSTART:20270115T080000Z'))
    expect(agendaFor(ics, '2027-01-15')).toEqual([])
  })
})

describe('repeating events', () => {
  it('keeps the wall-clock time of the event zone when only one side changes its clocks', () => {
    const ics = feed(NEW_YORK, event('UID:a', 'SUMMARY:Sync', 'RRULE:FREQ=WEEKLY',
      'DTSTART;TZID=America/New_York:20270308T100000', 'DTEND;TZID=America/New_York:20270308T103000'))
    expect(brief(ics, '2027-03-08')).toEqual([['Sync', '16:00', '16:30']])
    expect(brief(ics, '2027-03-15')).toEqual([['Sync', '15:00', '15:30']])
    expect(brief(ics, '2027-03-29')).toEqual([['Sync', '16:00', '16:30']])
  })

  it('respects COUNT, UNTIL, BYDAY and yearly leap days', () => {
    const start = 'DTSTART:20270104T090000Z'
    expect(daysWith(feed(event('UID:a', start, 'RRULE:FREQ=DAILY;COUNT=3')), '2027-01-01', 20))
      .toEqual(['2027-01-04', '2027-01-05', '2027-01-06'])
    expect(daysWith(feed(event('UID:a', start, 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270113T090000Z')), '2027-01-01', 30))
      .toEqual(['2027-01-04', '2027-01-06', '2027-01-11', '2027-01-13'])
    expect(daysWith(feed(event('UID:a', 'DTSTART;VALUE=DATE:20270129', 'RRULE:FREQ=MONTHLY;BYDAY=-1FR')), '2027-01-01', 90))
      .toEqual(['2027-01-29', '2027-02-26', '2027-03-26'])
    const leap = feed(event('UID:a', 'DTSTART;VALUE=DATE:20240229', 'RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29'))
    expect(daysWith(leap, '2027-02-25', 6)).toEqual([])
    expect(daysWith(leap, '2028-02-25', 6)).toEqual(['2028-02-29'])
  })

  it('ends on UNTIL whether it is UTC, local or a bare date', () => {
    const zoned = (until: string) => feed(NEW_YORK, event('UID:a', 'DTSTART;TZID=America/New_York:20270104T200000', `RRULE:FREQ=DAILY;UNTIL=${until}`))
    // 20:00 in New York is 02:00 the next day here.
    expect(daysWith(zoned('20270107T010000Z'), '2027-01-01', 20)).toEqual(['2027-01-05', '2027-01-06', '2027-01-07'])
    expect(daysWith(zoned('20270107T005959Z'), '2027-01-01', 20)).toEqual(['2027-01-05', '2027-01-06'])
    expect(daysWith(zoned('20270106T200000'), '2027-01-01', 20)).toEqual(['2027-01-05', '2027-01-06', '2027-01-07'])
    expect(daysWith(zoned('20270106'), '2027-01-01', 20)).toEqual(['2027-01-05', '2027-01-06', '2027-01-07'])
    const wholeDays = (until: string) => feed(event('UID:a', 'DTSTART;VALUE=DATE:20270104', `RRULE:FREQ=DAILY;UNTIL=${until}`))
    for (const until of ['20270106', '20270106T000000Z', '20270106T235959Z']) {
      expect(daysWith(wholeDays(until), '2027-01-01', 20)).toEqual(['2027-01-04', '2027-01-05', '2027-01-06'])
    }
  })

  it('leaves out every excluded date, including several old ones', () => {
    const ics = feed(event('UID:a', 'DTSTART:20270104T090000Z', 'RRULE:FREQ=DAILY;COUNT=7',
      'EXDATE:20260101T090000Z,20260102T090000Z,20260103T090000Z', 'EXDATE:20270105T090000Z', 'EXDATE:20270107T090000Z'))
    expect(daysWith(ics, '2027-01-01', 20)).toEqual(['2027-01-04', '2027-01-06', '2027-01-08', '2027-01-09', '2027-01-10'])
  })

  it('moves single occurrences, and drops cancelled ones', () => {
    const ics = feed(NEW_YORK,
      event('UID:a', 'SUMMARY:Class', 'RRULE:FREQ=WEEKLY;COUNT=4', 'DTSTART;TZID=America/New_York:20270104T100000', 'DURATION:PT1H'),
      event('UID:a', 'SUMMARY:Class (moved)', 'RECURRENCE-ID;TZID=America/New_York:20270111T100000', 'DTSTART:20270113T080000Z', 'DTEND:20270113T090000Z'),
      event('UID:a', 'STATUS:CANCELLED', 'RECURRENCE-ID:20270118T150000Z', 'DTSTART:20270118T150000Z'),
      event('UID:b', 'SUMMARY:Other', 'RRULE:FREQ=WEEKLY;COUNT=2', 'DTSTART;TZID=America/New_York:20270111T100000'))
    expect(brief(ics, '2027-01-04')).toEqual([['Class', '16:00', '17:00']])
    expect(brief(ics, '2027-01-11')).toEqual([['Other', '16:00', null]])
    expect(brief(ics, '2027-01-13')).toEqual([['Class (moved)', '09:00', '10:00']])
    expect(brief(ics, '2027-01-18')).toEqual([['Other', '16:00', null]])
    expect(brief(ics, '2027-01-25')).toEqual([['Class', '16:00', '17:00']])
  })

  it('gives the same answer whatever order days are asked in', () => {
    const lines = ['UID:a', 'DTSTART:20270104T090000Z', 'RRULE:FREQ=DAILY;INTERVAL=2']
    const ics = feed(event(...lines))
    expect(agendaFor(ics, '2027-06-01')).toHaveLength(1)
    expect(agendaFor(ics, '2027-01-04')).toHaveLength(1)
    expect(agendaFor(ics, '2027-01-05')).toHaveLength(0)
  })
})

describe('bad input', () => {
  it('returns nothing, and prints nothing', () => {
    const spies = (['log', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}))
    for (const bad of ['', '   ', 'hello', '<html>Sign in</html>', 'BEGIN:VCALENDAR', undefined, null, 5]) {
      expect(agendaFor(bad as string, '2027-01-01')).toEqual([])
    }
    for (const spy of spies) { expect(spy).not.toHaveBeenCalled(); spy.mockRestore() }
  })

  it('keeps the good events around a broken one', () => {
    const good = event('UID:g', 'SUMMARY:Good', 'DTSTART:20270115T080000Z')
    for (const broken of [
      event('UID:x', 'this line is not iCalendar', 'DTSTART:20270115T080000Z'),
      event('UID:x', 'DTSTART:nonsense', 'RRULE:FREQ=DAILY'),
      event('UID:x', 'DTSTART:20270115T080000Z', 'RRULE:FREQ=SOMETIMES'),
      event('UID:x', 'SUMMARY:No start'),
    ]) {
      expect(brief(feed(broken, good), '2027-01-15')).toContainEqual(['Good', '09:00', null])
    }
  })

  it('survives rules that never match or never stop', () => {
    const ics = feed(
      event('UID:a', 'SUMMARY:Never', 'DTSTART:20270115T080000Z', 'RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30'),
      event('UID:b', 'SUMMARY:Always', 'DTSTART:20270115T080000Z', 'RRULE:FREQ=SECONDLY'),
      event('UID:g', 'SUMMARY:Good', 'DTSTART:20270115T090000Z'))
    const started = performance.now()
    expect(brief(ics, '2027-01-15')).toContainEqual(['Good', '10:00', null])
    expect(performance.now() - started).toBeLessThan(5000)
  })
})

describe('speed', () => {
  it('handles thousands of events and long-running series', () => {
    const events = Array.from({ length: 5000 }, (_, i) => {
      const day = addDays('2015-01-01', i).replace(/-/g, '')
      const repeat = i % 20 === 0 ? ['RRULE:FREQ=WEEKLY'] : []
      return event(`UID:${i}`, `SUMMARY:Event ${i}`, `DTSTART;TZID=America/New_York:${day}T100000`, `DTEND;TZID=America/New_York:${day}T110000`, ...repeat)
    })
    const ics = feed(NEW_YORK, ...events)
    const t0 = performance.now()
    agendaFor(ics, '2027-01-01')
    const first = performance.now() - t0
    const t1 = performance.now()
    for (let i = 0; i < 30; i++) agendaFor(ics, addDays('2027-01-01', i))
    const month = performance.now() - t1
    console.info(`5000 events: first day ${first.toFixed(0)} ms, next 30 days ${month.toFixed(0)} ms`)
    expect(first).toBeLessThan(6000)
    expect(month).toBeLessThan(1000)
  }, 20_000)
})

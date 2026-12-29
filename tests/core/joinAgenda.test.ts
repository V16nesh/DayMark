import { describe, expect, it } from 'vitest'
import { emptyEvents, joinAgenda, ownAgenda, saveEvent } from '../../src/core/events'
import { agendaFor } from '../../src/core/ics'
import { eventQuery } from '../../src/googleEvent'
import type { OwnEvent } from '../../src/shared/types'

const DAY = '2027-03-10'
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone

/** What Google sends back after the filled-in page was saved there. */
function google(event: { title: string; start: string | null; end: string | null }): string {
  const [from, to] = new URLSearchParams(eventQuery({ ...event, day: DAY }, zone)).get('dates')!.split('/')
  const kind = event.start === null ? ';VALUE=DATE' : `;TZID=${zone}`
  const title = event.title.replace(/([,;\\])/g, '\\$1')
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:x@google.com', `SUMMARY:${title}`, `DTSTART${kind}:${from}`, `DTEND${kind}:${to}`, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n')
}
const shown = (own: Partial<OwnEvent>, ics: string, day = DAY) =>
  joinAgenda(agendaFor(ics, day), ownAgenda(saveEvent(emptyEvents(), { day: DAY, ...own }), day)).map((e) => [e.title, e.start, e.end, !!e.own])

describe('an event that is also in Google Calendar', () => {
  it.each([
    ['with a time', { title: 'Tea, cake; more', start: '15:30', end: '16:00' }],
    ['without an end', { title: 'Call', start: '09:15', end: null }],
    ['all day', { title: 'Holiday', start: null, end: null }],
    ['until midnight', { title: 'Film', start: '22:00', end: '00:00' }],
  ])('shows once: %s', (_name, event) => {
    expect(shown(event, google(event))).toEqual([[event.title, event.start, event.end, true]])
  })

  it('shows once on both days when it goes past midnight', () => {
    const party = { title: 'Party', start: '22:00', end: '01:00' }
    expect(shown(party, google(party))).toEqual([['Party', '22:00', '01:00', true]])
    expect(shown(party, google(party), '2027-03-11')).toEqual([['Party', '00:00', '01:00', true]])
  })

  it('shows both when time or title differ, so nothing goes unnoticed', () => {
    const tea = { title: 'Tea', start: '15:30', end: '16:00' }
    expect(shown({ ...tea, start: '15:00' }, google(tea))).toHaveLength(2)
    expect(shown({ ...tea, title: 'Coffee' }, google(tea))).toHaveLength(2)
  })
})

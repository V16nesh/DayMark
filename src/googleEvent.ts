import { addDays } from './core/calendar'
import type { EventDraft } from './shared/host'

/** Query for Google Calendar's "new event" page, already filled in. */
export function eventQuery(d: EventDraft, zone = Intl.DateTimeFormat().resolvedOptions().timeZone): string {
  const flat = (s: string) => s.replace(/[-:]/g, '')
  const stamp = (day: string, time: string) => `${flat(day)}T${flat(time)}00`
  const q = new URLSearchParams({ action: 'TEMPLATE', text: d.title.trim() })
  if (!d.start) q.set('dates', `${flat(d.day)}/${flat(addDays(d.day, 1))}`)
  else {
    const [h, m] = d.start.split(':').map(Number)
    // Without an end it lasts an hour; an end before the start means past midnight.
    const end = d.end ?? `${String((h + 1) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    const endDay = end <= d.start ? addDays(d.day, 1) : d.day
    q.set('dates', `${stamp(d.day, d.start)}/${stamp(endDay, end)}`)
    if (zone) q.set('ctz', zone)
  }
  return q.toString()
}

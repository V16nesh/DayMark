import { describe, expect, it } from 'vitest'
import { emptyEvents, saveEvent } from '../../src/core/events'
import { emptyFitness } from '../../src/core/fitness'
import { emptyHealth } from '../../src/core/health'
import { emptyMoney } from '../../src/core/money'
import { parseSaved } from '../../src/core/saved'

const defaults = { place: null, fahrenheit: false, muted: false, birthday: null, autostart: false }
const empty = { habits: { habits: [], done: {} }, todos: { items: [] }, focus: { workMinutes: 25, breakMinutes: 5, log: {} }, events: emptyEvents(), fitness: emptyFitness(), health: emptyHealth(), money: emptyMoney() }

describe('parseSaved', () => {
  it('round-trips good data', () => {
    const saved = {
      settings: { place: { name: 'Made-up Town', latitude: 50.1, longitude: -3 }, fahrenheit: true, muted: true, birthday: '02-29', autostart: true },
      todos: { items: [{ id: 't1', text: 'Water plants', done: true, doneOn: '2026-12-24' }] },
      focus: { workMinutes: 50, breakMinutes: 10, log: { '2026-12-24': 100 } },
      habits: { habits: [{ id: 'h1', name: 'Read', since: '2026-12-01', until: null }], done: { '2026-12-02': ['h1'] } },
      events: saveEvent(emptyEvents(), { title: 'Dentist', day: '2026-12-28', start: '09:15', end: '10:00', repeat: 'yearly', color: 'rose', remind: 30 }),
      fitness: emptyFitness(),
      health: emptyHealth(), money: emptyMoney(),
    }
    expect(parseSaved(JSON.parse(JSON.stringify(saved)))).toEqual(saved)
  })

  it.each([undefined, null, '', 'garbage', 7, [], {}, { settings: 'x' }])(
    'gives safe defaults for %j', (raw) => {
      expect(parseSaved(raw)).toEqual({ settings: defaults, ...empty })
    })

  it('replaces only the damaged parts', () => {
    expect(parseSaved({
      settings: { muted: 'yes', birthday: '02-30', autostart: true },
    })).toEqual({
      settings: { ...defaults, autostart: true },
      ...empty,
    })
  })
  it('leaves out what an older version saved', () => {
    expect(parseSaved({ progress: { version: 1, top: '2026-12-24', tornCount: 3 } })).toEqual({ settings: defaults, ...empty })
  })
  it('repairs a damaged place and focus record', () => {
    const { settings, focus } = parseSaved({
      settings: { place: { name: 'Nowhere', latitude: 200, longitude: 0 }, fahrenheit: 1 },
      focus: { workMinutes: -5, breakMinutes: '10', log: { '2026-12-24': 30, '2026-02-30': 5, '2026-12-25': NaN } },
    })
    expect(settings).toMatchObject({ place: null, fahrenheit: false })
    expect(focus).toEqual({ workMinutes: 25, breakMinutes: 5, log: { '2026-12-24': 30 } })
  })
})

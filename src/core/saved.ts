import type { DayKey, FocusData, Place, SavedData, Settings } from '../shared/types'
import { isBirthday, parseKey } from './calendar'
import { parseEvents } from './events'
import { parseFitness } from './fitness'
import { parseHabits } from './habits'
import { parseHealth } from './health'
import { parseMoney } from './money'
import { parseTodos } from './todos'

type Fields = Record<string, unknown>
const asFields = (value: unknown): Fields =>
  typeof value === 'object' && value !== null ? (value as Fields) : {}

const numberIn = (value: unknown, min: number, max: number): number | null =>
  typeof value === 'number' && value >= min && value <= max ? value : null

function parsePlace(raw: unknown): Place | null {
  const { name, latitude, longitude } = asFields(raw)
  const [lat, lon] = [numberIn(latitude, -90, 90), numberIn(longitude, -180, 180)]
  if (typeof name !== 'string' || !name.trim() || lat === null || lon === null) return null
  return { name: name.trim(), latitude: lat, longitude: lon }
}

function parseSettings(raw: unknown): Settings {
  const { muted, birthday, autostart, place, fahrenheit } = asFields(raw)
  return {
    place: parsePlace(place),
    fahrenheit: fahrenheit === true,
    muted: muted === true,
    birthday: isBirthday(birthday) ? birthday : null,
    autostart: autostart === true,
  }
}

function parseFocus(raw: unknown): FocusData {
  const { workMinutes, breakMinutes, log } = asFields(raw)
  const kept: Record<DayKey, number> = {}
  for (const [day, minutes] of Object.entries(asFields(log))) {
    const valid = numberIn(minutes, 0, 1440)
    if (parseKey(day) && valid) kept[day] = valid
  }
  return {
    workMinutes: Math.round(numberIn(workMinutes, 1, 240) ?? 25),
    breakMinutes: Math.round(numberIn(breakMinutes, 1, 120) ?? 5),
    log: kept,
  }
}

/** Accepts anything: each damaged field falls back alone. What it does not know is dropped. */
export function parseSaved(raw: unknown): SavedData {
  const { settings, habits, todos, focus, events, fitness, health, money } = asFields(raw)
  return {
    settings: parseSettings(settings),
    habits: parseHabits(habits),
    todos: parseTodos(todos),
    focus: parseFocus(focus),
    events: parseEvents(events),
    fitness: parseFitness(fitness),
    health: parseHealth(health),
    money: parseMoney(money),
  }
}

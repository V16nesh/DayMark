/** Shared contracts between the desktop side, the widgets and the pages. */

/** Local civil date, always 'YYYY-MM-DD'. Never a UTC timestamp. */
export type DayKey = string

export type SpecialDay = 'newyear' | 'leapday' | 'birthday' | null

export interface DayInfo {
  key: DayKey
  year: number
  /** 1-12 */
  month: number
  day: number
  /** 0 = Sunday */
  weekday: number
  weekdayName: string
  monthName: string
  dayOfYear: number
  daysInYear: number
  /** Days remaining after this one: 0 on 31 December. */
  daysLeft: number
  isoWeek: number
  special: SpecialDay
}

export type HabitIcon = 'book' | 'water' | 'walk' | 'stretch' | 'dumbbell' | 'bike' | 'moon' | 'sun' | 'leaf' | 'heart' | 'apple' | 'pen' | 'music' | 'phone' | 'home' | 'coin'

export interface Habit {
  id: string
  name: string
  icon?: HabitIcon
  /** Weekdays it counts on, 0 = Sunday. Missing means every day. */
  days?: number[]
  /** The weekdays it counted on earlier, oldest first, each up to but without that day. Missing days mean every day. */
  before?: { until: DayKey; days?: number[] }[]
  /** First day it counts; earlier days don't show it. */
  since: DayKey
  /** Set when removed: hidden from this day on, but history is kept. */
  until: DayKey | null
}

export interface HabitData {
  habits: Habit[]
  /** Habit ids done, per day. */
  done: Record<DayKey, string[]>
}

/** A habit as it stands on one day. */
export interface HabitMark {
  id: string
  name: string
  done: boolean
  /** Days in a row, counting this day if done. */
  streak: number
}

/** A calendar event on one day. */
export interface AgendaItem {
  id: string
  title: string
  /** Local 'HH:MM', or null for an all-day event. */
  start: string | null
  end: string | null
  /** Id of the user's own event. Missing for events from a connected calendar, which can only be read. */
  own?: string
  /** Day this occurrence begins on. Only for own events. */
  first?: DayKey
  color?: EventColor
  place?: string
}

export type EventColor = 'blue' | 'gold' | 'rose' | 'green' | 'violet'
export type Repeat = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly'

/** An event made in this app. */
export interface OwnEvent {
  id: string
  title: string
  day: DayKey
  /** 'HH:MM', or null for all day. */
  start: string | null
  /** Earlier than the start means past midnight. */
  end: string | null
  /** Last day of an all-day event; otherwise the same as day. */
  lastDay: DayKey
  repeat: Repeat
  /** Last day it may repeat on, or null for ever. */
  until: DayKey | null
  /** Days on which a repeating event was removed. */
  except: DayKey[]
  color: EventColor
  place: string
  notes: string
  /** Minutes before the start, or null for no reminder. */
  remind: number | null
}

export interface EventData {
  items: OwnEvent[]
}

export type WorkoutKind = 'walk' | 'run' | 'ride' | 'strength' | 'yoga' | 'swim' | 'sport' | 'other'

export interface Workout {
  id: string
  day: DayKey
  kind: WorkoutKind
  minutes: number
  /** 1 easy, 2 medium, 3 hard */
  effort: 1 | 2 | 3
  note: string
}

export interface FitnessData {
  /** Goal for one week. */
  weeklyMinutes: number
  workouts: Workout[]
}

export interface HealthDay {
  /** Glasses */
  water?: number
  /** Hours */
  sleep?: number
  /** 1 bad to 5 great */
  mood?: 1 | 2 | 3 | 4 | 5
  /** Always kilograms, whatever is shown. */
  weight?: number
}

export interface Medicine {
  id: string
  name: string
  /** As the user writes it, such as '1 tablet'. */
  dose: string
  /** 'HH:MM', in order */
  times: string[]
  since: DayKey
  until: DayKey | null
  remind: boolean
}

export interface HealthData {
  waterGoal: number
  pounds: boolean
  days: Record<DayKey, HealthDay>
  medicines: Medicine[]
  /** 'medicine id@HH:MM' for each dose taken, per day. */
  taken: Record<DayKey, string[]>
}

/** Income is a category too: it is the one that adds instead of spending. */
export type MoneyCategory = 'food' | 'eatout' | 'home' | 'transport' | 'shopping' | 'health' | 'fun' | 'other' | 'income'

export interface MoneyEntry {
  id: string
  day: DayKey
  /** Whole hundredths, always above zero. */
  cents: number
  category: MoneyCategory
  note: string
}

/** Comes again every month, such as rent. */
export interface MoneyRegular {
  id: string
  name: string
  cents: number
  category: MoneyCategory
  /** 1 to 31; in a shorter month the last day. */
  dayOfMonth: number
  since: DayKey
  /** The first day it no longer counts, or null. */
  until: DayKey | null
}

export interface MoneyGoal {
  id: string
  name: string
  target: number
  saved: number
}

export interface MoneyData {
  /** Three letters, such as 'EUR'. Amounts are never converted. */
  currency: string
  /** For one month, or null. */
  budget: number | null
  /**
   * What the user said they had on this day, without the entries of that day. May be below zero.
   * Everything from this day on moves it; earlier entries were already part of it.
   */
  balance: { day: DayKey; cents: number } | null
  entries: MoneyEntry[]
  regulars: MoneyRegular[]
  goals: MoneyGoal[]
}

export interface Todo {
  id: string
  text: string
  done: boolean
  /** Day it was ticked off, or null while open. */
  doneOn: DayKey | null
}

export interface TodoData {
  /** In the user's order. */
  items: Todo[]
}

export interface FocusData {
  workMinutes: number
  breakMinutes: number
  /** Focused minutes finished, per day. */
  log: Record<DayKey, number>
}

/** Chosen by the user; the weather stays off until there is one. */
export interface Place {
  name: string
  latitude: number
  longitude: number
}

export type Sky = 'clear' | 'cloudy' | 'overcast' | 'fog' | 'rain' | 'snow' | 'storm'

export interface Weather {
  temperature: number
  high: number
  low: number
  sky: Sky
  night: boolean
  /** Next 12 hours: local 'HH:MM', temperature, chance of rain 0..100. */
  hours: { time: string; temperature: number; rain: number }[]
  /** ISO time of the last update. */
  updatedAt: string
}

export interface Settings {
  place: Place | null
  fahrenheit: boolean
  muted: boolean
  /** 'MM-DD' or null */
  birthday: string | null
  autostart: boolean
}

export interface SavedData {
  settings: Settings
  habits: HabitData
  todos: TodoData
  focus: FocusData
  events: EventData
  fitness: FitnessData
  health: HealthData
  money: MoneyData
}

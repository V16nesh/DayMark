import type { DriveState } from './bridge'
import type { AgendaItem, DayInfo, DayKey, EventData, FitnessData, FocusData, HabitData, HealthData, MoneyData, OwnEvent, Place, Settings, TodoData, Weather } from './types'

/** A connected calendar. The address itself never leaves the main process. */
export interface FeedInfo {
  id: string
  name: string
  /** ISO time of the last good sync, or null. */
  syncedAt: string | null
  /** Plain-language problem to show the user, or null. */
  problem: string | null
}

export interface EventDraft {
  title: string
  day: DayKey
  /** 'HH:MM', or null for all day. */
  start: string | null
  end: string | null
}

/** What can change under a widget. */
export type Change = 'day' | 'events' | 'feeds' | 'habits' | 'todos' | 'focus' | 'weather' | 'settings' | 'selected' | 'fitness' | 'health' | 'money' | 'page' | 'drive'

export type Page = 'today' | 'calendar' | 'habits' | 'fitness' | 'health' | 'money'

export type Cue = 'tick' | 'untick' | 'start' | 'done' | 'tap' | 'ignite'

/** Everything a dashboard widget may ask of the app. */
export interface Host {
  today(): DayKey
  /** The day the dashboard is looking at. Usually today; a click in the month changes it. */
  selected(): DayKey
  select(day: DayKey): void
  info(day: DayKey): DayInfo

  agenda(day: DayKey): AgendaItem[]
  feeds(): FeedInfo[]
  /** False when this system has no key storage, so calendar addresses are saved unencrypted. */
  canEncrypt(): boolean
  /** Resolves to null when it worked, or a plain-language problem. */
  addFeed(address: string): Promise<string | null>
  removeFeed(id: string): Promise<void>
  syncNow(): Promise<void>
  /** The user's own events. agenda() already contains them. */
  events(): EventData
  /** Adds an own event, or changes the one with this id. */
  saveEvent(event: Partial<OwnEvent>): void
  /** Removes an own event, or only the occurrence that begins on this day. */
  removeEvent(id: string, only?: DayKey): void
  /**
   * Opens the event window: with an id to change that event, otherwise for a new one with these parts filled in.
   * `on` is the day of the occurrence that was clicked.
   */
  compose(event?: Partial<OwnEvent>, on?: DayKey): void
  /** Opens Google Calendar in the browser with the event filled in. */
  newEvent(draft: EventDraft): void
  openHelp(): void

  habits(): HabitData
  setHabits(next: HabitData): void
  todos(): TodoData
  setTodos(next: TodoData): void
  focus(): FocusData
  setFocus(next: FocusData): void

  fitness(): FitnessData
  setFitness(next: FitnessData): void
  health(): HealthData
  setHealth(next: HealthData): void
  money(): MoneyData
  setMoney(next: MoneyData): void

  page(): Page
  go(page: Page): void

  /** null while there is no place, or nothing has loaded yet. */
  weather(): Weather | null
  weatherProblem(): string | null
  /** Looks a town up by name. Only runs when the user searches. */
  findPlace(name: string): Promise<Place[]>

  settings(): Settings
  setSettings(next: Settings): void
  /** Shows a glass window over everything, and closes the one that is open. For the settings and the composer. */
  openPanel(root: HTMLElement, focus?: HTMLElement | null): void
  closePanel(): void
  /** The copy in Google Drive. A change is announced as 'drive'. */
  drive(): DriveState
  driveSignIn(password: string | null): Promise<string | null>
  driveUnlock(password: string): Promise<string | null>
  driveProtect(password: string): Promise<string | null>
  driveSignOut(erase: boolean): Promise<string | null>
  driveCancel(): void
  driveSync(): void
  /** One short sentence at the bottom of the window, for a few seconds. */
  say(text: string): void
  /** Opens or closes the settings. */
  showSettings(open: boolean): void

  /** Short sound for an action; silent when muted. */
  cue(name: Cue): void
  /** A few flecks of light, centred on this element. */
  sparks(at: Element, count?: number): void
}

export interface Widget {
  /** Called when something it may show has changed. Must keep focus, scroll and half-typed text. */
  refresh(change: Change): void
}

/** The window for making and changing an event. */
export interface Composer extends Widget {
  open(event: Partial<OwnEvent>, on?: DayKey): void
}

export type CreateWidget = (root: HTMLElement, host: Host) => Widget

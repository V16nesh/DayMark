import type { FeedInfo } from './host'
import type { Place, Weather } from './types'

export type Command = 'mute' | 'film' | 'settings' | 'sync'

export interface MenuState {
  muted: boolean
  film: boolean
}

export interface FeedData extends FeedInfo {
  /** Raw iCalendar text from the last good sync. */
  text: string
}

export interface WeatherState {
  weather: Weather | null
  problem: string | null
}

/**
 * How the copy in the user's own Google Drive is doing.
 * off: not signed in. signing-in: the browser is open. syncing and ok speak for themselves.
 * waiting: offline or Google has a problem; it tries again by itself.
 * password: the copy is encrypted and this computer doesn't know the password yet, or no longer.
 * gone: the copy was deleted elsewhere. Nothing is uploaded until the user says so.
 * signed-out: Google no longer accepts this sign-in.
 */
export type DriveStatus = 'off' | 'signing-in' | 'syncing' | 'ok' | 'waiting' | 'password' | 'gone' | 'signed-out'

export interface DriveState {
  /** False when this build has no Google client, so nobody can sign in. */
  available: boolean
  status: DriveStatus
  email: string | null
  /** ISO time of the last good sync. */
  syncedAt: string | null
  /** One sentence for the user, or null. */
  problem: string | null
  /** The copy is protected with the user's own password. */
  encrypted: boolean
}

export interface NativeState {
  saved: unknown
  /** Which state of the data `saved` is; every save says which one it is based on. */
  revision: number
  drive: DriveState
  autostart: boolean
  feeds: FeedData[]
  /** The system can encrypt the calendar address. */
  canEncrypt: boolean
  /** The window has no title bar of its own, so the page leaves room for the buttons. */
  overlayBar: boolean
}

/** What the window may ask of the main process. Nothing else is reachable. */
export interface Bridge {
  load(): Promise<NativeState>
  save(data: unknown, revision: number): void
  /** These four answer null, or one sentence about what went wrong. A password is optional when signing in. */
  driveSignIn(password: string | null): Promise<string | null>
  driveUnlock(password: string): Promise<string | null>
  /** Encrypts the copy from now on, and removes the readable one. */
  driveProtect(password: string): Promise<string | null>
  /** @param erase also deletes the copy in Google Drive. What is on this computer always stays. */
  driveSignOut(erase: boolean): Promise<string | null>
  /** Stops waiting for the browser. */
  driveCancel(): void
  /** Syncs now. After 'gone' it uploads everything again. */
  driveSync(): void
  setAutostart(on: boolean): void
  setFilm(on: boolean): void
  menu(state: MenuState): void
  state(state: MenuState): void
  addFeed(address: string): Promise<string | null>
  removeFeed(id: string): Promise<void>
  sync(): Promise<void>
  /** Opens Google Calendar's new event page in the browser. */
  openCalendar(query: string): void
  openHelp(): void
  /** A message from the system, outside the window. */
  notify(title: string, text: string): void
  findPlace(name: string): Promise<Place[]>
  weather(place: Place | null): void
  onDrive(cb: (state: DriveState) => void): void
  /** Data that came from another computer, already merged. */
  onData(cb: (saved: unknown, revision: number) => void): void
  onFeeds(cb: (feeds: FeedData[]) => void): void
  onWeather(cb: (state: WeatherState) => void): void
  /** The computer woke up from sleep. */
  onWake(cb: () => void): void
  /** Saving failed (it is tried again), or works again. */
  onSaving(cb: (failed: boolean) => void): void
  onCommand(cb: (c: Command) => void): void
}

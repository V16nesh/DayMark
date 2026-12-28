import { randomUUID } from 'node:crypto'
import type { FeedData } from '../src/shared/bridge'
import type { Store } from './store'

const MAX_FEEDS = 6
const MAX_BYTES = 20 * 1024 * 1024
const TIMEOUT = 20_000

/** Turns the secret address into something safe to keep on disk, and back. */
export interface Vault {
  seal(plain: string): string
  open(sealed: string): string | null
}

interface StoredFeed {
  id: string
  name: string
  sealed: string
  syncedAt: string | null
}

type Fetch = (url: string, init: { signal: AbortSignal; redirect: 'follow' | 'manual' }) => Promise<Response>

/** Only Google's own private calendar addresses, so a typo can't send us anywhere else. */
export function checkAddress(raw: string): string | null {
  let url: URL
  try {
    url = new URL(raw.trim().replace(/^webcal:/i, 'https:'))
  } catch {
    return null
  }
  const ok =
    url.protocol === 'https:' &&
    url.hostname === 'calendar.google.com' &&
    !url.port &&
    !url.username &&
    !url.password &&
    /^\/calendar\/ical\/[^/]+\/(private-[^/]+|public)\/(basic|full)\.ics$/.test(url.pathname)
  return ok ? url.origin + url.pathname : null
}

export function calendarName(ics: string): string | null {
  const unfolded = ics.slice(0, 4000).replace(/\r?\n[ \t]/g, '')
  const name = /^X-WR-CALNAME(?:;[^:]*)?:(.*)$/m.exec(unfolded)?.[1]
  return name?.replace(/\\([,;\\])/g, '$1').trim().slice(0, 80) || null
}

/**
 * Google calendars, read through their secret iCal address. That address works
 * like a password: it is stored sealed and never reaches the window or a log.
 */
export class Feeds {
  private readonly stored: StoredFeed[]
  private readonly texts = new Map<string, string>()
  private readonly problems = new Map<string, string>()
  private running: Promise<void> | null = null

  constructor(
    private readonly store: Store,
    private readonly vault: Vault,
    private readonly fetch: Fetch,
    private readonly changed: () => void,
  ) {
    const raw = store.read('calendars.json')
    this.stored = Array.isArray(raw)
      ? raw.filter((f): f is StoredFeed => typeof f?.id === 'string' && /^[\w-]+$/.test(f.id) && typeof f.sealed === 'string' && typeof f.name === 'string')
      : []
    for (const f of this.stored) {
      try {
        const text = store.read(`calendar-${f.id}.json`)
        if (typeof text === 'string') this.texts.set(f.id, text)
      } catch {
        // Only a copy of what Google has; the next sync brings it back.
      }
    }
  }

  list(): FeedData[] {
    return this.stored.map((f) => ({
      id: f.id,
      name: f.name,
      syncedAt: f.syncedAt ?? null,
      problem: this.problems.get(f.id) ?? null,
      text: this.texts.get(f.id) ?? '',
    }))
  }

  async add(raw: string): Promise<string | null> {
    const url = checkAddress(raw)
    if (!url) return "That isn't a Google Calendar iCal address. It starts with https://calendar.google.com/calendar/ical/ and ends in .ics."
    if (this.stored.length >= MAX_FEEDS) return `You can connect up to ${MAX_FEEDS} calendars. Remove one first.`
    if (this.stored.some((f) => this.vault.open(f.sealed) === url)) return 'That calendar is already connected.'
    const got = await this.download(url)
    if ('problem' in got) return got.problem
    const id = randomUUID()
    this.stored.push({ id, name: calendarName(got.text) ?? 'Google Calendar', sealed: this.vault.seal(url), syncedAt: new Date().toISOString() })
    this.texts.set(id, got.text)
    this.store.write(`calendar-${id}.json`, got.text)
    this.saveList()
    this.changed()
    return null
  }

  remove(id: string): void {
    const at = this.stored.findIndex((f) => f.id === id)
    if (at < 0) return
    this.stored.splice(at, 1)
    this.texts.delete(id)
    this.problems.delete(id)
    this.store.remove(`calendar-${id}.json`)
    this.saveList()
    this.changed()
  }

  /** Calls that overlap share one run. */
  sync(): Promise<void> {
    this.running ??= this.run().finally(() => (this.running = null))
    return this.running
  }

  private async run(): Promise<void> {
    if (!this.stored.length) return
    await Promise.all(
      [...this.stored].map(async (f) => {
        const url = this.vault.open(f.sealed)
        const got = url ? await this.download(url) : { problem: 'This calendar has to be connected again on this computer.' }
        if (!this.stored.includes(f)) return
        if ('problem' in got) {
          this.problems.set(f.id, got.problem)
          return
        }
        this.problems.delete(f.id)
        f.syncedAt = new Date().toISOString()
        f.name = calendarName(got.text) ?? f.name
        if (this.texts.get(f.id) !== got.text) {
          this.texts.set(f.id, got.text)
          this.store.write(`calendar-${f.id}.json`, got.text)
        }
      }),
    )
    this.saveList()
    this.changed()
  }

  private async download(url: string): Promise<{ text: string } | { problem: string }> {
    try {
      const res = await this.fetch(url, { signal: AbortSignal.timeout(TIMEOUT), redirect: 'follow' })
      if (res.status === 404 || res.status === 403 || res.status === 401)
        return { problem: 'Google no longer accepts this address. Copy the secret address again and reconnect.' }
      if (!res.ok) return { problem: `Google Calendar answered with an error (${res.status}). It will try again later.` }
      if (Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) return { problem: 'This calendar is too large to sync.' }
      const text = await res.text()
      if (text.length > MAX_BYTES) return { problem: 'This calendar is too large to sync.' }
      if (!text.trimStart().startsWith('BEGIN:VCALENDAR')) return { problem: "Google's answer wasn't a calendar. Check the address." }
      return { text }
    } catch {
      // The error may quote the address, so it isn't passed on.
      return { problem: "Couldn't reach Google Calendar. Check your internet connection." }
    }
  }

  private saveList(): void {
    this.store.write('calendars.json', this.stored)
  }
}

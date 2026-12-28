import { randomUUID } from 'node:crypto'
import { parseSaved } from '../src/core/saved'
import { build, covers, firstDoc, flatten, merge, readDoc, record, recordNew, uniqueIds, writeDoc, type Flat, type SyncDoc } from '../src/core/sync'
import type { DriveState, DriveStatus } from '../src/shared/bridge'
import type { SavedData } from '../src/shared/types'
import { isLocked, makeKey, pack, unpack, type Key } from './envelope'
import type { Vault } from './feeds'
import { DriveError, type Drive, type DriveFile } from './google'
import type { Store } from './store'

const FILE = 'sync.json'
const AFTER_CHANGE = 4000
/** The longest pause between two attempts while Google or the network has a problem. */
const LONGEST = 10 * 60_000
const MIN_PASSWORD = 8

interface Account {
  /** Refresh token, sealed. */
  token: string
  email: string | null
  /** Made from the password, sealed. */
  key: string | null
  /** The copy as it was after the last sync. */
  file: { id: string; version: string } | null
  /** The copy in Drive really is encrypted. */
  locked: boolean
  /** There was a password at some time. From then on no readable copy is written, whatever else goes wrong. */
  mustLock: boolean
  syncedAt: string | null
}

interface Options {
  store: Store
  vault: Vault
  /** Null in a build without a Google client. */
  google: { signIn(signal: AbortSignal): Promise<string>; open(refreshToken: string): Drive } | null
  /** Data came in from elsewhere: save it and show it. */
  arrived(): void
  /** Something changed about the copy itself. */
  changed(state: DriveState): void
  now?: () => number
}

/** What a run ran into, when it isn't an error of Drive's. */
class Stop extends Error {
  constructor(readonly status: DriveStatus, readonly text: string | null) { super(status) }
}

/**
 * Keeps this computer's data and the copy in the user's Google Drive the same.
 * Holds the data for the main process: every save passes through here, signed in or not.
 */
export class Sync {
  private data: SavedData
  private at = 1
  /** What the window was shown at each revision, to tell its changes from ours. */
  private views = new Map<number, Flat>()
  private doc: SyncDoc | null = null
  private readonly device: string
  private account: Account | null = null
  /** Counts the saves, to notice when calendar.json is an older copy than sync.json. */
  private count = 0
  private drive: Drive | null = null
  private status: DriveStatus = 'off'
  private problem: string | null = null
  private dirty = false
  private running: Promise<string | null> | null = null
  private timer: NodeJS.Timeout | undefined
  private storing: NodeJS.Timeout | undefined
  private failures = 0
  private signing: AbortController | null = null
  /** Locked files that were opened with another password than ours. */
  private opened = new Map<string, string>()
  private readonly now: () => number

  constructor(private readonly o: Options, saved: unknown) {
    this.now = o.now ?? Date.now
    this.data = parseSaved(saved)
    let raw: Record<string, unknown> = {}
    try {
      raw = (o.store.read(FILE) ?? {}) as Record<string, unknown>
    } catch {
      // Everything in it can be made again by signing in.
    }
    this.device = typeof raw.device === 'string' && raw.device ? raw.device : randomUUID().slice(0, 8)
    this.account = readAccount(raw.account)
    this.dirty = raw.dirty !== false
    this.count = Number.isInteger(raw.count) ? (raw.count as number) : 0
    const savedCount = (saved as { sync?: unknown } | null)?.sync
    const doc = readDoc(raw.doc)
    // An older calendar.json lacks newer entries, which must not look like the user removed them.
    if (doc && typeof savedCount === 'number' && savedCount >= this.count) {
      this.doc = record(doc, flatten(build(doc, this.data)), flatten(this.data), this.device, this.now())
      if (this.doc !== doc) this.dirty = true
      this.count = savedCount
    } else if (this.account) this.account.file = null
    this.views.set(this.at, flatten(this.data))
    if (this.account) {
      const token = o.google ? o.vault.open(this.account.token) : null
      if (token) {
        this.drive = o.google!.open(token)
        this.status = 'ok'
      } else [this.status, this.problem] = ['signed-out', 'Please sign in again on this computer.']
    }
  }

  get revision(): number { return this.at }
  /** For calendar.json. */
  toSave(): unknown { return { ...this.data, sync: ++this.count } }
  shown(): SavedData { return this.data }

  state(): DriveState {
    return {
      available: !!this.o.google, status: this.o.google ? this.status : 'off', email: this.account?.email ?? null,
      syncedAt: this.account?.syncedAt ?? null, problem: this.problem, encrypted: !!this.account?.locked,
    }
  }

  /** The window changed something, based on what it was shown at `revision`. */
  save(raw: unknown, revision: number): void {
    const next = parseSaved(raw)
    const after = flatten(next)
    const before = this.views.get(revision)
    if (this.doc) {
      const doc = before ? record(this.doc, before, after, this.device, this.now()) : recordNew(this.doc, after, this.device, this.now())
      if (doc !== this.doc) {
        this.doc = doc
        this.dirty = true
        this.later()
      }
    }
    if (revision === this.at || !this.doc) {
      this.data = next
      this.views.set(this.at, after)
    } else {
      // Something arrived while the user was changing something else. Both count.
      if (before) this.views.set(revision, after)
      this.data = { ...this.data, settings: { ...this.data.settings, muted: next.settings.muted, autostart: next.settings.autostart } }
      this.show(build(this.doc, this.data))
    }
  }

  /** After calendar.json was written. This file may lag behind it, but never be ahead. */
  store(now = false): void {
    clearTimeout(this.storing)
    if (!now) {
      this.storing = setTimeout(() => this.store(true), 1000)
      return
    }
    try {
      this.o.store.write(FILE, { device: this.device, account: this.account, dirty: this.dirty, count: this.count, doc: this.doc && writeDoc(this.doc) })
    } catch (e) {
      console.error('Could not save the sync state:', (e as Error).message)
    }
  }

  // ---- what the user can do ------------------------------------------------------

  async signIn(password: string | null): Promise<string | null> {
    if (!this.o.google) return 'This version has no Google sign-in.'
    if (this.signing) return null
    if (password !== null && password.length < MIN_PASSWORD) return `A password needs at least ${MIN_PASSWORD} characters.`
    const before = this.status
    this.signing = new AbortController()
    this.set('signing-in')
    let token: string
    try {
      token = await this.o.google.signIn(this.signing.signal)
    } catch (e) {
      const cancelled = e instanceof DriveError && e.kind === 'cancelled'
      this.set(before, cancelled ? null : say(e))
      return cancelled ? null : say(e)
    } finally {
      this.signing = null
    }
    await this.running
    this.drive = this.o.google.open(token)
    const email = await this.drive.email().catch(() => null)
    this.account = { token: this.o.vault.seal(token), email, key: null, file: null, locked: false, mustLock: this.account?.mustLock ?? false, syncedAt: null }
    this.opened.clear()
    this.dirty = true
    if (password !== null) {
      const problem = await this.usePassword(password)
      if (problem) {
        // Without the password this would upload a readable copy, so better not signed in at all.
        if (this.state().status !== 'password') {
          this.account = this.drive = null
          this.set('off', problem)
        }
        return problem
      }
    }
    return this.sync(true)
  }

  cancel(): void { this.signing?.abort() }

  async unlock(password: string): Promise<string | null> {
    if (!this.account) return null
    return (await this.usePassword(password)) ?? this.sync(true)
  }

  async protect(password: string): Promise<string | null> {
    if (!this.account || this.account.locked) return null
    if (password.length < MIN_PASSWORD) return `A password needs at least ${MIN_PASSWORD} characters.`
    return (await this.usePassword(password)) ?? this.sync(true)
  }

  async signOut(erase: boolean): Promise<string | null> {
    this.cancel()
    clearTimeout(this.timer)
    await this.running
    const drive = this.drive
    // From here on no sync may start, or it would bring the copy back.
    this.drive = null
    if (erase && drive) {
      try {
        for (const file of await drive.list()) await drive.remove(file.id)
      } catch (e) {
        this.drive = drive
        return `The copy could not be deleted, so you are still signed in. ${say(e)}`
      }
    }
    // The stamps stay, so changes made until the next sign-in keep their right time.
    this.account = null
    this.opened.clear()
    this.set('off')
    // At once: no sign-in should be left on the disk.
    this.store(true)
    return null
  }

  /** Before the app closes: brings the last changes to safety, but doesn't wait for long. */
  async finish(limit: number): Promise<void> {
    clearTimeout(this.timer)
    if (this.dirty && this.drive && (this.status === 'ok' || this.status === 'syncing' || this.status === 'waiting'))
      await Promise.race([(async () => { await this.running; if (this.dirty) await this.sync() })(), new Promise((r) => setTimeout(r, limit))])
  }

  // ---- syncing -----------------------------------------------------------------------

  /** Calls that overlap share one run. @param asked the user wants it now, and also after the copy was deleted. */
  sync(asked = false): Promise<string | null> {
    if (!this.drive || !this.account || this.signing) return Promise.resolve(null)
    if (!asked && (this.status === 'password' || this.status === 'gone' || this.status === 'signed-out')) return Promise.resolve(null)
    if (this.running) return asked ? this.running.then(() => this.sync(true)) : this.running
    clearTimeout(this.timer)
    this.running = this.run(this.drive, this.account, asked).finally(() => (this.running = null))
    return this.running
  }

  private async run(drive: Drive, account: Account, asked: boolean): Promise<string | null> {
    this.set('syncing')
    try {
      const files = await drive.list()
      if (!files.length && account.file && !asked) throw new Stop('gone', 'The copy in Google Drive was deleted.')
      const key = this.key()
      const known = files.length === 1 && files[0].version === account.file?.version && files[0].id === account.file.id && !!key === account.locked
      if (!known) {
        const texts = await Promise.all(files.map((f) => drive.read(f.id)))
        const docs: SyncDoc[] = []
        files.forEach((file, i) => {
          if (this.opened.get(file.id) === file.version) return
          docs.push(...this.open(texts[i], key))
        })
        this.take(docs)
        const good = files.findIndex((_, i) => isLocked(texts[i]) === !!key)
        // One file, in the right form, that already has everything: nothing to write.
        const complete = files.length === 1 && good === 0 && docs.length === 1 && docs[0].space === this.doc!.space && covers(docs[0], this.doc!)
        if (complete) this.done(account, files[0], this.doc!, !!key)
        else await this.write(drive, account, files, files[good], key)
      } else if (this.dirty) await this.write(drive, account, files, files[0], key)
      else account.syncedAt = new Date(this.now()).toISOString()
      this.failures = 0
      this.set('ok')
      if (this.dirty) this.later()
      return null
    } catch (e) {
      if (e instanceof Stop) this.set(e.status, e.text)
      else if (e instanceof DriveError && e.kind === 'signed-out') this.set('signed-out', say(e))
      else {
        this.set('waiting', say(e))
        this.failures++
        this.later()
      }
      return this.problem
    } finally {
      this.store()
    }
  }

  private open(text: string, key: Key | null): SyncDoc[] {
    const got = unpack(text, key)
    if (got.state === 'locked' && this.account) this.account.mustLock = true
    if (got.state === 'locked') throw new Stop('password', key ? 'The password was changed on another computer.' : 'The copy in Google Drive is protected with a password.')
    if (got.state === 'newer') throw new Stop('waiting', 'The copy in Google Drive was written by a newer version of this app. Please update it here too.')
    const doc = got.state === 'ok' ? readDoc(got.doc) : null
    // Never written over: it may still be of use to someone.
    if (!doc) throw new Stop('waiting', "The copy in Google Drive is damaged. Nothing was changed. You can sign out, delete the copy and sign in again.")
    return [doc]
  }

  /** Merges what other computers wrote, and shows it. */
  private take(docs: SyncDoc[]): void {
    const ours = docs.find((d) => d.space === this.doc?.space)
    if (!this.doc || (docs.length && !ours)) {
      this.data = uniqueIds(this.data, docs[0] ?? null)
      const copy = docs.length ? docs.reduce(merge) : undefined
      this.doc = firstDoc(this.data, copy?.space ?? randomUUID(), this.device, copy)
      this.dirty = true
      this.show(this.data)
    }
    let doc = this.doc
    for (const other of docs) doc = merge(doc, other)
    if (doc === this.doc) return
    this.doc = doc
    this.show(build(doc, this.data))
  }

  private async write(drive: Drive, account: Account, files: DriveFile[], target: DriveFile | undefined, key: Key | null): Promise<void> {
    if (!key && account.mustLock) throw new Stop('password', 'Please enter your password to go on with the protected copy.')
    if (!this.doc) this.take([])
    const sent = this.doc!
    const text = pack(writeDoc(sent), key)
    const file = target ? await drive.write(target.id, text) : await drive.create(text)
    // Only now that everything is in the new one. This also removes readable copies after a password was set.
    for (const old of files) if (old.id !== file.id) await drive.remove(old.id)
    this.done(account, file, sent, !!key)
  }

  private done(account: Account, file: DriveFile, sent: SyncDoc, locked: boolean): void {
    account.file = { id: file.id, version: file.version }
    account.locked = locked
    account.syncedAt = new Date(this.now()).toISOString()
    this.dirty = this.doc !== sent
    this.opened.clear()
  }

  /** Opens the locked copy with it, or takes it as the new password when there is none. */
  private async usePassword(password: string): Promise<string | null> {
    const { drive, account } = this
    if (!drive || !account) return null
    try {
      const files = await drive.list()
      const texts = await Promise.all(files.map((f) => drive.read(f.id)))
      let key: Key | null = null
      let locked = 0
      const docs: SyncDoc[] = []
      for (const [i, text] of texts.entries()) {
        if (!isLocked(text)) continue
        const closed = unpack(text, null)
        if (closed.state !== 'locked') continue
        locked++
        const candidate = await makeKey(password, closed.salt)
        const got = unpack(text, candidate)
        const doc = got.state === 'ok' ? readDoc(got.doc) : null
        if (!doc) continue
        key ??= candidate
        docs.push(doc)
        this.opened.set(files[i].id, files[i].version)
      }
      if (locked && !key) {
        account.mustLock = true
        const text = "That password doesn't open the copy in Google Drive."
        this.set('password', text)
        return text
      }
      if (docs.length) this.take(docs)
      key ??= await makeKey(password)
      account.mustLock = true
      account.key = this.o.vault.seal(JSON.stringify(key))
      return null
    } catch (e) {
      const text = say(e)
      this.set(e instanceof DriveError && e.kind === 'signed-out' ? 'signed-out' : 'waiting', text)
      return text
    } finally {
      this.store()
    }
  }

  private key(): Key | null {
    if (!this.account?.key) return null
    const text = this.o.vault.open(this.account.key)
    // Going on without it would write a readable copy.
    if (!text) throw new Stop('password', 'Please enter your password again on this computer.')
    return JSON.parse(text) as Key
  }

  private show(data: SavedData): void {
    this.data = data
    this.views.set(++this.at, flatten(data))
    for (const old of this.views.keys()) if (old < this.at - 8) this.views.delete(old)
    this.o.arrived()
  }

  private later(): void {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.sync(), Math.min(LONGEST, AFTER_CHANGE * 2 ** this.failures) * (this.failures ? 0.75 + Math.random() / 2 : 1))
  }

  private set(status: DriveStatus, problem: string | null = null): void {
    this.status = status
    this.problem = problem
    this.o.changed(this.state())
  }
}

function readAccount(raw: unknown): Account | null {
  const a = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  if (typeof a.token !== 'string') return null
  const text = (v: unknown) => (typeof v === 'string' ? v : null)
  const file = a.file as { id?: unknown; version?: unknown } | null
  return {
    token: a.token, email: text(a.email), key: text(a.key), locked: a.locked === true, mustLock: a.mustLock === true || a.locked === true || typeof a.key === 'string', syncedAt: text(a.syncedAt),
    file: file && typeof file.id === 'string' && typeof file.version === 'string' ? { id: file.id, version: file.version } : null,
  }
}

/** Only our own sentences reach the user; anything else could contain addresses or tokens. */
const say = (e: unknown): string => (e instanceof DriveError ? e.message : 'Something went wrong with the sync. It will try again.')

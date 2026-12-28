import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { isLocked } from '../../electron/envelope'
import { DriveError, type Drive } from '../../electron/google'
import { Store } from '../../electron/store'
import { Sync } from '../../electron/sync'
import type { DriveState } from '../../src/shared/bridge'
import type { SavedData } from '../../src/shared/types'

/** The hidden folder, shared by all pretend computers. */
class Folder {
  files = new Map<string, { text: string; version: number; created: number }>()
  fail: DriveError | null = null
  reads = 0
  writes = 0
  private next = 1
  before: ((what: string) => void) | null = null
  drive(): Drive {
    const file = (id: string) => { const f = this.files.get(id)!; return { id, version: String(f.version), created: new Date(f.created).toISOString() } }
    const step = async (what: string) => { await null; if (this.fail) throw this.fail; const b = this.before; this.before = null; b?.(what); if (!b) return; if (this.fail) throw this.fail }
    return {
      list: async () => { await step('list'); return [...this.files.keys()].map(file) },
      read: async (id) => { await step('read'); this.reads++; return this.files.get(id)!.text },
      create: async (text) => { await step('create'); this.writes++; const id = `f${this.next}`; this.files.set(id, { text, version: this.next, created: this.next++ }); return file(id) },
      write: async (id, text) => { await step('write'); this.writes++; this.files.set(id, { ...this.files.get(id)!, text, version: this.next++ }); return file(id) },
      remove: async (id) => { await step('remove'); this.files.delete(id) },
      email: async () => 'someone@example.com',
    }
  }
}
// The key takes a while on purpose, and longer when the computer is busy.
vi.setConfig({ testTimeout: 30_000 })
const vault = { seal: (s: string) => `x${s}`, open: (s: string) => s.slice(1) }
let folder: Folder
let dirs: string[]
let clock: number
beforeEach(() => { folder = new Folder(); dirs = []; clock = 1_800_000_000_000 })
afterEach(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }) })

/** The app without its window: what main.ts does around Sync. */
class Laptop {
  sync!: Sync
  states: DriveState[] = []
  /** What the window shows, and since when. */
  shown!: SavedData
  revision = 0
  constructor(readonly dir = mkdtempSync(join(tmpdir(), 'daymark-sync-'))) { dirs.push(dir); this.start() }
  start() {
    const store = new Store(this.dir)
    this.sync = new Sync({
      store, vault, now: () => clock,
      google: { signIn: async () => 'token', open: () => folder.drive() },
      arrived: () => { this.keep(); this.look() }, changed: (s) => this.states.push(s),
    }, store.read('calendar.json'))
    this.look()
  }
  look() { this.shown = structuredClone(this.sync.shown()); this.revision = this.sync.revision }
  keep() { new Store(this.dir).write('calendar.json', this.sync.toSave(), true) }
  change(edit: (d: SavedData) => void) { clock += 1000; edit(this.shown); this.sync.save(structuredClone(this.shown), this.revision); this.keep() }
  restart() { this.sync.store(true); this.start() }
  todo(text: string) { this.change((d) => { d.todos.items.push({ id: `t${text}`, text, done: false, doneOn: null }) }) }
  get todos() { return this.shown.todos.items.map((t) => t.text) }
  get status() { return this.sync.state().status }
}
const locked = () => [...folder.files.values()].map((f) => isLocked(f.text))

it('brings everything to a new laptop, and changes in both directions', async () => {
  const [a, b] = [new Laptop(), new Laptop()]
  a.todo('one')
  expect(await a.sync.signIn(null)).toBeNull()
  expect(a.sync.state()).toMatchObject({ status: 'ok', email: 'someone@example.com', encrypted: false, syncedAt: new Date(clock).toISOString() })
  b.todo('own')
  expect(await b.sync.signIn(null)).toBeNull()
  expect(b.todos.sort()).toEqual(['one', 'own'])
  await a.sync.sync()
  expect(a.todos.sort()).toEqual(['one', 'own'])
  a.change((d) => { d.todos.items = d.todos.items.filter((t) => t.text !== 'one') })
  await a.sync.sync()
  await b.sync.sync()
  expect(b.todos).toEqual(['own'])
  expect(folder.files.size).toBe(1)
})
it('does nothing when nothing changed', async () => {
  const a = new Laptop()
  a.todo('one')
  await a.sync.signIn(null)
  const { reads, writes } = folder
  await a.sync.sync()
  a.restart()
  await a.sync.sync()
  expect([folder.reads, folder.writes]).toEqual([reads, writes])
})
it('loses nothing when both write at the same moment', async () => {
  const [a, b] = [new Laptop(), new Laptop()]
  await a.sync.signIn(null)
  await b.sync.signIn(null)
  a.todo('from a')
  b.todo('from b')
  await Promise.all([a.sync.sync(), b.sync.sync()])
  for (let i = 0; i < 3; i++) { await a.sync.sync(); await b.sync.sync() }
  // The one whose words were written over still has them, and puts them back when it notices.
  a.change((d) => { d.fitness.weeklyMinutes++ })
  b.change((d) => { d.health.waterGoal = 5 })
  for (let i = 0; i < 3; i++) { await a.sync.sync(); await b.sync.sync() }
  expect(a.todos.sort()).toEqual(['from a', 'from b'])
  expect(b.todos.sort()).toEqual(['from a', 'from b'])
})
it('keeps what the user changes in the very moment news arrives', async () => {
  const [a, b] = [new Laptop(), new Laptop()]
  await a.sync.signIn(null)
  await b.sync.signIn(null)
  a.todo('news')
  await a.sync.sync()
  // The window of b still shows the state before the news, and saves on top of that.
  const [old, revision] = [structuredClone(b.shown), b.revision]
  await b.sync.sync()
  expect(b.todos).toEqual(['news'])
  old.todos.items.push({ id: 'tx', text: 'typed', done: false, doneOn: null })
  b.sync.save(old, revision)
  expect(b.todos.sort()).toEqual(['news', 'typed'])
})
it('works offline, and across restarts', async () => {
  const [a, b] = [new Laptop(), new Laptop()]
  await a.sync.signIn(null)
  await b.sync.signIn(null)
  folder.fail = new DriveError('offline', 'No connection.')
  a.todo('on the train')
  expect(await a.sync.sync()).toBe('No connection.')
  expect(a.status).toBe('waiting')
  a.restart()
  folder.fail = null
  await a.sync.sync()
  await b.sync.sync()
  expect(b.todos).toEqual(['on the train'])
})
it('takes an old backup of calendar.json for what it is', async () => {
  const [a, b] = [new Laptop(), new Laptop()]
  a.todo('one')
  await a.sync.signIn(null)
  await b.sync.signIn(null)
  const backup = readFileSync(join(a.dir, 'calendar.json'), 'utf8')
  a.todo('two')
  await a.sync.sync()
  a.sync.store(true)
  new Store(a.dir).write('calendar.json', JSON.parse(backup))
  a.start()
  await a.sync.sync()
  await b.sync.sync()
  expect(a.todos.sort()).toEqual(['one', 'two'])
  expect(b.todos.sort()).toEqual(['one', 'two'])
})
it('encrypts with a password, and leaves no readable copy behind', async () => {
  const [a, b] = [new Laptop(), new Laptop()]
  a.todo('one')
  await a.sync.signIn(null)
  await b.sync.signIn(null)
  expect(locked()).toEqual([false])
  expect(await a.sync.protect('short')).toMatch(/8 characters/)
  expect(await a.sync.protect('long enough')).toBeNull()
  expect(locked()).toEqual([true])
  expect(a.sync.state().encrypted).toBe(true)
  // The other laptop must neither upload a readable copy nor forget its own changes.
  b.todo('meanwhile')
  await b.sync.sync()
  expect(b.status).toBe('password')
  expect(locked()).toEqual([true])
  expect(await b.sync.unlock('wrong password')).toMatch(/doesn't open/)
  expect(await b.sync.unlock('long enough')).toBeNull()
  expect(b.sync.state()).toMatchObject({ status: 'ok', encrypted: true })
  await a.sync.sync()
  expect(a.todos.sort()).toEqual(['meanwhile', 'one'])
  a.restart()
  a.todo('later')
  await a.sync.sync()
  expect(locked()).toEqual([true])
  expect(readFileSync(join(a.dir, 'sync.json'), 'utf8')).not.toContain('long enough')
})
it('never uploads a readable copy when a password was wanted', async () => {
  const a = new Laptop()
  a.todo('secret')
  folder.before = () => { folder.fail = new DriveError('offline', 'No connection.') }
  expect(await a.sync.signIn('long enough')).toBe('No connection.')
  folder.fail = null
  expect(a.status).toBe('off')
  await a.sync.sync()
  expect(folder.files.size).toBe(0)
  expect(await a.sync.signIn('long enough')).toBeNull()
  expect(locked()).toEqual([true])
})
it('never falls back to a readable copy, even when the protected one is gone', async () => {
  const [a, b] = [new Laptop(), new Laptop()]
  await a.sync.signIn('long enough')
  await b.sync.signIn(null)
  expect(b.status).toBe('password')
  folder.files.clear()
  a.todo('secret')
  folder.fail = new DriveError('signed-out', 'Please sign in again.')
  await a.sync.sync()
  folder.fail = null
  a.restart()
  for (const laptop of [a, b]) {
    await laptop.sync.signIn(null)
    expect(laptop.status).toBe('password')
    laptop.restart()
    await laptop.sync.sync(true)
    expect([laptop.status, folder.files.size]).toEqual(['password', 0])
  }
  expect(await a.sync.unlock('long enough')).toBeNull()
  expect(locked()).toEqual([true])
  // Signing out is a fresh start.
  await a.sync.signOut(true)
  expect(readFileSync(join(a.dir, 'sync.json'), 'utf8')).not.toContain('xtoken')
  expect(await a.sync.signIn(null)).toBeNull()
  expect(locked()).toEqual([false])
})
it('brings two copies together that were made at the same moment', async () => {
  const [a, b] = [new Laptop(), new Laptop()]
  a.todo('from a')
  b.todo('from b')
  await Promise.all([a.sync.signIn(null), b.sync.signIn(null)])
  for (let i = 0; i < 4; i++) { await a.sync.sync(true); await b.sync.sync(true) }
  expect(folder.files.size).toBe(1)
  expect(a.todos.sort()).toEqual(['from a', 'from b'])
  expect(b.todos.sort()).toEqual(['from a', 'from b'])
})
it('never takes what a window far behind does not know for removed', async () => {
  const [a, b] = [new Laptop(), new Laptop()]
  await a.sync.signIn(null)
  await b.sync.signIn(null)
  // This window misses more arrivals than are remembered.
  const [old, since] = [structuredClone(b.shown), b.revision]
  for (let i = 0; i < 12; i++) {
    a.todo(`n${i}`)
    await a.sync.sync()
    await b.sync.sync()
  }
  old.todos.items.push({ id: 'tlate', text: 'late', done: false, doneOn: null })
  b.sync.save(old, since)
  await b.sync.sync()
  await a.sync.sync()
  for (const laptop of [a, b]) expect(laptop.todos.sort()).toEqual([...Array.from({ length: 12 }, (_, i) => `n${i}`), 'late'].sort())
})
it('signs out, with and without deleting the copy', async () => {
  const [a, b] = [new Laptop(), new Laptop()]
  a.todo('one')
  await a.sync.signIn(null)
  await b.sync.signIn(null)
  expect(await a.sync.signOut(false)).toBeNull()
  expect([a.status, folder.files.size]).toEqual(['off', 1])
  a.todo('while signed out')
  a.restart()
  await a.sync.signIn(null)
  await b.sync.sync()
  expect(b.todos).toEqual(['one', 'while signed out'])
  folder.fail = new DriveError('offline', 'No connection.')
  expect(await a.sync.signOut(true)).toMatch(/still signed in/)
  folder.fail = null
  expect(await a.sync.signOut(true)).toBeNull()
  expect(folder.files.size).toBe(0)
  // The other laptop doesn't quietly put it back.
  b.todo('two')
  await b.sync.sync()
  expect([b.status, folder.files.size]).toEqual(['gone', 0])
  await b.sync.sync(true)
  expect([b.status, folder.files.size]).toEqual(['ok', 1])
  expect(a.todos).toEqual(['one', 'while signed out'])
})
it('leaves a damaged or newer copy alone', async () => {
  const a = new Laptop()
  await a.sync.signIn(null)
  for (const text of ['rubbish', '{"app":"daymark-sync","version":9}']) {
    folder.files.set('f1', { text, version: 100 + text.length, created: 1 })
    a.todo(text)
    await a.sync.sync()
    expect(a.status).toBe('waiting')
    expect(folder.files.get('f1')!.text).toBe(text)
  }
})
it('asks to sign in again when Google says so, and keeps everything', async () => {
  const a = new Laptop()
  a.todo('one')
  await a.sync.signIn(null)
  folder.fail = new DriveError('signed-out', 'Please sign in again.')
  a.todo('two')
  await a.sync.sync()
  expect(a.status).toBe('signed-out')
  folder.fail = null
  expect(await a.sync.signIn(null)).toBeNull()
  expect(a.todos).toEqual(['one', 'two'])
})

import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { calendarName, checkAddress, Feeds, type Vault } from '../../electron/feeds'
import { Store } from '../../electron/store'

const GOOD = 'https://calendar.google.com/calendar/ical/someone%40example.com/private-0123abc/basic.ics'
const ICS = 'BEGIN:VCALENDAR\r\nX-WR-CALNAME:Work\\, mostly\r\nEND:VCALENDAR\r\n'
const vault: Vault = { seal: (p) => [...p].reverse().join(''), open: (s) => [...s].reverse().join('') }

let dir: string
let store: Store
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'daymark-test-'))
  store = new Store(dir)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const answer = (body: string, status = 200) => vi.fn(async () => new Response(body, { status }))
const everything = () => readdirSync(dir).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n')

describe('checkAddress', () => {
  it('accepts Google calendar addresses only', () => {
    expect(checkAddress(` ${GOOD} `)).toBe(GOOD)
    expect(checkAddress(GOOD.replace('https', 'webcal'))).toBe(GOOD)
    for (const bad of [
      '',
      'hello',
      GOOD.replace('https', 'http'),
      GOOD.replace('calendar.google.com', 'calendar.google.com.evil.test'),
      GOOD.replace('https://', 'https://me:pw@'),
      GOOD.replace('.com/', '.com:8443/'),
      'https://calendar.google.com/calendar/u/0/r',
      'file:///etc/passwd',
    ])
      expect(checkAddress(bad), bad).toBeNull()
  })
})

describe('Feeds', () => {
  it('connects, names the calendar and remembers it after a restart', async () => {
    const changed = vi.fn()
    const feeds = new Feeds(store, vault, answer(ICS), changed)
    expect(await feeds.add(GOOD)).toBeNull()
    expect(changed).toHaveBeenCalledOnce()
    const again = new Feeds(store, vault, answer(ICS), () => {}).list()
    expect(again).toHaveLength(1)
    expect(again[0]).toMatchObject({ name: 'Work, mostly', text: ICS, problem: null })
  })

  it('never writes the address readable, or hands it to the window', async () => {
    const feeds = new Feeds(store, vault, answer(ICS), () => {})
    await feeds.add(GOOD)
    expect(everything()).not.toContain('private-0123abc')
    expect(JSON.stringify(feeds.list())).not.toContain('private-0123abc')
    if (process.platform !== 'win32') for (const f of readdirSync(dir)) expect(statSync(join(dir, f)).mode & 0o077, f).toBe(0)
  })

  it('does not leak the address through errors', async () => {
    const boom = vi.fn(async (url: string) => Promise.reject(new Error(`failed: ${url}`)))
    const problem = await new Feeds(store, vault, boom, () => {}).add(GOOD)
    expect(problem).toMatch(/internet/)
    expect(problem).not.toContain('private-')
  })

  it('refuses duplicates and answers that are not calendars', async () => {
    const feeds = new Feeds(store, vault, answer(ICS), () => {})
    await feeds.add(GOOD)
    expect(await feeds.add(GOOD)).toMatch(/already/)
    const html = new Feeds(new Store(join(dir, 'b')), vault, answer('<html>sign in</html>'), () => {})
    expect(await html.add(GOOD)).toMatch(/wasn't a calendar/)
    expect(html.list()).toHaveLength(0)
  })

  it('keeps the last good events when a sync fails, then recovers', async () => {
    let body = ICS
    let status = 200
    const feeds = new Feeds(store, vault, async () => new Response(body, { status }), () => {})
    await feeds.add(GOOD)
    status = 500
    await feeds.sync()
    expect(feeds.list()[0]).toMatchObject({ text: ICS })
    expect(feeds.list()[0].problem).toMatch(/500/)
    status = 200
    body = ICS.replace('Work', 'Home')
    await feeds.sync()
    expect(feeds.list()[0]).toMatchObject({ name: 'Home, mostly', problem: null, text: body })
  })

  it('removes a calendar and its events from disk, even mid-sync', async () => {
    let go = () => {}
    let slow = false
    const feeds = new Feeds(store, vault, async () => {
      if (slow) await new Promise<void>((r) => (go = r))
      return new Response(ICS.replace('Work', 'Late'))
    }, () => {})
    await feeds.add(GOOD)
    slow = true
    const running = feeds.sync()
    feeds.remove(feeds.list()[0].id)
    go()
    await running
    expect(feeds.list()).toHaveLength(0)
    expect(readdirSync(dir)).toEqual(['calendars.json'])
  })
})

describe('calendarName', () => {
  it('reads folded names and copes without one', () => {
    expect(calendarName('BEGIN:VCALENDAR\r\nX-WR-CALNAME:Fam\r\n ily\r\n')).toBe('Family')
    expect(calendarName('BEGIN:VCALENDAR\r\n')).toBeNull()
  })
})

describe('Store', () => {
  it('survives a damaged file and keeps a copy of it', () => {
    writeFileSync(join(dir, 'calendar.json'), '{"progress":')
    expect(store.read('calendar.json')).toBeNull()
    expect(readdirSync(dir)).toEqual(['calendar.json.damaged'])
    store.write('calendar.json', { a: 1 })
    expect(store.read('calendar.json')).toEqual({ a: 1 })
  })
})

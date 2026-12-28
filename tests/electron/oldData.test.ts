import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bringOldData } from '../../electron/oldData'

describe('data from the time when the app was called Tearoff', () => {
  let work: string, from: string, to: string
  const files = { 'calendar.json': '{"a":2}', 'calendar.json.old': '{"a":1}', 'calendars.json': '[]', 'calendar-1a-2b.json': '"BEGIN"', 'sync.json': '{}', 'window.json': '{}' }
  beforeEach(() => {
    work = mkdtempSync(join(tmpdir(), 'daymark-old-'))
    ;[from, to] = [join(work, 'Tearoff'), join(work, 'Daymark')]
    mkdirSync(join(from, 'Cache'), { recursive: true })
    for (const [name, text] of Object.entries(files)) writeFileSync(join(from, name), text)
    for (const name of ['Preferences', 'window.json.new', 'SingletonLock']) writeFileSync(join(from, name), 'x')
  })
  afterEach(() => rmSync(work, { recursive: true, force: true }))

  it('is copied once, readable only by the user, and the old folder stays the same', () => {
    const before = readdirSync(from).sort()
    bringOldData(from, to)
    expect(readdirSync(to).sort()).toEqual(Object.keys(files).sort())
    for (const [name, text] of Object.entries(files)) {
      expect(readFileSync(join(to, name), 'utf8')).toBe(text)
      expect(readFileSync(join(from, name), 'utf8')).toBe(text)
      if (process.platform !== 'win32') expect(statSync(join(to, name)).mode & 0o777).toBe(0o600)
    }
    expect(readdirSync(from).sort()).toEqual(before)
  })

  it('never replaces what is already there', () => {
    mkdirSync(to)
    writeFileSync(join(to, 'calendar.json'), 'mine')
    bringOldData(from, to)
    expect(readdirSync(to)).toEqual(['calendar.json'])
    expect(readFileSync(join(to, 'calendar.json'), 'utf8')).toBe('mine')
  })

  it('does nothing without old data', () => {
    bringOldData(join(work, 'nowhere'), to)
    expect(existsSync(to)).toBe(false)
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('says so when it fails, and works the next time', () => {
    chmodSync(join(from, 'calendar.json'), 0)
    expect(() => bringOldData(from, to)).toThrow()
    chmodSync(join(from, 'calendar.json'), 0o600)
    expect(readdirSync(to).filter((name) => !name.endsWith('.new'))).toEqual([])
    bringOldData(from, to)
    expect(readFileSync(join(to, 'calendar.json'), 'utf8')).toBe('{"a":2}')
  })
})

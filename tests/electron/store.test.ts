import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const held = vi.hoisted(() => ({ times: 0 }))
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return {
    ...fs,
    renameSync: (from: string, to: string) => {
      if (held.times-- > 0) throw Object.assign(new Error('held'), { code: 'EPERM' })
      fs.renameSync(from, to)
    },
  }
})
const { Store } = await import('../../electron/store')

let dir: string
let store: InstanceType<typeof Store>
beforeEach(() => {
  held.times = 0
  dir = mkdtempSync(join(tmpdir(), 'daymark-store-'))
  store = new Store(dir)
})
afterEach(() => {
  vi.unstubAllGlobals()
  rmSync(dir, { recursive: true, force: true })
})

it('reads back what was written, and null for nothing', () => {
  expect(store.read('a.json')).toBeNull()
  store.write('a.json', { n: 1 })
  expect(store.read('a.json')).toEqual({ n: 1 })
  expect(readdirSync(dir)).toEqual(['a.json'])
  if (process.platform !== 'win32') expect(statSync(join(dir, 'a.json')).mode & 0o777).toBe(0o600)
})

it('falls back to the version before when the file is damaged or gone', () => {
  store.write('a.json', { n: 1 }, true)
  store.write('a.json', { n: 2 }, true)
  writeFileSync(join(dir, 'a.json'), '')
  expect(store.read('a.json')).toEqual({ n: 1 })
  expect(existsSync(join(dir, 'a.json.damaged'))).toBe(true)
  // The next save works as usual.
  store.write('a.json', { n: 3 }, true)
  expect(store.read('a.json')).toEqual({ n: 3 })
})

it('does not take a file it cannot read for an empty one', () => {
  mkdirSync(join(dir, 'a.json'))
  expect(() => store.read('a.json')).toThrow()
  expect(existsSync(join(dir, 'a.json'))).toBe(true)
})

it('keeps the old file and leaves no half one when writing fails', () => {
  store.write('a.json', { n: 1 })
  const loop: Record<string, unknown> = {}
  loop.self = loop
  expect(() => store.write('a.json', loop)).toThrow()
  expect(store.read('a.json')).toEqual({ n: 1 })
  expect(readdirSync(dir)).toEqual(['a.json'])
})

it('keeps no earlier version unless asked, and removes every trace', () => {
  store.write('a.json', 'secret one')
  store.write('a.json', 'two')
  expect(readdirSync(dir).map((f) => readFileSync(join(dir, f), 'utf8')).join()).not.toContain('secret')
  store.write('a.json', 'three', true)
  store.remove('a.json')
  expect(readdirSync(dir)).toEqual([])
})

it('waits on Windows while another program holds the file, but not for ever', () => {
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'win32' } }))
  store.write('a.json', { n: 1 })
  held.times = 2
  store.write('a.json', { n: 2 })
  expect(store.read('a.json')).toEqual({ n: 2 })
  held.times = 100
  expect(() => store.write('a.json', { n: 3 })).toThrow('held')
  held.times = 0
  expect(store.read('a.json')).toEqual({ n: 2 })
  expect(readdirSync(dir)).toEqual(['a.json'])
})

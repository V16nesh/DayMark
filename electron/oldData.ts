import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'

/** What the app itself saved. Everything else in the folder belongs to Chromium, which makes it anew. */
const OURS = /^(calendar|calendars|calendar-[\w-]+|sync|window)\.json(\.old)?$/
const has = (dir: string) => ['calendar.json', 'calendar.json.old'].some((name) => existsSync(join(dir, name)))

/**
 * Daymark was called Tearoff at first, and the folder with the data carries the name.
 * Copies the data over once; the old folder stays as it is. Throws when that fails,
 * because starting empty would look as if everything was lost.
 */
export function bringOldData(from: string, to: string): void {
  if (has(to) || !has(from)) return
  mkdirSync(to, { recursive: true, mode: 0o700 })
  // First copies of everything under other names, so that a full disk leaves nothing half done.
  // Then calendar.json second to last and its older version last: once one of them is there, this never runs again.
  const place = (name: string) => ['calendar.json', 'calendar.json.old'].indexOf(name)
  const names = readdirSync(from).filter((name) => OURS.test(name)).sort((a, b) => place(a) - place(b))
  for (const name of names) {
    copyFileSync(join(from, name), join(to, `${name}.new`))
    chmodSync(join(to, `${name}.new`), 0o600)
  }
  for (const name of names) renameSync(join(to, `${name}.new`), join(to, name))
}

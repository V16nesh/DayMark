import { chmodSync, closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const HELD = ['EPERM', 'EACCES', 'EBUSY']

/** On Windows a virus scanner or the search index may hold a new file for a moment, and it can't be renamed until then. */
function rename(from: string, to: string): void {
  for (let wait = 10; ; wait *= 2) {
    try {
      return renameSync(from, to)
    } catch (e) {
      if (process.platform !== 'win32' || wait > 160 || !HELD.includes((e as NodeJS.ErrnoException).code ?? '')) throw e
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait)
    }
  }
}

/**
 * Small JSON files, readable only by the user. A new version is fully on the disk
 * before it replaces the old one, so neither a crash nor a power cut leaves half a file.
 */
export class Store {
  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
  }

  /**
   * Null when nothing was saved. Throws when the file is there but can't be read:
   * starting empty would overwrite it with the next save.
   */
  read(name: string): unknown {
    const path = join(this.dir, name)
    const text = this.text(path)
    if (text !== null) {
      try {
        return JSON.parse(text)
      } catch {
        // Keep the damaged file for rescue instead of overwriting it.
        rename(path, `${path}.damaged`)
      }
    }
    try {
      return JSON.parse(this.text(`${path}.old`) ?? 'null')
    } catch {
      return null
    }
  }

  /** @param keep also keep the version before this one. Never for calendar addresses: a removed one has to be gone. */
  write(name: string, data: unknown, keep = false): void {
    const path = join(this.dir, name)
    const temp = `${path}.new`
    try {
      const file = openSync(temp, 'w', 0o600)
      try {
        chmodSync(temp, 0o600)
        writeFileSync(file, JSON.stringify(data))
        fsyncSync(file)
      } finally {
        closeSync(file)
      }
      if (keep) {
        try {
          rename(path, `${path}.old`)
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
        }
      }
      rename(temp, path)
    } catch (e) {
      rmSync(temp, { force: true })
      throw e
    }
  }

  remove(name: string): void {
    for (const end of ['', '.old', '.new', '.damaged']) rmSync(join(this.dir, name + end), { force: true })
  }

  private text(path: string): string | null {
    try {
      return readFileSync(path, 'utf8')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw e
    }
  }
}

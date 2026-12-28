const LETTERS = '0123456789abcdefghijklmnopqrstuvwxyz'

/**
 * A new id, such as 'e7k2m9x4qpz0'. Random rather than counted, because two computers
 * that were both offline must never give the same id to different things.
 */
export function newId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return prefix + Array.from(bytes, (b) => LETTERS[b % 36]).join('')
}

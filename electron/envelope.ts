import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'

/*
 * Turns the synced data into the text that lies in Google Drive, and back: JSON around
 * gzip, and with a password also AES-256-GCM. Everything that isn't secret is authenticated
 * along with the data, so nobody can swap it unnoticed.
 */

const APP = 'daymark-sync'
const VERSION = 1
const MAX_BYTES = 64 * 1024 * 1024
const SCRYPT = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }

/** Made from the password with scrypt. Kept instead of the password. */
export interface Key { salt: string; key: string }

export type Unpacked =
  | { state: 'ok'; doc: unknown }
  /** Encrypted, and there is no key or it is the wrong one. */
  | { state: 'locked'; salt: string }
  | { state: 'damaged' }
  /** Written by a newer version of the app than this one. */
  | { state: 'newer' }

const bytes = (text: string) => Buffer.from(text, 'base64')

/** @param salt from a locked file, to open that one; otherwise a new one is made. */
export function makeKey(password: string, salt = randomBytes(16).toString('base64')): Promise<Key> {
  return new Promise((resolve, reject) =>
    // The same letters can be typed in different ways, depending on the keyboard.
    scrypt(password.normalize('NFKC'), bytes(salt), 32, SCRYPT, (e, key) => (e ? reject(e) : resolve({ salt, key: key.toString('base64') }))))
}

const header = (salt: string) => Buffer.from(JSON.stringify([APP, VERSION, salt]))

export function pack(doc: unknown, key: Key | null): string {
  const data = gzipSync(JSON.stringify(doc))
  if (!key) return JSON.stringify({ app: APP, version: VERSION, data: data.toString('base64') })
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', bytes(key.key), iv)
  cipher.setAAD(header(key.salt))
  const sealed = Buffer.concat([cipher.update(data), cipher.final()])
  return JSON.stringify({ app: APP, version: VERSION, salt: key.salt, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: sealed.toString('base64') })
}

interface Envelope { data: string; salt?: string; iv: string; tag: string }

function parse(text: string): Envelope | 'damaged' | 'newer' {
  let e: Record<string, unknown> | null
  try {
    e = JSON.parse(text)
  } catch {
    return 'damaged'
  }
  if (typeof e !== 'object' || e?.app !== APP || !Number.isInteger(e.version)) return 'damaged'
  if ((e.version as number) > VERSION) return 'newer'
  if (typeof e.data !== 'string') return 'damaged'
  if (e.salt === undefined) return { data: e.data, iv: '', tag: '' }
  const { salt, iv, tag } = e
  if (typeof salt !== 'string' || typeof iv !== 'string' || typeof tag !== 'string') return 'damaged'
  // A shorter tag would be easier to forge.
  if (bytes(salt).length !== 16 || bytes(iv).length !== 12 || bytes(tag).length !== 16) return 'damaged'
  return { data: e.data, salt, iv, tag }
}

export function unpack(text: string, key: Key | null): Unpacked {
  const e = parse(text)
  if (e === 'damaged' || e === 'newer') return { state: e }
  let data = bytes(e.data)
  if (e.salt !== undefined) {
    if (key?.salt !== e.salt) return { state: 'locked', salt: e.salt }
    try {
      const decipher = createDecipheriv('aes-256-gcm', bytes(key.key), bytes(e.iv), { authTagLength: 16 })
      decipher.setAAD(header(e.salt))
      decipher.setAuthTag(bytes(e.tag))
      data = Buffer.concat([decipher.update(data), decipher.final()])
    } catch {
      return { state: 'locked', salt: e.salt }
    }
  }
  try {
    return { state: 'ok', doc: JSON.parse(gunzipSync(data, { maxOutputLength: MAX_BYTES }).toString()) }
  } catch {
    return { state: 'damaged' }
  }
}

/** True for an encrypted file, without opening it. */
export function isLocked(text: string): boolean {
  const e = parse(text)
  return typeof e === 'object' && e.salt !== undefined
}

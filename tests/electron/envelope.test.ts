import { gzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { isLocked, makeKey, pack, unpack } from '../../electron/envelope'

const doc = { space: 's', keys: [['event/e', 1, 'a', { title: 'Secret plan' }]] }

it('packs without a password', () => {
  const text = pack(doc, null)
  expect(isLocked(text)).toBe(false)
  expect(unpack(text, null)).toEqual({ state: 'ok', doc })
})
it('opens only with the password, on another computer too', async () => {
  const key = await makeKey('correct horse')
  const text = pack(doc, key)
  expect(isLocked(text)).toBe(true)
  expect(text).not.toBe(pack(doc, key))
  const closed = unpack(text, null)
  if (closed.state !== 'locked') throw new Error(closed.state)
  expect(unpack(text, await makeKey('correct horse', closed.salt))).toEqual({ state: 'ok', doc })
  expect(unpack(text, await makeKey('wrong horse', closed.salt)).state).toBe('locked')
  // é typed as one letter or as two.
  expect((await makeKey('caf\u00e9 caf\u00e9', key.salt)).key).toBe((await makeKey('cafe\u0301 cafe\u0301', key.salt)).key)
  for (const field of ['data', 'iv', 'tag']) {
    const changed = JSON.parse(text)
    const bytes = Buffer.from(changed[field], 'base64')
    bytes[0] ^= 1
    expect(unpack(JSON.stringify({ ...changed, [field]: bytes.toString('base64') }), key).state).toBe('locked')
  }
  expect(unpack(JSON.stringify({ ...JSON.parse(text), tag: 'AAAA' }), key).state).toBe('damaged')
}, 20_000)
it('knows damaged and newer files', () => {
  for (const text of ['', '{', 'null', '[]', '{"app":"other"}', '{"app":"daymark-sync","version":1}', '{"app":"daymark-sync","version":1,"data":"AAAA"}']) expect(unpack(text, null)).toEqual({ state: 'damaged' })
  expect(unpack('{"app":"daymark-sync","version":2}', null)).toEqual({ state: 'newer' })
  const bomb = JSON.stringify({ app: 'daymark-sync', version: 1, data: gzipSync(Buffer.alloc(70 * 1024 * 1024)).toString('base64') })
  expect(unpack(bomb, null)).toEqual({ state: 'damaged' })
})

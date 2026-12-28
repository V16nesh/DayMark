import { createHash } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { describe, expect, it, vi } from 'vitest'
import { DriveError, openDrive, signIn, type Fetch } from '../../electron/google'

/* No real Google here: a made-up fetch, and real requests to the little local server. */
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata'
const client = { id: 'client-1', secret: 'shh-client' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const refusal = (status: number, reason: string) => json({ error: { code: status, message: 'secret words', errors: [{ domain: 'global', reason, message: 'secret words' }] } }, status)
const kindOf = (work: Promise<unknown>) => work.then(() => 'fine', (e: unknown) => (e instanceof DriveError ? e.kind : `not ours: ${String(e)}`))

describe('signing in', () => {
  /** Starts a sign-in, and plays the browser. */
  function begin(answer: () => Response | Promise<Response> = () => json({ access_token: 'a', refresh_token: 'r-1', scope: SCOPE }), who = client) {
    const stop = new AbortController()
    const fetch = vi.fn<Fetch>(async () => answer())
    let opened!: (url: URL) => void
    const address = new Promise<URL>((resolve) => (opened = resolve))
    const done = signIn({ client: who, fetch, open: (url) => opened(new URL(url)), signal: stop.signal })
    done.catch(() => {})
    const visit = async (query: Record<string, string>, path = '/', init?: RequestInit) => {
      const back = new URL(path, (await address).searchParams.get('redirect_uri')!)
      back.search = String(new URLSearchParams(query))
      return globalThis.fetch(back, init)
    }
    return { stop, fetch, address, done, visit, state: async () => (await address).searchParams.get('state')! }
  }
  const sentTo = (fetch: ReturnType<typeof begin>['fetch']) => new URLSearchParams(String(fetch.mock.calls[0]![1]!.body))

  it('asks only for the hidden folder, with everything that keeps it safe', async () => {
    const s = begin()
    const url = await s.address
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ client_id: 'client-1', response_type: 'code', scope: SCOPE, code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent' })
    expect(url.searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    expect(url.search).not.toContain('shh-client')
    const page = await s.visit({ state: await s.state(), code: 'c-1' })
    expect(await page.text()).toContain('You can close this window')
    expect(page.headers.get('cache-control')).toBe('no-store')
    expect(await s.done).toBe('r-1')

    const sent = sentTo(s.fetch)
    expect(s.fetch.mock.calls[0]![0]).toBe('https://oauth2.googleapis.com/token')
    expect(Object.fromEntries(sent)).toMatchObject({ grant_type: 'authorization_code', code: 'c-1', client_secret: 'shh-client', redirect_uri: url.searchParams.get('redirect_uri') })
    expect(sent.get('code_verifier')).toMatch(/^[\w-]{43,128}$/)
    expect(createHash('sha256').update(sent.get('code_verifier')!).digest('base64url')).toBe(url.searchParams.get('code_challenge'))
  })

  it('leaves an empty client secret out', async () => {
    const s = begin(undefined, { id: 'client-1', secret: '' })
    await s.visit({ state: await s.state(), code: 'c' })
    await s.done
    expect(sentTo(s.fetch).has('client_secret')).toBe(false)
  })

  it('ignores everybody without the right state, path, method and host, and goes on waiting', async () => {
    const s = begin()
    const state = await s.state()
    expect((await s.visit({ state: 'x'.repeat(state.length), code: 'bad' })).status).toBe(404)
    expect((await s.visit({ code: 'bad' })).status).toBe(404)
    expect((await s.visit({ state, code: 'bad' }, '/other')).status).toBe(404)
    expect((await s.visit({ state, code: 'bad' }, '/', { method: 'POST' })).status).toBe(404)
    const { port } = new URL((await s.address).searchParams.get('redirect_uri')!)
    const rebound = await new Promise<number>((resolve, reject) => httpRequest({ host: '127.0.0.1', port, path: `/?state=${state}&code=bad`, headers: { Host: `evil.test:${port}` } }, (r) => { r.resume(); resolve(r.statusCode!) }).on('error', reject).end())
    expect(rebound).toBe(404)
    expect(s.fetch).not.toHaveBeenCalled()
    await s.visit({ state, code: 'good' })
    expect(await s.done).toBe('r-1')
    expect(sentTo(s.fetch).get('code')).toBe('good')
  })

  it('closes the door afterwards', async () => {
    const s = begin()
    await s.visit({ state: await s.state(), code: 'c' })
    await s.done
    await expect(s.visit({})).rejects.toThrow()
  })

  it('stops when the user cancels, also while Google is being asked', async () => {
    const early = begin()
    await early.address
    early.stop.abort()
    expect(await kindOf(early.done)).toBe('cancelled')
    await expect(early.visit({})).rejects.toThrow()

    const late = begin(() => new Promise<Response>(() => {}))
    const page = late.visit({ state: await late.state(), code: 'c' })
    await vi.waitFor(() => expect(late.fetch).toHaveBeenCalled())
    late.stop.abort()
    expect(await kindOf(late.done)).toBe('cancelled')
    expect(await (await page).text()).toContain('Not connected')

    const never = vi.fn()
    expect(await kindOf(signIn({ client, fetch: vi.fn(), open: never, signal: AbortSignal.abort() }))).toBe('cancelled')
    expect(never).not.toHaveBeenCalled()
  })

  it.each([
    ['the user says no', { error: 'access_denied' }, undefined, /not given permission/],
    ['Google reports something else', { error: 'server_error' }, undefined, /did not finish/],
    ['the box was left unticked', { code: 'c' }, () => json({ access_token: 'a', refresh_token: 'r', scope: 'openid' }), /tick it/],
    ['no lasting sign-in comes', { code: 'c' }, () => json({ access_token: 'a', scope: SCOPE }), /try again/],
    ['the code is too old', { code: 'c' }, () => json({ error: 'invalid_grant', error_description: 'secret words' }, 400), /did not finish/],
    ['the network fails', { code: 'c' }, () => Promise.reject(new Error('https://secret.test?code=c')), /no connection/],
  ])('says it in one sentence when %s', async (_what, query, answer, words) => {
    const s = begin(answer)
    await s.visit({ ...query, state: await s.state() } as Record<string, string>)
    const error = await s.done.catch((e: unknown) => e) as DriveError
    expect(error).toBeInstanceOf(DriveError)
    expect(error.message).toMatch(words)
    expect(JSON.stringify([error.message, error.stack, error.cause])).not.toMatch(/secret/)
  })
})

describe('the Drive', () => {
  const file = (id: string, created = '2027-01-01T00:00:00Z') => ({ id, createdTime: created, version: '7' })
  /** A Drive that answers from a list, and hands out numbered tokens. */
  function drive(...answers: (Response | (() => Response | Promise<Response>))[]) {
    let tokens = 0
    const calls: { url: URL; init: RequestInit; auth: string }[] = []
    const refreshes: URLSearchParams[] = []
    const fetch: Fetch = async (url, init = {}) => {
      if (url === 'https://oauth2.googleapis.com/token') {
        refreshes.push(new URLSearchParams(String(init.body)))
        return json({ access_token: `access-${++tokens}`, expires_in: 3599, scope: SCOPE })
      }
      calls.push({ url: new URL(url), init, auth: (init.headers as Record<string, string>).Authorization! })
      const next = answers.shift()
      if (!next) throw new Error('unexpected request')
      return typeof next === 'function' ? next() : next
    }
    return { api: openDrive({ client, fetch, refreshToken: 'refresh-1' }), calls, refreshes }
  }

  it('lists only our file in the hidden folder, over all pages, oldest first', async () => {
    const d = drive(json({ nextPageToken: 'p2', files: [file('b', '2027-02-01T00:00:00Z'), { id: 5 }] }), json({ files: [file('a'), file('b', '2027-02-01T00:00:00Z')] }))
    expect(await d.api.list()).toEqual([{ id: 'a', created: '2027-01-01T00:00:00Z', version: '7' }, { id: 'b', created: '2027-02-01T00:00:00Z', version: '7' }])
    expect(d.calls[0]!.url.origin + d.calls[0]!.url.pathname).toBe('https://www.googleapis.com/drive/v3/files')
    expect(Object.fromEntries(d.calls[0]!.url.searchParams)).toMatchObject({ spaces: 'appDataFolder', q: "name = 'daymark-sync.json' and trashed = false" })
    expect(d.calls[1]!.url.searchParams.get('pageToken')).toBe('p2')
  })

  it('never takes a strange answer for an empty folder', async () => {
    expect(await kindOf(drive(new Response('<html>Log in to this Wi-Fi</html>')).api.list())).toBe('other')
    expect(await kindOf(drive(json({})).api.list())).toBe('other')
  })

  it('reads, creates, writes and removes', async () => {
    const d = drive(new Response('{"ü":1}'), json(file('new')), json(file('new')), new Response(null, { status: 204 }), refusal(404, 'notFound'))
    expect(await d.api.read('a/b')).toBe('{"ü":1}')
    expect(d.calls[0]!.url.href).toBe('https://www.googleapis.com/drive/v3/files/a%2Fb?alt=media')

    expect((await d.api.create('{"x":"ü"}')).id).toBe('new')
    const { url, init } = d.calls[1]!
    expect([init.method, url.pathname, url.searchParams.get('uploadType')]).toEqual(['POST', '/upload/drive/v3/files', 'multipart'])
    const edge = /boundary=(.+)$/.exec((init.headers as Record<string, string>)['Content-Type']!)![1]!
    const parts = String(init.body).split(`--${edge}`)
    expect(parts).toHaveLength(4)
    expect(JSON.parse(parts[1]!.split('\r\n\r\n')[1]!)).toMatchObject({ name: 'daymark-sync.json', parents: ['appDataFolder'] })
    expect(parts[2]!.split('\r\n\r\n')[1]).toBe('{"x":"ü"}\r\n')

    await d.api.write('new', 'text')
    expect([d.calls[2]!.init.method, d.calls[2]!.url.pathname, d.calls[2]!.init.body]).toEqual(['PATCH', '/upload/drive/v3/files/new', 'text'])
    await d.api.remove('new')
    expect(d.calls[3]!.init.method).toBe('DELETE')
    await d.api.remove('gone')
  })

  it('asks for one token for many calls, and keeps it', async () => {
    const d = drive(...Array.from({ length: 4 }, () => new Response('x')))
    await Promise.all([d.api.read('1'), d.api.read('2'), d.api.read('3')])
    await d.api.read('4')
    expect(d.refreshes).toHaveLength(1)
    expect(Object.fromEntries(d.refreshes[0]!)).toEqual({ client_id: 'client-1', client_secret: 'shh-client', grant_type: 'refresh_token', refresh_token: 'refresh-1' })
  })

  it('renews the token once when it is refused, and then gives up', async () => {
    const d = drive(refusal(401, 'authError'), new Response('x'))
    expect(await d.api.read('1')).toBe('x')
    expect(d.calls.map((c) => c.auth)).toEqual(['Bearer access-1', 'Bearer access-2'])
    expect(await kindOf(drive(refusal(401, 'authError'), refusal(401, 'authError')).api.read('1'))).toBe('signed-out')
  })

  it('renews a token that has run out', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const d = drive(new Response('x'), new Response('x'))
    await d.api.read('1')
    vi.setSystemTime(Date.now() + 3_550_000)
    await d.api.read('1')
    vi.useRealTimers()
    expect(d.refreshes).toHaveLength(2)
  })

  it.each([
    [() => refusal(403, 'rateLimitExceeded'), 'busy'], [() => refusal(403, 'userRateLimitExceeded'), 'busy'], [() => refusal(429, 'rateLimitExceeded'), 'busy'],
    [() => refusal(503, 'backendError'), 'busy'], [() => new Response('bad gateway', { status: 502 }), 'busy'], [() => refusal(403, 'storageQuotaExceeded'), 'full'],
    [() => refusal(403, 'insufficientPermissions'), 'signed-out'], [() => refusal(403, 'accessNotConfigured'), 'other'], [() => refusal(400, 'badRequest'), 'other'],
    [() => refusal(404, 'notFound'), 'busy'], [() => Promise.reject(new TypeError('fetch failed https://secret.test')), 'offline'],
  ])('knows what a refusal means (%#)', async (answer, kind) => {
    const error = await drive(answer).api.write('a', 'secret words').catch((e: unknown) => e) as DriveError
    expect(error.kind).toBe(kind)
    expect(JSON.stringify([error.message, error.stack, error.cause])).not.toMatch(/secret|access-1|refresh-1/)
  })

  it.each([
    [() => json({ error: 'invalid_grant' }, 400), 'signed-out'], [() => json({ error: 'invalid_client' }, 401), 'other'],
    [() => new Response('', { status: 500 }), 'busy'], [() => Promise.reject(new Error('no route')), 'offline'],
  ])('knows what it means when no token comes (%#)', async (answer, kind) => {
    expect(await kindOf(openDrive({ client, fetch: async () => answer(), refreshToken: 'r' }).list())).toBe(kind)
  })

  it('gives up on an endless or stuck download', async () => {
    const block = new Uint8Array(1024 * 1024)
    let sent = 0
    const endless = new ReadableStream<Uint8Array>({ pull: (c) => { sent++; c.enqueue(block) } })
    expect(await kindOf(drive(new Response(endless)).api.read('1'))).toBe('other')
    expect(sent).toBeLessThan(25)

    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => { const c = new AbortController(); setTimeout(() => c.abort(), 30); return c.signal })
    expect(await kindOf(drive(new Response(new ReadableStream())).api.read('1'))).toBe('offline')
    expect(await kindOf(drive(() => new Promise<Response>(() => {})).api.read('1'))).toBe('offline')
    timeout.mockRestore()
  })

  it('refuses to send more than Google takes at once', async () => {
    expect(await kindOf(drive().api.create('x'.repeat(5 * 1024 * 1024 + 1)))).toBe('other')
  })

  it('finds the address of the account, or does without', async () => {
    expect(await drive(json({ user: { emailAddress: 'someone@example.com' } })).api.email()).toBe('someone@example.com')
    expect(await drive(refusal(403, 'insufficientPermissions')).api.email()).toBeNull()
    expect(await drive(json({})).api.email()).toBeNull()
  })
})

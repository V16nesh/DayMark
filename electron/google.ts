import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

/** Signing in with Google, and the hidden folder in the user's Drive that only this app can open. */

/** From the 'Desktop app' client in the Google Cloud console. */
export interface Client { id: string; secret: string }
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>

type Kind = 'offline' | 'signed-out' | 'busy' | 'full' | 'cancelled' | 'other'
/**
 * offline: no answer. signed-out: the sign-in no longer counts. busy: try later. full: the Drive has no space left.
 * The message is shown to the user, so it never holds an address, a token or anything Google sent.
 */
export class DriveError extends Error {
  constructor(readonly kind: Kind, message: string) { super(message) }
}

/** version changes with every write, so an unchanged file need not be downloaded. */
export interface DriveFile { id: string; created: string; version: string }

export interface Drive {
  /** All copies, oldest first. Normally there is one; two computers may have made one each at the same moment. */
  list(): Promise<DriveFile[]>
  read(id: string): Promise<string>
  create(text: string): Promise<DriveFile>
  write(id: string, text: string): Promise<DriveFile>
  /** For good, with every older version of it. Fine if it is already gone. */
  remove(id: string): Promise<void>
  email(): Promise<string | null>
}

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata'
const ASK = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN = 'https://oauth2.googleapis.com/token'
const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'
const NAME = 'daymark-sync.json'

const SIGN_IN_TIME = 5 * 60_000
const SHORT = 20_000
const LONG = 90_000
const MAX_DOWNLOAD = 20 * 1024 * 1024
/** What Google takes in one simple upload. */
const MAX_UPLOAD = 5 * 1024 * 1024
const MAX_PAGES = 20

const offline = () => new DriveError('offline', 'No connection to Google. It will try again.')
const cancelled = () => new DriveError('cancelled', 'The sign-in was cancelled.')
const signedOut = () => new DriveError('signed-out', 'Please sign in with Google again.')
const busy = () => new DriveError('busy', 'Google Drive is busy right now. It will try again.')

// ---- one request -------------------------------------------------------------------

interface Answer { status: number; text: string }

/** Waits for something, but gives up as soon as the signal says so. */
function until<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(offline())
    if (signal.aborted) stop()
    signal.addEventListener('abort', stop, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
  })
}

/** Sends one request and reads all of the answer, within a time and a size. Without an answer it throws 'offline'. */
async function request(fetch: Fetch, url: string, init: RequestInit, time: number, stop?: AbortSignal): Promise<Answer> {
  const timer = AbortSignal.timeout(time)
  const signal = stop ? AbortSignal.any([timer, stop]) : timer
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  try {
    const response = await until(signal, fetch(url, { ...init, signal, redirect: 'error', cache: 'no-store' }))
    const parts: Uint8Array[] = []
    let size = 0
    reader = response.body?.getReader()
    for (;;) {
      const part = reader && (await until(signal, reader.read()))
      if (!part || part.done) break
      size += part.value.length
      if (size > MAX_DOWNLOAD) throw new DriveError('other', 'The copy in Google Drive is too large to be read.')
      parts.push(part.value)
    }
    return { status: response.status, text: Buffer.concat(parts).toString('utf8') }
  } catch (e) {
    void reader?.cancel().catch(() => {})
    // The original error may hold the address, so it goes no further.
    throw e instanceof DriveError ? e : offline()
  }
}

function fields(text: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''

/** Asks for tokens, with a code or with the refresh token. */
async function askForTokens(fetch: Fetch, client: Client, what: Record<string, string>, stop?: AbortSignal): Promise<Record<string, unknown>> {
  const body = new URLSearchParams({ client_id: client.id, ...(client.secret ? { client_secret: client.secret } : {}), ...what })
  const { status, text } = await request(fetch, TOKEN, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: body.toString(),
  }, SHORT, stop)
  const answer = fields(text)
  if (status === 200 && isText(answer.access_token)) return answer
  if (status === 429 || status >= 500) throw busy()
  if (answer.error === 'invalid_grant') throw signedOut()
  throw new DriveError('other', 'Google did not accept the sign-in.')
}

// ---- signing in --------------------------------------------------------------------

const page = (title: string, text: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Daymark</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;gap:8px;padding:24px;text-align:center;background:#1b2f63;color:#fff;font:17px/1.5 system-ui,sans-serif}h1{margin:0;font-size:30px;font-weight:500}p{margin:0;opacity:.88}</style>
<h1>${title}</h1><p>${text}</p></html>`

function answerBrowser(response: ServerResponse, status: number, html: string): Promise<void> {
  response.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", Connection: 'close',
  })
  return new Promise((resolve) => {
    response.once('close', resolve)
    response.end(html, () => resolve())
  })
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

/** Opens the browser and waits for the answer. Resolves to the refresh token. */
export async function signIn(o: { client: Client; fetch: Fetch; open: (url: string) => void; signal: AbortSignal }): Promise<string> {
  if (o.signal.aborted) throw cancelled()
  // Too late counts as given up: the user left the browser alone.
  const stop = AbortSignal.any([o.signal, AbortSignal.timeout(SIGN_IN_TIME)])
  const verifier = randomBytes(48).toString('base64url')
  const state = randomBytes(32).toString('base64url')
  let origin = ''

  let arrived!: (answer: { query: URLSearchParams; response: ServerResponse }) => void
  let failed!: (error: DriveError) => void
  const answered = new Promise<{ query: URLSearchParams; response: ServerResponse }>((resolve, reject) => [arrived, failed] = [resolve, reject])
  // It may fail before anybody waits for it.
  answered.catch(() => {})
  let taken = false
  const server = createServer((request, response) => {
    const url = URL.canParse(request.url ?? '', origin) ? new URL(request.url!, origin) : null
    const good = !taken && request.method === 'GET' && `http://${request.headers.host}` === origin && url?.origin === origin
      && url.pathname === '/' && same(url.searchParams.get('state') ?? '', state)
    if (!good) return void answerBrowser(response, 404, page('Nothing here', 'You can close this window.'))
    taken = true
    arrived({ query: url.searchParams, response })
  })
  const give = () => failed(cancelled())
  stop.addEventListener('abort', give, { once: true })
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', () => reject(new DriveError('other', 'This computer did not allow Daymark to wait for the answer from your browser.')))
      server.listen(0, '127.0.0.1', resolve)
    })
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    if (stop.aborted) throw cancelled()
    o.open(`${ASK}?${new URLSearchParams({
      client_id: o.client.id, redirect_uri: origin, response_type: 'code', scope: SCOPE, state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
      access_type: 'offline', prompt: 'consent',
    })}`)
    const { query, response } = await answered
    try {
      const token = await exchange(query, stop)
      await answerBrowser(response, 200, page('You’re connected', 'You can close this window and go back to Daymark.'))
      return token
    } catch (e) {
      const error = stop.aborted ? cancelled() : e instanceof DriveError ? e : new DriveError('other', 'The sign-in did not work. Please try again.')
      await answerBrowser(response, 200, page('Not connected', 'You can close this window. Daymark tells you more.'))
      throw error
    }
  } finally {
    stop.removeEventListener('abort', give)
    server.close()
    // Browsers keep spare connections open, which would keep the server alive.
    server.closeAllConnections()
  }

  async function exchange(query: URLSearchParams, signal: AbortSignal): Promise<string> {
    const code = query.get('code')
    if (query.get('error') === 'access_denied') throw new DriveError('other', 'Google was not given permission, so nothing was connected.')
    if (query.has('error') || !code) throw new DriveError('other', 'Google did not finish the sign-in. Please try again.')
    let tokens: Record<string, unknown>
    try {
      tokens = await askForTokens(o.fetch, o.client, { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: origin }, signal)
    } catch (e) {
      // Here an old code is meant, not an old sign-in, and nothing tries again by itself.
      const kind = (e as DriveError).kind
      if (kind === 'offline') throw new DriveError('offline', 'There was no connection to Google. Please try again.')
      throw new DriveError(kind === 'busy' ? 'busy' : 'other', 'Google did not finish the sign-in. Please try again.')
    }
    if (isText(tokens.scope) && !tokens.scope.split(' ').includes(SCOPE))
      throw new DriveError('other', 'Daymark needs the box about its own data in Google Drive to be ticked. Please sign in again and tick it.')
    if (!isText(tokens.refresh_token)) throw new DriveError('other', 'Google did not finish the sign-in. Please try again.')
    return tokens.refresh_token
  }
}

// ---- the Drive ---------------------------------------------------------------------

/** What an answer that is no success means. */
function problem({ status, text }: Answer): DriveError {
  const error = fields(text).error as { errors?: unknown } | undefined
  const reasons = Array.isArray(error?.errors) ? error.errors.map((e: { reason?: unknown } | null) => String(e?.reason)) : []
  const has = (...some: string[]) => reasons.some((r) => some.includes(r))
  if (has('storageQuotaExceeded')) return new DriveError('full', 'Your Google Drive is full, so the copy could not be saved.')
  if (status === 408 || status === 429 || status >= 500 || (status === 403 && has('rateLimitExceeded', 'userRateLimitExceeded', 'dailyLimitExceeded', 'sharingRateLimitExceeded'))) return busy()
  if (status === 401 || (status === 403 && has('insufficientPermissions', 'appNotAuthorizedToFile', 'insufficientFilePermissions'))) return signedOut()
  if (status === 403 && has('accessNotConfigured')) return new DriveError('other', 'Google Drive is not switched on for this version of Daymark.')
  // Another computer has just replaced it. The next run sees the new one.
  if (status === 404) return new DriveError('busy', 'The copy in Google Drive has just changed. It will try again.')
  return new DriveError('other', 'Google Drive did not accept the request.')
}

function asFile(value: unknown): DriveFile | null {
  const { id, createdTime, version } = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  return isText(id) && isText(createdTime) && isText(version) ? { id, created: createdTime, version } : null
}

export function openDrive(o: { client: Client; fetch: Fetch; refreshToken: string }): Drive {
  let access: { token: string; until: number } | null = null
  let asking: Promise<string> | null = null

  /** Calls that overlap share one request. */
  function token(): Promise<string> {
    if (access && Date.now() < access.until) return Promise.resolve(access.token)
    asking ??= askForTokens(o.fetch, o.client, { grant_type: 'refresh_token', refresh_token: o.refreshToken }).then((answer) => {
      const seconds = typeof answer.expires_in === 'number' ? answer.expires_in : 0
      access = { token: answer.access_token as string, until: Date.now() + (seconds - 60) * 1000 }
      return access.token
    }).finally(() => (asking = null))
    return asking
  }

  async function call(url: string, init: RequestInit = {}, time = SHORT): Promise<Answer> {
    const send = async (bearer: string) => request(o.fetch, url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${bearer}` } }, time)
    const first = await token()
    const answer = await send(first)
    if (answer.status !== 401) return answer
    // Another call may already have a newer one.
    if (access?.token === first) access = null
    return send(await token())
  }

  async function get(url: string, init?: RequestInit, time?: number): Promise<string> {
    const answer = await call(url, init, time)
    if (answer.status < 200 || answer.status > 299) throw problem(answer)
    return answer.text
  }

  async function upload(url: string, method: string, type: string, body: string): Promise<DriveFile> {
    if (Buffer.byteLength(body) > MAX_UPLOAD) throw new DriveError('other', 'Your data has become too large for the copy in Google Drive.')
    const file = asFile(fields(await get(url, { method, headers: { 'Content-Type': type }, body }, LONG)))
    if (!file) throw new DriveError('other', 'Google Drive gave an answer that makes no sense.')
    return file
  }

  const place = (id: string) => encodeURIComponent(id)
  const FIELDS = 'id,createdTime,version'

  return {
    async list() {
      const files = new Map<string, DriveFile>()
      let next: string | undefined
      for (let i = 0; i < MAX_PAGES; i++) {
        const answer = fields(await get(`${API}/files?${new URLSearchParams({
          spaces: 'appDataFolder', q: `name = '${NAME}' and trashed = false`, orderBy: 'createdTime', pageSize: '100',
          fields: `nextPageToken,files(${FIELDS})`, ...(next ? { pageToken: next } : {}),
        })}`))
        // Taking a strange answer for "no copy" would make a second one, or report the first as deleted.
        if (!Array.isArray(answer.files)) throw new DriveError('other', 'Google Drive gave an answer that makes no sense.')
        for (const file of answer.files.map(asFile)) if (file) files.set(file.id, file)
        next = isText(answer.nextPageToken) ? answer.nextPageToken : undefined
        if (!next) break
      }
      return [...files.values()].sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id))
    },

    read: (id) => get(`${API}/files/${place(id)}?alt=media`, undefined, LONG),

    create(text) {
      const edge = `daymark-${randomBytes(18).toString('hex')}`
      const about = JSON.stringify({ name: NAME, parents: ['appDataFolder'], mimeType: 'application/json' })
      return upload(`${UPLOAD}?uploadType=multipart&fields=${FIELDS}`, 'POST', `multipart/related; boundary=${edge}`,
        `--${edge}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${about}\r\n--${edge}\r\nContent-Type: application/json\r\n\r\n${text}\r\n--${edge}--\r\n`)
    },

    write: (id, text) => upload(`${UPLOAD}/${place(id)}?uploadType=media&fields=${FIELDS}`, 'PATCH', 'application/json', text),

    async remove(id) {
      const answer = await call(`${API}/files/${place(id)}`, { method: 'DELETE' })
      if (answer.status !== 404 && (answer.status < 200 || answer.status > 299)) throw problem(answer)
    },

    async email() {
      try {
        const { user } = fields(await get(`${API}/about?fields=user(emailAddress)`)) as { user?: { emailAddress?: unknown } }
        return isText(user?.emailAddress) ? user.emailAddress : null
      } catch {
        return null
      }
    },
  }
}

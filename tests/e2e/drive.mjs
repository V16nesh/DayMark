// Two real copies of the app as two laptops, with a local server that plays Google: node tests/e2e/drive.mjs <outDir>
import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'
import { _electron } from 'playwright-core'

const out = process.argv[2] ?? 'test-output'
mkdirSync(out, { recursive: true })
const work = mkdtempSync(join(tmpdir(), 'daymark-drive-'))
const build = 'test-output/drive-app'
writeFileSync(join(work, 'client.json'), JSON.stringify({ installed: { client_id: 'test-client', client_secret: 'test-secret' } }))
execFileSync(process.execPath, ['node_modules/electron-vite/bin/electron-vite.js', 'build'], { env: { ...process.env, DAYMARK_GOOGLE_CLIENT: join(work, 'client.json'), DAYMARK_OUT: build }, stdio: 'ignore' })
const check = (ok, what) => {
  console.log(ok ? 'ok  ' : 'FAIL', what)
  if (!ok) process.exitCode = 1
}

// ---- Google ----
const files = new Map()
let stalled = false
let count = 0
const about = (id) => ({ id, version: String(files.get(id).version), createdTime: files.get(id).created })
const google = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://google')
  let body = ''
  for await (const part of req) body += part
  const send = (status, data) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(typeof data === 'string' ? data : JSON.stringify(data)) }
  const id = url.pathname.split('/files/')[1]
  if (stalled) return
  if (url.pathname === '/token') return send(200, { access_token: 'access', expires_in: 3600, refresh_token: 'refresh-secret', scope: 'https://www.googleapis.com/auth/drive.appdata' })
  if (req.headers.authorization !== 'Bearer access') return send(401, {})
  if (url.pathname.endsWith('/about')) return send(200, { user: { emailAddress: 'someone@example.com' } })
  if (id && !files.has(id)) return send(404, {})
  if (req.method === 'POST') {
    const made = `file${++count}`
    files.set(made, { text: body.split('\r\n\r\n')[2].split('\r\n--')[0], version: count, created: new Date(count * 1000).toISOString() })
    return send(200, about(made))
  }
  if (req.method === 'PATCH') { Object.assign(files.get(id), { text: body, version: ++count }); return send(200, about(id)) }
  if (req.method === 'DELETE') { files.delete(id); res.writeHead(204); return res.end() }
  return id ? send(200, files.get(id).text) : send(200, { files: [...files.keys()].map(about) })
}).listen(0, '127.0.0.1')
await new Promise((r) => google.once('listening', r))
const port = google.address().port

// ---- the laptops ----
/** Nothing but this computer can be reached, not even by a copy that starts itself again without our pretend network. */
const START = ['--proxy-server=http://127.0.0.1:1', `${build}/main/main.js`]
async function laptop(name) {
  const data = join(work, name)
  mkdirSync(data, { recursive: true })
  const app = await _electron.launch({ args: START, env: { ...process.env, DAYMARK_DATA: data } })
  await app.evaluate(({ net, shell }, port) => {
    const real = net.fetch.bind(net)
    // Everything else about the request stays, so this really is Electron's network.
    net.fetch = (url, init) => {
      const to = new URL(url)
      return real(/googleapis\.com$/.test(to.hostname) ? `http://127.0.0.1:${port}${to.pathname}${to.search}` : 'http://127.0.0.1:1/', init)
    }
    shell.openExternal = async (url) => {
      const ask = new URL(url).searchParams
      globalThis.asked = Object.fromEntries(ask)
      await fetch(`${ask.get('redirect_uri')}/?code=abc&state=${ask.get('state')}`)
    }
  }, port)
  const page = await app.firstWindow()
  page.on('pageerror', (e) => check(false, `error in the window: ${e.message}`))
  await page.waitForSelector('#todo input')
  const todo = async (text) => { await page.getByRole('textbox', { name: /to.?do|something/i }).first().fill(text); await page.keyboard.press('Enter') }
  const shows = (text, yes = true) => page.waitForFunction(([t, y]) => document.querySelector('#todo').textContent.includes(t) === y, [text, yes], { timeout: 9000 }).then(() => true, () => false)
  return { app, page, data, todo, shows, call: (what, ...args) => page.evaluate(([w, a]) => window.daymark[w](...a), [what, args]) }
}
try {
  let [a, b] = await Promise.all([laptop('a'), laptop('b')])
  await a.todo('Pack the suitcase')
  check((await a.call('driveSignIn', null)) === null && files.size === 1, 'the first laptop signs in and saves a copy')
  const asked = await a.app.evaluate(() => globalThis.asked)
  check(asked.scope === 'https://www.googleapis.com/auth/drive.appdata' && asked.code_challenge_method === 'S256', 'it asks Google only for its own hidden folder')
  await b.todo('From the new one')
  check((await b.call('driveSignIn', null)) === null && (await b.shows('Pack the suitcase')), 'the second one signs in and everything appears')
  await a.call('driveSync')
  check(await a.shows('From the new one'), 'and the first one gets what the second had')
  await a.page.locator('#tools [data-name=settings]').click()
  await a.page.waitForTimeout(900)
  await a.page.screenshot({ path: `${out}/drive-settings.png` })
  await a.page.keyboard.press('Escape')

  await a.todo('Typed by itself')
  await a.page.waitForTimeout(5500)
  await b.call('driveSync')
  check(await b.shows('Typed by itself'), 'a change uploads by itself after a few seconds')
  await a.todo('Just before closing')
  await a.page.waitForTimeout(100)
  await a.app.close()
  await b.call('driveSync')
  check(await b.shows('Just before closing'), 'a change made right before closing arrives too')

  const started = Date.now()
  check((await b.call('driveProtect', 'a long password')) === null && files.size === 1 && !!JSON.parse([...files.values()][0].text).salt, `a password encrypts the copy (${Date.now() - started} ms)`)
  a = await laptop('a')
  await a.page.waitForTimeout(1500)
  await a.call('driveSync')
  await a.page.waitForTimeout(700)
  check(/open/.test(await a.call('driveUnlock', 'not the password')), 'a wrong password is refused')
  check((await a.call('driveUnlock', 'a long password')) === null, 'the right one opens it on the other laptop')
  await b.todo('Secret now')
  await b.page.waitForTimeout(5500)
  await a.call('driveSync')
  check(await a.shows('Secret now'), 'and both go on together')
  // Closed while Google doesn't answer, and opened again at once. Windows has no lock file that names the running copy.
  if (process.platform === 'win32') await b.app.close()
  else {
    stalled = true
    await b.todo('While Google sleeps')
    await b.page.waitForTimeout(200)
    const old = b.app.process()
    const ended = new Promise((r) => old.once('exit', r))
    void b.app.evaluate(({ BrowserWindow }) => { setTimeout(() => BrowserWindow.getAllWindows()[0].close(), 50) }).catch(() => {})
    await new Promise((r) => setTimeout(r, 700))
    const again = spawn(electron, START, { env: { ...process.env, DAYMARK_DATA: b.data }, stdio: 'ignore' })
    await ended
    // Either the new copy goes on, or it was too early and the first one starts the app again. Chromium's lock names the one that runs.
    const runs = () => {
      try {
        const pid = Number(readlinkSync(join(b.data, 'SingletonLock')).split('-').at(-1))
        return pid !== old.pid && process.kill(pid, 0) ? pid : 0
      } catch { return 0 }
    }
    await new Promise((r) => setTimeout(r, 3500))
    const running = runs()
    check(running > 0 && readFileSync(join(b.data, 'calendar.json'), 'utf8').includes('While Google sleeps'), 'opening it again while it is still closing really opens it')
    if (running) process.kill(running)
    again.kill()
    google.closeAllConnections()
    stalled = false
  }

  check((await a.call('driveSignOut', true)) === null && files.size === 0 && (await a.shows('Secret now')), 'deleting the copy keeps what is on the laptop')
  const kept = readFileSync(join(a.data, 'sync.json'), 'utf8')
  check(!kept.includes(Buffer.from('refresh-secret').toString('base64')) && !kept.includes('a long password'), 'after signing out no sign-in is left on it')
  await a.app.close()
} finally {
  google.close()
  google.closeAllConnections()
  // Windows lets go of the files a moment after the app has ended.
  for (const dir of [work, build]) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}

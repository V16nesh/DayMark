import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, Notification, powerMonitor, safeStorage, screen, session, shell, Tray, type MenuItemConstructorOptions } from 'electron'
import { join } from 'node:path'
import type { Command, MenuState, NativeState } from '../src/shared/bridge'
import type { Place } from '../src/shared/types'
import { getAutostart, refreshAutostart, setAutostart } from './autostart'
import { Feeds, type Vault } from './feeds'
import { openDrive, signIn, type Client, type Fetch } from './google'
import { bringOldData } from './oldData'
import { Store } from './store'
import { Sync } from './sync'
import { findPlaces, isPlace, loadWeather } from './weather'

const MIN = { width: 420, height: 560 }
const REFRESH = 10 * 60_000
const CREDIT = 'https://open-meteo.com/'
const WINDOWS = process.platform === 'win32'
const MAC = process.platform === 'darwin'
/** The window buttons of Windows, which lie over the page. */
const BUTTONS = { color: '#00000000', symbolColor: '#ffffff', height: 34 }
const picture = (name: string) => join(import.meta.dirname, '../../build', name)

/** Put in by the build, see electron.vite.config.ts. */
declare const GOOGLE_CLIENT: Client | null

interface WindowPrefs {
  width: number
  height: number
  x?: number
  y?: number
  maximized: boolean
}

if (process.env.DAYMARK_DATA) app.setPath('userData', process.env.DAYMARK_DATA)
app.setName('Daymark')
// Windows shows notifications only for the id that the installer gave the app. The same as appId in electron-builder.yml.
// Without an installer, the program itself is the only id that works.
app.setAppUserModelId(app.isPackaged ? 'app.daymark.desktop' : process.execPath)
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

let win: BrowserWindow | null = null
let tray: Tray | null = null
let store: Store
let feeds: Feeds
let sync: Sync
let place: Place | null = null
let lastLook = 0
let menuState: MenuState = { muted: false }

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => reveal())
  app.on('window-all-closed', () => app.quit())
  void app.whenReady().then(start)
}

const get = (url: string, init: { signal: AbortSignal }) => net.fetch(url, { ...init, credentials: 'omit' })
const ask: Fetch = (url, init) => net.fetch(url, { ...init, credentials: 'omit' })

/** Without key storage in the system, things are only encoded. The settings say so. */
const vault: Vault = {
  seal: (plain) => (safeStorage.isEncryptionAvailable() ? `s:${safeStorage.encryptString(plain).toString('base64')}` : `p:${Buffer.from(plain).toString('base64')}`),
  open: (sealed) => {
    try {
      const data = Buffer.from(sealed.slice(2), 'base64')
      return sealed.startsWith('s:') ? safeStorage.decryptString(data) : data.toString()
    } catch {
      return null
    }
  },
}

/** Say what is wrong and stop, before anything can be overwritten. */
function giveUp(title: string, text: string): void {
  dialog.showErrorBox(title, text)
  app.exit(1)
}
const unreadable = (e: unknown) =>
  giveUp("Daymark can't read its data", `Nothing was changed. Check this folder and start Daymark again:\n${app.getPath('userData')}\n\n${(e as NodeJS.ErrnoException).code ?? 'Unknown error'}`)

function start(): void {
  // The AppImage launcher adds this flag by itself where the system blocks the sandbox.
  if (app.isPackaged && process.platform === 'linux' && app.commandLine.hasSwitch('no-sandbox'))
    return giveUp("Daymark can't start safely", 'This system blocks the sandbox that protects you from harmful content, and Daymark does not run without it. The README explains what you can do.')
  try {
    open()
  } catch (e) {
    console.error('Could not start:', (e as Error).stack)
    unreadable(e)
  }
}

function open(): void {
  if (!process.env.DAYMARK_DATA) bringOldData(join(app.getPath('appData'), 'Tearoff'), app.getPath('userData'))
  store = new Store(app.getPath('userData'))
  try {
    refreshAutostart()
  } catch (e) {
    console.error('Could not update the autostart entry:', (e as Error).message)
  }
  feeds = new Feeds(
    store,
    vault,
    get,
    () => win?.webContents.send('feeds', feeds.list()),
  )
  const client = typeof GOOGLE_CLIENT === 'undefined' ? null : GOOGLE_CLIENT
  sync = new Sync({
    store,
    vault,
    google: client && {
      signIn: (signal) => signIn({ client, fetch: ask, open: (url) => void shell.openExternal(url), signal }),
      open: (refreshToken) => openDrive({ client, fetch: ask, refreshToken }),
    },
    arrived: () => {
      keep()
      win?.webContents.send('data', sync.shown(), sync.revision)
    },
    changed: (state) => win?.webContents.send('drive', state),
  }, store.read('calendar.json'))
  session.defaultSession.setPermissionRequestHandler((_wc, _p, answer) => answer(false))
  // On a Mac, copy, paste and quit only have their keys through this menu.
  Menu.setApplicationMenu(MAC ? Menu.buildFromTemplate(macMenu()) : null)
  wireIpc()
  createWindow()
  createTray()
  setInterval(refreshAll, REFRESH)
  powerMonitor.on('resume', () => {
    // It may be another day by now. The network needs a moment longer.
    win?.webContents.send('woke')
    setTimeout(refreshAll, 5000)
  })
  app.on('activate', reveal)
  app.on('before-quit', () => (quitting = true))
  app.on('will-quit', (e) => {
    if (unsaved) trySave()
    // The last changes should be there when the next computer opens. Three seconds at most.
    e.preventDefault()
    if (finishing) return
    finishing = true
    void Promise.race([sync.finish(3000).catch(() => {}), new Promise<void>((r) => (openedAgain = r))]).then(() => {
      if (unsaved) trySave()
      sync.store(true)
      // From an AppImage, the program itself is gone as soon as this one ends; the file it came from isn't.
      if (reopen) app.relaunch({ args: process.argv.slice(1), ...(process.env.APPIMAGE && { execPath: process.env.APPIMAGE }) })
      // Another quit() would be ignored while this event is still being handled.
      app.exit()
    })
  })
}

let quitting = false
let finishing = false
/** Daymark was opened again while it was still finishing. A second copy can't start before this one has ended. */
let reopen = false
let openedAgain = (): void => {}

const notes = new Set<Notification>()

let unsaved = false
function keep(): void {
  unsaved = true
  trySave()
}
let retry: NodeJS.Timeout | undefined
/** A full disk must not lose anything silently: tell the window and keep trying. */
function trySave(): void {
  if (!unsaved) return
  clearTimeout(retry)
  try {
    store.write('calendar.json', sync.toSave(), true)
    unsaved = false
    sync.store()
    if (saveFailed) win?.webContents.send('saving', (saveFailed = false))
  } catch (e) {
    console.error('Could not save:', (e as Error).message)
    win?.webContents.send('saving', (saveFailed = true))
    retry = setTimeout(trySave, 10_000)
  }
}
let saveFailed = false

const syncFeeds = () => feeds.sync().catch((e: Error) => console.error('Could not store the calendars:', e.message))

function refreshAll(): void {
  void sync.sync()
  void syncFeeds()
  void updateWeather()
}

async function updateWeather(): Promise<void> {
  const asked = place
  if (!asked) return win?.webContents.send('weather', { weather: null, problem: null })
  try {
    const weather = await loadWeather(get, asked)
    if (asked === place) win?.webContents.send('weather', { weather, problem: null })
  } catch {
    if (asked === place) win?.webContents.send('weather', { weather: null, problem: "Couldn't load the weather. It will try again soon." })
  }
}

function readPrefs(): WindowPrefs {
  let raw: Partial<WindowPrefs> = {}
  try {
    raw = (store.read('window.json') ?? {}) as Partial<WindowPrefs>
  } catch {
    /* the usual size will do */
  }
  const whole = (v: unknown, min: number) => (Number.isInteger(v) && (v as number) >= min ? (v as number) : undefined)
  const area = screen.getPrimaryDisplay().workArea
  const prefs: WindowPrefs = {
    width: whole(raw.width, MIN.width) ?? Math.min(1440, Math.round(area.width * 0.9)),
    height: whole(raw.height, MIN.height) ?? Math.min(900, Math.round(area.height * 0.9)),
    maximized: raw.maximized === true,
  }
  const x = whole(raw.x, -100_000)
  const y = whole(raw.y, -100_000)
  // Only go back to a spot that is still on a connected screen.
  const seen = x !== undefined && y !== undefined && screen.getAllDisplays().some(({ workArea: a }) => x + 200 > a.x && x + 100 < a.x + a.width && y >= a.y - 20 && y + 80 < a.y + a.height)
  return seen ? { ...prefs, x, y } : prefs
}

function createWindow(): void {
  const { maximized, ...bounds } = readPrefs()
  win = new BrowserWindow({
    ...bounds,
    minWidth: MIN.width,
    minHeight: MIN.height,
    title: 'Daymark',
    show: false,
    backgroundColor: '#0a1130',
    icon: picture(WINDOWS ? 'icon.ico' : 'icon.png'),
    autoHideMenuBar: true,
    ...(WINDOWS && { titleBarStyle: 'hidden' as const, titleBarOverlay: BUTTONS }),
    ...(MAC && { titleBarStyle: 'hidden' as const, trafficLightPosition: { x: 14, y: 7 } }),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      // The focus timer has to ring on time while the window is hidden.
      backgroundThrottling: false,
    },
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url === CREDIT) void shell.openExternal(CREDIT)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.once('ready-to-show', () => {
    if (maximized) win?.maximize()
    win?.show()
  })
  win.on('close', (e) => {
    remember()
    // On a Mac, closing the window doesn't end an app. It is only hidden, so the reminders still come.
    if (!MAC || quitting) return
    e.preventDefault()
    if (!win?.isFullScreen()) return win?.hide()
    // Hidden in full screen, it would leave a black screen behind.
    win.once('leave-full-screen', () => win?.hide())
    win.setFullScreen(false)
  })
  // Windows ends the app on shutdown without 'will-quit'. There is no time left for the network, but for the disk there is.
  win.on('session-end', () => {
    remember()
    trySave()
    sync.store(true)
  })
  win.on('focus', () => {
    // Coming back to this computer, perhaps from the other one.
    if (Date.now() - lastLook > 60_000) void sync.sync()
    lastLook = Date.now()
  })
  win.on('closed', () => (win = null))
  const dev = process.env.ELECTRON_RENDERER_URL
  if (dev && !app.isPackaged) void win.loadURL(dev)
  else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'))
}

function remember(): void {
  if (!win) return
  try {
    store.write('window.json', { ...win.getNormalBounds(), maximized: win.isMaximized() })
  } catch (e) {
    console.error('Could not save the window size:', (e as Error).message)
  }
}

function reveal(): void {
  if (finishing) {
    reopen = true
    return openedAgain()
  }
  if (!win) return createWindow()
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

const command = (c: Command) => () => {
  reveal()
  win?.webContents.send('command', c)
}

function macMenu(): MenuItemConstructorOptions[] {
  return [
    {
      label: 'Daymark',
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'Cmd+,', click: command('settings') },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ]
}

function menuItems(): MenuItemConstructorOptions[] {
  const s = menuState
  return [
    { label: 'Sync calendars now', click: () => void syncFeeds() },
    { type: 'separator' },
    { label: 'Sound', type: 'checkbox', checked: !s.muted, click: command('mute') },
    { type: 'separator' },
    { label: 'Settings', click: command('settings') },
    { label: 'Quit', click: () => app.quit() },
  ]
}

function createTray(): void {
  try {
    const icon = nativeImage.createFromPath(picture(WINDOWS ? 'icon.ico' : MAC ? 'trayTemplate.png' : 'tray.png'))
    if (icon.isEmpty()) return
    tray = new Tray(icon)
    tray.setToolTip('Daymark')
    // On a Mac, a click opens the menu, and the window should not come up with it.
    if (!MAC) tray.on('click', () => reveal())
    refreshTray()
  } catch {
    // Some Linux desktops have no tray. Everything in it is in the window too.
  }
}

function refreshTray(): void {
  tray?.setContextMenu(Menu.buildFromTemplate([{ label: 'Open Daymark', click: reveal }, { type: 'separator' }, ...menuItems()]))
}

function wireIpc(): void {
  const mine = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => !!win && e.sender === win.webContents && e.senderFrame === win.webContents.mainFrame
  const on = (name: string, fn: (arg: never) => void) => ipcMain.on(name, (e, arg) => {
      if (!mine(e)) return
      try {
        fn(arg as never)
      } catch (err) {
        console.error(`"${name}" failed:`, (err as Error).message)
      }
    })
  const handle = (name: string, fn: (arg: never) => unknown) =>
    ipcMain.handle(name, (e, arg) => {
      if (!mine(e)) throw new Error('Not allowed')
      return fn(arg as never)
    })

  handle('load', (): NativeState => {
    void syncFeeds()
    void sync.sync()
    return { saved: sync.shown(), revision: sync.revision, drive: sync.state(), autostart: getAutostart(), feeds: feeds.list(), canEncrypt: safeStorage.isEncryptionAvailable(), overlayBar: WINDOWS || MAC }
  })
  ipcMain.on('save', (e, data: unknown, revision: unknown) => {
    if (!mine(e) || !data) return
    sync.save(data, Number(revision))
    keep()
  })
  const password = (value: unknown) => (typeof value === 'string' ? value.slice(0, 1000) : '')
  handle('drive:in', (value: unknown) => sync.signIn(value === null ? null : password(value)))
  handle('drive:unlock', (value: unknown) => sync.unlock(password(value)))
  handle('drive:protect', (value: unknown) => sync.protect(password(value)))
  handle('drive:out', (erase: unknown) => sync.signOut(erase === true))
  on('drive:cancel', () => sync.cancel())
  on('drive:sync', () => void sync.sync(true))
  on('autostart', (value: boolean) => setAutostart(value === true))
  on('state', (s: MenuState) => {
    menuState = s
    refreshTray()
  })
  on('menu', (s: MenuState) => {
    menuState = s
    if (win) Menu.buildFromTemplate(menuItems()).popup({ window: win })
  })
  handle('feed:add', (address: string) => feeds.add(String(address)))
  handle('feed:remove', (id: string) => feeds.remove(String(id)))
  handle('feed:sync', () => syncFeeds())
  handle('place:find', (name: string) => findPlaces(get, String(name)))
  on('weather', (next: unknown) => {
    place = isPlace(next) ? next : null
    void updateWeather()
  })
  on('open:calendar', (query: string) => {
    const url = new URL('https://calendar.google.com/calendar/render')
    url.search = new URLSearchParams(String(query)).toString()
    void shell.openExternal(url.href)
  })
  on('notify', ({ title, text }: { title: string; text: string }) => {
    if (!Notification.isSupported()) return
    const note = new Notification({ title: String(title).slice(0, 200), body: String(text).slice(0, 400), ...(!MAC && { icon: picture('icon.png') }) })
    // Without a reference it could be cleaned up while it is still on the screen, and a click would do nothing.
    notes.add(note)
    setTimeout(() => notes.delete(note), 10 * 60_000)
    note.on('click', reveal)
    note.on('failed', (_e, error) => console.error('Could not show a notification:', error))
    note.show()
  })
  on('open:help', () => void shell.openExternal('https://calendar.google.com/calendar/r/settings'))
}
